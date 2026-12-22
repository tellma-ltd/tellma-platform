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
- **Left as they are**: `PartialFailureException`; a write composed or enlisted after the persist,
  which is lost and stays a loud `InvalidOperationException`; and an outcome nothing proved, still 503
  `dependency-unavailable`. The caller's own cancellation was left too until review 1 (R1-1).
- **Jobs**: the worker is the platform's one automatic retrier on the server. A handler that ends with
  this exception now fails its job with `Jobs.CommittedResultLost` instead of retrying, even while
  the host stops.
- Each case logs `CommittedResultLost` with the original failure, at Error, or at Warning for a
  cancellation.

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
5. **0020 §3.4 and §5.6**: a job is not retried after this outcome, and `Jobs.CommittedResultLost` is a
   new job error code.
   - **§3.4 rule 3** gives an unmarked item whose cancel was requested `Jobs.Cancelled`, however the
     handler ended. The lost result now wins, because the action did commit. The orchestrator confirmed
     this after review 1.
   - **§5.6** retries an item whose completion failed. The lost result stands instead (R1-1).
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
- **A client that only looks at the kind** (`server`) treats this code as any server error. The
  preference flush calls a route that never answers it. The details save of the user's own page can
  meet it, since `users/me/save` persists its frame; that page is safe because the presenter ignores
  the `retry` it passes. The import dialog could meet it too and now closes on it (R1-5).
- **A job can still repeat a committed action when nothing can record its outcome**: the lease was
  lost, the completion could not be settled, or the process ended between the commit and the
  completion. Another worker then claims the row. That is the queue's at-least-once rule.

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
| Tellma.Core.AspNetCore.Tests, PR-tier filter | **not a complete run**: 720 tests had passed when my own time limit ended the test host. See R1-6 for the full run |
| Integration: enlistment, delete and action, save persist, user identity actions, user self-service, job run and schedule classes | 112 passed |
| Client `build`, `size:check`, `lint`, `typecheck`, `typecheck:emitted` | pass |
| Client `api:check` | pass, no report changed |
| `ng test core` | not clean in full on this machine: 4993 of 5001 passed on the final tree, and the 8 failures are 4 s settle deadlines and 15 s test timeouts in 5 files this change does not touch (dashboards 2, report-studio, reports, shell). The 5 files alone: 178 of 180, with 2 more settle deadlines, one of them new. Those 2 files alone: 90 of 90. So each failed test passed in a smaller run of the same tree; no run on the base was made. An earlier full run, beside other jobs and with the dialog's source edited during its build, failed 15, the same 8 among them. The five specs this change adds to passed in both full runs |
| Acme client `test` and Release `build` | 42 passed; 0 warnings, initialJs 243.95 KB of 244 |

No e2e was run, and no database was dropped.

## Review 1

### Findings

Reviewed `0ba9ad665..e90ed210d` by reading; no build or test was run. The branch has no CI evidence
yet: its only run (50931496380) was skipped. **0 blocking, 1 major, 5 minor.**

**R1-1 (major). A job still repeats a committed action when its own token is cancelled after the commit.**
`src/core/Tellma.Core/Crud/Actions/CommittedResults.cs:26-27`, used by `ActionRun.Persist.cs:186` and
`ApiActionInvoker.cs:89`; consumed by `src/core/Tellma.Core/Jobs/JobEnding.cs:69-73`.
- `IsLostBy` leaves an `OperationCanceledException` as it is once the invocation's token is cancelled,
  because "the caller's own cancellation leaves nobody to answer". That holds for HTTP. It does not
  hold for a job, where the worker is the caller and acts on the answer.
- Scenario: a handler runs a value-returning action with `item.CancellationToken`. The action commits.
  The host stops (or the lease is lost), and the method's post-commit code throws on
  `context.CancellationToken`. `JobEnding.Of` sees a plain cancellation and returns `Cancelled`, which
  becomes `Released` or `Retry(0)` (`JobOutcomeRules.cs:175`), so the action runs and commits again.
- This contradicts the ruling (no automatic retry of this outcome), the orchestrator's "never
  retried", and the notes' "even while the host stops". A void method in the same position is safe:
  its failure is logged and the ids are answered.
- `JobOutcomeRulesTests` only feeds `JobEnding.Of` a ready-made `CommittedResultLostException`, so it
  misses this. `A_caller_who_cancels_after_the_commit_meets_its_own_cancellation` pins the behaviour.
