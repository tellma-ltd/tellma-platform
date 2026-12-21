# PC-FB42: Eight e2e placeholders written; the test models off the real gl.Center

## Implementer notes

PC-FB42 is a fix batch of two items under D-517 and D-582: **PC-F288** (eight empty `test.fixme`
placeholders in the Acme e2e suite) and **PC-F104** (the test models described `gl.Center` with a
`ManagerId` and a `Manager` that the real general ledger center lacks). Base 4c94e498
(origin/platform-core). Neither item was dropped. Every e2e run used the Release Acme build
(`TELLMA_E2E_WEBROOT`), `TELLMA_E2E_SQL=container` and `--retries 0`.

### PC-F288: the eight placeholders

| Placeholder (HEAD) | Now | Where |
|---|---|---|
| session.spec.ts:308, signed out elsewhere | A real flow, moved beside the other sign-out flows. Three tabs of the session tester, one connected to the hub. A second browser shares the kept identity sign-in and signs out. Every tab here signs out with no question and no session-ended dialog, and the profile cookie is gone. Exactly one tab kept `{signed-out, elsewhere}` (the leader, from the server's event), and every other tab kept `{signed-out, other-tab}` (from the bus). session.spec.ts keeps a pointer comment. | session-sign-out.spec.ts, 'signed out elsewhere: the sign-out reaches every tab' |
| language-errors.spec.ts:165, a dialog for each forbidden reason | For each of no-grant, outside-filter and restricted-path, `fakeProblem` answers the save with a 403 carrying the reason. The badRequest dialog opens under the reason's own title, and its message names the resource and action (or the field). Escape closes it and the edit stays. The edit is discarded at the end. | language-errors.spec.ts |
| :167, Acme in ar with Latin digits, 1,234,567.89, a Sunday-first picker | `/1/me/region`: Arabic, then the digits option whose sample is `123`. The flow then moves in-app, through pushState and popstate, because the locale write is held and in memory. A customer whose credit limit the test patches to 1234567.8900 shows `1,234,567.89` with no Arabic-Indic digit. On a new invoice, the PostingDate picker's first and last weekday headers are Sunday's and Saturday's names as `Intl` writes them in `ar`, short or narrow. Signed in as the administrator, who may open a new invoice in both projects. | language-errors.spec.ts |
| :168, a Language & region change re-renders every tab with one request | Written in my-settings.spec.ts's serial "the auditor's own preferences" block. It needs that block's `nextLocaleWrite` and `resetLocaleField` and its auditor, and it puts the region back as the existing region test does. The writer tab opens Language & region first, and two more tabs show the sample New user's scheduled membership date. A region whose sample date differs is picked; both other tabs re-format the date with no reload; and the only server request from the pick on is `/1/api/web/users/me/locale`. The region-picking logic of the existing test (my-settings.spec.ts, 'regional-formats: a region change re-formats a date the app already shows') is now the shared `regionWhoseDateDiffers`. The placeholder in language-errors.spec.ts is deleted, and its header names the new home. | my-settings.spec.ts |
| :174, zone-labels @cross-engine | The device is in Europe/London (`test.use({ timezoneId })`). A route patches `client/sync`'s `me.user.preferredTimeZone` to Asia/Riyadh, so nothing is written to the shared account. A details instant (the audit card's CreatedAt) carries `GMT+3`. An instant grid column's header carries the label exactly once and its cells none. A date column carries none. Chromium warms up; Firefox and WebKit boot cold with the worker blocked, as `openTenant` documents. | language-errors.spec.ts, describe 'time zones' |
| keyboard-errors.spec.ts:94, an error dialog takes the focus | `fakeProblem` answers the save with a 500 `internal-error`. Save is pressed with Enter, the 5xx dialog opens with the focus on Try again, Escape closes it, and the focus is back on Save. The edit is discarded. The describe blocks the worker, so this flow opens the tenant cold (`openReadingClient`), not through `openTenant`'s warm-up. | keyboard-errors.spec.ts |
| layout-shift.spec.ts:288, an error state replaces the skeleton with zero shift | The flow warms up on /tenants, then `fakeProblem` answers `customers/get` with a 500 and `holdNetwork` holds it. The skeleton shows, then the release lets the error state replace it in the band, with no unexpected shift. The first test's shift filter is now the shared `unexpectedShifts()`. | layout-shift.spec.ts |
| bidi-free.spec.ts:49, a copied date and grid range and an exported cell | Clipboard permissions are granted. The keyboard reaches the first row's PostingDate cell, which is copied, then a Shift+Arrow range of two columns by three rows (three lines of two tab-separated cells). The grid's Export grid download is read by the new `readWorkbookText` (support/workbook.ts: a zip reader over the central directory, stored or deflated entries, the worksheets' and shared strings' text nodes, character references decoded). It has dates in it, and no text in any of them matches `BIDI_CONTROLS`. | bidi-free.spec.ts, support/workbook.ts |

No placeholder was kept: no flow revealed a product defect.

