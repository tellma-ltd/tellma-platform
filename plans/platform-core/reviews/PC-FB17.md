# PC-FB17: Chunk-error views on search, admin and support; parameter placeholder below sm; stored pivot headers; warm-launch setup race

## Implementer notes

PC-FB17 is a fix batch of five items (D-517): PC-F225, PC-F226, PC-F229, PC-F230 and PC-F228.
None has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. Three are fixed
in one commit on `pc/PC-FB17` (PC-F226, PC-F230, PC-F228). **Two are dropped**: PC-F225 (no
bytes in `/search`) and PC-F229 (it builds on PC-FB14's fix1, which has not landed). Both are
explained below with what each needs.

### What was built

**PC-F226: `/admin`'s and `/support`'s chunk-error views follow the shared rule**
(`admin/src/tm-admin-chunk-error.ts`, `support/src/tm-support-chunk-error.ts`)

- Both views' offline Try again called `location.reload()` directly, so a press while the browser
  was offline swapped the app for the browser's own offline page. Both now call
  `ɵtmRetryInPlace(injector, error)`: online it reloads the document through `TM_SESSION_HOST`;
  offline it keeps the view and announces "You're offline" politely.
- Each view keeps one `Error('Loading chunk failed: a deferred block did not load.')`. Angular gives
  an `@error` block no error object, so the view words its own as a module's failure reads, which
  makes `tmIsChunkError` true. The same error goes to telemetry, whose message was "A deferred chunk
  did not load." (nothing matched on that text).
- `TM_SUPPORT_RELOAD`, the support view's test seam for the reload, is gone (it was internal to the
  entry point and not in its API report). The specs fake the browser with
  `tmFakeSessionHostProvider`, as PC-FB13's sites do.
- Tests:
  - `tm-support-request-details.spec`: the existing Try again test now counts `browser.reloads`.
    New: "keeps the offline view on Try again while the browser is offline, and says the app is
    offline" (no reload, the view stays, `LiveAnnouncer.announce("You're offline")`).
  - `tm-access-page.spec`, new: "loads the document again on Try again after the page's chunk did
    not load, and keeps the view while the browser is offline". Offline first (no reload,
    announced), then online (one reload).
- The core README's access-page paragraph says what Try again does while offline.
- Budgets: `/admin` 30.44 → 30.43 of 30.5; `/support` 14.95 → 14.93 of 15.

**PC-F230: a stored report's pivot scrolls in its own box, under header rows that stay put**
(`reports/src/tm-report-page.ts`)

- Checked against spec 0034 §6.2 ("Headers always stick to the top") and §3.3 (the header, the bar
  and the footer never move). The row is a defect. Measured in the Release build at 1280×480:
  - the details band is 271 px tall;
  - the report page, the host and the pivot grow to 698 px;
  - the band scrolls, and the pivot's own scroller never does, so its sticky header cells have
    nothing to stick within.
- Root cause:
  - `TmReportPage`'s style targets its host by class (`.tm-report-page { display: flex; … }`)
    under emulated encapsulation, so the rule matched nothing (computed `display: block`);
  - the details hatch gives its child `flex: 1 0 auto`, so the page grew with its content.
- Fix: `:host { display: block; block-size: 100cqb; }`. The band is a size container with no
  padding for a hatch, so `100cqb` is its visible height. The host's `block-size: 100%` then
  resolves against it: the output fills what the bar leaves, and the pivot's scroller scrolls.
- After the fix, at 1280×480: the page is 270 px; the pivot is 232 px with 660 px of rows; the band
  has nothing to scroll. Dashboards and other hatch pages are unchanged: the rule is on
  `tm-report-page` alone.
- Test: `pivot-sticky.spec` "a saved pivot taller than its page scrolls in its own box, under
  header rows that stay put". The seeded sales-by-center pivot, every row open, at 1280×480:
  - the pivot's scroller overflows and the band does not;
  - after a wheel over the rows, the pivot's `scrollTop` is above 0, a header cell's box is
    unchanged and the band's `scrollTop` is 0.
  - On the build without the fix it fails at the first check ("the rows overflow the pivot").
- `/reports` 20.28 → 20.29 of 20.3.

**PC-F228: warm-launch's user switches leave the user's app first** (`warm-launch.spec.ts`, test
only)

- The `beforeEach` leaves the page on `/1`, signed in as the user. Two tests then sign in as the
  administrator on the same page:
  - "a role's page and the Invoicing settings tab…";
  - the quarantined "My settings…".
- The still-running app sees the administrator's session at its next check and restarts at `/`
  (its changed-user path), which can abort the test's own `goto('/1')`.
- Both tests now `goto('about:blank')` before `signInAs`, as `signInAs`'s contract asks ("a flow
  that switches users leaves the app first") and as `report-journeys.spec` does. The quarantine
  tag stays: its quarantine is for a ChunkLoadError (PC-F223), not this race.

### Deviations

