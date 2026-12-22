// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Queryex
{
    /// <summary>
    ///     One scalar property of an entity.
    /// </summary>
    /// <remarks>
    ///     Carries two names that are never interchangeable: a logical one that expression authors
    ///     write and the binder resolves, and a physical one that only the emitter reads. Keeping
    ///     them apart as separate fields is what makes leaking a logical name into SQL structurally
    ///     impossible rather than a discipline to maintain.
    /// </remarks>
    public sealed class PropertyDescriptor
    {
        /// <summary>Initializes the descriptor. Built through <see cref="QueryexSchemaBuilder" />.</summary>
        /// <param name="name">The logical property name.</param>
        /// <param name="column">The physical column name, unquoted.</param>
        /// <param name="type">The property's type.</param>
        /// <param name="isNotNull">Whether the column cannot hold an absent value.</param>
        /// <param name="isUnique">Whether the column is backed by a unique constraint or index.</param>
        /// <param name="storeType">The physical column type, or null for the default mapping.</param>
        /// <param name="collation">The column's own collation, or null when it takes the database's.</param>
        /// <param name="slotColumns">A localized field's columns, slot 1 first; null for an ordinary property.</param>
        internal PropertyDescriptor(
            string name,
            string column,
            QueryexType type,
            bool isNotNull,
            bool isUnique,
            QueryexStoreType? storeType,
            string? collation = null,
            IReadOnlyList<string>? slotColumns = null)
        {
            Name = name;
            Column = column;
            Type = type;
            IsNotNull = isNotNull;
            IsUnique = isUnique;
            StoreType = storeType;
            Collation = collation;
            SlotColumns = slotColumns ?? [];
        }

        /// <summary>The logical property name, as expression authors write it.</summary>
        public string Name { get; }

        /// <summary>
        ///     The physical column name, unquoted. Host-authored; the emitter quotes it and it is
        ///     one of only two pieces of host text that ever reach emitted SQL.
        /// </summary>
        /// <remarks>A localized field's is its first slot's, the text every language falls back to.</remarks>
        public string Column { get; }

        /// <summary>The property's type in the language.</summary>
        public QueryexType Type { get; }

        /// <summary>
        ///     True when the column cannot hold an absent value. The nullity analysis builds on it,
        ///     and the emitter omits guards on its strength, so it must be truthful.
        /// </summary>
        public bool IsNotNull { get; }

        /// <summary>
        ///     True when the column is backed by a unique constraint or index. Must be truthful:
        ///     the hierarchy predicates depend on it to identify at most one row per key.
        /// </summary>
        /// <remarks>An entity's key is treated as unique however the host declared it.</remarks>
        public bool IsUnique { get; internal set; }

        /// <summary>
        ///     The physical column type, structured rather than free text. Consulted only to type
        ///     the parameter slots whose values are compared against this column; the language's
        ///     semantics never read it. Null applies the default mapping for <see cref="Type" />.
        /// </summary>
        public QueryexStoreType? StoreType { get; }

        /// <summary>
        ///     The collation the column declares for itself, or null when it takes the database's.
        ///     Host-authored and checked to be a bare collation name. Read only where a value of the
        ///     database's collation meets the column: the keys of a table the host supplies are
        ///     converted to it, so the comparison neither conflicts nor touches the column.
        /// </summary>
        public string? Collation { get; }

        /// <summary>
        ///     The columns a localized field chooses from, slot 1 first; empty for an ordinary property.
        /// </summary>
        /// <remarks>
        ///     A localized field stands for one text kept in several languages, one column per language
        ///     slot. Compiled for a reader, it is that reader's slot, or slot 1 where the reader's holds
        ///     nothing. The slots are ordinary properties beside it, each read as it is.
        /// </remarks>
        public IReadOnlyList<string> SlotColumns { get; }

        /// <summary>Whether what is read depends on the reader's language.</summary>
        internal bool IsLocalized => SlotColumns.Count > 0;

        /// <summary>The column that holds the reader's text, when it is not the one everything falls back to.</summary>
        /// <param name="contentSlot">The reader's slot.</param>
        /// <returns>
        ///     The column, or null when the property reads <see cref="Column" /> alone: it is not
        ///     localized, the reader's slot is the first, or the field has no such slot.
        /// </returns>
        internal string? SlotColumn(int contentSlot)
        {
            return contentSlot > 1 && contentSlot <= SlotColumns.Count ? SlotColumns[contentSlot - 1] : null;
        }

        /// <summary>Returns the logical name, for diagnostics and debugging.</summary>
        /// <returns>The logical property name.</returns>
        public override string ToString()
        {
            return Name;
        }
    }
}
