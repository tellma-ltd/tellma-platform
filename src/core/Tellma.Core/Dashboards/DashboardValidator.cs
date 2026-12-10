// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §5: the dashboards' save rules run in the save's first round trip. The stored
    // reports the payload's widgets show load with it twice: by id without the saver's filter, so a
    // report the saver reads only through this dashboard still has a kept widget's bindings judged,
    // and by id under the saver's read grant, so an added or changed widget's bindings are judged
    // only against a report the saver reads directly; any other is the platform's reference check's
    // Fk.NotFound alone, as a report that does not exist is (spec 0015 §6). An update that leaves its
    // widgets out loads its stored widgets in the same round; when it changes the parameters, their
    // bindings are judged as kept, their reports loading in a second round. The saver's decisions on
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

            // --- Round 1: the stored reports the widgets show, unfiltered and as the saver reads them ---
            int[] reportIds = Reports(context.Entities.SelectMany(static row => row.Widgets ?? []));
            Dictionary<int, Report> loaded = [];
            List<ContextRef<IReadOnlyDictionary<int, Report>>> unfiltered = [];
            if (reportIds.Length > 0)
            {
                // Read with every property: the definition is a JSON column, which only such a read carries.
                unfiltered.Add(context.Loader.ByIds<Report, int>(reportIds));
            }

            List<ContextRef<IReadOnlyList<Report>>> visible = [.. reportIds.Chunk(IdsPerFilter)
                .Select(chunk => context.Loader.Visible<Report>(IdIn(chunk), select: nameof(Report.Id)))];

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

            int[] keptIds = [.. Reports(rejudged.Values.SelectMany(static widgets => widgets)).Except(reportIds)];
            if (keptIds.Length > 0)
            {
                unfiltered.Add(context.Loader.ByIds<Report, int>(keptIds));
                await context.Loader.LoadAsync().ConfigureAwait(false);
            }

            foreach (ContextRef<IReadOnlyDictionary<int, Report>> read in unfiltered)
            {
                foreach ((int id, Report report) in read.Value)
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
                visible.SelectMany(static read => read.Value).Select(static report => report.Id).ToHashSet(),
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
