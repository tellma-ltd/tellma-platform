# PC-FB58: PC-F354, PC-F355, PC-F356 and PC-F357

## Item 1, PC-F354: the read-only report studio could not be read

### What was wrong

`tm-report-studio` put `inert` on the whole panel when the user may not save the report. The panel looked like text, but
no screen reader heard it, no key reached it, and nothing in it could be selected or copied.

**The issue's note: can a user who may edit change the definition while the report is only viewed?** No. Every write of
the studio's state returns unless the studio is editable, and `details.update()` refuses in view mode, so nothing was
ever written. What was wrong is that the controls said otherwise: with `can.edit` and the page still in view mode they
took a press and did nothing. The same bindings now cover both cases, so it is not a defect of its own to track.

### The fix

- The two `inert` bindings are gone. Each control of the definition, the item editor, the parameter cards and the field
  tree reads one `editable()`: text boxes, code editors, numbers and selects are read-only, switches and segmented
  controls disabled, the add, remove and "Add to" buttons and the sum zone absent. A read-only control still takes focus.
- A term's button is named by what it holds (its label, expression and tags), and that text can be selected.
- `tm-reorder-list` gained `readonly`: the rows are there to read, with no handle, no move menu, no drag and no drop.
- `tm-select`'s read-only trigger can be selected and copied.
- The field tree does not drag, and Enter or a double-click on a field opens no "Add to" menu.
- **Found in fix round 1, by the first run against a real server: a standard report's studio opened from its own URL was
  never read-only.** The page of `reports/:id/studio` is a declared page, not an entity route, so the route host did not
  load the entity metadata before it. In production the page then read the report with `include: []`, without the
  `permissions` extra that refuses `save`, and opened it for editing; a save would have been refused. A development build
  threw. Coming from the report's own page worked, since that loads the metadata. The route host now loads it for a page
  of the kind `studio` too, so a lost load shows the route's error view.

## Item 2, PC-F355: the checks waited for an idle browser

The checks' `@defer` read `idle()` alone, so a browser that is never idle never validated and never previewed. It now
reads `idle() || state.readOnly() || state.details.dirty()`: a report the user may only view has no first edit, and its
parameters are the checks' to show, so there they load at once. The chunk stays outside the page's first load.

## Item 3, PC-F356: the dialogs had only Done, and Escape kept the edits

`tm-dashboard-editor` opens both dialogs through one `#editIn`. It keeps the working copy as it was, and puts that same
object back unless the dialog closes with `true`, which only Done does. So the bindings a parameter's rename or removal
rewrote come back too, earlier edits stay, and a dashboard that was clean is clean again. Both footers hold Cancel and Done.

**The late write.** A settings editor writes through a callback, which may come after its dialog closed. The callback
does nothing once the dialog closed any other way than with Done. After Done a late write still lands, as before.

## Item 4, PC-F357: no way to confirm a filter written in an older version

### What was wrong

The server refused the save with `Permissions.FilterVersionUnsupported` and the page said "Review and confirm it", but
nothing could. The only way out was to change the text.

### The fix on the server

A new action on the roles, `POST {t}/api/roles/confirm-filters`:

```json
{ "ids": [5], "arguments": { "filters": [{ "permissionId": 51, "resource": "acme.Customer", "action": "Read",
  "isPublic": false, "filter": "CreatedById = me()", "modifiedAt": "…" }] } }
```

- **Who.** `Action = Save`: the role save's own grant (its criteria included) and its recent sign-in. Agents never see it.
- **What is confirmed.** `RoleAccessRules` refuses with the new code `Permissions.FilterChanged` unless the permission
  belongs to a target role, the role's `ModifiedAt` is the one the user read, and the stored text, resource, action and
  public switch are the ones sent. The time covers what others changed since; the pair and the switch cover what the user
  changed in the browser and never saved. Every member is required, a null item is a 400 as a missing member is, and a
  permission listed twice is refused with the save's own `Entity.DuplicateId`.
- **Escalation.** The save's own test, now one method both use, runs on every filter, for a caller who is not exempt. It
  counts and logs a refusal as a save's does.
