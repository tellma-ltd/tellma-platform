// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

using Tellma.Core.Abstractions.Errors;
using Tellma.Core.Abstractions.Jobs;
using Tellma.Core.Abstractions.Tenancy;
using Tellma.Core.Abstractions.Validation;
using Tellma.Core.Jobs;

namespace Tellma.Core.Tests.Jobs
{
    /// <summary>
    ///     The outcome engine: how an invocation's end classifies, then each item's outcome in the
    ///     rules' order (a lost lease, a mark, a requested cancel, the end), a retry at the last
    ///     allowed attempt, the interruptions and their limit, the outcomes after a failed completion
    ///     and after a failed guard, and the trace id every recorded error carries.
    /// </summary>
    public sealed class JobOutcomeRulesTests
    {
        /// <summary>The trace id of the invocation's activity.</summary>
        private const string TraceId = "0af7651916cd43dd8448eb211c80319c";

        /// <summary>A checkpoint the item holds.</summary>
        private const string State = /*lang=json,strict*/ """{"page":3}""";

        /// <summary>The handler's retry policy: five attempts, a 30-second base, a one-hour ceiling.</summary>
        private static readonly JobRetryPolicy Policy = new(MaxAttempts: 5, RetryBaseSeconds: 30, RetryMaxSeconds: 3600);

        // --- How the invocation ended ---

        [Fact]
        public void A_return_a_job_failure_a_validation_failure_and_an_unconfirmed_warning_each_classify_as_themselves()
        {
            Assert.Same(JobEnding.Returned, JobEnding.Of(null, cancelled: false, hostStopping: false));

            var failed = JobEnding.Of(new JobFailedException(new JobError("Acme.Closed", new Dictionary<string, object?> { ["period"] = "2026-10" })), false, false);
            Assert.Equal(JobEndingKind.Failed, failed.Kind);
            Assert.Equal(new JobOutcomeError("Acme.Closed", /*lang=json,strict*/ """{"period":"2026-10"}""", null), failed.Error);

            var invalid = JobEnding.Of(Invalid("Fk.NotFound", "Unique"), false, false);
            Assert.Equal(JobEndingKind.Invalid, invalid.Kind);
            Assert.Equal("Fk.NotFound", invalid.Error!.Code);

            ConfirmationRequest warning = new("Sales.Backdated", [4], new Dictionary<string, object?>());
            var required = JobEnding.Of(new ConfirmationRequiredException([warning]), false, false);
            Assert.Equal(JobEndingKind.ConfirmationRequired, required.Kind);
            Assert.Equal([warning], required.Confirmations);
        }

        [Fact]
        public void A_cancellation_is_the_workers_only_when_a_token_it_handed_out_was_cancelled()
        {
            // A library's own timeout surfaces as a cancellation too, and is an ordinary failure.
            Assert.Equal(JobEndingKind.Cancelled, JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: false).Kind);
            Assert.Equal(JobEndingKind.Cancelled, JobEnding.Of(new TaskCanceledException(), cancelled: true, hostStopping: false).Kind);
            Assert.Equal(JobEndingKind.Threw, JobEnding.Of(new OperationCanceledException(), cancelled: false, hostStopping: false).Kind);
        }

        [Fact]
        public void Once_the_host_is_stopping_any_exception_ends_the_invocation_as_its_stop()
        {
            Assert.Equal(JobEndingKind.HostStopped, JobEnding.Of(new InvalidOperationException("The connection broke."), cancelled: false, hostStopping: true).Kind);
            Assert.Equal(JobEndingKind.HostStopped, JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: true).Kind);
            Assert.Equal(JobEndingKind.Threw, JobEnding.Of(new InvalidOperationException("The connection broke."), cancelled: false, hostStopping: false).Kind);

            // A handler's own verdict is still its verdict.
            Assert.Equal(JobEndingKind.Failed, JobEnding.Of(new JobFailedException(new JobError("Acme.Closed")), cancelled: false, hostStopping: true).Kind);
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void An_action_that_committed_and_lost_its_result_fails_the_job_rather_than_run_again(bool hostStopping)
        {
            var lost = JobEnding.Of(new CommittedResultLostException(new InvalidOperationException("The read failed.")), cancelled: false, hostStopping);

            Assert.Equal(JobEndingKind.Failed, lost.Kind);
            JobOutcome outcome = Decide(Item(), lost);
            Assert.Equal((JobOutcomeKind.Failed, JobErrorCodes.CommittedResultLost, TraceId), (outcome.Kind, outcome.ErrorCode, outcome.ErrorTraceId));
        }

        [Fact]
        public void A_lost_result_that_escapes_a_batch_fails_every_item_the_handler_left_unmarked_and_keeps_the_marks()
        {
            var lost = JobEnding.Of(new CommittedResultLostException(new OperationCanceledException()), cancelled: true, hostStopping: false);
            JobItemMark retry = new(JobItemMarkKind.Retry, TimeSpan.FromMinutes(1), null, null);

            // --- The worker cannot tell which of the two unmarked items' action committed, so neither runs again ---
            IReadOnlyList<JobOutcome>? outcomes = JobOutcomeRules.Decide(
                [Item(observed: true), Item(), Item(mark: JobItemMark.Succeeded), Item(mark: retry)],
                lost,
                Policy,
                TraceId,
                new Random(1));

            Assert.NotNull(outcomes);
            Assert.Equal([Lost, Lost], outcomes.Take(2));
            Assert.Equal([JobOutcomeKind.Succeeded, JobOutcomeKind.Retry], outcomes.Skip(2).Select(static outcome => outcome.Kind));

            // --- Nor does a requested cancel hide that an action committed ---
            Assert.Equal(Lost, Decide(Item(reason: JobCancellationReason.CancelRequested), lost));
        }

