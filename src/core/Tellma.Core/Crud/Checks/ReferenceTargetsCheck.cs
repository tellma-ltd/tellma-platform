// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Access;
using Tellma.Core.Composition.Checks;
using Tellma.Core.Crud.Save;
using Tellma.Core.Data.Metadata;

namespace Tellma.Core.Crud.Checks
{
    // Spec 0014 §4.5 and spec 0015 §7.4: the read of a target nobody guards is denied, so a client
    // could never fill a reference to it. The finding says so at startup rather than on every save.
    /// <summary>
    ///     <c>core.reference-targets</c>: every reference a client can write, on the rows of a stack
    ///     that saves at any depth, names a target whose read some permission can admit, by a securable
    ///     of its own or by an owner's, or a target nobody guards whose property declares an open
    ///     lookup.
    /// </summary>
    /// <remarks>
    ///     A model, a stack registry or a securable registry that does not build is its own check's to
    ///     report; nothing is then judged.
    /// </remarks>
    internal sealed class ReferenceTargetsCheck : IStartupCheck
    {
        /// <inheritdoc />
        public string Name => CoreCheckNames.ReferenceTargets;

        /// <inheritdoc />
        public bool RequiresInfrastructure => false;

        /// <inheritdoc />
        public Task<IReadOnlyList<CompositionProblem>> CheckAsync(IServiceProvider services, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            List<CompositionProblem> problems = [];
            if (services.GetService<EntityMetadataSource>()?.Build.Provider is not IEntityMetadataProvider metadata
                || StackCheckSupport.Registry(services, Name, problems) is not StackRegistry { Failed: false } stacks)
            {
                return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
            }

            ISecurableRegistry? securables;
            try
            {
                securables = services.GetService<ISecurableRegistry>();
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                // The securables check reports a registry the container cannot build.
                return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
            }

            if (securables is not null and not SecurableRegistry { Failed: true })
            {
                Audit(stacks, metadata, securables, problems);
            }

            return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
        }

        /// <summary>Reports every reference a client can write whose target nobody can read.</summary>
        /// <param name="stacks">The stack registry.</param>
        /// <param name="metadata">The tenant model's entity metadata.</param>
        /// <param name="securables">The securable registry.</param>
        /// <param name="problems">Receives the problems, one per property.</param>
        internal void Audit(IStackRegistry stacks, IEntityMetadataProvider metadata, ISecurableRegistry securables, List<CompositionProblem> problems)
        {
            ArgumentNullException.ThrowIfNull(stacks);
            ArgumentNullException.ThrowIfNull(metadata);
            ArgumentNullException.ThrowIfNull(securables);
            ArgumentNullException.ThrowIfNull(problems);
            Dictionary<string, EntityOwner> owners = TargetReads.Owners(metadata);
            var entities = metadata.All.ToDictionary(static entity => entity.Name, StringComparer.Ordinal);
            foreach (StackDescriptor stack in stacks.Stacks.Where(static stack => stack.Operations.HasFlag(StackOperations.Save)))
            {
                if (entities.TryGetValue(stack.Resource, out EntityMetadata? root))
                {
                    AuditRows(root, parentKey: null);
                }
            }

            // Judges the references of an entity's rows, then those of every collection below them.
            void AuditRows(EntityMetadata entity, PropertyMetadata? parentKey)
            {
                // A nested row takes its parent key from the nesting, never from the client.
                foreach (ReferenceMetadata reference in RowRules.Of(entity).References.Where(reference => reference.ForeignKey.Name != parentKey?.Name))
                {
                    if (TargetReads.GuardOf(securables, owners, reference.Target, out string? guarded) is null
                        && !(guarded is null && reference.IsOpenLookup))
                    {
                        problems.Add(Finding(entity, reference, guarded));
                    }
                }

                foreach (ChildCollectionMetadata collection in entity.Children)
                {
                    AuditRows(collection.Child, collection.ParentKey);
                }
            }
        }

        /// <summary>The problem of a reference whose target nobody can read.</summary>
        /// <param name="entity">The referring entity.</param>
        /// <param name="reference">The reference.</param>
        /// <param name="guarded">The resource whose securables guard the target without a read; null when nothing guards it.</param>
        /// <returns>The problem.</returns>
        private CompositionProblem Finding(EntityMetadata entity, ReferenceMetadata reference, string? guarded)
        {
            string property = $"{entity.Name}.{reference.ForeignKey.Name}";
            string target = reference.Target.Name;
            return guarded is null
                ? new CompositionProblem(
                    Name,
                    $"The reference {property} names {target}, which no securable guards and no guarded entity owns, so every value a client writes in it is refused as not found.",
                    $"Compose a stack that reads {target}, or, when any member may know which of its rows exist, declare [OpenLookup] on {property}.")
                : new CompositionProblem(
                    Name,
                    $"The reference {property} names {target}, which the securables of {guarded} guard without a Read among them, so no grant can admit a value a client writes in it.",
                    $"Register the securable '{guarded}:{AccessActions.Read}', which a stack that queries or serves details registers.");
        }
    }
}
