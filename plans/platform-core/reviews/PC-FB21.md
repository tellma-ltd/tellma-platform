# PC-FB21: Coded report page containment; warm launch on WebKit

## Implementer notes

PC-FB21 is a fix batch of two items (D-517): PC-F232 and PC-F235. The other todo rows were not
batchable (see the LEDGER row). Neither item has a CHECKPOINTS.md entry; each is scoped by its
LEDGER row, PC-FB17's review file and the brief. Both are fixed in commit 1 on `pc/PC-FB21`.

### What was built

**PC-F232: a coded report's page is contained in its route host**
(`reports/src/tm-report-page.ts`, `reports/src/tm-report-page-body.ts`)

- Cause, as PC-FB17's open risk measured it. `TmCodedReportPage` and `ɵTmReportPageBody` styled
  their hosts through class-on-host rules (`.tm-coded-report-page`, `.tm-report-page-body` and
  `.tm-report-page-body > tm-report-host`). Under emulated encapsulation those selectors carry the
  component's `_ngcontent` attribute, which a host never has, so all three matched nothing. Both
  hosts were inline, so the coded page's `tm-report-host` (`block-size: 100%`) resolved against the
  route host, and the page header sat on top of it: the page was the header's height taller than
  `main`, which then scrolled the header and its parameter band away (spec 0034 §3.3, §10.1).
- Fix: the three dead rules and the two host classes they hung on are gone. Each host is styled
  with `:host`:
  - `TmCodedReportPage`: `display: block; block-size: 100%`. It fills the route host, which fills
    `main`, as `TmDetailsPage` does.
  - `ɵTmReportPageBody`: `display: flex; flex-direction: column; block-size: 100%`, with
    `tm-page-header { flex: none }`. The body is as tall as its page. The report host (already
    `flex: 1 1 auto; block-size: 100%; min-block-size: 0` in page mode) shrinks to what the header
    leaves, so the output scrolls in its own box.
