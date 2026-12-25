// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using System.Globalization;
using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;

namespace Tellma.Core.Jobs
{
    /// <summary>What the outcome rules read of one item once its invocation ended.</summary>
    /// <param name="Attempts">The row's attempts, the claim's included.</param>
    /// <param name="Interruptions">The interruptions the row counted before this run.</param>
    /// <param name="ConfirmedKeys">The confirmation keys the row carries; null when none.</param>
    /// <param name="Reason">Why the item's token was cancelled; none when it was not.</param>
    /// <param name="Mark">The handler's explicit outcome; null when it left the item unmarked.</param>
    /// <param name="Observed">Whether the handler reported progress, a checkpoint or an outcome for the item.</param>
    /// <param name="StateJson">The item's last checkpoint, which the completion binds; null to keep the stored one, when there is none or the stored one may be newer.</param>
    internal sealed record JobItemFacts(
        int Attempts,
        int Interruptions,
        string? ConfirmedKeys,
        JobCancellationReason Reason,
        JobItemMark? Mark,
        bool Observed,
        string? StateJson);

    /// <summary>The handler options the rules apply: the attempts allowed and the backoff's base and ceiling.</summary>
    /// <param name="MaxAttempts">The attempts a job is allowed.</param>
    /// <param name="RetryBaseSeconds">The backoff's base, in seconds.</param>
    /// <param name="RetryMaxSeconds">The backoff's ceiling, in seconds.</param>
    internal sealed record JobRetryPolicy(int MaxAttempts, int RetryBaseSeconds, int RetryMaxSeconds)
    {
        /// <summary>The policy a handler declares.</summary>
        /// <param name="options">The handler's attribute.</param>
        /// <returns>The policy.</returns>
        public static JobRetryPolicy Of(JobHandlerAttribute options)
        {
            ArgumentNullException.ThrowIfNull(options);
            return new(options.MaxAttempts, options.RetryBaseSeconds, options.RetryMaxSeconds);
        }
    }

    // Spec 0020 §3.4, in its order: a lost lease discards every outcome; a marked item keeps its
    // own; an unmarked item whose cancel was requested is cancelled; every other follows how the
    // invocation ended. Then a retry at the last allowed attempt fails, with its error or with
    // Jobs.AttemptsExhausted. A handler that asks to retry an item whose cancel was requested leaves
    // the stop to the next claim, so that one is allowed an attempt more, and its mark outlives a
    // completion that failed. A run something other than its handler ended is an interruption, which
    // spends no attempt and has a larger limit of its own. Every outcome that records a code records
    // the trace id of the activity the invocation ran in.
    /// <summary>Maps each item of an ended invocation to the outcome its completion records.</summary>
    internal static class JobOutcomeRules
    {
        /// <summary>The outcomes of every item of a partition, in item order; null when any item's lease was lost, so nothing completes.</summary>
        /// <param name="items">The items, in claim order.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="traceId">The trace id of the invocation's activity; null when none was recorded.</param>
        /// <param name="random">The source of the backoff's jitter.</param>
        /// <returns>The outcomes, or null.</returns>
        public static IReadOnlyList<JobOutcome>? Decide(
            IReadOnlyList<JobItemFacts> items, JobEnding ending, JobRetryPolicy policy, string? traceId, Random random)
        {
            ArgumentNullException.ThrowIfNull(items);

            // --- Rule 1: a lost lease anywhere leaves the rows to the instance that took them ---
            return items.Any(static item => item.Reason == JobCancellationReason.LeaseLost)
                ? null
                : [.. items.Select(item => Decide(item, ending, policy, traceId, random))];
        }

