// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Data;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>The report engine: a run's round trips.</summary>
    internal sealed partial class ReportEngine
    {
        /// <summary>One run: its round trips.</summary>
        private sealed partial class Run
        {
            /// <summary>The parameter of a stored report's load that holds its id.</summary>
            private const string IdParameter = "id";

            /// <summary>The parameter of a stored report's load that holds the dashboard it is read through.</summary>
            private const string DashboardParameter = "d";

            /// <summary>The refusal code of a denied read.</summary>
            private const string ForbiddenCode = "forbidden";

            // Spec 0033 §8.2: the row loads under the caller's Read decision on the reports; through a
            // dashboard, the decision's filter is widened by `or` with the dashboard's read-through,
            // which rides the same round trip. A row the caller cannot see is not found.
            /// <summary>Loads a stored report the caller may see, directly or through a dashboard, in one Read round trip.</summary>
            /// <param name="id">The report's id.</param>
            /// <param name="dashboardId">The dashboard it is read through; null for none.</param>
            /// <param name="cancellationToken">Cancels the load.</param>
            /// <returns>The report's row.</returns>
            /// <exception cref="NotFoundException">The report does not exist, or the caller may not see it.</exception>
            private async Task<Report> StoredAsync(int id, int? dashboardId, CancellationToken cancellationToken)
            {
                // The read-through's filter is asked for once, whatever the recompositions: it names its
                // dashboard by the load's parameter, so it holds nothing of the composition's own.
                FilterTree? readThrough = dashboardId is null
                    ? null
                    : await engine._dashboards.ReadThroughAsync("@" + DashboardParameter).ConfigureAwait(false);
                BatchResult<EntityQueryResult<Report>>? loaded = null;
                IReadOnlyList<Report> rows = await TranslatedAsync(() => engine._runner.RunAsync(
                    BatchPurpose.Read,
                    (user, batch) =>
                    {
                        loaded = ComposeLoad(user, batch, id, dashboardId, readThrough);
                        return ValueTask.CompletedTask;
                    },
                    (_, _) => loaded!.Value.Entities,
                    cancellationToken)).ConfigureAwait(false);
                engine._accessor.Current.ApplyCultures();
                return rows.Count > 0 ? rows[0] : throw NotFound(id);
            }

            /// <summary>Composes a stored report's load under the connected user's Read decision on the reports.</summary>
            /// <param name="user">The connected user.</param>
            /// <param name="batch">The batch.</param>
            /// <param name="id">The report's id.</param>
            /// <param name="dashboardId">The dashboard it is read through; null for none.</param>
            /// <param name="readThrough">The dashboard's read-through; null when there is none, or the caller may read no dashboard.</param>
            /// <returns>The load's result.</returns>
            /// <exception cref="NotFoundException">The caller may read no report.</exception>
            private BatchResult<EntityQueryResult<Report>> ComposeLoad(ConnectedUser user, IDataBatch batch, int id, int? dashboardId, FilterTree? readThrough)
            {
                batch.CommandTimeout = engine.Options.CommandTimeout;
                AccessDecision decision = Decide(user, CoreResources.Report, engine._collaborators.Time.GetUtcNow());
                if (decision.Outcome == AccessOutcome.Denied)
                {
                    throw NotFound(id);
                }

                // --- The row by its id, under the decision's filter, widened through the dashboard (§8.2) ---
                QueryArguments arguments = new QueryArguments()
                    .Add(new QueryexParameterDeclaration(IdParameter, QueryexType.QxNumeric, IsNotNull: true), (decimal)id);
                var filter = FilterTree.Leaf($"{nameof(Report.Id)} = @{IdParameter}");
                if (decision is { Outcome: AccessOutcome.Filtered, Filter: FilterTree viewer })
                {
                    if (dashboardId is int dashboard && readThrough is FilterTree through)
                    {
                        _ = arguments.Add(new QueryexParameterDeclaration(DashboardParameter, QueryexType.QxNumeric, IsNotNull: true), (decimal)dashboard);
                        viewer = FilterTree.Or([viewer, through]);
                    }

                    filter = FilterTree.And([filter, viewer]);
                }

                // The titles of the tenant's languages only: a slot its shape does not admit is no column of its schema.
                int slots = ReportTitles.Slots(Settings);
                string titles = slots switch
                {
                    1 => nameof(Report.Title1),
                    2 => $"{nameof(Report.Title1)}, {nameof(Report.Title2)}",
                    _ => $"{nameof(Report.Title1)}, {nameof(Report.Title2)}, {nameof(Report.Title3)}",
                };
                return batch.Query(new EntityQuery<Report>
                {
                    Select = $"{nameof(Report.Id)}, {nameof(Report.Root)}, {nameof(Report.Kind)}, {nameof(Report.QueryexVersion)}, {nameof(Report.ModifiedAt)}, {nameof(Report.OwnerId)}, {titles}",
                    Filter = filter,
                    Arguments = arguments,
                    AllProperties = true,
                });
            }

            // Spec 0033 §8.3 steps 4-6: the plan's statement under the root decision's filter, its paths
            // checked by the traversal rule, compiled with the run's arguments, then read with its
            // capped count, and a pivot's member statements, in one Read round trip. A refusal raised
            // in the composition is re-checked once, as a query's is, since no prologue compared the
            // caller's tags for it.
            /// <summary>Reads the report's statement.</summary>
            /// <param name="sorted">The run's arguments, its defaults bound.</param>
            /// <param name="asked">The page.</param>
            /// <param name="exportCap">
            ///     An export's cap on a list's or a summary's rows, which makes the page an export's: its
            ///     measures on every page, no probe, and its count capped at the lower of the top and the
            ///     cap; null for a run's page.
            /// </param>
            /// <param name="cancellationToken">Cancels the read.</param>
            /// <returns>What the statement read.</returns>
            private async Task<Executed> ReadAsync(ReportArguments sorted, ReportPage asked, int? exportCap, CancellationToken cancellationToken)
            {
                bool rechecked = false;
                while (true)
                {
                    string? refusedBy = null;
                    try
                    {
                        Executed? executed = null;
                        _ = await TranslatedAsync(() => engine._runner.RunAsync(
                            BatchPurpose.Read,
                            (user, batch) =>
                            {
                                executed = Compose(user, batch, sorted, asked, exportCap, entity => refusedBy = entity);
                                return ValueTask.CompletedTask;
                            },
                            (_, _) => executed!.Rows.Value,
                            cancellationToken)).ConfigureAwait(false);
                        engine._accessor.Current.ApplyCultures();
                        return executed!;
                    }
                    catch (ForbiddenException) when (!rechecked && refusedBy is string entity)
                    {
                        rechecked = true;
                        AccessDecision decision = await engine._evaluator.RecheckAsync(entity, AccessActions.Read, cancellationToken).ConfigureAwait(false);
                        if (decision.Outcome != AccessOutcome.Unrestricted)
                        {
                            throw;
                        }
                    }
                }
            }

            /// <summary>Composes the report's statement for the connected user.</summary>
            /// <param name="user">The connected user.</param>
            /// <param name="batch">The batch.</param>
            /// <param name="sorted">The run's arguments.</param>
            /// <param name="asked">The page.</param>
            /// <param name="exportCap">An export's cap on a list's or a summary's rows; null for a run's page.</param>
            /// <param name="refusedBy">Told the entity a path refusal names.</param>
            /// <returns>The statement and its result.</returns>
            private Executed Compose(ConnectedUser user, IDataBatch batch, ReportArguments sorted, ReportPage asked, int? exportCap, Action<string> refusedBy)
            {
                // Every report statement compiles under the report profile, with the reports' timeout.
                batch.Limits = QueryexProfiles.ReportLimits;
                batch.CommandTimeout = engine.Options.CommandTimeout;
                QueryexSchema schema = engine._database.Schema;

                // --- The decisions of this composition, each made once from the connected user's set ---
                DateTimeOffset now = engine._collaborators.Time.GetUtcNow();
                Dictionary<string, AccessDecision> decided = new(StringComparer.OrdinalIgnoreCase);
                AccessDecision Decided(string entity)
                {
                    if (!decided.TryGetValue(entity, out AccessDecision? decision))
                    {
                        decision = Decide(user, entity, now);
                        decided[entity] = decision;
                    }

                    return decision;
                }

                // --- The root (§8.2): its filter joins every statement, so a report never widens access ---
                AccessDecision root = Decided(Plan.Root.Name);
                if (root.Outcome == AccessOutcome.Denied)
                {
                    throw new ForbiddenException(ForbiddenCode, root.Resource, root.Action, ForbiddenReason.NoGrant);
                }

                // --- Every path of every clause, under the traversal rule ---
                IReadOnlyList<TraversalRefusal> refusals = engine._traversal.Check(schema, Plan.Root.Name, Plan.Discovery, Decided);
                if (refusals.Count > 0)
                {
                    TraversalRefusal first = refusals[0];
                    refusedBy(first.Entity);
                    throw new ForbiddenException(ForbiddenCode, first.Entity, AccessActions.Read, ForbiddenReason.RestrictedPath, string.Join('.', first.Path.Segments));
                }

                // --- A tree's attributes, which its member statement reads on every node: as a navigation into the
                // tree reads them, under the viewer's own decision on it, so no node the viewer cannot read shows
                // more than the tree's related projection (§8.2). A refusal names the path as the document wrote it ---
                foreach (ReportMemberPlan member in Plan.Members)
                {
                    IReadOnlyList<TraversalRefusal> reached = engine._traversal.CheckReached(schema, member.Root.Name, member.Reads, Decided);
                    if (reached.Count > 0)
                    {
                        TraversalRefusal first = reached[0];
                        refusedBy(first.Entity);
                        throw new ForbiddenException(ForbiddenCode, first.Entity, AccessActions.Read, ForbiddenReason.RestrictedPath, string.Join('.', [.. member.Under, .. first.Path.Segments]));
                    }
                }

                // --- The statement: the page within the top; a page past the top reads the first row's shape only.
                // An export's page of a list or a summary carries a summary's measures and takes no probe (§12.1) ---
                bool export = exportCap is not null && Kind is ReportKind.List or ReportKind.Summary;
                ReportStatement? paged = Plan.Statement(root.Filter, asked.Skip, asked.Take, export: export, whole: Coded);
                ReportStatement statement = paged
                    ?? Plan.Statement(root.Filter, skip: 0, take: 1)
                    ?? throw new InvalidOperationException("The first page of a report always has a statement: a top is at least 1.");

                // --- Compiled first: a document that no longer compiles is refused as its source says, never as a batch defect ---
                QueryArguments? arguments = sorted.Bind(Plan.Discovery.Parameters.Select(static use => use.Name));
                QueryexResult<CompiledQuery> compiled = engine._collaborators.Engine.CompileQuery(statement.Spec, new QueryCompilationOptions
                {
                    Schema = schema,
                    QueryexVersion = Plan.QueryexVersion,
                    ContentSlot = Plan.ContentSlot,
                    Parameters = arguments?.Declarations ?? [],
                    OmittedParameters = arguments?.Omitted ?? [],
                    HasUser = engine._database.Context.UserId is not null,
                    Limits = QueryexProfiles.ReportLimits,
                });
                if (compiled.Value is not CompiledQuery query)
                {
                    throw Invalid([.. ReportCompiler.Distinct(compiled.Diagnostics.Select(statement.Problem))]);
                }

                // A stored document saved before its column became one no page can carry is refused as
                // the save would now refuse it, never read into a defect.
                IReadOnlyList<ReportProblem> unselectable = ReportCompiler.Unselectable(statement, query);
                if (unselectable.Count > 0)
                {
                    throw Invalid(unselectable);
                }

                // --- The read, with its count capped at the top, else at the root's cap, when a list or a summary asks ---
                // Compiled under the report's own version, as the check above was (spec 0033 §8.3 steps 3
                // and 5), so the partial columns the totals fold sit where the check's measures say.
                // An export's count stops at the lower of the top and its cap, so a count past its cap
                // proves the rows exceed what the export writes.
                int? countCap = !asked.IncludeCount || Kind is not (ReportKind.List or ReportKind.Summary)
                    ? null
                    : exportCap is int cap
                    ? Math.Min(statement.CountCap ?? cap, cap)
                    : statement.CountCap ?? engine._collaborators.Surfaces.Root(Plan.Root.Name)?.Limits.CountCap ?? StackLimits.Default.CountCap;
                BatchResult<RowPage> rows = batch.Rows(statement.Spec, arguments, new RowQueryOptions { CountCap = countCap, QueryexVersion = Plan.QueryexVersion });

                // --- A pivot's member statements, beside it in the same round trip (§8.5 step 5): no row filter and
                // no traversal check of their structural keys; their attributes' paths were checked above ---
                List<BatchResult<RowPage>> members = [];
                foreach (ReportMemberPlan member in Plan.Members)
                {
                    QueryexResult<CompiledQuery> tree = engine._collaborators.Engine.CompileQuery(member.Spec, new QueryCompilationOptions
                    {
                        Schema = schema,
                        QueryexVersion = Plan.QueryexVersion,
                        ContentSlot = Plan.ContentSlot,
                        Parameters = arguments?.Declarations ?? [],
                        OmittedParameters = arguments?.Omitted ?? [],
                        HasUser = engine._database.Context.UserId is not null,
                        Limits = QueryexProfiles.ReportLimits,
                    });
                    if (tree.Value is not CompiledQuery read)
                    {
                        throw Invalid([.. ReportCompiler.Distinct(tree.Diagnostics.Select(member.Problem))]);
                    }

                    IReadOnlyList<ReportProblem> refused = ReportCompiler.Unselectable(member, read);
                    if (refused.Count > 0)
                    {
                        throw Invalid(refused);
                    }

                    members.Add(batch.Rows(member.Spec, arguments, new RowQueryOptions { QueryexVersion = Plan.QueryexVersion }));
                }

                return new Executed(statement, paged is null, query.Measures, rows, members);
            }

            /// <summary>The connected user's decision on reading an entity.</summary>
            /// <param name="user">The connected user.</param>
            /// <param name="entity">The entity.</param>
            /// <param name="now">The time of the decision.</param>
            /// <returns>The decision.</returns>
            private AccessDecision Decide(ConnectedUser user, string entity, DateTimeOffset now)
            {
                return engine._securables.Find(entity, AccessActions.Read) is SecurableDescriptor securable
                    ? engine._evaluator.DecideFrom(user.Access, securable, now)
                    : engine._evaluator.Unknown(entity, AccessActions.Read);
            }

            /// <summary>
            ///     Runs round trips with their failures translated: an availability failure to the
            ///     dependency's, and a division by zero or an overflow the database raised to the
            ///     measure failure its document's owner answers.
            /// </summary>
            /// <typeparam name="TResult">What the round trips return.</typeparam>
            /// <param name="steps">The round trips.</param>
            /// <returns>What they returned.</returns>
            private async Task<TResult> TranslatedAsync<TResult>(Func<Task<TResult>> steps)
            {
                try
                {
                    return await DataAccessTranslation.RunAsync(steps).ConfigureAwait(false);
                }
                catch (ArithmeticFailureException failure)
                {
                    // The database names neither the term nor the group: the whole document's pointer.
                    throw MeasureFailed(failure.Reason, string.Empty, row: null, column: null, failure);
                }
            }

            /// <summary>The refusal of a stored report the caller cannot see.</summary>
            /// <param name="id">The report's id.</param>
            /// <returns>The exception to throw.</returns>
            private static NotFoundException NotFound(int id)
            {
                return new NotFoundException(CoreResources.Report, [id.ToString(CultureInfo.InvariantCulture)]);
            }
        }

        /// <summary>What a report's statement read.</summary>
        /// <param name="Statement">The statement.</param>
        /// <param name="Beyond">Whether the page starts at or past the report's top, so it shows no row.</param>
        /// <param name="Measures">The statement's measures; null when it carries none.</param>
        /// <param name="Rows">The page, its count when one was asked for.</param>
        /// <param name="Members">A pivot's member statements' rows, one per tree dimension; empty for the other kinds.</param>
        private sealed record Executed(ReportStatement Statement, bool Beyond, CompiledMeasures? Measures, BatchResult<RowPage> Rows, IReadOnlyList<BatchResult<RowPage>> Members);

        /// <summary>A summary's totals as they fold: one cell of partials over every shown row read so far.</summary>
        /// <param name="Evaluator">The run's evaluator of the statement's measures.</param>
        /// <param name="Measures">The statement's measures.</param>
        /// <param name="Aggregating">The aggregating terms, one per measure, in term order.</param>
        /// <param name="Table">The partials' table.</param>
        /// <param name="Cell">The one cell the partials add up in.</param>
        private sealed record TotalsFold(MeasureEvaluator Evaluator, CompiledMeasures Measures, IReadOnlyList<ReportPlannedTerm> Aggregating, PartialTable Table, int Cell);
    }
}