**Flows that had to change before they passed (not defects):**
- **A save with no change sends nothing.** `tm-details-save` only leaves edit mode when the record is not dirty, so both dialog flows type a Code the server never sees.
- **The cross-tab flow caused a sync.** Run first with the writer as a later tab, it caused one `client/sync`. The tab that writes is not then the leader. The leader hears the write's `cache.changed { preferences }` from the hub and races the writer's adoption for the sync lock. Spec 0025 §9.5 accepts this: "another tab's refresh may reach the lock before the adoption's write, which costs one sync". The flow now opens the writer tab first, so the writer is the leader, which waits for its own write (`ɵwriting`) and needs no sync.
- **Route handlers threw on cancelled requests.** The two `route.fetch()` patches now share `patchJson`, which ignores "Response has been disposed" as `holdChunks` does. A navigation that cancels a read still under way disposed its fetched response, and the unguarded handler then failed the test.

**Repeat runs (`--retries 0 --repeat-each 10`):** each flow's final form, per project.

| Flow | chromium | chromium-ar | firefox | webkit |
|---|---|---|---|---|
| signed out elsewhere | 10/10 (5 + 5, an hour apart) | 10/10 (5 + 5) | - | - |
| a dialog for each forbidden reason | 10/10 | 10/10 | - | - |
| ar with Latin digits, Sunday-first picker | 10/10 | 10/10 | - | - |
| every tab, one request | 10/10 | 10/10 | - | - |
| zone-labels | 10/10 | 10/10 | 10/10 | 10/10 |
| an error dialog takes the focus | 10/10 | 10/10 | - | - |
| an error state replaces the skeleton | 10/10 | 10/10 | - | - |
| a copied date, a range, an exported cell | 10/10 | 10/10 | - | - |

Earlier runs, before the last fixes, failed in four ways:
- **Load.** The first repeat ran alongside api-extractor, on six workers. warmUp's shell-group wait timed out, and so did a details landing. The reruns ran with nothing else beside them.
- **Disposed responses.** The two patched routes failed on disposed responses, now handled by `patchJson`.
- **The sign-in code limit.** Signed-out-elsewhere repeats 6 to 10 hit the identity engine's sign-in code limit (deviation 7).
- **A cold search page.** Without a warm-up, the bidi flow's search region stayed busy past 15 s in 1 of 10 chromium runs, twice. It now warms up first, as the search flows do, and passed 20/20.

### PC-F104: the test models off the real gl.Center

**Server test model** (test/core/Tellma.Core.Tests/Client):
- The test feature `"gl"` becomes `"test"`: entity `test.Center`, table `test.Centers`, enum `test.CenterType`, and labels `Test_Center*` and `Test_CustomerType_Retail` in the test resources.
- `ClientModel`'s `glFirst` becomes `testFirst`. ClientEntityModelTests and NamedEnumsTests follow, mechanically.
- The fixtures were re-recorded with `TELLMA_UPDATE_GOLDENS=1`: core-entities.json, entities-chunk.json and client/tools' tellma-entities.d.ts.txt. The typecheck fixture did not change.

**The real center, recorded:**
- A new fact, `The_gl_fixture_is_what_the_platform_and_the_gl_module_write`, composes `GlFeature` with the platform and writes the `gl.*` summaries, entities and enums to the new `fixtures/entity-model/gl-entities.json`.
- That needs Tellma.Core.Tests to reference Tellma.Module.Gl, a test-project reference with an XML comment saying why.

**Client:**
- A script did the mechanical rename across the core, core-testing, core-tools and client/tools specs and `tm-test-metadata.ts`: gl.Center to test.Center, gl.CenterType to test.CenterType, Gl_Center to Test_Center, GlCenter to TestCenter and Gl_CustomerType to Test_CustomerType. It made 378 replacements in about 75 files.
- The script skipped `client/projects/module/`, `client/api/`, product code and product TSDoc examples, and two core-tools specs whose `gl.Center` is a source snippet of Acme's real override, not the test model (budgets.spec.ts, lazy-layouts.spec.ts).
- `tmTestEntities(options?)` gains `{ gl?: boolean }` (the public `TmTestEntitiesOptions`). With `gl: true` it puts the module's recorded summaries, entities and enums in place of the `test.*` tree. They share the `centers` segment. The swap keeps name order and makes deep copies.
- New tm-test-entities.spec.ts covers both shapes, the swap's order, and copy independence.
- The core-testing README documents both.
- Two renamed specs needed more than the rename. tm-merge.spec.ts sorts hidden keys, so `test.Center` now sorts after `gl.overdue`. tm-urls.spec.ts's case-insensitive lookup reads `'TEST.center'`.
- Job handler keys and notification types such as `gl.center.post` are plain strings in the attention specs, not the entity's name, so they are unchanged.

