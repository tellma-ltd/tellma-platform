# PC-FB73: two gaps in background jobs (PC-F405, PC-F406; #149)

## Implementer notes

### PC-F405: a job that ends during a catalog outage says so

Beyond `MaxStaleness` the registry refuses every scope and connection, so a completion could not be sent, the lease
lapsed and the next claim ran the job, and its action, again. Now `JobRunner` answers that one refusal
(`catalog-unavailable`) through `StaleLeaseRenewal.CompleteAsync`: the completion statement alone, on a connection of
its own to the last-known entry, under the held token. The door is the renewal's: `FindForLeaseRenewal`, so the same
grace, the same location check, and a suspension, a move or a tenant this instance wrote still wins.

`JobOutcomeRules.WhileStale` says what may be recorded:

- **Nothing of the handler is lost with the completion:** the decided outcome, when it ends the job (succeeded, failed,
  cancelled). A retry, an interruption, a release and a wait for confirmation record nothing; the lease lapses.
- **The handler composed statements or enlisted writes onto the completion:** they are business writes, so they are
  lost, and "finished" would be false. The job runs again, unless an action committed while the handler ran. Then it
  fails with `Jobs.CommittedResultLost`, whose text already says that an action was saved, that the job may not have
  done its work, and to check first. A requested cancel is recorded, or left to the next claim when work was lost.
- An ending that says an action committed (lost result, partial failure, unknown commit) keeps its code.

`WriteFrames.ActionCommitted` is the new note of a commit in the job's scope: set by an entity action that changes data
and by an API action's frame, never by a plain save or a batch the handler sends itself. An import's chunks therefore
do not set it, and a stopped import still resumes from its checkpoint.

A fresh completion and a system completion that the outage refuses take the same way, for the outcomes that end a job.
Rows no handler ran have no lease on record and wait for the next claim, as before.

### PC-F406: a write that may have committed is not retried

`JobEnding.Of` maps `commit-unknown` to a failure with the new code `Jobs.CommitUnknown` (English and Arabic), ahead of
the host's stop, which would have run it again. It follows the rule of a lost result: it outlives a failed guard, a
refused completion and a cancel. `HasCommitted` is now `MayHaveCommitted`.

A background import and the file retention go on instead (Review 1 changed how; see the responses).

### Deviations

1. The outage's record carries no notice and no `job.changed`: the ruling lets the one statement through. A person who
   waits for the job sees its end when the list is next read.
2. A success notice the handler asked for (`NotifyOnSuccess`) is lost the same way; the job is not run again for it.
3. The test fixture's connection provider ignored the outage, so an open scope went on writing. It now refuses, as the
   real one does.

### Checks

- Core unit tests of Jobs, Tenancy, Localization and Crud: 2,841 pass, 1 skipped. Abstractions: 1,094 pass.
- Against SQL Server in a container: the whole Jobs namespace once (238), then `JobRunLockingTests` and
  `JobRunSnapshotTests` again on the final code (79 each); `ExcelBackgroundTests` (44).
- Seen failing without the fix: with the stale completion switched off, both cases of the partial failure and the two of
  the ended job that record something; with the unknown commit unmapped, its test; with the import's rule off, the import
  test's new case. The two cases that record nothing pass either way, as they should.
- Not run: the rest of the integration tests, and the browser suites (no client change).

### Examine hardest

- Can `WhileStale` record "succeeded" for a job whose work did not happen? `CarriesWork` counts the statements on the
  batch before and after the handler.
- A completion of some of a lease's rows: the statement joins the rows it is given, so the others keep the token and lapse.
- Is there a way for a job that committed an action to be run again within the grace that is still open?

## Spec sentences to change

None left: this commit edits 0011 §3.4 and 0020 §2.1, §3.4, §5.2, §5.6 and §15 itself, since the issue asks for it and the
coordinator may edit the specs. Please review them with the code.

## Review 1

### Findings

Reviewed by reading only; nothing was run. One blocking, three major, six minor.

**R1-1 (blocking). The import's exception rests on a false claim, and its retry can save committed rows twice.**
`src/core/Tellma.Core/Excel/ImportJobHandler.cs:236-242`; the same claim in 0020 §3.4 rule 3 (lines 512-515), `README.md:3220-3223` and the notes.

