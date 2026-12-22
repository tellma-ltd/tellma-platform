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
- **"The same set"** means the same user and the same two version tags, not the same object, since an
  instance reloads an aged set as a new object.
- **`IPayloadScopedValidator`** keeps its exemption: `SaveRun.Validates` is unchanged.
- **The unit rig** (`QueryRig`) now gives each caller's set its own tag, and composes a scope's later
  batches for the refreshed caller, as the real connection does.
- **Cost:** in memory only. No round trip, lock or recheck was added.

**When a write is not held to its target decisions** (`RechecksTargets`): a delete, and an action whose
all-or-nothing update runs with no row marked before it. Those statements apply both fresh filters to
every target inside the transaction before anything is written. An action that marks rows, that updates
conditionally without a refusal code, or that only appends statements is held to them.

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

The two tests that pinned the opposite are reversed: UserAccessDecideTests (`…_implies_no_read`) and
SaveOperationTests (`A_caller_saving_through_a_criterion_alone_…`), which now reads its rows back.

### PC-F300: a sensitive Read's assurance through a save

- **Up front, once.** `SaveRun.EnsureReadAssurance` runs after the `Save` grant and before anything is
  sent. If the stack's `Read` is sensitive and the payload updates a row, or `ReturnEntities` is true,
  it asks for the step-up. The bar is the one a sensitive `Save` asks for, so one step-up meets both.
- **A create with `ReturnEntities = false`** asks only for `Save`'s assurance.
- **`ModifiedByName`** is null when `core.User` `Read` is sensitive and the session is below the bar, on
  both conflict paths. The round-trip-1 path then also skips the names' round trip.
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
| Read more than a write criterion admits | Only its own filter's rows | UserAccessDecideTests, SaveOperationTests |
| Learn stored values of a sensitive stack through an update's refusals or read-back | Step-up, nothing sent | SaveOperationTests.Assurance, SavePersistTests `A_stack_whose_read_is_sensitive_…` |
| Hide an update among creates | Step-up | `A_payload_that_updates_one_row_among_creates_…` |
| Learn a colleague's name from a conflict | Name left out | `A_conflict_leaves_out_its_modifiers_name_…` |

### Deviations

1. **PC-F298:** 0015 §5.1 and §9 and 0014 §5.3 recompose under the fresh grants and commit; 0018 §3.3
   describes the escalation check over that. A persist or later round whose decisions differ is now
   stale. This replaces the interim rule of D-116 R2-2 and PC-074's deviation 19.
2. **PC-F299:** 0014 §5.2 steps 2 and 5 and its decision record 11 say a criterion grants its own action
   alone; 0015 §6.9 refuses the read-back of a save made through one. Both are now the opposite.
3. **PC-F300:** 0014 §4.3 and 0015 §§6.9, 7.4, 8 and 9 ask only `Save`'s assurance and always name the
   modifier.

ARCHITECTURE.md says nothing on these points, so it needed no change.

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
  end stale after that effect, if the decisions moved. A retry repeats the call.
- **A read's SQL grows** for resources with criteria on several actions. Reports and dashboards gain the
  share-to-edit and owner filters beside their read filter. Jobs and Excel share one filter and gain
  nothing. No timing was measured.
- **A distribution's own criteria can widen Read**, as the ruling intends. In core each resource's `Read`
  criterion already covered its others.
- **A job's completion batch** is composed for no user, so nothing is compared there, as before.

### For the orchestrator

- Deletes and actions also load targets under `Read` and can name a modifier. Neither asks for the
  sensitive `Read`'s assurance: the ruling names saves only. I recommend the same rule.
- An import job that updates rows of a stack with a sensitive `Read` is now refused as
  `Excel.Import.StepUpRequired`, since a job's scope has no sign-in. An up-front check
  at `import/start` must cover `Read` as well as `Save`.
- The MCP save tool refuses a sensitive `Save` in advance, but not a sensitive `Read`. Such an update
  reaches the pipeline and is answered with the step-up problem.
- `ModifiedByName` is shown without checking the caller's `core.User` `Read` *grant*, as before.

### What to examine hardest

1. `JudgedAccess`: whether any path sets `_began` too late; whether `JudgedAllUnder` is right to commit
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
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings |
| `dotnet format Tellma.slnx --verify-no-changes` | exit 0, nothing to format (only the workspace-load notice) |
| Tellma.Core.Abstractions.Tests, in full, PR-tier filter | 1070 passed |
| Tellma.Core.Tests, in full, PR-tier filter | 7612 passed, 2 skipped (41 min on a loaded machine) |
| Tellma.Core.IntegrationTests (container): SavePersist, SavePipeline, EnlistmentPipeline, DeleteActionPipeline, ExcelBackground, UserIdentityAction | 104 passed |
| Tellma.Core.IntegrationTests (container): AccessEvaluation, AccessService, HoldersConformance, AssignmentRead, Sharing, Dashboard, RoleExtras, Crud.Conformance | 192 passed, 39 skipped (conformance cases a stack does not serve) |

An earlier integration run failed two tests, both on a rule of mine that was too strict:
ExcelBackgroundTests `A_row_refused_in_the_second_chunk_…` (the tag move described above) and
UserIdentityActionTests `A_persist_recomposed_with_a_cold_id_buffer_…` (a later round refused though no
decision changed). I changed the rule, not the tests. No nightly-tier test was run, and no client check,
since no client file changed.

## Review 1

### Findings

### Responses
