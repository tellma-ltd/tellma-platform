// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Data;

namespace Tellma.Core.Abstractions.Jobs
{
    /// <summary>
    ///     The error codes the job machinery records on a job, and the code its fenced statements throw
    ///     when a lease no longer holds. A job's error is one of these, a handler's own code or a
    ///     validation code; each is a resource key the job pages render with its arguments.
    /// </summary>
    public static class JobErrorCodes
    {
        /// <summary>
        ///     The handler threw an exception the outcome rules do not name, or its completion failed for
        ///     a reason other than a validation error; the job is retried. The error carries no
        ///     arguments, and its trace id finds the logged exception.
        /// </summary>
        public const string Internal = "Jobs.Internal";

        /// <summary>
        ///     An action the handler ran is known to have committed, and its result was lost; the job is
        ///     not retried, since a new attempt would run the action again. The error carries no
        ///     arguments, and its trace id finds the logged exception.
        /// </summary>
        /// <remarks>
        ///     A <see cref="Errors.CommittedResultLostException" /> a handler lets escape fails every item
        ///     it left unmarked with this code, the ones it never started included: the worker cannot tell
        ///     whose action committed. A handler whose batch size is over one therefore catches it around
        ///     each item's action, marks that item failed with this code, and goes on with the rest. An
        ///     item marked so stays failed even when the completion that records it has to be repeated.
        /// </remarks>
        public const string CommittedResultLost = "Jobs.CommittedResultLost";

        /// <summary>
        ///     An action the handler ran committed only part of its work and raised the platform's
        ///     <c>partial-failure</c>; an action that raised a code of its own leaves that one. The job is not
        ///     retried, since a new attempt would repeat the part that committed. Its argument
        ///     <c>count</c> is the number of rows that failed or were not attempted, <c>failed</c> their ids
        ///     and <c>results</c> the results of the others, each of the two left out when it does not fit.
        /// </summary>
        /// <remarks>
        ///     It also stands in for an action's code longer than <see cref="JobLimits.MaxKeyLength" />
        ///     characters. A handler whose batch size is over one marks the item whose action raised it with
        ///     <see cref="JobItem{TItem}.FailPartially" />; one that escapes fails every unmarked item.
        /// </remarks>
        public const string PartialFailure = "Jobs.PartialFailure";

        /// <summary>
        ///     The connection was lost while a write the handler ran was committing, and nothing can tell
        ///     whether it did; the job is not retried, since a new attempt could run the write again. The
        ///     error carries no arguments, and its trace id finds the logged exception.
        /// </summary>
        /// <remarks>
        ///     A <see cref="Errors.DependencyUnavailableException" /> whose
        ///     <see cref="Errors.DependencyUnavailableException.IsCommitUnknown" /> is true and which a
        ///     handler lets escape fails every item it left unmarked with this code, as a lost result
        ///     does. A handler whose batch size is over one catches it around each item's write, logs it,
        ///     since the worker logs only what escapes, and marks that item failed with this code. A handler
        ///     whose repeat is harmless may turn it into an ordinary failure instead, so the item runs again:
        ///     one that appends a checkpoint to each write resumes from the stored checkpoint, which moved
        ///     only if the write committed. A batch the handler sends itself surfaces
        ///     the data layer's own exception, which is not mapped to this code.
        /// </remarks>
        public const string CommitUnknown = "Jobs.CommitUnknown";

        /// <summary>The job was stopped: a cancel was requested, or retention stopped a job that waited too long.</summary>
        public const string Cancelled = "Jobs.Cancelled";

        /// <summary>The row an entity-backed job works on no longer exists, so the job was stopped without running its handler.</summary>
        public const string EntityMissing = "Jobs.EntityMissing";

        /// <summary>The job used up its attempts without succeeding.</summary>
        public const string AttemptsExhausted = "Jobs.AttemptsExhausted";

        /// <summary>
        ///     The job was interrupted <see cref="JobLimits.MaxInterruptions" /> times, by the host's stop or
        ///     by a change to what it ran under, without finishing. The error carries no arguments.
        /// </summary>
        public const string InterruptionsExhausted = "Jobs.InterruptionsExhausted";

        /// <summary>The user the job runs as is no longer an active member of the tenant, so its handler was not run.</summary>
        public const string UserInactive = "Jobs.UserInactive";

        /// <summary>
        ///     The job raised more distinct warnings than one confirmation can cover; its argument
        ///     <c>count</c> is the number of distinct warning keys.
        /// </summary>
        public const string TooManyConfirmations = "Jobs.TooManyConfirmations";

        /// <summary>The job was overdue when the worker came back after a long interruption, and waits for an administrator.</summary>
        public const string HeldAfterGap = "Jobs.HeldAfterGap";

        /// <summary>The job's handler was retired, so the job was stopped.</summary>
        public const string HandlerRetired = "Jobs.HandlerRetired";

        /// <summary>
        ///     The code a fenced job statement throws, as <see cref="TellmaSqlErrors.Invariant" />, when a
        ///     job it addresses is no longer leased under the statement's token: another instance owns
        ///     it now, and nothing the statement's transaction wrote survives.
        /// </summary>
        public const string LeaseLost = "Job.LeaseLost";

        /// <summary>
        ///     The code the scheduler's second tick statement throws, as <see cref="TellmaSqlErrors.Invariant" />,
        ///     when a schedule it advances is no longer leased under the tick's token: the lease lapsed,
        ///     or a save of the schedule cleared it. Nothing the statement's transaction wrote survives,
        ///     and the next tick recomputes the schedules from their stored state.
        /// </summary>
        public const string TickLeaseLost = "Schedule.TickLeaseLost";
    }
}
