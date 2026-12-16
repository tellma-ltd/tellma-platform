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

## Review 1

Reviewed commit 37f848f3 by reading the diff, the touched tests and specs 0012 §6.5, 0014 §7.1/§7.4/§7.6,
0015 §6.2/§6.3/§8, 0019 §9.3/§9.4, 0020 §7.3/§7.6 and 0028 §3.3. Nothing was built or run (D-424);
the two flake findings can only be settled by CI or a repeated run, as noted in each.

Judged and accepted without a finding:

- PC-F128: the Required set (`Written`, column NOT NULL, not `[Defaulted]`, CLR type can hold null)
  runs after the hook, so a hook that fills late passes. `[Required]` attributes are refused earlier,
  at step 1 (SaveShape), so no duplicate errors. The write-once exemption matches §6.2 and
  CheckOwnership's restore. Value types are left to the import's own check
  (ImportSession.Resolve.cs:619), which this complements for §9.4. I found no Core hook or validator
  that fills such a property after RT1: Report.DefinitionJson is only normalized when non-null. Not
  translating 515 and keeping "" are sound.
- PC-F132(a): every sent batch is Sealed and never `_broken`, so `RunProvenCommitCallbacks` cannot
  throw in a Committed catch. The last composition is the one sent. Participants' announcements reach
  the real batch through RecordingBatch's replay, wrapped so a failure is counted by its component.
  Only batches that carry a CRUD save declare a probe (DataBatch.Saves.cs:147), so no other persist
  site can surface Committed.
- PC-F132(b): `unresolved` is set only on `Rerun` of an ambiguous writing attempt. Probed batches set
  `notCommitted` instead, so they are never marked. The tenant-wide `assignments.changed` carries no
  data and follows the existing proven-commit precedent, so the over-announcement is harmless.
- PC-F132(c) and PC-F136: correct. A hyphen is Pattern_Syntax in ICU, the key regex still excludes
  `{`, `}` and whitespace, and `=N` and `offset:` parse as before.

### Findings

**R1-1 (major) — PC-F127: the un-quarantined race test can still fail on a stale-context refusal that
names no tag.**
`test/core/Tellma.Core.IntegrationTests/Users/UserSelfServiceTests.cs:376` asserts that a refused
locale change names exactly `[permissions]`. GuardedBatchRunner has two second-failure paths:

- The prologue-guard path (`Stale(premises, result)`) names `permissions`. This is the one CI saw.
- The persist re-check path (spec 0014 §7.4, `50412`) throws
  `Thrash(user, purpose, new StaleContextException([]))` (`src/core/Tellma.Core/Access/GuardedBatchRunner.cs:107`),
  with empty dependencies.

This race reaches the second path readily. The re-check reads the `permissions` tag row and Dee's
`UserStamps` row under REPEATABLEREAD or UPDLOCK (PersistChecks.cs GuardLoop). It waits on the role
save's XLOCK or the membership edit's lock, then sees the moved tag once that writer commits.

- **Scenario:** attempt 1 fails the prologue guard; attempt 2 passes its prologue, then blocks in the
  re-check behind the membership edit and throws 50412. The test then fails on `Expected
  ["permissions"], Actual []`. That is a red PR-tier run in the serial queue. The 5/5 local passes
  cannot rule this out; only repeated CI runs can.
- **Fix:** accept any StaleContextException whose dependencies are empty or name only `permissions`,
  for example `Assert.All(stale.Dependencies, d => Assert.Equal(VersionTagNames.Permissions, d.Name))`.
  Alternatively, have the 50412 thrash name `permissions`, which spec 0014 §7.6 allows.

The ruling itself is right: §7.1 and §7.6 make the refusal the specified behaviour, and §7.4 always
guards `permissions`. No product defect is hidden there.

