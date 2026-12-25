// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>The rows of a list, a summary or a chart, with how each result column reads them.</summary>
    /// <param name="Rows">The page's rows: the terms' columns only, a list's identity columns first.</param>
    /// <param name="ColumnOrdinals">Parallel to the result's columns: the row-set columns each reads.</param>
    /// <param name="Identity">How a list's row opens its record; null for a summary or a chart.</param>
    /// <param name="Totals">
    ///     A summary's totals row over the columns of <see cref="Rows" />: each measure's total over
    ///     every row, every other cell null; null unless the summary shows totals and the page holds
    ///     every row.
    /// </param>
    /// <param name="TotalsOmitted">Whether the summary shows totals but the page does not hold every row, so they are left out.</param>
    /// <param name="Count">The rows of a list or the groups of a summary, up to the report's top or the count cap; null unless asked for.</param>
    /// <param name="CountCapped">Whether there are more than <see cref="Count" />.</param>
    public sealed record ReportTable(
        QueryRowSet Rows,
        IReadOnlyList<IReadOnlyList<int>> ColumnOrdinals,
        ReportRowIdentity? Identity,
        QueryRowSet? Totals,
        bool TotalsOmitted,
        int? Count,
        bool CountCapped);

    /// <summary>How a list's row opens its record: its root's id column, and a child root's owner.</summary>
    /// <param name="IdOrdinal">The row-set column of the root's id.</param>
    /// <param name="Entity">The root entity.</param>
    /// <param name="OwnerIdOrdinal">A child root's top-level owner's id column; null for a top-level root.</param>
    /// <param name="OwnerEntity">A child root's top-level owner entity; null for a top-level root.</param>
    /// <param name="Collection">A child root's collection in the owner's link; null for a top-level root.</param>
    /// <param name="ChildIdOrdinal">A grandchild root's parent id column, which the owner's link opens; null otherwise.</param>
    public sealed record ReportRowIdentity(
        int IdOrdinal,
        string Entity,
        int? OwnerIdOrdinal,
        string? OwnerEntity,
        string? Collection,
        int? ChildIdOrdinal);
}