- "Only a chunk that inserts nothing can end this way" is not so. `DataExecutor.ProbeOnceAsync` answers `CommitVerdict.Unknown` whenever the probe itself fails, and `RunAsync` then throws `DataAccessAmbiguousException(Unknown)`, inserts or not. 0012 §6.5 says so under "The probe's own failures". The probe gives up after 3 re-runs with waits of about 50, 200 and 800 ms, or at once on a final failure, so a database failover of a few seconds is enough.
- Failure: chunk 2 or later inserts rows and commits with its checkpoint, the response is lost, and the probe fails. The append's `OnCommitted` never ran, so `item.StateJson` is still the checkpoint before that chunk. The handler turns the error into a retry; the database is back; the completion writes `Retry` with that older state, and `JobStatements.Complete` stores it over the newer one (`COALESCE([o].[StateJson], [j].[StateJson])`, `JobStatements.cs:403`). The next attempt inserts the chunk again: duplicates where no unique key stops it, otherwise a failed import that blames its own rows.
- "Saving its rows again stores the same values" is not safe for an update-only chunk either. A file exported for import carries sheet stamps (`ImportParser.cs:87`), and a row with a sheet stamp is not retryable (`ExcelImports.cs:450`). The committed chunk moved the stamps, so the second save fails the import with `Excel.Import.ConcurrencyConflict`, says that someone changed the rows, and leaves the chunk out of `CommittedRowRanges`.
- Only the first chunk is safe, because its in-memory state is null and the stored one is kept.
- The retry with the older state is older than this batch, but the ruling (D-614 c) exempts the import because "it goes on safely", and it does not.
- The new test case cannot see this: it throws from `Validating`, before anything is sent, so no checkpoint is ever ahead of memory.

Fix: never write the in-memory state after an unknown commit. Either record that retry with a null `StateJson`, which the statement's `COALESCE` turns into "keep what is stored", or read the stored checkpoint back under the lease before the attempt ends. Correct the three texts. Test with a second chunk that commits and then answers `CommitUnknown` (for example from a wrapper around the runner), once with inserts and once with sheet stamps, and assert that no row is saved twice.

**R1-2 (major). A handler that the outage itself makes throw, after its action committed, still runs the action again.**
`src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:178-198`; `JobRunner.cs:697-706`.

- `WhileStale` consults `actionCommitted` only for a decided `Succeeded` or `Failed`. An unmarked item of a handler that threw is decided `Retry`, so it answers null, with work lost or not.
- Failure: the handler runs an action, which commits; the bound passes; its next database call (a second action, a read, a checkpoint) is refused with `catalog-unavailable` and escapes. The ending is `Threw`, the outcome `Retry`, nothing is recorded, the lease lapses, and the action runs twice. A handler touches the database again more often than it returns right after its last action, so this is the likelier form of the issue's case 1. D-614 (a) says "the job runs again, unless an action committed while it ran: then it fails with `Jobs.CommittedResultLost`".
- The comment "unless the handler itself asked for one" describes a `Retry` mark, not a throw. The unit tests pin the null for both, and 0020 §5.2 names only items that succeeded or failed, so the case is not stated anywhere.

Fix: when an action committed and the item is unmarked, and the ending's exception is the registry's own refusal, record `Jobs.CommittedResultLost`. An explicit `Retry` mark can keep running again, and so can a throw for the handler's own reasons, which 0020 §3.6 already covers. State it in §5.2, and add an integration case: act, set `CatalogUnavailable`, then make a second call.

**R1-3 (major). A requested cancel is recorded though the handler's record of the stop is lost.**
`src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:191-193`.

- Failure: a user cancels a background import after some chunks committed. `StopAsync` enlists the Import row's outcome (`Stopped`, the counts, the committed row ranges) on the completion batch. The outage refuses the batch; `WhileStale` records `Cancelled` alone. The Import row keeps a null `ResultJson` for good, so nothing says that rows were saved. 0019 §12.6 requires that outcome and lists the only cases with a null one; this is not among them.
- Leaving the lease to lapse is safe here and gives the right result. With `CancelRequestedAt` set, the next claim runs a `CommitsInSteps` handler only to record its stop (`JobRunner.cs:306-317`, 0020 §5.1) and completes any other row as `Cancelled` without running it. No action is repeated either way.
- D-614 (a) does not make an exception for a cancel; the notes add it.

Fix: with work lost, answer null for a decided `Cancelled`. Change §5.2 and the unit test, and add an import case.

**R1-4 (major). An unknown commit is no longer logged, and the public text says it is.**
`src/core/Tellma.Core/Jobs/JobRunner.cs:560-568`; `src/core/Tellma.Core.Abstractions/Jobs/JobErrorCodes.cs:52-56`.

