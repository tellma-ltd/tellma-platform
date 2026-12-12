// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;
using Tellma.Core.Reports;

namespace Tellma.Core.Dashboards
{
    // The dashboards' stack service's constructor is public, so it names only public types; the
    // platform's internal collaborators reach it through this one public bundle, which only the
    // platform can build, as the reports' stack does.
    /// <summary>
    ///     What the dashboards' stack service needs from the platform beyond its pipeline: the
    ///     renderer of a content slot's text, which writes the default title, and the model's names
    ///     of the widgets. One per process.
    /// </summary>
    public sealed class DashboardServiceDependencies
    {
        /// <summary>Gathers the collaborators.</summary>
        /// <param name="titles">The renderer of a content slot's keyed text.</param>
        /// <param name="metadata">The model's entity metadata, which names the widgets' entity and navigations.</param>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        internal DashboardServiceDependencies(ReportTitles titles, IEntityMetadataProvider metadata)
        {
            Titles = titles ?? throw new ArgumentNullException(nameof(titles));
            ArgumentNullException.ThrowIfNull(metadata);
            Shape = DashboardReadThrough.Shape.Of(metadata);
        }

        /// <summary>The renderer of a content slot's keyed text.</summary>
        internal ReportTitles Titles { get; }

        /// <summary>The widgets' entity and navigations.</summary>
        internal DashboardReadThrough.Shape Shape { get; }
    }
}
