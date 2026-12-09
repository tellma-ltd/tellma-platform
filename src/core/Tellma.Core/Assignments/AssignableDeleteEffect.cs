// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Crud;

namespace Tellma.Core.Assignments
{
    // Spec 0028 §3.4: a deleted target takes its assignments with it, so neither the tray nor the
    // Assignments page shows a deleted target.
    /// <summary>
    ///     Deletes the assignments, in every state, of the rows a delete of an assignable stack
    ///     removes: by ids, by query, with descendants or enlisted. Only the parties of the rows that
    ///     were open hear of it, once the delete commits.
    /// </summary>
    /// <remarks>
    ///     The deleted rows exist only as the batch's table of deleted ids, so the statement joins it
    ///     inside the delete's transaction. A save or an action contributes nothing.
    /// </remarks>
    /// <typeparam name="TEntity">The stack's leaf.</typeparam>
    internal sealed class AssignableDeleteEffect<TEntity> : IPersistEffect<TEntity>
        where TEntity : class
    {
        /// <inheritdoc />
        public Task ContributeAsync(PersistContext<TEntity> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            if (context is not DeletePersistContext<TEntity>)
            {
                return Task.CompletedTask;
            }

            // The pipeline prepares every delete context with the scope's writer and the stack's resource.
            AssignmentsWriter writer = context.AssignmentsService as AssignmentsWriter
                ?? throw new NotSupportedException(
                    $"A delete of assignable rows deletes their assignments through the platform's writer; the host registers {context.AssignmentsService?.GetType().Name ?? "none"}.");
            string resource = context.Resource
                ?? throw new InvalidOperationException("The delete context was not prepared by the pipeline, so it names no resource whose assignments to delete.");
            writer.DeleteTargets(context.Batch, resource, context.AffectedIds);
            return Task.CompletedTask;
        }
    }
}