1. **PC-F225 dropped: the search host's chunk-error view does not fit `/search`.** A first cut was
   built and measured with the gate's own linked measure (`size:check`):
   - **What it did:** an `@error` on each deferred block (tabs, tabs menu, drill row, More, view
     toggle, tiles), each handing the failure to the host. The host also caught the results
     component's, the tree's and the filter-panel/column-editor chunks' rejections. It ran the
     update check and showed `tm-route-error` (client-outdated or offline) in place of the rows,
     with Try again on `ɵtmRetryInPlace`. The error views' fallback line in `tm-search-state` was
     moved onto the rule too.
   - **What it measured:** `/search` 31.45 → 31.87 against 31.5 (+0.42 KB).
   - **Without the six `@error` blocks:** 31.81.
   - **With no view at all,** only the hooks that catch the failures: 31.74. So the plumbing alone
     is +0.29 KB.
   - **Acme's `searchRoute`** has 0.19 KB left (120.81 of 121), so it would break too.
   - **Not taken:**
     - Moving page-context or toolbar code into lazy chunks: it changes what loads when.
     - Reusing the region's existing error state with a `TmApiError({ kind: 'offline', code:
       'layout-not-loaded' })`, as the details layout does: the region's state renders inside the
       grid's empty template or the tiles, which are the very parts whose code failed, so it still
       needs its own slot.
   - The code is reverted: the search sources are the base's, and `/search` measures 31.45 again. This is PC-FB13's dropped
     part again, now with a measured cost. It needs a ruling on the `/search` and `searchRoute`
     ceilings (about +0.5 KB and +0.5 KB), or a savings pass on the search host first.
2. **PC-F229 dropped: depends on unlanded work.** The row builds on PC-FB14's fix1 (64cfea22): the
   placeholder's `calc(… var(--field-height-sm) …)` and the report-geometry test "the output keeps
   its box when the bar's code lands". Neither is on `origin/platform-core` (fetched again before
   commit; PC-FB14 is still integrating).
   - Doing it here would either conflict with PC-FB14 or carry its unlanded commits into this
     branch.
   - It should run once PC-FB14 lands:
     - a `@media (width < 576px)` placeholder at the compact bar's height (the PC-FB14 calc with
       the narrow gap);
     - the no-move test extended to a width below 576 px.
3. PC-F230's fix is on the stored page's shell only. The coded page's shell
   (`.tm-coded-report-page`) and the shared body (`.tm-report-page-body`, `> tm-report-host`)
   carry the same dead class-on-host rules. Making them live changes the coded page's layout chain,
   so they are left as they are (see open risks).

### Open risks

- **The coded report page overflows its route host.** Measured at 1280×480 on the credit
  exposure page:
  - the route host is 408 px, and the coded page is 545 px (its header over a 408 px report host);
  - so the shell's `main` scrolls by the header's height while the output itself stays bounded;
  - the header can therefore move when the page scrolls, which §3.3 forbids.
  - The cause is the same dead host rules. This is a new finding, not fixed here (it changes the
    coded page's layout chain and the report-geometry baselines); it needs a row of its own.
- At very short windows `100cqb` leaves the output whatever the bar does not use, down to 0, with
  no floor. The band no longer scrolls the page to reveal more. Spec 0034 sets no minimum.
- Local warm-launch timing is load-sensitive on this shared machine (see Tests). The race fix is
  shown by the absence of aborted navigations, not by an all-green run.

### What reviewers should examine hardest

- `tm-report-page.ts`: `100cqb` resolves against `.tm-details__band`, the nearest size container.
  Check that nothing else hosts `TmReportPage` (the picker's modal band, a dashboard tile), and
  that the inline `tm-report-page-body` between the page and the host does not change what `100%`
  resolves against in any engine. Only Chromium was run (Firefox and WebKit run nightly).
- `tm-admin-chunk-error.ts` and `tm-support-chunk-error.ts`: the worded error that makes
  `tmIsChunkError` true. A view that reached `@error` for a non-module reason would now reload
  rather than stay; Angular's `@error` fires only for dependency loading, so I believe that cannot
  happen.
- PC-F225's measurements, before a ceiling ruling: the variants were measured by editing the built
  FESM's template and re-running the gate's bundler (scratch tool, not committed).

### Tests run

- Client: `lint`, `typecheck`, `typecheck:emitted`, `tokens:check`, `api:check` (no report
  changed), `docs:build`: all pass.
- `ng test core`: `tm-access-page.spec` and `tm-support-request-details.spec` (32 passed);
  `tm-report-page.spec` and `tm-report-host-page.spec` (57 passed).
- Acme unit tests: 41 passed.
- `ng build core` + `size:check`: gate OK.
  - `@tellma/core` 58.16 of 58.2;
  - `/admin` 30.43 of 30.5;
  - `/support` 14.93 of 15;
  - `/reports` 20.29 of 20.3;
  - `/search` unchanged at 31.45;
  - `/details` unchanged at 29.24.
- Acme Release build: `initialJs` 245.35 (warn 245.5), `corePrimaryFirstFrame` 56.59 of 56.6,
  `detailsRoute` 92.51 of 93, `searchRoute` 120.81 of 121.
- Acme E2E: `lint` (prettier check) and `typecheck` pass.
- E2E (`TELLMA_E2E_SQL=container`, the Release build as `TELLMA_E2E_WEBROOT`):
  - `pivot-sticky.spec`, the new test: failed on the build without the fix; with it, 6 of 6
    passed (chromium and chromium-ar, `--repeat-each 3 --retries 0`).
  - `pivot-sticky.spec` (the other tests), `pivot-geometry.spec` and `report-geometry.spec`: all
    passed in chromium and chromium-ar at repeat 3. This was the run before the new test's header
    measurement was corrected to a cell; that test's six runs failed on measuring the row, not
    the cell.
  - `warm-launch.spec`, chromium, `--repeat-each 10 --retries 0`, without `@quarantine`:
    178 passed, 12 failed, all timing medians just over a second (for example `/1/roles/1000:
    1049, 1067, 956 ms`) on a shared machine, partly while `api:check` and `docs:build` ran beside it,
    plus one studio chunk load ("Failed to fetch dynamically imported module", the localhost
    worker stall class). No aborted navigation in any run. The pinned `test.fail` gaps (517, 741)
    failed as pinned.
  - The two user-switching tests (the role's page and the quarantined My settings), chromium and
    chromium-ar, `--repeat-each 10 --retries 0 --workers 2` with `TM_PERF_MULTIPLIER=3` (PC-FB16's
    setup for the race): 40 of 40 passed.
  - `warm-launch.spec`, chromium-ar, `--repeat-each 3 --retries 0`, without `@quarantine`, at
    multiplier 1: 49 passed, 8 failed, all timing medians between 1.0 and 1.2 s. No aborted
    navigation.

## Review 1

Reviewed commit 6f8403e5 by reading the diff, the touched sources and tests, spec 0024 §4.4, §8.7
and §11, 0026 §4.1, 0034 §3.3, §6.2 and §10, PLAN.md §6-§7, the ledger rows PC-F225, PC-F226,
PC-F228, PC-F229 and PC-F230, the Flaky table and D-517. No build, test, e2e or size run (D-424);
the branch's only CI run (49865883518) was skipped, so every measured figure is the implementer's.

Checked and found sound:

- **PC-F226.** Every `@error` block in `admin` (access page, its user picker, the Access tab, the
  two My settings sections) and `support` (the request details) renders one of the two views, and
  both now call `ɵtmRetryInPlace` exactly as the route host, `TmChunkLoad` and the dashboards do:
  online it reloads through `TM_SESSION_HOST`, offline it keeps the view and announces
  `tm.errors.offline.title` politely. The worded error is sound. Angular enters `@error` only when
  the block's dependency loader rejects. That is a module that failed to fetch or to evaluate, and
  either one stays failed for the life of the document, so a reload is the only way back. The
  "Loading chunk" wording matches `tmIsChunkError`, and both new unit tests would fail if the view
  went back to `location.reload()` or lost the offline branch.
- **PC-F230.** `:host { display: block; block-size: 100cqb; }` resolves against
  `.tm-details__band`, the nearest size container: `.tm-details__hatch` is not a container, and the
  hatch override (two classes) beats the narrow-width band padding (one class), so the band has no
  padding at any width. `tm-report-page-body` stays inline, so `tm-report-host`'s
  `block-size: 100%` resolves against `tm-report-page`, the nearest block container, whose height
  is definite. `cqb` is the block axis, so RTL changes nothing. `TmReportPage` is created only by
  the `core.Report` declaration's `page` hatch, and in create mode (the only mode a picker modal
  would open) it renders nothing. The fix meets §3.3 ("the header, bar and footer never move"),
  §6.2 ("Headers always stick to the top") and §10.1 (the bar "stays in view while the output
  scrolls"). The new e2e test's first assertion (the pivot's scroller overflows) cannot hold while
  the page grows with its rows, so it fails without the fix. Its later assertions check a header
  cell's box and the band's `scrollTop`, which is what sticking means.
- **PC-F228.** `signInAs`'s contract says a flow that switches users leaves the app first, and
  §8.7's `location.replace('/')` belongs to the old document only. With the page at `about:blank`,
  no app is running to restart, so the race cannot occur at all. The proof is in the code path,
  not in timing samples. The product behaviour stays covered: the changed-user restart is §8.7's
  specified path, and warm-launch never tested it. The 40/40 runs are supporting evidence only. The
  full-spec failures are timing medians on a loaded machine. They come from the existing
  load-sensitivity class and not from this change, which adds one navigation before the timed
  section.
- **The implementer's new finding is real and out of scope.** `TmRouteHost` is
  `:host { display: block; block-size: 100%; }`, and `tm-coded-report-page` and
  `tm-report-page-body` are inline because their class-on-host rules are dead. So the coded
  page's `tm-report-host` takes 100% of the route host, and the `tm-page-header` adds its own
  height above it. That is the measured 545 against 408. The shell's `main` then scrolls the
  header and the parameter band away, against §10.1. PC-F230's row is about the stored page, and
  the coded pivot itself stays bounded, so its headers stick. The coded page needs a fix row of its
  own. That row should also take the three dead host rules (deviation 3). They are a trap: making
  `.tm-report-page-body` live as written would give `tm-report-host`'s `100%` an auto-height
  parent, and the stored page would grow again. Only the new e2e test would catch that.
- **The drops are justified.** PC-F225: the first cut measured 31.87 against 31.5 with the gate's
  own `size:check`. The search sources in this commit are the base's, and Acme's `searchRoute` has
  0.19 KB left. So the item needs a ceiling ruling, which D-517 says to drop for. A route-host
  seam would not be free either, since `@tellma/core` is at 58.16 of 58.2. PC-F229: 64cfea22
  (PC-FB14 fix1) is not an ancestor of this commit or of `origin/platform-core`, and the row's
  placeholder `calc` is only in that commit. No file of PC-FB14's unlanded commits overlaps this
  batch.
- The short-window risk (`100cqb` has no floor) matches the coded page's existing model. 0034 sets
  no minimum, so it is not a finding.

### Findings

**R1-1 (minor) The admin and support views' failed chunk is still recorded with `errorClass`
`Error`, not `ChunkLoadError`.**
`client/projects/core/tellma-core/admin/src/tm-admin-chunk-error.ts:60`,
`client/projects/core/tellma-core/support/src/tm-support-chunk-error.ts:60`, against
`client/projects/core/tellma-core/src/observe/tm-error-capture.ts:16`. Spec 0026 §4.1 records a
failed dynamic import with `errorClass` `ChunkLoadError`. Telemetry classes errors by its own
pattern (`Failed to fetch dynamically imported module|error loading dynamically imported
module|Importing a module script failed`), which differs from `tmIsChunkError`'s. The new message
"Loading chunk failed: …" matches the second pattern but not the first. So every failed admin or
support block still reaches telemetry as `Error@<view's chunk>`, outside the `ChunkLoadError`
class that the route host's and the other lazy sites' failures fall in. The commit rewrote this
error so that it "reads as a module's failure", but the claim holds for Try again only. The old
message had the same gap, so this is not a regression.