- The runner logs what the handler threw only for `JobEndingKind.Threw` and for a `PartialFailureException`. `CommitUnknown` is now a `Failed` ending, so its exception is dropped. Before this batch `JobHandlerFailed` logged it. Unlike a lost result, which `CrudLog.CommittedResultLost` logs, nothing below logs it: for an update-only batch the executor only counts a metric.
- An administrator told to "check the records" has a trace id that finds no exception, though the doc says "its trace id finds the logged exception".

Fix: log it at Error, with an event of its own or a reworded one (`JobHandlerFailed` says the jobs retry), and assert the record in `A_job_whose_write_may_have_committed_fails_at_once_and_is_not_retried`. Add the event to 0020's list of log events.

**R1-5 (minor). The file retention now fails on an unknown commit that is harmless to repeat.**
`src/core/Tellma.Core/Jobs/FileRetentionHandler.cs:89-107`, through `FileRetentionPages.DeleteAsync`.

- It deletes through the stacks' `DeleteByIdsAsync`. A delete can never be probed, so a connection lost at its commit always answers `commit-unknown`. The job used to be retried. Now it ends at once, the tables after that page wait for the next day's run, and the administrators are told to check records that no one needs to check. Every page is read afresh, so a repeat is safe.
- It is the only other platform handler I found that can let a `commit-unknown` escape. Exports turn a staging failure into a plain "unavailable" (`BlobStager.cs:354-359`), and the notification, outbox, job-retention and blob handlers send batches of their own (see R1-7).

Fix: treat it like a page to read again, or rethrow it as unavailable, and name it in §3.4 beside the import.

**R1-6 (minor). The fresh completion's stale path ignores a committed action.**
`src/core/Tellma.Core/Jobs/JobRunner.cs:792-805`.

- `RefusedAsync` keeps only outcomes that end a job. When the composed batch failed for another reason first (a failed guard, a lost connection) and the registry passes its bound before the fresh batch, the items are already `Interrupted` or `Retry`, so nothing is recorded, though an action committed. 0020 §5.6 now says the fresh batch takes "the path of §5.2", whose rule is that such a job does not run again.
- The window is narrow, and without the outage those items would run again too.

Fix: pass the original outcomes, facts and the action's note to the fresh path and use `WhileStale` there, or limit the sentence in §5.6 to what the code does.

**R1-7 (minor). A write the handler sends on its own batch is still retried when its commit is unknown, or even proven.**
`src/core/Tellma.Core/Jobs/JobEnding.cs:78-91`.

- Only the translated `DependencyUnavailableException` is mapped. A handler that uses `ITenantDatabase` or `IGuardedBatchRunner` directly gets the public `DataAccessAmbiguousException`, which falls to `Threw` and is retried, with the verdict `Committed` as well. D-614 speaks of "a job whose write may have committed", and the summary of `Jobs.CommitUnknown` of "a write the handler ran".
- Mapping it for every handler would stop the platform's own maintenance jobs from retrying safely, so the present rule may be right, but no text says so.

Fix: say in the code's remarks and in §3.4 that a handler's own batch is its own to judge, or map it and exempt the idempotent handlers.

**R1-8 (minor). The stale completion gets one try when its own response is lost.**
`src/core/Tellma.Core/Jobs/JobRunner.cs:836-846`; `StaleLeaseRenewal.cs:87-101`.

- The batch writes, is not idempotent and has no probe, so a connection lost after the send is `Unknown` at once and the job is left to lapse. If it did not commit, the action runs again, within the grace and with the lease still held. The network trouble behind a catalog outage makes this likelier than usual.
- The fence makes a second send safe: the row is either still leased under the token, or it answers `Job.LeaseLost`, which after an unknown first try means that it was recorded or taken over.

Fix: send it once more after an unknown outcome.

**R1-9 (minor). Most of `ActionCommitted` has no test, and an API action that commits its own batch is not noted.**
`src/core/Tellma.Core/Crud/Enlistment/OpenWriteFrame.Persist.cs:182-185`; `Crud/Actions/ActionRun.Persist.cs:106,140,151-157`.

- No test names `ActionCommitted`. The integration theory covers an entity action's ordinary commit alone. Removing the note of an API action's frame, or of a proven commit, fails nothing; nor does noting a plain save or an import's chunk, which the notes promise never happens.
- An API action that sends its own persist through the guarded runner instead of the frame, as `AssignmentService.SeenAsync` does, commits without the note. 0020 §5.2 says "an action that changes data committed", without that limit.

