// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Notifications;
using Tellma.Core.Abstractions.TableTypes;

namespace Tellma.Core.Notifications
{
    /// <summary>
    ///     A notification request checked and shaped: the resolved severity and actor, the serialised
    ///     arguments, the distinct recipients, and the delivery slices when the request enqueues
    ///     delivery.
    /// </summary>
    /// <param name="Type">The registered type key.</param>
    /// <param name="Severity">The resolved severity: the request's, else the type's.</param>
    /// <param name="ArgumentsJson">The serialised arguments; null for none.</param>
    /// <param name="TargetResource">The target resource; null for none.</param>
    /// <param name="TargetId">The target row's id; null for none.</param>
    /// <param name="ActorUserId">The resolved actor; null for the system.</param>
    /// <param name="DedupKey">The duplicate key; null for none.</param>
    /// <param name="Policy">What a duplicate does.</param>
    /// <param name="Mutable">Whether the type's inbox channel may be muted, so the insert reads the preferences.</param>
    /// <param name="Inbox">Whether the type writes inbox rows; false for a channel-only type.</param>
    /// <param name="Recipients">The distinct recipients, in first-seen order.</param>
    /// <param name="Slices">
    ///     The delivery jobs' arguments, one per slice of <paramref name="Recipients" /> in order, each
    ///     slice the configured size but the last; null when the request enqueues no delivery.
    /// </param>
    /// <param name="SliceSize">The recipients a slice holds, the last slice at most.</param>
    /// <param name="DeliveryCondition">
    ///     The delivery condition, a composite format whose one placeholder is the type's parameter;
    ///     null when the request enqueues no delivery.
    /// </param>
    /// <param name="TraceParent">The raising activity's W3C trace parent; null for none.</param>
    internal sealed record ShapedNotification(
        string Type,
        NotificationSeverity Severity,
        string? ArgumentsJson,
        string? TargetResource,
        long? TargetId,
        int? ActorUserId,
        string? DedupKey,
        DuplicatePolicy Policy,
        bool Mutable,
        bool Inbox,
        IReadOnlyList<int> Recipients,
        IReadOnlyList<string>? Slices,
        int SliceSize,
        string? DeliveryCondition,
        string? TraceParent)
    {
        /// <summary>
        ///     Whether this request's rows can be written by the same statement as
        ///     <paramref name="other" />'s: the same type, duplicate policy and delivery, so one text
        ///     and its scalars serve both.
        /// </summary>
        /// <param name="other">A request of the same call.</param>
        /// <returns>True when they share a statement's shape.</returns>
        public bool SharesShapeWith(ShapedNotification other)
        {
            ArgumentNullException.ThrowIfNull(other);
            return string.Equals(Type, other.Type, StringComparison.Ordinal)
                && Policy == other.Policy
                && (Slices is null) == (other.Slices is null);
        }
    }