Suggested fix: give `tmErrorClass` the same pattern as `tmIsChunkError`. Either add
`ChunkLoadError|Loading chunk` to `CHUNK_LOAD`, or have both import one shared pattern;
`tm-error-capture` is in the lazy pipeline chunk, so no route budget moves. Add a case for
"Loading chunk failed" to `tm-error-capture.spec.ts`'s "names a failed dynamic import
ChunkLoadError" test. Otherwise, record this as a new fix row.

**R1-2 (minor) Several existing tests of the changed code were not run (PLAN.md §7.1 item 4).**

- *Unit:* `client/projects/core/tellma-core/admin/src/access/tm-user-access.spec.ts:350-371`
  renders `TmAdminChunkError`'s `@error` path and checks its telemetry item. It is not in the
  commit's list of tests run.
- *E2E:* the stored report page's layout changed for every stored report. Any pivot, list or chart
  taller than the band now scrolls inside the output, and the band no longer scrolls. Of the
  Chromium specs that open `/1/reports/{id}`, only `pivot-sticky`, `pivot-geometry`,
  `report-geometry` and `warm-launch` ran. These did not run:
  - `pivot-rtl` (checks scrollbar and column placement, and a stored pivot now gets a vertical
    scrollbar);
  - `report-keyboard` (moves focus through rows that now scroll in the pivot or the grid, not the
    band);
  - `report-axe`;
  - `report-rtl-widths`;
  - `chart-rtl`;
  - `report-journeys`;
  - `run-supersede`;
  - `report-feedback`.

  Failure scenario: a keyboard or RTL assumption that relied on the band scrolling breaks. GitHub
  CI would then catch it at integration instead of in the cycle. Only a run can settle whether any
  of them breaks.

