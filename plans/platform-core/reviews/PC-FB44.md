# PC-FB44: Lost writes and commit outcomes

## Implementer notes

PC-FB44 is a fix batch of three items, all from the owner's answers to issue #72: **PC-F291**
(item 10, `ActionContext.Persisted` becomes `PersistAsync()`), **PC-F292** (item 7b, a frame's
stamp is null where the clock stood in for it) and **PC-F293** (item 9, the problem code
`committed-result-lost`). No item was dropped.

### PC-F291: `await context.PersistAsync()`

**The defect.** `Persisted` was a property whose getter told the run "this task has finished
composing". A method that read it, held the task across another await and then wrote had already left
the rounds, so its write could be lost.

**What was built**
- `PersistAwaitable` (a struct) and `PersistAwaiter` (a class), new in
  `Tellma.Core.Abstractions/Validation/PersistAwaitable.cs`. The run is told only from
  `OnCompleted`/`UnsafeOnCompleted`, which the compiler calls only when a flow really suspends.
  Calling `PersistAsync()`, holding the awaitable, calling `GetAwaiter()` or reading `IsCompleted`
  tells it nothing.
- `ActionContext.PersistAsync()` replaces `Persisted`, which is gone. The internal hook is
  `PersistSuspending`.
- A refusal at the suspension (a flow with no task's context, for example) is stored in the awaiter
  and thrown from `GetResult`. Thrown from `OnCompleted`, it would be raised on the thread pool and
  end the process.
- `GetResult` before completion refuses, so nothing can block on the persist.
- All seven production awaits moved: `ScheduleService` (2) and `UserService` with its Credentials,
  Invite, Notifications and Preferences parts.

**Kept as it was.** A task whose child flow waits for the persist while the task itself keeps
composing is still refused loudly, and the refusal is still raised after a commit it was too late to
stop.

**Tests.** Theories over save, update, append and a validation error, for the method, the hook and a
flow beside a waiting child: a delayed external await, then the write or the error, then the wait.
The write commits; the error abandons the action unsent. Others cover obtaining and holding the wait
without awaiting it, two flows waiting, and a load beside a waiting child. Mutation check: with
`PersistAsync()` changed to signal when it is called, the nine "obtaining" and "holding" tests fail.
The mutation was reverted.

### PC-F292: nullable stamps

- `EnlistmentOutcome.Stamp` is `DateTimeOffset?`. It is null when nothing was sent, when a job's
  completion batch is not sent yet, when the batch only deleted, and when the probe proved a commit
  whose response was lost.
- `ActionPersistOutcome.Stamp` is null for an update-only action and for a lost response. It sits on
  the shared base `PersistOutcome`, so the type changed for saves and deletes too.
- A delete's outcome now has a null stamp instead of a clock reading.
- `Crud/Save` still passes `default` when the read after a proven commit fails. The base's `init`
  turns `default` into null, so no file under `Crud/Save` changed.

No production code reads any of these stamps.

### PC-F293: `committed-result-lost`

**Server**
- `CommittedResultLostException` (sealed, in the closed set) wraps what failed after the commit.
  `ProblemMapper` answers 500 `committed-result-lost` with no `Retry-After`. Title and detail are in
  the English and Arabic resources.
- **Entity actions** (`ActionRun.RaiseAfterCommit`): a method answering a value of its own that fails
  after the commit, ordinary or proven by the probe, raises it whatever the failure was. A 422, a 503
  or a timeout from after the commit no longer reaches the caller as something to correct and resend.
  A method answering no value still logs and answers its ids.
- **API actions** (`ApiActionInvoker`): the same once the action's own frame committed.
  `OpenWriteFrame.IsCommitted` is set by an answered commit or a proven one.
- **Left as they are**: `PartialFailureException`; the caller's own cancellation; a write composed or
  enlisted after the persist, which is lost and stays a loud `InvalidOperationException`; and an
  outcome nothing proved, still 503 `dependency-unavailable`.
- **Jobs**: the worker is the platform's one automatic retrier on the server. A handler that ends with
  this exception now fails its job with `Jobs.CommittedResultLost` instead of retrying, even while
  the host stops.
- Each case logs `CommittedResultLost` at Error with the original failure.

**Client**
- The row is in the lazy `@tellma/core/errors` entry: the server's own title and detail, a warning
  tone, and Close alone, so `present` offers no Try again even when its caller passes `retry`. No
  client string was added, and nothing was added to the `@tellma/core` primary.
- **The action dialog** closes on this code, whatever `keepOpen`, `rethrow` or a guard say, and
  `TmEntityActions.dialog()` rejects with the error, as `run()` does.
- **The openers** then show it. The details page reads the record again and marks the lists stale. The
  search page clears the selection, marks the lists stale and reads again, and announces no success.
- **Bytes**: closing on the code costs the `tm-action-dialog` chunk 45 bytes, and it had 0.01 KB free.
  Four rewrites meant to change no behaviour pay for it, so the chunk stays at 4.24 KB of 4.25:
  `#show` and `#localText` take the narrowed `TmApiError | null` instead of testing `instanceof` six
  times; `#localText` reads the problem from it; the reported outcome is kept by one local function
  instead of two copies; and the named action is looked up without a test for no name first. No budget
  was raised.

### Deviations

1. **0015 §7.1 and §11.2, 0018 §3.3, §3.5 and §3.8, and 0020** name `Persisted`. The member is
   `PersistAsync()`, by the owner's ruling on #72 item 10. The specs are not amended yet.
2. **0015 §13.1 to §13.3**: the stamps are nullable. The ruling names `EnlistmentOutcome.Stamp`. The
   same rule is applied to the sibling `ActionPersistOutcome.Stamp`, as the brief asked, and to
   deletes, because the property is on their shared base and a clock reading there is the same defect.
3. **0015 §11.2, §14.1 and §14.2, 0016 §7.1, 0024 §10.6 and §11, 0031 §10.4**: the new code, its
   status and its client row are in none of them yet.
4. **An API action that returns no value also gets `committed-result-lost`.** The ruling names
   value-returning actions. A void API action has no ids to answer with, unlike an entity action, and
   a plain 500 after its commit would invite a second run. No void API action persists its frame
   today.
5. **0020 §3.4**: a job is not retried after this outcome, and `Jobs.CommittedResultLost` is a new job
   error code.
6. **The triage of #72 item 10** suggested dropping the deferral of a task's departure until its
   thread leaves the task's context. It is kept: it is what makes a write composed synchronously
   beside a waiting child abandon the action unsent instead of racing the persist.

### Open risks

- **HTTP 500 is the orchestrator's choice**, to be confirmed.
- **Commits outside the frame are not seen.** An API action that commits a batch of its own, or calls
  a service's front door, and then fails still raises its failure as it is.
- **If the errors chunk cannot load**, the openers' `present` shows nothing, as for every other action
  failure today. The dialog is closed by then, so nothing offers a second run.
- **The user can still start the action again** from the menu. There is no idempotency framework,
  which the owner set aside.
- **A client that only looks at the kind** (`server`) treats this code as any server error. The two
  background retriers that do so, the preference flush and the details save, call routes that never
  answer it.

### Examine hardest

1. `PersistAwaiter`: that no path but a real suspension signals, and that every refusal reaches the
   awaiting flow.
2. `ActionRun.Rounds.cs`: a late write or error racing the suspension.
3. `ApiActionInvoker`'s filter and the two flags on `OpenWriteFrame`: whether any failure from before
   the commit, or any lost write, can be reported as success.
4. `JobEnding.Of`: the new arm comes before the host-stopping one.
5. `tm-action-dialog.ts` `#run`: that a rewrite made to free bytes changed no behaviour.

### Local checks

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | 0 warnings, 0 errors |
| `dotnet format Tellma.slnx --verify-no-changes` | one import order in `ApiActionInvoker.cs`; fixed, and that file checked again clean |
| Tellma.Core.Tests, PR-tier filter | 7603 passed, 2 skipped, before the import fix; `EnlistmentTests` again after it: 51 passed |
| Tellma.Core.Abstractions.Tests, PR-tier filter | 1072 passed, after three public API goldens were rewritten and read |
| Tellma.Core.AspNetCore.Tests, PR-tier filter | 720 passed |
| Integration: enlistment, delete and action, save persist, user identity actions, user self-service, job run and schedule classes | 112 passed |
| Client `build`, `size:check`, `lint`, `typecheck`, `typecheck:emitted` | pass |
| Client `api:check` | pass, no report changed |
| `ng test core` | not clean in full on this machine: 4993 of 5001 passed on the final tree, and the 8 failures are 4 s settle deadlines and 15 s test timeouts in 5 files this change does not touch (dashboards 2, report-studio, reports, shell). The 5 files alone: 178 of 180, with 2 more settle deadlines, one of them new. Those 2 files alone: 90 of 90. So each failed test passed in a smaller run of the same tree; no run on the base was made. An earlier full run, beside other jobs and with the dialog's source edited during its build, failed 15, the same 8 among them. The five specs this change adds to passed in both full runs |
| Acme client `test` and Release `build` | 42 passed; 0 warnings, initialJs 243.95 KB of 244 |

No e2e was run, and no database was dropped.

## Review 1

### Findings

### Responses
