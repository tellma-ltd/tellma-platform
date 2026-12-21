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

## Review 1

Reviewed the batch's own diff, `git diff 02b43956 2506dae6` (bd2b9aa6 and 2506dae6, without the
merge 18c4ee02's incoming changes), by reading only. Nothing was built or run (D-424).

Verified and not findings:
- **RC-1.** `reloading` is set only on the branch that calls `location.reload()`, and is read after
  the `boot === null` rethrow. So a later loss returns `NEVER` only once the document is already
  reloading. If the reload never commits, the page stays as it would after a single loss before
  RC-1 (that also returns `NEVER`), so RC-1 adds no new way to hide `load-failed`.
  - The new test would fail without the flag. Both telemetry events are emitted before the
    decision, and `showPage` runs in the same call, so the `waitFor` cannot pass before a wrong
    `showPage`. The second call then fails `tmRecoveryAllowed`, since the mark is inside the window.
- **RC-2.** The three `it.each` cases are real negatives. With `nav.onLine`, `tmIsChunkError` or
  the null-storage guard removed, each one reloads and fails. `TmFakeSessionHost` is online with a
  controller by default, so the offline case tests only the offline condition. The boot-side calls
  run on the same host and also reload nothing. The non-module case rightly has no boot-side
  counterpart.
- **RC-3.** The scope paragraph and the initializer's comment now name each other. Only comments
  changed in `tm-script-recovery.ts`, so the boot script is byte-for-byte the same.
- **Budgets.** No `package.json`, `angular.json`, budget or cap file changes anywhere in the batch.
  RC-1's only product bytes are the flag, in `tm-app-init.ts`. No bytes moved elsewhere.
- **PC-F104, the swap.** `tmTestEntities({ gl: true })` drops every `test.` item and adds
  gl-entities.json's three lists:
  - Nothing left in the recording points to `test.Center` or `test.CenterType`: only the
    centers' own `Parent` does, and `acme.Customer`'s `ServedCustomerType` names
    `acme.CustomerType`.
  - So one entity holds `centers`.
  - `byName` uses ordinal order, as the server's `StringComparer.Ordinal` does.
  - The new spec pins all three, plus copy independence.
- **PC-F104, the fixtures.** core-entities.json and entities-chunk.json differ only by the renamed
  keys. `test.Center` keeps its place, last, as `gl.Center` was. gl-entities.json is the Golden
  helper's `ToJsonString(Indented)` shape, and the C# facts compare all four fixtures on every CI
  run, so a hand edit would fail CI. Acme's `withAcmeManager` matches the ManagerId and Manager
  members the real Acme build writes (generated `entities-*.json`: `Gl_Center_ManagerId`, `foreignKeyOf`,
  `ownership`).
- **PC-F104, which center each spec means.** Core specs cannot see the module, so `test.Center` is
  right for all of them. Notification and job keys such as `gl.center.flagged` stay plain strings.
  The only readers of the real center (module-gl's test app, Acme's centers and invoice specs) now
  read `{ gl: true }`, and no other Acme or module spec reads `tmTestEntities` with a center. The
  two hand fixes are correct, not loosened:
  - tm-merge's sorted list is the same set in ordinal order.
  - `'TEST.center'` still varies the case of both the schema and the name.
- **The project reference.** Tellma.Core.Tests already reached Tellma.Module.Gl through
  Tellma.Testing.Entities, which references it for the `gl.Centers` fixture table. So the direct
  reference adds no new edge, and ARCHITECTURE.md restricts only references from test/ into
  distributions/.
- **The zone-label patch is live.** Nothing in Acme's seed sets Riyadh. Without the patched
  `preferredTimeZone`, the display zone would be the tenant's or the device's, and `PLUS_THREE`
  could not match. So the 10/10 runs show the route reached the sync, the worker included.
- **patchJson's disposed-response catch.** Only `route.fetch()`'s "Response has been disposed"
  is swallowed, which happens only when the page cancels the request or the context closes. A
  non-JSON body or any other error still throws. The swallowed route is left unhandled, which
  matters only for a request that no one waits for.