- Fix: raise `CommittedResultLostException` for this case too, with the cancellation as its inner
  exception. Then have the HTTP and MCP edges treat it as abandoned when the request's own token is
  cancelled (`TellmaProblemExceptionHandler.IsAbandoned`, `TimeoutAbortMiddleware.cs:49`,
  `McpToolCallFilter.IsAnswered`). Add a test that goes from the action through `JobEnding.Of`.

**R1-2 (minor). One lost result fails every unmarked item of a job batch, including items never started.**
`src/core/Tellma.Core/Jobs/JobEnding.cs:69`, `JobOutcomeRules.cs:173`.
- Scenario: a handler with `BatchSize` over 1 loops over its items and runs an action for each. Item 1
  commits and loses its result, and the exception escapes. Items 2 to N become `Failed` with
  `Jobs.CommittedResultLost`, whose text says "An action in the job succeeded". Their work never ran
  and is not retried. Before this change they were retried.
- `ValidationException` already fails a whole batch this way, `BatchSize` defaults to 1, and no in-tree
  handler runs a value-returning action. Hence minor.
- Fix: the worker cannot tell which item the exception belongs to. Either state in the XML docs of
  `JobErrorCodes.CommittedResultLost` and in the README that a batch handler must catch it and mark the
  item itself, or apply the terminal outcome only to a single-item invocation and decide explicitly
  what a larger one does. Add a two-item test either way.

**R1-3 (minor). Beside a waiting child flow, a late warning or a thrown refusal is still not raised.**
`src/core/Tellma.Core/Crud/Actions/ActionRun.Rounds.cs:321-327`, `ActionRun.Persist.cs:178-184, 212-216`.
- The task leaves the rounds while the method composes on. A late write, load or `Errors.Add` is then
  raised. Two other refusals are not:
  - An unconfirmed warning (`ConfirmationFrame.Require`) raised after `ValidationOutcome.Raise` is only
    added to `Unconfirmed`, which nothing reads again. The action commits and the user is never asked.
  - An exception the method throws after the persist was sent, such as
    `Task.WhenAll(WaitAsync(context), CheckRemotelyAndThrowAsync())`, is logged as
    `ActionMethodFailedAfterCommit`, and a void action answers success.
- The gap predates this change, and the new docs forbid the pattern ("never from a child flow"). But
  the comment at `ActionRun.Rounds.cs:43-46` and the notes say what comes late is never answered as
  success.
- Fix: also check `_confirmations.Unconfirmed` where `_errors.HasErrors` is checked, in
  `ComposePersistAsync` and `ComposedLate`, with a test. For the thrown exception, which cannot be told
  from an ordinary post-commit failure, say so in the remarks of `PersistAsync`.

**R1-4 (minor). A nested action's lost result is reported as the outer API action's success.**
`src/core/Tellma.Core/Crud/Actions/ApiActionInvoker.cs:89`, `CommittedResults.cs:26`.
- An API action may call the front door (`FrameFlow.cs:74-78`). If it runs a value-returning entity
  action that commits and loses its result, the exception passes through although the outer frame never
  committed. The caller reads "The action succeeded… don't run it again" while the outer action's own
  enlisted writes were dropped. No in-tree API action does this today.
- Refusing a retry is right here, since part of the work committed. The wording is what is wrong.
- Fix: document the case on `CommittedResultLostException` and test it. If the owner wants the code
  strict, wrap it when `!frame.IsCommitted` in a failure that does not claim the outer action
  succeeded.

**R1-5 (minor). The import dialog offers Import again after `committed-result-lost`.**
`client/projects/core/tellma-core/search/src/tm-import-dialog.ts:732-736`, with
`src/core/Tellma.Core/Excel/ExcelJobStarts.cs:108`.
- This path is reachable on a real lost response. `import/start` persists its frame, and the inserted
  row lets the probe prove the commit. `JobQueue.cs:151-164` sets `JobId` only from the batch's own
  results, so line 108 throws and the invoker answers `committed-result-lost`.
- The dialog shows the right words, then goes back to the check step with Import live. A second press
  sends the same file. The unique index `UX_Imports_FileId` should stop a duplicate, so the user meets
  an unrelated refusal instead, and no toast tracks the job that did start.
- The implementer covered the entity-action dialog only. The notes' claim that the details save calls
  routes that never answer the code is also wrong: `users/me/save` persists its frame
  (`UserService.Me.cs:116`). That page is safe only because the presenter ignores `retry` here.
