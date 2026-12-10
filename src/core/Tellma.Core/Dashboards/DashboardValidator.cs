// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Dashboards;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Localization;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // Spec 0035 §5: the dashboards' save rules run in the save's first round trip. The stored
    // reports the payload's widgets show load with it by id, without the saver's filter, so a
    // report the saver reads only through this dashboard still has its bindings judged; whether an
    // added or changed stored report is one the saver reads directly is the platform's reference
    // check, which runs before the rules. The saver's decisions on the coded reports' securables
    // come from the cached permission set. A save that leaves the widgets out keeps them untouched,
    // so only the dashboard's own rules run.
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
        /// <summary>The rules.</summary>
        private readonly DashboardRules _rules = new(types, coded, reports.Validator, options.Value.MinRefreshMinutes);

        /// <inheritdoc />
        public async Task ValidateAsync(SaveContext<Dashboard> context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // --- The stored reports the widgets show, with the before images in the first round ---
            int[] reportIds = [.. context.Entities
                .SelectMany(static row => row.Widgets ?? [])
                .Select(static widget => widget.ReportId)
                .OfType<int>()
                .Where(static id => id > 0)
                .Distinct()
                .Order()];
            // Read with every property: the definition is a JSON column, which only such a read carries.
            ContextRef<IReadOnlyDictionary<int, Report>>? loaded = reportIds.Length > 0
                ? context.Loader.ByIds<Report, int>(reportIds)
                : null;
            await context.Loader.LoadAsync().ConfigureAwait(false);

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
                loaded?.Value ?? new Dictionary<int, Report>(),
                securable => holds.GetValueOrDefault(securable),
                key => texts.Render(key),
                context.Context.ContentLanguageIndex);
            for (int index = 0; index < context.Entities.Count; index++)
            {
                _rules.Check(context.Errors, ValidationPath.Root.Index(index), context.Entities[index], context.IsNew(index) ? null : context.Before(index), facts);
            }
        }
    }
}
