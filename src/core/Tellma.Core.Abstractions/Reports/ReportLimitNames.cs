// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     The limits a report run refuses with beyond the platform's own, each the <c>limit</c>
    ///     argument of a <c>413 limit-exceeded</c> problem, which clients match on.
    /// </summary>
    public static class ReportLimitNames
    {
        /// <summary>A chart without a top has more points than the configured cap.</summary>
        public const string TooManyPoints = "Report.TooManyPoints";

        /// <summary>A pivot reads more leaf rows than the configured cap.</summary>
        public const string TooManyRows = "Report.TooManyRows";

        /// <summary>
        ///     A pivot has more row members, column members or cells than the configured caps, or more
        ///     cells than its partials leave room for.
        /// </summary>
        public const string TooManyCells = "Report.TooManyCells";

        /// <summary>
        ///     A pivot's export lays out more columns or rows than one worksheet holds: 16,384 columns
        ///     or 1,048,576 rows, its header rows included.
        /// </summary>
        public const string ExportTooWide = "Report.ExportTooWide";
    }
}
