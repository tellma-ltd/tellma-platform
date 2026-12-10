// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Access;
using Tellma.Core.Composition;

namespace Tellma.Core.Reports
{
    // Spec 0033 §11.2: a report registered without an action registers its securable as an action
    // does (spec 0014 §4.2), under the feature that registered it, with no filter, since no row is
    // the target.
    /// <summary>
    ///     Records <see cref="CodedReportContributionItem" />s with their feature, in realisation
    ///     order, which is the order the coded report registry lists them in after the actions'
    ///     reports, and registers each one's securable on behalf of its feature.
    /// </summary>
    internal sealed class CodedReportContributionRealizer : IContributionRealizer<CodedReportContributionItem>
    {
        /// <inheritdoc />
        public void Realize(CodedReportContributionItem item, ITellmaFeature owner, RealizationContext context)
        {
            // --- The sugar refuses what follows; an item built by hand can still carry it ---
            if (item.Key is null || item.TitleKey is null || item.ArgumentsType is null
                || item.Securable is not SecurableRef { Resource: not null, Action: not null } securable)
            {
                context.Report(new CompositionProblem(
                    CompositionNames.Source,
                    $"Feature '{owner.Name}' contributes a coded report without its key, title key, securable or arguments type.",
                    "Contribute a coded report with the method that registers one: contribution.CodedReport<TArguments>(key, titleKey, kind, securable: (resource, action))."));
                return;
            }

            // --- The report, for the registry; its key, its record and its export are the startup gate's to judge ---
            context.Record.CodedReports.Add(new ContributedCodedReport(item, owner));
            _ = context.Services.AddSingleton<ISecurableContributor>(new FeatureSecurableContributor(
                owner.Name,
                builder => builder.Add(securable.Resource, securable.Action, filterRoot: null)));
        }
    }
}
