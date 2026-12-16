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