- **The leader choice in the cross-tab flow** is a fair reading. tm-cache-refresher.ts:456-462
  says only the tab's own writes are known, so a leader that hears another tab's write races that
  tab's adoption, and 0025 §9.5 allows that race to cost one sync (R1-3 covers the test's gap).
- **AGENTS rules.**
  - No PC, decision or finding ids and no `plans/` paths outside plans/; the only spec citations
    are in inline comments.
  - Every new declaration (TS, and the C# helper) has TSDoc or XML docs.
  - The core-testing and Acme E2E READMEs are updated.
  - No platform-specific paths or commands.

### Findings

**R1-1 (major): the bidi-free export check cannot fail on an exported date, and its "dates in it"
assertion passes on any number.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/bidi-free.spec.ts:110-111`,
`support/workbook.ts:150-158`.
- **What happens:** With the Gregorian calendar (both projects), a grid export writes PostingDate
  as a serial number. Its visible form comes from a custom number format,
  `NumberFormatBuilder.DateFormat(culture, calendar)` (`ColumnEncoding.cs:243`), stored as the
  `formatCode` attribute of `xl/styles.xml`.
  - `readWorkbookText` reads only the text nodes of the worksheets and of sharedStrings.xml.
    So it never sees styles.xml, nor any attribute.
  - Format-code literals render in Excel, so a format code carrying CLDR's U+200F between the
    Arabic date parts would put a bidi control in every exported date the user sees, and the test
    would still pass.
  - That is the most likely place for this rule to break: CLDR's Arabic short date pattern carries
    the mark, and spec 0024 §7.9 lists exports by name.
  - `cells.some((cell) => DIGIT.test(cell))` is true for any `<v>` value: a serial, a decimal or a
    shared-string index. So it does not show that dates were exported, as the notes claim
    ("It has dates in it").
- **The fix:** Scan every XML part of the archive, decoded, attributes included:
  - at least `xl/styles.xml`, the worksheets, sharedStrings.xml and any manifest part;
  - for example, a `readWorkbookParts` that returns each part's decoded text, with no part
    allowed to match `BIDI_CONTROLS`.
  Then assert that the export holds a date. Either find a custom `numFmt` whose code holds date
  tokens on the PostingDate column's style, or compare against the grid's copied date.

**R1-2 (minor): the new signed-out-elsewhere flow uses up the session tester's sign-in codes, so a
CI retry of the serial block can no longer recover from a late failure.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/session-sign-out.spec.ts:420-471`.
- **The budget:** `EmailCodeService.MaxCodesPerUserPerHour` is 5, and the e2e host raises only
  the per-address cap. On a fresh CI host, one pass of the block now asks for 4 codes, where it
  asked for 3:
  - 245's first sign-in;
  - 428, after 378's sign-out;
  - 480, after this flow's sign-out;
  - 525.
- **The failure scenario:** CI runs with `retries: 1`, and a serial block retries whole. Say a pass
  fails after line 450's sign-out, for example a slow hub delivery in `allSignedOut(tabs)`: that
  pass has used 2 codes, the retry needs 4 (245, 428, 480 and 525), and the retry runs out at 525.
  - A failure in 473 after its sign-out runs out the same way.
  - With the old order, every late failure's retry stayed within 5.
  - So a recoverable flake becomes a hard red in the PR tier and on the Windows nightly legs.
  - Locally, two full runs within an hour now fail (3 codes a run in steady state, against 2).
- **The fix:** Give this flow its own principal per project, seeded like `cast.session`, so it
  draws on its own 5 codes. Or, if that is out of scope for the wrap-up, record the limit in the
  file header and in the ledger's flaky watch, so a red retry here is read as the code cap.

**R1-3 (minor): the "one request" assertion runs before the cache refresher could have sent its
sync, so a late sync would pass unseen.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/my-settings.spec.ts:379-385`.
- **What happens:** `expect(sent.filter(tmIsServerPath))` runs as soon as the other tabs' dates
  change. Those changes follow the writer's adoption. A leader refresh that is not needless waits
  out the 2 s throttle (tm-cache-refresher.ts, step 4) before its `client/sync`. So a regression
  in the leader's needless check, or in the hub tag the write moves, could send the sync after the
  assertion.
  - The run that saw one sync with a later writer only shows that this ordering caught it once.
  - support/tabs.ts already has `refresherSettled(page, tenantId, paths)`: no sync lock held or
    queued, then 2.5 s with no request. It is for exactly this.
- **The fix:** Call `await refresherSettled(page, 1, sent)` before the assertion.
  - Optionally, pin the race 0025 §9.5 allows rather than only avoiding it: a second pass whose
    writer is not the leader, asserting the locale write plus at most one `client/sync`.

**R1-4 (minor): the forbidden dialogs' messages are checked only for the permission label, so a
wrong message passes.** `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/language-errors.spec.ts:84, 323-325`.
- **What happens:** The test checks only that each message contains the permission label:
  - For `restricted-path`, it checks that the message contains `Customers` (`العملاء`). Spec
    0024 §11's message is "It needs full “{resource}: Read” access…", but a message naming
    “Customers: Create and edit”, or the no-grant message, also contains that word.
  - For `no-grant` and `outside-filter`, both check only for "Customers: Create and edit", so
    swapping their messages fails nothing. The titles are checked exactly, so the dialog is right
    in title only.
- **The fix:** Assert each reason's whole message, per language, as the string packs word it, with
  `toHaveText(…, { exact: true })` as the titles are. Or at least assert `Customers: Read` for
  `restricted-path` and each reason's distinguishing sentence.

**R1-5 (minor): the zone-labels flow covers three of §7.8's rows, one dropped row is cheap now,
and its comment on London's summer time is wrong.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/language-errors.spec.ts:94, 411, 413-470`.
- **Dropped rows:** Spec 0024 §13 asks for labels "present or absent per §7.8's table". Deviation
  4 leaves out:
  - the `tm-relative-time` tooltip (label) and relative time itself (no label);
  - wall-clock `datetime` values;
  - server text and Excel.

  Excel is now a few lines: this batch's own `readWorkbookText` (with R1-1's attribute scan) can
  check that an exported CreatedAt column carries no `GMT` or `غرينتش`, in the cells or the
  number format. The relative-time pair needs only a page that shows one, such as the audit card
  if it has one.