- **Validation.** The save's own rules 2, 5 and 6, at `QueryexLanguage.Version`. Every diagnostic is reported.
- **The write.** One statement per role stamps the role as modified by the caller, only where `ModifiedAt` is still the
  time that was checked, and moves the permissions' stamps. A role that changed meanwhile fails the whole action with
  `FilterChanged`. The permissions tag moves, so cached grants are read again. One refusal leaves every stamp as it was.
- **Audit.** Both tables are temporal, so the history holds the old stamp, and `ModifiedById` who confirmed.

### The fix on the client

- The Filter cell of such a row shows Review and confirm next to its text, to a user who may edit the role, in view and
  edit mode. It opens the cell's pane, as F2 does.
- Under the text the pane says what spec 0032 §5.3 says, with Confirm. This part (`tm-filter-review`) is a chunk of its
  own, loaded only for such a filter. The save summary's item on `FilterVersionUnsupported` opens the same pane.
- A refusal shows the server's messages in the pane and changes nothing. Any other failure goes to the error presenter.
- A success closes the pane, clears the row's marker and the banner, and shows the role as it now stands. In edit mode
  the confirmed role becomes the edit's base: unsaved edits stay, and the next Save checks against the new stamp.
- Confirm is disabled while the text in the pane differs from the stored one. A changed text takes the current version
  at Save anyway.
- Confirm is also disabled while an unsaved edit shows another resource, action or public switch than the stored ones,
  and the notice then adds: "To confirm it, change the permission's resource and action and the role's Public setting back
  to what was saved. Or change the filter's text." Such a row keeps its Review and confirm, since a save refuses its text.
- After a confirmation the edit's draft is written again with the new stamp, so a reload restores it with no conflict. A
  read of the role still in flight is superseded by a new one, so its older answer never lands.
- The grid's template `commit` did nothing in a read-only pane; it now closes it, still writing nothing. Without that
  the pane stayed open after a confirmation in view mode.

The state cannot be reached today, since the version and its minimum are both 1. The server tests store stamp 0, the
client tests answer with the read's own `VersionUnsupported` problem.

## The tests

I saw each of these fail without its rule. For items 1 and 3 that was the old code; for the rest I took the rules out of
the final code, ran the files, and put them back.

| Rule | Tests |
|---|---|
| Read-only panel: reachable, takes no edit, each report type | `tm-report-studio.spec.ts`: "keeps the panel of a … the user may not edit within reach", four |
| Names and the clipboard | "tells assistive technology and the clipboard a read-only report's terms, expressions, parameters and settings" |
| No drag, no Add to menu | "starts no drag and opens no Add to menu on a report the user may not edit" |
| Item 2 | "loads the checks at the first edit in a browser that is never idle, which then validates and previews" |
| `tm-reorder-list` `readonly`, an option without content | `tm-reorder-list.spec.ts`, `tm-select.spec.ts` |
| Item 3: Escape, Cancel, the close button, the backdrop; bindings; earlier edits; the late write; Done | `tm-dashboard-editor.spec.ts`, and one journey in `dashboard-journeys.spec.ts` |
| Item 4, the rules | `RoleAccessRulesTests`: text, permission, time, escalation, diagnostics, a newer stamp, a securable that is gone |
| Item 4, on SQL Server | `UserWriteTests`: grant, sign-in, escalation; all or nothing; a role changed while its filter is confirmed; the history |
| Item 4, over HTTP | `RoleOperationTests`: "A filter written in an older version is reported with its role and confirmed as it was read"; the route in `ProjectedRouteTests`, its two round trips in `RoundTripBudgetTests` |
| Item 4, the page | `tm-role-details.spec.ts`: "a filter written in an older version of the expression language", fourteen |
| Fix round 1, the server | `RoleAccessRulesTests`: "…on another resource action or reach than the stored one…", three; "A permission is confirmed once in a request"; `RoleOperationTests`: a null item and each missing member are a 400, another action a 422 |
| Fix round 1, the role's page | the same block: another resource, action or public switch; and on a real page with its host: a narrowed action after a refused save, then Cancel; the stamp in the draft and in the next Save; an older read, in view and edit mode |
| Fix round 1, the draft's stamp | `tm-details-restore.spec.ts`: "moves the draft's stamp with a new base of the edit, so a reload restores with no conflict" |
| Fix round 1, the studio | `tm-report-studio.spec.ts`: "shows the parameters of a report the user may not edit, and its preview, in a browser that is never idle"; "says how to add a parameter only to a user who can, once the checks have found none" |
| Fix round 1, the metadata before the studio | `tm-route-host.spec.ts`: "loads the Entities chunk before the report studio's page…"; end to end, `studio-read-only.spec.ts` |
| The grid's `commit` in a read-only pane | `tm-grid-popup-editor.spec.ts` |