        /// <summary>The outcome of one item whose lease holds.</summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <param name="random">The source of the backoff's jitter.</param>
        /// <returns>The outcome.</returns>
        /// <exception cref="InvalidOperationException">The item's lease was lost, which only the whole partition can answer.</exception>
        public static JobOutcome Decide(JobItemFacts item, JobEnding ending, JobRetryPolicy policy, string? traceId, Random random)
        {
            ArgumentNullException.ThrowIfNull(item);
            ArgumentNullException.ThrowIfNull(ending);
            ArgumentNullException.ThrowIfNull(policy);
            ArgumentNullException.ThrowIfNull(random);
            if (item.Reason == JobCancellationReason.LeaseLost)
            {
                throw new InvalidOperationException("An item whose lease was lost has no outcome: the partition's completion is not executed.");
            }

            // --- Rules 2 to 4, then the last allowed attempt; a cancel does not hide that an action committed ---
            JobOutcome outcome = item.Mark is JobItemMark mark
                ? Marked(item, mark, policy, traceId, random)
                : item.Reason == JobCancellationReason.CancelRequested && !ending.MayHaveCommitted
                    ? JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, traceId), item.StateJson)
                    : Unmarked(item, ending, policy, traceId, random);
            return Exhausted(outcome, item, policy, traceId);
        }

        /// <summary>
        ///     The outcome of one item of a completion whose handler statements failed: the writes were
        ///     discarded, so the item's mark no longer stands; a requested cancel still stops it, and
        ///     every other item follows the failure as an exception from the invocation. An item whose
        ///     action committed, in part or with its result lost, or may have, fails with that instead,
        ///     and does not run again once a completion has recorded it. When every completion that
        ///     carries it is refused, its lease lapses and the next claim runs the item, and the action,
        ///     once more.
        /// </summary>
        /// <param name="item">The item.</param>
        /// <param name="failure">How the completion failed: a validation or an unexpected failure.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <param name="random">The source of the backoff's jitter.</param>
        /// <returns>The outcome.</returns>
        public static JobOutcome AfterFailedCompletion(JobItemFacts item, JobEnding failure, JobRetryPolicy policy, string? traceId, Random random)
        {
            ArgumentNullException.ThrowIfNull(item);
            ArgumentNullException.ThrowIfNull(failure);
            ArgumentNullException.ThrowIfNull(policy);
            if (Committed(item, failure, traceId) is JobOutcome committed)
            {
                return committed;
            }

            JobOutcome outcome = item.Reason == JobCancellationReason.CancelRequested
                ? LeavesStop(item) ? JobOutcome.Retry(0, null, item.StateJson) : JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, traceId), item.StateJson)
                : Unmarked(item, failure, policy, traceId, random);
            return Exhausted(outcome, item, policy, traceId);
        }

        /// <summary>
        ///     The outcome of one item of a completion whose guard failed: an interruption, so the work
        ///     runs again at once under the fresh permissions with no attempt spent. An item whose action
        ///     committed, in part or with its result lost, or may have, fails with that instead, since
        ///     running again would repeat it; a requested cancel still stops the item; and an item the handler never
        ///     touched before its invocation was cancelled is released, since no run of it was interrupted.
        /// </summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <returns>The outcome.</returns>
        public static JobOutcome AfterGuardFailure(JobItemFacts item, JobEnding ending, string? traceId)
        {
            ArgumentNullException.ThrowIfNull(item);
            ArgumentNullException.ThrowIfNull(ending);
            if (Committed(item, ending, traceId) is JobOutcome committed)
            {
                return committed;
            }

            if (item.Reason == JobCancellationReason.CancelRequested)
            {
                return LeavesStop(item)
                    ? JobOutcome.Retry(0, null, item.StateJson)
                    : JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, traceId), item.StateJson);
            }

            // Only a cancelled invocation leaves an item untouched: one that returned or threw answers
            // for every item of its partition.
            bool untouched = ending.Kind is JobEndingKind.HostStopped or JobEndingKind.Cancelled && item.Mark is null && !item.Observed;
            return untouched ? JobOutcome.Released() : JobOutcome.Interrupted(item.Interruptions, item.StateJson, traceId);
        }

        // Spec 0020 §5.2: while the tenant registry is stale beyond its bound, a completion may record
        // on a held lease that a job ended, and nothing else. What the handler composed onto the
        // completion batch is a business write, so it is lost, and a mark that rests on it no longer
        // stands: such an item runs again, unless an action already committed in the invocation, which
        // a new run would repeat. Then it fails with the code of a result that was lost, whose text
        // sends the reader to the records. So does an item whose handler the outage itself stopped
        // after such an action, on its last attempt too. An item to run again has nothing to record: its
        // lease lapses. Neither does a stop whose handler did not return, or whose own record of it is
        // lost: the outage may be what kept the handler from saying what was done, and the next claim
        // records both, and runs no action.
        /// <summary>
        ///     The outcome a completion may still record on one item while the tenant registry is too
        ///     stale to carry any other write: only one that ends the job.
        /// </summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="decided">The outcome decided for the item before its completion was refused.</param>
        /// <param name="workLost">Whether the refused completion carried writes of the handler.</param>
        /// <param name="actionCommitted">Whether an action committed while the handler ran.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <returns>The outcome; null when the item is left to run again.</returns>
        public static JobOutcome? WhileStale(JobItemFacts item, JobEnding ending, JobOutcome decided, bool workLost, bool actionCommitted, string? traceId)
        {
            ArgumentNullException.ThrowIfNull(item);
            ArgumentNullException.ThrowIfNull(ending);
            ArgumentNullException.ThrowIfNull(decided);

            // --- The outage stopped the handler after its action committed: a new run would repeat it ---
            var lost = JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.CommittedResultLost, null, traceId), item.StateJson);
            if (actionCommitted && item.Mark is null && decided.Kind != JobOutcomeKind.Cancelled && IsCatalogUnavailable(ending.Exception))
            {
                return lost;
            }

            // --- Nothing is lost with the completion: the outcome stands when it ends the job ---
            if (!workLost)
            {
                return decided.EndsJob && (decided.Kind != JobOutcomeKind.Cancelled || ending.Kind == JobEndingKind.Returned) ? decided : null;
            }

            // --- The handler's writes are lost: a commit known before, then one that a new run would repeat ---
            return Committed(item, ending, traceId)
                ?? (!actionCommitted
                    ? null
                    : decided.Kind == JobOutcomeKind.Failed ? decided : decided.Kind == JobOutcomeKind.Succeeded ? lost : null);
        }

        /// <summary>Whether the handler left a requested stop to the next claim, by asking to retry the item.</summary>
        /// <param name="item">The item.</param>
        /// <returns>True when it did.</returns>
        private static bool LeavesStop(JobItemFacts item)
        {
            return item is { Reason: JobCancellationReason.CancelRequested, Mark.Kind: JobItemMarkKind.Retry };
        }

        /// <summary>Whether a refusal is the tenant registry's, whose snapshot is stale beyond its bound.</summary>
        /// <param name="failure">The failure; null when there is none.</param>
        /// <returns>True when it is.</returns>
        public static bool IsCatalogUnavailable(Exception? failure)
        {
            return failure is TenantUnavailableException { Code: TenantProblemCodes.CatalogUnavailable };
        }

        // The completion's failure discards what the handler composed onto the batch, never what an
        // action it ran committed on its own: the item its handler marked with a lost result, a partial
        // failure or an unknown commit keeps that, and so does every other item of an invocation that
        // ended with one.
        /// <summary>The outcome of an item whose action committed, in part or with its result lost, or may have, however the completion then failed.</summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <returns>The failure; null for any other item.</returns>
        private static JobOutcome? Committed(JobItemFacts item, JobEnding ending, string? traceId)
        {
            return item.Mark is { MayHaveCommitted: true, Error: JobError error } mark
                ? JobOutcome.Failed(new JobOutcomeError(error.Code, mark.ErrorArgumentsJson, traceId), item.StateJson)
                : ending.MayHaveCommitted ? JobOutcome.Failed(Traced(ending.Error!, traceId), item.StateJson) : null;
        }

        /// <summary>The outcome a handler's explicit mark records.</summary>
        /// <param name="item">The item.</param>
        /// <param name="mark">The mark.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <param name="random">The source of the backoff's jitter.</param>
        /// <returns>The outcome.</returns>
        private static JobOutcome Marked(JobItemFacts item, JobItemMark mark, JobRetryPolicy policy, string? traceId, Random random)
        {
            JobOutcomeError? error = mark.Error is null ? null : new JobOutcomeError(mark.Error.Code, mark.ErrorArgumentsJson, traceId);
            return mark.Kind switch
            {
                JobItemMarkKind.Succeeded => JobOutcome.Succeeded(item.StateJson),
                JobItemMarkKind.Retry => JobOutcome.Retry(
                    mark.RetryAfter is TimeSpan after ? JobBackoff.SuppliedSeconds(after) : Backoff(item, policy, random),
                    error,
                    item.StateJson),
                JobItemMarkKind.Failed => JobOutcome.Failed(error ?? throw new InvalidOperationException("A failure mark carries its error."), item.StateJson),
                _ => throw new InvalidOperationException($"The mark kind {mark.Kind} is not defined."),
            };
        }

        /// <summary>The outcome of an unmarked item, from how the invocation ended.</summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <param name="random">The source of the backoff's jitter.</param>
        /// <returns>The outcome.</returns>
        private static JobOutcome Unmarked(JobItemFacts item, JobEnding ending, JobRetryPolicy policy, string? traceId, Random random)
        {
            return ending.Kind switch
            {
                JobEndingKind.Returned => JobOutcome.Succeeded(item.StateJson),
                JobEndingKind.Failed or JobEndingKind.Invalid => JobOutcome.Failed(Traced(ending.Error!, traceId), item.StateJson),
                JobEndingKind.ConfirmationRequired => Pending(item, ending, traceId),
                JobEndingKind.HostStopped => item.Observed ? JobOutcome.Interrupted(item.Interruptions, item.StateJson, traceId) : JobOutcome.Released(),
                JobEndingKind.Cancelled => item.Observed ? JobOutcome.Retry(0, null, item.StateJson) : JobOutcome.Released(),
                JobEndingKind.Threw => JobOutcome.Retry(Backoff(item, policy, random), new JobOutcomeError(JobErrorCodes.Internal, null, traceId), item.StateJson),
                _ => throw new InvalidOperationException($"The ending kind {ending.Kind} is not defined."),
            };
        }

        /// <summary>
        ///     The outcome of warnings the job carries no consent for: it waits for its initiator, or
        ///     fails when one confirmation could not cover them.
        /// </summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">The ending, which carries the warnings.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <returns>The outcome.</returns>
        private static JobOutcome Pending(JobItemFacts item, JobEnding ending, string? traceId)
        {
            IReadOnlyList<ConfirmationRequest> requests = ending.Confirmations!;
            if (PendingConfirmations.Confirmable(requests, item.ConfirmedKeys))
            {
                return JobOutcome.PendingConfirmation(PendingConfirmations.Serialize(requests), item.StateJson);
            }

            // The arguments name the distinct keys, as the API's confirm bound counts them.
            string arguments = string.Create(CultureInfo.InvariantCulture, $"{{\"count\":{PendingConfirmations.DistinctKeys(requests)}}}");
            return JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.TooManyConfirmations, arguments, traceId), item.StateJson);
        }

        /// <summary>A retry at or past the last allowed attempt fails, with its error or with the exhaustion code.</summary>
        /// <param name="outcome">The outcome so far.</param>
        /// <param name="item">The item.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="traceId">The trace id of the invocation's activity.</param>
        /// <returns>The outcome.</returns>
        private static JobOutcome Exhausted(JobOutcome outcome, JobItemFacts item, JobRetryPolicy policy, string? traceId)
        {
            // The attempt more that a stop is left to runs no work; without a bound, a handler that asked
            // for it at every claim would never end.
            if (outcome.Kind != JobOutcomeKind.Retry || item.Attempts < policy.MaxAttempts + (LeavesStop(item) ? 1 : 0))
            {
                return outcome;
            }

            JobOutcomeError error = outcome.ErrorCode is string code
                ? new JobOutcomeError(code, outcome.ErrorArgumentsJson, outcome.ErrorTraceId)
                : new JobOutcomeError(JobErrorCodes.AttemptsExhausted, null, traceId);
            return JobOutcome.Failed(error, outcome.StateJson);
        }

        /// <summary>The backoff after the item's attempt.</summary>
        /// <param name="item">The item.</param>
        /// <param name="policy">The handler's retry policy.</param>
        /// <param name="random">The source of the jitter.</param>
        /// <returns>The delay, in seconds.</returns>
        private static int Backoff(JobItemFacts item, JobRetryPolicy policy, Random random)
        {
            // A row reaches the handler with at least one attempt; the floor keeps a corrupt count in range.
            return JobBackoff.Seconds(Math.Max(1, item.Attempts), policy.RetryBaseSeconds, policy.RetryMaxSeconds, random);
        }

        /// <summary>An error with the invocation's trace id attached.</summary>
        /// <param name="error">The error.</param>
        /// <param name="traceId">The trace id.</param>
        /// <returns>The error.</returns>
        private static JobOutcomeError Traced(JobOutcomeError error, string? traceId)
        {
            return error with { TraceId = traceId };
        }
    }
}
