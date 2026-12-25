// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Access;
using Tellma.Core.Abstractions.Localization;
using Tellma.Core.Abstractions.Notifications;

namespace Tellma.Core.Support
{
    // Spec 0026 §12.3: core.support.requested tells the tenant's administrators, all but the sender,
    // of a stored request. It points at the request, dedups on the request's own key, so a delete
    // withdraws it by that key, and names the sender in each content language, never the message.
    /// <summary>The notification the support requests raise.</summary>
    internal static class SupportNotices
    {
        /// <summary>The category of the support notifications in the user's notification settings.</summary>
        public const string Category = "support";

        /// <summary>The notification of a support request a member sent.</summary>
        public const string RequestedType = "core.support.requested";

        /// <summary>The start every request's dedup key shares: the resource's name and a colon.</summary>
        public const string DedupKeyPrefix = CoreResources.SupportRequest + ":";

        /// <summary>The descriptor of <see cref="RequestedType" />: an inbox warning that pops a toast and cannot be muted.</summary>
        public static NotificationTypeDescriptor RequestedDescriptor { get; } = new(
            RequestedType, Category, Mutable: false, TargetResource: CoreResources.SupportRequest, Severity: NotificationSeverity.Warning, Toast: true, Inbox: true);

        /// <summary>The dedup key of a request's notice, which a delete of the request withdraws.</summary>
        /// <param name="requestId">The request.</param>
        /// <returns>The key.</returns>
        public static string DedupKey(int requestId)
        {
            return string.Create(CultureInfo.InvariantCulture, $"{DedupKeyPrefix}{requestId}");
        }

        /// <summary>The notices of a stored request: one to every recipient, in as many requests as the recipient cap needs.</summary>
        /// <param name="requestId">The stored request.</param>
        /// <param name="senderId">The member who sent it.</param>
        /// <param name="senderName">The sender's name in each content language.</param>
        /// <param name="recipients">The administrators to tell, the sender not among them.</param>
        /// <param name="maxRecipientsPerRequest">The most recipients one request may name.</param>
        /// <returns>The requests; none when there is no one to tell.</returns>
        public static IEnumerable<NotificationRequest> Requested(
            int requestId, int senderId, LocalizedText senderName, IReadOnlyList<int> recipients, int maxRecipientsPerRequest)
        {
            ArgumentNullException.ThrowIfNull(senderName);
            ArgumentNullException.ThrowIfNull(recipients);
            ArgumentOutOfRangeException.ThrowIfLessThan(maxRecipientsPerRequest, 1);

            // The arguments are the same for every recipient, so one request names them all unless
            // the notifier's cap is below the directory's twenty.
            SupportRequestedArguments arguments = new(requestId.ToString(CultureInfo.InvariantCulture), senderName);
            foreach (int[] chunk in recipients.Chunk(maxRecipientsPerRequest))
            {
                yield return new NotificationRequest(
                    RequestedType, chunk, arguments, CoreResources.SupportRequest, requestId, ActorUserId: senderId, DedupKey: DedupKey(requestId));
            }
        }
    }

    /// <summary>The arguments of the <c>core.support.requested</c> notice, stored as <c>{ id, actorName }</c>.</summary>
    /// <param name="Id">The request's number, in the invariant culture.</param>
    /// <param name="ActorName">The sender's name in each content language.</param>
    internal sealed record SupportRequestedArguments(string Id, LocalizedText ActorName);
}