- Fix: in `#failed`, close the dialog on this code and present the error over the page. Add a test, and
  correct the note.

**R1-6 (minor). The reported 720 passing tests for Tellma.Core.AspNetCore.Tests are unexplained.**
`plans/platform-core/reviews/PC-FB44.md`, "Local checks".
- The notes give no reason for the number. A sibling batch on the same base reports 1171, and earlier
  batches report 1138 to 1146 with the same filter (PC-FB01, PC-FB05, PC-FB27). This change deletes no
  test there. A run that ended early, a narrower filter or a stale binary would each fit; reading alone
  cannot settle it.
- `ProblemMappingTests` and the resource checks for the new code live in that project, so its result
  matters here.
- Fix: rerun it, or cite the count from the branch's CI run, and record the exact filter.

**Checked and found sound**
- **PC-F291.**
  - Only `OnCompleted`/`UnsafeOnCompleted` signals. These cases are all right: a delayed external await
    first, a wait never awaited, two awaits, two waiting flows, `ConfigureAwait`, `Task.Run`, a wrapper,
    an exception before the await, and a wait already completed.
  - A refusal reaches the awaiting flow through `GetResult`. I found no new hang, and blocking directly
    on the awaiter is now refused where it used to hang.
  - Keeping the deferred departure is right. Without it, a write composed synchronously beside a waiting
    child would race the persist instead of abandoning it.
  - All seven production awaits moved, and `Persisted` is gone from code, XML docs and READMEs.
  - Guarding tests: `What_a_method_composes_after_obtaining_the_wait…`, its hook twin, and
    `Only_a_flow_suspending_on_the_wait…`.
- **PC-F292.**
  - No production code reads either outcome's `Stamp`, so no concurrency token changes. Saves still
    report the receipt's stamp.
  - Each null case has a test: nothing enlisted, deletes only, a lost response, a job's frame, an
    update-only action and a delete.
- **PC-F293, server.**
  - The code follows only an answered or a probe-proven commit. An unproven one stays 503
    `dependency-unavailable`, and a failure before the commit is raised as it is (both tested), apart
    from R1-4.
  - 500 with no `Retry-After`; English and Arabic text for the problem and for the job code.
  - MCP renders the same problem and names no wait.
- **PC-F293, client.**
  - The presenter offers Close alone even when given `retry`. The API layer does not resend writes on a
    500. The details and search pages refresh and mark their lists stale.
  - The four byte-saving rewrites in `tm-action-dialog.ts` keep the behaviour and the markup, and no
    budget file changed.
- **Tests and rules.**
  - The rewritten `Persisted` tests keep or strengthen their assertions. The read-then-compose refusals
    became child-flow refusals, as the new contract requires.
  - I found no PC id, issue number, `plans/` or `docs/` reference in the changed sources, and no edit
    under `docs/`. The six deviations are stated and justified, except where R1-1 and R1-2 qualify the
    fifth.

### Responses

**R1-1: fixed.**
- `CommittedResults.IsLostBy` no longer looks at the token. After a proven commit, a cancellation is a
  `CommittedResultLostException` with the cancellation as its inner exception, for entity actions and
  API actions alike.
- The edges ask one new helper, `CommittedResults.IsCancellation`, so a request whose own token is
  cancelled still gets no answer: `TellmaProblemExceptionHandler.IsAbandoned`,
  `TimeoutAbortMiddleware` and `McpToolCallFilter.IsAnswered`. `CrudOutcomes.Classify` uses it too, so
  the metric still says `cancelled`.
- Sibling paths:
  - **The completion that follows.** Two more paths ran the action again, and both are fixed. After a
    failed guard or a stale version tag, every item was retried at once. After a completion the
    database refused, every item was retried with the internal error. The lost result now stands
    through both, and through a batch that could not be sent. So does an item its handler marked
    failed with `Jobs.CommittedResultLost`.
  - **A requested cancel** used to give an unmarked item `Jobs.Cancelled`. It now gets the lost result,
    which is as final and says what happened.
  - **A host stopping between the commit and the return**: the item fails with the lost result. If the
    action returned and the handler itself then throws the cancellation, that is an ordinary stop,
    because the handler had the result.
  - **API actions run by a job** go through `ApiActionInvoker`, which has the same rule.
  - **A lost lease** cannot be fixed here: this worker may no longer record anything. It is listed under
    Open risks and in the README.
  - **Not changed**: a `PartialFailureException` raised after a commit reaches a job as an unexpected
    exception and is retried, as before this batch. The ruling does not cover it.