Suggested fix: run `tm-user-access.spec` and those e2e specs in chromium and chromium-ar before
integration, and add them to the commit's test list. Alternatively, state in the fix commit that
the pc/PC-FB17 CI run is the evidence for them.

### Responses

**R1-1: fixed.** `tmErrorClass` (`src/observe/tm-error-capture.ts`) no longer keeps its own pattern.
It asks `tmIsChunkError`, the test Try again uses, so every failure the app treats as a module's is
classed `ChunkLoadError`. That includes the admin and support views' "Loading chunk failed: …",
Webpack's "ChunkLoadError" and "Loading chunk …", and each engine's dynamic-import wording, which
the old pattern already covered.
- The import pulls nothing new into the pipeline's lazy chunk: `tm-chunk-error` is already in the
  primary, through `TmApp` and the route host.
- `@tellma/core` stays at 58.16 of 58.2.
- `tm-error-capture.spec`'s "names a failed dynamic import ChunkLoadError" test gains the deferred
  block's message, and the title now says so.

**R1-2: run; nothing broke.** All of these ran against the Release build of 6f8403e5 (the stored
page's layout is unchanged in fix1).
- *Unit*, `ng test core`, 5 files and 153 tests, all passed:
  - `tm-user-access.spec`;
  - `tm-error-capture.spec`;
  - `tm-telemetry-pipeline.spec`;
  - `tm-access-page.spec`;
  - `tm-support-request-details.spec`.
- *E2E, chromium,* `--retries 0`, without `@quarantine`: 35 passed, 0 failed, 5 skipped.
  - Specs run: `pivot-rtl`, `report-keyboard`, `report-axe`, `report-rtl-widths`, `chart-rtl`,
    `report-journeys`, `run-supersede` and `report-feedback`.
  - The skips are by design and named by their own `test.skip`:
    - `report-rtl-widths`' four widths, "The right-to-left widths are the Arabic project's alone";
    - `report-journeys`' customer-editor card test, "The seeded customer editor reads Arabic".
- *E2E, chromium-ar:* `report-rtl-widths`, so its four widths are not left unrun: 4 passed.
- There were no environmental failures to record.

Checks for fix1: client `lint`, `typecheck` and `api:check` (no report changed) pass; `ng build
core` + `size:check` gate OK (`@tellma/core` 58.16 of 58.2).

### CI fixes (integrate)

**CI run 49955221221, chromium-ar, `warm-launch.spec.ts:482`: fixed at the cause.** The test failed
on its first try and passed on retry. The coded credit-exposure page's header end slot went from
30 to 38 px tall for one frame (14,88 1080x30, then 14,84 1080x38 at 481.8 ms), then back.
- *Root cause.* The end slot holds `tm-page-action-bar`. Its `@defer (on immediate)` block inserts
  `tm-page-action-bar-view` in creation mode when the chunk resolves, which also drops the
  placeholder. The view's first update pass runs in the change detection that this schedules, and
  a frame can paint before that pass. In that frame, the view shows only its static More button.
  The button has the default 38 px height because its `tm-button--sm` and `tm-button--ghost`
  classes are host bindings, and the primary buttons, which come from `@for`, are not created
  yet.
- *Measured locally.* A frame log of the end slot over six warm launches (chromium-ar) showed the
  same sequence every time: 30 px (placeholder), 38 px (the view's More button alone), 30 px
  (the view drawn).
- *Not this batch.* `git diff 214e850b HEAD` touches none of these: `details/`, `core-ui/`,
  `tm-report-page-body.ts` or `tm-coded-report-page.ts`. The batch's `tm-report-page.ts` change
  styles only the stored page's host. The bar has rendered this way since PC-162 and PC-198 on
  `platform-core`. `main` has no action bar at all.
- *Fix.* This follows the search page's deferred controls (`styles/tm-search.css`).
  - The stand-in, which is the bar's existing disabled fallback, now sits beside the deferred
    block instead of in its `@placeholder`.
  - The view stays `display: none` until its More button has its look (`:has(.tm-button--ghost)`),
    and the stand-in hides in that same frame.
  - In its `afterNextRender`, the view clears a `standin` signal. It reaches the signal through
    the element seam it already injects, so the bar drops the stand-in and the page holds one
    set of buttons.
  - When the view's code cannot load, the live fallback's More button hides the stand-in.
- *Budget.* `/details` measured 29.37 KB (it was 29.24) against 29.25, so it takes the 29.5 that
  D-541 allows, with a budgetNotes entry. An output listened to by the bar measured 29.40 and was
  not used. The view chunk is 1.95 of 2. `/reports` is unchanged at 20.30 (the bar is in
  `/details`).
- *API.* `core.details.api.md` gains the bar's protected `standin` signal.
- *Unit test.* `tm-details-hatch.spec`'s `barBlock` skips descending into a block that renders
  nothing in its state. Angular's `DeferBlockFixture.getDeferBlocks` reads the container's first
  view without checking that one exists. The placeholder-geometry test now also checks that one
  More trigger is left once the view has drawn.

Checks for the CI fix:
- Client `lint`, `typecheck` and `api:check` pass. `ng build core` + `size:check` gate OK. The
  Acme Release build passes: corePrimaryFirstFrame 56.60 of 56.6, detailsRoute 92.31 of 93.
- `ng test core`: `tm-details-hatch`, `tm-details-host`, `tm-report-page` and
  `tm-dashboard-editor` (139 passed).
- Credit-exposure no-shift test, `--repeat-each 20 --retries 0`, chromium-ar: 20 of 20 passed. A
  frame log over 120 warm launches never showed the end slot at anything but 30 px.
- Wider e2e on chromium and chromium-ar, `--retries 0`: 159 passed, 2 failed, 5 skipped.
  - Specs run: `warm-launch`, `dashboard-widths`, `dashboard-keyboard`, `dashboard-journeys`,
    `report-keyboard`, `report-axe`, `report-journeys`, `studio-keyboard`, `details-keyboard`,
    `details-geometry`, `details-save`, `details-rtl` and `report-rtl-widths`.
  - The 2 failures are the `@quarantine` My settings timing test (medians 1.26 s), which CI
    excludes.
  - The pinned stored-pivot and studio shift gaps failed as pinned.

## Review of CI fixes (da156dea)

Reviewed commit da156dea by reading the diff, the three `tm-page-action-bar` files in full, the
hatch spec's bar tests and `barBlock`, `TmPageActionBarHarness`, the bar's consumers
(`tm-details-frame.ts`'s `ɵfocusEdit`, `tm-dashboard-page.ts`'s hover preload), the search page's
stand-ins (`tm-search-host.ts`, `styles/tm-search.css`), Angular 22.0.5's `afterNextRender`
registration and `DeferBlockFixture`, spec 0024 §4.4, 0031 §5.4 and 0034 §10.1-§10.2. No build,
test or e2e run; every measured figure is the implementer's.

Checked and found sound:

- **The cause and the hidden window.** Creation mode sets the More button's static
  `class="tm-page-action-bar__more"` and TmButton's static `tm-button`. The update pass binds
  `tm-button--ghost` and `tm-button--sm`/`--lg` together, in the same host-binding pass, and the
  view's `@for` buttons are created and refreshed in that pass too. So `:has(.tm-button--ghost)` is
  a sound "the update pass ran" test. Nothing else in `core` or `core-ui` writes `tm-button--ghost`
  statically. Specificity holds: the hide rules are (0,1,1) and (0,2,1), against (0,0,1) and
  (0,1,0) for the `display: contents` rule.
- **The signal-clearing is sound and engine-independent.** In Angular 22.0.5, `afterNextRender`
  registered from a component goes onto the view's `AFTER_RENDER_SEQUENCES_TO_ADD`
  (`_debug_node-chunk.mjs:4386`). It is added to the manager only when that view is refreshed
  (`addAfterRenderSequencesForView`), so it cannot fire before the view's first update pass. The
  write marks the OnPush bar through its template's reactive consumer, and `ApplicationRef`
  re-runs change detection in the same tick, so the stand-in leaves the DOM before the frame
  paints. The sibling rule `tm-page-action-bar-view:has(…) ~ .tm-page-action-bar__standin` is
  therefore only a backstop. The rule that must hold on every engine is `:not(:has())` in subject
  position: Chromium 105, Safari 15.4 and Firefox 121 support it, and `core-ui` already relies on
  `:has()` in a dozen stylesheets.
- **DOM order.** The defer block's views sit before its anchor comment, and the `@if` comes after
  it, so `~` reaches the span both from the view and from the `@error` fallback's More button. The
  error fallback is created through `ngTemplateOutlet` in its update pass. So its More button never
  exists without its classes, and the stand-in cannot hide before the live buttons are styled.
- **Focus and screen readers.** The stand-in binds the native `disabled` property, not TmButton's
  `disabledReason`, so its buttons never take focus. When the span goes, there is no focus to
  lose. `ɵfocusEdit` picks `.tm-page-action-bar__more:not(:disabled)`, so it skips the stand-in.
  At any moment exactly one set is rendered: the hidden view and the hidden stand-in are both
  `display: none`, so neither is in the accessibility tree. Two sets cannot be announced at once.
  A screen-reader virtual cursor resting on a stand-in button loses its place at the swap. The old
  `@placeholder` did the same, so this is not new.
- **Narrow widths and RTL.** Below sm, `:nth-child(n + 3 of .tm-page-action-bar__button)` counts
  among the span's own children for the stand-in, and among the bar's children for the error
  fallback. The span is not a `.tm-page-action-bar__button`, so neither count is disturbed. No rule
  depends on direction.
- **Re-render.** The `useFactory` provider gives each bar instance its own signal. A new bar (a
  route change, the compact header created again) starts with its own stand-in. On a warm
  re-creation the view and the stand-in drop happen within one tick.
- **The test helper hides no regression.** Angular's `DeferBlockFixture.getDeferBlocks`
  (`testing.mjs:95`) checks `length >= CONTAINER_HEADER_OFFSET` where it means `>`, so it reads a
  missing view in a block with no rendered state. The guard skips only the descent. The bar's own
  block is still pushed before the guard, and an empty container can hold no nested block. The new
  "one More trigger" assertion is a real check of the swap.
- **AGENTS.md.** `ɵTmPageActionBarElement`, its two members, the token and the `standin` field
  have TSDoc, and none of it cites a spec or a PC id. The new markup, CSS rule and test guard have
  inline comments. No test name changed.

### Findings

Ranked: 0 blocking, 1 major, 5 minor.

**C1 (major) The real chunk-failure path, where the stand-in is still mounted, is untested.**
`client/projects/core/tellma-core/details/src/tm-details-hatch.spec.ts:764-778`, against
`client/projects/core/tellma-core/details/src/tm-page-action-bar.ts:64-70,114`.
- The only error test is "keeps Save and Cancel usable… when the bar's code cannot load". It first
  awaits `bar(page)`, which waits for `tm-page-action-bar-view`, and then renders
  `DeferBlockState.Error` over a Complete block. By then the view's `afterNextRender` has already
  cleared `standin`. So the test never sees the state this commit creates: a chunk that fails
  before the view ever drew.
- In that state the stand-in stays mounted, and the only thing that hides it is
  `.tm-page-action-bar__more ~ .tm-page-action-bar__standin`.
- Failure scenario: someone moves the `@if` above the `@defer`, wraps the fallback's buttons in an
  element, or renames the More class. The page then shows disabled Save and Cancel beside the live
  ones, and two "More actions" triggers. Screen readers announce both sets, and the end slot is
  twice as wide. No unit or e2e test fails.
- The Acme suite already records real ChunkLoadErrors on the Linux runner (`warm-launch.spec.ts`'s
  quarantine notes), so this state does occur.
- Suggested fix: add a Manual-behaviour test. Call `start(…, DeferBlockBehavior.Manual)`, then
  `(await barBlock()).render(DeferBlockState.Error)` straight from the initial state. Assert that:
  - the visible `.tm-page-action-bar__button`s are enabled and carry `data-tm-action`;
  - exactly one `.tm-page-action-bar__more` has client rects, and it has the offline reason;
  - the end slot's `left`/`width` equal the stand-in's.

  If cheap, also run an e2e variant that aborts the view's chunk with `page.route` and checks
  `getByRole('button', { name: 'More actions' })` has count 1.

**C2 (minor) In the error state the stand-in stays mounted for the life of the page, hidden by
CSS alone.** `client/projects/core/tellma-core/details/src/tm-page-action-bar.ts:67-70`.
- `standin` is cleared only by the view's `afterNextRender`, which never runs when the chunk fails.
  A second disabled copy of every primary button and of More therefore stays in the DOM, and it
  re-renders on every `primary()` change.
- Selector-based code must skip it on its own. `ɵfocusEdit` does so only because the stand-in is
  natively disabled (`:not(:disabled)`). The harness's `hasMenu()` and `openMenu()` get the right
  button only through DOM order.
- Suggested fix: the budget note records that a wrapper was rejected to save bytes, so keeping
  the stand-in mounted is acceptable. Then state the invariant in the bar's header comment: "after
  a failed load the stand-in stays in the DOM, natively disabled and hidden; selectors must skip
  it". C1's test should pin it.

**C3 (minor) The view's visibility depends on another package's modifier class and on the More
button's variant.** `client/projects/core/tellma-core/details/src/tm-page-action-bar.ts:113-114`,
`client/projects/core/tellma-core/details/src/tm-page-action-bar-view.ts:97-101`.
- `tm-button--ghost` is `@tellma/core-ui/button`'s host binding, and it is present only because
  the view's More button is `variant="ghost"`.
- Failure scenario: a design pass gives More another variant, or TmButton renames its modifiers.
  The view then stays `display: none` for good, while `afterNextRender` still clears the stand-in,
  so every compact header loses all its actions.
- The hatch geometry test would catch it through `visible()`, so this is not silent. But the
  coupling is invisible from both `tm-button.ts` and the view's template.
- Suggested fix: key the rule on a marker the view owns and binds in its update pass. For example,
  give the view's More `[class.tm-page-action-bar__more--drawn]="true"`, or give the view a host
  `[attr.data-drawn]` binding, then select `:has(.tm-page-action-bar__more--drawn)`. A few bytes;
  alternatively, comment on the view's More that its variant gates the bar's visibility.

**C4 (minor) The public API report now exposes a writable signal.**
`client/projects/core/tellma-core/details/src/tm-page-action-bar.ts:146`,
`client/api/core.details.api.md:471`. `TmPageActionBar` is exported, and its
`protected readonly standin: WritableSignal<boolean>` lets any subclass, or anything that reaches
the member, flip the stand-in back on or off, against the seam's intent: only the view clears it.
Suggested fix: `inject(ɵTM_PAGE_ACTION_BAR_ELEMENT).standin.asReadonly()`, so the report shows
`Signal<boolean>`; the view keeps the writable through the token.

**C5 (minor) The helper's guard hard-codes Angular's private container header size.**
`client/projects/core/tellma-core/details/src/tm-details-hatch.spec.ts:448-452`. The `10` is
Angular's `CONTAINER_HEADER_OFFSET`, next to the existing `lContainer[7]` (`NATIVE`).
- If a later Angular changes the header, a rendered block could fail the guard. The descent into
  enclosing blocks would then be skipped, and `barBlock` would fail with "found 0" instead of
  pointing at the cause.
- The comment also does not say that the guard works around Angular's off-by-one (`>=` where it
  means `>` in `DeferBlockFixture.getDeferBlocks`), so nobody will know to remove it once Angular
  fixes that.
- Suggested fix: add a named constant beside `TmDeferBlockInternals`
  (`/** Angular's container header size, CONTAINER_HEADER_OFFSET. */`). In the inline comment, say
  the guard covers the fixture's `>=` check and can go when Angular reads `>`.

**C6 (minor) The fix is measured on Chromium only.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/playwright.config.ts:103-112`. The Acme firefox and
webkit projects run only `@cross-engine` tests, and the credit-exposure no-shift test is not
tagged. So the hidden-view rule is never exercised on the engines where `:has()` invalidation came
last: Firefox 121, and WebKit's sibling-combinator `:has()` history. The signal drop makes the
`~` backstop unnecessary on every engine, so only `:not(:has())` in subject position carries the
fix. This is a gap in evidence, not a known defect.
Suggested fix: run `warm-launch.spec.ts`'s coded no-shift test once on firefox and webkit with
`--grep`, and record the result in the response. Or tag that one test `@cross-engine` if its
timing holds there.

### Responses

**C1: fixed.**
- New unit test in `tm-details-hatch.spec`: "shows the live buttons alone, in the stand-in's place,
  when the bar's code fails before it ever drew". It starts in `DeferBlockBehavior.Manual` at 1280
  px and renders `DeferBlockState.Error` straight from the initial state, so the view never drew and
  the stand-in is still mounted. It asserts that:
  - the visible buttons are the stand-in's, by name and in order, natively enabled, and each carries
    `data-tm-action`;
  - exactly one `.tm-page-action-bar__more` has client rects: native `disabled` false,
    `aria-disabled="true"` (the offline reason);
  - the stand-in span is still in the DOM with no client rects;
  - the end slot's `left` and `width` equal the stand-in's.
- New e2e in `chunk-retry.spec.ts`: "keeps a page's action bar usable when its buttons' code fails
  to load".
  - With the service worker blocked, a route aborts only the chunk whose body holds the view's
    compiled `selectors:[["tm-page-action-bar-view"]]`; every other chunk is fulfilled.
  - The test opens the credit-exposure page. It expects one visible More trigger (`aria-disabled`,
    no native `disabled`), visible primary buttons that are enabled and carry `data-tm-action`,
    exactly one aborted chunk, and the stand-in present but hidden.
  - Passes on chromium and chromium-ar.

**C2: fixed.** The bar's header comment now says that after a failed load the view never draws:
- the stand-in stays in the DOM for the page's life;
- it is natively disabled and hidden by CSS behind the live fallback;
- a selector for the bar's buttons must skip it (the live ones come first).

C1's unit and e2e tests pin it.

**C3: fixed.** The view binds its own marker: a host binding
`'[class.tm-page-action-bar-view--drawn]': 'true'`, with an inline comment.
- It is a binding, not a static class, so it lands in the first update pass along with the buttons.
  The partially compiled FESM keeps it under `host.properties`.
- The bar's rules now read `tm-page-action-bar-view:not(.tm-page-action-bar-view--drawn)` and
  `:is(.tm-page-action-bar-view--drawn, .tm-page-action-bar__more) ~ .tm-page-action-bar__standin`.
- Nothing depends on `tm-button--ghost` or the More button's variant any more.
- This also takes `:has()` out of the hide rule, which narrows C6.

**C4: fixed.** The bar now reads `inject(ɵTM_PAGE_ACTION_BAR_ELEMENT).standin.asReadonly()`, and
the view keeps the writable through the token.
- `api:check` run alone reported drift on `core.details.api.md`. I read the generated report: the
  only change is `TmPageActionBar`'s `standin`, from `i0.WritableSignal<boolean>` to
  `i0.Signal<boolean>`.
- I approved that one line in the golden and reran `api:check`, which passed.

**C5: fixed.**
- `tm-details-hatch.spec.ts` names the constant: `CONTAINER_HEADER_OFFSET = 10`, with TSDoc
  ("Angular's container header size").
- The guard's comment says it covers `DeferBlockFixture.getDeferBlocks`'s `>=` check, which means
  `>`, and can go once Angular reads `>`.

**C6: run on both engines; not tagged.** Once each, `--retries 0`:
- *Firefox:* passed.
- *WebKit:* failed twice, both times in `warmUp` before any measuring ("the client store holds the
  launch documents", timed out at 60 s). The warm launch needs the service worker.
  `type-to-search.spec.ts` already records that Firefox and WebKit may refuse the worker behind
  the host's development certificate, and its `@cross-engine` flows skip `warmUp` off Chromium. In
  the same run, its `@cross-engine` paste flow passed on WebKit.

So the test cannot run on WebKit as written. I did not add `@cross-engine`, and `warm-launch.spec.ts`
is unchanged. After C3 the hide rule is a plain class selector, so no engine's `:has()` support is
involved.

Checks for CI fixes 2:
- Client `lint`, `typecheck` and `api:check` (alone; approved after reading the diff) pass. Acme
  E2E `lint` (prettier) and `typecheck` pass.
- `ng build core` + `size:check` gate OK: `/details` 29.37 of 29.5; view chunk 1.99 of 2 (the host
  binding, up from 1.95); `/reports` 20.30.
- The Acme Release build passes: corePrimaryFirstFrame 56.60 of 56.6, initialJs 245.33 (warn
  245.5), detailsRoute 92.31 of 93, searchRoute 120.49 of 121.
- `ng test core`: `tm-details-hatch`, `tm-details-host`, `tm-report-page` and
  `tm-dashboard-editor`, 140 passed.
- Credit-exposure no-shift test, chromium-ar, `--repeat-each 10 --retries 0`: 10 of 10 passed. It
  also passed once on chromium and once on Firefox.
- The new chunk-failure e2e: passed on chromium and chromium-ar.

### CI fixes 3

**CI run 49976606497, chromium, `warm-launch.spec.ts:732`: quarantined, PC-F223 shape, not this
batch.** In `warmStudio`, `main h1` was never found within 5 s of the held launch of
`/1/reports/1066/studio`. The retry passed.
- *What the page watch shows.*
  - The service worker was installed fresh at 1.4 s.
  - On the held launch's document (loader 3986A595), `chunk-FTC1VVCS.js` failed with
    `net::ERR_ABORTED` at 7.951 s, about 0.6 s after commit. The request was "sent by … still the
    page's document; no answer had begun".
  - At 12.6 s the visible text is the shell chrome plus "You're offline. Check your connection,
    then try again. Try again". That is the route host's offline view for a page whose route
    chunk failed to load.
  - Nothing of the studio is on the page, so `main h1` is "not found", not hidden.
  - The three unanswered requests are the test's own `holdNetwork` hold.
  - This is the same family as `:422`, `:474` and `:506`, and as LEDGER PC-F223 / PC-F141: a lazy
    chunk fetched through a fresh worker is aborted during quick held navigations.
- *Why the action bar is not the cause.*
  - The bar renders in the studio's compact header as a sibling of the `h1` in
    `tm-page-header`'s title row. It does not wrap or gate the `h1`.
  - Its `@defer` block has no placeholder, but a block that is still pending renders nothing in
    its own slot and holds back no sibling.
  - `holdNetwork` holds only server paths (`tmIsServerPath`), never a chunk, so no chunk waits on
    the hold.
  - If the failed chunk had been the bar's view, the bar's own `@error` would draw the live
    fallback in place, with the page and its `h1` intact. The new `chunk-retry.spec.ts` test proves
    this: it aborts exactly that chunk and finds `main h1` and a usable bar. The CI page instead
    lost its whole route to the offline view, which only a route-level chunk failure produces.
- *Locally:* the test passes with this batch's bar under `--repeat-each 20 --retries 0` on
  chromium (see below).
- *Quarantine.* `@quarantine` is added to the stored pivot's title alone (`studio === 'edit'`), with
  an inline comment matching the reports page's. The new report's no-shift test and the pinned
  title-row test (`:748`) are unchanged.

Checks for CI fixes 3:
- Acme E2E `lint` (prettier) and `typecheck` pass. No client code changed.
- The quarantined test, `--repeat-each 20 --retries 0`, chromium, against the Release build of
  this batch's code: 20 of 20 passed.
