// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.TableTypes;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §6.3 implements spec 0033 §5.7. The read-through's tree is rooted at the reports:
    // a widget of the named dashboard shows the report, and the caller's Read decision on the
    // dashboards admits that dashboard. The decision comes from the cached permission set, so the
    // tree costs no I/O; it is asked for once per scope. The dashboard's id stays the caller's
    // parameter, never a literal, so every caller with the same permission shape shares one plan.
    // DashboardsUsing seeks IX_DashboardWidgets_ReportId without the caller's filter, so a delete
    // learns of every dashboard that shows its report, and names only those the caller reads.
    /// <summary>
    ///     The dashboards' read-through: the reports a dashboard's widgets show, which a run may read
    ///     through the dashboard, and the dashboards that show given reports. One per scope.
    /// </summary>
    /// <param name="evaluator">The scope's access evaluator, which decides the caller's Read on the dashboards.</param>
    /// <param name="securables">The securable registry, which holds the dashboards' Read securable.</param>
    /// <param name="runner">The guarded batch runner, which reads the widgets and the dashboards.</param>
    /// <param name="metadata">The model's entity metadata, which names the widgets' entity and navigations.</param>
    /// <param name="accessor">The request's context: the tenant's settings and the content slot.</param>
    /// <param name="time">The clock a decision is taken at.</param>
    internal sealed class DashboardReadThrough(
        AccessEvaluator evaluator,
        ISecurableRegistry securables,
        IGuardedBatchRunner runner,
        IEntityMetadataProvider metadata,
        IRequestContextAccessor accessor,
        TimeProvider time) : IDashboardReadThrough
    {
        /// <summary>The most dashboards named per report.</summary>
        public const int MaxDashboardsPerReport = 20;

        /// <summary>The trees already built in this scope, by the dashboard's parameter.</summary>
        private readonly Dictionary<string, FilterTree?> _trees = new(StringComparer.Ordinal);

        /// <summary>The caller's Read decision on the dashboards, once asked for.</summary>
        private Task<AccessDecision>? _decision;

        /// <inheritdoc />
        public async Task<FilterTree?> ReadThroughAsync(string dashboardParameter)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(dashboardParameter);
            if (_trees.TryGetValue(dashboardParameter, out FilterTree? built))
            {
                return built;
            }

            // --- The caller's decision, once per scope; a denial reads through no dashboard ---
            _decision ??= evaluator.EvaluateAsync(CoreResources.Dashboard, AccessActions.Read);
            AccessDecision decision = await _decision.ConfigureAwait(false);
            FilterTree? tree = decision.Outcome == AccessOutcome.Denied ? null : Tree(Shape.Of(metadata), dashboardParameter, decision.Filter);
            _trees[dashboardParameter] = tree;
            return tree;
        }

        /// <inheritdoc />
        public async Task<IReadOnlyList<(int ReportId, int Id, string? Title)>> DashboardsUsing(IReadOnlyList<int> reportIds)
        {
            ArgumentNullException.ThrowIfNull(reportIds);
            int[] distinct = [.. reportIds.Where(static id => id > 0).Distinct().Order()];
            if (distinct.Length == 0)
            {
                return [];
            }

            // --- The title column of the request's content slot, when the tenant's shape admits it ---
            RequestContext context = accessor.Current;
            int slot = Math.Clamp(context.ContentLanguageIndex, 1, ReportTitles.Slots(context.TenantSettings));
            string titleColumn = slot == 1 ? nameof(Dashboard.Title) : nameof(Dashboard.Title) + slot.ToString(System.Globalization.CultureInfo.InvariantCulture);

            BatchResult<RawResult>? pairs = null;
            BatchResult<EntityQueryResult<Dashboard>>? readable = null;
            return await runner.RunAsync(
                BatchPurpose.Read,
                (user, batch) =>
                {
                    (pairs, readable) = Compose(user, batch, distinct, titleColumn);
                    return ValueTask.CompletedTask;
                },
                (_, _) => Read(pairs!.Value, readable?.Value, titleColumn),
                CancellationToken.None).ConfigureAwait(false);
        }

        /// <summary>The read-through's tree, rooted at the reports.</summary>
        /// <param name="shape">The widgets' entity and navigations.</param>
        /// <param name="dashboardParameter">The name of the query parameter that holds the dashboard's id.</param>
        /// <param name="filter">The caller's Read filter on the dashboards; null when the decision is unrestricted.</param>
        /// <returns>The tree.</returns>
        internal static FilterTree Tree(Shape shape, string dashboardParameter, FilterTree? filter)
        {
            ArgumentNullException.ThrowIfNull(shape);
            ArgumentException.ThrowIfNullOrWhiteSpace(dashboardParameter);
            var named = FilterTree.Leaf($"{nameof(DashboardWidget.DashboardId)} = {dashboardParameter}");
            FilterTree inner = filter is null ? named : FilterTree.And([named, FilterTree.Via(shape.DashboardNavigation, filter)]);
            return FilterTree.Exists(shape.Widget, shape.ReportNavigation, inner);
        }

        /// <summary>
        ///     Composes the two statements: the first twenty dashboards by id that show each report,
        ///     read with no filter, and those of them the caller's Read decision admits, with their titles.
        /// </summary>
        /// <param name="user">The connected user.</param>
        /// <param name="batch">The batch.</param>
        /// <param name="reportIds">The reports, distinct and positive.</param>
        /// <param name="titleColumn">The title column of the request's content slot.</param>
        /// <returns>The pairs' statement, and the readable dashboards' query; null when the caller reads no dashboard.</returns>
        private (BatchResult<RawResult> Pairs, BatchResult<EntityQueryResult<Dashboard>>? Readable) Compose(
            ConnectedUser user, IDataBatch batch, int[] reportIds, string titleColumn)
        {
            // --- The pairs, the dashboards among them kept for the second statement ---
            SqlIdentifier reports = batch.Tvp([.. reportIds.Select(static id => new IdList { Id = id })]);
            SqlIdentifier dashboards = batch.DeclareIdTable();
            BatchResult<RawResult> pairs = batch.Sql(
                $"""
                INSERT INTO {dashboards} ([Id])
                SELECT DISTINCT P.[DashboardId] FROM (
                    SELECT W.[DashboardId], DENSE_RANK() OVER (PARTITION BY W.[ReportId] ORDER BY W.[DashboardId]) AS [Rank]
                    FROM [core].[DashboardWidgets] AS W WHERE W.[ReportId] IN (SELECT R.[Id] FROM {reports} AS R)) AS P
                WHERE P.[Rank] <= {MaxDashboardsPerReport};
                SELECT DISTINCT P.[ReportId], P.[DashboardId] FROM (
                    SELECT W.[ReportId], W.[DashboardId], DENSE_RANK() OVER (PARTITION BY W.[ReportId] ORDER BY W.[DashboardId]) AS [Rank]
                    FROM [core].[DashboardWidgets] AS W WHERE W.[ReportId] IN (SELECT R.[Id] FROM {reports} AS R)) AS P
                WHERE P.[Rank] <= {MaxDashboardsPerReport}
                ORDER BY P.[ReportId], P.[DashboardId];
                """,
                new SqlOptions(resultSets: 1));

            // --- The dashboards the caller reads, under the caller's Read decision ---
            AccessDecision decision = securables.Find(CoreResources.Dashboard, AccessActions.Read) is SecurableDescriptor read
                ? evaluator.DecideFrom(user.Access, read, time.GetUtcNow())
                : AccessDecision.Deny(CoreResources.Dashboard, AccessActions.Read);
            BatchResult<EntityQueryResult<Dashboard>>? readable = decision.IsAllowed
                ? batch.Query(new EntityQuery<Dashboard>
                {
                    Select = titleColumn == nameof(Dashboard.Title) ? nameof(Dashboard.Title) : $"{nameof(Dashboard.Title)}, {titleColumn}",
                    Filter = decision.Filter,
                    Restrictions = [new KeySetRestriction(nameof(Dashboard.Id), dashboards.Name)],
                })
                : null;
            return (pairs, readable);
        }

        /// <summary>The pairs, each with its dashboard's title in the content slot when the caller reads the dashboard.</summary>
        /// <param name="pairs">The pairs' statement's result.</param>
        /// <param name="readable">The dashboards the caller reads; null for none.</param>
        /// <param name="titleColumn">The title column of the request's content slot.</param>
        /// <returns>One entry per report and dashboard, by report then dashboard.</returns>
        private static List<(int ReportId, int Id, string? Title)> Read(RawResult pairs, EntityQueryResult<Dashboard>? readable, string titleColumn)
        {
            // A slot's twin left empty falls back to the first slot's title, as a display name does.
            Dictionary<int, string> titles = readable?.Entities.ToDictionary(
                static dashboard => dashboard.Id,
                dashboard => Slot(dashboard, titleColumn) is { Length: > 0 } text ? text : dashboard.Title) ?? [];
            QueryRowSet set = pairs.ResultSets[0];
            int[] reportIds = (int[])set.GetBuffer(0);
            int[] dashboardIds = (int[])set.GetBuffer(1);
            List<(int, int, string?)> entries = new(set.RowCount);
            for (int row = 0; row < set.RowCount; row++)
            {
                entries.Add((reportIds[row], dashboardIds[row], titles.GetValueOrDefault(dashboardIds[row])));
            }

            return entries;
        }

        /// <summary>A dashboard's title in a column.</summary>
        /// <param name="dashboard">The dashboard.</param>
        /// <param name="column">The title column.</param>
        /// <returns>The title.</returns>
        private static string? Slot(Dashboard dashboard, string column)
        {
            return column switch
            {
                nameof(Dashboard.Title2) => dashboard.Title2,
                nameof(Dashboard.Title3) => dashboard.Title3,
                _ => dashboard.Title,
            };
        }

        /// <summary>The names the read-through's tree is written in: the widgets' entity and its two navigations.</summary>
        /// <param name="Widget">The widgets' entity name, <c>core.DashboardWidget</c>.</param>
        /// <param name="ReportNavigation">The widget's navigation to its stored report.</param>
        /// <param name="DashboardNavigation">The widget's navigation to its dashboard.</param>
        internal sealed record Shape(string Widget, string ReportNavigation, string DashboardNavigation)
        {
            /// <summary>The names, from the model.</summary>
            /// <param name="metadata">The model's entity metadata.</param>
            /// <returns>The names.</returns>
            public static Shape Of(IEntityMetadataProvider metadata)
            {
                ArgumentNullException.ThrowIfNull(metadata);
                EntityMetadata widget = metadata.Get(typeof(DashboardWidget));
                return new Shape(widget.Name, Navigation(widget, nameof(DashboardWidget.ReportId)), Navigation(widget, nameof(DashboardWidget.DashboardId)));
            }

            /// <summary>The navigation of one of the widget's foreign keys.</summary>
            /// <param name="widget">The widgets' metadata.</param>
            /// <param name="foreignKey">The foreign key's property name.</param>
            /// <returns>The navigation.</returns>
            private static string Navigation(EntityMetadata widget, string foreignKey)
            {
                return widget.References.FirstOrDefault(reference => string.Equals(reference.ForeignKey.Name, foreignKey, StringComparison.Ordinal))?.Navigation
                    ?? throw new InvalidOperationException($"The entity {widget.Name} has no navigation through {foreignKey}.");
            }
        }
    }
}
