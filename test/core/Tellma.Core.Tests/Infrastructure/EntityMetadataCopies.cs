// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Tests.Infrastructure
{
    /// <summary>Copies of an entity's metadata with some of its parts replaced.</summary>
    internal static class EntityMetadataCopies
    {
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
    }
}
