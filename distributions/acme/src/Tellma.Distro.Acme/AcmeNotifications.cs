// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Notifications;

namespace Tellma.Distro.Acme
{
    // Spec 0028 §3.6: the platform raises no notification for an assignment; Acme emails the
    // assignee through channel-only types of its own, which the user can switch off: one for an
    // invoice assigned alone, and one for several assigned together. A type with a target needs one
    // on every request, so the summary, which points at no invoice, is a type of its own.
    /// <summary>The notification types Acme raises.</summary>
    public static class AcmeNotifications
    {
        /// <summary>The key of the notice an invoice's assignee receives.</summary>
        public const string InvoiceAssignedType = "acme.invoice.assigned";

        /// <summary>
        ///     A sales invoice was assigned to the recipient: channel-only, so it writes no inbox row
        ///     (the assignments tray shows the assignment) and reaches the channels the recipient
        ///     turned on, such as email. Its arguments are <c>number</c>, the invoice's serial number,
        ///     and <c>comment</c>, the assigner's note.
        /// </summary>
        public static NotificationTypeDescriptor InvoiceAssigned { get; } = new(
            InvoiceAssignedType,
            "sales",
            Mutable: false,
            TargetResource: "acme.SalesInvoice",
            Inbox: false);

        /// <summary>The key of the notice the assignee of several invoices receives.</summary>
        public const string InvoicesAssignedType = "acme.invoices.assigned";

        /// <summary>
        ///     Several sales invoices were assigned to the recipient by one action: channel-only like
        ///     <see cref="InvoiceAssigned" />, one summary that links to the assignments page. Its
        ///     arguments are <c>count</c>, the number of invoices; <c>byUser</c>, whether a user
        ///     assigned them, and <c>actorName</c>, that user's name; and <c>hasComment</c>, whether the
        ///     assigner left a note, and <c>comment</c>, the note.
        /// </summary>
        public static NotificationTypeDescriptor InvoicesAssigned { get; } = new(
            InvoicesAssignedType,
            "sales",
            Mutable: false,
            TargetResource: null,
            Inbox: false,
            TargetPage: "assignments");
    }
}
