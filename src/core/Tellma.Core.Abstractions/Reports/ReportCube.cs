// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Text.Json;
using System.Text.Json.Serialization;

namespace Tellma.Core.Abstractions.Reports
{
    /// <summary>A pivot's result: one member tree per axis, and its sparse cells.</summary>
    /// <remarks>
    ///     <para>
    ///         Dimensions are numbered per axis, from 0 on each: a member's and a level's
    ///         dimension is its position among its own axis's dimensions, as
    ///         <see cref="ReportColumn.Dimension" /> and <see cref="ReportColumn.Axis" /> name it, so a
    ///         row dimension and a column dimension can both be 0.
    ///     </para>
    ///     <para>
    ///         Member ids are numbered in pre-order after sorting, over the members the run's
    ///         surviving facts produce, and hold within one result only. Two runs number their
    ///         members alike only for the same arguments, data, content language, culture and
    ///         calendar: a member added or removed renumbers the members after it, and a
    ///         navigation's or a text's members sort by their display text in the request's
    ///         language, culture and calendar. To match members across runs, match each member's
    ///         chain of dimension, kind and key from its axis's root.
    ///     </para>
    /// </remarks>
    /// <param name="RowLevels">The row axis's levels present in the data, by dimension, then level.</param>
    /// <param name="ColumnLevels">The column axis's levels present in the data, by dimension, then level.</param>
    /// <param name="RowMembers">The row axis's members in pre-order, each linked to its parent: a member, then its children in display order.</param>
    /// <param name="ColumnMembers">The column axis's members in pre-order, each linked to its parent.</param>
    /// <param name="Cells">
    ///     The cells with surviving facts, by row member, then column member, each one array of its row
    ///     member's id, its column member's id and its measures' values; a cell absent has none.
    /// </param>
    public sealed record ReportCube(
        IReadOnlyList<CubeLevel> RowLevels,
        IReadOnlyList<CubeLevel> ColumnLevels,
        IReadOnlyList<CubeMember> RowMembers,
        IReadOnlyList<CubeMember> ColumnMembers,
        IReadOnlyList<CubeCell> Cells);

    /// <summary>One level of an axis present in a pivot's data.</summary>
    /// <param name="Dimension">The dimension's position among its own axis's dimensions, from 0.</param>
    /// <param name="Level">The level: 1 and deeper in a tree dimension, 0 in a flat one.</param>
    public sealed record CubeLevel(int Dimension, int Level);

    /// <summary>One member of a pivot axis.</summary>
    /// <param name="Id">
    ///     The member's id within its axis and this result, numbered in pre-order after the members
    ///     are sorted: the axis total is 0, and the other members count from 1. Another run may
    ///     number the same member otherwise; across runs, a member is its chain of dimension, kind
    ///     and key.
    /// </param>
    /// <param name="Parent">The member one level up; null for the axis total, and for a first-level member of an axis without one.</param>
    /// <param name="Depth">0 for the axis total, 1 for the first level, and so on.</param>
    /// <param name="Kind">A member, a tree node's own rows, the (None) member, or the axis total.</param>
    /// <param name="Dimension">The member's dimension: its position among its own axis's dimensions, from 0; 0 for the axis total.</param>
    /// <param name="Level">
    ///     The member's level in its dimension: a tree node's depth in its tree, 1 at a root, and a
    ///     node's own rows one deeper than the node; 1 for a tree's (None); 0 in a flat dimension and
    ///     for the axis total.
    /// </param>
    /// <param name="Key">The member's id or value; null for (None) and the axis total.</param>
    /// <param name="Display">
    ///     A navigation's or a text term's display row, an object named in camelCase with its
    ///     absent values left out: a navigation's id and display-name columns, or a text's slots;
    ///     null otherwise.
    /// </param>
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

        /// <summary>The axis total.</summary>
        Total,
    }

    /// <summary>
    ///     One cell of a pivot, written as one array: its row member's id, its column member's id,
    ///     then its measures' values in measure order, <c>[row, column, v0, v1, …]</c>.
    /// </summary>
    /// <param name="Row">The row member's id.</param>
    /// <param name="Column">The column member's id.</param>
    /// <param name="Values">The measures' values; a null for a measure with no value.</param>
    [JsonConverter(typeof(CubeCellJsonConverter))]
    public sealed record CubeCell(int Row, int Column, IReadOnlyList<JsonElement?> Values);
}
