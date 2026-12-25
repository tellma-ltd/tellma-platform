// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Frozen;

namespace Tellma.Core.Queryex
{
    /// <summary>
    ///     An immutable description of the entities a query root can reach.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         Built once per model through <see cref="QueryexSchemaBuilder" />, which validates the
    ///         host's input and resolves cross-references. A malformed schema is a host bug, so it
    ///         throws at build time and never becomes a user-facing diagnostic.
    ///     </para>
    ///     <para>
    ///         <b>A schema is identified by reference.</b> Every cache the engine keeps holds the
    ///         instance a compilation ran against, so rebuilding the model produces a schema no
    ///         earlier entry can be served for. Bound expressions hold descriptors rather than
    ///         names, and reference identity is what keeps a renamed column from being emitted
    ///         under its old name out of a cache — a host therefore rebuilds the schema when the
    ///         model changes rather than mutating the one in hand.
    ///     </para>
    ///     <para>
    ///         <b>The contract assumes enforced referential integrity.</b> A non-null foreign key is
    ///         taken to reference an existing row: that is what turns it into an inner join, and
    ///         what lets a join be dropped when nothing reads its target. Both silently lose or
    ///         restore rows wherever a dangling reference exists. Like the nullability and
    ///         uniqueness flags, this is a truthfulness obligation on the host, not something the
    ///         engine can check.
    ///     </para>
    ///     <para>
    ///         Deliberately absent: collection navigations, computed properties, and any column
    ///         whose store type the language has no type for. A host that needs one of those
    ///         exposes it as a column of a view.
    ///     </para>
    /// </remarks>
    public sealed class QueryexSchema
    {
        /// <summary>Lookup by logical entity name, case-insensitively.</summary>
        private readonly FrozenDictionary<string, EntityDescriptor> _entitiesByName;

        /// <summary>The month table of each table calendar the host maps, by canonical code.</summary>
        private readonly FrozenDictionary<string, string> _calendarSources;

        /// <summary>How many slots the localized field with the most of them has; 1 when there is none.</summary>
        private readonly int _slots;

        /// <summary>Initializes the schema. Built through <see cref="QueryexSchemaBuilder" />.</summary>
        /// <param name="entities">The entities, in registration order.</param>
        /// <param name="calendarSources">The month table of each mapped calendar, by canonical code.</param>
        internal QueryexSchema(
            IReadOnlyList<EntityDescriptor> entities,
            IReadOnlyDictionary<string, string> calendarSources)
        {
            Entities = entities;
            _entitiesByName = entities.ToFrozenDictionary(
                static entity => entity.Name,
                StringComparer.OrdinalIgnoreCase);
            _calendarSources = calendarSources.ToFrozenDictionary(StringComparer.OrdinalIgnoreCase);
            _slots = entities
                .SelectMany(static entity => entity.Properties)
                .Aggregate(1, static (most, property) => Math.Max(most, property.SlotColumns.Count));
        }

        /// <summary>The entities, in registration order.</summary>
        public IReadOnlyList<EntityDescriptor> Entities { get; }

        /// <summary>Finds an entity by logical name, case-insensitively.</summary>
        /// <param name="name">The logical entity name.</param>
        /// <returns>The entity, or null when the schema declares none by that name.</returns>
        public EntityDescriptor? FindEntity(string name)
        {
            ArgumentNullException.ThrowIfNull(name);

            return _entitiesByName.GetValueOrDefault(name);
        }

        /// <summary>The month table a table calendar reads, when the host maps one.</summary>
        /// <param name="calendar">The calendar code, matched ignoring case.</param>
        /// <returns>The table's source as the host wrote it, or null when the calendar is unmapped.</returns>
        internal string? CalendarSource(string calendar)
        {
            return _calendarSources.GetValueOrDefault(calendar);
        }

        /// <summary>A reader's slot as this schema tells it apart from others.</summary>
        /// <param name="contentSlot">The reader's slot.</param>
        /// <returns>
        ///     The slot, or 1 when no localized field here has it: every field then reads what a reader
        ///     of slot 1 reads, and one compilation serves both.
        /// </returns>
        internal int ClampSlot(int contentSlot)
        {
            return contentSlot <= _slots ? contentSlot : 1;
        }

        /// <summary>Whether the given entity belongs to this schema.</summary>
        /// <param name="entity">The entity to test.</param>
        /// <returns>True when this schema declared it.</returns>
        internal bool Contains(EntityDescriptor entity)
        {
            // Reference equality, not name equality: two schema versions can both declare "Invoice"
            // while describing different columns, and binding against the wrong one would emit SQL
            // for a table shape that is no longer there.
            return _entitiesByName.TryGetValue(entity.Name, out EntityDescriptor? found)
                && ReferenceEquals(found, entity);
        }
    }
}