        [Fact]
        public void A_lost_result_outlives_the_completion_that_failed_to_record_it_whether_it_escaped_or_was_marked()
        {
            var escaped = JobEnding.Of(new CommittedResultLostException(new InvalidOperationException()), cancelled: false, hostStopping: false);
            JobItemMark marked = new(JobItemMarkKind.Failed, null, new JobError(JobErrorCodes.CommittedResultLost), null);

            // --- The guard failed: neither runs again, and an item beside the marked one does ---
            Assert.Equal(Lost, JobOutcomeRules.AfterGuardFailure(Item(), escaped, TraceId));
            Assert.Equal(Lost, JobOutcomeRules.AfterGuardFailure(Item(mark: marked), JobEnding.Returned, TraceId));
            Assert.Equal(JobOutcomeKind.Interrupted, JobOutcomeRules.AfterGuardFailure(Item(), JobEnding.Returned, TraceId).Kind);

            // --- The database refused the batch: the same, whatever it was refused with ---
            var refused = JobEnding.OfRefused(escaped, new TimeoutException());
            Assert.Same(escaped, refused);
            Assert.Equal(Lost, JobOutcomeRules.AfterFailedCompletion(Item(), refused, Policy, TraceId, new Random(1)));
            var timedOut = JobEnding.OfRefused(JobEnding.Returned, new TimeoutException());
            Assert.Equal(Lost, JobOutcomeRules.AfterFailedCompletion(Item(mark: marked), timedOut, Policy, TraceId, new Random(1)));
            Assert.Equal(JobOutcomeKind.Retry, JobOutcomeRules.AfterFailedCompletion(Item(), timedOut, Policy, TraceId, new Random(1)).Kind);

            // --- The batch could not be sent at all ---
            Assert.Equal(Lost, JobOutcomeRules.AfterFailedCompletion(Item(), JobEnding.OfUnsent(escaped, new FormatException()), Policy, TraceId, new Random(1)));
        }

        [Theory]
        [InlineData(false, false)]
        [InlineData(true, false)]
        [InlineData(true, true)]
        public void A_write_that_may_have_committed_fails_the_job_with_its_own_code_rather_than_run_again(bool cancelled, bool hostStopping)
        {
            var unknown = JobEnding.Of(DependencyUnavailableException.CommitUnknown("database", new TimeoutException()), cancelled, hostStopping);

            // --- Every unmarked item fails, a cancelled one too, on its first attempt; the marks stand ---
            IReadOnlyList<JobOutcome>? outcomes = JobOutcomeRules.Decide(
                [Item(observed: true), Item(), Item(reason: JobCancellationReason.CancelRequested), Item(mark: JobItemMark.Succeeded)],
                unknown,
                Policy,
                TraceId,
                new Random(1));
            Assert.NotNull(outcomes);
            Assert.Equal([Unknown, Unknown, Unknown, JobOutcome.Succeeded(State)], outcomes);

            // --- It outlives a completion that failed to record it, whether it escaped or was marked ---
            JobItemMark marked = new(JobItemMarkKind.Failed, null, new JobError(JobErrorCodes.CommitUnknown), null);
            Assert.Equal(Unknown, JobOutcomeRules.AfterGuardFailure(Item(), unknown, TraceId));
            Assert.Equal(Unknown, JobOutcomeRules.AfterGuardFailure(Item(mark: marked), JobEnding.Returned, TraceId));
            Assert.Equal(Unknown, JobOutcomeRules.AfterFailedCompletion(Item(), JobEnding.OfRefused(unknown, new TimeoutException()), Policy, TraceId, new Random(1)));
        }

        [Fact]
        public void A_database_that_is_unavailable_with_nothing_committed_is_still_retried()
        {
            var unavailable = JobEnding.Of(new DependencyUnavailableException("database", null, new TimeoutException()), cancelled: false, hostStopping: false);

            Assert.Equal((JobOutcomeKind.Retry, JobErrorCodes.Internal), (Decide(Item(), unavailable).Kind, Decide(Item(), unavailable).ErrorCode));
        }

