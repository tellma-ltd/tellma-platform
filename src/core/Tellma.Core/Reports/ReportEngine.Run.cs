// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Logging;
using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Crud.Query;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>The report engine: one run's steps.</summary>
    internal sealed partial class ReportEngine
    {
        // Spec 0033 §8.3: load (or validate) and plan, the root's grant, the arguments, the defaults,
        // then the statement; §8.11 says who can fix a document whose measure fails, which picks the
        // status of the failure.
        /// <summary>One run: its report, its plan and its arguments, from the source to the shaped result.</summary>
        /// <param name="engine">The engine.</param>
        /// <param name="source">The report.</param>
        /// <param name="arguments">The request's arguments; null for none.</param>
        /// <param name="page">The page of a list or a summary; null for the default page.</param>
        private sealed partial class Run(ReportEngine engine, ReportSource source, IReadOnlyDictionary<string, JsonElement>? arguments, ReportPage? page)
        {
            /// <summary>The request's path of an inline report's document, under which its problems are reported.</summary>
            private static readonly ValidationPath InlineDocument = ValidationPath.Root.Property(nameof(ReportRunRequest.Inline)).Property(nameof(ReportInline.Document));

            /// <summary>The report's kind; null until the report is loaded.</summary>
            public ReportKind? Kind { get; private set; }

            /// <summary>The rows the run read: a table's rows, or a pivot's leaf rows; 0 until shaped.</summary>
            public int Rows { get; private set; }

            /// <summary>The stored report's id; null for an inline or a coded report.</summary>
            private int? _id;

            /// <summary>The report's root entity.</summary>
            private string _root = string.Empty;

            /// <summary>The report's title in the request's content slot; null for a coded report.</summary>
            private string? _title;

            /// <summary>The tenant's settings.</summary>
            private TenantSettings Settings => engine._accessor.Current.TenantSettings
                ?? throw new InvalidOperationException("The tenant's settings are not loaded in this scope, so a report has no schema to run against.");

            /// <summary>The content slot the report runs in, 1 to 3: a background export's requester's, else the request's.</summary>
            private int Slot => ContentSlots.Of(engine._accessor.Current);

            /// <summary>The report's plan, once planned.</summary>
            private ReportPlan Plan
            {
                get => field ?? throw new InvalidOperationException("The report is not planned yet.");
                set;
            }

            /// <summary>The report's document, once loaded; normalized when it was validated.</summary>
            private ReportDocument Document
            {
                get => field ?? throw new InvalidOperationException("The report is not loaded yet.");
                set;
            }

            /// <summary>
            ///     Whether only a developer can fix the document: a standard report, a named inline
            ///     report, or a document built in code. Its measure failures answer 500.
            /// </summary>
            private bool DeveloperOwned { get; set; }

            /// <summary>How the logs name the report: its id, an inline report's name, the key of the coded report whose action runs it, or its root.</summary>
            private string Label => source switch
            {
                ReportSource.Stored stored => stored.Id.ToString(CultureInfo.InvariantCulture),
                ReportSource.Inline { Name: string name } => name,
                ReportSource.Code when CodedReportRun.Current is CodedReportRun coded => coded.Report.Key,
                _ => _root,
            };

            /// <summary>Whether the report was built in code, so its one page must hold every row.</summary>
            private bool Coded => source is ReportSource.Code;

            /// <summary>Runs the report.</summary>
            /// <param name="activity">The run's span; null when nothing listens.</param>
            /// <param name="cancellationToken">Cancels the run and its statements.</param>
            /// <returns>The result.</returns>
            public async Task<ReportResult> ExecuteAsync(Activity? activity, CancellationToken cancellationToken)
            {
                // --- The page, refused before any round trip ---
                ReportPage asked = Asked();

                // --- 1-3. The report, the root's grant, the arguments and their defaults ---
                ReportArguments sorted = await PrepareAsync(activity, cancellationToken).ConfigureAwait(false);

                // --- 4-6. The statement under the caller's filter, compiled and executed in one round trip ---
                Executed executed = await ReadAsync(sorted, asked, exportCap: null, cancellationToken).ConfigureAwait(false);

                // --- The answer: a pivot's cube, rolled up in C#; any other kind's table ---
                return Kind == ReportKind.Pivot
                    ? ShapePivot(sorted, executed, cancellationToken)
                    : Shape(sorted, asked, executed);
            }

            /// <summary>
            ///     Prepares the run's statements: loads and plans the report, checks the root's grant,
            ///     sorts the arguments and evaluates their defaults.
            /// </summary>
            /// <param name="activity">The run's span; null when nothing listens.</param>
            /// <param name="cancellationToken">Cancels the round trips.</param>
            /// <returns>The sorted arguments, their defaults bound.</returns>
            private async Task<ReportArguments> PrepareAsync(Activity? activity, CancellationToken cancellationToken)
            {
                // --- 1. The report: who may see it, its document, its plan ---
                await LoadAsync(cancellationToken).ConfigureAwait(false);
                _ = activity?.SetTag(ReportTelemetryNames.KindActivityTag, ReportMetrics.KindName(Kind!.Value));

                // --- The root's grant: a run never reads what its caller may not ---
                _ = await engine._evaluator.RequireAsync(_root, AccessActions.Read, cancellationToken).ConfigureAwait(false);

                // --- 2. The arguments, sorted; 3. the defaults, evaluated in one round trip ---
                var sorted = ReportArguments.Sort(Document.Parameters, arguments);
                if (sorted.HasDefaults)
                {
                    await DefaultsAsync(sorted, cancellationToken).ConfigureAwait(false);
                }

                return sorted;
            }

            /// <summary>
            ///     Loads the report, checks the root's grant and sorts the arguments without reading a row:
            ///     what a background export checks before it is queued, so a job never starts for a report
            ///     its caller cannot run or arguments that cannot bind.
            /// </summary>
            /// <param name="cancellationToken">Cancels the load.</param>
            /// <returns>
            ///     The report's kind; its title in the request's content slot, null for a report built in
            ///     code; and the entities whose read its run asks for: its root, and each one a clause or
            ///     a tree's attribute reads beyond its related projection.
            /// </returns>
            /// <exception cref="ForbiddenException">The caller may not read the root, or a path of the report.</exception>
            /// <exception cref="ValidationException">An argument does not bind.</exception>
            public async Task<(ReportKind Kind, string? Title, IReadOnlyList<string> Reads)> DescribeAsync(CancellationToken cancellationToken)
            {
                await LoadAsync(cancellationToken).ConfigureAwait(false);
                await engine._unattended.RequireGrantAsync(new SecurableRef(_root, AccessActions.Read), cancellationToken).ConfigureAwait(false);

                // The arguments refuse as a run's would, at their keys; their defaults wait for the job.
                _ = ReportArguments.Sort(Document.Parameters, arguments);

                // --- What the run reads, from the paths its traversal checks walk, in their order ---
                UnattendedText[] texts =
                [
                    new UnattendedText(Plan.Root.Name, Plan.Discovery.Paths),
                    .. Plan.Members.Select(static member => new UnattendedText(member.Root.Name, member.Reads, member.Under)),
                ];
                IReadOnlyList<string> reads = await engine._reads.OfAsync(_root, texts, cancellationToken).ConfigureAwait(false);
                return (Kind!.Value, _title, reads);
            }

            /// <summary>The page the run returns: a coded report's one page of the most rows, else the request's, else the default.</summary>
            /// <returns>The page.</returns>
            /// <exception cref="BadRequestException">The skip is negative, or the take is not positive.</exception>
            /// <exception cref="LimitExceededException">The take exceeds the most a page holds.</exception>
            private ReportPage Asked()
            {
                ReportsOptions options = engine.Options;
                if (Coded)
                {
                    return new ReportPage(0, options.MaxTake, IncludeCount: false);
                }

                ReportPage asked = page ?? new ReportPage(0, options.DefaultTake, IncludeCount: false);
                return asked.Skip < 0
                    ? throw new BadRequestException("The skip must be zero or more.", new Dictionary<string, object?>(StringComparer.Ordinal) { ["skip"] = asked.Skip })
                    : asked.Take < 1
                    ? throw new BadRequestException("The take must be one or more.", new Dictionary<string, object?>(StringComparer.Ordinal) { ["take"] = asked.Take })
                    : asked.Take > options.MaxTake ? throw LimitExceeded(LimitNames.MaxTake, asked.Take, options.MaxTake) : asked;
            }

            /// <summary>Loads, validates and plans the report, as its source says.</summary>
            /// <param name="cancellationToken">Cancels the load.</param>
            /// <returns>A task that completes when the report is planned.</returns>
            private async Task LoadAsync(CancellationToken cancellationToken)
            {
                TenantSettings settings = Settings;
                int tenantId = engine._accessor.Current.RequireTenant().Id;
                if (source is ReportSource.Stored stored)
                {
                    // --- Loaded under the caller's Read on the reports, or through a dashboard; its document checked only by planning and compiling it ---
                    Report row = await StoredAsync(stored.Id, stored.DashboardId, cancellationToken).ConfigureAwait(false);
                    (_id, _root, Kind, DeveloperOwned) = (row.Id, row.Root, row.Kind, row.OwnerId is null);
                    _title = Titled(row);
                    if (!ReportDocuments.TryParse(row.DefinitionJson, out ReportDocument? document, out ReportProblem? problem))
                    {
                        throw Invalid([problem!]);
                    }

                    if (!QueryexLanguage.IsSupported(row.QueryexVersion))
                    {
                        throw Invalid([ReportProblem.Of(ReportValidationCodes.QueryexVersionUnsupported, string.Empty, ("version", row.QueryexVersion))]);
                    }

                    Document = document!;
                    Planned(
                        ReportPlanKey.Stored(tenantId, row.Id, row.ModifiedAt, settings.Shape, Slot),
                        new ReportPlanRequest(_root, row.Kind, document!, settings.Shape, Slot, row.QueryexVersion));
                }
                else if (source is ReportSource.Inline inline)
                {
                    // --- Validated in full on every run: its problems are its user's to fix ---
                    (_root, Kind, DeveloperOwned) = (inline.Root ?? string.Empty, inline.Kind, inline.Name is not null);
                    _title = inline.Title is string title && !string.IsNullOrWhiteSpace(title)
                        ? ReportTitles.Cut(title)
                        : engine._collaborators.Titles.Default(_root, inline.Kind, settings, Slot - 1);
                    Validated(inline.Document, tenantId, settings);
                }
                else if (source is ReportSource.Code code)
                {
                    // --- Validated as an inline document; a problem is a developer's defect ---
                    (_root, Kind, DeveloperOwned) = (code.Root ?? string.Empty, code.Kind, true);
                    Validated(code.Document, tenantId, settings);
                }
                else
                {
                    throw new InvalidOperationException($"The source {source.GetType().Name} is not a report source.");
                }
            }

            /// <summary>Validates an inline or a coded document in full, then plans it.</summary>
            /// <param name="document">The document.</param>
            /// <param name="tenantId">The tenant.</param>
            /// <param name="settings">The tenant's settings.</param>
            private void Validated(ReportDocument document, int tenantId, TenantSettings settings)
            {
                ArgumentNullException.ThrowIfNull(document);
                ReportValidation validation = engine._collaborators.Validator.Validate(_root, Kind!.Value, document, settings.Shape);
                if (validation.Problems.Count > 0 || validation.Document is not ReportDocument normalized)
                {
                    throw Invalid(validation.Problems);
                }

                // The cache keys on the normalized document, so whitespace and member order never split it.
                Document = normalized;
                Planned(
                    ReportPlanKey.Document(tenantId, _root, Kind.Value, normalized, settings.Shape, Slot),
                    new ReportPlanRequest(_root, Kind.Value, normalized, settings.Shape, Slot, validation.QueryexVersion));
            }

            /// <summary>Plans the document, through the plan cache.</summary>
            /// <param name="key">The plan's key.</param>
            /// <param name="request">What to plan.</param>
            private void Planned(ReportPlanKey key, ReportPlanRequest request)
            {
                ReportPlanning planning = engine._collaborators.Plans.GetOrPlan(key, () => engine._collaborators.Compiler.Plan(request));
                if (planning.Problems.Count > 0)
                {
                    throw Invalid(planning.Problems);
                }

                // Planning reports every term it leaves out, so a plan without a problem is complete.
                Plan = planning.Plan is { Complete: true } plan
                    ? plan
                    : throw new InvalidOperationException($"Planning a {Kind} report over {_root} found no problem but left it unplanned.");
            }

            /// <summary>The stored report's title in the request's content slot, else its first slot's.</summary>
            /// <param name="row">The stored report.</param>
            /// <returns>The title.</returns>
            private string? Titled(Report row)
            {
                string? slotted = Slot switch
                {
                    2 => row.Title2,
                    3 => row.Title3,
                    _ => row.Title1,
                };
                return string.IsNullOrWhiteSpace(slotted) ? row.Title1 : slotted;
            }

            /// <summary>
            ///     Evaluates the applied defaults in one constant statement, under the report's query
            ///     language version and in the request's context, so they read the clock and the user
            ///     the report's statement reads.
            /// </summary>
            /// <param name="sorted">The sorted arguments, whose defaults are bound.</param>
            /// <param name="cancellationToken">Cancels the round trip.</param>
            /// <returns>A task that completes when the defaults are bound.</returns>
            private async Task DefaultsAsync(ReportArguments sorted, CancellationToken cancellationToken)
            {
                // --- Compiled first: a default that no longer compiles is the document's problem, at its member ---
                IReadOnlyList<(int Index, ConstantItem Item)> defaults = sorted.Defaults;
                ConstantItem[] items = [.. defaults.Select(static entry => entry.Item)];
                QueryexResult<CompiledQuery> compiled = engine._collaborators.Engine.EvaluateConstant(items, new ConstantCompilationOptions
                {
                    Schema = engine._database.Schema,
                    QueryexVersion = Plan.QueryexVersion,
                    HasUser = engine._database.Context.UserId is not null,
                    Limits = QueryexProfiles.ReportLimits,
                });
                if (compiled.Diagnostics.Count > 0)
                {
                    throw Invalid([.. compiled.Diagnostics.Select(diagnostic => ReportPlan.Invalid(
                        diagnostic,
                        ConstantIndex(diagnostic.Location) is int item && item < defaults.Count
                            ? string.Create(CultureInfo.InvariantCulture, $"/parameters/{defaults[item].Index}/default")
                            : "/parameters",
                        diagnostic.Span))]);
                }

                // --- One Read round trip ---
                BatchResult<QueryRowSet>? row = null;
                QueryRowSet values = await TranslatedAsync(() => engine._runner.RunAsync(
                    BatchPurpose.Read,
                    (_, batch) =>
                    {
                        batch.Limits = QueryexProfiles.ReportLimits;
                        batch.CommandTimeout = engine.Options.CommandTimeout;
                        row = batch.EvaluateConstant(items, Plan.QueryexVersion);
                        return ValueTask.CompletedTask;
                    },
                    (_, _) => row!.Value,
                    cancellationToken)).ConfigureAwait(false);
                engine._accessor.Current.ApplyCultures();
                sorted.ApplyDefaults(values);
            }

            /// <summary>
            ///     The refusal of a document that fails at run, as its source answers it: a stored report's
            ///     as <c>400 query-invalid</c> at the members' pointers, logged; an inline report's as its
            ///     validation errors at <c>inline.document</c>; a coded document's as a 500, logged.
            /// </summary>
            /// <param name="problems">The problems.</param>
            /// <returns>The exception to throw.</returns>
            private Exception Invalid(IReadOnlyList<ReportProblem> problems)
            {
                string codes = string.Join(", ", problems.Select(static problem => problem.Arguments.GetValueOrDefault("code") as string ?? problem.Code).Distinct(StringComparer.Ordinal));
                switch (source)
                {
                    case ReportSource.Stored:
                        ReportsLog.DefinitionInvalidAtRun(engine._logger, LogLevel.Warning, Label, codes);
                        return new InvalidQueryException([.. problems.Select(Diagnostic)]);

                    case ReportSource.Inline:
                        return new ValidationException([.. problems.Select(static problem => new ValidationError(InlineDocument, problem.Code, problem.Arguments))]);

                    default:
                        ReportsLog.DefinitionInvalidAtRun(engine._logger, LogLevel.Error, Label, codes);
                        return new InvalidOperationException(string.Create(
                            CultureInfo.InvariantCulture,
                            $"A report document built in code over {_root} is invalid: {string.Join(", ", problems.Select(static problem => $"{problem.Code} at '{problem.Pointer}'"))}."));
                }
            }

            /// <summary>A limit's refusal, logged.</summary>
            /// <param name="limit">The limit's name.</param>
            /// <param name="actual">The count the run reached.</param>
            /// <param name="maximum">The limit's value.</param>
            /// <returns>The exception to throw.</returns>
            private LimitExceededException LimitExceeded(string limit, int actual, int maximum)
            {
                ReportsLog.LimitExceeded(engine._logger, Label, limit, actual, maximum);
                return new LimitExceededException(limit, actual, maximum);
            }

            /// <summary>
            ///     A measure's failure, as the document's owner answers it: <c>422 Report.MeasureFailed</c>
            ///     when its user can fix it, logged at information; else a 500, logged at error with the
            ///     failing cell.
            /// </summary>
            /// <param name="reason">The reason: <c>divide-by-zero</c> or <c>overflow</c>.</param>
            /// <param name="pointer">The failing measure's pointer; empty when the database raised it.</param>
            /// <param name="row">The failing cell's row captions; null when the database raised it.</param>
            /// <param name="column">The failing cell's column captions; null when it has none.</param>
            /// <param name="failure">The failure.</param>
            /// <returns>The exception to throw.</returns>
            private Exception MeasureFailed(string reason, string pointer, IReadOnlyList<string?>? row, IReadOnlyList<string?>? column, Exception failure)
            {
                if (!DeveloperOwned)
                {
                    ReportsLog.MeasureFailed(engine._logger, LogLevel.Information, Label, pointer, reason, string.Empty, failure);
                    Dictionary<string, object?> problem = new(StringComparer.Ordinal) { ["reason"] = reason, ["pointer"] = pointer };
                    if (row is not null)
                    {
                        problem["row"] = row;
                    }

                    if (column is not null)
                    {
                        problem["column"] = column;
                    }

                    return new ValidationException([new ValidationError(ValidationPath.Root, ReportValidationCodes.MeasureFailed, problem)]);
                }

                // Only the trace id reaches the caller; the log names the cell.
                string cell = row is null ? string.Empty : $", at row [{string.Join(" / ", row)}] and column [{string.Join(" / ", column ?? [])}]";
                ReportsLog.MeasureFailed(engine._logger, LogLevel.Error, Label, pointer, reason, cell, failure);
                return new InvalidOperationException($"A measure of a report only a developer can fix failed: {reason}.", failure);
            }

            /// <summary>The item index of a constant statement's diagnostic location, such as <c>Constant[2]</c>.</summary>
            /// <param name="location">The location.</param>
            /// <returns>The index; null for another location, or none.</returns>
            private static int? ConstantIndex(string? location)
            {
                const string Prefix = "Constant[";
                return location is not null
                    && location.StartsWith(Prefix, StringComparison.Ordinal)
                    && location.EndsWith(']')
                    && int.TryParse(location.AsSpan(Prefix.Length, location.Length - Prefix.Length - 1), NumberStyles.None, CultureInfo.InvariantCulture, out int index)
                    ? index
                    : null;
            }
        }
    }
}
