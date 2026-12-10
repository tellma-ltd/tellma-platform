// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Buffers;
using System.Collections;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Reports;
using Tellma.Core.Data;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    /// <summary>The cube builder: the cells.</summary>
    internal sealed partial class CubeBuilder
    {
        /// <summary>The cells whose partials overflowed, or that folded in a cell that did; null while none has.</summary>
        private HashSet<int>? _overflowed;

        /// <summary>The first overflow, which an overflowed cell fails with.</summary>
        private QueryexEvaluationException? _overflow;

        // Spec 0033 §8.6 steps 3-6: each leaf row loads its partials into the cell of its deepest row
        // and column members; the cells fold into their parents up the row chains, then up the column
        // chains, each fold once per cell and partial; then every cell evaluates every measure.
        // §8.11 "Several failures": the run names the first failing cell in member order, so a sum
        // that passes 38 digits while loading or folding does not fail at once. Its cell is marked,
        // every cell that folds it in is marked with it (its own sum holds the overflowed one), and
        // the evaluation, in (row id, column id) order, fails at the first cell that is marked or
        // whose measure fails. Marking costs nothing until a sum overflows.
        /// <summary>Loads, folds and evaluates the cells.</summary>
        /// <param name="rows">The row axis, numbered.</param>
        /// <param name="columns">The column axis, numbered.</param>
        /// <returns>The cells, by row id, then column id.</returns>
        /// <exception cref="LimitExceededException">The cells, or the cells times the partials, pass their caps.</exception>
        /// <exception cref="CubeMeasureFailedException">
        ///     The first failing cell in member order: one whose partials overflowed, or whose measure
        ///     divides by zero or overflows.
        /// </exception>
        private List<CubeCell> Cells(Axis rows, Axis columns)
        {
            IReadOnlyList<MeasurePartial> partials = _measures.Partials;
            PartialTable table = _evaluator.CreateTable(Math.Min(_leaf.RowCount, _limits.Cells));
            CellMap map = new(table, rows.Ordered.Count + 1, _limits, partials.Count);
            int[] rowParents = Parents(rows);
            int[] columnParents = Parents(columns);

            // --- Load: each leaf row's partials into its leaf cell; an absent partial contributes nothing ---
            Enter(CubePhase.Load);
            Array[] buffers = [.. partials.Select(partial => _leaf.GetBuffer(partial.Ordinal))];
            for (int position = 0; position < _order.Length; position++)
            {
                Tick();
                int leaf = _order[position];
                int row = rows.Members[rows.Deepest[position]].Id;
                int column = columns.Members[columns.Deepest[position]].Id;
                int cell = map.GetOrAdd(row, column, out _);
                if (Overflowed(cell))
                {
                    continue;
                }

                try
                {
                    for (int partial = 0; partial < partials.Count; partial++)
                    {
                        if (!_leaf.IsNull(partials[partial].Ordinal, leaf))
                        {
                            table.Add(cell, partial, buffers[partial], leaf);
                        }
                    }
                }
                catch (QueryexEvaluationException failure)
                {
                    Overflow(cell, failure);
                }
            }

            // --- Fold up the rows: children before parents, since a child's id is greater ---
            Enter(CubePhase.RowFold);
            for (int row = rowParents.Length - 1; row >= 0; row--)
            {
                if (rowParents[row] is int parent and >= 0 && map.Columns(row) is List<int> present)
                {
                    for (int index = 0; index < present.Count; index++)
                    {
                        Tick();
                        int column = present[index];
                        _ = Merge(map, table, (parent, column), (row, column));
                    }
                }
            }

            // --- Fold up the columns, row by row: the greatest column id first, each parent as it appears ---
            Enter(CubePhase.ColumnFold);
            PriorityQueue<int, int> pending = new();
            for (int row = 0; row < rowParents.Length; row++)
            {
                if (map.Columns(row) is not List<int> present)
                {
                    continue;
                }

                pending.Clear();
                foreach (int column in present)
                {
                    pending.Enqueue(column, -column);
                }

                while (pending.TryDequeue(out int column, out _))
                {
                    Tick();
                    if (columnParents[column] is int parent and >= 0)
                    {
                        if (Merge(map, table, (row, parent), (row, column)))
                        {
                            pending.Enqueue(parent, -parent);
                        }
                    }
                }
            }

            Enter(CubePhase.Evaluate);
            return Evaluate(map, table, rows, columns);
        }

        /// <summary>
        ///     Merges one cell into another, adding the target when it is new. An overflowed source
        ///     overflows the target with it, and a sum that overflows merging marks the target.
        /// </summary>
        /// <param name="map">The cells.</param>
        /// <param name="table">The partials.</param>
        /// <param name="target">The target's row and column ids.</param>
        /// <param name="source">The source's row and column ids.</param>
        /// <returns>Whether the target was new.</returns>
        private bool Merge(CellMap map, PartialTable table, (int Row, int Column) target, (int Row, int Column) source)
        {
            int into = map.GetOrAdd(target.Row, target.Column, out bool added);
            int from = map.Find(source.Row, source.Column);
            if (Overflowed(from) || Overflowed(into))
            {
                // A marked target's partials are no longer whole, so nothing more folds into them.
                _ = _overflowed!.Add(into);
                return added;
            }

            try
            {
                table.Merge(into, from);
            }
            catch (QueryexEvaluationException failure)
            {
                Overflow(into, failure);
            }

            return added;
        }

        /// <summary>Whether a cell overflowed, or folded in one that did.</summary>
        /// <param name="cell">The cell.</param>
        /// <returns>Whether it is marked.</returns>
        private bool Overflowed(int cell)
        {
            return _overflowed is not null && _overflowed.Contains(cell);
        }

        /// <summary>Marks a cell whose sum passed 38 digits, keeping the first overflow to fail with.</summary>
        /// <param name="cell">The cell.</param>
        /// <param name="failure">The overflow.</param>
        private void Overflow(int cell, QueryexEvaluationException failure)
        {
            _ = (_overflowed ??= []).Add(cell);
            _overflow ??= failure;
        }

        /// <summary>
        ///     Evaluates every cell's measures in (row id, column id) order, failing at the first cell
        ///     that overflowed or whose measure fails, and writes the values into one document.
        /// </summary>
        /// <param name="map">The cells.</param>
        /// <param name="table">The partials.</param>
        /// <param name="rows">The row axis.</param>
        /// <param name="columns">The column axis.</param>
        /// <returns>The cells, by row id, then column id.</returns>
        private List<CubeCell> Evaluate(CellMap map, PartialTable table, Axis rows, Axis columns)
        {
            int measures = _measures.Items.Count;
            List<(int Row, int Column)> emitted = new(map.Count);
            ArrayBufferWriter<byte> buffer = new();
            using (Utf8JsonWriter writer = new(buffer, new JsonWriterOptions { Encoder = TellmaJson.Options.Encoder }))
            {
                writer.WriteStartArray();
                for (int row = 0; row <= rows.Ordered.Count; row++)
                {
                    if (map.Columns(row) is not List<int> present)
                    {
                        continue;
                    }

                    present.Sort();
                    foreach (int column in present)
                    {
                        Tick();
                        int cell = map.Find(row, column);

                        // An overflowed cell fails before its measures, which no one partial's overflow names.
                        if (Overflowed(cell))
                        {
                            throw Failed(null, _overflow!, rows, row, columns, column);
                        }

                        for (int measure = 0; measure < measures; measure++)
                        {
                            MeasureValue value;
                            try
                            {
                                value = _evaluator.Evaluate(table, cell, measure);
                            }
                            catch (QueryexEvaluationException failure)
                            {
                                throw Failed(measure, failure, rows, row, columns, column);
                            }

                            Write(writer, value);
                        }

                        emitted.Add((row, column));
                    }
                }

                writer.WriteEndArray();
            }

            // --- One document of scalars, which a cell's values index in constant time ---
            Utf8JsonReader reader = new(buffer.WrittenSpan);
            _ = reader.Read();
            var values = JsonElement.ParseValue(ref reader);
            List<CubeCell> cells = new(emitted.Count);
            for (int index = 0; index < emitted.Count; index++)
            {
                cells.Add(new CubeCell(emitted[index].Row, emitted[index].Column, new CellValues(values, index * measures, measures)));
            }

            return cells;
        }

        /// <summary>Each member id's parent id on an axis.</summary>
        /// <param name="axis">The axis, numbered.</param>
        /// <returns>The parent of each id; -1 at the total, at a first-level member of an axis without one, and at an unused id.</returns>
        private static int[] Parents(Axis axis)
        {
            int[] parents = new int[axis.Ordered.Count + 1];
            Array.Fill(parents, -1);
            foreach (Member member in axis.Ordered)
            {
                parents[member.Id] = member.Parent < 0 ? -1
                    : member.Parent == 0 ? (axis.HasTotal ? 0 : -1)
                    : axis.Members[member.Parent].Id;
            }

            return parents;
        }

        /// <summary>A measure's failure in a cell, with the cell's captions.</summary>
        /// <param name="measure">The measure; null for a cell whose partials overflowed loading or folding.</param>
        /// <param name="failure">The evaluator's failure.</param>
        /// <param name="rows">The row axis.</param>
        /// <param name="row">The cell's row id.</param>
        /// <param name="columns">The column axis.</param>
        /// <param name="column">The cell's column id.</param>
        /// <returns>The exception to throw.</returns>
        private CubeMeasureFailedException Failed(int? measure, QueryexEvaluationException failure, Axis rows, int row, Axis columns, int column)
        {
            string reason = failure.Code == QueryexEvaluationException.DivisionByZero ? ArithmeticFailureException.DivideByZero : ArithmeticFailureException.Overflow;
            return new CubeMeasureFailedException(measure, reason, Captions(rows, row), Captions(columns, column), failure);
        }

        // Spec 0033 §9.3 and spec 0016 §3.2: a measure's value in the platform's encoding: numbers as
        // decimal text at the evaluator's full scale, dates as the converters write them.
        /// <summary>Writes one measure's value.</summary>
        /// <param name="writer">The writer.</param>
        /// <param name="value">The value.</param>
        private static void Write(Utf8JsonWriter writer, MeasureValue value)
        {
            if (value.IsNull)
            {
                writer.WriteNullValue();
                return;
            }

            switch (value.Type)
            {
                case QueryexType.QxNumeric:
                    writer.WriteStringValue(value.Number.ToString());
                    break;
                case QueryexType.QxBool:
                    writer.WriteBooleanValue(value.Boolean);
                    break;
                case QueryexType.QxDate:
                    Converted<DateOnly>.Write(writer, value.Date);
                    break;
                case QueryexType.QxDateTime:
                    Converted<DateTime>.Write(writer, value.DateTime);
                    break;
                case QueryexType.QxDateTimeOffset:
                    Converted<DateTimeOffset>.Write(writer, value.DateTimeOffset);
                    break;
                case QueryexType.QxString:
                case QueryexType.QxHierarchyId:
                    writer.WriteStringValue(value.Text);
                    break;

                // An identifier or a place is no measure's result: only its presence is ever aggregated.
                case QueryexType.QxGuid:
                case QueryexType.QxGeography:
                default:
                    throw new InvalidOperationException($"A measure of type {value.Type} has no value in a pivot cell.");
            }
        }

        /// <summary>The platform's converter of one type.</summary>
        /// <typeparam name="T">The type.</typeparam>
        private static class Converted<T>
        {
            /// <summary>The converter.</summary>
            private static readonly JsonConverter<T> Converter = (JsonConverter<T>)TellmaJson.Options.GetConverter(typeof(T));

            /// <summary>Writes a value.</summary>
            /// <param name="writer">The writer.</param>
            /// <param name="value">The value.</param>
            public static void Write(Utf8JsonWriter writer, T value)
            {
                Converter.Write(writer, value, TellmaJson.Options);
            }
        }

        // Spec 0033 §8.6 "While building": the cells are capped as they appear, and so are the cells
        // times the partials each holds, which bound the table's memory.
        /// <summary>The cube's cells by row and column ids, each a cell of the partials' table.</summary>
        /// <param name="table">The partials' table.</param>
        /// <param name="rows">How many row ids there can be.</param>
        /// <param name="limits">The caps.</param>
        /// <param name="partials">How many partials each cell holds.</param>
        private sealed class CellMap(PartialTable table, int rows, CubeLimits limits, int partials)
        {
            /// <summary>Each cell, by its row id in the high half and its column id in the low half.</summary>
            private readonly Dictionary<long, int> _cells = [];

            /// <summary>Each row id's column ids, in the order they appeared; null for a row with none.</summary>
            private readonly List<int>?[] _columns = new List<int>?[rows];

            /// <summary>How many cells there are.</summary>
            public int Count => _cells.Count;

            /// <summary>A cell, added when it is new.</summary>
            /// <param name="row">The row id.</param>
            /// <param name="column">The column id.</param>
            /// <param name="added">Whether it was new.</param>
            /// <returns>The cell.</returns>
            /// <exception cref="LimitExceededException">The cells, or the cells times the partials, pass their caps.</exception>
            public int GetOrAdd(int row, int column, out bool added)
            {
                ref int cell = ref CollectionsMarshal.GetValueRefOrAddDefault(_cells, Key(row, column), out bool exists);
                added = !exists;
                if (!exists)
                {
                    long weight = (long)_cells.Count * partials;
                    if (_cells.Count > limits.Cells || weight > limits.CellPartials)
                    {
                        // The partials' cap is reported when only it is passed.
                        throw _cells.Count > limits.Cells
                            ? new LimitExceededException(ReportLimitNames.TooManyCells, _cells.Count, limits.Cells)
                            : new LimitExceededException(ReportLimitNames.TooManyCells, (int)Math.Min(weight, int.MaxValue), limits.CellPartials);
                    }

                    cell = table.AddCell();
                    (_columns[row] ??= []).Add(column);
                }

                return cell;
            }

            /// <summary>A cell that exists.</summary>
            /// <param name="row">The row id.</param>
            /// <param name="column">The column id.</param>
            /// <returns>The cell.</returns>
            public int Find(int row, int column)
            {
                return _cells[Key(row, column)];
            }

            /// <summary>A row id's column ids.</summary>
            /// <param name="row">The row id.</param>
            /// <returns>The column ids; null for none.</returns>
            public List<int>? Columns(int row)
            {
                return _columns[row];
            }

            /// <summary>A cell's key.</summary>
            /// <param name="row">The row id.</param>
            /// <param name="column">The column id.</param>
            /// <returns>The key.</returns>
            private static long Key(int row, int column)
            {
                return ((long)row << 32) | (uint)column;
            }
        }

        /// <summary>A cell's measures' values: a slice of the document of every cell's values.</summary>
        /// <param name="values">The document's array.</param>
        /// <param name="start">The cell's first value.</param>
        /// <param name="count">How many measures there are.</param>
        private sealed class CellValues(JsonElement values, int start, int count) : IReadOnlyList<JsonElement?>
        {
            /// <inheritdoc />
            public int Count => count;

            /// <inheritdoc />
            public JsonElement? this[int index]
            {
                get
                {
                    ArgumentOutOfRangeException.ThrowIfNegative(index);
                    ArgumentOutOfRangeException.ThrowIfGreaterThanOrEqual(index, count);
                    return Present(values[start + index]);
                }
            }

            /// <inheritdoc />
            public IEnumerator<JsonElement?> GetEnumerator()
            {
                for (int index = 0; index < count; index++)
                {
                    yield return this[index];
                }
            }

            /// <inheritdoc />
            IEnumerator IEnumerable.GetEnumerator()
            {
                return GetEnumerator();
            }
        }
    }

    /// <summary>A pivot measure that failed in a cell, or a cell whose partials overflowed rolling up.</summary>
    /// <param name="measure">The measure's position; null for a cell whose partials overflowed, which no one measure owns.</param>
    /// <param name="reason">The reason: <c>divide-by-zero</c> or <c>overflow</c>.</param>
    /// <param name="row">The cell's row captions, outermost first; empty for the total.</param>
    /// <param name="column">The cell's column captions, outermost first; empty for the total.</param>
    /// <param name="innerException">The evaluator's failure.</param>
    internal sealed class CubeMeasureFailedException(int? measure, string reason, IReadOnlyList<string?> row, IReadOnlyList<string?> column, Exception innerException)
        : Exception($"A pivot measure failed in a cell: {reason}.", innerException)
    {
        /// <summary>The measure's position; null for a cell whose partials overflowed.</summary>
        public int? Measure { get; } = measure;

        /// <summary>The reason: <c>divide-by-zero</c> or <c>overflow</c>.</summary>
        public string Reason { get; } = reason;

        /// <summary>The cell's row captions, outermost first.</summary>
        public IReadOnlyList<string?> Row { get; } = row;

        /// <summary>The cell's column captions, outermost first.</summary>
        public IReadOnlyList<string?> Column { get; } = column;
    }
}