Fix: unit tests of the flag for an entity action, a proven commit, an API action's frame, an action that changes no data, a save and a delete; and state the limit in §5.2.

**R1-10 (minor). 0020's list of log events lacks the new one.**
`docs/specs/0020-background-jobs-and-scheduler.md:1670-1679` does not name `JobsCompletedOnStaleCatalog`. `JobLeasesRenewedOnStaleCatalog` was already missing. Fix: add both.

**Checked, no finding.**
- `CarriesWork`: the count is taken after the worker's own statements and before the handler runs; enlisted groups count through `AppendedToCompletion`; a recording batch cannot reach the completion batch unseen; a broken completion never reaches `WhileStale` with a success.
- The administrators' read catches every failure, so it cannot refuse a completion. The inactive-user path ends its jobs with a final outcome.
- What the stale route may write: the withheld, suspended and moved cases, the grace's end, the token's fence, the row count of a partial lease and the refusal of a requeueing outcome all hold.
- `WriteFrames` is scoped, and each partition opens its own scope.
- The fixture: `Get` refuses only while `CatalogUnavailable` is set, which the job suites alone set; the state and location cases behave as before.
- 0011 §3.4 agrees with the code.

### Responses

All ten applied.

- **R1-1:** the import no longer writes its own checkpoint after an unknown commit. It clears it, so the completion keeps
  the stored one, which moved exactly when the rows did. A cancel requested meanwhile makes the retry due at once, and the
  next claim records the stop from the stored checkpoint. Looking for the same fault elsewhere found an older one: a chunk
  whose commit only the probe proved never made its checkpoint current (`Progress.Append` registered `OnCommitted` alone),
  so a later failure of the same run wrote the older one back. `Append` now registers both. Tests drop the response of a
  chunk that did commit, with inserts, with sheet stamps, under a cancel, and proven.
- **R1-2:** an unmarked item whose handler the registry's own refusal stopped, after an action committed, fails with
  `Jobs.CommittedResultLost`, with or without lost work.
- **R1-3:** with work lost, a decided cancel records nothing; the next claim records both.
- **R1-4:** `JobWriteUnconfirmed` (`Error`) logs what the write threw.
- **R1-5:** the file retention turns an unknown commit into an ordinary failure.
- **R1-6:** 0020 §5.6 now says what the fresh batch records there.
- **R1-7:** `JobEnding`, the code's remarks, 0020 §3.4 and the README say that a handler's own batch is its own to judge.
- **R1-8:** the stale completion is sent once more after an ambiguous outcome.
- **R1-9:** unit tests of the note for an entity action, a delete, an API action's frame, a proven and an unknown commit;
  §5.2 states the limit.
- **R1-10:** both events are in the list, with the new one.

Seen failing without the fix: with the import's cleared checkpoint and the proven registration switched off, six of the
twelve new cases. The sixth, a chunk of updates, first armed the wrong chunk and passed either way; it now checks the checkpoint.

## Review 2

### Findings

Reviewed by reading only; nothing was run. No blocking, two major, four minor. R1-1 is closed for the import: no path left
saves one of its rows twice or leaves one out.

**R2-1 (major). A stop is still recorded without its outcome when the outage refuses the stop's own write.**
`src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:197-200`; `src/core/Tellma.Core/Excel/ImportJobHandler.cs:171,250`.

- R1-3's fix covers a stop whose record reached the completion batch (`workLost`). The likelier order is that the outage comes first: `StopAsync` enlists the Import row, and `host.PersistAsync` runs a validation round (0019 line 218), which needs a connection.
- Failure: a cancel is requested while a long chunk runs. The staleness bound passes. The chunk commits. The loop calls `StopAsync`, its round is refused with `catalog-unavailable`, and the exception escapes (the second `StopAsync`, in the catch, fails too). Nothing was appended, so `AppendedToCompletion` is false and `workLost` is false. The item is unmarked and its cancel was requested, so the decided outcome is `Cancelled`, and `WhileStale` records it alone. The Import row keeps a null `ResultJson` for good although chunks were saved.
- This is worse than before the batch: then the completion was refused, the lease lapsed, and the next claim recorded the stop from the checkpoint.
- No test covers it. The integration case composes its note before the outage, and the unit theory pins `Cancelled` as recorded when nothing is lost.

