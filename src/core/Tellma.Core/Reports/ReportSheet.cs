// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.2: the sheet the layout plans, which both writers read.
    /// <summary>One exported sheet: its title, its header rows and its columns.</summary>
    /// <param name="Title">The sheet's title: the report's.</param>
    /// <param name="HeaderRows">
    ///     The header rows, top first, each at most as wide as the columns; a null cell is blank. The
    ///     flat shape has one, of the columns' headers.
    /// </param>
    /// <param name="Columns">The columns, left to right.</param>
    /// <param name="FrozenColumns">The leading columns a workbook freezes beside the header rows.</param>
    public sealed record ReportSheet(string Title, IReadOnlyList<IReadOnlyList<string?>> HeaderRows, IReadOnlyList<ReportSheetColumn> Columns, int FrozenColumns);

    /// <summary>One column of an exported sheet: its header and how its values display.</summary>
    /// <param name="Header">The column's header in the request's content slot.</param>
    /// <param name="Path">The path the column reads from the report's root; null for an expression, or a column the layout adds.</param>
    /// <param name="Type">The type of the column's values: text for a column of display names, labels or captions.</param>
    /// <param name="Scale">A numeric column's scale; null for a floating result or another type.</param>
    /// <param name="Display">The display in effect; null for a column of text the layout renders.</param>
    /// <param name="Format">The format in effect; null for none.</param>
    /// <param name="Role">What the column holds in the report.</param>
    public sealed record ReportSheetColumn(
        string Header,
        string? Path,
        QueryexType Type,
        int? Scale,
        ReportDisplay? Display,
        ReportFormat? Format,
        ReportColumnRole Role);

    /// <summary>
    ///     One row of an exported sheet. A cell holds a value of its column's type, text the layout
    ///     rendered (a display name, a label, a caption or a total's marker), or null for none.
    /// </summary>
    /// <param name="Cells">The cells, one per column.</param>
    /// <param name="Kind">What the row is.</param>
    /// <param name="Depth">A pivot row's depth on its axis, 1 at the outermost members and 0 for the total; 0 for any other row.</param>
    public sealed record ReportSheetRow(IReadOnlyList<object?> Cells, ReportRowKind Kind, int Depth);

    /// <summary>How a sheet lays a pivot out.</summary>
    public enum ReportSheetShape
    {
        /// <summary>For a workbook: the pivot fully expanded, rows by columns, one header row per column level.</summary>
        Compact,

        /// <summary>For Markdown: one header row, and one row per cube cell, each member in its own column.</summary>
        Flat,
    }

    /// <summary>What a sheet's row is.</summary>
    public enum ReportRowKind
    {
        /// <summary>A row of values: a list's or a chart's row, a summary's, or a pivot's leaf member.</summary>
        Normal,

        /// <summary>A pivot member's own rows, beside its children's.</summary>
        Phantom,

        /// <summary>A pivot member with children, over all of them.</summary>
        Subtotal,

        /// <summary>The grand total.</summary>
        Total,
    }
}
