# PC-FB08: Server fixes: racing locale write, Required nulls, proven-commit callbacks, schedule test isolation, error pattern

## Implementer notes

PC-FB08 is a fix batch (D-517) of five items: PC-F127, PC-F128, PC-F132, PC-F144 and PC-F136. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All five are fixed in
commit 1 on `pc/PC-FB08`; none is dropped.

### What was built

**PC-F127: the racing role save, membership edit and locale change** (test,
`test/core/Tellma.Core.IntegrationTests/Users/UserSelfServiceTests.cs`; un-quarantined)

- Ruling: the product is right, so the fix is in the test. Spec 0014 §7.1 and §7.6 have every batch
  guard the tenant's `permissions` tag and the caller's own PermissionsTag. A batch re-runs once
  after a moved tag. A second move is refused with StaleContextException (503, Retry-After), and
  the client never retries a write. In this race the locale change can see two legitimate moves:
  the role save bumps `permissions`, and the membership edit bumps Dee's PermissionsTag. If the
  second lands between the change's fresh connection and its re-run, the refusal is what the
  spec says. A locale write that ignored the permissions tag would deviate from §7.1 ("every
  batch"), and the guard is what keeps a demoted user from writing under stale grants.
- The test now accepts either outcome for the locale change:
  - It commits.
  - Or it is refused with a stale context whose dependencies name `permissions` alone. It wrote
    nothing, so the profile is unchanged, and the user's resubmission, once the writers settle,
    commits it.
- A refused change cannot have conflicted the membership edit, and the test asserts that. The
  assertions against deadlock and lock timeout are unchanged.
- The test loses `[Trait("Category", "Nightly")]` and its quarantine comment, so it runs in the PR
  tier again. It passed 5 of 5 in a row locally, and in the class runs.

**PC-F128: a null in a non-nullable editable reference property answered 500** (product,
`src/core/Tellma.Core/Crud/Save/RowRules.cs`, `SaveRun.cs`)

- `RowRules.Required` holds the properties that meet all of these:
  - the client writes them;
  - their column admits no null;
  - they are not defaulted;
  - their type can hold a null (a reference type or `Nullable<T>`).
- `SaveRun.CheckFilled` runs after the hook, beside the defaulted check. It now refuses a null in
  any of those properties as `Required`, at the row's path, with the `property` argument (spec
  0019 §9.4, spec 0015 §6.2).
- One exemption: a write-once property that an update leaves null was not sent, so it keeps its
  stored value.
- The errors are raised with the other validation errors, so nothing reaches the persist.
- Tests:
  - Unit, `SaveOperationTests`: a nameless row beside a named one is refused as `[1].Name
    Required` and no persist batch runs. A hook that fills the name lets the same save pass.
  - Integration, `CenterTests`: a nameless center saved beside a named one gets `[1].Name
    Required`, and neither row is written.
- 515 is not translated (deviation). Once this check runs, a 515 means a server defect, such as a
  hook that clears a column after validation. Translating it would mean parsing SQL Server's
  message text to recover a column, with no row path, so the defect would read as the user's
  error. It stays a 500 with its trace.
- An empty string in a non-nullable string column is not refused. Normalization keeps "" for such
  a column, and the table admits it. That matches the item, which is about nulls.

**PC-F132: proven-commit announcements and the idempotent re-run**