Fix: answer null for a decided `Cancelled` unless the handler returned (`ending.Kind == Returned`) with nothing lost; or never record a stop on this route, since the next claim always does and repeats no action. Change §5.2's first bullet and the README, and add an import case: cancel in a chunk, then `CatalogUnavailable` before the stop.

**R2-2 (major). Every other handler that checkpoints through `Append` still has R1-1's fault, and the new public text sends it there.**
`src/core/Tellma.Core/Jobs/JobRunner.cs:571-572`; `src/core/Tellma.Core/Jobs/JobItemProgress.cs:164-198`; `src/core/Tellma.Core.Abstractions/Jobs/JobErrorCodes.cs:57-65`.

- 0020 §3.6 calls a handler correct when it checkpoints with `Append` inside its own transaction and resumes from it. After an unknown commit that is not so: the item keeps the checkpoint from before the chunk, and the completion writes it over the newer stored one (`COALESCE([o].[StateJson], [j].[StateJson])`).
- Failure, by default: a distribution's handler saves chunk 2 through a stack with `OnPersist` and `Append`. It commits, and the response is lost. The job fails with `Jobs.CommitUnknown` and the checkpoint of chunk 1. An administrator checks the records and presses Retry, as the text asks; the job resumes after chunk 1 and saves chunk 2 twice.
- Failure, by our advice: the remark says that a handler whose repeat is harmless may turn the error into an ordinary failure. A checkpointing handler looks like exactly that, and it is then retried from the old checkpoint without anyone checking.
- Such a handler cannot do what the import does: `JobItem.StateJson` has an internal setter, and nothing public reads the stored checkpoint back.
- A batch the handler sends itself has the fault for a proven commit too. `RunProvenCommitCallbacks` is on an internal interface, and only the pipelines call it. The new test `A_checkpoint_whose_commit_only_the_probe_proved_is_the_items_and_the_completion_keeps_it` passes because it calls that method itself, which no handler can.
- No platform handler but the import uses `Append` today, so nothing shipped is affected. The contract is public.

Fix: make it a rule of `Append`, not of the import. Note on the slot that an appended checkpoint is unsettled; settle it in `Commit`, or when a later `Report` gives a checkpoint. While it is unsettled, build the item's facts with a null `StateJson`, so the statement keeps what is stored. After a rollback the stored one is the right one too. The import then needs no line of its own. Test with a handler of the fixture: a chunk that commits and answers `CommitUnknown`, then the administrator's retry. State it in 0020 §3.3 and §5.4.

**R2-3 (minor). The stop after an unknown commit can be lost.**
`src/core/Tellma.Core/Excel/ImportJobHandler.cs:229-244`; `src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:98,117-129,150-153`.

- **Last attempt:** the mark is a retry, so on the third attempt `Exhausted` turns it into `Failed` with `Jobs.AttemptsExhausted`. The person who asked for the stop gets a failure notice, the Import row says nothing of the saved rows, and an administrator's Retry clears the cancel and resumes the import.
- **The completion's guard fails** (permissions or settings moved during the run), or the batch is refused: `AfterGuardFailure` and `AfterFailedCompletion` ignore the mark and record `Cancelled` alone.
- **The cancel arrives between the catch and the outcome rules:** the item is unmarked, so it is `Cancelled` alone. The window is very short.
- 0020 §3.4 says without a condition that "the retry is due at once and only records the stop". A second cancel and the retention are safe: the row stays `Pending` and flagged, and the claim reads the flag before the attempts.

Fix: do not exhaust a retry whose cancel was requested, since the next claim runs no work whatever its attempt count. In the two failure rules, keep a marked retry of a cancelled item as a retry with no delay. Test the last attempt.

**R2-4 (minor). On the last allowed attempt, a handler the outage stopped after its action records `Jobs.Internal`.**
`src/core/Tellma.Core/Jobs/JobOutcomeRules.cs:191`.

- The rule asks for `!decided.EndsJob`. When the attempts are used up, `Exhausted` has already made the retry a failure, so the first test is false and the decided `Jobs.Internal` ("An unexpected error occurred while running the job.") is recorded. Nothing tells the reader that an action was saved, and Retry repeats it. A handler with `MaxAttempts = 1`, the natural choice for an action that must not repeat, always lands here.
- 0020 §5.2's third bullet and the README say `Jobs.CommittedResultLost` without this limit. The unit test passes only a retry and an interruption.

Fix: test `decided.Kind != JobOutcomeKind.Cancelled` instead, and add the exhausted case to the unit test. Say in §5.2 what a requested cancel does there.

