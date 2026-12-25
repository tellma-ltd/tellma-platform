// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Queryex;
using Tellma.Core.Tenancy;
using Tellma.Core.Users;

namespace Tellma.Core.Crud
{
    // A reference target's read is spec 0015 §7.4 (a save's references and visible loads) and §15
    // (a lookup of an import): a child entity without a read securable of its own is read under its
    // owner's decision, seen through its navigation to the owner's row, and a sensitive read asks for
    // the step-up a direct read asks for (spec 0014 §4.3). A target nobody guards is denied, unless
    // the property that refers to it declares an open lookup; a guard always wins over a declaration.
    /// <summary>
    ///     The connected user's read of an entity that an operation reaches without reading it
    ///     directly: a save's reference targets and visible loads, and a row source's lookups. Every
    ///     decision is taken from the set the batch is composed under, which the batch's prologue
    ///     validates. Scoped.
    /// </summary>
    /// <param name="evaluator">The caller's access decisions.</param>
    /// <param name="securables">The registered securables.</param>
    /// <param name="metadata">The tenant model's entity metadata, whose collections name each child's owner.</param>
    /// <param name="accessor">The scope's request context, whose assurance a sensitive read is held to.</param>
    /// <param name="stepUp">The assurance bar of the sensitive securables.</param>
    /// <param name="time">The clock the decisions are taken at.</param>
    internal sealed class TargetReads(
        AccessEvaluator evaluator,
        ISecurableRegistry securables,
        IEntityMetadataProvider metadata,
        IRequestContextAccessor accessor,
        StepUpBar stepUp,
        TimeProvider time)
    {
        /// <summary>The owner of each child entity, by the child's name; built on first use.</summary>
        private Dictionary<string, EntityOwner>? _owners;

        /// <summary>The connected user's decision on a securable.</summary>
        /// <param name="user">The connected user.</param>
        /// <param name="resource">The resource.</param>
        /// <param name="action">The action.</param>
        /// <returns>The decision; a denial when the securable is not registered.</returns>
        public AccessDecision Decide(ConnectedUser user, string resource, string action)
        {
            ArgumentNullException.ThrowIfNull(user);
            return Decide(user.Access, resource, action);
        }

        /// <summary>The decision a permission set gives on a securable.</summary>
        /// <param name="access">The set.</param>
        /// <param name="resource">The resource.</param>
        /// <param name="action">The action.</param>
        /// <returns>The decision; a denial when the securable is not registered.</returns>
        private AccessDecision Decide(UserAccess access, string resource, string action)
        {
            ArgumentNullException.ThrowIfNull(resource);
            ArgumentNullException.ThrowIfNull(action);
            return securables.Find(resource, action) is SecurableDescriptor securable
                ? evaluator.DecideFrom(access, securable, time.GetUtcNow())
                : evaluator.Unknown(resource, action);
        }

        /// <summary>
        ///     The connected user's read of an entity, as a reference to it or a lookup of it is
        ///     judged: its own read decision when a securable guards it, and its owner's, seen through
        ///     the navigation to the owner's row, for a child entity without one. An entity no
        ///     permission guards is denied, to every caller, unless the use is an open lookup.
        /// </summary>
        /// <param name="user">The connected user.</param>
        /// <param name="target">The entity.</param>
        /// <param name="open">Whether the use is declared an open lookup, which opens an entity no permission guards and changes nothing for any other.</param>
        /// <returns>The read.</returns>
        /// <exception cref="InvalidOperationException">A child entity on the way declares no navigation through its parent key.</exception>
        public TargetRead Of(ConnectedUser user, EntityMetadata target, bool open)
        {
            ArgumentNullException.ThrowIfNull(user);
            return Of(user.Access, target, open);
        }

        /// <summary>The read of an entity under a permission set, as <see cref="Of(ConnectedUser, EntityMetadata, bool)" /> judges it for a connected user.</summary>
        /// <param name="access">The set.</param>
        /// <param name="target">The entity.</param>
        /// <param name="open">Whether the use is declared an open lookup.</param>
        /// <returns>The read.</returns>
        /// <exception cref="InvalidOperationException">A child entity on the way declares no navigation through its parent key.</exception>
        public TargetRead Of(UserAccess access, EntityMetadata target, bool open)
        {
            ArgumentNullException.ThrowIfNull(access);
            ArgumentNullException.ThrowIfNull(target);

            // --- A securable of its own: a stack's, or a child query surface's, whose owner the evaluator composes ---
            if (securables.ForResource(target.Name).Count > 0)
            {
                return new TargetRead(Decide(access, target.Name, AccessActions.Read), securables.Find(target.Name, AccessActions.Read));
            }

            // --- A child without one: its owner's read, the owner's filter rebased onto the child's navigation ---
            if (OwnerOf(target) is EntityOwner owner)
            {
                string navigation = owner.Navigation ?? throw new InvalidOperationException(
                    $"The child entity {target.Name} has no navigation through its parent key {owner.ParentKey.Name}, so a read of it cannot be judged under the read of {owner.Entity.Name}.");
                TargetRead above = Of(access, owner.Entity, open);
                AccessDecision decision = above.Decision;
                FilterTree? filter = decision.Filter is FilterTree held ? FilterTree.Via(navigation, held) : null;
                return above with { Decision = new AccessDecision(target.Name, AccessActions.Read, decision.Outcome, filter, decision.Grants, decision.Problems) };
            }

            // --- Nobody guards it: open to the declared use alone ---
            return new TargetRead(
                open ? new AccessDecision(target.Name, AccessActions.Read, AccessOutcome.Unrestricted, null, [], []) : evaluator.Unknown(target.Name, AccessActions.Read),
                Securable: null);
        }

        /// <summary>The resource whose securables guard an entity, its own or an owner's, a read among them or not.</summary>
        /// <param name="target">The entity.</param>
        /// <returns>The resource; null when nothing guards the entity.</returns>
        public string? GuardedBy(EntityMetadata target)
        {
            ArgumentNullException.ThrowIfNull(target);
            _owners ??= Owners(metadata);
            _ = GuardOf(securables, _owners, target, out string? guarded);
            return guarded;
        }

        /// <summary>
        ///     The securable a reference to an entity is judged under: the entity's own read, or the
        ///     nearest owner's that has one.
        /// </summary>
        /// <param name="securables">The registered securables.</param>
        /// <param name="owners">The owner of each child entity, by the child's name.</param>
        /// <param name="target">The entity.</param>
        /// <param name="guarded">The resource whose securables guard the entity, its own or an owner's, a read among them or not; null when nothing guards it.</param>
        /// <returns>The read securable; null when no grant can admit a read of the entity.</returns>
        public static SecurableDescriptor? GuardOf(ISecurableRegistry securables, IReadOnlyDictionary<string, EntityOwner> owners, EntityMetadata target, out string? guarded)
        {
            ArgumentNullException.ThrowIfNull(securables);
            ArgumentNullException.ThrowIfNull(owners);
            ArgumentNullException.ThrowIfNull(target);

            // --- Up the same chain a decision takes: the first entity with securables answers ---
            for (EntityMetadata? at = target; at is not null; at = owners.GetValueOrDefault(at.Name)?.Entity)
            {
                if (securables.ForResource(at.Name).Count > 0)
                {
                    guarded = at.Name;
                    return securables.Find(at.Name, AccessActions.Read);
                }
            }

            guarded = null;
            return null;
        }

        /// <summary>The entity whose child collection holds a child entity, and the child's navigation to that entity's row.</summary>
        /// <param name="child">The child entity.</param>
        /// <returns>The owner; null for an entity no collection holds.</returns>
        public EntityOwner? OwnerOf(EntityMetadata child)
        {
            ArgumentNullException.ThrowIfNull(child);
            _owners ??= Owners(metadata);
            return _owners.GetValueOrDefault(child.Name);
        }

        /// <summary>Asks for the step-up a direct read of a sensitive securable asks for, of every caller but the platform's own work.</summary>
        /// <exception cref="StepUpRequiredException">The caller's sign-in is below the step-up bar.</exception>
        /// <exception cref="Abstractions.Errors.IndividualRequiredException">The caller is a service account, which cannot step up.</exception>
        public void EnsureStepUp()
        {
            RequestContext context = accessor.Current;
            if (!context.IsSystem)
            {
                AssuranceCheck.Ensure(context, stepUp.Requirement, time.GetUtcNow());
            }
        }

        // Spec 0015 §5.3 and §8: a name is display data a conflict or a record's audit columns may leave
        // out, so a caller who may not read users is answered without it rather than refused or asked to
        // step up; the id stays. Whether a filter admits a user is a question for a query: an answer that
        // reads the users anyway asks it, and one that does not names the caller alone. Every member
        // reads their own row with no permission at all (spec 0018 §3.2), so most callers are filtered.
        /// <summary>
        ///     The modifiers a conflict may name to the caller: everyone to a caller who may read every
        ///     user and whose session meets the assurance that read asks for, and to the platform's own
        ///     work; else the caller, and whoever the caller's filter on users admits.
        /// </summary>
        /// <returns>The modifiers; nobody for a caller the scope has not connected.</returns>
        public NamedModifiers ModifiersToName()
        {
            // --- The platform's own work asks no permission ---
            RequestContext context = accessor.Current;
            if (context.IsSystem)
            {
                return NamedModifiers.All;
            }

            // --- The grant, from the set the scope holds: the batch that found the conflict validated it ---
            return evaluator.HeldAccess() is UserAccess access ? ModifiersToName(context, access) : default;
        }

        /// <summary>
        ///     The creators and modifiers a read under a connected user may name: the same users a
        ///     conflict may.
        /// </summary>
        /// <param name="user">The connected user.</param>
        /// <returns>The users.</returns>
        public NamedModifiers ModifiersToName(ConnectedUser user)
        {
            ArgumentNullException.ThrowIfNull(user);
            RequestContext context = accessor.Current;
            return context.IsSystem ? NamedModifiers.All : ModifiersToName(context, user.Access);
        }

        /// <summary>
        ///     The rule of both: everyone under an unrestricted read of users, the caller and whoever the
        ///     filter admits under a filtered one, and the caller alone without a read or below its bar.
        /// </summary>
        /// <param name="context">The scope's request context, which is not the platform's own.</param>
        /// <param name="access">The caller's set.</param>
        /// <returns>The users.</returns>
        private NamedModifiers ModifiersToName(RequestContext context, UserAccess access)
        {
            DateTimeOffset now = time.GetUtcNow();
            AccessDecision? decision = null;
            bool met = true;
            if (securables.Find(CoreResources.User, AccessActions.Read) is SecurableDescriptor read)
            {
                decision = evaluator.DecideFrom(access, read, now);
                met = !read.IsSensitive || AssuranceCheck.IsMet(context, stepUp.Requirement, now);
            }

            return decision switch
            {
                { Outcome: AccessOutcome.Unrestricted } when met => NamedModifiers.All,

                // Below the bar the caller reads no user yet, themself aside, and may after a step-up.
                { Outcome: not AccessOutcome.Denied } when !met => NamedModifiers.Only(access.UserId, filter: null, isFinal: false),

                // The filter every member holds admits their own row alone, which needs no asking.
                { Outcome: AccessOutcome.Filtered } when !decision.Grants.All(static grant => grant is BespokeAccessGrant { Filter: UserAccessCriteria.OwnRowFilter })
                    => NamedModifiers.Only(access.UserId, decision.Filter, isFinal: true),
                _ => NamedModifiers.Only(access.UserId, filter: null, isFinal: true),
            };
        }

        /// <summary>Maps every child entity to the entity whose collection holds it.</summary>
        /// <param name="metadata">The tenant model's entity metadata.</param>
        /// <returns>The owners, by the child's name.</returns>
        internal static Dictionary<string, EntityOwner> Owners(IEntityMetadataProvider metadata)
        {
            Dictionary<string, EntityOwner> owners = new(StringComparer.Ordinal);
            foreach (EntityMetadata entity in metadata.All)
            {
                foreach (ChildCollectionMetadata collection in entity.Children)
                {
                    // A child's one parent key names one owner, whichever of the owner's collections holds it.
                    string? navigation = collection.Child.References.FirstOrDefault(reference => reference.ForeignKey.Name == collection.ParentKey.Name)?.Navigation;
                    _ = owners.TryAdd(collection.Child.Name, new EntityOwner(entity, collection.ParentKey, navigation));
                }
            }

            return owners;
        }
    }