The two axe tests of the read-only studio (light, left to right and right to left) pass and pin the result. They did not
fail on the old code, where an inert panel has nothing for axe to read.

The three tests over HTTP came last: I ran them only with the rules in place.

`tm-report-studio.spec.ts` now loads the studio's lazy chunks before its first test, which otherwise timed out on the
cold load, once in the full run and once with the file alone.

**Changed expectations.** The studio tests that asserted `inert` assert the readable panel instead; that is the item.
`isPanelInert()` left the studio's harness with it. The two journeys that closed the widget dialog with Escape and
expected the edit to stay now close it with Done. No other assertion of an existing test changed.

## Deviations

1. **`tm-reorder-list` has a public `readonly` input.** Spec 0023 §8.4 names none.
2. **A `tm-option` without content shows its `label`.** It showed an empty row. The dialogs' selects and the studio use
   it instead of saying each text twice, which paid for much of items 1 and 3.
3. **What can be copied.** An expression, a parameter and every text, number or select value can. A term's own text is
   inside the button that opens it: a mouse selects it in Chromium and Firefox and not in WebKit (Safari), where the open
   term's boxes hold the same label and expression and can be selected. The labels of a disabled segmented control or
   switch are read out but cannot be selected.
4. **The drill-through columns** of a read-only report are one read-only text box, a path per line.
5. **A read-only report's parameter cards come with the checks**, which load as soon as the report is known to be
   read-only. The hint to add a parameter shows only to a user who can edit, once the checks have found none; before, it
   showed to everyone, and until the checks had loaded.
6. **A dialog closed by a navigation reverts too**, as "any other dismissal". After a revert, a Save's errors that an
   edit in the dialog had cleared come back at the next Save, not at once.
7. **Item 4's names:** the action `confirm-filters`, its arguments, and `Permissions.FilterChanged`.
8. **Any change to the role since it was read refuses the confirmation**, not only one to the filter, and so does a
   pair or a public switch other than the stored ones, which the request names. Without that a user could confirm a text
   whose pair, or whose public reach, they never saw.
9. **A stamp newer than the engine is refused** with `FilterVersionUnsupported`. It is a rollback's, and this version
   cannot say what the text meant. The row's text still says "older"; the state needs a rolled-back server.
10. **The notice and Confirm sit under the filter in its pane**, not above it, so the text does not move as they load.
11. **"Who has this" is drawn as a ghost button** in place of its own hover and focus rules. Same size, name and tooltip.
12. **`tmGridEditor`'s `commit` closes a read-only pane.** It was documented to do nothing.
13. **String keys.** The members list's six strings moved to `tm.admin.roles.memberList`, and the review's two are
    `tm.admin.roles.confirmation`, since a chunk registers a scope of its own.

## Spec sentences to change

- 0014 §3.7 rule 4: "confirms the filter explicitly" by `POST roles/confirm-filters` with the text, the permission's
  resource and action, the role's public switch and its `ModifiedAt`, all as the administrator read them; anything that
  differs from what is stored is `Permissions.FilterChanged`; a permission is named once; a stamp above
  `QueryexLanguage.Version` is refused; the confirmation stamps the role as modified. Line 2319: the row for
  `FilterVersionUnsupported`, "or the confirmation of one stamped above the running version", and a row for
  `Permissions.FilterChanged`. §8.4: the escalation test also runs on a confirmed permission.
- 0032 §5.3: who sees Review and confirm, in which modes, that Confirm is disabled while the text is edited, or while the
  resource, the action or the public switch differs from the stored one, with the sentence quoted above, and that unsaved
  edits stay. §5.5: the message of `FilterChanged`, "The role has changed since you opened this filter. Reload the
  role, then review the filter again."
