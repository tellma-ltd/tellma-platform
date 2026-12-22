// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Data.SqlClient;
using System.Data;

namespace Tellma.Core.Data.Batches
{
    /// <summary>
    ///     One parameter a batch's command carries. A <see cref="SqlParameter" /> belongs to one
    ///     command, so every attempt creates its own from this description.
    /// </summary>
    internal abstract class BatchParameter
    {
        /// <summary>Creates the parameter's description.</summary>
        /// <param name="name">The parameter name, with its leading <c>@</c>.</param>
        protected BatchParameter(string name)
        {
            ArgumentException.ThrowIfNullOrWhiteSpace(name);
            Name = name;
        }

        /// <summary>The parameter name, with its leading <c>@</c>.</summary>
        public string Name { get; }

        /// <summary>The rows the parameter binds when it is table-valued; zero for a scalar.</summary>
        public virtual int Rows => 0;

        /// <summary>Creates the parameter for one command.</summary>
        /// <returns>The parameter.</returns>
        public abstract SqlParameter Create();

        /// <summary>Whether this parameter binds the same value as another of the same name.</summary>
        /// <param name="other">The other parameter.</param>
        /// <returns>True when binding either is binding both.</returns>
        public abstract bool BindsSame(BatchParameter other);
    }

    /// <summary>A scalar parameter, typed when it is described.</summary>
    /// <param name="name">The parameter name.</param>
    /// <param name="type">The SQL type.</param>
    /// <param name="value">The value, or null for SQL <c>NULL</c>.</param>
    /// <param name="size">The size of a sized type, or null for the provider's.</param>
    /// <param name="precision">A decimal's precision, or null for the provider's.</param>
    /// <param name="scale">A decimal's scale, or null for the provider's.</param>
    internal sealed class ScalarParameter(string name, SqlDbType type, object? value, int? size = null, byte? precision = null, byte? scale = null)
        : BatchParameter(name)
    {
        /// <summary>The SQL type.</summary>
        public SqlDbType Type { get; } = type;

        /// <summary>The value, or null for SQL <c>NULL</c>.</summary>
        public object? Value { get; } = value;

        /// <summary>The size of a sized type, or null for the provider's.</summary>
        public int? Size { get; } = size;

        /// <summary>A decimal's precision, or null for the provider's.</summary>
        public byte? Precision { get; } = precision;

        /// <summary>A decimal's scale, or null for the provider's.</summary>
        public byte? Scale { get; } = scale;

        /// <inheritdoc />
        public override SqlParameter Create()
        {
            SqlParameter parameter = new(Name, Type) { Value = Value ?? DBNull.Value };
            if (Size is int size)
            {
                parameter.Size = size;
            }

            // Both or neither: the provider derives the facets it is not given from the value.
            if (Precision is byte precision && Scale is byte scale)
            {
                parameter.Precision = precision;
                parameter.Scale = scale;
            }

            return parameter;
        }

        /// <inheritdoc />
        public override bool BindsSame(BatchParameter other)
        {
            return other is ScalarParameter scalar
                && scalar.Type == Type
                && scalar.Size == Size
                && scalar.Precision == Precision
                && scalar.Scale == Scale
                && ScalarValues.AreEqual(scalar.Value, Value);
        }
    }

    /// <summary>A <c>bit</c> parameter whose value is read each time the command is sent.</summary>
    /// <param name="name">The parameter name.</param>
    /// <param name="value">Reads the value for the attempt about to be sent.</param>
    internal sealed class AttemptParameter(string name, Func<bool> value)
        : BatchParameter(name)
    {
        /// <inheritdoc />
        public override SqlParameter Create()
        {
            return new SqlParameter(Name, SqlDbType.Bit) { Value = value() };
        }

        /// <inheritdoc />
        public override bool BindsSame(BatchParameter other)
        {
            // The value moves between attempts, so only the same parameter binds the same value.
            return ReferenceEquals(other, this);
        }
    }

    /// <summary>A table-valued parameter: rows of a table type, streamed through the binder on every attempt.</summary>
    /// <param name="name">The parameter name.</param>
    /// <param name="rows">The row list, by reference.</param>
    /// <param name="rowCount">How many rows the list held when it was bound; a list that is a collection reports its count when read.</param>
    /// <param name="factory">Creates the bound parameter; it enumerates the rows anew each time it is sent.</param>
    internal sealed class TableParameter(string name, object rows, int rowCount, Func<string, SqlParameter> factory)
        : BatchParameter(name)
    {
        /// <inheritdoc />
        /// <remarks>A list filled after it was bound, such as a job's outcomes, counts the rows it holds when it is sent.</remarks>
        public override int Rows => rows is System.Collections.ICollection collection ? collection.Count : rowCount;

        /// <inheritdoc />
        public override SqlParameter Create()
        {
            return factory(Name);
        }

        /// <inheritdoc />
        public override bool BindsSame(BatchParameter other)
        {
            // One list bound twice is one binding; equal rows in two lists are two.
            return other is TableParameter table && ReferenceEquals(table.RowList, RowList);
        }

        /// <summary>The bound list, compared by reference.</summary>
        private object RowList => rows;
    }
}