    /// <summary>The connected user's read of an entity, and the securable it was decided on.</summary>
    /// <param name="Decision">
    ///     The decision on the entity: its own, its owner's with the filter rebased onto it, or, for
    ///     an entity no permission guards, a denial or an open lookup's unrestricted read.
    /// </param>
    /// <param name="Securable">The read securable the decision was taken on, whose sensitivity asks for a step-up; null when no permission can admit a read of the entity.</param>
    internal readonly record struct TargetRead(AccessDecision Decision, SecurableDescriptor? Securable)
    {
        /// <summary>Whether the caller reads no row of the entity, so every reference to it is not found.</summary>
        public bool IsDenied => Decision.Outcome == AccessOutcome.Denied;

        /// <summary>
        ///     Whether a permission decided the read, so a change of the caller's permissions may change
        ///     it. The read of an entity no permission guards rests on declarations alone.
        /// </summary>
        public bool RestsOnPermission => Securable is not null;

        /// <summary>Whether the read is allowed under a sensitive securable, so it asks for the step-up a direct read asks for.</summary>
        public bool IsSensitive => !IsDenied && Securable is { IsSensitive: true };
    }

    /// <summary>The entity whose child collection holds a child entity, and how the child reaches that entity's row.</summary>
    /// <param name="Entity">The owning entity.</param>
    /// <param name="ParentKey">The child's parent key, which references the owner's row.</param>
    /// <param name="Navigation">The child's navigation through its parent key; null when the child declares none.</param>
    internal sealed record EntityOwner(EntityMetadata Entity, PropertyMetadata ParentKey, string? Navigation);
}
