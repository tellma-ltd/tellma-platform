// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>A pivot's result: one member tree per axis, and its sparse cells.</summary>
    /// <param name="RowLevels">The row axis's levels present in the data.</param>
    /// <param name="ColumnLevels">The column axis's levels present in the data.</param>
    /// <param name="RowMembers">The row axis's members, each linked to its parent.</param>
    /// <param name="ColumnMembers">The column axis's members, each linked to its parent.</param>
    /// <param name="Cells">The cells with surviving facts; a cell absent has none.</param>
    public sealed record ReportCube(
        IReadOnlyList<CubeLevel> RowLevels,
        IReadOnlyList<CubeLevel> ColumnLevels,
        IReadOnlyList<CubeMember> RowMembers,
        IReadOnlyList<CubeMember> ColumnMembers,
        IReadOnlyList<CubeCell> Cells);

    /// <summary>One level of an axis present in a pivot's data.</summary>
    /// <param name="Dimension">The dimension's position on its axis.</param>
    /// <param name="Level">The level: 1 and deeper in a tree dimension, 0 in a flat one.</param>
    public sealed record CubeLevel(int Dimension, int Level);

    /// <summary>One member of a pivot axis.</summary>
    /// <param name="Id">The member's id within its axis; the axis total is 0.</param>
    /// <param name="Parent">The member one level up; null for the axis total.</param>
    /// <param name="Depth">0 for the axis total, 1 for the first level, and so on.</param>
    /// <param name="Kind">A member, a tree node's own rows, the (None) member, or the axis total.</param>
    /// <param name="Dimension">The member's dimension on its axis.</param>
    /// <param name="Level">The member's level in its dimension.</param>
    /// <param name="Key">The member's id or value; null for (None).</param>
    /// <param name="Display">A navigation's or a text term's display row; null otherwise.</param>
    /// <param name="Attributes">The member's attribute values, parallel to its dimension's attributes; null for none.</param>
    public sealed record CubeMember(
        int Id,
        int? Parent,
        int Depth,
        CubeMemberKind Kind,
        int Dimension,
        int Level,
        JsonElement? Key,
        JsonElement? Display,
        IReadOnlyList<JsonElement?>? Attributes);

    /// <summary>What a pivot axis's member stands for.</summary>
    public enum CubeMemberKind
    {
        /// <summary>A value, a node or a record of its dimension.</summary>
        Member,

        /// <summary>A tree node's own rows, beside its children.</summary>
        Phantom,

        /// <summary>The rows whose key is null.</summary>
        None,

        /// <summary>The axis total, or a subtotal over an outer dimension's member.</summary>
        Total,
    }

    /// <summary>One cell of a pivot: its row and column members, and its measures' values in measure order.</summary>
    /// <param name="Row">The row member's id.</param>
    /// <param name="Column">The column member's id.</param>
    /// <param name="Values">The measures' values; a null for a measure with no value.</param>
    public sealed record CubeCell(int Row, int Column, IReadOnlyList<JsonElement?> Values);
}