- 0023 §8.4: `readonly: InputSignal<boolean>`. The select's section: an option without content shows its `label`.
- 0034 §12.1: the drill-through columns' form, and that the checks load at once when the report is read-only, else once
  the browser is idle or at the first edit. §12.4: when the hint to add a parameter shows.
- 0024 §3.3, "on entity routes": also on the studio's, whose page reads a stored report on a declared page's route.
- 0010 §C.15, "Read-only cells": the template's `commit` closes the pane and writes nothing.

## Sizes

KB gzip, on `pnpm run size:check` and the Acme Release build. No limit was raised; `tm-filter-review` has a new one.

| Part | Before | After | Limit |
|---|---|---|---|
| Report studio | 12.46 | 12.46 | 12.5 |
| its definition, item editor | 11.12, 5.03 | 11.12, 4.95 | 11.15, 5.05 |
| its checks, preview | 7.92, 1.69 | 7.92, 1.69 | 8, 1.7 |
| Dashboards, dashboard editor | 12.89, 12.19 | 12.89, 12.18 | 13, 12.2 |
| Widget dialog, dashboard settings | 4.03, 6.20 | 4.05, 6.18 | 4.05, 6.2 |
| Admin, `tm-role-permissions` | 32.15, 8.57 | 32.15, 8.94 | 32.5, 9 |
| `tm-filter-review` | none | 1.71 | 2 |
| `tm-role-members` | not measured | 3.71 | 4 |
| `@tellma/core` | 57.92 | 57.93 | 58 |
| `reorder-list`, `select` | 4.85, 6.19 | 4.88, 6.24 | 4.9, 6.5 |
| `segmented`, `grid-editing` | not measured | 3.55, 7.90 | 3.61, 7.91 |
| Arabic dashboard-editor, studio, admin strings | 1.97, 3.01, 5.29 | 1.97, 3.01, 5.37 | 2, 3.05, 5.5 |
| Acme `initialJs` | 243.91 | 243.90 | warns at 244 |
| Acme `searchRoute`, `detailsRoute`, `corePrimaryFirstFrame` | not measured | 121.79, 94.10, 56.38 | 122, 94.5, 56.5 |

The widget dialog has 2 bytes left.

**After fix round 1 and the merge of platform-core** (the parts that moved): the studio's entry 12.39, its definition
11.11, `tm-role-permissions` 8.97, `tm-filter-review` 1.96, admin 32.16, Arabic admin strings 5.44, `@tellma/core` 57.91,
`@tellma/core/details` 30.45, its draft writer 2.01 of 2.5; Acme `initialJs`
243.94, `searchRoute` 121.86, `detailsRoute` 86.07, `corePrimaryFirstFrame` 56.40. The studio's entry gave back 69 bytes, with
the notice as one text and the badge without its two conditions, so PC-FB60 finds 114 there.

**The merge commit `bfda8b1b9` alone fails `size:check`**: it holds a rewrite of the studio's two column headings that
was meant to save bytes and cost them, 12.60 of 12.5. The commit after it takes the rewrite out.

## Checks

| Check | Result |
|---|---|
| `Tellma.slnx` build; format of the changed C# files | succeeded, 0 warnings; clean |
| `Tellma.Core.Tests` in full | 7,952 passed, 2 skipped, 1 failed: the resource audit wants a key spelled where the client looks it up. Fixed in `tm-role-problems.ts`, and the audit alone passed |
| `Tellma.Core.Abstractions.Tests`, `.Mcp.Tests`, `.AspNetCore.Tests`, `Tellma.Distro.Acme.Web.Tests`, in full | 1,093, 176, 1,214 and 81 passed. The wire snapshots gained the one route |
| Integration on a SQL Server container: `UserWriteTests`; `RoleOperationTests`, `ProjectedRouteTests`, `RoundTripBudgetTests` | 19 and 5 passed |
| Client build, lint, typecheck, `typecheck:emitted`, `size:check`, `api:check`, `lint:test` | clean; 624 passed |
| `ng test`: core-ui, core-testing, locale-ar, the Acme client, in full | 2,908, 95, 13 and 42 passed |
| `ng test core`, in full | 5,268 passed, 1 failed: the studio's cold load, see the tests. With the preload that file passed, 64 |
| `ng test core`, the admin folder again after the audit's fix | 374 passed, 3 timed out on their 4 s waits, in two email files and the settings page. Those files alone passed, 74 |
| Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Acme E2E on that publish, en and ar, SQL container: dashboard journeys, axe, keyboard and geometry, studio keyboard and overlay, report axe and journeys, roles, role editor geometry | 63 passed, 5 skipped, 8 failed, with six workers: time-outs and pages still loading |
| The three files of those 8 again, two workers | all 8 passed; 32 passed, 3 skipped, 1 failed, below |
| Showcase, chromium: reorder list, select, grid popup editor, the additions' axe | 197 passed |