    /// <summary>
    ///     A run of consecutive requests of one call that one statement writes: one type, one duplicate
    ///     policy and one delivery, and no recipient named under the same duplicate key by two of them,
    ///     so writing them at once does what writing them one after another would.
    /// </summary>
    /// <param name="Type">The registered type key.</param>
    /// <param name="Policy">What a duplicate does.</param>
    /// <param name="Mutable">Whether the type's inbox channel may be muted, so the insert reads the preferences.</param>
    /// <param name="Inbox">Whether the type writes inbox rows; false for a channel-only type.</param>
    /// <param name="Requests">The requests' own values, numbered in call order.</param>
    /// <param name="Recipients">Every request's distinct recipients, numbered across the run, each naming its request.</param>
    /// <param name="Slices">The delivery slices, numbered across the run; null when the run enqueues no delivery.</param>
    /// <param name="DeliveryCondition">
    ///     The delivery condition, a composite format whose one placeholder is the type's parameter;
    ///     null when the run enqueues no delivery.
    /// </param>
    /// <param name="TraceParent">The raising activity's W3C trace parent; null for none.</param>
    internal sealed record NotificationRun(
        string Type,
        DuplicatePolicy Policy,
        bool Mutable,
        bool Inbox,
        IReadOnlyList<NotificationRequestList> Requests,
        IReadOnlyList<NotificationRowList> Recipients,
        IReadOnlyList<NotificationSliceList>? Slices,
        string? DeliveryCondition,
        string? TraceParent)
    {
        /// <summary>
        ///     The parameters the run's statement binds: the type, the muting flag, the requests and the
        ///     recipients, then the slices and the trace parent with an enqueue; four for a channel-only
        ///     run, which binds the recipients, the slices, the type and the trace parent.
        /// </summary>
        public int ParameterCount => (Inbox, Slices is not null) switch
        {
            (true, true) => 6,
            (true, false) => 4,
            (false, true) => 4,
            (false, false) => 0,
        };

        /// <summary>The run of some shaped requests that share a statement's shape, in call order.</summary>
        /// <param name="requests">The requests; at least one, each sharing the first's shape.</param>
        /// <returns>The run, its recipients and slices numbered across its requests.</returns>
        public static NotificationRun Of(IReadOnlyList<ShapedNotification> requests)
        {
            ArgumentNullException.ThrowIfNull(requests);
            ShapedNotification first = requests[0];
            List<NotificationRequestList> values = new(requests.Count);
            List<NotificationRowList> recipients = new(requests.Sum(static request => request.Recipients.Count));
            List<NotificationSliceList>? slices = first.Slices is null ? null : [];
            for (int index = 0; index < requests.Count; index++)
            {
                ShapedNotification request = requests[index];
                values.Add(new NotificationRequestList
                {
                    RequestOrdinal = index,
                    Severity = request.Severity.ToString(),
                    ArgumentsJson = request.ArgumentsJson,
                    TargetResource = request.TargetResource,
                    TargetId = request.TargetId,
                    ActorUserId = request.ActorUserId,
                    DedupKey = request.DedupKey,
                });

                // --- The request's recipients, after the run's earlier ones; its slices cover their ordinals ---
                int offset = recipients.Count;
                foreach (int userId in request.Recipients)
                {
                    recipients.Add(new NotificationRowList { Ordinal = recipients.Count, RequestOrdinal = index, UserId = userId });
                }

                if (slices is not null)
                {
                    for (int slice = 0; slice < request.Slices!.Count; slice++)
                    {
                        int from = slice * request.SliceSize;
                        int to = Math.Min(from + request.SliceSize, request.Recipients.Count) - 1;
                        slices.Add(new NotificationSliceList
                        {
                            SliceOrdinal = slices.Count,
                            FirstOrdinal = offset + from,
                            LastOrdinal = offset + to,
                            ArgumentsJson = request.Slices[slice],
                        });
                    }
                }
            }

            return new NotificationRun(
                first.Type, first.Policy, first.Mutable, first.Inbox, values, recipients, slices, first.DeliveryCondition, first.TraceParent);
        }
    }

    /// <summary>What one run's statement did, read from its result sets.</summary>
    /// <param name="Requested">How many distinct recipients the run's requests named, each counted once per request.</param>
    /// <param name="InsertedUserIds">The users who received a new row.</param>
    /// <param name="RefreshedUserIds">The users whose unread duplicate was refreshed in place.</param>
    /// <param name="JobIds">The delivery jobs enqueued, one per qualifying slice.</param>
    internal sealed record NotifyOutcome(
        int Requested,
        IReadOnlyList<int> InsertedUserIds,
        IReadOnlyList<int> RefreshedUserIds,
        IReadOnlyList<int> JobIds);

    /// <summary>What one withdrawal deleted, read from its result set.</summary>
    /// <param name="Deleted">The deleted rows' users and types.</param>
    internal sealed record WithdrawOutcome(IReadOnlyList<WithdrawnRow> Deleted);

    /// <summary>One row a withdrawal deleted.</summary>
    /// <param name="UserId">The row's recipient.</param>
    /// <param name="Type">The row's type key.</param>
    internal sealed record WithdrawnRow(int UserId, string Type);
}