**R1-2 (major) — PC-F144: the test-side fix hides a scheduler defect (D-011).**
`src/core/Tellma.Core/Jobs/ScheduleTick.cs:134` reads the tenant zone from the poll scope's context
before the guarded persist. Lines 140-145 compute every firing (`jobs`, `next`) from it, and the
compose lambda at 197-230 only replays those precomputed lists. Here is what happens when the host
holds stale settings, which is exactly what the test reproduced:

- The persist's `ForSystem` premise expects the context's (stale) settings tag, so the guard fails.
- The runner refreshes the context (`RefreshAsync`) and recomposes once (spec 0014 §7.6).
- The recomposed batch still carries NextDueAt and occurrences computed in the old zone, and it
  commits.

In production this is a multi-instance settings change: instance A saves a new tenant zone, and
instance B's next tick commits each tenant-zone schedule's next due time in the old zone.

- **Impact:** a schedule fires once at the wrong instant, or skips. Spec 0020 §7.3 says the tenant
  zone is "read at fire time so a settings change takes effect at the next tick".
- **The test-side fix:** `JobRunDatabase.RefreshSettingsAsync` makes the host current before each
  test. That removes the order dependence and with it the only test that exposed the defect.
- **Fix:**
  - Compute the firings inside the compose callback from the accessor's current context, which the
    runner refreshes before it recomposes. That is CPU only, so it fits "compose performs no I/O".
    Keep the administrators lookup outside.
  - Pin the defect with the new test minus the fixture refresh: move the zone in SQL, tick, and
    expect the restored-zone time.
  - If the orchestrator would rather not widen this batch, open a new fix row for the product defect
    and keep this test change.

**R1-3 (minor) — PC-F132(a): two of the five new proven-commit sites have no test.**
The open write frame (`src/core/Tellma.Core/Crud/Enlistment/OpenWriteFrame.Persist.cs:160`, through
`PersistingOf` at 225) and the settings save (`src/core/Tellma.Core/Settings/SettingsService.Save.cs:261,316`)
now run announcements. No test fails if either call is removed, or if `PersistingOf` is dropped from
`ComposeAsync`. No test in the repo raises a Committed verdict on either path.

- **Scenario:** a later refactor drops `_run.PersistingOf(batch)`. The open frame then silently
  announces nothing on a proven commit, which is the original PC-F132 gap, and every suite stays
  green.
- **Fix:**
  - Add a unit test per site, as was done for save, delete and action: fail the persist with
    `DataAccessAmbiguousException(…, CommitVerdict.Committed)`, then assert one run of a registered
    announcement.
  - For settings, also assert that a failing announcement logs `SettingsAnnouncementFailed` and that
    the save still answers.

**R1-4 (minor) — PC-F128: two of the rule's branches are untested.**
`src/core/Tellma.Core/Crud/Save/SaveRun.cs:440` exempts a write-once property that an update leaves
null. No test covers it, and the implementer's notes say so. Spec 0019 §9.4 also says a blank cell
in a non-nullable column fails the pipeline's Required at that cell, and no import test covers that
for a reference-type column. That is now the pipeline's path (the import raises Required itself only
for value types).

- **Scenario:** dropping `row.IsNew ||` makes every update that omits a write-once string refuse as
  Required, and the unit suite stays green. Production's Schedule.HandlerKey is exactly such a
  property: non-nullable and write-once.
- **Fix:**
  - Add a non-nullable write-once string to the scripted save model, or use Schedule.HandlerKey in
    ScheduleRulesTests. Assert that an update sending it null passes and keeps the stored value,
    while an insert sending it null is Required.
  - Add one Excel import case: a blank Name cell on an update row is `Required` at that cell.

### Responses

All four findings are fixed in the commit `PC-FB08: fix1`.

- **R1-1 (fixed).** The race test now accepts a stale-context refusal whose dependencies are empty
  or name only `permissions`:
  `Assert.All(stale.Dependencies, d => Assert.Equal(VersionTagNames.Permissions, d.Name))`.
  - An empty list is the persist re-check's thrash (spec 0014 §7.4, 50412); `permissions` is the
    prologue guard's.
  - The comment above the test now names both paths.
  - The product is unchanged.
  - The test passed 10 of 10 in a row locally.
