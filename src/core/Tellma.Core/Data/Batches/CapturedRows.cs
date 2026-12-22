// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Concurrent;
using System.Reflection;
using Tellma.Core.Abstractions.Entities;

namespace Tellma.Core.Data.Batches
{
    // A re-run of the validators is answered from the rounds already run, so a request must be found
    // again by what it asks (spec 0015 §5.1). A validator builds its list of ids anew on each run, so
    // the list is known by its rows. The rows are copied when the load is requested and the copy is
    // what the round sends: a list changed afterwards can neither match a load that never read it nor
    // change what an earlier request loads.
    /// <summary>
    ///     The rows of a table-type list a raw load names, copied as they were when it was requested.
    ///     Two are equal when they hold equal rows of one type in one order.
    /// </summary>
    internal sealed class CapturedRows : IEquatable<CapturedRows>
    {
        /// <summary>Copies one object, field by field.</summary>
        private static readonly Func<object, object> Clone = typeof(object)
            .GetMethod(nameof(MemberwiseClone), BindingFlags.Instance | BindingFlags.NonPublic)!
            .CreateDelegate<Func<object, object>>();

        /// <summary>The columns of each row type seen; null for one that is not told apart by its values.</summary>
        private static readonly ConcurrentDictionary<Type, PropertyInfo[]?> Columns = new();

        /// <summary>The rows' type.</summary>
        private readonly Type _rowType;

        /// <summary>Every row's values in turn, each row's in the order of its type's columns.</summary>
        private readonly object?[] _values;

        /// <summary>The precomputed hash.</summary>
        private readonly int _hash;

        /// <summary>Copies rows.</summary>
        /// <param name="rowType">The rows' type.</param>
        /// <param name="columns">The type's columns.</param>
        /// <param name="rows">The rows, none null.</param>
        private CapturedRows(Type rowType, PropertyInfo[] columns, object[] rows)
        {
            _rowType = rowType;
            var copies = Array.CreateInstance(rowType, rows.Length);
            _values = new object?[rows.Length * columns.Length];
            HashCode hash = new();
            hash.Add(rowType);
            hash.Add(rows.Length);
            for (int index = 0; index < rows.Length; index++)
            {
                object copy = Clone(rows[index]);
                copies.SetValue(copy, index);
                for (int column = 0; column < columns.Length; column++)
                {
                    object? value = columns[column].GetValue(copy);
                    _values[(index * columns.Length) + column] = value;
                    hash.Add(ScalarValues.HashOf(value));
                }
            }

            Rows = copies;
            _hash = hash.ToHashCode();
        }

        /// <summary>The copied rows: an array of their type, which binds as the list did.</summary>
        public object Rows { get; }

        /// <summary>Copies the rows of a list a raw load names.</summary>
        /// <param name="argument">A hole's value.</param>
        /// <returns>
        ///     The rows; null for a value that is no list of a table type, for a row type with a
        ///     column that is not a plain value, and for a list with a null row, which the batch refuses.
        /// </returns>
        public static CapturedRows? Of(object? argument)
        {
            // --- The row type a batch would bind the list as ---
            if (argument is not IEnumerable<object> list
                || argument.GetType().GetInterfaces()
                    .Where(static candidate => candidate.IsGenericType && candidate.GetGenericTypeDefinition() == typeof(IReadOnlyList<>))
                    .Select(static candidate => candidate.GetGenericArguments()[0])
                    .FirstOrDefault(static candidate => !candidate.IsValueType) is not Type rowType
                || Columns.GetOrAdd(rowType, ColumnsOf) is not PropertyInfo[] columns)
            {
                return null;
            }

            object[] rows = [.. list];
            return Array.Exists(rows, static row => row is null) ? null : new CapturedRows(rowType, columns, rows);
        }

        /// <inheritdoc />
        public bool Equals(CapturedRows? other)
        {
            if (other is null || other._hash != _hash || other._rowType != _rowType || other._values.Length != _values.Length)
            {
                return false;
            }

            for (int index = 0; index < _values.Length; index++)
            {
                if (!ScalarValues.AreEqual(_values[index], other._values[index]))
                {
                    return false;
                }
            }

            return true;
        }

        /// <inheritdoc />
        public override bool Equals(object? obj)
        {
            return Equals(obj as CapturedRows);
        }

        /// <inheritdoc />
        public override int GetHashCode()
        {
            return _hash;
        }

        /// <summary>The columns of a row type.</summary>
        /// <param name="rowType">The type.</param>
        /// <returns>The columns; null when the type is no table type, or a property of it holds more than an immutable plain value.</returns>
        private static PropertyInfo[]? ColumnsOf(Type rowType)
        {
            if (!rowType.IsDefined(typeof(TableTypeAttribute), inherit: true))
            {
                return null;
            }

            PropertyInfo[] columns = rowType.GetProperties(BindingFlags.Instance | BindingFlags.Public);
            return columns.Length > 0 && Array.TrueForAll(columns, static column => column.CanRead && column.GetIndexParameters().Length == 0 && ScalarValues.IsImmutable(column.PropertyType))
                ? columns
                : null;
        }
    }
}