- (a) Saves, deletes and actions now run the announcements of a commit that only the probe proved.
  Files: `src/core/Tellma.Core/Data/Batches/IBatchProvenCommit.cs`, `DataBatch.cs`,
  `RecordingBatch.cs`, `Crud/Save/WriteRun.cs`, `SaveRun.Persist.cs`, `ActionRun.Persist.cs`,
  `DeleteRun.Persist.cs`, `Crud/Enlistment/OpenWriteFrame.Persist.cs`,
  `Settings/SettingsService.Save.cs`, `SettingsLog.cs`.
  - `IBatchProvenCommit` gains `RunProvenCommitCallbacks(Action<Delegate, Exception> failed)`, the
    seam D-263 left for the hosted sites. The failure handler now receives the failing delegate,
    so the CRUD runs log and count each failure by its component through the same
    `CallbackFailed` they use for ordinary commit callbacks. JobRunner and ScheduleTick are
    adjusted to the new signature.
  - `WriteRun` records the persist batch (`Persisting`) and, on a Committed verdict, runs its
    announcements once (`AnnounceProvenCommit`) before `AfterProvenCommitAsync`.
  - SaveRun, ActionRun and DeleteRun call these in their persist composition and their Committed
    catch.
  - The open write frame (enlisted writes) does the same through wrappers on `FrameRun`. The
    settings save, which owns its own batch, runs them too and logs a failure as
    `SettingsAnnouncementFailed`. Neither site was named in the item; both had the same gap.
  - The run stays with the batch's owner, never in the executor (D-258).
  - `RecordingBatch`, a participant's replayed view, refuses the call: it is never sent.
- (b) Files: `DataExecutor.cs`, `DataBatch.cs`, `Assignments/AssignmentsWriter.cs`.
  - An idempotent batch is re-run after an ambiguous send, not probed. When the re-run succeeds,
    the executor now marks the batch `RanAfterUnknownOutcome` before its commit callbacks run.
  - AssignmentsWriter's commit callback then announces `assignments.changed` to the whole tenant
    (empty UserIds), as it already does after a proven commit. The lost attempt may have closed
    or deleted the rows, and its parties appear in no result.
  - The meter is explained, not fixed (deviation). It records what the committed attempt
    reports. Nothing shows that the lost attempt committed or what it changed, so counting it
    would be a guess. An inline comment states this.
- (c) Files: `test/shared/Tellma.Testing.Entities/FixtureEntities.cs`, README.md, the
  `fixture-stacks.txt` golden, `EnlistmentDatabase.cs`, `EnlistmentPipelineTests.cs`.
  - The fixture `Shipment` is now `[Assignable]`, the only fixture entity that is both enlistable
    and fit to be assignable. The stack golden moves to match: the `assignable` capability, and
    the `assignments` and `permissions` extras.
  - A new EnlistmentPipelineTests test enlists the delete of one of two shipments from a widget
    save. It checks three things:
    - its assignments, open and completed, are deleted with the host's commit;
    - the other shipment's assignments stay;
    - one `assignments.changed` reaches the open row's assignee and assigner alone.
  - EnlistmentDatabase now records client events for it.
- Tests:
  - Unit, `SaveOperationTests`: a proven save runs its participant's announcements once, a failing
    one is counted under its component, and an ordinary save runs none.
  - Unit, `WriteOperationTests`: the same for a delete and an action.
  - Unit, `AssignmentsWriterTests`: a batch marked as re-run announces tenant-wide with zero
    counts.
  - Unit, `DataBatchAssemblyTests`: the failure handler receives the failing delegate.
  - Integration, `DataBatchFaultTests`: an idempotent write whose first attempt loses its
    connection commits on the re-run, and its commit callback sees the mark. A batch that commits
    the first time is not marked.
  - The scripted test batch now implements `IBatchProvenCommit`.

**PC-F144: ScheduleTests depended on order through the host's settings cache** (test,
`test/core/Tellma.Core.IntegrationTests/Jobs/JobRunDatabase.cs`, `ScheduleTests.cs`)

- Root cause:
  - `ResetAsync` restores the tenant's zone and bumps the settings tag, in SQL alone.
  - The host's tag snapshot learns a tag only when a batch reads the prelude.
  - The poll's system scope sets its context from the cached entry before any batch runs.
  - So, after a test that ticked under Asia/Riyadh, the next test's first tick evaluated the
    schedules in Riyadh.
- Fix: `ResetAsync` now ends with `RefreshSettingsAsync`. It runs one read batch on the tenant, so
  the host reads the tags as stored, then reads the settings through `ITenantSettingsCache`, so
  the stale entry reloads.
