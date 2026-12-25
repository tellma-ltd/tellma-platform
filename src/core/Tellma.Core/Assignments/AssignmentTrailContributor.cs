// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.Options;
using System.Reflection;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Crud;
using Tellma.Core.Data.Queries;
using Tellma.Core.Queryex;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §4.4's trail extra. It is one read rooted at the assignment entity over the visible
    // ids, so the target's own Read decision is the trail's: an invisible row is not among the ids
    // and contributes nothing. The read seeks IX_Assignments_Target on the resource and the target
    // ids; the resource is a literal, which binds in the column's varchar family so the seek holds.
    // The read takes one row beyond the cap, which tells whether older rows exist, and is then
    // dropped with the users only it names. The assignees, assigners and closers come through the
    // rows' navigations and stay with the extra, so the trail is a self-contained document beside the
    // read's own related entities.
    /// <summary>
    ///     Produces an assignable stack's <c>assignments</c> details extra, an <see cref="AssignmentTrail" />:
    ///     the newest assignments of the visible rows in every state, newest first, without their
    ///     captions, and the users they name.
    /// </summary>
    /// <typeparam name="TEntity">The assignable stack's leaf.</typeparam>
    /// <param name="schemas">The model's query schemas, which the read is rooted in.</param>
    /// <param name="metadata">The model's entity metadata.</param>
    /// <param name="stacks">The stack registry, whose users' stack states the users' related select.</param>
    /// <param name="options">The assignments options: how many rows the trail holds.</param>
    [DetailsExtras(AssignmentTrail.ExtraName)]
    internal sealed class AssignmentTrailContributor<TEntity>(
        QueryexSchemaProvider schemas, IEntityMetadataProvider metadata, IStackRegistry stacks, IOptions<AssignmentsOptions> options)
        : IDetailsContributor<TEntity>
        where TEntity : class
    {
        /// <summary>The order of the rows: newest first, and by id where two share a time, as two assigns in one batch do.</summary>
        private const string Order = $"{nameof(Assignment.AssignedAt)} desc, {nameof(Assignment.Id)} desc";

        /// <summary>The generic add of a related set, closed over a set's own entity type when a trail is trimmed.</summary>
        private static readonly MethodInfo AddMethod = typeof(RelatedEntities).GetMethod(nameof(RelatedEntities.Add))
            ?? throw new InvalidOperationException("The related entities have no add method.");

        /// <summary>The navigations to the users a row names, each projected to the users' related select.</summary>
        private static readonly string[] UserNavigations = ["Assignee", "AssignedBy", "ClosedBy"];

        /// <summary>Every column of a row but its caption, which describes the row the reader is on.</summary>
        private static readonly string[] OwnColumns =
        [
            nameof(Assignment.Id),
            nameof(Assignment.Resource),
            nameof(Assignment.TargetId),
            nameof(Assignment.State),
            nameof(Assignment.AssigneeId),
            nameof(Assignment.AssignedById),
            nameof(Assignment.AssignedAt),
            nameof(Assignment.IsReturn),
            nameof(Assignment.Comment),
            nameof(Assignment.ClosedAt),
            nameof(Assignment.ClosedById),
        ];

        /// <summary>Adds the extra when the read includes it.</summary>
        /// <param name="plan">The details plan.</param>
        /// <param name="requested">The extras the read includes that this contributor declares.</param>
        public void Contribute(DetailsPlan<TEntity> plan, IReadOnlySet<string> requested)
        {
            ArgumentNullException.ThrowIfNull(plan);
            ArgumentNullException.ThrowIfNull(requested);
            if (!requested.Contains(AssignmentTrail.ExtraName))
            {
                return;
            }

            TenantSettings settings = plan.Context.TenantSettings
                ?? throw new InvalidOperationException("The read's context carries no tenant settings, so the assignments trail has no schema to compose under.");
            QueryexSchemaMap map = schemas.Map(settings.Shape);
            EntityMetadata assignment = metadata.Get(typeof(Assignment));
            string resource = metadata.Get(typeof(TEntity)).Name;
            int cap = options.Value.TrailRowCount;

            // --- The rows of the visible targets, one beyond the cap, with the users they name ---
            QuerySpec trail = new()
            {
                Root = map.Descriptor(assignment),
                Select = string.Join(", ", [.. OwnColumns, .. UserNavigations.SelectMany(navigation => Related(assignment, navigation, map.Schema))]),
                Filter = FilterTree.Leaf($"{nameof(Assignment.Resource)} = '{resource.Replace("'", "''", StringComparison.Ordinal)}'"),
                OrderBy = Order,
                Take = cap + 1,
                Restrictions = [new KeySetRestriction(nameof(Assignment.TargetId), plan.IdsSource.Name)],
            };
            plan.AddComputedExtra<Assignment, AssignmentTrail>(AssignmentTrail.ExtraName, trail, arguments: null, (_, rows, related) => Trail(rows, related, cap));
        }

        /// <summary>
        ///     The trail of the rows read: at most the cap, whether the read found more, and the users the
        ///     rows it holds name.
        /// </summary>
        /// <param name="rows">The rows read, newest first, one beyond the cap at most.</param>
        /// <param name="related">The users the rows read name.</param>
        /// <param name="cap">How many rows the trail holds.</param>
        /// <returns>The trail.</returns>
        internal static AssignmentTrail Trail(IReadOnlyList<Assignment> rows, RelatedEntities related, int cap)
        {
            ArgumentNullException.ThrowIfNull(rows);
            ArgumentNullException.ThrowIfNull(related);
            if (rows.Count <= cap)
            {
                return new AssignmentTrail(rows, related, HasMore: false);
            }

            // The row beyond the cap only tells that older rows exist: the users only it names leave with it.
            Assignment[] kept = [.. rows.Take(cap)];
            HashSet<int> named = [.. kept.SelectMany(static row => new[] { row.AssigneeId, row.AssignedById, row.ClosedById }).OfType<int>()];
            RelatedEntities trimmed = new();
            foreach ((string name, RelatedEntitySet set) in related.Sets)
            {
                object[] users = [.. set.Entities.Where(user => user is not Entity<int> entity || named.Contains(entity.Id))];
                if (users.Length > 0)
                {
                    // The set keeps its own entity type, which its serialization contract is chosen by.
                    var typed = Array.CreateInstance(set.EntityType, users.Length);
                    Array.Copy(users, typed, users.Length);
                    _ = AddMethod.MakeGenericMethod(set.EntityType).Invoke(trimmed, [name, typed, set.Projection]);
                }
            }

            return new AssignmentTrail(kept, trimmed, HasMore: true);
        }

        /// <summary>The related columns of one of the assignment's navigations, prefixed with the navigation.</summary>
        /// <param name="assignment">The assignment entity's metadata.</param>
        /// <param name="navigation">The navigation.</param>
        /// <param name="schema">The query schema the read runs under.</param>
        /// <returns>The columns.</returns>
        private IEnumerable<string> Related(EntityMetadata assignment, string navigation, QueryexSchema schema)
        {
            ReferenceMetadata reference = assignment.References.FirstOrDefault(candidate => string.Equals(candidate.Navigation, navigation, StringComparison.Ordinal))
                ?? throw new InvalidOperationException($"The assignment entity {assignment.Name} has no navigation {navigation}.");
            return RelatedProjections.Of(stacks, reference.Target, schema).Select(column => $"{navigation}.{column}");
        }
    }
}
