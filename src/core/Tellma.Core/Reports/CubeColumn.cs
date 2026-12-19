// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Data.SqlTypes;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Serialization;
using Tellma.Core.Abstractions.Api;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §8.6 and §9.3: the cube builder reads a pivot's keys, labels and attributes from the
    // typed buffers the reader filled, never boxing a leaf row's cell. Each column answers three
    // questions in its own type: which values are one member (as SQL groups them: text ignoring case
    // and trailing spaces), in what order members show (by value), and a total order on the exact
    // values that makes the build independent of the order SQL returned the rows in.
    /// <summary>One column of a pivot's leaf rows or member rows, read in its own type.</summary>
    internal abstract class CubeColumn
    {
        /// <summary>The rows.</summary>
        private readonly QueryRowSet _rows;

        /// <summary>Initializes the column.</summary>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The column's ordinal.</param>
        private protected CubeColumn(QueryRowSet rows, int ordinal)
        {
            _rows = rows;
            Ordinal = ordinal;
        }

        /// <summary>The column's ordinal in its rows.</summary>
        public int Ordinal { get; }

        /// <summary>Reads a column of a pivot's rows.</summary>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The column's ordinal.</param>
        /// <param name="culture">The request's culture, whose collation orders text values.</param>
        /// <returns>The column.</returns>
        /// <exception cref="InvalidOperationException">The ordinal is out of range, or the column holds no value a pivot reads.</exception>
        public static CubeColumn Of(QueryRowSet rows, int ordinal, CultureInfo culture)
        {
            ArgumentNullException.ThrowIfNull(rows);
            ArgumentNullException.ThrowIfNull(culture);
            if (ordinal < 0 || ordinal >= rows.Columns.Count)
            {
                throw new InvalidOperationException($"A pivot reads column {ordinal} of rows that have {rows.Columns.Count}.");
            }

            QueryexType type = rows.Columns[ordinal].Type;
            return rows.GetBuffer(ordinal) switch
            {
                // --- Text: a hierarchy position by its path, any other text as SQL groups it, ignoring case and trailing spaces ---
                string[] values when type == QueryexType.QxHierarchyId => new Typed<string>(rows, ordinal, values, StringComparer.Ordinal, HierarchyOrder.Instance, StringComparer.Ordinal),
                string[] values => new Typed<string>(rows, ordinal, values, TextEquality.Instance, new TextOrder(culture.CompareInfo), StringComparer.Ordinal),

                // --- An instant equals another at the same instant, whatever its offset; the offset only settles the exact order ---
                DateTimeOffset[] values => new Typed<DateTimeOffset>(rows, ordinal, values, EqualityComparer<DateTimeOffset>.Default, Comparer<DateTimeOffset>.Default, ExactInstantOrder.Instance),

                // --- An identifier in SQL Server's order, which compares its last bytes first ---
                Guid[] values => new Typed<Guid>(rows, ordinal, values, EqualityComparer<Guid>.Default, SqlGuidOrder.Instance, Comparer<Guid>.Default),

                // --- Numbers, truth values and dates by their own order ---
                int[] values => Plain(rows, ordinal, values),
                long[] values => Plain(rows, ordinal, values),
                short[] values => Plain(rows, ordinal, values),
                byte[] values => Plain(rows, ordinal, values),
                decimal[] values => Plain(rows, ordinal, values),
                double[] values => Plain(rows, ordinal, values),
                bool[] values => Plain(rows, ordinal, values),
                DateOnly[] values => Plain(rows, ordinal, values),
                DateTime[] values => Plain(rows, ordinal, values),
                _ => throw new InvalidOperationException($"A pivot reads no value of the column '{rows.Columns[ordinal].Name}', of type {type}."),
            };
        }

        /// <summary>Whether a row's cell is null.</summary>
        /// <param name="row">The row.</param>
        /// <returns>True when it is.</returns>
        public bool IsNull(int row)
        {
            return _rows.IsNull(Ordinal, row);
        }

        /// <summary>A row's cell, boxed: for a display name's renderer, which reads a few members' cells.</summary>
        /// <param name="row">The row.</param>
        /// <returns>The cell; null when it is null.</returns>
        public object? Box(int row)
        {
            return IsNull(row) ? null : _rows.GetBuffer(Ordinal).GetValue(row);
        }

        /// <summary>Compares two rows' exact cells: a total order, nulls first, that tells apart values the members do not.</summary>
        /// <param name="x">One row.</param>
        /// <param name="y">The other.</param>
        /// <returns>Negative when the first comes first, positive when the second does, zero when the cells are identical.</returns>
        public abstract int CompareExact(int x, int y);

        /// <summary>Compares two rows' non-null cells by value, as members show.</summary>
        /// <param name="x">One row.</param>
        /// <param name="y">The other.</param>
        /// <returns>Negative when the first comes first, positive when the second does, zero when they show as one.</returns>
        public abstract int CompareValues(int x, int y);

        /// <summary>
        ///     The class of a row's cell: one number per value as members tell values apart, numbered
        ///     in the order the values are first classified.
        /// </summary>
        /// <param name="row">The row.</param>
        /// <returns>The class; -1 for a null.</returns>
        public abstract int Classify(int row);

        /// <summary>The class another column's cell already has in this column, without classifying it.</summary>
        /// <param name="other">The other column, of this column's type.</param>
        /// <param name="row">The other column's row.</param>
        /// <returns>The class; -1 for a null, or a value this column never classified.</returns>
        /// <exception cref="InvalidOperationException">The other column holds another type.</exception>
        public abstract int Find(CubeColumn other, int row);

        /// <summary>Writes a row's cell in the platform's JSON encoding: decimal and long values as text.</summary>
        /// <param name="writer">The writer.</param>
        /// <param name="row">The row.</param>
        public abstract void Write(Utf8JsonWriter writer, int row);

        /// <summary>A column whose values order and group by their own comparers.</summary>
        /// <typeparam name="T">The element type.</typeparam>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The column's ordinal.</param>
        /// <param name="values">The buffer.</param>
        /// <returns>The column.</returns>
        private static Typed<T> Plain<T>(QueryRowSet rows, int ordinal, T[] values)
            where T : notnull
        {
            return new Typed<T>(rows, ordinal, values, EqualityComparer<T>.Default, Comparer<T>.Default, Comparer<T>.Default);
        }

        /// <summary>A column of one element type.</summary>
        /// <typeparam name="T">The element type.</typeparam>
        /// <param name="rows">The rows.</param>
        /// <param name="ordinal">The column's ordinal.</param>
        /// <param name="values">The buffer.</param>
        /// <param name="equality">Which values are one member.</param>
        /// <param name="order">The order members show in.</param>
        /// <param name="exact">The total order on exact values.</param>
        private sealed class Typed<T>(QueryRowSet rows, int ordinal, T[] values, IEqualityComparer<T> equality, IComparer<T> order, IComparer<T> exact)
            : CubeColumn(rows, ordinal)
            where T : notnull
        {
            /// <summary>The platform's JSON converter of the element type.</summary>
            private static readonly JsonConverter<T> Converter = (JsonConverter<T>)TellmaJson.Options.GetConverter(typeof(T));

            /// <summary>Each value's class, by value as members tell values apart.</summary>
            private readonly Dictionary<T, int> _classes = new(equality);

            /// <summary>The buffer.</summary>
            private T[] Values => values;

            /// <inheritdoc />
            public override int CompareExact(int x, int y)
            {
                bool xNull = IsNull(x);
                bool yNull = IsNull(y);
                return xNull || yNull ? yNull.CompareTo(xNull) : exact.Compare(values[x], values[y]);
            }

            /// <inheritdoc />
            public override int CompareValues(int x, int y)
            {
                return order.Compare(values[x], values[y]);
            }

            /// <inheritdoc />
            public override int Classify(int row)
            {
                if (IsNull(row))
                {
                    return -1;
                }

                // A new value takes the next class.
                ref int found = ref CollectionsMarshal.GetValueRefOrAddDefault(_classes, values[row], out bool exists);
                if (!exists)
                {
                    found = _classes.Count - 1;
                }

                return found;
            }

            /// <inheritdoc />
            public override int Find(CubeColumn other, int row)
            {
                return other is not Typed<T> typed
                    ? throw new InvalidOperationException($"A pivot matches a column of {typeof(T).Name} against a column of another type.")
                    : typed.IsNull(row) ? -1 : _classes.TryGetValue(typed.Values[row], out int found) ? found : -1;
            }

            /// <inheritdoc />
            public override void Write(Utf8JsonWriter writer, int row)
            {
                if (IsNull(row))
                {
                    writer.WriteNullValue();
                }
                else
                {
                    Converter.Write(writer, values[row], TellmaJson.Options);
                }
            }
        }

        /// <summary>Text as SQL groups it on the platform's collation: ignoring case and trailing spaces.</summary>
        private sealed class TextEquality : IEqualityComparer<string>
        {
            /// <summary>The one instance.</summary>
            public static readonly TextEquality Instance = new();

            /// <inheritdoc />
            public bool Equals(string? x, string? y)
            {
                return StringComparer.InvariantCultureIgnoreCase.Equals(x?.TrimEnd(' '), y?.TrimEnd(' '));
            }

            /// <inheritdoc />
            public int GetHashCode(string obj)
            {
                return StringComparer.InvariantCultureIgnoreCase.GetHashCode(obj.TrimEnd(' '));
            }
        }

        /// <summary>
        ///     Text in the request's culture, with runs of digits compared as numbers, as the client's
        ///     collator orders it; ordinally on a tie.
        /// </summary>
        /// <param name="collation">The culture's collation.</param>
        internal sealed class TextOrder(CompareInfo collation) : IComparer<string>
        {
            /// <inheritdoc />
            public int Compare(string? x, string? y)
            {
                int order = collation.Compare(x, y, CompareOptions.NumericOrdering);
                return order != 0 ? order : string.CompareOrdinal(x, y);
            }
        }

        /// <summary>Instants in time order, then by offset: the exact order of values that are one instant.</summary>
        private sealed class ExactInstantOrder : IComparer<DateTimeOffset>
        {
            /// <summary>The one instance.</summary>
            public static readonly ExactInstantOrder Instance = new();

            /// <inheritdoc />
            public int Compare(DateTimeOffset x, DateTimeOffset y)
            {
                int order = x.UtcTicks.CompareTo(y.UtcTicks);
                return order != 0 ? order : x.Offset.CompareTo(y.Offset);
            }
        }

        /// <summary>Identifiers in SQL Server's order.</summary>
        private sealed class SqlGuidOrder : IComparer<Guid>
        {
            /// <summary>The one instance.</summary>
            public static readonly SqlGuidOrder Instance = new();

            /// <inheritdoc />
            public int Compare(Guid x, Guid y)
            {
                return new SqlGuid(x).CompareTo(new SqlGuid(y));
            }
        }

        /// <summary>
        ///     Hierarchy positions in tree order: level by level, each level's dotted parts as
        ///     numbers, an ancestor before its descendants.
        /// </summary>
        private sealed class HierarchyOrder : IComparer<string>
        {
            /// <summary>The one instance.</summary>
            public static readonly HierarchyOrder Instance = new();

            /// <inheritdoc />
            public int Compare(string? x, string? y)
            {
                if (x is null || y is null)
                {
                    return x is null ? (y is null ? 0 : -1) : 1;
                }

                // --- Part by part, '/' and '.' both separating parts; a path that ends first is the ancestor ---
                int i = 0;
                int j = 0;
                while (true)
                {
                    i = Skip(x, i, out char xSeparator);
                    j = Skip(y, j, out char ySeparator);
                    bool xEnded = i >= x.Length;
                    bool yEnded = j >= y.Length;
                    if (xEnded || yEnded)
                    {
                        return xEnded == yEnded ? 0 : xEnded ? -1 : 1;
                    }

                    // A level refined by a dotted part sorts after the level it refines.
                    if (xSeparator != ySeparator)
                    {
                        return xSeparator == '/' ? -1 : 1;
                    }

                    int order = Number(x, ref i).CompareTo(Number(y, ref j));
                    if (order != 0)
                    {
                        return order;
                    }
                }
            }

            /// <summary>Skips the separators before a part.</summary>
            /// <param name="path">The path.</param>
            /// <param name="index">Where to start.</param>
            /// <param name="separator">The last separator skipped: '/' at a new level, '.' within one.</param>
            /// <returns>The part's start, or the end.</returns>
            private static int Skip(string path, int index, out char separator)
            {
                separator = '/';
                while (index < path.Length && path[index] is '/' or '.')
                {
                    separator = path[index];
                    index++;
                }

                return index;
            }

            /// <summary>Reads one part as a number.</summary>
            /// <param name="path">The path.</param>
            /// <param name="index">The part's start; left just past it.</param>
            /// <returns>The number.</returns>
            private static long Number(string path, ref int index)
            {
                bool negative = path[index] == '-';
                if (negative)
                {
                    index++;
                }

                long value = 0;
                while (index < path.Length && path[index] is >= '0' and <= '9')
                {
                    value = unchecked((value * 10) + (path[index] - '0'));
                    index++;
                }

                return negative ? -value : value;
            }
        }
    }
}
