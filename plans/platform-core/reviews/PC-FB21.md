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
