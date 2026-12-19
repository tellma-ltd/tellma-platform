// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.5 and §9.3: the planner lays a pivot's terms out among the columns of its leaf
    // statement and of its member statements; the cube builder reads the rows through this layout
    // alone, so it needs neither the document nor the schema. A layout holds no viewer's part, so it
    // is cached with its plan.
    /// <summary>Where a pivot's dimensions and attributes sit among the columns of its leaf rows and member rows.</summary>
    /// <param name="Rows">The row dimensions, outermost first.</param>
    /// <param name="Columns">The column dimensions, outermost first.</param>
    /// <param name="RowTotals">Whether the row axis has its total: the grand total row.</param>
    /// <param name="ColumnTotals">Whether the column axis has its total: the grand total column.</param>
    internal sealed record CubeLayout(
        IReadOnlyList<CubeDimension> Rows,
        IReadOnlyList<CubeDimension> Columns,
        bool RowTotals,
        bool ColumnTotals);

    /// <summary>One dimension of a pivot, as the cube builder reads it.</summary>
    /// <param name="Kind">
    ///     The term's kind: a navigation's and a text's members are ordered by their display text, a
    ///     value's and an expression's by their value.
    /// </param>
    /// <param name="Keys">
    ///     The leaf rows' columns the dimension groups by: a navigation's or a tree's key, a value's
    ///     or an expression's one column, or a text's twins in slot order. A member's key is null, and
    ///     the member is (None), when every one of them is null.
    /// </param>
    /// <param name="Display">
    ///     A navigation's or a text's display row: in the leaf rows for a flat dimension, in the member
    ///     rows for a tree; null for a value or an expression.
    /// </param>
    /// <param name="Tree">A tree dimension's member statement; null for a flat dimension.</param>
    /// <param name="Descending">Whether the members are ordered descending.</param>
    /// <param name="Attributes">
    ///     The attributes each member carries, in document order: in the leaf rows for a flat
    ///     dimension, in the member rows for a tree; empty for none.
    /// </param>
    internal sealed record CubeDimension(
        ReportTermKind Kind,
        IReadOnlyList<int> Keys,
        CubeDisplay? Display,
        CubeTree? Tree,
        bool Descending,
        IReadOnlyList<CubeAttribute> Attributes);

    /// <summary>
    ///     A display row: a navigation's display-name columns, which render its name, or a text's
    ///     twins, one per content slot.
    /// </summary>
    /// <param name="Entity">
    ///     A navigation's target, by the name its display-name rule is registered under, which renders
    ///     the columns; null for a text, and for a target with no metadata, whose members show their keys.
    /// </param>
    /// <param name="Columns">
    ///     The columns' names: a navigation's as the display names' renderer lists them, its key first;
    ///     a text's twins in slot order. The display row is keyed by their camel-cased names.
    /// </param>
    /// <param name="Ordinals">The columns' ordinals, parallel to <paramref name="Columns" />.</param>
    internal sealed record CubeDisplay(string? Entity, IReadOnlyList<string> Columns, IReadOnlyList<int> Ordinals);

    /// <summary>A tree dimension's member statement: the tree's nodes with their parents.</summary>
    /// <param name="Statement">The member statement's position among the plan's member statements.</param>
    /// <param name="Id">The ordinal of the node's key in the member rows.</param>
    /// <param name="Parent">The ordinal of the node's parent's key in the member rows.</param>
    internal sealed record CubeTree(int Statement, int Id, int Parent);

    /// <summary>One attribute of a dimension.</summary>
    /// <param name="Ordinal">The column of a value's or an expression's value; null for a display row.</param>
    /// <param name="Display">A navigation's or a text's display row; null for a value or an expression.</param>
    internal sealed record CubeAttribute(int? Ordinal, CubeDisplay? Display);
}
