# PC-FB47: Identity write-backs: races, duplicate subjects, cancelled requests

## Implementer notes

PC-FB47 is a fix batch of three items: **PC-F304** (#69), **PC-F305** (#122, #72 item 17) and
**PC-F306** (#122, #72 item 18). No item was dropped. Items 1 and 2 share one write-back result set.

### PC-F304: three races between user actions and their identity calls

**Credentials committed while a deactivation runs.** `UserService.ContributeAsync` appends to the
activate or deactivate persist, after its update, a select of the targets' subject and kind. The
post-commit revocation, the hints and the client deletion use that answer, not the loaded rows, so a
client issued or rotated in between is deleted. When the commit is proven but its results were lost,
the loaded rows are used and `UserAccountsNotReadBack` is logged. No round trip was added.

**A user deleted while the identity server answers.** The write-back returns a row for every
answered user: whether the row exists, whether it is active, whether it names another account and (item
2) whether the account is taken. A deleted user is `Entity.NotFound` for that user alone.

The welcome email needed more than the result set. `OutgoingEmails.RecipientUserId` has a foreign key,
so one deleted user rolled the whole invite back (`Fk.NotFound`); a staged run with the fix switched
off showed it. The email's row is therefore left out, with its job, when its recipient is gone:
- `EmailEnqueueRequest.SkipIfRecipientGone`, `EnlistSaveOptions.SkipIfGone` and
  `JobRequest.SkipIfEntityGone`, all internal. Only the welcome email sets them.
- The save statement checks each new row's reference once under `REPEATABLEREAD`, writes the rows whose
  reference exists and returns the ids it left out. The plain save's text is unchanged.
- The job statement allows for a missing owner row only when asked.
- A commit probe that finds no row of such a save asks whether a recipient still exists. If one does,
  the batch did not commit and runs again; if all are gone, the outcome is unknown (R1-1).

**A user deactivated while the identity server answers.** The hint's `IsActive` is the write-back's.

### PC-F305: duplicate subjects

The update leaves out a row whose answered subject another user holds or the set repeats, and the
result says `Unique` for it. The order is gone, then different, then taken. A repeated subject also
raises no notice and no email. A write another request commits between the check and the unique index
still fails the whole action as `Unique`. The Invite dialog now shows the server's message for the bare
code `Unique` (its pattern asked for a dotted code).

### PC-F306: the finish after a cancelled request

- `ActionContext.BeginExternalOperation()` is public; the public API golden records it, its only change.
  `ActionCancellation` (new, `Crud/Actions/`) owns
  the token of the run's rounds, enlistments and persist. It follows the request until that call, then
  a limit of the server's own, then nothing once the action committed. The scope's `DataCancellation`
  is switched with it and given back when the run ends.
- The clock starts when the pipeline goes on after the call: at the next round, or when the rounds end.
  A second call to another system stops it again.
- `context.CancellationToken` is the request's before the call and the run's after, so the method reads
  it first and passes it to the remote call.
- The limit is `DataOptions.WriteBackTimeout` (`Tellma:Data:WriteBackTimeout`, 30 s, at most one hour).
  Past it the action is `DependencyUnavailableException("database")`, logged as
  `ActionWriteBackExpired`, with nothing written.
- A persist already sent is never cancelled, so the longest finish is the limit plus one
  `CommandTimeout`.

### Deviations

- **Spec 0018 §3.8, `issue-credentials`.** It does not call `BeginExternalOperation()`. On a cancelled
  request it would revoke the working client while nobody receives the one-time secret. The triage says
  it should stay out. The sentence that disagrees: "As for `invite`, the method awaits
  `context.ValidatedAsync()` and calls `context.BeginExternalOperation()`."
- **Spec 0015 §11.2, the timeout.** "run under a bounded server timeout" names no option and no value.
  Built: `Tellma:Data:WriteBackTimeout`, 30 seconds. Spec 0012's `DataOptions` listing lacks it too.
- **Spec 0018 §3.3, "From the call's answer on".** The pipeline cannot see the answer, so the clock
  starts at the next round or at the end of the rounds. The steps before that have only the round trips'
  own timeouts.
- **Spec 0022, a missing recipient.** The spec does not say what happens to an email whose recipient
  is gone. The opt-in skip is internal and applies to the welcome email alone.

### Open risks and questions

- **For the owner:** a request cancelled during a chunk (up to 1,000 users, so usually the whole invite)
  still aborts that chunk, and the server may already have sent its mail. Should an in-flight chunk
  ignore the request too, bounded by the transport's 30-second exchange timeout?
- A user deactivated meanwhile still gets the welcome email. The spec withholds it only from a row that
  is gone.
- While a run is detached, any other work of the same scope follows the run's token.

### What to examine hardest

1. `ActionCancellation`: the order of the unlink and the check in `Detach`, and `Commit` when the limit
   passed while the persist ran.
2. `SaveText` in skipping mode, and what reads its receipt (`SaveRun.Enlisted`, `JobQueue`).
3. `CommitProbe.Verdict` with `partial`.
4. The write-back's SQL when a stored holder of a subject is answered beside another user with the same
   subject: both are refused and untouched.

### Tests

- **Races:** each test forces its order with a scripted identity server or a validator step that commits
  the other write at the right moment. Covered: credentials first issued and rotated during a
  deactivation; a user deleted alone and beside a survivor, in two round trips; a user deactivated.
- **Duplicates:** a stored collision beside a user who commits, a repeat in the set, a user who already
  holds the account, and a true concurrent write under a held lock.
- **Cancellation:** before the call, during it with a prefix, after the answer, a recompose after the
  request is gone, and a write-back blocked past the limit.
- **Unit:** `ActionCancellationTests`, `WriteOperationTests.External`, the skipping save, job
  statement and probe, and the outbox's refusal of a skipping email beside others or with
  attachments. The recompose test found that a re-run hook still saw the request's cancelled token;
  that is fixed.

## Review 1

### Findings

Reviewed `9faa8ddf..a5ece785f` by reading; no build or test was run. The branch has no CI evidence yet:
its only run (51021290578) was skipped. **0 blocking, 2 major, 2 minor.**

**R1-1 (major). One lost connection or command timeout now loses an invite's whole write-back, where it used to be re-run.**
`src/core/Tellma.Core/Data/Batches/CommitProbe.cs:111`, reached from `DataBatch.Saves.cs:181, 185` and
`DataExecutor.cs` (`case RetryAction.Probe`).
- The welcome email's save is the only statement of an invite's persist that declares rows to probe, and
  it is now always `partial`. A probe that finds none of the rows answers `Unknown`, not `NotCommitted`.
- Error -2 (the command timeout), 10053, 10054, 64 and 233 are `Ambiguous` (`DataErrors.AmbiguousNumbers`).
  The write-back is not idempotent, so each of them goes to the probe.
- Scenario: the identity server invites 200 users and answers. The connection drops, or one row stays
  locked past `CommandTimeout`, before the persist commits. Before this change the probe said
  `NotCommitted` and the executor sent the batch again (spec 0012 §6.5). Now the first such failure ends
  the invite as `DependencyUnavailableException("database")`. No user is recorded, and inviting again
  sends the mail again. Nobody needs to have been deleted.
- This works against #122, which exists to keep what Identity already did, and it leaves most of
  `WriteBackTimeout` unused. The notes state the probe's new answer but not this consequence.
- Fix: let the probe tell the two cases apart. Pass it the new rows' references too. When no row is
  found but at least one reference is null or still names a row, the batch did not commit: ids are never
  reused, so that recipient existed at the time and its email would have been written. Answer
  `NotCommitted` then, and `Unknown` only when every reference is gone. Read the referenced table
  without a locking hint, or the probe waits on the lock that caused the timeout.
- Tests: an invite whose connection is killed before the commit is re-run and commits once; the same
  with every recipient deleted answers unknown.

**R1-2 (major). The test of the server's limit passes without the limit ever firing.**
`test/core/Tellma.Core.IntegrationTests/Users/UserIdentityActionTests.cs:443-477`.
- The test sets `CommandTimeout` to 1 s, `WriteBackTimeout` to 3 s and `RetryAttempts` to 100, and says
  "only the limit ends them". By R1-1 the first timeout, at about 1 s, goes to the probe, finds no
  email, answers `Unknown` and ends the action. That is the same
  `DependencyUnavailableException("database")` with nothing written, so every assertion holds.
- Remove the clock (`ActionCancellation.Resume`) and the test should still pass. This is by reading the
  retry rules; running it with the limit at one hour would settle it.
- So no test against a real database covers the bounded finish. The unit test
  `A_finish_past_the_servers_limit_…` covers it over a scripted batch only.
- Fix: after R1-1, also assert that `ActionWriteBackExpired` was logged once, or that the inner
  exception is an `OperationCanceledException`.

**R1-3 (minor). A row the write-back skipped can still be answered `Invited`, with a membership hint.**
`src/core/Tellma.Core/Users/UserService.Invite.cs:258-267`.
- The `SELECT` works out again why a row was not written, rather than reading whether it was. Under
  read-committed snapshot the two statements see different moments.
- Scenario: Bob is answered subject S, which Ann holds. The `UPDATE` starts, sees Ann and will skip Bob,
  then waits on another target's locked row. Ann is deleted and that commits. The `UPDATE` finishes. The
  `SELECT` finds Bob present, not different and not taken, so `WrittenUser.Error` is null. Bob is
  answered `Invited` and S is hinted, though his `Subject` is still null.
- That is #69's second race again through another door, and the ruling asks the write-back to identify
  every id it did not update. The window is normally tiny, but a lock wait widens it. The next invite
  repairs it, hence minor.
- Fix: a written row always holds the subject it was answered. Count a row whose answered subject is not
  null and whose stored one is null as taken:
  `OR (o.[Subject] IS NOT NULL AND u.[Id] IS NOT NULL AND u.[Subject] IS NULL)` in `[Taken]`. No round
  trip is added. Spec 0018 §3.3 prints the same SQL, so it needs the same line.

**R1-4 (minor). `BeginExternalOperation()` can throw after the action committed.**
`src/core/Tellma.Core/Crud/Actions/ActionCancellation.cs:103-111`.
- `Detach` checks `_own.IsCancellationRequested` before `_committed`. When the limit passes while the
  sent persist is still running, the persist commits and the token stays cancelled.
- Scenario: a method calls one system, awaits `PersistAsync()`, then calls
  `BeginExternalOperation()` for a second one. It gets an `OperationCanceledException`, and a
  value-returning action is answered `committed-result-lost`. The class comment and the property's docs
  say nothing cancels what follows the commit. No action in the tree does this today.
- Fix: test `_committed` first when `_detached` is set, and extend
  `Nothing_cancels_what_follows_the_commit_…` with a `Detach()` after the commit.

**A request cancelled while a chunk is with the identity server.** Yes: it leaves mail sent and nothing
recorded for that chunk. A chunk is up to 1,000 users, so this is usually the whole invite.
- `IdentityServerClient` passes the request's token to the call, and only earlier chunks are answered as
  a prefix. With no earlier chunk the cancellation is raised and nothing is written.
- The identity server stops at the user it is on, but by design still queues the mail of the users it
  had finished (`InvitationService.InviteAsync`, its `finally`).
- The owner's ruling on #122 settles it as accepted behaviour. It starts the protection once Identity
  "has done its work and answered", and asks for repeat mail to be documented. Spec 0018 §3.3
  (*Cancellation*) names this case, "when the call is cut before its answer arrives". The code matches.
  Letting an in-flight chunk ignore the request would be a new decision; the notes already ask it.

**Checked, with no finding:**
- **The two settled points.** Keeping `issue-credentials` out creates no defect: it follows the request
  throughout and deletes its new client on a failed persist. The 30 s default creates none by itself.
- **`ActionCancellation`.** `Detach` disposes the link outside the gate, which waits for a running
  callback, so it cannot deadlock. If the request is cancelled in between, the remote call gets a token
  that is already cancelled and sends nothing. The rounds wait for every task before the run is
  disposed, and the scope's token is given back. Nothing here observes the host stopping: a finish still
  running at the shutdown timeout is lost, as any request is.
- **Actions that never call it.** The run's token is cancelled with the request's, the scope's token is
  never touched and no clock starts. One difference: a cancellation may name the run's token, not the
  request's. No code in `src/core` compares it. The one-round-trip path is unchanged.
- **The skipping save.** The reference is decided once and held to the commit; the insert, the saved
  set, the job statement and the commit effects all follow it. The plain save's text is unchanged.
- **Scope.** The new reads touch only the action's own target ids, in the tenant's own database, after
  the authorised update.
- **Duplicates and deactivation.** Subjects compare in binary on both sides. The deactivation reads
  subjects after its update holds the rows, so both orders against an issue are right.
- **The race tests** commit the other write between the load and the persist, so they stage the race
  and, by reading, fail without the fix. The exception is R1-2.
- **A per-user failure** (gone, different or taken) loses no other user's write-back.
- **Repository rules.** No checkpoint ids or `plans/` paths in code, and no spec named in XML or TSDoc
  comments. The commit message lists the tests run, and they cover the touched code.

### Responses

**R1-1: fixed.**
- The probe now also gets the new rows' references (`LeftOutRows`). When it finds no email, it answers
  `NotCommitted` if an email has no recipient or a recipient still exists, else `Unknown`. The second
  read is a statement of its own after the first, with no locking hint. In one statement the two reads
  would share a snapshot, and a recipient deleted while the probe waited would still look present.
- **A second hole, found while fixing.** The server may still be running the first attempt when the
  probe answers `NotCommitted`. A plain save is safe: if that attempt commits later, the re-run collides
  with its primary key. A skipping save is not: if every recipient is deleted in between, neither attempt
  writes an email, nothing collides and the batch commits twice. A re-run after such a verdict therefore
  rolls back when it would write none of the probed rows (`Save.NothingProves`, seen by no caller), and
  the second probe answers `Unknown`. When it writes at least one, that recipient existed for the first
  attempt too, so a late commit collides.
- **Tests**, on a real database, in `UserIdentityActionTests.LostConnection.cs` with `PersistFault`:
  the session ended before the commit (nobody deleted, one deleted while Identity answers, one deleted
  between the attempts): runs again, one email each; the connection closed after the commit (nobody or
  one deleted): one attempt, `committed-result-lost`; every recipient gone, committed or not: unknown,
  one attempt; the late commit above. With the new rollback switched off, the last one fails because the
  batch runs twice.

**R1-2: fixed.** The test asserts that `ActionWriteBackExpired` was logged once. It allows five re-runs,
so without the limit it ends in seconds rather than hours. **Proved locally:** with the limit pushed out
by an hour the action still ended as an unavailable database, and the test failed on the missing log
entry. The change was reverted.

**R1-3: fixed** with the suggested line. A new test holds one target's row, lets the account's holder
move to another account while the update waits, and checks the skipped user is `Unique`. Without the line
it answers `Active`, as the finding says. The line for spec 0018 §3.3, after the second `OR EXISTS` of
`[Taken]`:

```sql
           OR (o.[Subject] IS NOT NULL AND u.[Id] IS NOT NULL AND u.[Subject] IS NULL)
```

**R1-4: fixed** as suggested: once the action committed, `Detach` returns before it looks at the token.
`Nothing_cancels_what_follows_the_commit_...` calls it after the commit, with and without an expired
limit.

### After the fixes

Reviewed `f78f32192` and the merge `1ca254e81` by reading; no build or test was run. The merge has no
conflict edits in `src` or `test` and leaves this batch's source as reviewed. CI run 51033974905 on the
head was skipped, so the full gate is still owed. **0 blocking, 0 major, 0 minor new; nothing from R1-5
on. All four findings are closed. Safe to integrate, subject to that gate.**

**R1-1: holds.** Below, A is the lost first attempt and B the re-run; a row's *recipient* is the user it
references. Ids are never reused, so a recipient that exists now existed at every earlier moment.

*Can a committed batch run twice? I found no way.*
- **A committed before the probe.** If it wrote an email, the first read finds it: `Committed`. If it
  wrote none, every recipient's deletion had committed before A's locking check, so the later second
  read sees them gone: `Unknown`. The order of the two reads is what makes this right under
  read-committed snapshot: a recipient still visible to the second read was there for A's check.
- **A commits after the probe's first read.** The verdict can be `NotCommitted`, and B runs. If B writes
  an email, its recipient exists at B's locking check, so A wrote the same row: B collides on
  `PK_OutgoingEmails`, rolls back, and the answer is `Committed`. If B would write none, it throws 50422
  and rolls back, whether or not A committed.
- **A resumes only after B committed.** The foreign key from an email to its recipient does not cascade,
  so B's email keeps its recipient from being deleted. A finds that recipient, writes the same row and
  collides.
- **A deletion uncommitted during the probe.** The second read sees the recipient, so `NotCommitted`. A
  cannot have left that recipient out and committed, since its locking check waits for the deletion. If
  the deletion then commits and no other recipient is left, B throws and the second probe says `Unknown`.
- **A partly dropped set.** B's set is never larger than A's, because recipients only disappear. One
  shared row is enough for the collision.

*Can an uncommitted batch be reported as committed? No.* `Committed` needs a probed row found under a
locking read, or a collision with one. The ids are this batch's own, and no attempt but a committed one
leaves a row.

*Can it repeat without end? No.* 50422 is in the platform's band, so it is `Final`: the executor
probes once more and surfaces an answer, never another run. That probe cannot say `NotCommitted`, since
B's locking check saw committed deletions, so the internal code reaches no caller. Lost connections in a
row stay within `RetryAttempts`, and the action's limit cuts the waits between them.

*Do other batches behave as before? Yes.* Without a skipping save, the probe's text, parameter and
verdicts are the same, and so is the save's text. The per-attempt parameter exists only in a skipping
save, and is false when another table's rows are the ones probed. The probe now uses a reader in place
of a scalar call, for the same one count.

*Is `Unknown` still possible after one ordinary lost connection?* Not for an invite with an email whose
recipient still exists. It remains when:
- every emailed user was deleted meanwhile;
- the invite writes no email at all, such as when the identity server refused everyone. That batch only
  updates, so it has nothing to probe, as before this checkpoint;
- the probe itself cannot get an answer within its own retries.

*Tests.* `UserIdentityActionTests.LostConnection.cs` ends a real session before the commit, closes a real
connection after it, and stages the late commit with another writer. The late collision on an email's
key has no test of its own here; the executor path is the one plain saves already use.

**R1-2: holds.** The test asserts the `ActionWriteBackExpired` entry, which only the limit writes. By
reading, the limit falls in the third attempt, well inside the five re-runs, and a surviving recipient
keeps the probe from ending the action first.

**R1-3: holds.** A written row always holds the answered subject while its lock is held, so the new
condition is true only for a row left out. Gone and different still come first. The new test stages the
move during the lock wait. One harmless change: a row left out as different and unlinked before the read
is answered `Unique` rather than `Users.SubjectMismatch`; either way it is reported as not written.

**R1-4: holds.** After the commit of a detached run, `Detach` returns before it reads the token, and
`Resume` starts no clock. A run that never detached still follows the request, as documented.

**Owed outside this branch.** The specs on `platform-core` do not have these yet: spec 0018 §3.3 the third
condition of `[Taken]`, and spec 0012 §6.5 the probe's second read and the re-run's rollback.
