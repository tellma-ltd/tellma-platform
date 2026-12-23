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

## Item 2, PC-F355: the checks waited for an idle browser

The checks' `@defer` read `idle()` alone, so a browser that is never idle never validated and never previewed. It now
reads `idle() || state.details.dirty()`. The chunk stays outside the page's first load.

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
{ "ids": [5], "arguments": { "filters": [{ "permissionId": 51, "filter": "CreatedById = me()", "modifiedAt": "…" }] } }
```

- **Who.** `Action = Save`: the role save's own grant (its criteria included) and its recent sign-in. Agents never see it.
- **What is confirmed.** `RoleAccessRules` refuses with the new code `Permissions.FilterChanged` unless the permission
  belongs to a target role, its stored text is ordinally the one sent, and the role's `ModifiedAt` is the one the user
  read. The time covers what the text alone does not: a changed resource or action, a role made public.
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
| Item 4, the page | `tm-role-details.spec.ts`: "a filter written in an older version of the expression language", seven |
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
3. **What can be copied.** A term, an expression, a parameter and every text, number or select value can. The labels of
   a disabled segmented control or switch are read out but cannot be selected.
4. **The drill-through columns** of a read-only report are one read-only text box, a path per line.
5. **A read-only report's parameter cards wait for the checks**, which infer them, so in a browser that is never idle they
   do not show: a read-only studio has no first edit.
6. **A dialog closed by a navigation reverts too**, as "any other dismissal". After a revert, a Save's errors that an
   edit in the dialog had cleared come back at the next Save, not at once.
7. **Item 4's names:** the action `confirm-filters`, its arguments, and `Permissions.FilterChanged`.
8. **Any change to the role since it was read refuses the confirmation**, not only one to the filter. Without that a
   user could confirm a text whose pair, or whose public reach, they never saw.
9. **A stamp newer than the engine is refused** with `FilterVersionUnsupported`. It is a rollback's, and this version
   cannot say what the text meant. The row's text still says "older"; the state needs a rolled-back server.
10. **The notice and Confirm sit under the filter in its pane**, not above it, so the text does not move as they load.
11. **"Who has this" is drawn as a ghost button** in place of its own hover and focus rules. Same size, name and tooltip.
12. **`tmGridEditor`'s `commit` closes a read-only pane.** It was documented to do nothing.
13. **String keys.** The members list's six strings moved to `tm.admin.roles.memberList`, and the review's two are
    `tm.admin.roles.confirmation`, since a chunk registers a scope of its own.

## Spec sentences to change

- 0014 §3.7 rule 4: "confirms the filter explicitly" by `POST roles/confirm-filters` with the text and the role's
  `ModifiedAt` the administrator read; anything changed since is `Permissions.FilterChanged`; a stamp above
  `QueryexLanguage.Version` is refused; the confirmation stamps the role as modified. Line 2319: the row for
  `FilterVersionUnsupported`, "or the confirmation of one stamped above the running version", and a row for
  `Permissions.FilterChanged`. §8.4: the escalation test also runs on a confirmed permission.
- 0032 §5.3: who sees Review and confirm, in which modes, that it is disabled while the text is edited, and that unsaved
  edits stay. §5.5: the message of `FilterChanged`, "The role has changed since you opened this filter. Reload the
  role, then review the filter again."
- 0023 §8.4: `readonly: InputSignal<boolean>`. The select's section: an option without content shows its `label`.
- 0034 §12.1: the drill-through columns' form, and that parameter cards show once the checks have loaded.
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

### Responses