**One failure I cannot explain.** `dashboard-geometry`, "the page's header keeps its rows…", timed out once in each of
those two runs, in English and then in Arabic, on the same line: after 60 s the dashboard had sent none of its two
report runs. Eight runs per language of that test alone passed, 16 of 16, in 8 to 15 s each. This branch does not change
the viewed dashboard's code, and I did not run the test on the base. If it recurs in CI it is worth an item of its own.

**Not run:** the full core unit suite again after the two test and lookup changes above (only the files they touch); the
rest of the Acme E2E and showcase suites; Firefox, WebKit and touch; the solution's other test projects; anything on Linux.

## What to examine hardest

- **`RoleService.ConfirmFiltersAsync` and `RoleAccessRules.CheckConfirmationAsync`**: that nobody can confirm what they
  could not save, or a text other than the one they read, and the write's own `ModifiedAt` condition.
- **The confirmed role as the base of an edit in progress**: unsaved edits stay, and the next Save must check against the
  new stamp.
- **`#editIn`**: the working copy goes back as the same object. An edit made elsewhere while a dialog is open would go
  with it; the dialogs are modal, so I found no such path.
- **The grid's `commit` in a read-only pane**, which any popup editor of any grid now reaches.
- **A `tm-option` without content**, a change every select sees.

## Review 1

### Findings

Reviewed by reading `567d935dc...f83008790` (four commits). Nothing was built or run. `CT` is
`client/projects/core/tellma-core`. Blocking 0, major 1, minor 8.

**R1-1 (major): Confirm can revive a filter on a pair other than the one the pane shows.**
`CT/admin/src/roles/tm-role-permissions.ts:627-634`, `CT/admin/src/roles/tm-filter-review.ts` `#run`.

- The drift branch of `#reviews` drops a row whose resource or action was edited. The save-error branch checks only
  `row.filter === value`.
- Scenario: a role holds `(X, *)` with an old filter. In edit mode the user narrows the action to `Read` and saves. The
  text did not change, so the server keeps the old stamp and refuses with `FilterVersionUnsupported`. The row, and the
  summary's item, now offer Review and confirm. The row reads `Read` and the hint names that pair's records.
- Confirm sends the text and the base's `modifiedAt`. Both match the store, so the server validates and stamps the stored
  `(X, *)`. That grant, which was off, is live at once. If the user then presses Cancel, or just leaves, it stays live, and
  the user never reviewed it. The time check of deviation 8 cannot see this: the edit is only in the browser.
- The reverse also happens: a text that is valid for the new pair and not for the stored one cannot be confirmed, with
  diagnostics about a pair that is not on screen.
- An unsaved change of the role's public switch has the same gap. The escalation test does still run on the stored pair.
- Fix: offer Confirm only while the row's resource and action, and the role's public switch, equal the stored ones, in
  both branches. Otherwise show the notice with Confirm disabled and say to put the pair back or change the text, or send
  the pair the user read and have the server compare it. Add a test: edit the action, a refused save, no live Confirm.

**R1-2 (minor): After a confirmation in edit mode, the draft keeps the old stamp.**
`CT/details/src/tm-details-draft.ts`, the last effect of the writer; `CT/details/src/tm-details-record.ts` `ɵrebase`.

- The effect that writes the draft follows the model, the tabs, the uploads and `dirty()`. For an edit with changes,
  `ɵrebase` moves only `base` and `entity`, so the draft is not written again and its `baseModifiedAt` stays the old one.
