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
  done its work, and to check first. A requested cancel is recorded either way.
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

A background import goes on instead: it turns the error into the ordinary "database unavailable", so the attempt is
retried. Its checkpoint commits with each chunk. Only a chunk that inserts nothing can end this way, since an insert can
be proven, and saving its rows again stores the same values.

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

### Responses
