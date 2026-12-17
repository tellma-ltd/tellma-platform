// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Collections.Concurrent;
using System.Reflection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Crud;
using Tellma.Core.Queryex;

namespace Tellma.Core.Users
{
    // The related users of a fixed statement are spec 0021 §5.3's actors' read, which spec 0028 §4.3's
    // summary shares: the statement declares a batch-local table of user ids, and one appended entity
    // query of the registered users' leaf, restricted to that table (spec 0010 §F.1), reads them under
    // the users' stack's related select. The query carries no row filter: the statement that chose the
    // ids is the authorization, as a related column of any read is.
    /// <summary>
    ///     Reads the users whose ids a statement of the same batch collected into a table, as related
    ///     entities: one entity query of the registered users' leaf, projected to their related select.
    /// </summary>
    internal static class RelatedUsers
    {
        /// <summary>The generic read, closed over the users' leaf on first use.</summary>
        private static readonly MethodInfo ReadOfMethod = typeof(RelatedUsers).GetMethod(nameof(ReadOf), BindingFlags.NonPublic | BindingFlags.Static)
            ?? throw new InvalidOperationException("The related users' generic read is missing.");

        /// <summary>The closed reads, by the users' leaf.</summary>
        private static readonly ConcurrentDictionary<Type, Reader> Readers = new();

        /// <summary>One leaf's read: appends the query and returns what fills the related entities.</summary>
        /// <param name="batch">The batch.</param>
        /// <param name="entity">The users' leaf.</param>
        /// <param name="projection">The projected columns, key first.</param>
        /// <param name="table">The batch-local table of the users' ids.</param>
        /// <returns>What fills the related entities after execution.</returns>
        private delegate Action<RelatedEntities> Reader(IDataBatch batch, EntityMetadata entity, IReadOnlySet<string> projection, string table);

        /// <summary>
        ///     Appends the users' entity query: the users whose ids the table holds, projected to their
        ///     related select under the scope's tenant schema, with no row filter.
        /// </summary>
        /// <param name="batch">The batch, on which an earlier statement declared the table.</param>
        /// <param name="table">The batch-local table of the users' ids, an <c>[Id] int</c> column.</param>
        /// <param name="context">The scope's request context, whose tenant settings name the schema.</param>
        /// <param name="stacks">The stack registry, whose users' stack states the related select.</param>
        /// <param name="metadata">The entity metadata, which resolves the users' leaf.</param>
        /// <param name="schemas">The query schemas the projection is held to.</param>
        /// <returns>What adds the users read to a set of related entities, once the batch executed; nothing when none was read.</returns>
        /// <exception cref="InvalidOperationException">The context carries no tenant settings.</exception>
        public static Action<RelatedEntities> Compose(
            IDataBatch batch, string table, RequestContext context, IStackRegistry stacks, IEntityMetadataProvider metadata, IQueryexSchemaProvider schemas)
        {
            ArgumentNullException.ThrowIfNull(batch);
            ArgumentException.ThrowIfNullOrWhiteSpace(table);
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(stacks);
            ArgumentNullException.ThrowIfNull(metadata);
            ArgumentNullException.ThrowIfNull(schemas);

            TenantSettings settings = context.TenantSettings
                ?? throw new InvalidOperationException("The scope's context carries no tenant settings, so the related users cannot be read.");
            EntityMetadata users = metadata.Get(typeof(User));
            IReadOnlySet<string> projection = RelatedProjections.Of(stacks, users, schemas.GetSchema(settings.Shape));
            Reader reader = Readers.GetOrAdd(users.ClrType, static leaf => ReadOfMethod.MakeGenericMethod(leaf).CreateDelegate<Reader>());
            return reader(batch, users, projection, table);
        }

        /// <summary>One leaf's read: the query restricted to the table, then added to the related entities.</summary>
        /// <typeparam name="TUser">The users' leaf.</typeparam>
        /// <param name="batch">The batch.</param>
        /// <param name="entity">The leaf's metadata.</param>
        /// <param name="projection">The projected columns, key first.</param>
        /// <param name="table">The batch-local table of the users' ids.</param>
        /// <returns>What fills the related entities after execution.</returns>
        private static Action<RelatedEntities> ReadOf<TUser>(IDataBatch batch, EntityMetadata entity, IReadOnlySet<string> projection, string table)
            where TUser : class
        {
            BatchResult<EntityQueryResult<TUser>> rows = batch.Query(new EntityQuery<TUser>
            {
                Select = string.Join(", ", projection),
                Restrictions = [new KeySetRestriction(entity.Key.Name, table)],
                OrderBy = entity.Key.Name,
            });

            return related =>
            {
                IReadOnlyList<TUser> found = rows.Value.Entities;
                if (found.Count > 0)
                {
                    related.Add(entity.Name, found, projection);
                }
            };
        }
    }
}
