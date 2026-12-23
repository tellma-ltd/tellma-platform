// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Abstractions.Entities;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Access;
using Tellma.Core.Queryex;
using Tellma.Core.Tenancy;

namespace Tellma.Core.Crud.Query
{
    // The rule is spec 0015 §5.2 step 4; the child surfaces' owner path is spec 0014 §5.5; the
    // step-up of a sensitive read is spec 0014 §4.3, held to a traversal as to a direct read.
    /// <summary>
    ///     The navigation-traversal rule: a path into an entity other than the root reads every
    ///     column of it only under an unrestricted read decision, and otherwise only its related
    ///     projection. From a child surface's root without a grant of its own, the owner reached
    ///     through the owner navigation counts as the root, since every row already belongs to an
    ///     owner row the caller may read. When no path is refused, a path that reads a sensitive
    ///     entity beyond its projection asks for the step-up a direct read of it asks for, so no
    ///     consumer of the rule can skip it. Scoped, over the tenant's schema.
    /// </summary>
    /// <remarks>
    ///     Only the caller's text is checked: the discovery it reads covers the caller's clauses,
    ///     never the trusted trees beside them (the named filters, the search, the access filter).
    ///     The caller's text cannot write a semi-join; only a trusted tree holds one.
    /// </remarks>
    /// <param name="database">The tenant's database.</param>
    /// <param name="surfaces">The surfaces and the traversal facts.</param>
    /// <param name="securables">The registered securables, which say which reads are sensitive.</param>
    /// <param name="accessor">The scope's request context, whose assurance a sensitive read is held to.</param>
    /// <param name="stepUp">The assurance bar of the sensitive securables.</param>
    /// <param name="time">The clock the assurance's age is measured by.</param>
    internal sealed class QueryTraversalRule(
        ITenantDatabase database,
        QuerySurfaces surfaces,
        ISecurableRegistry securables,
        IRequestContextAccessor accessor,
        StepUpBar stepUp,
        TimeProvider time) : IQueryTraversalRule
    {
        /// <inheritdoc />
        public IReadOnlyList<TraversalRefusal> Check(string root, DiscoveryResult discovery, Func<string, AccessDecision> decisions)
        {
            return Check(database.Schema, root, discovery, decisions);
        }

        /// <summary>
        ///     Checks every path a query's text traverses, in a given schema, then, when none is
        ///     refused, asks for the step-up of each sensitive entity a path reads beyond its
        ///     projection.
        /// </summary>
        /// <param name="schema">The schema the paths resolve in.</param>
        /// <param name="root">The query's root entity name.</param>
        /// <param name="discovery">What discovering the query's text found.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <returns>One refusal per path the decisions do not admit, in discovery order.</returns>
        /// <exception cref="ArgumentException">The schema has no entity named <paramref name="root" />.</exception>
        /// <exception cref="StepUpRequiredException">No path is refused, and one reads a sensitive entity beyond its projection below the step-up bar.</exception>
        /// <exception cref="IndividualRequiredException">The same, for a service account, which cannot step up.</exception>
        internal IReadOnlyList<TraversalRefusal> Check(QueryexSchema schema, string root, DiscoveryResult discovery, Func<string, AccessDecision> decisions)
        {
            ArgumentNullException.ThrowIfNull(discovery);
            return Check(schema, root, discovery.Paths, decisions, reached: false);
        }

        // Spec 0033 §8.2: a report never widens access. A pivot's member statement reads a tree's
        // attributes on every node, the nodes the viewer's filter hides included, so its paths are
        // checked as a navigation into the tree reads them: from a position that is never root-like,
        // under the viewer's own decision on the tree entity.
        /// <summary>
        ///     Checks paths read on an entity reached by a navigation, as if each were written after
        ///     that navigation: every segment beyond the entity's related projection, the first
        ///     included, needs the caller's unrestricted decision on the entity it is read on, with no
        ///     owner of a child surface counting as the root. Then, when none is refused, asks for the
        ///     step-up of each sensitive entity a path reads beyond its projection.
        /// </summary>
        /// <param name="schema">The schema the paths resolve in.</param>
        /// <param name="entity">The reached entity's name, which the paths read from.</param>
        /// <param name="paths">The paths, each from the reached entity.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <returns>One refusal per path the decisions do not admit, in order.</returns>
        /// <exception cref="ArgumentException">The schema has no entity named <paramref name="entity" />.</exception>
        /// <exception cref="StepUpRequiredException">No path is refused, and one reads a sensitive entity beyond its projection below the step-up bar.</exception>
        /// <exception cref="IndividualRequiredException">The same, for a service account, which cannot step up.</exception>
        internal IReadOnlyList<TraversalRefusal> CheckReached(QueryexSchema schema, string entity, IReadOnlyList<PathUse> paths, Func<string, AccessDecision> decisions)
        {
            return Check(schema, entity, paths, decisions, reached: true);
        }

        /// <summary>Checks paths from an entity, then asks for the step-up their full reads need.</summary>
        /// <param name="schema">The schema the paths resolve in.</param>
        /// <param name="root">The entity the paths read from.</param>
        /// <param name="paths">The paths.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <param name="reached">Whether the entity is reached by a navigation rather than being the query's root.</param>
        /// <returns>One refusal per path the decisions do not admit, in order.</returns>
        private List<TraversalRefusal> Check(QueryexSchema schema, string root, IReadOnlyList<PathUse> paths, Func<string, AccessDecision> decisions, bool reached)
        {
            (List<TraversalRefusal> refusals, HashSet<string> fullReads) = Walk(schema, root, paths, decisions, reached);

            // --- The step-up, as a direct read asks for it: only once nothing is refused, and never of the platform's own work ---
            RequestContext context = accessor.Current;
            if (refusals.Count == 0 && !context.IsSystem)
            {
                foreach (string read in fullReads)
                {
                    if (securables.Find(read, AccessActions.Read) is { IsSensitive: true })
                    {
                        AssuranceCheck.Ensure(context, stepUp.Requirement, time.GetUtcNow());
                    }
                }
            }

            return refusals;
        }

        /// <summary>
        ///     The paths a query's text traverses that the decisions do not admit, in a given schema,
        ///     with no step-up asked for: what an authoring tool reports while the text is written,
        ///     since a step-up is the session's to satisfy, not the text's to fix.
        /// </summary>
        /// <param name="schema">The schema the paths resolve in.</param>
        /// <param name="root">The query's root entity name.</param>
        /// <param name="discovery">What discovering the query's text found.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <returns>One refusal per path the decisions do not admit, in discovery order.</returns>
        /// <exception cref="ArgumentException">The schema has no entity named <paramref name="root" />.</exception>
        internal IReadOnlyList<TraversalRefusal> Refusals(QueryexSchema schema, string root, DiscoveryResult discovery, Func<string, AccessDecision> decisions)
        {
            ArgumentNullException.ThrowIfNull(discovery);
            return Walk(schema, root, discovery.Paths, decisions, reached: false).Refusals;
        }

        /// <summary>
        ///     The paths the decisions do not admit, and the entities the others read beyond their
        ///     related projection, past the entity the paths start from: those whose sensitive read a
        ///     run asks a step-up for once nothing is refused. Asks for no step-up itself.
        /// </summary>
        /// <param name="schema">The schema the paths resolve in.</param>
        /// <param name="root">The entity the paths read from.</param>
        /// <param name="paths">The paths.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <param name="reached">Whether the entity is reached by a navigation rather than being the query's root, so its own columns count too.</param>
        /// <returns>One refusal per path the decisions do not admit, in order, and the entities' names, each once.</returns>
        /// <exception cref="ArgumentException">The schema has no entity named <paramref name="root" />.</exception>
        internal (IReadOnlyList<TraversalRefusal> Refusals, IReadOnlyCollection<string> FullReads) Reads(
            QueryexSchema schema, string root, IReadOnlyList<PathUse> paths, Func<string, AccessDecision> decisions, bool reached)
        {
            return Walk(schema, root, paths, decisions, reached);
        }

        /// <summary>The refusal of a path: the entity that refuses it, and the path as the caller wrote it.</summary>
        /// <param name="refusal">The refused path.</param>
        /// <param name="under">The path that reached the entity the refused one reads from; null when it reads from the query's root.</param>
        /// <returns>The exception.</returns>
        internal static ForbiddenException Refused(TraversalRefusal refusal, IReadOnlyList<string>? under = null)
        {
            ArgumentNullException.ThrowIfNull(refusal);
            return new ForbiddenException("forbidden", refusal.Entity, AccessActions.Read, ForbiddenReason.RestrictedPath, string.Join('.', [.. under ?? [], .. refusal.Path.Segments]));
        }

        /// <summary>Walks every path a query's text traverses.</summary>
        /// <param name="schema">The schema the paths resolve in.</param>
        /// <param name="root">The entity the paths read from.</param>
        /// <param name="paths">The paths.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <param name="reached">Whether the entity is reached by a navigation rather than being the query's root.</param>
        /// <returns>The refusals, in order, and every entity a passing path reads beyond its projection, the root aside unless reached.</returns>
        /// <exception cref="ArgumentException">The schema has no entity named <paramref name="root" />.</exception>
        private (List<TraversalRefusal> Refusals, HashSet<string> FullReads) Walk(
            QueryexSchema schema, string root, IReadOnlyList<PathUse> paths, Func<string, AccessDecision> decisions, bool reached)
        {
            ArgumentNullException.ThrowIfNull(schema);
            ArgumentException.ThrowIfNullOrWhiteSpace(root);
            ArgumentNullException.ThrowIfNull(paths);
            ArgumentNullException.ThrowIfNull(decisions);
            EntityDescriptor entity = schema.FindEntity(root)
                ?? throw new ArgumentException($"The tenant's schema has no entity named '{root}'.", nameof(root));

            // --- Every path walked: its refusal, or the entities it reads beyond their projection ---
            List<TraversalRefusal> refusals = [];
            HashSet<string> fullReads = new(StringComparer.OrdinalIgnoreCase);
            foreach (PathUse path in paths)
            {
                if (Refuser(entity, path.Segments, decisions, fullReads, reached) is string refuser)
                {
                    refusals.Add(new TraversalRefusal(refuser, path));
                }
            }

            return (refusals, fullReads);
        }

        /// <summary>
        ///     Walks one path from the root: each segment read past the root must be in its entity's
        ///     related projection, or be read on a root-like owner, or be admitted by the caller's
        ///     unrestricted decision on its entity. From a reached entity, its own segments are read
        ///     past the root too, and nothing is root-like.
        /// </summary>
        /// <param name="root">The entity the path reads from.</param>
        /// <param name="segments">The path's segments, from that entity.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <param name="fullReads">Receives each entity past the root read beyond its projection.</param>
        /// <param name="reached">Whether the entity is reached by a navigation rather than being the query's root.</param>
        /// <returns>The name of the entity that refuses the path; null when the path passes.</returns>
        private string? Refuser(EntityDescriptor root, IReadOnlyList<string> segments, Func<string, AccessDecision> decisions, HashSet<string> fullReads, bool reached)
        {
            EntityDescriptor at = root;
            bool rootLike = !reached;
            for (int index = 0; index < segments.Count; index++)
            {
                // A segment is a hop when a navigation has its name; the last one is usually a column.
                NavigationDescriptor? navigation = SchemaLookup.Navigation(at, segments[index]);

                // --- Past the root, beyond the projection: the owner of a root-like child, or the entity's own unrestricted read ---
                if ((index > 0 || reached) && !Projects(at, segments[index], navigation))
                {
                    if (!rootLike && decisions(at.Name).Outcome != AccessOutcome.Unrestricted)
                    {
                        return at.Name;
                    }

                    _ = fullReads.Add(at.Name);
                }

                if (navigation is null)
                {
                    break;
                }

                // The owner of a root-like child surface without a grant of its own is root-like too.
                rootLike = rootLike
                    && Owner(at, decisions) is string owner
                    && string.Equals(owner, navigation.Name, StringComparison.OrdinalIgnoreCase);
                at = navigation.Target;
            }

            return null;
        }

        /// <summary>
        ///     Whether a segment is in an entity's related projection, which a path may read whatever
        ///     the caller's decision on the entity.
        /// </summary>
        /// <param name="entity">The entity the segment is read on.</param>
        /// <param name="segment">The segment.</param>
        /// <param name="navigation">The navigation the segment names; null for a column.</param>
        /// <returns>Whether the projection holds the segment.</returns>
        private bool Projects(EntityDescriptor entity, string segment, NavigationDescriptor? navigation)
        {
            IReadOnlySet<string>? projection = surfaces.Facts(entity.Name)?.RelatedSelect;
            if (projection is null)
            {
                return false;
            }

            // --- A localized field reads any slot it has, by the reader: the projection must hold them all ---
            if (navigation is null && SchemaLookup.Property(entity, segment) is { SlotColumns.Count: > 0 } localized)
            {
                return Enumerable.Range(1, localized.SlotColumns.Count).All(slot => projection.Contains(MultilingualSlots.NameOf(localized.Name, slot)));
            }

            // A navigation in the projection is admitted by its own name or by its foreign key's.
            return projection.Contains(segment) || (navigation is not null && projection.Contains(navigation.ForeignKey.Name));
        }

        /// <summary>
        ///     The owner navigation of a child surface whose read decision carries no grant of its
        ///     own: a wildcard grant or one on the child itself is its own, while a grant inherited
        ///     from the owner is not.
        /// </summary>
        /// <param name="entity">The entity.</param>
        /// <param name="decisions">The caller's read decision per entity name.</param>
        /// <returns>The owner navigation's name; null when the entity is no child surface or has a grant of its own.</returns>
        private string? Owner(EntityDescriptor entity, Func<string, AccessDecision> decisions)
        {
            if (surfaces.Facts(entity.Name)?.OwnerNavigation is not string owner)
            {
                return null;
            }

            bool direct = decisions(entity.Name).Grants.Any(grant =>
                string.Equals(grant.Resource, entity.Name, StringComparison.OrdinalIgnoreCase)
                || string.Equals(grant.Resource, CoreResources.Wildcard, StringComparison.Ordinal));
            return direct ? null : owner;
        }
    }
}