- **The comment:** "three hours behind it all year: neither keeps summer time now" (lines 94 and
  411) is false. Europe/London keeps BST (UTC+1) from late March to late October, so it is 2 hours
  behind Riyadh then. The assertions still hold all year, since `PLUS_THREE` is the display zone's
  offset and the offsets always differ. But the comment invites a later change that relies on a
  fixed 3-hour gap.
- **The fix:** Add the Excel check, and the relative-time pair if a page shows one. Otherwise
  carry the omissions to the register as part of deviation 4. Reword the comment: Riyadh is UTC+3
  all year, London UTC+0 or +1, so the offsets differ in every season.

**R1-6 (minor; an ARCHITECTURE.md misalignment to flag): `@tellma/core-testing`'s public API now
names a module.** `client/projects/core/tellma-core-testing/src/tm-test-entities.ts:38-46`,
`fixtures/entity-model/gl-entities.json`, `client/api/core-testing.api.md`.
- **What happens:** `TmTestEntitiesOptions.gl` and the GL recording live in the core-layer test
  kit. ARCHITECTURE.md says a pack's client code lives in the pack's package ("The Centers pages
  ship in `@tellma/module-gl` because `Center` is a GL entity"). The core kit's API then grows a
  flag per module (`{ gl, sales, … }`), and core-testing must be re-recorded and re-approved
  whenever a module's entities change.
- **The fix:** Either:
  - export the module's recording from `@tellma/module-gl` (a testing entry beside its test app),
    with a generic `tmTestEntities({ replace: recording })` seam in core-testing;
  - or keep it, and have the orchestrator add a line to ARCHITECTURE.md's `@tellma/core-testing`
    row saying the kit carries the reference module's recording.

**R1-7 (minor): the tests-run lists leave out some tests the change touches (PLAN.md §7.1 items 2
and 4).** Commit messages of bd2b9aa6 and 2506dae6, and the notes' repeat table.
- **The refactored flows:** Two existing flows were refactored onto shared helpers, but neither is
  listed as run:
  - my-settings.spec.ts's 'regional-formats: a region change re-formats a date the app already
    shows', now on `regionWhoseDateDiffers`;
  - layout-shift.spec.ts's 'a cold entry keeps its page stable…', now on `unexpectedShifts`.

  The repeat table lists only the eight new flows, and a `--grep` on one test of a serial block
  runs that test alone.
- **The client gates:**
  - bd2b9aa6 adds a public declaration to core-testing but lists no `docs:build`.
  - 2506dae6 changes `provide-tellma.spec.ts` but lists no `lint:test` and no `docs:build`.
- **The .NET build:** bd2b9aa6 adds a project reference but builds only Tellma.Core.Tests, not
  `Tellma.slnx` once at the end.
- **The fix:** In the next round, run the two refactored flows on chromium and chromium-ar, plus
  docs:build and lint:test for core and core-testing, and the solution build. Then list them.
  Otherwise, name the pc/PC-FB42 CI run that covers them.

### Responses

**R1-1: fixed.**
- `support/workbook.ts`:
  - `readWorkbookText` is gone.
  - `readWorkbookParts(path)` decodes every `.xml` and `.rels` part of the archive: each text node, CDATA section and attribute value, with character references decoded and the byte order mark dropped. That covers styles.xml's `formatCode`, the sheets, the hidden `_tellma` manifest sheet, the workbook, the relationships and `[Content_Types].xml`.
  - `readWorkbookCells(path)` returns the first sheet's cells, each with the number format code its style applies, through `cellXfs` and `numFmts`. It handles shared, inline and numeric cells.
  - Both match elements with or without a namespace prefix: the app's export writes `<x:c>`, `<x:numFmt>` and so on, and its parts start with a BOM.
  - `isDateFormat` and `isDateTimeFormat` read a format code's tokens, without its locale tag, quoted literals or escapes.
- `bidi-free.spec.ts`:
  - The export must hold at least 3 numeric cells shown through a date format, each a serial after 2000. Measured: 20 cells, `[$-0809]dd/mm/yyyy` on chromium and `[$-0401]d/m/yyyy` on chromium-ar.
  - Then no text or attribute of any part may match `BIDI_CONTROLS`. A failure names the part and the text.
- **The mutation proof (recorded here, then reverted).**
  - `NumberFormatBuilder.DateFormat` was changed locally to `DateCode(culture).Replace("/", "/\u200F", StringComparison.Ordinal)`.
  - The flow then failed on both projects, at the parts assertion: `xl/styles.xml: "[$-0809]dd/‏mm/‏yyyy"` and `xl/styles.xml: "[$-0401]d/‏m/‏yyyy"`. The date-cell assertion still passed, so the reader found the format and only the bidi check failed. Log: PC-FB42-fix1-mutation.log.
  - Reverted with `git checkout`. The solution was built again ("Build succeeded", 0 warnings), and the next runs passed.

**R1-2: fixed, with a principal of its own per project.**
- New seed principals:
  - `elsewhere-en@localhost` (`…0032`) and `elsewhere-ar@localhost` (`…0033`), both `Sales`. They are in `AcmeDevelopmentPrincipals` (and in `Individuals`), the web host's `DevUsers`, the sample-data step's individuals, `SampleDataTests`' list and both READMEs.
  - The step version is 10, so a kept tenant at 9 gains them on its next migrate. That happened on this slot's kept pc4 databases.
- E2E side:
  - `ACME_PRINCIPALS.elsewhereEn` and `elsewhereAr`, with `elsewhereAr` in `ACME_ARABIC_READERS` before the pin keeper.
  - A new cast member, `cast.elsewhere`.
  - The flow moved out of the serial block into its own `describe('signed out elsewhere')`.
  - The file header and the E2E README record the code budget.
- **The counts, per pass:**

  | Principal | Fresh host | Kept host | Worst retry |
  |---|---|---|---|
  | Session tester's block | 3 codes: line 245's first sign-in, the kept-cookie flow's first sign-in after the telemetry flow's sign-out, and its final sign-in again (as before this batch) | 2 | A late failure after a sign-out has used at most 2, and the retry needs 3, so 5 at most: within the cap of 5 |
  | Elsewhere tester | 1 (its first sign-in; the other browser reuses the kept identity sign-in) | 1, or 0 when global setup's sign-in is still kept | 1 + 1 = 2 |

  The Arabic project's global setup asks each kept-sign-in-ended principal for one more code, so `session-ar` and `elsewhere-ar` can reach 4 and 3.
- Web.Tests, which checks that `Individuals` equals the seeded `DevUsers`: 81 passed. `SampleDataTests` is Integration and was built, not run.

**R1-3: fixed, and it uncovered the nightly failure's cause.**
- `refresherSettled(page, 1, sent)` now runs before the assertion.
- **Root cause of the coordinator's nightly failure** (dispatch 50739264197, `preferences/set` and, on chromium-ar, two `client-telemetry` requests):
  - `preferences/set` is the writer tab's own recents write, not a write the pick causes. Recents count `/1/me/region` as a visit once it has shown for 2 s, and write the `nav.recent` write-behind key 2 s after that.
  - A diagnostic run logged the body `{"items":[{"key":"nav.recent","value":"[{\"p\":\"me/region\",…}]"}]}`. It was sent about 1.3 s after the pick, about 4 s after the page opened, with its own `cache.changed preferences` event.
  - On a slow host the pick lands inside that 4 s.
  - In isolated runs (`--workers 1`) before the fix, one `client/sync` also showed in the settle window, in 2 of 2 first attempts: the leader syncing again after the two preference writes' hub events and adoptions interleaved. I did not trace it to the line: the likeliest cause is the out-of-order adoption that 0025 §9.5's refresher already expects ("the next header repairs it"). After the visit write was moved before the pick, it never showed in 60 serial runs: 20 at repeat-5, then 40 at repeat-10. So I read it as a cost of the two writes overlapping, not as a request the locale change itself needs. A product change to make overlapping writes from one tab cost no sync would be a separate item.
  - So the "one request" promise holds for the change. The flow now does three things:
    - It records visit writes from the start, and waits for the region page's own visit write before it opens the other tabs.
    - It sets aside any later write whose items are all `nav.recent`. It also checks that the number of `preferences/set` requests equals the number of such visit writes.
    - It excludes `/api/client-telemetry`, as `session-sign-out` and `support.spec.ts` treat telemetry separately. A tab sends a batch as it hides, and the batch carries no data.
  - `tmIsServerPath` is unchanged: it is a public core-testing export used by many flows, and telemetry is a server path.
- **The knock-on in 315, confirmed and fixed.**
  - `regionWhoseDateDiffers` picked the first region whose date differs from the default's region. When a failed attempt left that region picked, the retry's pick equalled the current value, which writes nothing: "No users/me/locale write came back within 30 s". My own `--workers 1` run reproduced this, 8 times after one failure.
  - It now reads the selected option (`aria-selected`) and compares against that region's date, so a retried block picks a region that differs from the one left behind. `resetLocaleField` then puts the default back.
- This was exercised: the diagnostic run after the failed `--workers 1` run started with the region still left picked, and passed.
- The optional second pass, a writer that is not the leader, is not added. The flow keeps the leader writer, and the allowed race stays undocumented by a test.

**R1-4: fixed.** Each reason's whole message is asserted with `toHaveText`, per language, as the string packs word it for the arguments:
- the Access tab's permission names;
- `Customers: Read` for `restricted-path`;
- the Arabic imperative's base form, since the editor's account has no gender.

**R1-5: fixed.**
- **Excel.** The zone flow exports the `Code,CreatedAt` customers grid. It checks the following:
  - The instants are numeric cells shown through a date-and-time format. Measured: 56 cells on chromium-ar, `[$-0401]d/m/yyyy h:mm:ss AM/PM`.
  - No text or attribute of any part matches `GMT` or `غرينتش`.
- **Relative time.** These can be checked without a clock race, because the assertions are about the label, not the text:
  - The administrator (who reads users in both projects) opens the sample invited user's Sign-in tab.
  - The `tm-relative-time` text must be non-empty and carry no label.
  - Its accessible description, the tooltip's absolute time, must match `PLUS_THREE`.
- **The comments** now say that Riyadh is GMT+3 all year and London GMT or GMT+1, so the offsets differ in every season.
- **Still not covered:**
  - wall-clock `datetime` values: no Acme entity has one;
  - server text: no server-written instant text is reachable from the grid or details pages.

  Both stay under deviation 4.

**R1-6: kept the current shape, and why.**
- `@tellma/module-gl` has two entry points, `.` and `./centers`. Both ship and are budgeted (`tellma.budgetsInKb` in its package.json), and both have api-extractor goldens.
- Its test app, `src/tm-gl.testing.util.ts`, is an internal file that only its own specs import by relative path. It is not exported.
- The recording has a second reader outside the module: Acme's client specs (`sales-invoice-details.spec.ts`, `my-center-details.spec.ts`), which can reach module-gl only through a package entry point.
- So moving `gl-entities.json` into module-gl would need either:
  - a new entry point, `@tellma/module-gl/testing` (an ng-package.json, a golden, a budget row and a README section), shipped in the published package; or
  - a new package, `@tellma/module-gl-testing`, as core-testing and core-ui-testing are for their layers.
- The brief's rule for that case is to keep the shape.
- A generic `{ replace: recording }` seam in core-testing alone would still need the recording exported from somewhere, so it would only move the module's name from an option to an export.
- ARCHITECTURE.md was not edited. This is the misalignment to resolve (see decisions).

**R1-7: run and recorded.** The table below includes the runs for R1-1 to R1-5.

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | "Build succeeded", 0 warnings, 0 errors (twice: before and after the mutation revert) |
| `dotnet format --verify-no-changes` (Acme, and the Acme integration tests) | no changes; only the workspace-load notice |
| Acme Web.Tests, PR tier | 81 passed |
| `docs:build` | OK, 96 components, no generated file changed |
| `lint:test` | 54 files, 618 tests passed |
| Acme E2E lint and typecheck | clean |
| `a region change re-formats a date…` (refactored) | `--repeat-each 5 --workers 1`: 5/5 per project; within the repeat-10 below |
| `a cold entry keeps its page stable…` (refactored) | `--repeat-each 5`: 5/5 per project |
| bidi export, forbidden reasons, zone labels | `--repeat-each 5`: 5/5 per project |
| cross-tab one request, and 315 | `--repeat-each 10 --retries 0 --workers 1`: 40/40 (10 per flow per project), after the fix; the same command before it failed the cross-tab flow's first attempt on both projects |
| signed out elsewhere, and the session tester's block | the whole file once on both projects: 14/14; the elsewhere flow also passed 2/2 in each earlier full pass of the changed flows |
| zone labels on firefox and webkit | `--repeat-each 2`: 4/4 |

- **Why `--workers 1` for the auditor's flows.** `--repeat-each` runs the copies of a serial block in parallel workers. Those copies share the one auditor principal and its stored region, so they interfere: my default-worker run failed 5 of 20 that way. CI runs the block once per project, so serial runs are the faithful timing.
- No client product code changed in fix1, so the budgets were not measured again. Each budget stays at the last measurement: @tellma/core is 57.48 of 57.5.
