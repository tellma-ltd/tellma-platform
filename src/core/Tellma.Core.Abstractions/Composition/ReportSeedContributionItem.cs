// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Abstractions.Composition
{
    /// <summary>
    ///     A standard report a feature ships: the platform adds one tenant provisioning step for it,
    ///     which keeps the report in every tenant with no owner and publishes it to the roles the seed
    ///     names when it first inserts it.
    /// </summary>
    /// <param name="Seed">The seed.</param>
    public sealed record ReportSeedContributionItem(ReportSeed Seed) : FeatureContributionItem;
}
