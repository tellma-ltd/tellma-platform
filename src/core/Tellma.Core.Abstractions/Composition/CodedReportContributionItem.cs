// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Abstractions.Composition
{
    /// <summary>
    ///     A coded report without a report action of its own, whose client fetches its data or renders
    ///     it: a feature registers it once, with its securable, its parameters' record and an optional
    ///     export action. The platform composes it into the coded report registry beside the reports
    ///     its actions declare, registers its securable, and the startup gate validates it.
    /// </summary>
    /// <param name="Key">The report's key, such as <c>acme-statement</c>.</param>
    /// <param name="TitleKey">The string resource key of its title.</param>
    /// <param name="Kind">What the report shows.</param>
    /// <param name="Securable">The securable a role grants to run it and to see it in the launcher.</param>
    /// <param name="ArgumentsType">The positional record whose members are its parameters, in its primary constructor's order.</param>
    /// <param name="ExportAction">The class and the name of the API action that exports it; null when it has no export.</param>
    /// <param name="DescriptionKey">The string resource key of its description; null for none.</param>
    public sealed record CodedReportContributionItem(
        string Key,
        string TitleKey,
        ReportKind Kind,
        SecurableRef Securable,
        Type ArgumentsType,
        (Type Handler, string Method)? ExportAction,
        string? DescriptionKey) : FeatureContributionItem;
}