- The stored page (PC-F230) keeps working, and this is the trap PC-FB17's review named. Making the
  old `.tm-report-page-body` rule live as written (`flex: 1 1 auto`, no block size) inside the
  block `tm-report-page` would have given the report host's `100%` an auto-height parent, so the
  stored page would grow with its rows again. The body now has a definite `block-size: 100%`. On
  the stored page that resolves against `tm-report-page`'s `100cqb`, so the report host's `100%`
  still resolves to the band's visible height. On the stored page the body's only box is the report
  host (the header's About button and band are templates the details host renders in its header),
  so nothing else shares the column.
- Tests:
  - Unit, `tm-report-page.spec.ts`: "keeps its header and its output inside the route's box, the
    output taking the height the header leaves". The route host is fixed at 1,000 px. The header
    starts at its top, the output starts at the header's bottom and ends at the route host's
    bottom. Against the base's two files it fails ("expected 1684 to be close to 1072": the output
    was a whole route host tall under the header); with the fix it passes.
  - E2E, `pivot-sticky.spec.ts`: "a coded report taller than its page scrolls in its own box, under
    a header and a header row that stay put". At 1280×480 the credit exposure page opens with its
    run answered by the server's own result, its rows replaced by 40 made-up customers of the same
    columns. The seed can leave no customer with posted, open invoices: the base run's real
    answer had 0 rows. The test checks that:
    - the table's scroller overflows and `main` does not;
    - a wheel over the page header moves nothing (`main h1`'s box, `main.scrollTop` 0);
    - a wheel over the rows scrolls the table, and a header cell, the title and `main` keep their
      boxes and scroll.
  - The credit exposure report is a Summary, so the sticky header checked is the grid's header row,
    not a pivot's. Acme has no coded pivot.

**PC-F235: warm launch runs on WebKit and Firefox; the credit exposure no-shift test is
`@cross-engine`** (`warm-launch.spec.ts`, `warmUp` in `tellma-core-testing/e2e/tm-app.ts`, comments
in `type-to-search.spec.ts` and `support/details.ts`, the e2e README, the core-testing README)

- The row's premise was wrong. WebKit and Firefox do not refuse the service worker behind the
  development certificate. A probe run (scratch spec, not committed) on this Windows machine,
  against the base's Release build, read the worker and the store every 2 s after sign-in. In all
  three engines the worker was `activated` and controlling, the shell cache was full, and the store
  held `me`, `settings` and `tenant` of t1 and the user's `tenants`. Each context's
  `ignoreHTTPSErrors` covers the worker's own fetches in both engines; neither needs a switch.
- The mechanism is speed. A second probe timed `warmUp`'s phases (sign-in, `/tenants`, then `/1`),
  in ms from sign-in:

  | Engine | worker controls | shell group cached | `/1` warm |
  |---|---|---|---|
  | Chromium | 1,900 | 6,151 | 6,924 |
  | Firefox | 4,030 | 11,312 | 12,546 |
  | WebKit | 3,619 | 47,297 | 48,824 |

  Angular's worker prefetches the shell group's 271 files one at a time (`initializeFully` awaits
  each `fetchAndCacheOnce`). In WebKit's worker each takes about 160 ms. The page's own fetches are
  not slower: a third probe fetched 40 shell files past the worker at 45 ms each in WebKit, 25 ms
  in Firefox and 90 ms in Chromium. So the slow part is WebKit's worker, not the network or the
  certificate. With `/tenants` and `/1` warmed in `beforeEach`, WebKit's two coded tests took
  50.1 s and 59.1 s of the 60 s test limit. PC-FB17's C6 run timed out there, in the last poll of
  `warmUp`, and the cause was read as a refused worker.
- Fix:
  - `warmUp` takes an optional third argument, `timeout`: how long each of its steps may take.
    It defaults to the minute it always allowed, so no caller changes. The API report gains the
    parameter; I read the diff before approving it.
  - `warm launch, report pages` calls `test.slow()` in WebKit (180 s) and passes `warmUp` 150 s a
    step there. The inline comment gives the reason and the measure. `test.slow()` alone was not
    enough: in the first repeat-3 run, one of the three WebKit runs timed out after the 60 s poll
    for the shell cache ("the service worker cached its shell group"), with the test itself still
    inside its 180 s. The other two passed in 1.3 and 1.4 min.
  - The coded page's no-shift test is tagged `@cross-engine`, so the Firefox and WebKit projects
    run it nightly. The skeleton test is not tagged: its one-second budget measured 1,307 to
    1,423 ms in Firefox on this machine, so it stays Chromium's.
  - The README's "Writing flows" section records the finding: both engines register the worker
    behind the certificate, WebKit's install is slow, and a cross-engine flow that warms up calls
    `test.slow()` in WebKit.
  - `type-to-search.spec.ts` and `support/details.ts` said Firefox and WebKit "may refuse the
    worker behind the host's development certificate". Their comments now give the real reason
    they skip the warm-up off Chromium. Their behaviour is unchanged.

### Deviations

1. `warmUp` gained an optional `timeout` parameter. This is a public signature change in
   `@tellma/core-testing/e2e`. It is backward compatible, and the API report is updated.
2. The PC-F232 e2e checks the coded page's Summary grid's header row, not a pivot's: Acme's only
   coded report is a Summary. Its rows are served (the server's answer with made-up rows), because
   the seed may have no exposed customer.
3. PC-F235's row suspected that the engines refuse the worker behind the development
   certificate. They do not, so there is no certificate work. The fix gives WebKit the time its
   worker's install takes, and corrects the two comments that stated the old theory.
4. No spec or ARCHITECTURE.md change: spec 0034 §3.3 and §10.1 already require the header and band
   to stay put, and nothing in ARCHITECTURE.md describes the report page's layout or the engines'
   worker handling.

### Open risks

- **The Firefox and WebKit evidence is from Windows** (Playwright's Firefox 1532 and WebKit 2311
  builds; WinCairo is a different port from Linux's WPE). The nightly tier runs both engines on
  Linux, which I could not run here: no Linux WebKit is installed, and installing one is a
  download. If Linux WebKit's worker install is slower again, or refuses the certificate, the
  nightly's cross-engine job will show it on this test.
- **WebKit's warm-up has a time limit.** Each step now has 150 s and the test 180 s. The two
  warm-ups in `beforeEach` took 65 to 80 s on a busy machine here. A much slower nightly runner
  could still time out. If it does, the failure is a poll timeout in `warmUp`, not a wrong layout.
- **Acme `corePrimaryFirstFrame` is over its 56.6 KB line on this machine, at the base too**
  (see Tests). This batch does not touch the primary.

### What reviewers should examine hardest

- The two `:host` rules, against every place the body renders: the stored page (details hatch,
  `100cqb`), the coded page (route host, `100%`), the forbidden view in the coded page (a
  `tm-error-state` in the flex column), print (the shell's print rule sets `main` to
  `block-size: auto`, so the route host's and the pages' `100%` fall back to auto and the page
  prints at full length, as before), and the coded page's deferred placeholder skeleton, which now
  sits in a block host of the route host's height instead of an inline one.
- That `tm-page-header { flex: none }` is enough to keep the header's height at narrow widths,
  where the band shows the compact bar.
- `serveExposure` in `pivot-sticky.spec.ts`: the made-up cells follow the wire's column types
  (a whole `Numeric` as a number, a scaled one as decimal text, `Bool`, `String`).
- The WebKit timing claim. The probes are not committed. Their method and figures are above.

### Tests run

All runs are local, on Windows, against the slot's container database.

- Client `pnpm run lint`, `typecheck`, `typecheck:emitted` and `tokens:check`: pass.
- `ng test core` for `tm-report-page.spec.ts` and `tm-report-host-page.spec.ts`: 58 of 58 pass.
  The new unit test fails against the base's two product files ("expected 1684 to be close to
  1072").
- `api:check`: one drift, `warmUp`'s new optional `timeout`. I read the diff and approved it.
- `pnpm run build`, then `size:check`: the gate is OK.
  - `@tellma/core/reports` is 20.29 KB of 20.3 (base 20.30).
  - The `tm-report-page-body` chunk is 5.40 KB (base 5.42).
  - `@tellma/core/details` is 29.37 KB of 29.5.
  - The core cap is 58.06 KB of 58.5.
- `docs:build`: pass.
- Acme E2E `lint` (prettier) and `typecheck`: pass.
- Acme unit tests (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client test`): 41 of 41
  pass.
- Acme Release build: it writes its output, then **exits 3 on `corePrimaryFirstFrame` 56.60 KB
  against its 56.6 error level**. That is 57,959 B gzip, under a byte over the line.
  - The base 31abc228, built here with no change, fails the same way at the same 56.60. This
    batch does not touch the primary: the two changed product files are in the reports chunks.
  - The other figures: initialJs 245.36 (warn 245.5), searchRoute 120.49 of 121, detailsRoute
    92.31 of 93.
- E2E (`TELLMA_E2E_SQL=container`, the Acme Release build as the webroot, `--retries 0`):
  - Combined run at `--repeat-each 3`: `pivot-sticky.spec.ts` (all 6 tests, the new coded test included, with the service worker blocked)
    on chromium and chromium-ar, and the coded no-shift warm-launch test on all four projects.
    47 of 48 passed, before the `warmUp` timeout was added. The one failure was WebKit's warm-up
    timeout described above.
  - After the `warmUp` timeout, the coded no-shift test at `--repeat-each 3` on firefox and
    webkit: 6 of 6 pass. Firefox took 41 to 46 s, WebKit 1.1 to 1.3 min.
  - Must-fail check: with the base's two product files in an Acme Release build, the new coded
    test fails on chromium and chromium-ar at "the page overflows" (`main` overflows by 137 px,
    the header's height). The fixed build passes it, as above.
  - Regression, once each on chromium and chromium-ar: `report-journeys`, `report-keyboard`,
    `report-rtl-widths`, `chunk-retry`, `home-transfer`, `report-geometry`, `pivot-geometry`,
    `report-axe` and `pivot-rtl`. 73 passed, 5 skipped and 2 failed.
    - Both failures were chromium-ar stored-page opens: `report-geometry` line 131 and
      `report-rtl-widths` line 86. Each timed out at 18.6 s waiting for the report host to
      appear, while the core build and `api:check` ran beside the suite.
    - Both passed when rerun alone at `--repeat-each 3`: 15 of 15.
    - Their chromium twins and every other stored-page test passed in the same run.

## Review 1

### Findings

Reviewed by reading only, under D-424: I ran no builds, tests, e2e or size builds. I read commit
667026fc's diff, the two product files and the touched specs in full, spec 0034 §2.2, §3, §6.2 and
§10.1, PLAN.md §6-§7, the Acme Playwright config, `ci.yml` and `nightly-tier.yml`.

Checked and found sound (no finding):

- **PC-F232 layout.** `:host` rules replace the three dead class-on-host rules. On the coded page,
  the chain main → `tm-route-host` (100%) → `tm-coded-report-page` (100%) → body (flex column,
  100%) is definite. The header is `flex: none`. The report host, in page mode, is
  `flex: 1 1 auto; block-size: 100%; min-block-size: 0`, so it shrinks to H minus the header. On
  the stored page, the body's 100% resolves against `tm-report-page`'s `100cqb`. The body's other
  children there are `ng-template`s, so the report host is still the only box, at the band's
  visible height. PC-F230 is not undone, and pivot-sticky's saved-pivot test still guards it.
- **Print.** `main` becomes `block-size: auto`, so every percentage down the chain falls back to
  auto, as before.
- **RTL, narrow widths and focus order.** RTL uses only logical properties. At narrow widths the
  header keeps its height (`flex: none`) and the output takes what is left. The focus order is
  unchanged because the DOM is unchanged.
- **Other embedders.** Only `TmReportPage` and `TmCodedReportPage` render
  `tm-report-page-body`. The dashboard, the studio and the widgets use `tm-report-host` directly,
  so they are untouched.
- **New tests.** The new unit test fails on the base (the implementer reports 1684 against 1072).
  The new e2e test fails on the base at "the page overflows".
- **The deviation.** A Summary with 40 made-up rows in the server's own columns is a fair test of
  §3.3 and §10.1. The coded page's layout does not depend on the report's kind, and the run still
  goes to the server (`route.fetch()`).
- **Primary bundle.** Nothing reaches the core primary graph. The changed product files are
  `@tellma/core/reports`, which `tm-route-hosts.ts:143` loads only through dynamic `import()`, and
  the `tm-report-page-body` deferred chunk. The rest is `core-testing/e2e` (Node only) and Acme e2e
  code. The `corePrimaryFirstFrame` overrun (56.60) is the base's and is not this batch's.
- **CI timing.** The PR tier runs only `chromium` and `chromium-ar`
  (`ci.yml:444`). There `test.slow()` and the 150 s timeout are off, so the 22-minute global
  timeout and D-542's three shards are unaffected. The new Firefox and WebKit runs land only in
  `nightly-tier.yml:411` (the 60-minute `acme-e2e` job, which has no global timeout). A WebKit
  worst case of 2 × 180 s with CI's one retry fits there.

**R1-1 (major) The new `@cross-engine` no-shift test cannot see a shift in Firefox or WebKit, so
it passes there whatever the layout does.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/warm-launch.spec.ts:484-487`, with
`support/layout.ts:81-125`.
- *Why.* `recordShifts` observes `PerformanceObserver` entries of type `layout-shift`. That is the
  Layout Instability API, which only Chromium implements. MDN's browser-compat-data
  (`api/LayoutShift.json`) lists Chrome 77 and `version_added: false` for both Firefox and
  Safari. On an unsupported type, `observe()` only warns on the console, so `__acmeShifts` stays
  `[]`. `toEqual([])` then passes in Firefox and WebKit for any layout.
- *What the tag adds.* It proves only that a warm launch of the coded page completes in those
  engines. PC-FB17's C6 asked for cross-engine evidence of the action bar's stand-in swap. The
  inline comment at 484-486 claims exactly that ("its action bar's swap from stand-in to buttons
  rests on each engine's own style invalidation"), and the commit message lists the 6 of 6 Firefox
  and WebKit passes as evidence. The test cannot fail on that rule in those engines.
- *Cost.* Up to about 3 minutes of WebKit time per nightly for no measurement.
- *Failure scenario.* A Firefox-only or WebKit-only regression of the hidden-view rule, where the
  stand-in and the buttons are both laid out for a frame, passes the nightly.
- *Suggested fix.*
  - Make `recordShifts` fail loudly when `PerformanceObserver.supportedEntryTypes` lacks
    `'layout-shift'`, so no cross-engine test can pass this way by accident.
  - Then do one of two things:
    - (a) Off Chromium, record geometry directly. An init script samples the boxes of
      `tm-page-action-bar`, `main tm-page-header` and the report output every animation frame from
      commit to settle, and the test asserts that none moves after its first non-empty frame.
    - (b) Drop the tag. Record in the comment, and in PC-F235's outcome, that warm launch now runs
      on WebKit (with the `warmUp` timeout kept for future flows), but that the zero-shift
      assertion is Chromium-only because the other engines lack the API.
  - Settling which engines expose the API takes a one-line probe
    (`PerformanceObserver.supportedEntryTypes`) in Playwright's Firefox and WebKit builds. Only a
    run can confirm it.

**R1-2 (minor) Firefox gets no extra time, though it measured 41-46 s of its 60 s.**
`warm-launch.spec.ts:464-466`.
- *Why.* `test.slow()` and the 150 s `warmUp` timeout apply only to WebKit. The review notes
  measure the coded no-shift test at 41 to 46 s on Firefox, against the 60 s test timeout, on this
  Windows machine.
- *Failure scenario.* D-542 measured Linux runners at 1.49x to 1.71x slower than normal on bad
  days. At 1.49x, 46 s becomes about 69 s, so the Firefox run times out in the nightly's
  cross-engine step, and its retry likely does too. That is a red nightly unrelated to the
  product.
- *Suggested fix.* Call `test.slow(browserName !== 'chromium', …)`, keeping the 150 s `warmUp`
  timeout for WebKit only. Or say why Firefox's margin suffices.
- If R1-1 is resolved by dropping the tag (option b), this finding falls away.

**R1-3 (minor) Windows-only findings are written as general facts, and the Linux case is
untested though it could be.**
- *Where.* `distributions/acme/test/Tellma.Distro.Acme.E2E/README.md:296-303` states that Firefox
  and WebKit "register the worker behind the development certificate too … and `warmUp` completes
  in both". `warm-launch.spec.ts:461-463` gives the per-engine figures in the same general form.
- *Evidence.* All of it comes from Windows: Playwright's WinCairo WebKit and Windows Firefox. The
  probes that measured it are not committed. The nightly runs Linux (WPE/GTK WebKit), which is
  where PC-FB17's C6 assumption has to hold. The implementer's own open risk says so.
- *Assessment.* The timing mechanism (sequential prefetch, about 160 ms a file in WebKit's
  worker) is measured directly on Windows. It is only inferred for Linux.
- *Failure scenario.* Linux WebKit refuses the worker, or installs it slower still. The nightly
  then fails in `warmUp`, and the README sends the next reader after the wrong cause.
- *Suggested fix.*
  - Qualify both texts with "on Windows" until Linux confirms.
  - Better: confirm before landing. `nightly-tier.yml`'s `acme-e2e` job accepts a
    `workflow_dispatch` on `pc/` branches (line 364). Dispatch it on `pc/PC-FB21` and cite the run.
    This needs Ahmad's or the orchestrator's go-ahead under the CI rules.

**R1-4 (minor) The corrected comments on the cold boot off Chromium give WebKit's reason for
Firefox too, and leave a worker prefetching under the flow.**
`specs/type-to-search.spec.ts:83-85` and `support/details.ts:319-321`.
- *Firefox.* Both comments now say Firefox and WebKit skip the warm-up because WebKit's worker is
  slow. Firefox's warm-up takes about 7 s, so that does not explain Firefox's branch.
- *The worker.* The comments now admit that the worker does register in these flows. Without the
  warm-up, it prefetches the shell in the background while the flow runs: about 45 s in WebKit,
  by this batch's own figures. The README's "Writing flows" rule (README.md:283-290) says such a
  worker "holds the test's next lazy chunk behind that prefetch". It says a flow that neither warms
  up nor is about the worker should call `blockServiceWorker()`. These flows do neither.
- *Failure scenario.* A WebKit `@cross-engine` flow here waits on a lazy chunk, such as the
  customers page from `/1/customers`, behind the prefetch. It then outruns the WebKit project's
  15 s expect timeout intermittently. Behaviour is unchanged by this commit, but the comments now
  describe the hazard without handling it.
- *Suggested fix.* Off Chromium, block the worker in these describes (for example
  `test.use({ serviceWorkers: … })` keyed on the project, or a `browserName` fixture override). Or
  say in the comment why the prefetch cannot hold these flows' chunks. Give Firefox its own
  reason, or none if the branch exists only for WebKit.

**R1-5 (minor) `lint:test` is missing from the tests run.**
PLAN.md §7.1 item 4 lists `lint:test` among the touched client packages' gates. The commit
message and "Tests run" list lint, typecheck, typecheck:emitted, tokens:check, build, size:check,
test, api:check and docs:build, but not `lint:test`. The batch touches no `client/tools` code, so
the risk is low. Still, the list is what reviewers check.
- *Suggested fix.* Run `pnpm run lint:test` in `client`, or state why it was skipped.

### Responses

**R1-1: fixed, option (a). The check found a real shift.**
- `recordShifts` (`support/layout.ts`) now asks the page for
  `PerformanceObserver.supportedEntryTypes`. When `layout-shift` is missing, it throws and names
  `recordBoxMoves` as the way to go. No test can now pass on an empty record in Firefox or WebKit.
  `warmReportPage` records shifts only where Chromium runs, and the shift assertion runs only
  there. The guard sits in front of every existing caller. Each caller is Chromium-only and
  reaches the guard on a settled page. The callers' specs pass once on chromium: `layout-shift`,
  `shell-layout`, `home-geometry`, `attention-layout`, `dashboard-geometry` and `pivot-sticky`
  (33 passed, 7 skipped).
- New in `support/layout.ts`: `recordBoxMoves(page, selectors)`, `settledBoxMoves` and
  `describeBoxMoves`. An init script finds each selector's first match drawn with a size, in every
  frame. Once that box is drawn, any frame that draws it at another place or size, or not at all,
  counts as a move. Each sample is taken at the right moment of the frame:
  - A hidden sentinel's width flips in every animation frame.
  - Its `ResizeObserver` callback takes the sample.
  - That callback runs after the frame's layout, after every `requestAnimationFrame` callback
    (Angular's included), and before the paint.

  So a state drawn for a single frame is seen. A plain `requestAnimationFrame` sample would miss a
  state that a callback queued after it draws.
- The coded no-shift test samples three boxes in every engine: the title row, the end slot, and
  the first button drawn in that slot. The buttons are packed against the slot's end, and the slot
  takes the row's free space. So the slot's own box is blind to a stand-in of another width, or to
  both sets drawn at once. The first button sees both.
- Proof that it fails, with uncommitted test-only patches. The deliberate shifts were made with a
  `MutationObserver`, in the frame the view's drawn class lands, and undone after the next paint.
  Both patches failed on chromium, firefox and webkit:
  - The end slot given `margin-inline-end: 12px`: recorded as `1070.6x30.0 -> 1058.6x30.0` and back.
  - The view's first button given `margin-inline-end: 12px` (the slot's box does not change):
    recorded as `1021.7 -> 1009.7 -> 1021.7`.
- **A real shift, found in all three engines.** As the view replaces the stand-in, every action
  bar button moves 8 px toward the row's start, from 1029.7 to 1021.7 in English.
  - The cause, measured: the view's `<tm-menu>` host is `display: block`, at zero width, as the
    end slot's last flex item. The stand-in has no such item. So the view adds one slot gap
    (`--page-header-gap`, 8 px), and its More button ends 8 px short of the slot's end, where the
    stand-in's is flush.
  - Chromium's layout-shift record misses it, because the moving buttons are new elements, not
    moved ones.
  - The details hatch's unit test also misses it, because it compares the end slot's box.
  - The bar is shared, so this likely affects every page that has the action bar. That is a
    product fix in `@tellma/core/details`, outside this batch, so I did not make it.
  - The test allows that one move, at most once, by its exact signature (`isMenuGapMove`: the first
    button, the same size and line, moved 8 px along the row). It allows "at most once" because, in
    one WebKit run, the view drew before the stand-in was ever drawn. Every other move fails.
  - Proposed as a new finding for the orchestrator.
- The inline comment now says the test samples three boxes and allows the one move. The fix1
  commit message corrects the first commit's evidence claim: the earlier Firefox and WebKit passes
  showed only that a warm launch completes there.

**R1-2: fixed.** `test.slow(browserName !== 'chromium')` gives Firefox and WebKit 180 s. The
150 s `warmUp` step limit stays WebKit's only. Firefox measured 28 to 42 s here, so 180 s leaves
room for the 1.5x to 1.7x slower Linux runners (D-542).

**R1-3: fixed, without dispatching anything.** The e2e README and the inline comment in
`warm-launch.spec.ts` now say:
- the worker registration, the timings and the mechanism were measured on Windows;
- the Linux runners' engines, WebKit's WPE port among them, were not measured;
- the same mechanism, on slower machines, is assumed.

**R1-4: fixed.** New helper in `support/acme.ts`: `blockServiceWorkerOffChromium()`. It uses the
function form of `test.use({ serviceWorkers })`, keyed on `browserName`, as `outgoing-emails`
already does.
- `type-to-search` calls it, and so does every cross-engine spec that opens the tenant through
  `openTenant`: `access`, `centers`, `details-files`, `details-keyboard`, `my-settings`, `settings`
  and `users`. None of their cross-engine tests is about the worker or warms up off Chromium.
- The comments now give one reason that holds for both engines. Playwright neither reports nor
  routes a worker's requests in Firefox and WebKit, and these flows route or record the page's
  requests. With the worker blocked there is nothing to warm, so those engines boot cold. That
  replaces the WebKit-speed reason, which did not explain Firefox.
- The README rule now names the helper.

**R1-5: fixed.** `pnpm run lint:test`: 53 files, 604 tests, all pass.

**Reruns for fix1** (the Acme Release build as the webroot, `--retries 0`):
- Client `lint`, `typecheck` and `api:check`, each run alone; `lint:test`; Acme E2E `lint` and
  `typecheck`. Results are in the fix1 commit.
- Every changed e2e file passes the client's prettier with the client's config.
- **Acme Release build:** exit 0. initialJs 245.34, searchRoute 120.48, detailsRoute 92.30.
  `corePrimaryFirstFrame` is 56.60 KB = **57,956 B gzip**, against an error line of 57,958.4 B.
  The first commit's build measured 57,959 B, and the base 31abc228's the same, which failed.
  fix1 changes no product code, so the difference is the hash wiggle.
- **`warm launch, report pages`**, 4 projects, repeat 3 (after the pin's at-most-once
  correction): 38 passed, 4 failed.
  - The coded no-shift test passed everywhere: chromium and chromium-ar 6 of 6, firefox 3 of 3
    (28 to 31 s), webkit 3 of 3 (1.0 to 1.1 min).
  - The 4 failures were Chromium skeleton timing tests over their 1 s budget: medians of 1009,
    1117, 1284 and 1875 ms. This is the known load-sensitive class (PC-FB17 saw 1011 and 1063).
    Those tests' path through `warmReportPage` changed only by a flag.
  - The run before the correction: 40 passed, 2 failed. One was a skeleton median of 1017 ms. The
    other was the single WebKit run with no known move, which led to the at-most-once correction.
- **Type-to-search and the seven `openTenant` specs**, 4 projects, repeat 3: 228 passed,
  21 skipped, 4 did not run, 5 failed.
  - Firefox and WebKit: all 84 passed, with the worker now blocked.
  - The 5 failures are Chromium-only, where the change resolves to the default `'allow'`:
    - `centers` "opens as a tree" (3 runs) times out on the treegrid. It fails the same way, 3 of
      3, with this branch's previous `centers.spec.ts`, so it predates fix1.
    - `users` "the expiring auditor's membership" (@nightly, 2 runs): the repeats share one user
      and its minute-and-a-half window.