- Pinned order: a new test sets Riyadh and ticks, so the host holds Riyadh. A scope begun after
  that sees a +3 h offset. The test then resets and asserts that the first tick initializes the
  built-in in the restored zone. The shared first-tick assertion moved into
  `FirstTickInitialisesTheBuiltInAsync`, used here and by the uninitialized built-in test. With
  the refresh commented out, the new test failed: it expected 22:00 UTC (01:00 Riyadh), not
  01:00 UTC. With the refresh in place it passes, and ScheduleTests passes 23 of 23.

**PC-F136: the generic error view printed an ICU pattern unformatted** (product,
`client/projects/core/tellma-core-ui/i18n/tm-icu.ts`)

- Root cause: the server's arithmetic message selects on `{reason}` with keys such as
  `divide-by-zero`. The interpreter's case-key pattern excluded every Pattern_Syntax character,
  and the hyphen is one. So the message failed to parse, and the interpreter returns a malformed
  message raw. The view itself was right.
- Fix: a case keyword may now hold a hyphen (`/=\d+|(?:[^\p{Pat_Syn}\p{Pat_WS}]|-)+/uy`). A
  hyphen has no meaning between cases, so nothing else parses differently. The module's TSDoc
  names this as the interpreter's one extension.
- Every server message that selects on a hyphenated reason was affected in the same way, for
  example `no-grant`, `outside-filter`, `restricted-path`, `unknown-enum`, `enum-source` and
  `too-many-pixels`. They all format now.
- Tests:
  - `tm-icu.spec.ts`: a select over hyphenated keys picks its case and falls back to `other`.
  - `tm-error-state.spec.ts`: a validation problem whose item is `Query.ArithmeticFailed` with
    `{ reason: 'divide-by-zero' }` renders the formatted sentence in the error state, with the
    string supplied as a distribution string.

### Deviations

- PC-F127 is fixed in the test only; the stale-context refusal is the spec's behavior.
- PC-F128: 515 is not translated; empty strings are not refused.
- PC-F132(a) also covers the open write frame and the settings save, beyond the three runs named.
- PC-F132(a) changes `IBatchProvenCommit`: `RunProvenCommitCallbacks` is now on the interface, and
  its failure handler receives the failing delegate.
- PC-F132(b): the tenant-wide event is the fix; the meter's undercount is explained, not fixed.
- PC-F132(c) makes the fixture `Shipment` assignable, which moves the stack golden.

### Open risks, and what reviewers should examine hardest

- **`RowRules.Required`'s scope.** Any hook that relies on filling a non-nullable client-written
  property *after* `PreprocessAsync` will now be refused, for example in a later validation or
  persist participant. I found none in Core, GL or the fixtures; the Core and GL unit suites and
  the save, delete, action, enlistment, job, schedule, assignment and settings integration classes
  pass. Check `Written(...)` and the WriteOnce exemption against spec 0015 §6.2. No rig fixture
  has a non-nullable write-once reference property, so the exemption has no test.
- **`RanAfterUnknownOutcome`** is set only when a later attempt succeeds after an ambiguous one.
  Check that it cannot be set for a batch that was probed, since probed batches are not re-run.
  Also check that every commit callback which reads results tolerates a re-run that finds nothing.
  Only AssignmentsWriter reads the mark today.
- **The proven-commit run in the open write frame** goes through `FrameRun`'s wrappers. Check that
  an enlisted participant's view (a RecordingBatch) can never reach `RunProvenCommitCallbacks`.
  The frame records the sent batch, not a view.
- **The ICU hyphen extension** is a departure from strict ICU syntax. Translators' tools that
  validate strict ICU would reject the server's own keys anyway, so the extension makes the
  client agree with the server's resx.
- **For the orchestrator:**
  - The F127 ruling: a locale write keeps depending on the permissions tag.
  - The other hyphenated messages that were also broken (above).
