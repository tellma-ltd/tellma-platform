// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

namespace Tellma.Core.Abstractions.Jobs
{
    /// <summary>The explicit outcomes a handler marks an item with.</summary>
    internal enum JobItemMarkKind
    {
        /// <summary><see cref="JobItem{TItem}.Succeed" />.</summary>
        Succeeded,

        /// <summary><see cref="JobItem{TItem}.Retry" />.</summary>
        Retry,

        /// <summary><see cref="JobItem{TItem}.Fail" /> or <see cref="JobItem{TItem}.FailPartially" />.</summary>
        Failed,
    }

    /// <summary>
    ///     The outcome a handler marked an item with, as the worker reads it after the handler
    ///     returns: the last call wins.
    /// </summary>
    /// <param name="Kind">The outcome.</param>
    /// <param name="RetryAfter">
    ///     For a retry, the delay the handler asked for, at most <see cref="JobLimits.MaxRetryDelay" />;
    ///     null for the handler's backoff, and for the other outcomes.
    /// </param>
    /// <param name="Error">The error of a failure, or of a retry that named one; null otherwise.</param>
    /// <param name="ErrorArgumentsJson">The error's arguments as the job table stores them; null when it has none.</param>
    internal sealed record JobItemMark(JobItemMarkKind Kind, TimeSpan? RetryAfter, JobError? Error, string? ErrorArgumentsJson)
    {
        /// <summary>The mark of <see cref="JobItem{TItem}.Succeed" />, shared since it carries nothing.</summary>
        public static JobItemMark Succeeded { get; } = new(JobItemMarkKind.Succeeded, null, null, null);

        /// <summary>
        ///     Whether an action the item ran is known to have committed, in part or with its result lost:
        ///     the mark then outlives a completion whose other writes were refused, and the item does not
        ///     run again once a completion has recorded it. When none can, its lease lapses and the next
        ///     claim runs the item, and the action, once more.
        /// </summary>
        public bool HasCommitted => Kind == JobItemMarkKind.Failed && (IsPartialFailure || string.Equals(Error?.Code, JobErrorCodes.CommittedResultLost, StringComparison.Ordinal));

        /// <summary>Whether the mark is <see cref="JobItem{TItem}.FailPartially" />'s, whose code is the action's own.</summary>
        public bool IsPartialFailure { get; init; }
    }
}