**R2-5 (minor). Two public texts for handler authors are wrong after the change.**

- `src/core/Tellma.Core.Abstractions/Jobs/JobItem.cs:18-28`: the remarks list how an unmarked item ends. They leave out the unknown commit, so by them it falls under "any other exception retries it"; and a cancelled item ends cancelled "unless an action is known to have committed", which now also covers one that may have.
- `src/core/Tellma.Core.Abstractions/Jobs/JobErrorCodes.cs:52-61`: "its trace id finds the logged exception" holds only when the exception escapes. The same remark tells a batch handler to catch it and mark the item, and then nothing logs it: the worker logs only what was thrown, and the pipeline only counts it (R1-4).

Fix: add both cases to the `JobItem` remarks, and say that a handler that catches the exception logs it itself.

**R2-6 (minor). 0011 still says in three places that the exception is for renewals alone.**
`docs/specs/0011-distribution-host-and-multitenancy.md:893-895` ("sends one renewal statement and nothing else"), `:1238` ("a lease renewal uses §3.5's renewal-only path") and `:2558` ("answering a lease renewal alone").

- They contradict the new §3.4, and the first describes the very door that now also sends the completion.

Fix: name both statements in the three places, and rename "The renewal-only path".

**Checked, no finding.**
- **The import's chunk, each way it can end.** "Item" is the in-memory checkpoint.
  - Committed or proven: stored and item both move, and `Commit` runs once.
  - Unknown: the stored one moved exactly if the rows did; the item is null, so the completion keeps the stored one. A chunk still in flight on the server is safe: its append and the completion take the same row's lock, and whichever comes second either sees the other's checkpoint or fails the fence.
  - Refused, or cancelled in the chunk: neither moves. The outcome is enlisted from the last committed checkpoint.
  - Host stopping: an interruption, with the item's checkpoint or null after an unknown commit. The Import row is unchanged.
  - Lease lost: nothing is recorded, and the next claim reads the stored one.
  - Last attempt: `Failed`, the stored checkpoint kept for an administrator's retry, the Import row null as 0019 §12.6 allows.
- **Renewals.** The import reports no checkpoint, only percent and messages, so no buffered one exists for a renewal to write after the import cleared its own.
- **`Append`'s two callbacks.** The executor runs the commit callbacks only when the response was read, and the pipeline runs the proven ones only on that verdict, so one batch never runs both. The versions are taken at each composition, and a recording batch replays the whole append on the batch that is sent, so the version check holds.
- **`WhileStale`.** Apart from R2-1 and R2-4: no combination records a success for lost work. An unmarked item of a partition in which another item's action committed fails too, as §3.4 rule 3 already does. A wait for confirmation or an explicit retry after a committed action runs again, as it does without an outage.
- **The second send.** The batch runs in a transaction, so a failed fence rolls it back. If the first send committed, the second finds no row under the token; if the first is still in flight, one of the two fails the fence. Nothing is recorded twice. The run is then counted as a lost lease rather than a completion, which only the metrics and the log show.
- **An unknown commit whose probe the outage refuses** stays `commit-unknown`, and its failure is recorded on the stale route.
- **The file retention, `JobWriteUnconfirmed`, the notes of a committed action and 0020 §5.6** agree with the code and the responses.

### Responses

All six applied.

- **R2-1:** a stop is recorded on that route only when the handler returned with nothing lost. The same holds for the
  fresh batch of the outcomes alone, whose stop lost the handler's word on it before.
- **R2-2:** now a rule of `Append`. A batch that ends with its response lost tells its composers
  (`DataBatch.OnCommitInDoubt`), the slot marks the checkpoint as in doubt, and the completion and the renewals then write
  none. A proven commit or a later report settles it. A chunk known to have rolled back is not in doubt, so an older
  reported checkpoint still reaches the row. The import has no line of its own any more. A proven commit of a batch the
  handler sends itself needs no callback now: the stored checkpoint stays.
- **R2-3:** a retry of an item whose cancel was requested gets one attempt more, no more than one, and outlives a
  completion that failed. A cancel that arrives in the instant between the import's catch and the outcome rules still ends
  the job without the import's own record of it. Left: closing it needs a rule for every handler.
- **R2-4, R2-5, R2-6:** applied as proposed. A requested cancel in R2-4's case is left to the next claim.

**Checks after fix 2.** Solution build 0 warnings; `Tellma.Core.Tests` jobs and data 1,019, Abstractions 1,094, integration jobs 256 and
background Excel 47: all passed.
