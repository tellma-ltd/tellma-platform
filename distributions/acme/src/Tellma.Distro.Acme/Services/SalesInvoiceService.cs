// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Validation;
using Tellma.Distro.Acme.Entities;

namespace Tellma.Distro.Acme.Services
{
    // Spec 0018 §1.4: close is the reference action without arguments. The assign and post actions
    // are spec 0028 §3.5's example of what a distribution writes for an assignable document: one call
    // where the invoices are handed on, and one where the work ends; assign also emails the assignee
    // through the channel-only acme.invoice.assigned (spec 0028 §3.6).
    /// <summary>
    ///     The sales invoices' stack service: the standard operations and the <c>close</c>,
    ///     <c>assign</c> and <c>post</c> actions.
    /// </summary>
    /// <param name="factory">The pipeline factory the scope resolves.</param>
    public sealed class SalesInvoiceService(IEntityPipelineFactory factory) : EntityService<SalesInvoice>(factory)
    {
        /// <summary>The close action's name, its route under the stack's segment.</summary>
        public const string CloseAction = "close";

        /// <summary>The assign action's name, its route under the stack's segment.</summary>
        public const string AssignAction = "assign";

        /// <summary>The post action's name, its route under the stack's segment.</summary>
        public const string PostAction = "post";

        /// <summary>
        ///     The most invoices one <c>assign</c> hands on: each emails its assignee by a statement of
        ///     its own in the action's batch, and the batch binds a bounded number of parameters.
        /// </summary>
        public const int MaxAssignTargets = 100;

        /// <summary>The argument of <see cref="AcmeValidationCodes.TooManyInvoicesToAssign" /> that carries <see cref="MaxAssignTargets" />.</summary>
        public const string MaxArgument = "max";

        /// <summary>
        ///     Closes the target invoices. Requires the <c>Close</c> action on the invoices; closing a
        ///     closed invoice leaves it closed.
        /// </summary>
        /// <param name="context">The action's context.</param>
        /// <returns>A task that completes when the update is composed.</returns>
        [EntityAction(CloseAction, Description = "Closes sales invoices.")]
        [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "An action is an instance method by contract; the registry refuses a static one.")]
        public Task CloseAsync(ActionContext<SalesInvoice, int> context)
        {
            ArgumentNullException.ThrowIfNull(context);
            context.Update(new Dictionary<string, object?>(StringComparer.Ordinal) { [nameof(SalesInvoice.IsClosed)] = true });
            return Task.CompletedTask;
        }

        /// <summary>
        ///     Hands the target invoices to a user, with an optional comment, and emails the assignee
        ///     when they turned that on. Requires the <c>Assign</c> action on the invoices; more than
        ///     <see cref="MaxAssignTargets" /> targets are refused with
        ///     <see cref="AcmeValidationCodes.TooManyInvoicesToAssign" />, and an assignee who is not an
        ///     active individual member rolls the action back with
        ///     <see cref="AssignmentsValidationCodes.AssigneeInvalid" />. Assigning an invoice to its
        ///     current assignee hands it on again.
        /// </summary>
        /// <param name="context">The action's context.</param>
        /// <param name="arguments">The assignee and the comment.</param>
        /// <returns>A task that completes when the assignments are composed.</returns>
        [EntityAction(AssignAction, Description = "Assigns sales invoices to a user.")]
        [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "An action is an instance method by contract; the registry refuses a static one.")]
        public async Task AssignAsync(ActionContext<SalesInvoice, int> context, AssignInvoiceArguments arguments)
        {
            ArgumentNullException.ThrowIfNull(context);
            ArgumentNullException.ThrowIfNull(arguments);

            // --- Too many targets: the hook refuses the action, so nothing is composed ---
            if (context.Ids.Count > MaxAssignTargets)
            {
                return;
            }

            // --- The invoices, whose serial numbers caption the assignments ---
            await context.Loader.LoadAsync().ConfigureAwait(false);
            List<AssignmentTarget> targets = new(context.Entities.Count);
            foreach (SalesInvoice invoice in context.Entities)
            {
                string number = invoice.SerialNumber.ToString(CultureInfo.InvariantCulture);
                targets.Add(new AssignmentTarget(invoice.Id, new AssignmentCaption(Code: number)));

                // --- The assignee's email, in the same batch, by the channel-only type ---
                context.Notify(new NotificationRequest(
                    AcmeNotifications.InvoiceAssignedType,
                    [arguments.AssigneeId],
                    new { number, comment = arguments.Comment },
                    AcmeNotifications.InvoiceAssigned.TargetResource,
                    invoice.Id,
                    context.Context.UserId,
                    DedupKey: null));
            }

            // --- Every invoice handed on by one statement ---
            context.Assignments.Assign(targets, arguments.AssigneeId, arguments.Comment);
        }

        /// <summary>
        ///     Posts the target invoices and completes their open assignments. Requires the <c>Post</c>
        ///     action on the invoices; posting a posted invoice leaves it posted.
        /// </summary>
        /// <param name="context">The action's context.</param>
        /// <returns>A task that completes when the update and the completion are composed.</returns>
        [EntityAction(PostAction, Description = "Posts sales invoices and completes their assignments.")]
        [SuppressMessage("Performance", "CA1822:Mark members as static", Justification = "An action is an instance method by contract; the registry refuses a static one.")]
        public Task PostAsync(ActionContext<SalesInvoice, int> context)
        {
            ArgumentNullException.ThrowIfNull(context);

            // --- The invoices' own write, then the end of their assignments ---
            context.Update(new Dictionary<string, object?>(StringComparer.Ordinal) { [nameof(SalesInvoice.IsPosted)] = true });
            context.Assignments.Complete([.. context.Ids.Select(static id => (long)id)]);
            return Task.CompletedTask;
        }

        /// <summary>Validates an action: <c>assign</c> hands on at most <see cref="MaxAssignTargets" /> invoices.</summary>
        /// <param name="action">The action's name.</param>
        /// <param name="context">The action's context.</param>
        /// <returns>A task that completes when the rule ran.</returns>
        protected override async Task ValidateActionAsync(string action, ActionContext<SalesInvoice, int> context)
        {
            ArgumentNullException.ThrowIfNull(action);
            ArgumentNullException.ThrowIfNull(context);
            await base.ValidateActionAsync(action, context).ConfigureAwait(false);

            // Each target's email binds parameters of its own in the action's one batch, so the
            // count is bounded before anything is composed.
            if (string.Equals(action, AssignAction, StringComparison.Ordinal) && context.Ids.Count > MaxAssignTargets)
            {
                context.Errors.Add(
                    ValidationPath.Root,
                    AcmeValidationCodes.TooManyInvoicesToAssign,
                    new Dictionary<string, object?>(StringComparer.Ordinal) { [MaxArgument] = MaxAssignTargets });
            }
        }
    }
}
