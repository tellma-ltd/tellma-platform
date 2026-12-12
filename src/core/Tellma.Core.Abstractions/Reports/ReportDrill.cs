// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>
    ///     How a summary row, a pivot cell or a chart point opens the list of the rows behind its
    ///     number: the root's list, filtered by the document's filter with the run's arguments bound,
    ///     and by the clicked coordinate's and measure's conditions. Every text is self-contained:
    ///     no parameter, no omitted atom.
    /// </summary>
    /// <param name="Segment">The root's query segment, a child root's included.</param>
    /// <param name="Filter">The document's filter with the arguments bound and the omitted atoms folded; null when it has none, or it folds to true.</param>
    /// <param name="Terms">
    ///     Parallel to the result's columns: an expression dimension's bound text; a measure's bound
    ///     condition, null when it aggregates every row; null for every other column.
    /// </param>
    /// <param name="Columns">The columns the list shows; empty for the root's default columns.</param>
    /// <param name="LeavesOnly">Whether only leaf cells, summary rows and chart points drill: under a having clause, or a summary's top.</param>
    public sealed record ReportDrill(
        string Segment,
        string? Filter,
        IReadOnlyList<string?> Terms,
        IReadOnlyList<string> Columns,
        bool LeavesOnly);
}