- Tests: `A_cancellation_after_the_commit_is_a_lost_result…` replaces the test that pinned the old
  behaviour and goes from the action through `JobEnding.Of`; its API-action twin; the completion paths
  in `JobOutcomeRulesTests`; `An_action_that_lost_its_result_stays_failed_through_a_completion_whose_guard_fails`
  on SQL Server; and one test for each edge.

**R1-2: ruling applied.** Every unmarked item keeps the terminal outcome. The remarks of
`JobErrorCodes.CommittedResultLost` and the README say that a batch handler must catch the exception
around each item's action and mark that item itself. The job text is now true for an item that never
ran: "An action that ran with this job was saved, but its result was lost. This job may not have done
its work. Check the records before you run it again.", and the same in Arabic. The two-item test is
`A_lost_result_that_escapes_a_batch_fails_every_item_the_handler_left_unmarked_and_keeps_the_marks`.

**R1-3: fixed.** An unconfirmed warning raised late now stops the action unsent with the confirmation,
and one raised after the persist was sent is logged and raised, as a late error is. Both are tested, in
the composition theories and in the late-flow test. The remarks of `PersistAsync` say that an exception
the task throws after the persist was sent cannot stop the action, and what each kind of action then
answers.

**R1-4: ruling applied.** The code is kept. The exception's remarks describe the nested case, its
message says "An action committed", and a test pins that the nested exception passes through unchanged
while the outer action's own writes are never sent. The shared text claimed more than that, so it is
reworded in both languages: "An action succeeded, but its result was lost" and "Its changes were saved.
Refresh the page or check the records to see what changed before you run anything again."

**R1-5: fixed, without a raise.** On this code the import dialog closes, marks the entity's lists stale
and presents the error over the page, for an import in the tab or in the background, with a test for
each. Measured: the `tm-import-dialog` chunk is 4.94 KB of 5 (4.90 before); `/search` is unchanged at
31.92 KB of 32, since the dialog is a chunk of its own; Acme's `searchRoute` is unchanged at 120.94 KB
of 121. The note under Open risks is corrected.

**R1-6: explained and rerun.** The 720 was not a complete run, and I should not have reported it as
one. I had wrapped the command in a 170-second time limit, which ended the test host. The log says
"Test Run Aborted", but the runner still printed "Passed!" with the count so far, and I read only that
line. No other log of round 0 contains an abort. The full run on the final code, with no time limit:
**1150 passed, 0 failed, 0 skipped**, in 30 minutes. The filter is
`Category!=Integration&Category!=E2E&Category!=Nightly&Category!=Quarantine&Live!=true`. `--list-tests`
finds 1150 tests with it and 1150 without it, so nothing was left out. The 1171 is PC-FB45's own tree,
whose branch adds tests to this project. The last count recorded on this line is PC-FB27's 1146, and
this batch adds 4.

