// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;
using Tellma.Core.Data.Queries;
using Tellma.Core.Localization;
using Tellma.Core.Queryex;

namespace Tellma.Core.Reports
{
    // Spec 0033 §3.1 and spec 0029 §6.1: a term's path is a column key, resolved from the report's
    // root through the tenant's query schema, so a key reads exactly what a run can read under the
    // tenant's shape (a third-language twin is no key of a two-language tenant). Every segment but
    // the last is a navigation; the last is a navigation (a blob's is an image or a file), a group
    // by its name (text) or a scalar (value). Names match ignoring case, as the query language matches them.
    /// <summary>A column key, resolved from a report's root.</summary>
    /// <param name="Kind">The key's kind: value, text, navigation, image or file.</param>
    /// <param name="Segments">The key's segments as written.</param>
    /// <param name="Names">The key's segments as the model names them: each navigation's name, then the last member's or group's.</param>
    /// <param name="Property">The scalar a value key reads, or the first slot of a text key's group; null for a navigation.</param>
    /// <param name="Navigation">The navigation a navigation, image or file key ends with; null for a scalar.</param>
    /// <param name="NamedEnum">The named enum a value key's property draws from, a C# enum or a value set; null for none.</param>
    /// <param name="Scale">A numeric value key's scale: a decimal's, or 0 for an integer; null otherwise.</param>
    /// <param name="Twins">
    ///     The slots of a text key's group the tenant's shape admits, by property name in slot
    ///     order; empty for any other key.
    /// </param>
    /// <param name="BlobKind">The blob kind an image or a file key's ids belong to; null for any other key.</param>
    internal sealed record ReportPath(
        ReportTermKind Kind,
        IReadOnlyList<string> Segments,
        IReadOnlyList<string> Names,
        PropertyDescriptor? Property,
        NavigationDescriptor? Navigation,
        string? NamedEnum,
        int? Scale,
        IReadOnlyList<string> Twins,
        string? BlobKind = null)
    {
        /// <summary>The key's query language type: its scalar's; null for a navigation, image or file.</summary>
        public QueryexType? Type => Property?.Type;

        /// <summary>Whether the key is a navigation to a tree entity.</summary>
        public bool IsTree => Kind == ReportTermKind.Navigation && Navigation?.Target.TreeNode is not null;

        /// <summary>The key in the model's spelling, its segments separated by dots.</summary>
        public string Canonical => string.Join('.', Names);

        /// <summary>The segments before the last, in the schema's spelling: the navigations the key walks.</summary>
        public IReadOnlyList<string> Owners => [.. Names.Take(Names.Count - 1)];

        /// <summary>Resolves a column key from a root.</summary>
        /// <param name="map">The tenant's query schema with its metadata.</param>
        /// <param name="root">The root's descriptor.</param>
        /// <param name="path">The key, its segments separated by dots.</param>
        /// <param name="enums">The composition's named enums, which name an enum property's enum.</param>
        /// <returns>The key; null when it does not resolve.</returns>
        public static ReportPath? Resolve(QueryexSchemaMap map, EntityDescriptor root, string path, NamedEnums enums)
        {
            ArgumentNullException.ThrowIfNull(map);
            ArgumentNullException.ThrowIfNull(root);
            ArgumentNullException.ThrowIfNull(path);
            ArgumentNullException.ThrowIfNull(enums);
            string[] segments = path.Split('.');
            if (segments.Any(string.IsNullOrEmpty))
            {
                return null;
            }

            // --- Every segment but the last is a navigation, walked to its target ---
            EntityDescriptor owner = root;
            List<string> names = [];
            foreach (string segment in segments[..^1])
            {
                if (NavigationOf(owner, segment) is not NavigationDescriptor step)
                {
                    return null;
                }

                names.Add(step.Name);
                owner = step.Target;
            }

            // --- The last: a navigation (a blob's is an image or a file), a group, else a scalar ---
            string last = segments[^1];
            EntityMetadata? metadata = map.Find(owner);
            if (NavigationOf(owner, last) is NavigationDescriptor navigation)
            {
                BlobReferenceMetadata? blob = metadata?.BlobReferences
                    .FirstOrDefault(reference => string.Equals(reference.Property.Name, navigation.ForeignKey.Name, StringComparison.Ordinal));
                ReportTermKind kind = blob is null ? ReportTermKind.Navigation : blob.Policy.Image is null ? ReportTermKind.File : ReportTermKind.Image;
                return new ReportPath(kind, segments, [.. names, navigation.Name], Property: null, navigation, NamedEnum: null, Scale: null, Twins: [], blob?.Kind);
            }

            // A group shows the active slot's text; a slot named by itself is a value like any other.
            if (metadata?.MultilingualGroups.FirstOrDefault(group => string.Equals(group.Name, last, StringComparison.OrdinalIgnoreCase)) is MultilingualGroup named
                && owner.Properties.FirstOrDefault(property => string.Equals(property.Name, named.Primary.Name, StringComparison.Ordinal)) is PropertyDescriptor primary)
            {
                return new ReportPath(ReportTermKind.Text, segments, [.. names, named.Name], primary, Navigation: null, NamedEnum: null, Scale: null, Admitted(owner, named));
            }

            if (owner.Properties.FirstOrDefault(property => string.Equals(property.Name, last, StringComparison.OrdinalIgnoreCase)) is not PropertyDescriptor scalar)
            {
                return null;
            }

            names.Add(scalar.Name);
            PropertyMetadata? property = metadata?.Properties.FirstOrDefault(candidate => string.Equals(candidate.Name, scalar.Name, StringComparison.Ordinal));
            return new ReportPath(ReportTermKind.Value, segments, names, scalar, Navigation: null, EnumOf(property, enums), ScaleOf(scalar, property), Twins: []);
        }

        /// <summary>A group's twins the shape's schema declares, in slot order, stopping at the first it does not.</summary>
        /// <param name="owner">The entity that holds the group, in the shape's schema.</param>
        /// <param name="group">The group.</param>
        /// <returns>The twins' names, the anchor first.</returns>
        internal static IReadOnlyList<string> Admitted(EntityDescriptor owner, MultilingualGroup group)
        {
            // The schema of a shape leaves out the twins its languages do not admit (spec 0013 §7.4).
            List<string> twins = [];
            foreach (PropertyMetadata? twin in (ReadOnlySpan<PropertyMetadata?>)[group.Primary, group.Secondary, group.Tertiary])
            {
                if (twin is null || !owner.Properties.Any(property => string.Equals(property.Name, twin.Name, StringComparison.Ordinal)))
                {
                    break;
                }

                twins.Add(twin.Name);
            }

            return twins;
        }

        /// <summary>A navigation of an entity by name, ignoring case.</summary>
        /// <param name="owner">The entity.</param>
        /// <param name="name">The navigation's name.</param>
        /// <returns>The navigation; null when the entity has none by that name.</returns>
        private static NavigationDescriptor? NavigationOf(EntityDescriptor owner, string name)
        {
            return owner.Navigations.FirstOrDefault(navigation => string.Equals(navigation.Name, name, StringComparison.OrdinalIgnoreCase));
        }

        /// <summary>The named enum a property draws from: its C# enum's name, else its value set's.</summary>
        /// <param name="property">The property's metadata; null when the entity has none.</param>
        /// <param name="enums">The composition's named enums.</param>
        /// <returns>The name; null when the property draws from none.</returns>
        private static string? EnumOf(PropertyMetadata? property, NamedEnums enums)
        {
            if (property is null)
            {
                return null;
            }

            Type type = Nullable.GetUnderlyingType(property.ClrType) ?? property.ClrType;
            return type.IsEnum ? enums.Find(type)?.Name : property.ValueSet;
        }

        /// <summary>A numeric scalar's scale: a decimal's own, 0 for an integer.</summary>
        /// <param name="scalar">The scalar's descriptor.</param>
        /// <param name="property">The scalar's metadata; null when the entity has none.</param>
        /// <returns>The scale; null for a scalar that is not numeric, or whose scale is not known.</returns>
        private static int? ScaleOf(PropertyDescriptor scalar, PropertyMetadata? property)
        {
            // A decimal column's scale is its store type's; an integer's is 0; anything else the metadata's.
            QueryexStoreFamily? family = scalar.StoreType?.Family;
            return scalar.Type != QueryexType.QxNumeric ? null
                : family == QueryexStoreFamily.QxDecimal ? scalar.StoreType!.Value.Scale
                : family is QueryexStoreFamily.QxTinyInt or QueryexStoreFamily.QxSmallInt or QueryexStoreFamily.QxInt or QueryexStoreFamily.QxBigInt ? 0
                : property?.Scale;
        }
    }
}