**Readers of the real center:**
- module-gl's `tm-gl.testing.util.ts` and Acme's `sales-invoice-details.spec.ts` read `tmTestEntities({ gl: true })`.
- Acme's `my-center-details.spec.ts` needs the center Acme's own declaration extends with a manager. Its new `withAcmeManager(chunk)` adds `ManagerId` and `Manager` to the module's real `gl.Center`, the way Acme's extension does.
- No product file and no Acme product file changed.

### Item 3: PC-FB39's review CI-fix minors (RC-1 to RC-3)

These joined the batch after PC-FB39 landed (D-582, D-584). origin/platform-core at 02b43956 was merged first, cleanly.

- **RC-1** (`tm-app-init.ts`):
  - The startup initializer keeps a `reloading` flag. Once a loss has reloaded the document, any later `failed()` still emits `tm.boot.load-failed`, but returns `NEVER` without drawing `load-failed`.
  - A new test loses the Core chunk and the English string pack as modules together. It asserts both telemetry events, one reload and no `showPage`.
  - Without the flag, the test fails: run once with the guard removed, then restored.
- **RC-2** (`provide-tellma.spec.ts`):
  - An `it.each` covers three cases: offline, a non-module rejection (`new Error('boom')`), and a refused session storage (`sessionStorage` `null`, as `TM_SESSION_HOST` gives it when the browser throws). Each shows `load-failed` with no reload.
  - In the offline and refused-storage cases, the test also runs the boot side's `tmRecoverLostScript` over the same host, which reloads nothing either. That shows the two sites decide alike.
  - The boot side hears only a module script's error event, so the non-module case has no boot-side counterpart.
- **RC-3** (`tm-script-recovery.ts`):
  - "The scope" now names the startup's initializers as the second site with the boot side's scope and guard. It says they copy `tmRecoverLostScript`'s condition by hand, and that a change to the scope changes both.
  - The initializer's own comment says the same from its side.
  - The finding's other half, rewording PC-FB39's deviation in its register row, is in SPEC-AMENDMENTS.md, which I may not edit. It is passed to the orchestrator.
- **Budgets after RC-1**, measured after `pnpm run build`:

| Budget | Before | After | Limit |
|---|---|---|---|
| @tellma/core | 57.46 | 57.48 | 57.5 |
| @tellma/core cap (gzip 9) | - | 57.40 | 57.5 |
| Acme initialJs | 243.95 | 243.97 | 244 warn |
| corePrimaryFirstFrame | 55.92 | 55.95 | 56 |
| searchRoute | - | 120.93 | 121 |
| detailsRoute | - | 92.66 | 93 |
| /details | - | 29.45 | 29.5 |
| /search | - | 31.92 | 32 |

  All fit, but @tellma/core now has 0.02 KB of headroom and initialJs 0.03 KB.

**Deviations:**
1. PC-F104 adds a public test API option (`TmTestEntitiesOptions`, golden approved) and a fourth fixture (gl-entities.json). It also touches module-gl's and Acme's specs. It is still mechanical, but larger than "rename the key". Renaming only would have left the module's own specs testing a center with a Manager.
2. Tellma.Core.Tests references Tellma.Module.Gl, so the gl fixture is recorded from the real module.
3. The regional-formats flow checks `1,234,567.89` as a substring. CreditLimit is decimal(19,4) and shows at its scale, `1,234,567.8900`.
4. The zone-labels flow sets the preference by patching the sync envelope, not by writing one. The account is shared by the run's flows. It covers details instants, an instant column and a date column. Relative times, server text and Excel are left out.
5. The every-tab region flow lives in my-settings.spec.ts, not language-errors.spec.ts.
6. The forbidden and 5xx flows answer the save through `fakeProblem`: the server is never asked, so the dialogs are checked against the wire shapes, not a real refusal.
7. The signed-out-elsewhere flow could not run ten times in a row. Each pass ends the tester's identity session, so the next sign-in needs a code, and the identity engine issues at most 5 per user per hour. It ran 5 and 5, an hour apart, per project.

**Open risks:**
- Zone labels in the `ar` project depend on `Intl`'s short offset form. `PLUS_THREE` accepts `GMT` or `غرينتش`, then `+3` in Latin or Arabic-Indic digits, and nothing longer, such as `+03:00`.
- The cross-tab flow depends on the writer staying leader. If a later change hands leadership to the newest tab, the flow will see one sync, which the spec allows.
- `readWorkbookText` handles zip32 archives only, stored or deflated, with no data descriptors. That covers the server's exports, but not zip64.

- @tellma/core has 0.02 KB of headroom and Acme initialJs 0.03 KB, so the next change to the core primary will not fit.

**Examine hardest:**
- `tmTestEntities({ gl: true })`'s swap (tm-test-entities.ts): segment uniqueness and name order.
- The new C# fixture fact, and whether recording `gl.*` from Core.Tests is the right home.
- The cross-tab flow's leader assumption.
- The signed-out-elsewhere flow's origin counting: one `elsewhere`, n−1 `other-tab`.
- RC-1's flag sits in the initializer's closure. It is set only on the reload branch, and it is checked after the `boot === null` rethrow, so a test app without a boot page still sees the error.