- Scenario: edit the code, confirm a filter, reload the tab before typing anything else. The draft restores against the
  old stamp, so the page says the role changed on the server, and Save meets a conflict with the user's own confirmation.
- Fix: write the draft again after the rebase, for example by reading `record.base()` in the effect. Test the stored draft's
  `baseModifiedAt` after a confirmation.

**R1-3 (minor): A null item in `filters` is a 500.**
`src/core/Tellma.Core/Access/RoleAccessRules.cs`, the loop of `CheckConfirmationAsync`;
`src/core/Tellma.Core/Users/RoleService.cs`, the `Select` of `ConfirmFiltersAsync`.

- `{ "filters": [null] }` passes `WireMembers.Required` and `[MinLength(1)]`, and `AttributeWalker.Walk` skips null items. Both
  places then read `filter.PermissionId` of null. I read no guard between; one HTTP call would settle it.
- `UserService.Preferences.cs:198` handles the same case for `preferences/set`.
- Fix: refuse a null item in `ConfirmFiltersArguments`, as a missing member is refused, with a test.

**R1-4 (minor): The confirmed role can be overwritten by an older read.**
`CT/admin/src/roles/tm-filter-review.ts`, the end of `#run`; compare `adopt` in `CT/details/src/tm-details-action-run.ts:339-359`.

- `adopt` refreshes when a read is in flight, since that read may have left before the write. `#run` lands the role
  without that check.
- Scenario: a quiet re-read (a language switch, a changed cache tag) is in flight when the user confirms. Its older answer
  lands last in view mode. The marker and banner come back, and a second Confirm is refused with `FilterChanged`.
- Fix: refresh when the host is reading, as `adopt` does, or reuse `adopt` for view mode. Test it with a held read.

**R1-5 (minor): A read-only studio still waits for an idle browser, and tells the viewer to add a parameter.**
`CT/report-studio/src/tm-report-studio.ts:164`, `CT/report-studio/src/tm-studio-definition.ts:124-126`.

- A viewer never edits, so `idle() || dirty()` is `idle()` alone. In a browser that is never idle the parameters never show
  and the preview never runs unless they press Preview. Ruling 73.18 says parameters must be readable, and ruling 70.13
  that auto-preview must not be delayed indefinitely.
- Until the checks load, the section says "Write @Name in the filter or an expression to add a parameter." That is wrong
  for a report with parameters. For one without, it asks a viewer for an edit they cannot make, always.
- Deviation 5 gives as the reason that the checks infer the cards. The names come from the document
  (`tm-studio-checks.ts`, `#names`); only types and conflicts need the server.
- Fix: `idle() || state.readOnly() || state.details.dirty()`; show the hint only when `state.editable()` and the checks have
  loaded. Extend the never-idle test to a read-only report with a parameter.

**R1-6 (minor): Checks that fail to load at the first edit fail in silence.**
`CT/report-studio/src/tm-report-studio.ts:164`.

- The block has no `@error`. The recovery that 0c04bc75b adds for such blocks refuses to reload while the page has unsaved
  changes. The new trigger loads the chunk exactly when the page has just become dirty, so there the recovery never runs.
- Result: no structural checks, badge, parameter cards or auto-preview for the life of the page, and nothing says so. Save still
  works, and the server validates.
- Fix: an `@error` block that says the checks did not load and offers the way back, as `tm-admin-chunk-error` does. Watch the
  size, 12.46 of 12.5 KB. If it does not fit, record it as an item.

**R1-7 (minor): The number of filters in one confirmation has no limit.**
`src/core/Tellma.Core.Abstractions/Access/ConfirmFiltersArguments.cs`, `CheckConfirmationAsync`.

- A save is capped by `MaxPermissionsPerRole`. Here the same permission can be listed any number of times up to the body
  limit, and each entry runs the escalation test and a full Queryex validation, and logs a refusal.
- The caller must hold the role save, so this is a cost, not an escalation.
- Fix: refuse a permission listed twice. The stored permissions of the targets then bound the list.

**R1-8 (minor): Two tests prove less than they say.**

