// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §5: the dashboards' save rules run in the save's first round trip, which reads the
    // stored reports the payload's widgets show in two ways. Every id reads under the saver's read
    // grant, with every property, which says both which reports the saver reads and what they
    // declare. Only the reports a widget keeps (a stored widget of the same id and dashboard already
    // shows the report) read unfiltered as well, so a kept widget's bindings are judged though the
    // saver reads its report only through this dashboard. No other report the saver cannot read has
    // its row read at all, so refusing one costs what refusing a missing id costs, and its refusal
    // is the platform's reference check's Fk.NotFound alone (spec 0015 §6). An update that leaves its
    // widgets out loads its stored widgets in the same round; when it changes the parameters, their
    // bindings are judged as kept, their reports read in a second round. The saver's decisions on
    // the coded reports' securables come from the cached permission set.
    /// <summary>The dashboards' save rules: the refresh intervals, the parameters, and each widget's type, subject, access, cell, settings and bindings.</summary>
    /// <param name="types">The registered widget types.</param>
    /// <param name="coded">The coded reports.</param>
    /// <param name="reports">The reports' stack collaborators, whose document validator judges the parameters' displays.</param>
    /// <param name="evaluator">The scope's access evaluator, which decides the saver's coded report securables.</param>
    /// <param name="texts">The composed features' shared resources, which render a parameter's label key.</param>
    /// <param name="options">The dashboards' limits.</param>
    internal sealed class DashboardValidator(
        IWidgetTypeRegistry types,
        ICodedReportRegistry coded,
        ReportServiceDependencies reports,
        IAccessEvaluator evaluator,
        ResourceTexts texts,
        IOptions<DashboardOptions> options) : IEntityValidator<Dashboard>
    {
        /// <summary>The most ids one visibility filter lists, under the query language's list ceiling.</summary>
        private const int IdsPerFilter = 500;

        /// <summary>The rules.</summary>
        private readonly DashboardRules _rules = new(types, coded, reports.Validator, options.Value.MinRefreshMinutes);

        /// <inheritdoc />
        public async Task ValidateAsync(SaveContext<Dashboard> context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // --- Round 1: the stored reports the widgets show as the saver reads them, every property for the definitions ---
            int[] reportIds = Reports(context.Entities.SelectMany(static row => row.Widgets ?? []));
            List<ContextRef<IReadOnlyList<Report>>> visible = [.. reportIds.Chunk(IdsPerFilter)
                .Select(chunk => context.Loader.Visible<Report>(IdIn(chunk), select: null))];

            // --- Round 1: the reports the payload keeps, unfiltered: those a stored widget of the same id and dashboard already shows ---
            ContextRef<RawResult>? keptReports = Kept(context);

            // --- Round 1: the stored widgets of every update that leaves its widgets out ---
            int[] omitting = [.. Enumerable.Range(0, context.Entities.Count)
                .Where(index => !context.IsNew(index) && context.Entities[index].Widgets is null)
                .Select(index => context.Entities[index].Id)
                .Distinct()
                .Order()];
            ContextRef<IReadOnlyDictionary<int, IReadOnlyList<DashboardWidget>>>? storedWidgets = omitting.Length > 0
                ? context.Loader.ByParentIds<DashboardWidget, int>(omitting)
                : null;
            await context.Loader.LoadAsync().ConfigureAwait(false);

            Dictionary<int, Report> loaded = [];
            HashSet<int> readable = [];
            foreach (Report report in visible.SelectMany(static read => read.Value))
            {
                loaded[report.Id] = report;
                _ = readable.Add(report.Id);
            }

            if (keptReports is not null)
            {
                QueryRowSet rows = keptReports.Value.ResultSets[0];
                int[] ids = (int[])rows.GetBuffer(0);
                string[] definitions = (string[])rows.GetBuffer(1);
                for (int row = 0; row < rows.RowCount; row++)
                {
                    _ = loaded.TryAdd(ids[row], new Report { Id = ids[row], DefinitionJson = definitions[row] });
                }
            }

            // --- Round 2, only when such an update changes the parameters: the reports its stored widgets show ---
            Dictionary<int, IReadOnlyList<DashboardWidget>> rejudged = [];
            for (int index = 0; index < context.Entities.Count; index++)
            {
                Dashboard row = context.Entities[index];
                if (row.Widgets is null
                    && !context.IsNew(index)
                    && !string.Equals(row.ParametersJson, context.Before(index)?.ParametersJson, StringComparison.Ordinal)
                    && storedWidgets?.Value.GetValueOrDefault(row.Id) is { Count: > 0 } widgets)
                {
                    rejudged[index] = [.. widgets.OrderBy(static widget => widget.Id)];
                }
            }

            // Every stored widget's report is a kept one, so it reads unfiltered.
            int[] rejudgedIds = [.. Reports(rejudged.Values.SelectMany(static widgets => widgets)).Where(id => !loaded.ContainsKey(id))];
            if (rejudgedIds.Length > 0)
            {
                // Read with every property: the definition is a JSON column, which only such a read carries.
                ContextRef<IReadOnlyDictionary<int, Report>> stored = context.Loader.ByIds<Report, int>(rejudgedIds);
                await context.Loader.LoadAsync().ConfigureAwait(false);
                foreach ((int id, Report report) in stored.Value)
                {
                    loaded[id] = report;
                }
            }

            // --- The saver's decisions on the coded reports the widgets name, from the cached set ---
            Dictionary<SecurableRef, bool> holds = [];
            foreach (string key in context.Entities.SelectMany(static row => row.Widgets ?? []).Select(static widget => widget.ReportKey).OfType<string>().Distinct(StringComparer.Ordinal))
            {
                if (coded.Find(key) is CodedReportDescriptor report && !holds.ContainsKey(report.Securable))
                {
                    AccessDecision decision = await evaluator.EvaluateAsync(report.Securable.Resource, report.Securable.Action, context.CancellationToken).ConfigureAwait(false);
                    holds[report.Securable] = decision.IsAllowed;
                }
            }

            // --- Every row's rules ---
            DashboardFacts facts = new(
                loaded,
                readable,
                securable => holds.GetValueOrDefault(securable),
                key => texts.Render(key),
                context.Context.ContentLanguageIndex);
            for (int index = 0; index < context.Entities.Count; index++)
            {
                _rules.Check(
                    context.Errors,
                    ValidationPath.Root.Index(index),
                    context.Entities[index],
                    context.IsNew(index) ? null : context.Before(index),
                    facts,
                    rejudged.GetValueOrDefault(index));
            }
        }

        /// <summary>
        ///     Requests the definitions of the reports the payload's widgets keep: each a widget of an
        ///     update shows under the id, in the dashboard, that a stored widget already shows it.
        /// </summary>
        /// <param name="context">The save's context.</param>
        /// <returns>The pending load: one result set of report ids and definitions; null when no widget can keep a report.</returns>
        private static ContextRef<RawResult>? Kept(SaveContext<Dashboard> context)
        {
            // The (widget, dashboard, report) triples the payload claims, as a JSON array of integers only.
            List<string> triples = [];
            for (int index = 0; index < context.Entities.Count; index++)
            {
                Dashboard row = context.Entities[index];
                if (context.IsNew(index))
                {
                    continue;
                }

                foreach (DashboardWidget widget in row.Widgets ?? [])
                {
                    if (widget.Id > 0 && widget.ReportId is int reportId && reportId > 0)
                    {
                        triples.Add(string.Create(CultureInfo.InvariantCulture, $"[{widget.Id},{row.Id},{reportId}]"));
                    }
                }
            }

            if (triples.Count == 0)
            {
                return null;
            }

            // Only a report a stored widget already shows is read; any other id reads no row of it.
            string claimed = "[" + string.Join(',', triples) + "]";
            return context.Loader.Sql(
                $"""
                SELECT [r].[Id], [r].[DefinitionJson] FROM [core].[Reports] AS [r]
                WHERE [r].[Id] IN (
                    SELECT [w].[ReportId]
                    FROM OPENJSON({claimed}) WITH ([WidgetId] int '$[0]', [DashboardId] int '$[1]', [ReportId] int '$[2]') AS [c]
                    INNER JOIN [core].[DashboardWidgets] AS [w] ON [w].[Id] = [c].[WidgetId] AND [w].[DashboardId] = [c].[DashboardId] AND [w].[ReportId] = [c].[ReportId]);
                """,
                new SqlOptions(resultSets: 1));
        }

        /// <summary>The distinct ids of the stored reports some widgets show, in order.</summary>
        /// <param name="widgets">The widgets.</param>
        /// <returns>The ids.</returns>
        private static int[] Reports(IEnumerable<DashboardWidget> widgets)
        {
            return [.. widgets.Select(static widget => widget.ReportId).OfType<int>().Where(static id => id > 0).Distinct().Order()];
        }

        /// <summary>A filter of the rows among some ids.</summary>
        /// <param name="ids">The ids.</param>
        /// <returns>The filter.</returns>
        private static FilterTree IdIn(int[] ids)
        {
            return FilterTree.Leaf("Id in (" + string.Join(", ", ids.Select(static id => id.ToString(CultureInfo.InvariantCulture))) + ")");
        }
    }
}
