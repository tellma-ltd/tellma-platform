# PC-FB46: One consistent permission set through a save

## Implementer notes

PC-FB46 is a fix batch of three items, done in this order: **PC-F298** (#71 item 8a with #72 item 8),
**PC-F299** (#71 item 8b) and **PC-F300** (#71 item 7). Base 0ba9ad665. No item was dropped. No client
file, migration or `docs/` file changed.

### PC-F298: a save is authorized under one set of decisions

**The defect.** Every batch is composed for the set its prologue confirms, and a moved permissions tag
recomposes the batch. The pre-check on round trip 1 (before image, `Save` count) and the post-check in
the persist could therefore use different filters. A row in branch A could move to branch B while the
grant changed from "A only" to "B only", though neither set allows the move.

**What was built.** `Crud/Save/JudgedAccess.cs` holds what one write was judged under. `WriteRun` owns
it, and saves, deletes, entity actions and open frames all go through it.

- **Decisions relied on.** The outcome and filter are kept when a round's *result* is read, so a
  recomposed round leaves nothing of its refused composition. Kept: the targets' `Read` and grant
  decisions (`WriteRun.ComposeTargets`), a new or changed reference's `Read`
  (`SaveRun.CheckReferences`) and a visible load's `Read` (`WriteRun.ReadDecision`).
- **At the persist** (`EnsureJudgedUnder`): every kept decision is taken again for the connected user.
  A different outcome or filter is `StaleContextException`, naming the permissions tag. Filters are
  compared by reference, then by their structural text (`QueryStatementKey`). Narrower and wider are
  not told apart.
- **At a later round** (`EnterRound`): the same comparison, before the round is sent.
- **A set that moved during a round with no decision changed** commits, but the write's own validators
  first run again in memory. They started under the set before. This closes a gap: `RoleAccessRules`
  and `UserAccessRules` read the caller's set before awaiting the round.
- **Enlisted groups:** their validators never run again, so the persist is stale when the permissions
  tag moved since their first answered round, or the caller's own grants changed since they started.
  Before, it compared with the persist's previous composition only, so a set that moved during a round
  was missed. My first version refused on any tag move since the start. The tenant's tag moves with
  every role edit, so a user with an older cached set was refused on their next import start
  (ExcelBackgroundTests caught it). A first round recomposed with the caller's grants unchanged commits.
- **An open frame** notes the scope's set as it admits its first group, before that group's validators
  start (R1-1). What the work read before it enlisted judged no group, so it makes nothing stale.
- **"The same set"** means the same user and the same two version tags, not the same object, since an
  instance reloads an aged set as a new object.
- **`IPayloadScopedValidator`** keeps its exemption: `SaveRun.Validates` is unchanged.
- **The unit rig** (`QueryRig`) now gives each caller's set its own tag, and composes a scope's later
  batches for the refreshed caller, as the real connection does.
- **Cost:** in memory only. No round trip, lock or recheck was added.

**When a write is not held to its target decisions** (`RechecksTargets`): a delete, and an action whose
all-or-nothing update runs with no row marked before it, each only when no group is enlisted
`BeforeHost` (R1-4). Those statements apply both fresh filters to every target inside the transaction
before anything is written. An action that marks rows, that updates conditionally without a refusal
code, or that only appends statements is held to them, as is any delete or action a group precedes.

A revoked `Save` stays 403 `NoGrant`, not stale.

### PC-F299: write always implies Read

`AccessComposition.Finish` lets a criterion of any action join a `Read` decision with its own filter,
unioned with every other `Read` grant. A filter that several criteria share joins once, and every
criterion behind it is listed. The caller's decision, `EvaluateForAsync`, the holders and the client
summary all compose through this method, so they agree without other changes. Tests per surface:

| Surface | Test |
|---|---|
| Decision and explanation | UserAccessDecideTests, `A_criterion_of_another_action_implies_reading_…`, `A_read_joins_a_filter_…` |
| Caller, another user, client summary (`MeEnvelope`) | AccessEvaluatorTests, `A_criterion_of_a_writing_action_implies_reading_…` |
| Holders | HoldersComposerTests, `A_criterion_of_a_writing_action_reaches_everyone_…` |
| Share audience (its own test for "everyone reads", changed in R1-3) | ReportAudienceTests, `A_bespoke_criterion_of_another_action_…` |

The two tests that pinned the opposite are reversed: UserAccessDecideTests (`…_implies_no_read`) and
SaveOperationTests (`A_caller_saving_through_a_criterion_alone_…`), which now reads its rows back.

### PC-F300: a sensitive Read's assurance through a save

- **Up front, once.** `SaveRun.EnsureReadAssurance` runs after the `Save` grant and before anything is
  sent. If the stack's `Read` is sensitive and the payload updates a row, or `ReturnEntities` is true,
  it asks for the step-up. The bar is the one a sensitive `Save` asks for, so one step-up meets both.
- **A create with `ReturnEntities = false`** asks only for `Save`'s assurance.
- **`ModifiedByName`** is null when `core.User` `Read` is sensitive and the session is below the bar, in
  every conflict that names a modifier: a save's two paths, `me/save`, a settings save's two paths, and
  a delete's and an action's (R1-2). None of them asks for a step-up. A save's round-trip-1 path then
  also skips the names' round trip.
- **After the commit** nothing asks. The read-back and the proven-commit read never check assurance.
- Reference checks and visible loads already asked, and are unchanged. The system and enlisted groups
  stay exempt from the up-front check.

### What a caller could try, and the test that covers it

| Attempt | Answer | Test |
|---|---|---|
| Move a row from branch A to B while the grant moves from A only to B only | Stale, row unchanged; the retry is 403 | SavePersistTests `A_row_never_moves_…` (real SQL); SaveOperationTests `An_update_judged_under_one_save_filter_…` |
| The same with the grant widened to everything, or narrowed from everything | Stale | Same theory, the two null cases |
| Update a row seen under a `Read` filter that has since moved | Stale | `An_update_loaded_under_one_read_filter_…` |
| Commit a reference that was visible only under the old grants | Stale; an unchanged reference commits | `A_reference_admitted_under_one_read_filter_…` |
| Rely on a visible load answered under the old grants | Stale | `A_visible_load_answered_under_…` |
| Have the set move between two rounds of one validator | Stale before the persist when it decides the rows otherwise; else the validator runs again | The two `A_later_validation_round_…` tests |
| Pass a check that read the old set before round trip 1 | The check runs again under the new set | `A_validator_that_started_before_…`, `A_validator_whose_verdict_changes_…` |
| Enlist a validated group and have the set move on either of its rounds | Stale, unless it was the first round and the caller's grants stayed | EnlistmentTests `A_group_a_validator_judged_…` |
| Use an action's `Save` or bare statement to write under moved filters | Stale | WriteOperationTests `An_action_recomposed_for_other_filters_…` |
| Have a group write ahead of a delete's or an action's own check under moved filters | Stale; behind it, commits | EnlistmentTests `A_delete_or_an_action_recomposed_…` |
| Rely on a visible load in a delete or an action whose grants then move | Stale | WriteOperationTests `A_visible_load_a_delete_or_an_action_…` |
| Have an API action's own read move the set between enlisting and persisting | Stale, whether or not the group's validator loads; a read before the enlistment commits | EnlistmentTests `An_api_action_whose_own_read_moved_…` |
| Update a sensitive stack's rows through a background import | Refused at that chunk; the chunks before it stay and are listed | ExcelBackgroundTests `A_chunk_of_updates_…` |
| Read more than a write criterion admits | Only its own filter's rows | UserAccessDecideTests, SaveOperationTests |
| Learn stored values of a sensitive stack through an update's refusals or read-back | Step-up, nothing sent | SaveOperationTests.Assurance, SavePersistTests `A_stack_whose_read_is_sensitive_…` |
| Hide an update among creates | Step-up | `A_payload_that_updates_one_row_among_creates_…` |
| Learn a colleague's name from a conflict | Name left out | SaveOperationTests `A_conflict_leaves_out_…`; WriteOperationTests `A_conflict_of_a_delete_or_an_action_…`; UserSelfServiceTests `A_stale_profile_edit_…`; SettingsServiceTests `A_settings_conflict_…` |

### Deviations

1. **PC-F298:** 0015 §5.1 and §9 and 0014 §5.3 recompose under the fresh grants and commit; 0018 §3.3
   describes the escalation check over that. A persist or later round whose decisions differ is now
   stale. This replaces the interim rule of D-116 R2-2 and PC-074's deviation 19.
2. **PC-F299:** 0014 §5.2 steps 2 and 5 and its decision record 11 say a criterion grants its own action
   alone; 0015 §6.9 refuses the read-back of a save made through one. Both are now the opposite. 0033
   §5's audience counts everyone as a reader only for a criterion on `Read` or `*`; for a `Read` it now
   takes a criterion of any action.
3. **PC-F300:** 0014 §4.3 and 0015 §§6.9, 7.4, 8 and 9 ask only `Save`'s assurance and always name the
   modifier (0015 §8). The conflicts of a delete, an action, `me/save` (0018 §3.5) and a settings save
   follow the same departure.

ARCHITECTURE.md says nothing on these points, so it needed no change.

### Accepted limit

- **A membership window that opens or closes during a write is not seen as a moved set** (R1-5, ruled
  acceptable). It moves no version tag and leaves the caller's grant list equal, so the validators do
  not run again and an enlisted group is not refused. The row decisions kept by `Rely` are taken again
  at the time of each batch, so they do see it. The exposure is one save's duration: a save is judged
  at the time it checks. `JudgedAccess`'s remarks say so.

### Open risks

- **More "stale, retry" answers.** A user whose grants change mid-save may now get a stale answer that
  succeeds on retry. A user whose grants changed since their set was cached also gets it on the first
  write that carries a validated enlisted group.
- **A group's comparison trusts the caller's grants alone** for what its validators read before their
  first round. A validator that reads another user's set there is not covered. None does today.
- **An action's method is not a validator.** It is never run again, so a decision it takes itself from
  the caller's set is not re-taken. This is the existing rule for methods. A moved set that changes no
  recorded decision replays the method's work.
- **An action with an outside effect** (an invite calls the identity server before the persist) can now
  end stale after that effect, if the decisions moved. A retry repeats the call. Ruled acceptable: the
  worst case is a second email.
- **A read's SQL grows** for resources with criteria on several actions. Reports and dashboards gain the
  share-to-edit and owner filters beside their read filter. Jobs and Excel share one filter and gain
  nothing. No timing was measured.
- **A distribution's own criteria can widen Read**, as the ruling intends. In core each resource's `Read`
  criterion already covered its others.
- **A job's completion batch** is composed for no user, so nothing is compared there, as before.

### For the orchestrator

The first, third and fourth are filed by the orchestrator as one GitHub issue, outside this batch.

- Deletes and actions load targets under `Read` and do not ask for a sensitive `Read`'s assurance: the
  ruling names saves only. Their conflicts do leave the modifier's name out below the bar.
- An import job cannot update rows of a stack whose `Read` is sensitive: a job's scope has no sign-in,
  so the chunk is refused as `Excel.Import.StepUpRequired`. This batch did not cause that: such a chunk
  already reads its rows through `GetByIdsAsync`, which asks for the same assurance. Chunks of creates
  committed before it stay, and the result lists their rows. The up-front check at `import/start` goes
  to issue #120.
- The MCP save tool refuses a sensitive `Save` in advance, but not a sensitive `Read`. Such an update
  reaches the pipeline and is answered with the step-up problem.
- `ModifiedByName` is shown without checking the caller's `core.User` `Read` *grant*, as before.

### What to examine hardest

1. `JudgedAccess`: whether any path sets `_began` too late (R1-1 was one); whether `JudgedAllUnder` is right to commit
   a validated group after a first round recomposed with equal grants; and whether `RechecksTargets` is
   ever true for a write that does not check every target before it writes.
2. `ActionRun.Judged.cs`: the condition that decides which actions are held to round trip 1.
3. `AccessComposition.Finish`: criteria are deduplicated by rendered text, which assumes that two
   criteria with one text are one filter.
4. `SaveRun.EnsureReadAssurance`: whether anything of a sensitive stack leaves a create that returns no
   rows.

### Checks run

| Check | Result |
|---|---|
| **The implement commit (1f2b9044f)** | |
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings |
| `dotnet format Tellma.slnx --verify-no-changes` | exit 0, nothing to format (only the workspace-load notice) |
| Tellma.Core.Abstractions.Tests, in full, PR-tier filter | 1070 passed |
| Tellma.Core.Tests, in full, PR-tier filter | 7612 passed, 2 skipped (41 min on a loaded machine) |
| Tellma.Core.IntegrationTests (container): SavePersist, SavePipeline, EnlistmentPipeline, DeleteActionPipeline, ExcelBackground, UserIdentityAction | 104 passed |
| Tellma.Core.IntegrationTests (container): AccessEvaluation, AccessService, HoldersConformance, AssignmentRead, Sharing, Dashboard, RoleExtras, Crud.Conformance | 192 passed, 39 skipped (conformance cases a stack does not serve) |
| **Review 1 fixes** | |
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes` on Tellma.Core, Tellma.Core.Tests and Tellma.Core.IntegrationTests | exit 0 each |
| Tellma.Core.Tests, PR-tier filter: the Access, Crud, Settings and Users namespaces (not the full project again) | 1342 passed |
| Tellma.Core.IntegrationTests (container): UserSelfService, SettingsService, ReportAudience, EnlistmentPipeline, DeleteActionPipeline, SavePersist, UserIdentityAction | all passed |
| Tellma.Core.IntegrationTests (container): ExcelBackground | 32 passed |

In the round's first integration run (167 passed, 1 failed), the new import test failed because it
imported in insert mode, which updates nothing. I corrected the test to upsert by `Id`.
An earlier integration run failed two tests, both on a rule of mine that was too strict:
ExcelBackgroundTests `A_row_refused_in_the_second_chunk_…` (the tag move described above) and
UserIdentityActionTests `A_persist_recomposed_with_a_cold_id_buffer_…` (a later round refused though no
decision changed). I changed the rule, not the tests. No nightly-tier test was run, and no client check,
since no client file changed.

## Review 1

### Findings

Commit 1f2b9044f, read against its base 0ba9ad665. Everything below comes from reading; no build or
test was run. Counts: 0 blocking, 1 major, 5 minor. Paths without a folder are under
`src/core/Tellma.Core/`.

**R1-1 (major, PC-F298): an open frame notes its starting permission set too late, so a group judged
under old grants can commit.**
`Crud/Save/JudgedAccess.cs:65` and `:96`; `Crud/Enlistment/OpenWriteFrame.cs:125`;
`Crud/Save/SaveRun.Enlisted.cs:153`.
Saves, deletes and entity actions call `NoteAccessAsync` before their validators start. `FrameRun` never
does, so `_began` is filled by `??=` when the frame's first round or persist is composed. An enlisted
group's validators start earlier, inside `EnlistSaveAsync`.
- *Failure:* an API action enlists a role or user save. `RoleAccessRules.cs:138` reads the caller's set
  T0 (likewise `UserAccessRules`) and waits for the round. Before `PersistAsync`, the method makes any
  guarded read. Its prologue finds the tag moved, and the scope's connected user now holds T1. The
  round is composed and answered for T1, so `_began` and `_answered` are both T1. The persist for T1
  matches them and commits a group whose escalation check used T0. A group that needs no round has the
  same gap at line 96, where `JudgedAllUnder` returns true because `_began` is null.
- *Reach:* no API action in this repository reads between enlisting and persisting, so this needs a
  distribution's action. It fails open, on the check the item exists to protect.
- *Fix:* note the scope's set when the frame admits its first group, before that group's validators
  start. Do not note it when the frame opens: an action that reads before it enlists, as `SaveMeAsync`
  does, would then go stale for nothing. Add a test: enlist a validated group, make a read that
  recomposes for other grants, then persist; expect stale. Repeat with a group that loads nothing.

**R1-2 (minor, PC-F300): three conflict paths still name the modifier below the users' read bar.**
`Users/UserService.Me.cs:106` (`me/save`), `Settings/SettingsPatchMerger.cs:102` and `:163`, and
`Settings/SettingsService.Save.cs:372`. A delete's and an action's `FailureContext()` do not set
`WithholdsModifierNames` either (`Crud/Delete/DeleteRun.Persist.cs:421`,
`Crud/Actions/ActionRun.Persist.cs:506`).
- *Failure:* `core.User` `Read` is marked sensitive and the session is below the bar. A stale `me/save`
  or settings save answers with the colleague's name. The new text on
  `ConcurrencyConflict.ModifiedByName` says it is null there, and the notes claim both conflict paths.
  The notes disclose deletes and actions, but not `me/save` or settings, which are saves.
- *Fix:* apply `MeetsReadAssurance(CoreResources.User)` at these sites, with a test for `me/save` and
  one for settings. For deletes and actions, set the flag or narrow the XML text.

**R1-3 (minor, PC-F299): the share audience does not apply the new rule.**
`Sharing/AudienceResolver.cs:226-231`.
`Target` decides that everyone reads a data securable only from a criterion on `Read`, `*` or the
securable's own action. A criterion on any other action now gives `Read` too, so the rule is not applied
in every consumer, and the audience disagrees with the evaluator and the holders.
- *Failure:* a distribution's resource has only a `Save` criterion. Every user now reads through it, but
  the share dialog counts them in `CannotRead` and warns that they cannot see the data. No core resource
  is affected, since each core provider also has a `Read` criterion. The error is a false warning, never
  a leak.
- *Fix:* when the securable's action is `Read`, accept a criterion of any action. Add a case beside
  `ReportAudienceTests`' bespoke-criterion test. This also departs from 0033 §5's audience text ("a
  bespoke criterion with the action `Read` or `*`"), so list it under Deviations.

**R1-4 (minor, PC-F298): `RechecksTargets` ignores groups that write before the host's statement.**
`Crud/Actions/ActionRun.Judged.cs:20`, `Crud/Delete/DeleteRun.cs:147`.
The exemption rests on the update or delete checking every target before anything is written. Both runs
compose their `BeforeHost` groups first (`ActionRun.Persist.cs:225`, `DeleteRun.Persist.cs:261`).
- *Failure:* the filter moves from A to B, and a `BeforeHost` group writes a row the filter navigates
  to. The host's check then reads the state after that write and passes, though neither set admitted
  the target as it was stored. This is the hole the `_marked.Length == 0` condition closes for marked
  rows.
- *Fix:* return true only when no `BeforeHost` group is enlisted; otherwise hold the write to round
  trip 1's decisions. Add one test for an action and one for a delete.

**R1-5 (minor, PC-F298): a membership window that opens or closes during the write is not seen for
validators and groups.**
`Crud/Save/JudgedAccess.cs:127` and `:136-144`.
`Moved` and `JudgedAllUnder` compare version tags and the raw grant list. A window's end moves no tag and
leaves the list equal, because the list carries the window's dates. The row decisions kept by `Rely` are
taken again at the current time, so they do catch it.
- *Failure:* a caller's administrator membership ends between the escalation check and the persist. The
  check does not run again, and an enlisted group is not refused. The exposure is one save's duration.
- *Fix:* also compare which grants are current at the two instants, in memory; or record this as an
  accepted limit in the notes and in the class comment. Neither is done now.

**R1-6 (minor, tests): attacker cases without a test.** Beyond the tests asked for in R1-1 to R1-5:
- a visible load relied on by a delete or an entity action whose grants then move (only saves have one);
- an import job on a stack whose `Read` is sensitive, with a chunk of creates and then a chunk of
  updates. It should record the refusal with the first chunk's committed rows.

#### Answers to the orchestrator's questions

- **The enlisted-group rule is right for pipeline hosts, and so are the two integration tests.** A group
  commits only when the persist's tags equal those of its first answered round and the caller's grants
  equal those its validators started with. The tenant tag moves with every role edit, so refusing on the
  tag alone would refuse callers whose own grants never changed. R1-1 is the gap for open frames.
- **Decision comparison is sound.** The structural text separates different filters, and equal criteria
  render alike, so an ordinary save does not go stale.
- **No round trip, lock or recheck was added.** `NoteAccessAsync` reads the scope's connected user.
- **The owner's branch A to B test exists**, on real SQL: `SavePersistTests.A_row_never_moves_…`.
- **An invite that ends stale is safe to retry.** The identity server answers a repeated call as already
  invited or active; the worst case is a second email.
- **PC-F299 is a real union.** Unrestricted absorbs it, and `Finish` serves the caller, other users, the
  holders and the client summary. R1-3 is the one consumer outside it. The two reversed tests assert the
  new rule and its filter.
- **PC-F300 asks once, before anything is sent, and never after a commit.** A create that returns no rows
  is not asked.
- **A background import can half finish, but this commit did not cause that.** A chunk with updates
  already needed the `Read` assurance, because `HydrateAsync` reads through `GetByIdsAsync`. Chunks
  committed before the refusal stay, and the result lists their rows. The notes' "now refused" is
  therefore not new. The check at `import/start` they suggest is still worth filing.
- **AGENTS.md rules:** no violation found in XML docs, messages or test names. ARCHITECTURE.md says
  nothing on these points.

#### Merge with PC-FB44 (e90ed210d)

A trial merge conflicts only in `test/core/Tellma.Core.Tests/README.md`. These lines merge by themselves
but need a look, because both items edit the same methods:
- `Crud/Actions/ActionRun.Persist.cs`: the start of `ComposePersistAsync` (about 193-218). Keep
  `MustRevalidate` and `EnsureJudgedUnder` before `ComposeEnlistedAsync`.
- `Crud/Actions/ActionRun.Rounds.cs:107`: the `Enlistments` override, inside a file PC-FB44 rewrites.
- `Crud/Enlistment/OpenWriteFrame.Persist.cs`: about 234-265 and 319-347 (`Prepare`, `FrameRun`).
- `Crud/Enlistment/OpenWriteFrame.cs:125`: the `FrameRun` constructor call.

#### Tests that fail if a rule breaks

| Item | Tests |
|---|---|
| PC-F298 | `SavePersistTests.A_row_never_moves_…`; `SaveOperationTests` `An_update_judged_under_one_save_filter_…`, `An_update_loaded_under_one_read_filter_…`, `A_reference_admitted_…`, `A_visible_load_answered_…`, `A_later_validation_round_…`; `EnlistmentTests.A_group_a_validator_judged_…`; `WriteOperationTests.An_action_recomposed_for_other_filters_…` |
| PC-F299 | `UserAccessDecideTests` `A_criterion_of_another_action_implies_reading_…`, `A_read_joins_a_filter_…`; `AccessEvaluatorTests` and `HoldersComposerTests` `A_criterion_of_a_writing_action_…` |
| PC-F300 | `SaveOperationTests` (Assurance); `SavePersistTests.A_stack_whose_read_is_sensitive_…` |

### Responses

All six are done as ruled. One earlier note was wrong and is corrected above: the background import's
refusal is not new with this batch.

- **R1-1 (fixed).** `OpenWriteFrame.OnEnlisted` notes the scope's set once, for the first group, before
  that group's validators start (`WriteRun.NoteHeldAccess`). Enlisting a delete is synchronous, so the
  set is read without connecting: `IScopeConnection.Current` and `AccessEvaluator.HeldAccess`. No round
  trip is added. `JudgedAccess.Begin` also drops the set an earlier round of the work was answered
  under, since that round judged no group; the decisions it relied on are kept. Test: EnlistmentTests
  `An_api_action_whose_own_read_moved_…`, four cases: a group that loads and one that does not, each
  with the method's read after the enlistment (stale) and before it (commits).
- **R1-2 (fixed).** `me/save`, both settings paths, deletes and actions apply
  `MeetsReadAssurance(CoreResources.User)`. For deletes and actions it is only the flag: neither asks for
  a step-up. The XML text of `ModifiedByName` now holds everywhere, so it is unchanged. Tests:
  UserSelfServiceTests `A_stale_profile_edit_…`, SettingsServiceTests `A_settings_conflict_…` (the read's
  and the persist's conflict), WriteOperationTests `A_conflict_of_a_delete_or_an_action_…`; the first two
  on real SQL.
- **R1-3 (fixed).** For a `Read`, `AudienceResolver.Target` accepts a criterion of any action; for any
  other action the rule is as it was. Test: ReportAudienceTests `A_bespoke_criterion_of_another_action_…`,
  which also asserts that the evaluator lets the same member read. Listed under Deviations (0033 §5).
- **R1-4 (fixed).** `RechecksTargets` is false for a delete and an action while a `BeforeHost` group is
  enlisted with the host (`EnlistmentFrame.ComposesAhead`). Test: EnlistmentTests
  `A_delete_or_an_action_recomposed_…`, for each operation with the group ahead (stale) and behind
  (commits). The group is a tag, which no validator judges, so the group rule cannot be what refuses.
- **R1-5 (accepted, no code).** Recorded in `JudgedAccess`'s remarks and under Accepted limit.
- **R1-6 (tests added).** WriteOperationTests `A_visible_load_a_delete_or_an_action_…` for both
  operations, and ExcelBackgroundTests `A_chunk_of_updates_…`: the refusal is recorded in one attempt
  with the first chunk's row range, and that chunk's row stays stored.

The registry decorator that marks a read sensitive moved out of `SaveOperationTests` into
`Access/MarkedSecurables.cs`, which the delete, action and import tests share.

## Integrate (CI fixes 1)

CI run 50943237081 on 039c452d0 failed in one job, `integration (the-rest)`, on one test:
`RoleOperationTests.A_role_saved_with_a_permission_is_read_every_way_edited_deactivated_reactivated_and_deleted`.
`roles/delete` right after `roles/activate` answered 503 `stale-context` with no dependencies.

### Cause

This batch introduced it. The activation moved the tenant's permissions tag, so the delete's first round
was recomposed for a fresh set. The new rule then ran the delete's validators again in memory, although
the caller's grants had not changed. `RoleAccessRules` asks for the roles' members by a list of ids it
builds on each run. The loader knew a raw read's list by reference, so the second run's read matched
nothing, and a loader that only answers refuses what no round served. In a tenant where roles had just
changed, the first delete of a role, or save of a stored public role, was refused the same way.

### Fix

1. **A raw read's list of rows is known by its rows in order, copied when the read is requested**
   (`CapturedRows`). The round sends the copy, so a list changed afterwards neither matches wrongly nor
   changes what is sent. This covers lists of a `[TableType]` class whose properties are all plain
   values; any other list is known by reference, as before. `DataBatch` itself still compares lists by
   reference.
2. **`UserAccessRules` names the request's instant** (`context.Context.Now`) in its standing-memberships
   read, where it named the clock's, which differs on a second run. Grants are still judged at the
   clock's time.

The rule for a second run is unchanged: the validators run again whenever the set moved since they
started, even when only the tag did. I first proposed to skip the run when the caller's own grants are
equal. That contradicts
`SaveOperationTests.A_validator_whose_verdict_changes_with_the_set_that_moved_on_its_first_round_refuses_the_save`.
The orchestrator ruled that the stricter rule stays; the run costs no round trip. No PC-F298 test changed.

### Remaining risk, for rule authors

A validator whose load differs between two runs is refused as stale, so rules must load by stable inputs:
the request's instant and not the clock's, and no value made anew on each run. A raw read's list of
another kind than those above is one such value. The remarks of `IContextLoader` now say so. The check
below found no such rule left in core.

### Other rules checked for a value that differs between two runs

| Rule | Reads during validation | Result |
|---|---|---|
| `RoleAccessRules` (saves of stored public roles, deletes) | members by an id list | fixed by 1; its clock value is in no read |
| `UserAccessRules` | standing pairs by an id list and an instant | fixed by both |
| `ImportService` (delete) | live jobs by an id list | fixed by 1 |
| `OutgoingEmailService` (retry, delete) | job statuses by an id list | fixed by 1 |
| `ScheduleRules` | inactive owners and running jobs by id lists | fixed by 1; its instant is in no read |
| `JobService` | none in a validator; its raw read is in the actions' methods, which never run again | not exposed |
| `SupportRequestService` | a count since the start of the day, computed once per submit | nothing differs |
| `DashboardValidator` | visible reports by a filter that lists sorted ids; the kept reports by a raw read whose one hole is a string built from the payload in order | not exposed: neither names a list |
| `ShareCommands` | the grants by a filter that lists sorted ids; users and roles by keyed loads | not exposed |
| `ShareableService` | the rows new ones are based on, by a filter that lists sorted ids | not exposed |
| `TreeCycleValidator` | the table's ids and parents, the same request every time | nothing differs |

### Tests added

| Test | Covers |
|---|---|
| `WriteOperationTests.A_hooked_delete_whose_first_round_finds_another_role_changed_…`, `A_hooked_delete_whose_first_round_finds_the_callers_own_grants_changed_…` | fix 1, through a delete |
| `ContextLoaderTests.A_raw_read_by_an_equal_list_…`, `A_list_changed_after_the_request_…` | fix 1 |
| `UserAccessRulesTests.A_changed_email_s_load_names_the_request_s_instant_…` | fix 2 |

### Checks run

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings |
| `dotnet format --verify-no-changes` on Tellma.Core, Tellma.Core.Abstractions and Tellma.Core.Tests | exit 0 each |
| Tellma.Core.Tests, PR-tier filter: the save, delete, action and enlistment pipelines, the validation stage, the batches and the access rules | 527 passed |
| Tellma.Core.IntegrationTests (container), 14 touched areas, before the skip was taken out | 238 passed |

RoleOperationTests passes with these two fixes alone. The full Tellma.Core.Tests, and the AspNetCore and
Mcp integration projects, run on the tree merged with PC-FB45.

## Review CI fixes

Commit aeca657fb, with fix round 1 (ef53d0fb5) checked against R1-1 to R1-6, and a glance at the merge
b135cebc6. By reading only; no build or test was run. Counts: 0 blocking, 0 major, 2 minor. Neither
needs to hold the integration.

### Findings

**RC-1 (minor, tests): two parts of the new comparison have no test.**
`test/core/Tellma.Core.Tests/Crud/Validation/ContextLoaderTests.cs:500-551`.
The tests use `IdList` alone: equal rows, other rows, another order, a shorter list and an empty one.
- Text rows: `StringList` compares ordinally, so `a` and `A` are two loads. A later change to a
  case-blind comparison would answer one with the other's rows, and no test would fail.
- The fallback: a row type with a column that is not a plain value, such as a byte array, is still known
  by reference, so a re-run is stale. The README's text does not mention this exception; the
  implementer's notes do.
- *Fix:* add a `StringList` case that differs in letter case only, and one list of a row type with a
  `byte[]` column. Add the exception to the README sentence.

**RC-2 (minor, notes): the table of rules checked leaves out some rules that load while validating.**
Missing: `DashboardValidator` (a raw read, visible loads), `ShareCommands`, `ShareableService` and
`TreeCycleValidator`. I read their loads, and none is exposed: the dashboards' raw read is keyed by a
string built from the payload in order, the sharing filters list sorted ids, and the tree check always
asks for the same table. The conclusion of the notes stands; only the table is incomplete.
- *Fix:* add the four rows.

### Answers to the coordinator's questions

- **Can two different requests match? No case found.** The text, the options, the number of holes, the
  row type, the row count and every column value must all be equal; the hash only rules pairs out early.
  - Order and duplicates count: `[1,2]`, `[2,1]` and `[1,1,2]` are three loads.
  - A null column equals only null. A list holding a null row is not captured, and the batch refuses it
    as before.
  - Lists of `int` and `long` ids have different row types, so they never match.
  - Text is compared ordinally. SQL may treat two spellings as one, but the error is then an extra load
    or a stale answer, never wrong rows. Decimals compare with their scale, and offsets with their offset.
  - A list or a row changed after the request changes nothing: the rows are copied, and the copy is both
    the key and what is sent.
  - Cost is linear, by reflection, once per request, with one copy of the rows and one of their values.
    The hash is stored, so rows are compared only when hashes agree. I did not measure it.
- **Other users of `SqlStatementKey`: unchanged.** `DataBatch` is the only other one. It builds its key
  from the raw holes, and nothing there creates a `CapturedRows`, so it still compares lists by
  reference.
- **Reuse across users or tenants: not possible through this key.** The loader's answers live in a
  `ContextLoader`, created per save, delete or action run. An enlisted group shares its host's loader,
  within one caller's write. Raw reads carry no access filter, so a recomposed set does not change what
  they return; visible loads are held to their decision by `JudgedAccess`.
- **A second run can now be answered where it used to be stale by accident.** This includes a persist's
  re-entry, where the rows date from the earlier round. I looked for a rule that the accident protected:
  a public role with members is refused by the access guards inside the transaction, deleting a role
  with members by the foreign key, and a validated enlisted group stays stale. The job and schedule
  checks have the same window with no tag move at all. The caller's own grants are read fresh.
- **The fixed time is right, and errs on the safe side.** The request's instant is never later than the
  clock's, so `EndsAt > now` can only return more memberships. One that ends while the write waits still
  counts, so an email change may be refused that the clock would allow, never the reverse. Memberships
  that start later were always returned. The caller's own grants are still judged by the clock.
- **The new tests would fail without the fix**, by reading. Both loader tests, and both delete tests, meet
  a list known only by reference. The rules test advances the clock between runs, so the old code would
  name two instants.
- **No PC-F298 test changed in aeca657fb**; its test changes only add. In ef53d0fb5, `SaveOperationTests`
  lost only the helper that moved to `MarkedSecurables`.
- **The merge b135cebc6 is clean.** No file differs from both parents, and against PC-FB45's side its
  `src` changes are this batch's files only.

### Fix round 1 against R1-1 to R1-6

| Finding | Settled | Why |
|---|---|---|
| R1-1 | Yes | `OnEnlisted` notes the set before `EnlistAsync` starts the validators. The invoker connects the caller first, for member-only actions too. The test covers a group with and without a load, and a read before and after. |
| R1-2 | Yes | All the sites named now apply the users' bar, and each path has a test. |
| R1-3 | Yes | A criterion of any action counts for `Read`; tested, and listed under Deviations. |
| R1-4 | Yes | `ComposesAhead` removes the exemption for deletes and actions; both orders are tested. |
| R1-5 | Accepted | Recorded on `JudgedAccess` and under Accepted limit, as ruled. |
| R1-6 | Yes | A visible load relied on by a delete and by an action is refused as stale; the import test checks the recorded refusal, one attempt, and the first chunk's rows. |
