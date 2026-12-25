// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using System.Text.Json;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Excel;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §12.3: a pivot exports fully expanded. Compact, for a workbook: one row-header
    // column of every row member in display order, each followed by its children (the phantom
    // first) and indented by its depth, the grand total last; after it the attributes, then one
    // column per shown column member and measure, an expanded member's subtotal after its children
    // as the screen lays it out (spec 0034 §6.2), the total last. One header row per column level,
    // plus one of the measures' names when there are two or more, or when no column level heads the
    // data at all; no cell is merged. Flat, for Markdown: one row per cube cell, so a reader never
    // joins members to cells: a column per level of each dimension (and an Id beside a navigation's),
    // then the attributes and the measures, a rolled-up position showing "(Total)", and a level
    // below a ragged tree's leaf left empty, since nothing there is rolled up. A sheet wider or
    // longer than a worksheet is refused as too wide.
    /// <summary>The report layout: a pivot's sheets.</summary>
    internal sealed partial class ReportLayout
    {
        /// <summary>The flat shape's caption of a rolled-up position.</summary>
        private const string RolledUp = "(Total)";

        /// <summary>The flat shape's caption of the (None) member.</summary>
        private const string FlatNone = "(None)";

        /// <summary>The flat shape's suffix of a phantom's caption.</summary>
        private const string FlatDirect = " (direct)";

        /// <summary>The format of an Id column: a whole number, ungrouped.</summary>
        private static readonly ReportFormat IdFormat = new(Decimals: 0, Grouping: false, DateStyle: null, Calendar: null, Enum: null, Choices: null);

        // --- Compact ---

        /// <summary>Plans the compact sheet of a pivot.</summary>
        /// <param name="result">The pivot's result.</param>
        /// <param name="cube">Its cube.</param>
        /// <param name="title">The sheet's title.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The sheet, and its shown column members in order.</returns>
        private (ReportSheet Sheet, List<CubeMember> Groups) CompactPlan(ReportResult result, ReportCube cube, string title, ReportCulture culture)
        {
            Pivot pivot = new(result, cube, column => SlotKeys(result.Root, column));
            List<CubeMember> groups = Shown(pivot.Columns);
            int measures = pivot.Measures.Count;
            int attributes = pivot.Attributes.Count;
            int levels = cube.ColumnLevels.Count;
            bool measureRow = measures >= 2 || levels == 0;
            int headerRows = levels + (measureRow ? 1 : 0);

            // --- The size, refused before any cell is laid out ---
            long width = 1L + attributes + ((long)groups.Count * measures);
            long height = (long)headerRows + pivot.Rows.Members.Count(static member => member.Kind != CubeMemberKind.Total) + pivot.Rows.Members.Count(static member => member.Kind == CubeMemberKind.Total);
            Fits(width, height);

            // --- The columns: the row header, the attributes, then each shown column member's measures ---
            List<ReportSheetColumn> columns = [new(RowLabel(result, pivot, culture), Path: null, QueryexType.QxString, Scale: null, Display: null, Format: null, ReportColumnRole.Dimension)];
            columns.AddRange(pivot.Attributes.Select(attribute => Member(Header(attribute, result.Root, culture), attribute)));
            foreach (CubeMember _ in groups)
            {
                columns.AddRange(pivot.Measures.Select(measure => Sheet(Header(measure, result.Root, culture), measure)));
            }

            // --- The header rows: the corner, then each column member's level captions, then the measures' names ---
            string?[][] header = [.. Enumerable.Range(0, headerRows).Select(_ => new string?[columns.Count])];
            HashSet<int> labelled = [];
            for (int level = 0; level < levels; level++)
            {
                CubeLevel at = cube.ColumnLevels[level];
                if (labelled.Add(at.Dimension) && at.Dimension < pivot.ColumnDimensions.Count)
                {
                    header[level][0] = Header(pivot.ColumnDimensions[at.Dimension], result.Root, culture);
                }
            }

            header[^1][0] = columns[0].Header;
            for (int attribute = 0; attribute < attributes; attribute++)
            {
                header[^1][1 + attribute] = columns[1 + attribute].Header;
            }

            for (int group = 0; group < groups.Count; group++)
            {
                CubeMember member = groups[group];
                Dictionary<(int Dimension, int Level), CubeMember> chain = Chain(pivot.Columns, member);
                for (int measure = 0; measure < measures; measure++)
                {
                    int column = 1 + attributes + (group * measures) + measure;

                    // The grand total heads its columns in the first row; a subtotal one row below its own level.
                    if (member.Kind == CubeMemberKind.Total)
                    {
                        header[0][column] = Caption(TotalKey, "Total");
                    }
                    else
                    {
                        for (int level = 0; level < levels; level++)
                        {
                            CubeLevel at = cube.ColumnLevels[level];
                            if (chain.TryGetValue((at.Dimension, at.Level), out CubeMember? above))
                            {
                                header[level][column] = CompactLabel(above, pivot, pivot.Columns, pivot.ColumnDimensions, culture);
                            }
                        }

                        int own = Index(cube.ColumnLevels, member);
                        if (pivot.Columns.HasChildren(member) && own >= 0 && own + 1 < levels)
                        {
                            header[own + 1][column] = Caption(TotalKey, "Total");
                        }
                    }

                    if (measureRow)
                    {
                        header[^1][column] = columns[column].Header;
                    }
                }
            }

            ReportSheet sheet = new(title, [.. header.Select(static row => (IReadOnlyList<string?>)row)], columns, FrozenColumns: 1 + attributes);
            return (sheet, groups);
        }

        /// <summary>A compact pivot's rows: every row member in display order, the total last.</summary>
        /// <param name="result">The pivot's result.</param>
        /// <param name="cube">Its cube.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The rows.</returns>
        private IEnumerable<ReportSheetRow> CompactRows(ReportResult result, ReportCube cube, ReportCulture culture)
        {
            Pivot pivot = new(result, cube, column => SlotKeys(result.Root, column));
            List<CubeMember> groups = Shown(pivot.Columns);
            int measures = pivot.Measures.Count;
            int attributes = pivot.Attributes.Count;
            IEnumerable<CubeMember> rows = pivot.Rows.Members.Where(static member => member.Kind != CubeMemberKind.Total)
                .Concat(pivot.Rows.Members.Where(static member => member.Kind == CubeMemberKind.Total));
            foreach (CubeMember row in rows)
            {
                object?[] cells = new object?[1 + attributes + (groups.Count * measures)];
                cells[0] = CompactLabel(row, pivot, pivot.Rows, pivot.RowDimensions, culture);

                // --- The attributes: a member's of the one row dimension ---
                if (row.Kind == CubeMemberKind.Member && row.Attributes is IReadOnlyList<JsonElement?> values)
                {
                    for (int attribute = 0; attribute < attributes && attribute < values.Count; attribute++)
                    {
                        cells[1 + attribute] = Attribute(values[attribute], pivot, pivot.Attributes[attribute], culture);
                    }
                }

                // --- Each shown column member's measures ---
                for (int group = 0; group < groups.Count; group++)
                {
                    if (pivot.Cells.TryGetValue((row.Id, groups[group].Id), out CubeCell? cell))
                    {
                        for (int measure = 0; measure < measures && measure < cell.Values.Count; measure++)
                        {
                            ReportColumn column = pivot.Measures[measure];
                            cells[1 + attributes + (group * measures) + measure] = Value(ReportValues.FromJson(cell.Values[measure], column.Type), column.Display, column.Format, culture);
                        }
                    }
                }

                ReportRowKind kind = row.Kind switch
                {
                    CubeMemberKind.Total => ReportRowKind.Total,
                    CubeMemberKind.Phantom => ReportRowKind.Phantom,
                    CubeMemberKind.Member or CubeMemberKind.None when pivot.Rows.HasChildren(row) => ReportRowKind.Subtotal,
                    CubeMemberKind.Member or CubeMemberKind.None => ReportRowKind.Normal,
                    _ => ReportRowKind.Normal,
                };
                yield return new ReportSheetRow(cells, kind, kind == ReportRowKind.Total ? 0 : row.Depth);
            }
        }

        /// <summary>
        ///     An axis's shown members, fully expanded, as the screen lays its columns out: each member
        ///     with children after its children, as their subtotal, a leaf in its place, the total last.
        /// </summary>
        /// <param name="axis">The axis.</param>
        /// <returns>The members, in order.</returns>
        private static List<CubeMember> Shown(Axis axis)
        {
            List<CubeMember> shown = [];
            foreach (CubeMember root in axis.Roots)
            {
                Walk(root);
            }

            shown.AddRange(axis.Members.Where(static member => member.Kind == CubeMemberKind.Total));
            return shown;

            // A member's children, then the member: a subtotal follows what it adds up.
            void Walk(CubeMember member)
            {
                foreach (CubeMember child in axis.ChildrenOf(member))
                {
                    Walk(child);
                }

                shown.Add(member);
            }
        }

        /// <summary>A compact caption: the total's, (None)'s, a phantom's over its parent's, else the member's own.</summary>
        /// <param name="member">The member.</param>
        /// <param name="pivot">The pivot.</param>
        /// <param name="axis">The member's axis.</param>
        /// <param name="dimensions">The axis's dimensions' columns, by position.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The caption.</returns>
        private string CompactLabel(CubeMember member, Pivot pivot, Axis axis, IReadOnlyList<ReportColumn> dimensions, ReportCulture culture)
        {
            return member.Kind switch
            {
                CubeMemberKind.Total => Caption(TotalKey, "Total"),
                CubeMemberKind.Phantom when member.Parent is int parent && axis.ById.TryGetValue(parent, out CubeMember? node) => Direct(CompactLabel(node, pivot, axis, dimensions, culture)),
                CubeMemberKind.Member when member.Dimension < dimensions.Count && MemberText(member, pivot, dimensions[member.Dimension], culture) is string text => text,
                CubeMemberKind.Member or CubeMemberKind.Phantom or CubeMemberKind.None => Caption(NoneKey, FlatNone),
                _ => Caption(NoneKey, FlatNone),
            };
        }

        /// <summary>A phantom's compact caption over its parent's: the member's own rows.</summary>
        /// <param name="label">The parent's caption.</param>
        /// <returns>The caption.</returns>
        private string Direct(string label)
        {
            return Caption(DirectKey, label + FlatDirect, new Dictionary<string, object?>(StringComparer.Ordinal) { ["label"] = label });
        }

        /// <summary>The row header column's header: the row dimensions' headers joined by slashes.</summary>
        /// <param name="result">The pivot's result.</param>
        /// <param name="pivot">The pivot.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The header.</returns>
        private string RowLabel(ReportResult result, Pivot pivot, ReportCulture culture)
        {
            return string.Join(Slash, pivot.RowDimensions.Select(dimension => Header(dimension, result.Root, culture)));
        }

        /// <summary>The position of a member's level among its axis's levels.</summary>
        /// <param name="levels">The axis's levels.</param>
        /// <param name="member">The member.</param>
        /// <returns>The position; -1 for none.</returns>
        private static int Index(IReadOnlyList<CubeLevel> levels, CubeMember member)
        {
            for (int index = 0; index < levels.Count; index++)
            {
                if (levels[index].Dimension == member.Dimension && levels[index].Level == member.Level)
                {
                    return index;
                }
            }

            return -1;
        }

        // --- Flat ---

        /// <summary>Plans the flat sheet of a pivot.</summary>
        /// <param name="result">The pivot's result.</param>
        /// <param name="cube">Its cube.</param>
        /// <param name="title">The sheet's title.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The sheet, and its member columns.</returns>
        private (ReportSheet Sheet, List<FlatColumn> Members) FlatPlan(ReportResult result, ReportCube cube, string title, ReportCulture culture)
        {
            Pivot pivot = new(result, cube, column => SlotKeys(result.Root, column));
            List<ReportSheetColumn> columns = [];
            List<FlatColumn> members = [];

            // --- Each axis's levels: a column each, an Id beside a navigation's ---
            foreach ((int axis, IReadOnlyList<CubeLevel> levels, IReadOnlyList<ReportColumn> dimensions) in (ReadOnlySpan<(int, IReadOnlyList<CubeLevel>, IReadOnlyList<ReportColumn>)>)
                [(0, cube.RowLevels, pivot.RowDimensions), (1, cube.ColumnLevels, pivot.ColumnDimensions)])
            {
                foreach (CubeLevel level in levels)
                {
                    if (level.Dimension >= dimensions.Count)
                    {
                        continue;
                    }

                    ReportColumn dimension = dimensions[level.Dimension];
                    bool tree = levels.Count(other => other.Dimension == level.Dimension) > 1;
                    string header = Header(dimension, result.Root, culture) + (tree ? " " + level.Level.ToString(CultureInfo.InvariantCulture) : string.Empty);
                    bool navigation = dimension.Kind == ReportColumnKind.Navigation;
                    members.Add(new FlatColumn(axis, level, dimension, columns.Count, navigation ? columns.Count + 1 : null));
                    columns.Add(dimension.Kind is ReportColumnKind.Navigation or ReportColumnKind.Text ? Text(header, dimension) : Member(header, dimension));
                    if (navigation)
                    {
                        columns.Add(new ReportSheetColumn(header + " Id", dimension.Path, QueryexType.QxNumeric, Scale: 0, ReportDisplay.Integer, IdFormat, ReportColumnRole.Dimension));
                    }
                }
            }

            // --- The attributes, then the measures ---
            columns.AddRange(pivot.Attributes.Select(attribute => Member(Header(attribute, result.Root, culture), attribute)));
            columns.AddRange(pivot.Measures.Select(measure => Sheet(Header(measure, result.Root, culture), measure)));
            Fits(columns.Count, 1L + cube.Cells.Count);
            return (new ReportSheet(title, [[.. columns.Select(static column => column.Header)]], columns, FrozenColumns: 0), members);
        }

        /// <summary>A flat pivot's rows: one per cube cell, in the cube's order.</summary>
        /// <param name="result">The pivot's result.</param>
        /// <param name="cube">Its cube.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The rows.</returns>
        private IEnumerable<ReportSheetRow> FlatRows(ReportResult result, ReportCube cube, ReportCulture culture)
        {
            Pivot pivot = new(result, cube, column => SlotKeys(result.Root, column));
            (ReportSheet sheet, List<FlatColumn> members) = FlatPlan(result, cube, string.Empty, culture);
            int attributes = pivot.Attributes.Count;
            int first = sheet.Columns.Count - attributes - pivot.Measures.Count;
            foreach (CubeCell cell in cube.Cells)
            {
                if (!pivot.Rows.ById.TryGetValue(cell.Row, out CubeMember? row) || !pivot.Columns.ById.TryGetValue(cell.Column, out CubeMember? column))
                {
                    continue;
                }

                object?[] cells = new object?[sheet.Columns.Count];
                Dictionary<(int Dimension, int Level), CubeMember>[] chains = [Chain(pivot.Rows, row), Chain(pivot.Columns, column)];

                // --- Each level: its member's value, (None), a phantom's caption, rolled up, or empty below a leaf ---
                foreach (FlatColumn member in members)
                {
                    if (!chains[member.Axis].TryGetValue((member.Level.Dimension, member.Level.Level), out CubeMember? at))
                    {
                        Axis axis = member.Axis == 0 ? pivot.Rows : pivot.Columns;
                        cells[member.Ordinal] = RollsUp(axis, chains[member.Axis], member.Level.Dimension) ? RolledUp : null;
                        continue;
                    }

                    (cells[member.Ordinal], object? id) = at.Kind switch
                    {
                        CubeMemberKind.None => (FlatNone, null),
                        CubeMemberKind.Phantom => (FlatValue(at, pivot, member.Dimension, culture) + FlatDirect, Key(at)),
                        CubeMemberKind.Member or CubeMemberKind.Total => (FlatValue(at, pivot, member.Dimension, culture), Key(at)),
                        _ => (FlatValue(at, pivot, member.Dimension, culture), Key(at)),
                    };
                    if (member.Id is int ordinal)
                    {
                        cells[ordinal] = id;
                    }
                }

                // --- The attributes of the row's member of the one row dimension ---
                CubeMember? owner = chains[0].Values.Where(static candidate => candidate.Kind == CubeMemberKind.Member && candidate.Dimension == 0).MaxBy(static candidate => candidate.Level);
                if (owner?.Attributes is IReadOnlyList<JsonElement?> values && ReferenceEquals(owner, row))
                {
                    for (int attribute = 0; attribute < attributes && attribute < values.Count; attribute++)
                    {
                        cells[first + attribute] = Attribute(values[attribute], pivot, pivot.Attributes[attribute], culture);
                    }
                }

                // --- The measures ---
                for (int measure = 0; measure < pivot.Measures.Count && measure < cell.Values.Count; measure++)
                {
                    ReportColumn measured = pivot.Measures[measure];
                    cells[first + attributes + measure] = Value(ReportValues.FromJson(cell.Values[measure], measured.Type), measured.Display, measured.Format, culture);
                }

                bool total = row.Kind == CubeMemberKind.Total && column.Kind == CubeMemberKind.Total;
                yield return new ReportSheetRow(cells, total ? ReportRowKind.Total : ReportRowKind.Normal, Depth: 0);
            }
        }

        /// <summary>A member's value in a flat cell: a navigation's display name, a text's slot, else its typed key.</summary>
        /// <param name="member">The member.</param>
        /// <param name="pivot">The pivot.</param>
        /// <param name="dimension">The member's dimension's column.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The value.</returns>
        private object? FlatValue(CubeMember member, Pivot pivot, ReportColumn dimension, ReportCulture culture)
        {
            return dimension.Kind is ReportColumnKind.Navigation or ReportColumnKind.Text
                ? MemberText(member, pivot, dimension, culture)
                : Value(ReportValues.FromJson(member.Key, dimension.Type), dimension.Display, dimension.Format, culture);
        }

        /// <summary>A navigation member's id: its key as a number, or as text.</summary>
        /// <param name="member">The member.</param>
        /// <returns>The id; null for none.</returns>
        private static object? Key(CubeMember member)
        {
            return ReportValues.FromJson(member.Key, QueryexType.QxNumeric);
        }

        // --- Shared ---

        /// <summary>
        ///     A member's own text: a navigation's display name, a text's twin in the slot, else its key
        ///     as its display renders it.
        /// </summary>
        /// <param name="member">The member.</param>
        /// <param name="pivot">The pivot.</param>
        /// <param name="dimension">The member's dimension's column.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The text; null for a member without a key.</returns>
        private string? MemberText(CubeMember member, Pivot pivot, ReportColumn dimension, ReportCulture culture)
        {
            if (dimension.Kind == ReportColumnKind.Navigation && member.Display is JsonElement { ValueKind: JsonValueKind.Object } display && dimension.Entity is string entity)
            {
                return DisplayName(entity, display, culture) ?? KeyText(member.Key);
            }

            if (dimension.Kind == ReportColumnKind.Text)
            {
                return TwinText(member.Display, pivot.SlotKeys(dimension), culture) ?? KeyText(member.Key);
            }

            object? value = Value(ReportValues.FromJson(member.Key, dimension.Type), dimension.Display, dimension.Format, culture);
            return ReportValues.Text(value, Sheet(string.Empty, dimension), culture, _calendars);
        }

        /// <summary>An attribute's value: a navigation's display name, a text's twin in the slot, else its value.</summary>
        /// <param name="value">The attribute's value as the cube encodes it.</param>
        /// <param name="pivot">The pivot.</param>
        /// <param name="attribute">The attribute's column.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The cell.</returns>
        private object? Attribute(JsonElement? value, Pivot pivot, ReportColumn attribute, ReportCulture culture)
        {
            return attribute.Kind switch
            {
                ReportColumnKind.Navigation when value is JsonElement { ValueKind: JsonValueKind.Object } display && attribute.Entity is string entity => DisplayName(entity, display, culture),
                ReportColumnKind.Text => TwinText(value, pivot.SlotKeys(attribute), culture),
                ReportColumnKind.File => value is JsonElement { ValueKind: JsonValueKind.String } name ? name.GetString() : null,
                ReportColumnKind.Image => null,
                ReportColumnKind.Navigation or ReportColumnKind.Value or ReportColumnKind.Expression => Value(ReportValues.FromJson(value, attribute.Type), attribute.Display, attribute.Format, culture),
                _ => Value(ReportValues.FromJson(value, attribute.Type), attribute.Display, attribute.Format, culture),
            };
        }

        /// <summary>A navigation's display name from a display row, its values in the display-name columns' order.</summary>
        /// <param name="entity">The target entity.</param>
        /// <param name="display">The display row, keyed by the columns' camel-cased names.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The display name; null when the row has no id.</returns>
        private string? DisplayName(string entity, JsonElement display, ReportCulture culture)
        {
            MultilingualShape shape = _accessor.Current.TenantSettings?.Shape ?? default;
            IReadOnlyList<string> names = _displayNames.Columns(entity, shape);
            object?[] values = new object?[names.Count];
            for (int index = 0; index < names.Count; index++)
            {
                values[index] = display.TryGetProperty(JsonNamingPolicy.CamelCase.ConvertName(names[index]), out JsonElement value) ? ReportValues.FromDisplay(value) : null;
            }

            return values.Length == 0 || values[0] is null ? null : _displayNames.Render(entity, values, culture.Slot, culture.Culture, culture.Calendar);
        }

        /// <summary>The keys a text column's display rows hold each slot under: its group's properties' camel-cased names.</summary>
        /// <param name="root">The report's root entity; null for a coded table.</param>
        /// <param name="column">The text's column, whose path ends with the group.</param>
        /// <returns>The keys, in slot order; none when the model has no such group.</returns>
        private string[] SlotKeys(string? root, ReportColumn column)
        {
            return GroupAt(root, column.Path) is not MultilingualGroup group
                ? []
                : [.. new[] { group.Primary, group.Secondary, group.Tertiary }
                    .TakeWhile(static slot => slot is not null)
                    .Select(static slot => JsonNamingPolicy.CamelCase.ConvertName(slot!.Name))];
        }

        /// <summary>A text's twin in the slot from its display row.</summary>
        /// <param name="display">The display row, or a text alone.</param>
        /// <param name="keys">The keys the row holds each slot under, in slot order.</param>
        /// <param name="culture">The localization.</param>
        /// <returns>The text; null when no twin has a value.</returns>
        private static string? TwinText(JsonElement? display, IReadOnlyList<string> keys, ReportCulture culture)
        {
            return display switch
            {
                { ValueKind: JsonValueKind.Object } row => Twin(
                    [.. keys.Select(key => row.TryGetProperty(key, out JsonElement value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null)],
                    culture.Slot),
                { ValueKind: JsonValueKind.String } text => text.GetString(),
                _ => null,
            };
        }

        /// <summary>A key's text as the wire encodes it.</summary>
        /// <param name="key">The key.</param>
        /// <returns>The text; null for none.</returns>
        private static string? KeyText(JsonElement? key)
        {
            return key is not JsonElement element || element.ValueKind == JsonValueKind.Null ? null
                : element.ValueKind == JsonValueKind.String ? element.GetString()
                : element.GetRawText();
        }

        /// <summary>A sheet column of a dimension's or an attribute's values: text for a navigation or a text, else its values.</summary>
        /// <param name="header">The header.</param>
        /// <param name="column">The result's column.</param>
        /// <returns>The sheet column.</returns>
        private static ReportSheetColumn Member(string header, ReportColumn column)
        {
            return column.Kind is ReportColumnKind.Navigation or ReportColumnKind.Text or ReportColumnKind.File or ReportColumnKind.Image
                ? Text(header, column)
                : Sheet(header, column);
        }

        /// <summary>
        ///     Whether a cell's missing level of a dimension is rolled up: the cell's chain stops above
        ///     the dimension (the total, or a member of an outer dimension), or at a member of it that
        ///     has children of the same dimension. A leaf of a ragged tree rolls nothing up: the levels
        ///     below it are empty, so a reader that keeps the rows without a rolled-up mark keeps it.
        /// </summary>
        /// <param name="axis">The cell's axis.</param>
        /// <param name="chain">The cell's member and the members it sits under, by dimension and level.</param>
        /// <param name="dimension">The missing level's dimension.</param>
        /// <returns>Whether the level is rolled up.</returns>
        private static bool RollsUp(Axis axis, Dictionary<(int Dimension, int Level), CubeMember> chain, int dimension)
        {
            CubeMember? deepest = chain.Values.Where(member => member.Dimension == dimension).MaxBy(static member => member.Level);
            return deepest is null || axis.ChildrenOf(deepest).Exists(child => child.Dimension == dimension);
        }

        /// <summary>A member and the members it sits under on its axis, the total left out, by dimension and level.</summary>
        /// <param name="axis">The axis.</param>
        /// <param name="member">The member.</param>
        /// <returns>The members, by their dimension and level.</returns>
        private static Dictionary<(int Dimension, int Level), CubeMember> Chain(Axis axis, CubeMember member)
        {
            Dictionary<(int Dimension, int Level), CubeMember> chain = [];
            for (CubeMember? at = member; at is not null && at.Kind != CubeMemberKind.Total; at = at.Parent is int parent ? axis.ById.GetValueOrDefault(parent) : null)
            {
                _ = chain.TryAdd((at.Dimension, at.Level), at);
            }

            return chain;
        }

        /// <summary>Refuses a sheet wider or longer than a worksheet.</summary>
        /// <param name="columns">The sheet's columns.</param>
        /// <param name="rows">The sheet's rows, its header rows included.</param>
        /// <exception cref="LimitExceededException">The sheet does not fit a worksheet.</exception>
        private static void Fits(long columns, long rows)
        {
            if (columns > ColumnLetters.MaxColumns)
            {
                throw new LimitExceededException(ReportLimitNames.ExportTooWide, (int)Math.Min(columns, int.MaxValue), ColumnLetters.MaxColumns);
            }

            if (rows > ColumnLetters.MaxRows)
            {
                throw new LimitExceededException(ReportLimitNames.ExportTooWide, (int)Math.Min(rows, int.MaxValue), ColumnLetters.MaxRows);
            }
        }

        /// <summary>A pivot's result, indexed: its axes, its dimensions', attributes' and measures' columns, its cells.</summary>
        private sealed class Pivot
        {
            /// <summary>The keys of each text column's display rows, in slot order.</summary>
            private readonly Dictionary<ReportColumn, IReadOnlyList<string>> _slotKeys = new(ReferenceEqualityComparer.Instance);

            /// <summary>Indexes a pivot's result.</summary>
            /// <param name="result">The result.</param>
            /// <param name="cube">Its cube.</param>
            /// <param name="slotKeys">Gives a text column the keys its display rows hold each slot under.</param>
            public Pivot(ReportResult result, ReportCube cube, Func<ReportColumn, IReadOnlyList<string>> slotKeys)
            {
                RowDimensions = [.. result.Columns.Where(static column => column is { Role: ReportColumnRole.Dimension, Axis: 0 }).OrderBy(static column => column.Dimension)];
                ColumnDimensions = [.. result.Columns.Where(static column => column is { Role: ReportColumnRole.Dimension, Axis: 1 }).OrderBy(static column => column.Dimension)];
                Attributes = [.. result.Columns.Where(static column => column.Role == ReportColumnRole.Attribute)];
                Measures = [.. result.Columns.Where(static column => column.Role == ReportColumnRole.Measure)];
                Rows = new Axis(cube.RowMembers);
                Columns = new Axis(cube.ColumnMembers);
                foreach (ReportColumn column in result.Columns.Where(static column => column.Kind == ReportColumnKind.Text))
                {
                    _slotKeys[column] = slotKeys(column);
                }

                foreach (CubeCell cell in cube.Cells)
                {
                    Cells[(cell.Row, cell.Column)] = cell;
                }
            }

            /// <summary>The row dimensions' columns, by position.</summary>
            public List<ReportColumn> RowDimensions { get; }

            /// <summary>The column dimensions' columns, by position.</summary>
            public List<ReportColumn> ColumnDimensions { get; }

            /// <summary>The attributes' columns.</summary>
            public List<ReportColumn> Attributes { get; }

            /// <summary>The measures' columns.</summary>
            public List<ReportColumn> Measures { get; }

            /// <summary>The rows.</summary>
            public Axis Rows { get; }

            /// <summary>The columns.</summary>
            public Axis Columns { get; }

            /// <summary>Each cell, by its row and column members' ids.</summary>
            public Dictionary<(int Row, int Column), CubeCell> Cells { get; } = [];

            /// <summary>The keys a text column's display rows hold each slot under, in slot order.</summary>
            /// <param name="column">The column.</param>
            /// <returns>The keys; none for a column of another kind.</returns>
            public IReadOnlyList<string> SlotKeys(ReportColumn column)
            {
                return _slotKeys.GetValueOrDefault(column) ?? [];
            }
        }

        /// <summary>One axis's members, indexed by id and by parent.</summary>
        private sealed class Axis
        {
            /// <summary>Each member's children, in display order, by its id.</summary>
            private readonly Dictionary<int, List<CubeMember>> _children = [];

            /// <summary>Indexes an axis.</summary>
            /// <param name="members">The members, in display order.</param>
            public Axis(IReadOnlyList<CubeMember> members)
            {
                Members = members;
                foreach (CubeMember member in members)
                {
                    ById[member.Id] = member;
                }

                // --- A member under nothing, an unknown parent or the total is a root ---
                foreach (CubeMember member in members.Where(static member => member.Kind != CubeMemberKind.Total))
                {
                    if (member.Parent is int parent && ById.TryGetValue(parent, out CubeMember? above) && above.Kind != CubeMemberKind.Total)
                    {
                        if (!_children.TryGetValue(parent, out List<CubeMember>? siblings))
                        {
                            _children[parent] = siblings = [];
                        }

                        siblings.Add(member);
                    }
                    else
                    {
                        Roots.Add(member);
                    }
                }
            }

            /// <summary>The members, in display order.</summary>
            public IReadOnlyList<CubeMember> Members { get; }

            /// <summary>Each member, by its id.</summary>
            public Dictionary<int, CubeMember> ById { get; } = [];

            /// <summary>The first-level members, in display order.</summary>
            public List<CubeMember> Roots { get; } = [];

            /// <summary>A member's children, in display order.</summary>
            /// <param name="member">The member.</param>
            /// <returns>The children; none for a leaf.</returns>
            public List<CubeMember> ChildrenOf(CubeMember member)
            {
                return _children.TryGetValue(member.Id, out List<CubeMember>? children) ? children : [];
            }

            /// <summary>Whether a member has children.</summary>
            /// <param name="member">The member.</param>
            /// <returns>Whether it has.</returns>
            public bool HasChildren(CubeMember member)
            {
                return _children.ContainsKey(member.Id);
            }
        }

        /// <summary>One level column of a flat pivot.</summary>
        /// <param name="Axis">The level's axis: 0 for the rows, 1 for the columns.</param>
        /// <param name="Level">The level.</param>
        /// <param name="Dimension">Its dimension's column.</param>
        /// <param name="Ordinal">The column's position in the sheet.</param>
        /// <param name="Id">The position of a navigation's Id column; null for any other dimension.</param>
        private sealed record FlatColumn(int Axis, CubeLevel Level, ReportColumn Dimension, int Ordinal, int? Id);
    }
}