        [Theory]
        [InlineData(false)]
        [InlineData(true)]
        public void While_the_registry_is_stale_an_outcome_that_ends_a_job_with_nothing_lost_is_recorded_and_any_other_is_not(bool actionCommitted)
        {
            JobOutcome[] ending =
            [
                JobOutcome.Succeeded(State),
                JobOutcome.Failed(new JobOutcomeError("Acme.Closed", null, TraceId), State),
                JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, TraceId), State),
            ];
            JobOutcome[] again =
            [
                JobOutcome.Retry(60, null, State),
                JobOutcome.Interrupted(0, State, TraceId),
                JobOutcome.Released(),
                JobOutcome.PendingConfirmation("[]", State),
            ];

            Assert.All(ending, outcome => Assert.Same(outcome, JobOutcomeRules.WhileStale(Item(), JobEnding.Returned, outcome, workLost: false, actionCommitted, TraceId)));
            Assert.All(again, outcome => Assert.Null(JobOutcomeRules.WhileStale(Item(), JobEnding.Returned, outcome, workLost: false, actionCommitted, TraceId)));
        }

        [Fact]
        public void While_the_registry_is_stale_a_job_whose_own_writes_are_lost_runs_again_unless_an_action_committed()
        {
            var succeeded = JobOutcome.Succeeded(State);
            var failed = JobOutcome.Failed(new JobOutcomeError("Acme.Closed", null, TraceId), State);
            var cancelled = JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, TraceId), State);
            var retry = JobOutcome.Retry(60, null, State);

            // --- No action committed: the marks rest on writes that are gone ---
            Assert.Null(Lose(succeeded, actionCommitted: false));
            Assert.Null(Lose(failed, actionCommitted: false));

            // --- A stop is recorded with what the handler wrote of it or not at all: the next claim records both ---
            Assert.Null(Lose(cancelled, actionCommitted: false));
            Assert.Null(Lose(cancelled, actionCommitted: true));

            // --- An action committed: a new run would repeat it, unless the handler itself asked for one ---
            Assert.Equal(Lost, Lose(succeeded, actionCommitted: true));
            Assert.Equal(failed, Lose(failed, actionCommitted: true));
            Assert.Null(Lose(retry, actionCommitted: true));

            // --- An ending that already says so keeps its code, whatever the item was marked ---
            var unknown = JobEnding.Of(DependencyUnavailableException.CommitUnknown("database", null), cancelled: false, hostStopping: false);
            Assert.Equal(Unknown, JobOutcomeRules.WhileStale(Item(), unknown, Unknown, workLost: true, actionCommitted: false, TraceId));

            static JobOutcome? Lose(JobOutcome decided, bool actionCommitted)
            {
                return JobOutcomeRules.WhileStale(Item(), JobEnding.Returned, decided, workLost: true, actionCommitted, TraceId);
            }
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void A_handler_the_stale_registry_itself_stopped_after_its_action_committed_does_not_run_again(bool workLost)
        {
            var refused = JobEnding.Of(new TenantUnavailableException(1, null, TenantProblemCodes.CatalogUnavailable, retryAfter: null), cancelled: false, hostStopping: false);
            var stopping = JobEnding.Of(refused.Exception, cancelled: false, hostStopping: true);
            var broken = JobEnding.Of(new TimeoutException(), cancelled: false, hostStopping: false);
            var retry = JobOutcome.Retry(60, new JobOutcomeError(JobErrorCodes.Internal, null, TraceId), State);

            Assert.Equal(Lost, JobOutcomeRules.WhileStale(Item(), refused, retry, workLost, actionCommitted: true, TraceId));
            Assert.Equal(Lost, JobOutcomeRules.WhileStale(Item(), stopping, JobOutcome.Interrupted(0, State, TraceId), workLost, actionCommitted: true, TraceId));

            // --- On its last attempt too, whose failure would otherwise not say that an action was saved ---
            var exhausted = JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.Internal, null, TraceId), State);
            Assert.Equal(Lost, JobOutcomeRules.WhileStale(Item(attempts: 5), refused, exhausted, workLost, actionCommitted: true, TraceId));

            // --- With no action committed, by the handler's own wish, or for a reason of its own, it does ---
            Assert.Null(JobOutcomeRules.WhileStale(Item(), refused, retry, workLost, actionCommitted: false, TraceId));
            Assert.Null(JobOutcomeRules.WhileStale(Item(mark: new JobItemMark(JobItemMarkKind.Retry, null, null, null)), refused, retry, workLost, actionCommitted: true, TraceId));
            Assert.Null(JobOutcomeRules.WhileStale(Item(), broken, retry, workLost, actionCommitted: true, TraceId));
        }

        [Theory]
        [InlineData(true)]
        [InlineData(false)]
        public void A_stop_the_stale_registry_kept_the_handler_from_recording_is_left_to_the_next_claim(bool actionCommitted)
        {
            var cancelled = JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, TraceId), State);
            JobItemFacts item = Item(reason: JobCancellationReason.CancelRequested);
            var refused = JobEnding.Of(new TenantUnavailableException(1, null, TenantProblemCodes.CatalogUnavailable, retryAfter: null), cancelled: true, hostStopping: false);

            Assert.Null(JobOutcomeRules.WhileStale(item, refused, cancelled, workLost: false, actionCommitted, TraceId));

            // --- One that returned with nothing to lose said all it had to ---
            Assert.Same(cancelled, JobOutcomeRules.WhileStale(item, JobEnding.Returned, cancelled, workLost: false, actionCommitted, TraceId));
        }

        [Theory]
        [InlineData(false, false)]
        [InlineData(true, false)]
        [InlineData(true, true)]
        public void An_action_that_committed_in_part_fails_the_job_with_its_code_and_results_rather_than_run_again(bool cancelled, bool hostStopping)
        {
            var partial = JobEnding.Of(HalfSent(), cancelled, hostStopping);

            // --- Every unmarked item fails, a cancelled one too; the marks stand ---
            IReadOnlyList<JobOutcome>? outcomes = JobOutcomeRules.Decide(
                [Item(observed: true), Item(), Item(reason: JobCancellationReason.CancelRequested), Item(mark: JobItemMark.Succeeded)],
                partial,
                Policy,
                TraceId,
                new Random(1));

            Assert.NotNull(outcomes);
            Assert.Equal([InPart, InPart, InPart, JobOutcome.Succeeded(State)], outcomes);
        }

        [Fact]
        public void A_partial_failure_outlives_the_completion_that_failed_to_record_it_whether_it_escaped_or_was_marked()
        {
            var escaped = JobEnding.Of(HalfSent(), cancelled: false, hostStopping: false);
            JobItemMark marked = new(JobItemMarkKind.Failed, null, new JobError("Acme.HalfSent"), InPart.ErrorArgumentsJson) { IsPartialFailure = true };
            var refused = JobEnding.OfRefused(JobEnding.Returned, new TimeoutException());

            // --- The guard failed ---
            Assert.Equal(InPart, JobOutcomeRules.AfterGuardFailure(Item(), escaped, TraceId));
            Assert.Equal(InPart, JobOutcomeRules.AfterGuardFailure(Item(mark: marked), JobEnding.Returned, TraceId));

            // --- The database refused the batch, or it could not be sent ---
            Assert.Same(escaped, JobEnding.OfRefused(escaped, new TimeoutException()));
            Assert.Equal(InPart, JobOutcomeRules.AfterFailedCompletion(Item(), escaped, Policy, TraceId, new Random(1)));
            Assert.Equal(InPart, JobOutcomeRules.AfterFailedCompletion(Item(mark: marked), refused, Policy, TraceId, new Random(1)));

            // --- An item keeps its own action's failure when another's ends the invocation ---
            Assert.Equal(InPart, JobOutcomeRules.AfterGuardFailure(Item(mark: marked), JobEnding.Of(new CommittedResultLostException(null), false, false), TraceId));
        }

        [Theory]
        [InlineData(0)]
        [InlineData(JobLimits.MaxInterruptions - 1)]
        public void A_guard_that_fails_after_a_stop_releases_an_item_nobody_ran_and_counts_no_interruption(int interruptions)
        {
            var stopped = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: true);
            var cancelled = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: false);

            // --- The handler never touched the item: another claim runs it, however often its runs were interrupted before ---
            Assert.Equal(JobOutcome.Released(), JobOutcomeRules.AfterGuardFailure(Item(interruptions: interruptions), stopped, TraceId));
            Assert.Equal(JobOutcome.Released(), JobOutcomeRules.AfterGuardFailure(Item(interruptions: interruptions), cancelled, TraceId));

            // --- One it reported on, one it marked, and one of an invocation that returned were run, so they are interrupted ---
            var interrupted = JobOutcome.Interrupted(interruptions, State, TraceId);
            Assert.Equal(interrupted, JobOutcomeRules.AfterGuardFailure(Item(observed: true, interruptions: interruptions), stopped, TraceId));
            Assert.Equal(interrupted, JobOutcomeRules.AfterGuardFailure(Item(observed: true, interruptions: interruptions), cancelled, TraceId));
            Assert.Equal(interrupted, JobOutcomeRules.AfterGuardFailure(Item(mark: JobItemMark.Succeeded, interruptions: interruptions), stopped, TraceId));
            Assert.Equal(interrupted, JobOutcomeRules.AfterGuardFailure(Item(interruptions: interruptions), JobEnding.Returned, TraceId));
        }

        [Theory]
        [InlineData(0)]
        [InlineData(JobLimits.MaxInterruptions - 1)]
        public void A_guard_that_fails_does_not_hide_a_requested_cancel(int interruptions)
        {
            var expected = JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, TraceId), State);
            var cancelled = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: false);

            Assert.Equal(expected, JobOutcomeRules.AfterGuardFailure(Item(reason: JobCancellationReason.CancelRequested, observed: true, interruptions: interruptions), cancelled, TraceId));
            Assert.Equal(expected, JobOutcomeRules.AfterGuardFailure(Item(reason: JobCancellationReason.CancelRequested, interruptions: interruptions), JobEnding.Returned, TraceId));

            // --- An action that committed is still not hidden by the cancel ---
            var lost = JobEnding.Of(new CommittedResultLostException(new InvalidOperationException()), cancelled: true, hostStopping: false);
            Assert.Equal(Lost, JobOutcomeRules.AfterGuardFailure(Item(reason: JobCancellationReason.CancelRequested, interruptions: interruptions), lost, TraceId));
        }

        [Fact]
        public void A_validation_failure_records_its_first_error_with_its_arguments()
        {
            ValidationException invalid = new(
            [
                new ValidationError(ValidationPath.Root.Property("Name"), "MaxLength", new Dictionary<string, object?> { ["maxLength"] = 50 }),
                new ValidationError(ValidationPath.Root, "Unique", new Dictionary<string, object?>()),
            ]);

            Assert.Equal(new JobOutcomeError("MaxLength", /*lang=json,strict*/ """{"maxLength":50}""", null), JobEnding.Invalid(invalid).Error);
        }

        [Fact]
        public void A_validation_code_too_long_for_the_job_table_records_the_internal_error_and_arguments_too_long_record_none()
        {
            Assert.Equal(new JobOutcomeError(JobErrorCodes.Internal, null, null), JobEnding.Invalid(Invalid(new string('X', JobLimits.MaxKeyLength + 1))).Error);

            ValidationException verbose = new([new ValidationError(ValidationPath.Root, "Acme.Verbose", new Dictionary<string, object?> { ["text"] = new string('x', 5_000) })]);
            Assert.Equal(new JobOutcomeError("Acme.Verbose", null, null), JobEnding.Invalid(verbose).Error);
        }

        // --- Rule 1: a lost lease ---

        [Fact]
        public void A_lost_lease_on_any_item_discards_every_outcome()
        {
            IReadOnlyList<JobOutcome>? outcomes = JobOutcomeRules.Decide(
                [Item(), Item(reason: JobCancellationReason.LeaseLost), Item(mark: JobItemMark.Succeeded)],
                JobEnding.Returned,
                Policy,
                TraceId,
                new Random(1));

            Assert.Null(outcomes);
        }

        // --- Rule 2: a mark stands ---

        [Fact]
        public void A_marked_item_keeps_its_mark_however_the_invocation_ended_and_whatever_its_cancel()
        {
            JobOutcome outcome = Decide(Item(mark: JobItemMark.Succeeded, reason: JobCancellationReason.CancelRequested), JobEnding.Unexpected(new InvalidOperationException()));

            Assert.Equal(JobOutcome.Succeeded(State), outcome);
        }

        [Fact]
        public void A_retry_mark_waits_the_delay_it_supplied_rounded_up_to_a_second_and_records_its_error_with_the_trace()
        {
            JobError error = new("Acme.Busy", new Dictionary<string, object?> { ["queue"] = "east" });
            JobItemMark mark = new(JobItemMarkKind.Retry, TimeSpan.FromSeconds(12.2), error, /*lang=json,strict*/ """{"queue":"east"}""");

            JobOutcome outcome = Decide(Item(mark: mark), JobEnding.Returned);

            Assert.Equal(JobOutcome.Retry(13, new JobOutcomeError("Acme.Busy", /*lang=json,strict*/ """{"queue":"east"}""", TraceId), State), outcome);
        }

        [Fact]
        public void A_retry_mark_without_a_delay_waits_the_handlers_backoff()
        {
            JobItemMark mark = new(JobItemMarkKind.Retry, null, null, null);

            // Third attempt: the ceiling is 30 × 2² = 120 seconds.
            int[] delays = [.. Enumerable.Range(0, 200).Select(seed => Decide(Item(attempts: 3, mark: mark), JobEnding.Returned, new Random(seed)).RetryAfterSeconds!.Value)];

            Assert.All(delays, static delay => Assert.InRange(delay, 0, 120));
            Assert.True(delays.Distinct().Count() > 10);
        }

        [Fact]
        public void A_failure_mark_records_its_error_with_the_trace()
        {
            JobItemMark mark = new(JobItemMarkKind.Failed, null, new JobError("Acme.Closed"), null);

            Assert.Equal(JobOutcome.Failed(new JobOutcomeError("Acme.Closed", null, TraceId), State), Decide(Item(mark: mark), JobEnding.Returned));
        }

        // --- Rule 3: a requested cancel ---

        [Fact]
        public void An_unmarked_item_whose_cancel_was_requested_is_cancelled_however_the_invocation_ended()
        {
            var cancelled = JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, TraceId), State);

            Assert.Equal(cancelled, Decide(Item(reason: JobCancellationReason.CancelRequested), JobEnding.Returned));
            Assert.Equal(cancelled, Decide(Item(reason: JobCancellationReason.CancelRequested), JobEnding.Unexpected(new InvalidOperationException())));
            Assert.Equal(cancelled, Decide(Item(reason: JobCancellationReason.CancelRequested, observed: true), JobEnding.Of(new OperationCanceledException(), true, false)));
        }

        [Fact]
        public void In_a_batch_one_cancelled_item_is_cancelled_while_the_others_follow_their_marks_and_the_end()
        {
            JobItemMark retry = new(JobItemMarkKind.Retry, TimeSpan.FromMinutes(1), null, null);

            IReadOnlyList<JobOutcome>? outcomes = JobOutcomeRules.Decide(
                [Item(), Item(reason: JobCancellationReason.CancelRequested), Item(mark: retry)],
                JobEnding.Returned,
                Policy,
                TraceId,
                new Random(1));

            Assert.NotNull(outcomes);
            Assert.Equal(
                [JobOutcomeKind.Succeeded, JobOutcomeKind.Cancelled, JobOutcomeKind.Retry],
                outcomes.Select(static outcome => outcome.Kind));
            Assert.Equal(60, outcomes[2].RetryAfterSeconds);
        }

        [Fact]
        public void A_stop_the_handler_leaves_to_the_next_claim_gets_that_claim_on_the_last_attempt_and_after_a_failed_completion()
        {
            JobItemMark mark = new(JobItemMarkKind.Retry, TimeSpan.Zero, null, null);
            JobItemFacts last = Item(attempts: 5, mark: mark, reason: JobCancellationReason.CancelRequested);
            var next = JobOutcome.Retry(0, null, State);

            Assert.Equal(next, Decide(last, JobEnding.Returned));
            Assert.Equal(next, JobOutcomeRules.AfterGuardFailure(last, JobEnding.Returned, TraceId));
            Assert.Equal(next, JobOutcomeRules.AfterFailedCompletion(last, JobEnding.Unexpected(new TimeoutException()), Policy, TraceId, new Random(1)));

            // --- One attempt more and no other: a handler that asks at every claim ends too ---
            Assert.Equal(JobOutcomeKind.Failed, Decide(last with { Attempts = 6 }, JobEnding.Returned).Kind);

            // --- With no stop to leave, the last attempt is the last ---
            Assert.Equal(JobOutcomeKind.Failed, Decide(last with { Reason = JobCancellationReason.None }, JobEnding.Returned).Kind);
        }

        // --- Rule 4: how the invocation ended ---

        [Fact]
        public void An_unmarked_item_of_a_handler_that_returned_succeeds_with_its_checkpoint()
        {
            Assert.Equal(JobOutcome.Succeeded(State), Decide(Item(), JobEnding.Returned));
        }

        [Fact]
        public void An_unmarked_item_of_a_handler_that_failed_or_was_refused_fails_with_the_error_and_the_trace()
        {
            var failed = JobEnding.Of(new JobFailedException(new JobError("Acme.Closed")), false, false);
            Assert.Equal(JobOutcome.Failed(new JobOutcomeError("Acme.Closed", null, TraceId), State), Decide(Item(), failed));

            Assert.Equal(JobOutcome.Failed(new JobOutcomeError("Unique", null, TraceId), State), Decide(Item(), JobEnding.Invalid(Invalid("Unique"))));
        }

        [Fact]
        public void Another_items_cancel_releases_an_item_the_handler_never_touched_and_retries_one_it_did_at_once()
        {
            var stopped = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: false);

            Assert.Equal(JobOutcome.Released(), Decide(Item(observed: false), stopped));
            Assert.Equal(JobOutcome.Retry(0, null, State), Decide(Item(observed: true), stopped));
        }

        [Fact]
        public void An_unexpected_exception_retries_the_item_after_the_backoff_with_the_internal_error_and_the_trace()
        {
            JobOutcome outcome = Decide(Item(attempts: 1), JobEnding.Unexpected(new InvalidOperationException("Boom.")), new Random(7));

            Assert.Equal(JobOutcomeKind.Retry, outcome.Kind);
            Assert.InRange(outcome.RetryAfterSeconds!.Value, 0, 30);
            Assert.Equal((JobErrorCodes.Internal, null, TraceId), (outcome.ErrorCode, outcome.ErrorArgumentsJson, outcome.ErrorTraceId));
            Assert.Equal(State, outcome.StateJson);
        }

        // --- Confirmations ---

        [Fact]
        public void An_unconfirmed_warning_leaves_the_item_waiting_with_the_warnings_it_raised()
        {
            ConfirmationRequest warning = new("Sales.Backdated", [4, 5], new Dictionary<string, object?> { ["days"] = 3 });

            JobOutcome outcome = Decide(Item(), JobEnding.Of(new ConfirmationRequiredException([warning]), false, false));

            Assert.Equal(JobOutcomeKind.PendingConfirmation, outcome.Kind);
            Assert.Equal(0, outcome.RetryAfterSeconds);
            Assert.Equal(/*lang=json,strict*/ """{"count":1,"items":[{"key":"Sales.Backdated","ids":[4,5],"arguments":{"days":3}}]}""", outcome.PendingConfirmationsJson);
            Assert.Null(outcome.ErrorCode);
        }

        [Fact]
        public void Warnings_of_more_than_sixteen_keys_fail_the_item_with_their_distinct_count()
        {
            ConfirmationRequest[] warnings = [.. Enumerable.Range(0, 17).Select(static index => new ConfirmationRequest($"Acme.Warning{index}", [1], new Dictionary<string, object?>()))];

            JobOutcome outcome = Decide(Item(), JobEnding.Of(new ConfirmationRequiredException([.. warnings, warnings[0]]), false, false));

            Assert.Equal(JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.TooManyConfirmations, /*lang=json,strict*/ """{"count":17}""", TraceId), State), outcome);
        }

        [Fact]
        public void Warnings_whose_keys_with_the_confirmed_ones_pass_two_thousand_characters_fail_the_item()
        {
            ConfirmationRequest warning = new("Acme." + new string('w', 59), [1], new Dictionary<string, object?>());
            string confirmed = string.Join(',', Enumerable.Range(0, 29).Select(static index => $"Acme.Confirmed{index:D2}" + new string('c', 50)));

            JobOutcome outcome = Decide(Item(confirmedKeys: confirmed), JobEnding.Of(new ConfirmationRequiredException([warning]), false, false));

            Assert.Equal(JobOutcomeKind.Failed, outcome.Kind);
            Assert.Equal(JobErrorCodes.TooManyConfirmations, outcome.ErrorCode);
        }

        // --- The last allowed attempt ---

        [Fact]
        public void A_retry_at_the_last_allowed_attempt_fails_with_its_own_error_or_as_exhausted()
        {
            JobOutcome threw = Decide(Item(attempts: 5), JobEnding.Unexpected(new InvalidOperationException()));
            Assert.Equal(JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.Internal, null, TraceId), State), threw);

            JobItemMark bare = new(JobItemMarkKind.Retry, null, null, null);
            Assert.Equal(JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.AttemptsExhausted, null, TraceId), State), Decide(Item(attempts: 5, mark: bare), JobEnding.Returned));

            // One attempt earlier, the retry stands.
            Assert.Equal(JobOutcomeKind.Retry, Decide(Item(attempts: 4, mark: bare), JobEnding.Returned).Kind);
        }

        [Fact]
        public void A_release_is_never_exhausted_since_it_gives_its_attempt_back()
        {
            var stopped = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: false);

            Assert.Equal(JobOutcome.Released(), Decide(Item(attempts: 9), stopped));
        }

        // --- After a failed completion and after a failed guard ---

        [Fact]
        public void After_a_failed_completion_the_marks_are_discarded_with_the_work_and_each_item_follows_the_failure()
        {
            var invalid = JobEnding.Invalid(Invalid("Fk.NotFound"));
            var cancelled = JobOutcome.Cancelled(new JobOutcomeError(JobErrorCodes.Cancelled, null, TraceId), State);

            Assert.Equal(JobOutcome.Failed(new JobOutcomeError("Fk.NotFound", null, TraceId), State), JobOutcomeRules.AfterFailedCompletion(Item(mark: JobItemMark.Succeeded), invalid, Policy, TraceId, new Random(1)));
            Assert.Equal(cancelled, JobOutcomeRules.AfterFailedCompletion(Item(reason: JobCancellationReason.CancelRequested), invalid, Policy, TraceId, new Random(1)));

            JobOutcome internalError = JobOutcomeRules.AfterFailedCompletion(Item(), JobEnding.Unexpected(new InvalidOperationException()), Policy, TraceId, new Random(1));
            Assert.Equal((JobOutcomeKind.Retry, JobErrorCodes.Internal), (internalError.Kind, internalError.ErrorCode));
        }

        [Fact]
        public void A_batch_that_could_not_be_sent_after_the_handler_threw_maps_each_item_by_what_it_threw()
        {
            InvalidOperationException unfit = new("The batch could not be composed.");

            // --- The stop: an untouched item is released and an observed one is interrupted ---
            var stop = JobEnding.OfUnsent(JobEnding.Of(new OperationCanceledException(), cancelled: false, hostStopping: true), unfit);
            Assert.Equal(JobOutcome.Released(), JobOutcomeRules.AfterFailedCompletion(Item(), stop, Policy, TraceId, new Random(1)));
            Assert.Equal(JobOutcome.Interrupted(0, State, TraceId), JobOutcomeRules.AfterFailedCompletion(Item(observed: true), stop, Policy, TraceId, new Random(1)));

            // --- The handler's own error fails the item with it, its mark discarded with the work ---
            var failed = JobEnding.OfUnsent(JobEnding.Of(new JobFailedException(new JobError("Acme.Closed")), cancelled: false, hostStopping: false), unfit);
            Assert.Equal(
                JobOutcome.Failed(new JobOutcomeError("Acme.Closed", null, TraceId), State),
                JobOutcomeRules.AfterFailedCompletion(Item(mark: JobItemMark.Succeeded), failed, Policy, TraceId, new Random(1)));

            // --- A validation fails it with its first error; anything else retries with the internal error ---
            var invalid = JobEnding.OfUnsent(JobEnding.Of(Invalid("Acme.Negative"), cancelled: false, hostStopping: false), unfit);
            Assert.Equal(JobOutcome.Failed(new JobOutcomeError("Acme.Negative", null, TraceId), State), JobOutcomeRules.AfterFailedCompletion(Item(), invalid, Policy, TraceId, new Random(1)));
            var threw = JobEnding.OfUnsent(JobEnding.Of(new FormatException(), cancelled: false, hostStopping: false), unfit);
            _ = Assert.IsType<FormatException>(threw.Exception);
            Assert.Equal(JobErrorCodes.Internal, JobOutcomeRules.AfterFailedCompletion(Item(), threw, Policy, TraceId, new Random(1)).ErrorCode);
        }

        [Fact]
        public void A_batch_that_could_not_be_sent_after_the_handler_returned_maps_each_item_by_what_left_it_unfit()
        {
            var unfit = JobEnding.OfUnsent(JobEnding.Returned, new InvalidOperationException("The batch could not be composed."));
            JobOutcome retried = JobOutcomeRules.AfterFailedCompletion(Item(mark: JobItemMark.Succeeded), unfit, Policy, TraceId, new Random(1));
            Assert.Equal((JobOutcomeKind.Retry, JobErrorCodes.Internal), (retried.Kind, retried.ErrorCode));

            var refused = JobEnding.OfUnsent(JobEnding.Returned, Invalid("Fk.NotFound"));
            Assert.Equal(JobOutcome.Failed(new JobOutcomeError("Fk.NotFound", null, TraceId), State), JobOutcomeRules.AfterFailedCompletion(Item(), refused, Policy, TraceId, new Random(1)));
        }

        // --- Interruptions ---

        [Theory]
        [InlineData(1)]
        [InlineData(5)]
        [InlineData(6)]
        public void A_failed_guard_and_a_host_stop_interrupt_the_job_whatever_attempt_it_is_on(int attempts)
        {
            var stopped = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: true);
            var interrupted = JobOutcome.Interrupted(0, State, TraceId);

            // --- Back at once with its checkpoint and no error, the attempt given back ---
            Assert.Equal((JobOutcomeKind.Interrupted, JobStatus.Pending, 0, null, State), (interrupted.Kind, interrupted.Status, interrupted.RetryAfterSeconds, interrupted.ErrorCode, interrupted.StateJson));
            Assert.True(interrupted.RunsAgainNow);
            Assert.True(interrupted.CountsInterruption);

            Assert.Equal(interrupted, JobOutcomeRules.AfterGuardFailure(Item(attempts, mark: JobItemMark.Succeeded), JobEnding.Returned, TraceId));
            Assert.Equal(interrupted, JobOutcomeRules.AfterGuardFailure(Item(attempts), JobEnding.Returned, TraceId));
            Assert.Equal(interrupted, Decide(Item(attempts, observed: true), stopped));
        }

        [Fact]
        public void An_item_the_handler_never_touched_is_released_by_a_host_stop_and_counts_no_interruption()
        {
            var stopped = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: true);

            JobOutcome released = Decide(Item(interruptions: JobLimits.MaxInterruptions - 1), stopped);

            Assert.Equal(JobOutcome.Released(), released);
            Assert.False(released.CountsInterruption);
        }

        [Fact]
        public void The_interruption_that_reaches_the_platforms_limit_fails_the_job_and_the_one_before_it_does_not()
        {
            var stopped = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: true);
            JobOutcomeError error = new(JobErrorCodes.InterruptionsExhausted, null, TraceId);

            Assert.Equal(20, JobLimits.MaxInterruptions);
            JobOutcome[] outcomes =
            [
                Decide(Item(interruptions: 19, observed: true), stopped),
                JobOutcomeRules.AfterGuardFailure(Item(interruptions: 19), JobEnding.Returned, TraceId),
            ];
            Assert.All(outcomes, outcome =>
            {
                Assert.Equal((JobOutcomeKind.Failed, error.Code, TraceId, State), (outcome.Kind, outcome.ErrorCode, outcome.ErrorTraceId, outcome.StateJson));
                Assert.True(outcome.CountsInterruption);
            });
            Assert.Equal(JobOutcomeKind.Interrupted, Decide(Item(interruptions: 18, observed: true), stopped).Kind);
            Assert.Equal(JobOutcomeKind.Interrupted, JobOutcomeRules.AfterGuardFailure(Item(interruptions: 18), JobEnding.Returned, TraceId).Kind);

            // --- The two limits are apart: interruptions never exhaust the attempts, nor a failure the interruptions ---
            JobOutcome threw = Decide(Item(attempts: 1, interruptions: 19), JobEnding.Unexpected(new InvalidOperationException()));
            Assert.Equal((JobOutcomeKind.Retry, false), (threw.Kind, threw.CountsInterruption));
        }

        [Fact]
        public void An_item_stopped_by_another_items_cancel_still_spends_its_attempt()
        {
            var cancelled = JobEnding.Of(new OperationCanceledException(), cancelled: true, hostStopping: false);

            Assert.Equal(JobOutcome.Retry(0, null, State), Decide(Item(attempts: 4, observed: true), cancelled));
            Assert.Equal(
                JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.AttemptsExhausted, null, TraceId), State),
                Decide(Item(attempts: 5, observed: true), cancelled));
        }

        [Fact]
        public void The_retry_policy_is_the_handlers_attribute()
        {
            JobHandlerAttribute options = new("acme.ship") { MaxAttempts = 3, RetryBaseSeconds = 10, RetryMaxSeconds = 90 };

            Assert.Equal(new JobRetryPolicy(3, 10, 90), JobRetryPolicy.Of(options));
        }

        /// <summary>The outcome of an item whose write may have committed.</summary>
        private static JobOutcome Unknown => JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.CommitUnknown, null, TraceId), State);

        /// <summary>The outcome of an item whose action committed and lost its result.</summary>
        private static JobOutcome Lost => JobOutcome.Failed(new JobOutcomeError(JobErrorCodes.CommittedResultLost, null, TraceId), State);

        /// <summary>The outcome of an item whose action threw <see cref="HalfSent" />.</summary>
        private static JobOutcome InPart => JobOutcome.Failed(
            new JobOutcomeError("Acme.HalfSent", /*lang=json,strict*/ """{"count":2,"failed":["6","7"],"results":["sent 5"]}""", TraceId), State);

        /// <summary>What an action that finished one row of three throws.</summary>
        /// <returns>The exception.</returns>
        private static PartialFailureException HalfSent()
        {
            return new PartialFailureException("Acme.HalfSent", (string[])["sent 5"], ["6", "7"]);
        }

        /// <summary>Decides one item's outcome under the test policy and trace.</summary>
        /// <param name="item">The item.</param>
        /// <param name="ending">How the invocation ended.</param>
        /// <param name="random">The jitter's source; a fixed seed when null.</param>
        /// <returns>The outcome.</returns>
        private static JobOutcome Decide(JobItemFacts item, JobEnding ending, Random? random = null)
        {
            return JobOutcomeRules.Decide(item, ending, Policy, TraceId, random ?? new Random(1));
        }

        /// <summary>An item's facts, on its first attempt with a checkpoint, unmarked, uncancelled and untouched by default.</summary>
        /// <param name="attempts">The attempts, this one included.</param>
        /// <param name="mark">The handler's mark.</param>
        /// <param name="reason">Why its token was cancelled.</param>
        /// <param name="observed">Whether the handler reported on it.</param>
        /// <param name="confirmedKeys">The keys the job carries as confirmed.</param>
        /// <param name="interruptions">The interruptions the job counted before.</param>
        /// <returns>The facts.</returns>
        private static JobItemFacts Item(
            int attempts = 1, JobItemMark? mark = null, JobCancellationReason reason = JobCancellationReason.None, bool observed = false, string? confirmedKeys = null, int interruptions = 0)
        {
            return new JobItemFacts(attempts, interruptions, confirmedKeys, reason, mark, observed, State);
        }

        /// <summary>A validation failure of root errors with the codes given and no arguments.</summary>
        /// <param name="codes">The codes.</param>
        /// <returns>The failure.</returns>
        private static ValidationException Invalid(params string[] codes)
        {
            return new ValidationException([.. codes.Select(static code => new ValidationError(ValidationPath.Root, code, new Dictionary<string, object?>()))]);
        }
    }
}