- `CT/admin/src/roles/tm-role-details.spec.ts`, "is confirmed while the role is edited: … the next Save starts from the
  confirmed role": it asserts `base().modifiedAt` and never saves. Press Save and assert the stamp it sends.
- `CT/report-studio/src/tm-report-studio.spec.ts`, `copied()`: it selects by script, which proves `user-select` and not that a
  person can select. A term is a `<button>`, where I expect Firefox to refuse a drag selection, and a drag that ends in the
  button also toggles its editor. This needs a run with a real mouse drag, in Firefox too. The impact is small: the open
  item's read-only boxes hold the same label and expression.

**R1-9 (minor, not from this change): a viewed dashboard has a real way never to start its runs.** This answers the
question about `dashboard-geometry.spec.ts`, "the page's header keeps its rows…".

- What a run waits for, in order: the page's chunk; the reports entry (`#loadCodec`) and the record's `get`; the tile
  body's chunk (`tm-dashboard-tile.ts` `#load`); the reports entry again and the host's `@defer`; the API's contracts chunk.
  None of these waits for visibility, idle time, the hub or the tab leader. Only the later refreshes do
  (`tm-dashboard-scheduler.ts`).
- **The way.** Both report tiles load one chunk, `tm-report-widget`. If it is lost, `#load` catches the error and shows "Try
  again" in each tile. It reports no telemetry and never calls `tmChunkFailure`, so there is no recovery reload.
  `retry()` imports in place, and Chromium keeps a failed module failed until the document goes, so Try again cannot work
  either. Zero runs of two is exactly what this gives. 0c04bc75b does not cover it: this is a plain `import()`, not a
  `@defer` block.
- **How likely.** The worker answers this page's scripts, since `openTenant` warms it, and the Chromium bug described in
  `tm-script-recovery.ts` can lose any of them. That fits the failure, but I have not shown it is the cause.
- **Other candidates.** A `get` without an answer for 60 s (the watchdog, not retried), or an `import()` that never settles,
  which has no time limit. Both leave a skeleton. Plain slowness under six workers also fits.
- **Evidence that decides it.** The page at the time-out. "Try again" in both tiles means the lost body chunk; the page's one
  block means the record or the reports entry; five lines in each tile means a chunk still loading;
  `tm-report-host[data-status]` means the host exists and its run did not leave. Add the failed requests
  (`net::ERR_ABORTED` on a chunk) and the console. No trace was kept: local runs have no retry, and the trace is on the
  first retry only.
- Fix, as its own item: route the tile's failed load through `ɵTmDashboardChunks.failure` and `retry`, as the page and the
  report body do.

#### Checked, no finding

- **Who may confirm:** the save's grant and criteria, recent sign-in, the escalation test on the stored pair, and a
  permission of a targeted role only. Hidden from agents. The write repeats the `ModifiedAt` condition, and an ordinary save
  that changes only a permission does move the role's time (`SaveText.WriteRootUpdate`, touched roots).
- **`ValidateFilter`** keeps the save's behaviour. The tag, the audit columns and the all-or-nothing rule have tests.
- **`#editIn`:** every way out restores the same object, late writes are dropped, and page shortcuts cannot reach Save under
  the dialog. A tile the gallery just added stays, as the issue left open and a test pins.
- **Read-only studio:** a user who may edit is in view mode only for an instant, since the studio enters edit mode itself, so
  the buttons bound to `readOnly()` rather than `!editable()` are not reachable while they do nothing. Every write of the
  state is guarded.
- **Size rewrites** in the definition, item editor, settings dialog, editor and reorder list: the same behaviour, old against
  new. No option in the old tree relied on empty content.
- **The grid's `commit`** in a read-only pane writes nothing and returns the focus.
- **Deviations:** 5 is R1-5 and 8 is short by R1-1; the rest are justified.

### Responses

**R1-1. Fixed, both halves.** The pane compares the row's resource and action, and the role's public switch, with the
stored ones, for a drifted row and for one a save refused. While one differs, Confirm is disabled and the notice says
what to put back. The request carries what the page shows of the three, and the server refuses with
`Permissions.FilterChanged` unless they are ordinally the stored ones. Tests: three unit tests of the rules, a 422 over
HTTP, one page test per difference, and your scenario on a real page: the action narrowed, the save refused, Confirm
disabled, nothing sent, and after Cancel the stored grant still off. The wire snapshots and route goldens moved by their
tools.

