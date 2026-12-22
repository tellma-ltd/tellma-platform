// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Tests.Infrastructure
{
    /// <summary>A model's metadata with every multilingual group's first slot numbered.</summary>
    /// <param name="inner">The model's own metadata.</param>
    internal sealed class NumberedMetadata(IEntityMetadataProvider inner) : IEntityMetadataProvider
    {
        /// <summary>The numbered entities, each copied once, by the entity it copies.</summary>
        private readonly Dictionary<EntityMetadata, EntityMetadata> _copies = [];

        /// <inheritdoc />
        public IReadOnlyList<EntityMetadata> All => [.. inner.All.Select(Numbered)];

        /// <inheritdoc />
        public string StorageFingerprint => inner.StorageFingerprint;

        /// <inheritdoc />
        public EntityMetadata Get(Type entityType)
        {
            return Numbered(inner.Get(entityType));
        }

        /// <summary>Copies an entity's own parts, each property replaced; it has no children, references, blobs or tree.</summary>
        /// <param name="entity">The entity.</param>
        /// <param name="map">Gives a property's replacement, the same one each time.</param>
        /// <param name="naturalKeys">The copy's natural keys; the entity's own, replaced, when null.</param>
        /// <param name="children">The copy's children; none when null.</param>
        /// <param name="references">The copy's references; none when null.</param>
        /// <param name="groups">The copy's multilingual groups; the entity's own, replaced, when null.</param>
        /// <returns>The copy.</returns>
        public static EntityMetadata Copy(
            EntityMetadata entity,
            Func<PropertyMetadata, PropertyMetadata> map,
            IReadOnlyList<NaturalKeyMetadata>? naturalKeys = null,
            Func<EntityMetadata, IReadOnlyList<ChildCollectionMetadata>>? children = null,
            Func<EntityMetadata, IReadOnlyList<ReferenceMetadata>>? references = null,
            IReadOnlyList<MultilingualGroup>? groups = null)
        {
            groups ??= [.. entity.MultilingualGroups.Select(group => group with
            {
                Primary = map(group.Primary),
                Secondary = group.Secondary is null ? null : map(group.Secondary),
                Tertiary = group.Tertiary is null ? null : map(group.Tertiary),
            })];
            DisplayNameMetadata display = entity.DisplayName;
            return new EntityMetadata(
                entity.ClrType,
                entity.Name,
                entity.Table,
                entity.TableTypePhysicalName,
                map(entity.Key),
                [.. entity.Properties.Select(map)],
                naturalKeys ?? [.. entity.NaturalKeys.Select(key => key with { Property = map(key.Property) })],
                groups,
                uniqueIndexes: [],
                entity.IsTopLevel,
                entity.IsTemporal,
                entity.IsActivatable,
                entity.IsJobEntity,
                entity.IsCacheable,
                tree: null,
                blobReferences: [],
                new DisplayNameMetadata(
                    map(display.Source),
                    groups.FirstOrDefault(group => group.Name == display.Group?.Name),
                    display.Prefix is null ? null : map(display.Prefix)),
                () => Activator.CreateInstance(entity.ClrType)!,
                children ?? (static _ => []),
                references ?? (static _ => []),
                static entity => entity.Name);
        }

        /// <summary>An entity with its first slots numbered, and its children's and references' entities too.</summary>
        /// <param name="entity">The entity.</param>
        /// <returns>The numbered copy.</returns>
        private EntityMetadata Numbered(EntityMetadata entity)
        {
            if (_copies.TryGetValue(entity, out EntityMetadata? copy))
            {
                return copy;
            }

            // --- Each property once, so the parts that share a property share its copy ---
            var renamed = entity.Properties.ToDictionary(
                static property => property,
                property => entity.MultilingualGroups.Any(group => ReferenceEquals(group.Primary, property)) ? property with { Name = property.Name + "1" } : property);

            // The children's and references' entities are read on first use, so a cycle of entities ends.
            copy = Copy(
                entity,
                property => renamed[property],
                children: _ => [.. entity.Children.Select(child => child with { Child = Numbered(child.Child) })],
                references: _ => [.. entity.References.Select(reference => reference with { ForeignKey = renamed[reference.ForeignKey], Target = Numbered(reference.Target) })]);
            _copies.Add(entity, copy);
            return copy;
        }

        /// <summary>
        ///     A query schema over the numbered entities: each entity of a composed schema with the same
        ///     tables, columns and navigations, its first slots' properties numbered.
        /// </summary>
        /// <param name="source">The composed schema with its metadata.</param>
        /// <returns>The numbered schema with the numbered metadata.</returns>
        public QueryexSchemaMap Map(QueryexSchemaMap source)
        {
            ArgumentNullException.ThrowIfNull(source);
            QueryexSchemaBuilder builder = new();
            EntityDescriptor[] entities = [.. source.Schema.Entities];

            // --- Every entity with its key and columns, a first slot's under its numbered name ---
            Dictionary<EntityDescriptor, QueryexSchemaBuilder.EntityBuilder> built = new(ReferenceEqualityComparer.Instance);
            foreach (EntityDescriptor entity in entities)
            {
                PropertyDescriptor key = entity.Key;
                QueryexSchemaBuilder.EntityBuilder declared = builder.Entity(entity.Name, entity.Source).Key(key.Name, key.Type, key.Column, key.StoreType);
                foreach (PropertyDescriptor property in entity.Properties.Where(property => property != key))
                {
                    _ = declared.Property(NameIn(source.Find(entity), property.Name), property.Type, property.Column, property.IsNotNull, property.IsUnique, property.StoreType, property.Collation);
                }

                if (entity.TreeNode is PropertyDescriptor node)
                {
                    _ = declared.TreeNode(node.Name);
                }

                built.Add(entity, declared);
            }

            // --- The navigations, once every entity is declared ---
            foreach ((EntityDescriptor entity, QueryexSchemaBuilder.EntityBuilder declared) in built)
            {
                foreach (NavigationDescriptor navigation in entity.Navigations)
                {
                    _ = declared.Navigation(navigation.Name, navigation.Target.Name, navigation.ForeignKey.Name, navigation.IsOptional);
                }
            }

            QueryexSchema schema = builder.Build();
            return new QueryexSchemaMap(
                source.Shape,
                schema,
                [.. entities
                    .Select(entity => (Entity: entity, Metadata: source.Find(entity)))
                    .Where(static item => item.Metadata is not null)
                    .Select(item => (Numbered(item.Metadata!), schema.FindEntity(item.Entity.Name)!, source.JsonColumns(item.Metadata!), source.Declared(item.Metadata!)))],
                [.. entities.Where(entity => source.Find(entity) is null).Select(entity => schema.FindEntity(entity.Name)!)]);
        }

        /// <summary>A property's name in the numbered model.</summary>
        /// <param name="entity">The entity's own metadata; null for a read-only root.</param>
        /// <param name="property">The property's name.</param>
        /// <returns>The name, numbered for a group's first slot.</returns>
        private static string NameIn(EntityMetadata? entity, string property)
        {
            return entity?.MultilingualGroups.Any(group => group.Primary.Name == property) == true ? property + "1" : property;
        }
    }
}
