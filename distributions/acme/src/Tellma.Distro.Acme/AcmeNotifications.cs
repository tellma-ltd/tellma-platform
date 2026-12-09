// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Notifications;

namespace Tellma.Distro.Acme
{
    // Spec 0028 §3.6: the platform raises no notification for an assignment; Acme emails the
    // assignee through a channel-only type of its own, which the user can switch off.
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
    }
}
