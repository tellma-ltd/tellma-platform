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
- A commit probe over such a save answers unknown, not "not committed", when it finds no row.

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

### Responses
