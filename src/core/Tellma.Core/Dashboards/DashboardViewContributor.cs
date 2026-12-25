// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Crud.Query;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §6.1 and §6.2: the view extra tells the page, before any widget runs, which tiles
    // the caller may see and what each stored report is. It is three statements of the details
    // batch over the visible dashboards' ids, so it adds no round trip. The first reads every
    // widget with its report's summary columns through the widget's navigation, with no access
    // filter on the reports, since reading the dashboard authorises them (spec 0033 §8.2). The
    // extra carries each report's summary; the stack's default details expansion (Widgets.Report)
    // separately puts the same reports' related projection among the read's related entities,
    // which reading the dashboard authorises likewise. The second reads the same reports'
    // definition documents, whose parameters the summaries carry: a JSON column is no member of
    // the query schema, so no query reads it through a navigation. The third reads, under the
    // caller's Read decision on the reports, which of those reports the caller reads directly; an
    // unrestricted or a denied decision needs no statement. A tile's missing access is the
    // caller's Read decision on its report's root, from the permission set the read was composed
    // under; a child root composes its owner's decision, and the pair named is the decision's own.
    /// <summary>
    ///     Produces the dashboards' <c>view</c> details extra, a <see cref="DashboardView" />: every
    ///     widget of the visible dashboards, each stored report's widget with its report's summary
    ///     and the access the caller lacks to read its data.
    /// </summary>
    /// <param name="schemas">The model's query schemas, which the reads are rooted in.</param>
    /// <param name="metadata">The model's entity metadata.</param>
    [DetailsExtras(DashboardView.ExtraName)]
    internal sealed class DashboardViewContributor(QueryexSchemaProvider schemas, IEntityMetadataProvider metadata) : IDetailsContributor<Dashboard>
    {
        /// <summary>The widget's own columns the extra reads.</summary>
        private static readonly string[] OwnColumns =
        [
            nameof(DashboardWidget.Id),
            nameof(DashboardWidget.DashboardId),
            nameof(DashboardWidget.ReportId),
        ];

        /// <summary>
        ///     The report's columns a summary holds, each read when the tenant's schema holds it; the
        ///     definition document, whose parameters it also holds, is read by a statement of its own.
        /// </summary>
        private static readonly string[] ReportColumns =
        [
            nameof(Report.Id),
            nameof(Report.Title1),
            nameof(Report.Title2),
            nameof(Report.Title3),
            nameof(Report.Description1),
            nameof(Report.Description2),
            nameof(Report.Description3),
            nameof(Report.Kind),
            nameof(Report.Root),
            nameof(Report.IsActive),
        ];

        /// <summary>Adds the extra when the read includes it.</summary>
        /// <param name="plan">The details plan.</param>
        /// <param name="requested">The extras the read includes that this contributor declares.</param>
        public void Contribute(DetailsPlan<Dashboard> plan, IReadOnlySet<string> requested)
        {
            ArgumentNullException.ThrowIfNull(plan);
            ArgumentNullException.ThrowIfNull(requested);
            if (!requested.Contains(DashboardView.ExtraName))
            {
                return;
            }

            TenantSettings settings = plan.Context.TenantSettings
                ?? throw new InvalidOperationException("The read's context carries no tenant settings, so the view extra has no schema to compose under.");
            QueryexSchemaMap map = schemas.Map(settings.Shape);
            EntityMetadata widget = metadata.Get(typeof(DashboardWidget));
            var shape = DashboardReadThrough.Shape.Of(metadata);
            EntityDescriptor reportDescriptor = map.Schema.FindEntity(metadata.Get(typeof(Report)).Name)
                ?? throw new InvalidOperationException("The query schema declares no stored reports, so the view extra has no summaries to read.");

            // --- Statement 1: every widget of the visible dashboards, a stored report's with its summary ---
            string[] reportColumns = [.. ReportColumns
                .Where(column => SchemaLookup.Property(reportDescriptor, column) is not null)
                .Select(column => $"{shape.ReportNavigation}.{column}")];
            QuerySpec widgets = new()
            {
                Root = map.Descriptor(widget),
                Select = string.Join(", ", [.. OwnColumns, .. reportColumns]),
                OrderBy = $"{nameof(DashboardWidget.DashboardId)}, {nameof(DashboardWidget.Id)}",
                Restrictions = [new KeySetRestriction(nameof(DashboardWidget.DashboardId), plan.IdsSource.Name)],
            };

            // --- Statement 2: the definition documents of the stored reports the widgets show ---
            BatchResult<RawResult> documents = plan.AddRead(
                $"""
                SELECT [r].[Id], [r].[DefinitionJson] FROM [core].[Reports] AS [r]
                WHERE [r].[Id] IN (
                    SELECT [w].[ReportId] FROM [core].[DashboardWidgets] AS [w]
                    INNER JOIN {plan.IdsSource} AS [k] ON [k].[Id] = [w].[DashboardId]);
                """,
                new SqlOptions(resultSets: 1));

            // --- Statement 3: the shown reports the caller reads directly, unless the decision settles it alone ---
            AccessDecision read = plan.Decide(CoreResources.Report, AccessActions.Read);
            BatchResult<RowPage>? readable = read.Outcome != AccessOutcome.Filtered
                ? null
                : plan.AddRead(
                    new QuerySpec
                    {
                        Root = map.Descriptor(widget),
                        Select = nameof(DashboardWidget.ReportId),
                        Filter = FilterTree.Via(shape.ReportNavigation, read.Filter!),
                        Restrictions = [new KeySetRestriction(nameof(DashboardWidget.DashboardId), plan.IdsSource.Name)],
                    },
                    arguments: null);

            // --- The extra, computed once all three statements ran ---
            Dictionary<string, SecurableRef?> missing = new(StringComparer.OrdinalIgnoreCase);
            SecurableRef? Missing(string root)
            {
                if (!missing.TryGetValue(root, out SecurableRef? lacked))
                {
                    AccessDecision decision = plan.Decide(root, AccessActions.Read);
                    lacked = decision.Outcome == AccessOutcome.Denied ? new SecurableRef(decision.Resource, decision.Action) : null;
                    missing[root] = lacked;
                }

                return lacked;
            }

            plan.AddComputedExtra<DashboardWidget, DashboardView>(
                DashboardView.ExtraName,
                widgets,
                arguments: null,
                (visible, rows, related) => View(
                    visible,
                    rows,
                    Reports(related),
                    Documents(documents.Value),
                    read.Outcome switch
                    {
                        AccessOutcome.Unrestricted => null,
                        AccessOutcome.Denied => [],
                        AccessOutcome.Filtered => ReadableIds(readable!.Value),
                        _ => throw new InvalidOperationException($"The access outcome {read.Outcome} is not known."),
                    },
                    Missing));
        }

        /// <summary>The view of the rows read.</summary>
        /// <param name="visible">The visible dashboards, in request order.</param>
        /// <param name="rows">Their widgets, by dashboard then id.</param>
        /// <param name="reports">The stored reports the widgets show, by id.</param>
        /// <param name="documents">Their definition documents, by report id.</param>
        /// <param name="readable">The reports the caller reads directly; null when the caller reads every report.</param>
        /// <param name="missing">The securable the caller lacks to read a root's data; null when the caller reads it.</param>
        /// <returns>The view.</returns>
        internal static DashboardView View(
            IReadOnlyList<Dashboard> visible,
            IReadOnlyList<DashboardWidget> rows,
            IReadOnlyDictionary<int, Report> reports,
            IReadOnlyDictionary<int, string> documents,
            IReadOnlySet<int>? readable,
            Func<string, SecurableRef?> missing)
        {
            ArgumentNullException.ThrowIfNull(visible);
            ArgumentNullException.ThrowIfNull(rows);
            ArgumentNullException.ThrowIfNull(reports);
            ArgumentNullException.ThrowIfNull(documents);
            ArgumentNullException.ThrowIfNull(missing);

            // --- The widgets by dashboard in request order, each dashboard's by id ---
            Dictionary<int, int> order = [];
            foreach (Dashboard dashboard in visible)
            {
                _ = order.TryAdd(dashboard.Id, order.Count);
            }

            List<DashboardWidgetView> views = new(rows.Count);
            foreach (DashboardWidget row in rows.OrderBy(row => order.GetValueOrDefault(row.DashboardId, int.MaxValue)).ThenBy(static row => row.Id))
            {
                // A widget of another type, or of a coded report, has no summary: the client decides its access.
                if (row.ReportId is not int reportId || !reports.TryGetValue(reportId, out Report? report))
                {
                    views.Add(new DashboardWidgetView(row.Id, MissingAccess: null, Report: null));
                    continue;
                }

                // A document that no longer binds shows no parameters; its run reports the problem.
                IReadOnlyList<ReportParameter> parameters = documents.TryGetValue(reportId, out string? json) && ReportDocuments.TryParse(json, out ReportDocument? document, out _)
                    ? document!.Parameters ?? []
                    : [];
                WidgetReportSummary summary = new(
                    report.Id,
                    report.Title1,
                    report.Title2,
                    report.Title3,
                    report.Description1,
                    report.Description2,
                    report.Description3,
                    report.Kind,
                    report.Root,
                    parameters,
                    report.IsActive,
                    Readable: readable is null || readable.Contains(report.Id));
                views.Add(new DashboardWidgetView(row.Id, missing(report.Root), summary));
            }

            return new DashboardView(views);
        }

        /// <summary>The stored reports among the related entities, by id.</summary>
        /// <param name="related">The related entities of the widgets' read.</param>
        /// <returns>The reports.</returns>
        private static Dictionary<int, Report> Reports(RelatedEntities related)
        {
            return related.Sets.Values
                .SelectMany(static set => set.Entities)
                .OfType<Report>()
                .GroupBy(static report => report.Id)
                .ToDictionary(static group => group.Key, static group => group.First());
        }

        /// <summary>The definition documents the documents' statement read, by report id.</summary>
        /// <param name="result">The statement's result.</param>
        /// <returns>The documents.</returns>
        private static Dictionary<int, string> Documents(RawResult result)
        {
            // The statement selects the id, then the document, which is never null.
            QueryRowSet rows = result.ResultSets[0];
            int[] ids = (int[])rows.GetBuffer(0);
            string[] definitions = (string[])rows.GetBuffer(1);
            Dictionary<int, string> documents = new(rows.RowCount);
            for (int row = 0; row < rows.RowCount; row++)
            {
                documents[ids[row]] = definitions[row];
            }

            return documents;
        }

        /// <summary>The reports a readable widgets' read found.</summary>
        /// <param name="page">The read's page.</param>
        /// <returns>The reports' ids.</returns>
        private static HashSet<int> ReadableIds(RowPage page)
        {
            QueryRowSet rows = page.Rows;
            Array buffer = rows.GetBuffer(0);
            HashSet<int> ids = [];
            for (int row = 0; row < rows.RowCount; row++)
            {
                if (!rows.IsNull(0, row))
                {
                    _ = ids.Add(Convert.ToInt32(buffer.GetValue(row), System.Globalization.CultureInfo.InvariantCulture));
                }
            }

            return ids;
        }
    }
}
