// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using Tellma.Core.Abstractions.Reports;

namespace Tellma.Core.Reports
{
    // The reports' stack service's constructor is public, so it names only public types; the
    // platform's internal collaborators reach it through this one public bundle, which only the
    // platform can build, as the roles' stack does.
    /// <summary>
    ///     What the reports' stack service needs from the platform beyond its pipeline: the renderer
    ///     of default titles, the definition documents' validator, the prefixes of the codes
    ///     reserved for seeds and the reports' limits. One per process.
    /// </summary>
    public sealed class ReportServiceDependencies
    {
        /// <summary>The reports' limits.</summary>
        private readonly IOptions<ReportsOptions> _options;

        /// <summary>Gathers the collaborators.</summary>
        /// <param name="titles">The renderer of default titles.</param>
        /// <param name="validator">The definition documents' validator.</param>
        /// <param name="reservedPrefixes">The prefixes of the codes reserved for seeds: each composed feature's name and a dot.</param>
        /// <param name="options">The reports' limits, of which a run's default page is one.</param>
        /// <exception cref="ArgumentNullException">An argument is null.</exception>
        internal ReportServiceDependencies(ReportTitles titles, ReportValidator validator, IReadOnlyList<string> reservedPrefixes, IOptions<ReportsOptions> options)
        {
            Titles = titles ?? throw new ArgumentNullException(nameof(titles));
            Validator = validator ?? throw new ArgumentNullException(nameof(validator));
            ReservedPrefixes = reservedPrefixes ?? throw new ArgumentNullException(nameof(reservedPrefixes));
            _options = options ?? throw new ArgumentNullException(nameof(options));
        }

        /// <summary>The renderer of default titles.</summary>
        internal ReportTitles Titles { get; }

        /// <summary>The definition documents' validator.</summary>
        internal ReportValidator Validator { get; }

        /// <summary>The prefixes of the codes reserved for seeds, such as <c>core.</c> and <c>acme.</c>.</summary>
        internal IReadOnlyList<string> ReservedPrefixes { get; }

        /// <summary>The rows of a list's or a summary's page whose run names no take.</summary>
        internal int DefaultTake => _options.Value.DefaultTake;
    }
}