### Local checks, review 1

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` over the changed C# files | clean |
| Tellma.Core.AspNetCore.Tests, PR-tier filter, in full | 1150 passed |
| Tellma.Core.Tests, PR-tier filter: the enlistment, write-operation, jobs, resource and import classes, then the rest of Crud, Users and the schedule classes | 663 and 586 passed. The full project was not run again |
| Tellma.Core.Abstractions.Tests and Tellma.Core.Mcp.Tests, PR-tier filter, in full | 1072 and 103 passed |
| Integration: job run, enlistment pipeline, delete and action pipeline, user self-service | 46 passed |
| Client `build` and `size:check` | pass |
| `ng test core`, the import dialog's spec and the errors entry's | 51 passed. The full suite was not run again |
| `tsc` on `@tellma/core`, and `eslint` on the two changed files | pass. The full `typecheck` and `lint` were not run again |
| Client `api:check` | **partial**: I stopped it for time after 98 reports, all unchanged. They include all 31 of `@tellma/core`, the search entry among them; the rest are packages this round does not touch |
| Acme client `build:esproj` | 0 warnings; `initialJs` 243.97 KB of 244, `searchRoute` 120.94 of 121, `detailsRoute` 92.69 of 93 |

No e2e was run, and no database was dropped.

## Integration after PC-FB46

Merged origin/platform-core (95490dafc) and origin/pc/PC-FB46 (039c452d0). Two conflicts, both resolved
by keeping both sides: the `Crud/Writes/` row of `test/core/Tellma.Core.Tests/README.md`, and one
`using` line in `WriteOperationTests.Actions.cs`, which this batch's fix round 1 added.

The lines both batches edited, read again after the merge:
- **`ActionRun.ComposePersistAsync`**: this batch's checks come first and leave the action unsent (a
  late write, a failed flow, a late error or unconfirmed warning). `MustRevalidate`, the grant and
  `EnsureJudgedUnder` follow, all before the first `ComposeEnlistedAsync`. The late check reads the
  first run's errors and warnings, and `RevalidateAsync` keeps its own, so neither hides the other.
- **`ActionRun.Rounds.cs`**: `Enlistments` overrides the base's property, so the group rule sees the
  action's groups. `ComposedLate` is unchanged.
- **`ActionRun.Judged.cs`**: `RechecksTargets` is still false while a `BeforeHost` group is enlisted.
- **`OpenWriteFrame`**: `FrameRun` gets the rounds through its constructor, and `Prepare` calls
  `EnsureJudgedUnder` before anything is composed. `_committed` is set only after the batch was sent,
  so a stale refusal there is raised as it is, never as a lost result. The permission set is noted in
  `OnEnlisted`, which a write refused after the persist never reaches.
- **`DeleteRun.Persist.cs`**: the null stamp and the judged set touch different steps.

| Check on the merged tree | Result |
|---|---|
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` on Tellma.Core, its Abstractions, AspNetCore and Mcp, and the Tellma.Core, Abstractions and integration test projects | clean |
| Tellma.Core.Tests, PR-tier filter: Crud, Access, Jobs, Users | 1587 passed |
| Tellma.Core.Abstractions.Tests, PR-tier filter, in full | 1074 passed |
| Integration: enlistment pipeline, delete and action pipeline, save persist, job run | 42 passed |

The client files are this batch's alone, so its earlier client checks stand and CI runs them again.

## Integration, CI fixes 1

CI run 50947327136 on 2fc115eda failed on `RoleOperationTests` alone, which is PC-FB46's defect: a
re-run of the validators named its id list anew, and the loader took that for another load. Merged
origin/platform-core (e3d58b06c, with PC-FB45) and origin/pc/PC-FB46 (b135cebc6, with the fix). One
conflict, the `Crud/Validation/` and `Crud/Writes/` rows of `test/core/Tellma.Core.Tests/README.md`:
PC-FB46's text, with this batch's `PersistAsync` in it. This batch changes no code here.

Read again beside the merged changes:
- **PC-FB45's rate policy**: `tellma-login` adds a partition to the limiter, which runs ahead of the
  request timeouts and `TimeoutAbortMiddleware`. PC-FB45 touches neither that middleware,
  `ProblemMapper` nor `TellmaProblemExceptionHandler`, so what counts as an abandoned request is as it was.
- **PC-FB45's confirmations**: `CheckSameCall` refuses a token of another call before the write runs, so
  no commit can precede that refusal. `WriteFlow.RunAsync` catches a warning and a conflict alone, so a
  lost result passes through it to `McpToolCallFilter`, which answers `committed-result-lost`. A
  conflict that costs an action its result after the commit arrives wrapped as a lost result, so it
  does not carry the instruction to save again. The two cases this batch raises as they are (work
  added too late to an API action's frame, a batch the method commits itself) are unchanged.
- **PC-FB46's loader**: an action's re-run goes through the same `ContextLoader`, so its lists are now
  matched by their rows. What `PersistAsync` refuses or faults does not depend on the loader.

| Check on the merged tree | Result |
|---|---|
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings, 0 errors |
| Tellma.Core.AspNetCore.Tests, PR-tier filter, in full | 1175 passed (PC-FB45's 1171 and this batch's 4) |
| Tellma.Core.AspNetCore.IntegrationTests, without the nightly, quarantine and live tests | 51 passed, both `RoleOperationTests` among them |
| Tellma.Core.Mcp.Tests, PR-tier filter, in full | 104 passed |
| Tellma.Core.Mcp.IntegrationTests, without the nightly, quarantine and live tests | 29 passed |
| Tellma.Core.Tests, PR-tier filter: Crud and Jobs | 911 passed |

No C# file was resolved by hand, so `dotnet format` was not run again. No database was dropped.
