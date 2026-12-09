// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Microsoft.Extensions.DependencyInjection;
using Tellma.Core.Abstractions.Composition;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Data;
using Tellma.Core.Composition;
using Tellma.Core.Composition.Checks;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §3.4's startup check, against the built model and the stack registry. The options'
    // bounds, which the spec also lists here, are checked by the options gate with every other
    // feature's options.
    /// <summary>
    ///     <c>assignments</c>: every assignable entity of the model has a stack that serves queries
    ///     and details, so an assignment links to its target, and an <see cref="int" /> or
    ///     <see cref="long" /> key, which an assignment's target id holds.
    /// </summary>
    internal sealed class AssignmentsCheck : IStartupCheck
    {
        /// <summary>The operations an assignable stack serves at least.</summary>
        private const StackOperations Required = StackOperations.Query | StackOperations.Details;

        /// <inheritdoc />
        public string Name => CoreCheckNames.Assignments;

        /// <inheritdoc />
        public bool RequiresInfrastructure => false;

        /// <inheritdoc />
        public Task<IReadOnlyList<CompositionProblem>> CheckAsync(IServiceProvider services, CancellationToken cancellationToken)
        {
            ArgumentNullException.ThrowIfNull(services);
            List<CompositionProblem> problems = [];
            IEntityMetadataProvider metadata = services.GetRequiredService<IEntityMetadataProvider>();
            IStackRegistry stacks = services.GetRequiredService<IStackRegistry>();
            foreach (EntityMetadata entity in metadata.All.Where(static entity => AssignableComponents.IsAssignable(entity.ClrType)))
            {
                Check(entity, stacks, problems);
            }

            return Task.FromResult<IReadOnlyList<CompositionProblem>>(problems);
        }

        /// <summary>Checks one assignable entity.</summary>
        /// <param name="entity">The entity's metadata.</param>
        /// <param name="stacks">The stack registry.</param>
        /// <param name="problems">Where the problems are reported.</param>
        private void Check(EntityMetadata entity, IStackRegistry stacks, List<CompositionProblem> problems)
        {
            string described = $"The assignable entity {TypeDisplay.Qualified(entity.ClrType)} ({entity.Name})";

            // --- A key a bigint target id holds ---
            Type key = entity.Key.ClrType;
            if (key != typeof(int) && key != typeof(long))
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} is keyed by {key.Name}; an assignment's target id is a bigint, which holds an int or a long key only.",
                    "Remove [Assignable] from the entity, or key it by an int or a long."));
            }

            // --- A stack whose queries and details an assignment links to ---
            StackDescriptor? stack = stacks.Stacks.FirstOrDefault(candidate => candidate.EntityType == entity.ClrType);
            if (stack is null)
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} has no stack, so no assignment of its rows could link to them.",
                    "Contribute the entity as a stack (contribution.Entity<TEntity, TService>()), or remove [Assignable] from it."));
            }
            else if ((stack.Operations & Required) != Required)
            {
                problems.Add(new CompositionProblem(
                    Name,
                    $"{described} has a stack with the operations {stack.Operations}, without both Query and Details, so an assignment of its rows could not open them.",
                    $"Give the stack's [Stack(Operations = ...)] both {nameof(StackOperations.Query)} and {nameof(StackOperations.Details)}, or remove [Assignable] from the entity."));
            }
        }
    }
}
