// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Abstractions.Assignments
{
    /// <summary>
    ///     What the tray and the home lists show for the calling user: the capped counts of the open
    ///     rows assigned to them, of those new since they last opened the tray, and of the open rows
    ///     they assigned to others; the newest of each list; the users those rows name; and when it
    ///     was read.
    /// </summary>
    /// <remarks>
    ///     <para>
    ///         The counts are capped rather than maintained: a client shows <c>99+</c> from 100. The
    ///         seen stamp is read before the rest, so under read-committed snapshot a summary whose
    ///         <see cref="SeenAt" /> is at or after the one an <see cref="AssignmentsSeenResult" />
    ///         returned was read after that mark committed.
    ///     </para>
    ///     <para>
    ///         A row the caller assigned to themselves counts in <see cref="Open" /> and is listed in
    ///         <see cref="Latest" />, but is never new and never counts or lists as assigned by them.
    ///     </para>
    ///     <para>
    ///         A client tells which rows arrived after a moment of its own by <see cref="AsOf" />: it
    ///         places that moment on the clock that stamps <see cref="Assignment.AssignedAt" />,
    ///         whatever its own clock reads.
    ///     </para>
    /// </remarks>
    /// <param name="Open">
    ///     How many open rows are assigned to the caller, up to
    ///     <see cref="AssignmentsOptions.SummaryCountCap" />.
    /// </param>
    /// <param name="New">
    ///     How many of those were assigned after <see cref="SeenAt" /> (any, while it is null) by
    ///     someone other than the caller, up to <see cref="AssignmentsOptions.SummaryCountCap" />.
    /// </param>
    /// <param name="OpenByMe">
    ///     How many open rows the caller assigned to someone else, up to
    ///     <see cref="AssignmentsOptions.SummaryCountCap" />.
    /// </param>
    /// <param name="SeenAt">When the caller last opened the tray; <see langword="null" /> when never.</param>
    /// <param name="Latest">
    ///     The newest open rows assigned to the caller, at most
    ///     <see cref="AssignmentsOptions.SummaryLatestCount" />, newest first.
    /// </param>
    /// <param name="LatestByMe">
    ///     The newest open rows the caller assigned to someone else, at most
    ///     <see cref="AssignmentsOptions.SummaryLatestCount" />, newest first.
    /// </param>
    /// <param name="Related">
    ///     The users the lists name, as their related projection shows them: the assigners of
    ///     <see cref="Latest" /> and the assignees of <see cref="LatestByMe" />.
    /// </param>
    /// <param name="AsOf">When the summary was read, by the database's clock, which also stamps the rows; taken before the rest.</param>
    public sealed record AssignmentsSummary(
        int Open,
        int New,
        int OpenByMe,
        DateTimeOffset? SeenAt,
        IReadOnlyList<Assignment> Latest,
        IReadOnlyList<Assignment> LatestByMe,
        RelatedEntities Related,
        DateTimeOffset AsOf);
}