**R1-2. Fixed.** The writer's effect reads the record's base, so a confirmation writes the draft again. One test holds
the stored draft's `baseModifiedAt` and a reload that restores with no conflict, another the stamp after a confirmation.

**R1-3. Fixed.** `ConfirmFiltersArguments` refuses a null item as it refuses a missing member: a 400, tested over HTTP
with each missing member of an item.

**R1-4. Fixed.** When a read is in flight as the confirmed role lands, the page reads again, as `adopt` does, in edit
mode too, since the older read would also bring back the old problems. Tested in both modes with a held read.

**R1-5. Fixed.** The checks load at once for a report the user may not edit. The hint shows only to someone who can edit,
once the checks have found no parameter. Both tests use a browser that is never idle.

**R1-6. Not changed here.** PC-FB60 is adding error views to the studio's deferred panels in the same file, and the
checks' block goes with them. The block has no `@error` for now.

**R1-7. Fixed.** A permission listed twice is refused with `Entity.DuplicateId` at the second one's `permissionId`, before
its escalation test and validation. The stored permissions of the targets bound the list.

**R1-8. Both fixed.** The first test's claim is now a test that presses Save on a real page and asserts the stamp in the
request; the older test is renamed to what it asserts. For the second, `studio-read-only.spec.ts` drags a real mouse over
a term, the open term's expression, the filter and the title. The term can be selected in Chromium (en and ar) and
Firefox, against your expectation, and not in WebKit, so deviation 3 and the test say so. **That spec found the defect
described last under item 1**: the first run opened a standard report's studio for editing. It is fixed here, since
without it the item's own fix is out of reach on a direct visit or a reload.

**R1-9. Not from this change.** It is an item of its own, PC-F379, with PC-FB60.

## Merge of platform-core (`eba495f64`: PC-FB50 to PC-FB53 and PC-FB55)

One file conflicted, `details/src/tm-details-draft.ts`: both sides added a read to the effect that writes the draft. It
keeps both, my `record.base()` and platform-core's `held()`. Its restore half moved to `tm-details-resume.ts`, which my
change does not touch. The wire snapshots, `Strings.resx` and the READMEs merged on their own, and the snapshots' tools
then changed nothing. The new tests already wait for "Discard changes?" and for the restored draft's notice.

## Checks of fix round 1

On the merged tree unless said otherwise, with two workers for unit and browser runs.

| Check | Result |
|---|---|
| `Tellma.slnx` build; format of the branch's C# files | succeeded, 0 warnings; clean |
| `Tellma.Core.Tests` in full | 7,989 passed, 2 skipped, 1 failed: the client's entity fixture held the old arguments. Its tool rewrote it, and its class passed, 6 |
| `Tellma.Core.Abstractions.Tests`, `.Mcp.Tests`, `.AspNetCore.Tests`, `Tellma.Distro.Acme.Web.Tests`, in full | 1,093, 176, 1,214 and 81 passed |
| `UserWriteTests`; `RoleOperationTests`, `ProjectedRouteTests`, `RoundTripBudgetTests`, on a container | 19 and 5 passed |
| Client build, lint, both typechecks, `size:check`, `api:check`, `lint:test` | clean; 624 passed |
| `ng test core`: admin, details, report-studio, drafts; the routes and the dashboard editor | 384, 416, 100, 10; 151 passed |
| `ng test locale-ar`; the Acme client | 13; 42 passed |
| Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Acme E2E, `studio-read-only.spec.ts`, **before the merge** | passed in Chromium en and ar, Firefox and WebKit |

Each new test failed with its rule taken out: twelve in the client, four rule tests and the HTTP test on the server.

**Changed after `lint`, `api:check` and `lint:test` ran:** the notice and the badge in the studio's template. The build,
`size:check`, `typecheck`, the linter over that folder and everything below them in the table ran again after it.

**Not run:** any browser spec on the merged tree: roles, the studio, the dashboard journeys and details-draft in en and ar
were asked for and are left to CI, as is the new spec there; the full core unit suite; the showcase suites; touch; the solution's other test
projects; anything on Linux.
