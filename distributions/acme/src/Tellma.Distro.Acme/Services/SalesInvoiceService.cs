// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Assignments;
using Tellma.Core.Abstractions.Crud;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.Settings;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Distro.Acme.Entities;

namespace Tellma.Distro.Acme.Services
{
    // Spec 0018 §1.4: close is the reference action without arguments. The assign and post actions
    // are spec 0028 §3.5's example of what a distribution writes for an assignable document: one call
    // where the invoices are handed on, and one where the work ends; assign also emails the assignee
    // through the channel-only acme.invoice.assigned, or once for several invoices through
    // acme.invoices.assigned (spec 0028 §3.6).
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
        ///     when they turned that on: the invoice when there is one, else one summary of them all.
        ///     Requires the <c>Assign</c> action on the
        ///     invoices; an assignee who is not an active individual member rolls the action back with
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

            // --- The invoices, whose serial numbers caption the assignments, and the assigner a summary names, in one round trip ---
            int? assigner = context.Context.IsSystem || context.Ids.Count == 1 ? null : context.Context.UserId;
            ContextRef<IReadOnlyDictionary<int, User>> assigners = context.Loader.ByIds<User, int>([.. new[] { assigner }.OfType<int>()], NamesOf(context.Context));
            await context.Loader.LoadAsync().ConfigureAwait(false);
            List<AssignmentTarget> targets = [.. context.Entities.Select(static invoice => new AssignmentTarget(invoice.Id, new AssignmentCaption(Code: Number(invoice))))];

            // --- The assignee's one email: the invoice when it is alone, else a summary, so a bulk assignment raises one delivery ---
            User? actor = assigner is int id ? assigners.Value.GetValueOrDefault(id) : null;
            context.Notify(context.Entities is [SalesInvoice only]
                ? new NotificationRequest(
                    AcmeNotifications.InvoiceAssignedType,
                    [arguments.AssigneeId],
                    new { number = Number(only), comment = arguments.Comment },
                    AcmeNotifications.InvoiceAssigned.TargetResource,
                    only.Id,
                    context.Context.UserId,
                    DedupKey: null)
                : new NotificationRequest(
                    AcmeNotifications.InvoicesAssignedType,
                    [arguments.AssigneeId],
                    new
                    {
                        count = targets.Count,
                        byUser = actor is not null,
                        actorName = actor is null ? null : LocalizedText.Names(actor),
                        hasComment = !string.IsNullOrWhiteSpace(arguments.Comment),
                        comment = arguments.Comment,
                    },
                    TargetResource: null,
                    TargetId: null,
                    context.Context.UserId,
                    DedupKey: null));

            // --- Every invoice handed on, by one statement in the same batch as the email ---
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

        /// <summary>The select of a user's names: one per content language of the tenant, whose queries know no other.</summary>
        /// <param name="context">The request's context.</param>
        /// <returns>The select.</returns>
        private static string NamesOf(RequestContext context)
        {
            // The shape's value is the number of content languages.
            int languages = (int)(context.TenantSettings?.Shape ?? MultilingualShape.Primary);
            return string.Join(',', new[] { nameof(User.Name1), nameof(User.Name2), nameof(User.Name3) }.Take(languages));
        }

        /// <summary>An invoice's serial number, in digits alone.</summary>
        /// <param name="invoice">The invoice.</param>
        /// <returns>The number.</returns>
        private static string Number(SalesInvoice invoice)
        {
            return invoice.SerialNumber.ToString(CultureInfo.InvariantCulture);
        }
    }
}
