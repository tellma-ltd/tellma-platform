# PC-B07: batch review (PC-124…PC-139)

## Findings (batch finders, 3/3 lenses, at 27835170)

### L0-PC-B07-X1 (major)
- Where: client/projects/core/tellma-core/entity/src/tm-action-dialog.ts:413-422 (and :193, :204); admin/src/users/tm-invite-dialog.ts:165, :259-273; search/src/tm-search-bulk-run.ts:103-105; details/src/tm-details-action-run.ts:214-216; src/core/Tellma.Core/Users/UserService.Invite.cs:134-138.
- Scenario: a rethrown `partial-failure` leaves `ran.outcome` null although the server committed the answered prefix; closing the Invite dialog's results resolves null, so the host treats the run as dismissed: no re-read, no markStale, selection kept, telemetry 'dismissed'.
- Fix: count a partial failure that carried results as a run for the opener; harness tests for results and for zero results.

### L0-PC-B07-X2 (minor)
- Where: src/core/Tellma.Core/Users/RoleService.cs:88-94; Users/PermissionCollapse.cs:49; Crud/Save/SaveRun.cs:174-181, :311-316; Access/RoleAccessRules.cs:298-302; client details/src/tm-details-save.ts:569, :898-900, :983; admin/src/roles/tm-role-permissions.ts:59, :713.
- Scenario: the role save collapses exact duplicate permissions in preprocessing, the second walk and RoleAccessRules index the collapsed list, so every per-permission error after a dropped duplicate names the wrong row (the client places it on the duplicate).
- Fix: keep payload indexes in the paths (second walk keeps each surviving child's original path; RoleAccessRules takes row paths from the save rows); server test with a duplicate at 1 and an error at 2.

### L0-PC-B07-X3 (minor)
- Where: client/projects/core/tellma-core/details/src/tm-details-action-run.ts:119; details/src/tm-details-frame.ts:741-743; docs/specs/0031-details-page.md:441-442, :1093-1095.
- Scenario: a successful delete navigates to `TmUrls.search(entity)` while the crumb leads to the search snapshot's canonical URL; from a drill-through list the user lands on the plain search page instead of the list they came from.
- Fix: resolve one list URL in one place and use it for the crumb, the error state's way out and the delete navigation; harness test from a drill-through list.

### L1-PC-B07-E2E-1 (major)
- Where: client/projects/core/tellma-core/details/src/tm-details-controller.ts:1157, :349; details/src/tm-details-record.ts:460-463, :772-773, :418, :738-743; details/src/tm-field.ts:476, :714; admin/src/settings/tm-settings-save.ts:164-166; admin/src/settings/tm-settings-general.ts:72; admin/src/settings/tm-settings-page.spec.ts:65.
- Scenario: a save that adds a content language moves the entity shape, but the record keeps the descriptor it started under: the read-back is completed without `name3` (the wire omits nulls), the form has no `name3` node, and the new language's name cell renders locked until the user leaves Settings and comes back.
- Fix: make the record follow the live descriptor (restart the record in view mode when the descriptor identity changes, or read it through a signal); a harness case whose fake omits null members.

### L1-PC-B07-E2E-2 (minor)
- Where: admin/src/users/tm-invite-dialog.ts:263-272, :165; entity/src/tm-action-dialog.ts:413, :420, :204; details/src/tm-details-action-run.ts:214-217; search/src/tm-search-bulk-run.ts:103-106.
- Scenario: as X1, through spec 0032 §4.3's "After close the host re-reads the record and marks the list stale".
- Fix: report an outcome once any result has landed; test that partial failure then Close resolves non-null.

### L1-PC-B07-E2E-3 (minor)
- Where: details/src/tm-details-save.ts:465; details/src/tm-details-action-run.ts:372-375; memory/src/tm-page-state.ts:186-188; details/src/tm-details-restore.ts:78-79; admin/src/roles/tm-role-members.ts:34, :351, :366.
- Scenario: a user write marks only `core.User` entries stale, so Back to a remembered role page restores its Members list (the `members` extra) as it was; the reverse holds for a role rename seen from a user's memberships.
- Fix: mark the dependent entity's entries stale too (a declaration naming the entities a page embeds), or record that cross-entity staleness is out of scope.

### L2-L2-PC-B07-FCS-1 (major)
- Where: entity/src/tm-action-dialog.ts:419-430, :495-509; errors/src/tm-error-presenter.ts:207-208; admin/src/users/tm-invite-dialog.ts:140-141, :181, :261; admin/src/users/tm-credentials-dialog.ts; details/src/tm-details-action-run.ts:196-218.
- Scenario: Invite and Issue credentials are sensitive; a 401 step-up-required inside the action dialog lists in its alert and never reaches the presenter, so no step-up sign-in is offered and the action is unreachable until a new sign-in.
- Fix: hand `step-up` (and a silent `unauthenticated`) to TmErrorPresenter from the action dialog; tests on the generated, Invite and credentials dialogs.

### L2-L2-PC-B07-FCS-2 (major)
- Where: details/src/tm-details-draft.ts:366-371, :497-514, :86-100; admin/src/settings/tm-settings-source.ts:110-131, :145-170; details/src/tm-details-save.ts:362-366.
- Scenario: a replaced or cleared secret is rightly left out of the draft, but nothing records it; after a step-up return or a reload the restore says "Your unsaved changes were restored." and the save goes out without the secret (or as a silent no-op).
- Fix: record the withheld secrets (names only) and have the restore say they must be entered again; tests for replace-secret then step-up return or reload.

### L2-L2-PC-B07-FCS-3 (minor)
- Where: entity/src/tm-action-dialog.ts:204, :413-422; admin/src/users/tm-invite-dialog.ts:165, :261-270; details/src/tm-details-action-run.ts:214-218; search/src/tm-search-bulk-run.ts:103-104.
- Scenario: as X1 (spec 0018 §3.3 persists the prefix): re-sent 'Reinvited' emails and stale ModifiedAt on open tabs.
- Fix: as X1.

### L2-L2-PC-B07-FCS-4 (minor)
- Where: entity/src/tm-action-dialog.ts:194-204; core-ui modal/tm-modal.ts:244, modal/tm-modal-ref.ts:177-183; admin/src/users/tm-credentials-dialog.ts:229-231, :251; details/src/tm-details-action-run.ts:193-207.
- Scenario: a history navigation closes every action dialog unconditionally: Back with the one-time secret shown skips "Close without copying the secret?", and Back during an in-flight run resolves the dialog as dismissed, releasing busy while the write still runs.
- Fix: open action dialogs with `closeOnNavigation: false` or route navigation closes through the guard, refusing them while a run is in flight; tests for both.

### L2-L2-PC-B07-FCS-5 (minor)
- Where: details/src/tm-details-save.ts:296-300, :365, :131; details/src/tm-details-draft.ts:383-395, :507.
- Scenario: the save clears the draft's `savingAt` mark in `finally`, also for an `outcome-unknown` write, so a reload after a lost response restores with "restored" rather than the warning to check first, and a create can be inserted twice.
- Fix: clear the mark only when the write was answered; tests for outcome-unknown then reload, and an answered failure clearing it.

## Verdicts