- **R1-2 (fixed in the product).** `ScheduleTick.FireAsync` now computes each schedule's firing
  inside the persist's compose callback, from the request context the runner refreshes before it
  recomposes. A batch recomposed under moved settings therefore fires in the zone it commits under
  (spec 0020 §7.3).
  - Before the runner, each row's expression and own zone are parsed once, so an unusable row is
    logged once. A schedule without its own zone takes the tenant's zone at compose time.
  - The administrators lookup stays before the runner. It runs when the pre-compose firings pause a
    schedule. Pausing does not depend on the zone: an inactive owner, a retired handler, or an
    expression with no occurrence left, which, having no year field, has none in any zone. So the
    composed firings pause the same schedules. A comment states this.
  - Compose is CPU only. `Plan` (static) builds the jobs, next states, pauses and notices from
    the composed firings.
  - `Observe` reads the last composed firings. It now also logs `SchedulerHandlerUnknown`, so a
    recomposition does not log it twice. The warning now follows the persist rather than coming
    before it, so a tick whose persist fails no longer logs it.
  - The fix stayed small: one method split into `Compute` and `Plan`, with no change to the
    statements or the batch's shape.
  - Pin: a dedicated test,
    `A_tick_on_a_host_that_still_holds_the_tenants_old_zone_fires_in_the_zone_its_batch_commits_under`.
    It does the following:
    - It moves the zone to Riyadh and ticks, so the host holds Riyadh.
    - It then, in SQL alone, moves the zone back to UTC, bumps the tag and uninitialises the
      built-in.
    - It asserts that the next tick initialises the built-in at UTC's 01:00.
    - Against the previous `ScheduleTick.cs` (swapped in temporarily) it failed: it expected
      22:00 UTC, which is 01:00 in Riyadh.
  - The fixture's `RefreshSettingsAsync` stays, for test isolation. ScheduleTests passes 24 of 24.
- **R1-3 (fixed).**
  - Open write frame: `EnlistmentTests` adds
    `An_open_frames_persist_whose_commit_only_the_probe_proved_runs_the_announcements_its_groups_registered_once`.
    An API action's frame enlists a note whose contribute hook registers an announcement (through
    the participant's replayed view). The persist fails with a Committed verdict. The test asserts
    one run and one persist.
  - Settings save: there is no unit rig for the settings service, so this is an integration test,
    `SettingsServiceTests.A_save_whose_commit_only_the_probe_proved_runs_its_announcements_once_logs_a_failing_one_and_still_answers`.
    - A decorating runner lets the persist commit, adds a counting and a failing announcement, and
      then throws `DataAccessAmbiguousException(Committed)`.
    - The test asserts that the save answers from its closing reads, the counting announcement ran
      once, and one `SettingsAnnouncementFailed` error was logged.
    - `SettingsDatabase.CreateInstance` gains an optional `configure`.
- **R1-4 (fixed; the import path already refused it).**
  - Write-once exemption: the pipeline save model's document gains `Source`, a non-nullable
    write-once string that defaults to "manual".
    `SaveOperationTests.A_null_write_once_value_whose_column_admits_none_is_required_on_insert_and_on_update_keeps_the_stored_one`
    asserts two things:
    - an insert sending null is `[0].Source Required`;
    - an update sending null passes, and the stored "import" stands after the round trip.
  - Import: `ExcelSynchronousImportTests.An_update_leaving_a_name_cell_blank_is_refused_as_required_at_its_cell_and_writes_nothing`.
    A blank Name cell on an update row is `Required` at that cell (row 2, the Name column), and the
    stored name is unchanged. The import maps the pipeline's error to the cell, so no product
    change was needed.
