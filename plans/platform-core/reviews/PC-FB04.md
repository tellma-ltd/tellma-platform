# PC-FB04: Service-worker abort, studio root and focus, report warm-launch geometry

## Implementer notes

PC-FB04 is a fix batch of five items (D-517): PC-F186, PC-F178, PC-F182, PC-F181 and PC-F187. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row, the pin PC-201 left for it and the
brief. All five are in commit 1 on `pc/PC-FB04`. PC-F181 is fixed for the coded report's page and
the reports page, and for the stored report's band; the stored report's title row still moves as
its record lands, which needs Ahmad (see Dropped and partial). Every pin the batch covers is removed
except that one, which is narrowed to the title row alone.

### What was built

**PC-F186: every API call goes past the service worker** (core, `src/api/`)

- PC-FB01's patch (`PC-FB01-F186.patch`) applied cleanly with `git apply --3way`.
  `TM_WORKER_BYPASS_HEADER` (`ngsw-bypass`, `tm-api-wire.ts`) is sent by `TmHttpApi.#headers` on
  every call, and by the `online` probe (`tm-api-online.ts`). Angular's worker then leaves the
  request to the browser, so a page's abort reaches the server, which Chromium never passes on to
  a fetch the worker relays.
- Its two documentation paragraphs are re-added by hand: the PWA bullet of ARCHITECTURE.md (the
  worker caches no API response, and the HTTP layer sends every call past it), and a "Past the
  service worker" bullet in the core README's HTTP layer section.
- `run-supersede`'s `test.fail` at the upstream-cancel step is removed. The step asserts that no
  run request was relayed by the worker (`serviceWorker()` is null for each) and that each held,
  superseded run fails (aborted). The e2e support and specs the patch touched (`tm-network.ts`'s
  header comment, `support/dashboards.ts`, `reports.ts`, `tabs.ts`, `pivot-geometry`,
  `prefs-apply`, `report-axe`, `report-feedback`, `report-geometry`, `session`, `support`) stop
  reading requests through `page.on('request')` filters that assumed the worker relayed them.
- `@tellma/core`'s primary ceiling goes from 58 to 58.1 KB (D-519), with a budgetNotes sentence
  naming the fix and its measurement.

**Side effects of the bypass, checked:**

- **The worker's caching of API responses:** none is lost. The generated `ngsw-config` has no
  `dataGroups` (`tellma-core-tools` `output.spec.ts` asserts it), so the worker never cached an
  API response; it only relayed them.
- **Metadata and string packs stay cached:** they are fetched by `tm-metadata-loaders.ts` with a
  plain `fetch`, not through the HTTP layer, so they carry no bypass header and the worker still
  serves them from its `shell` group. The bundle, styles and fonts are unaffected.
- **Offline reads:** a call that finds no network used to get the worker's synthetic `504`, which
  the HTTP layer read as the server's answer; it now fails as a network error and is classified
  `offline`, which is what the client's offline handling and `TmApiOnline` expect. The `online`
  probe likewise bypasses the worker, so it measures the network, not the worker. The patch's unit
  tests (`tm-http-api.spec.ts`, `tm-api-online.spec.ts`) cover the header on both.
- **The worker decisions in ARCHITECTURE.md** stand: one `shell` group, navigations from the cached
  `index.html`, no API caching. The bullet now also states the bypass.
- **On the wire:** the header reaches the server (`ngsw-bypass: true`). Calls are same-origin, so
  it adds no CORS preflight; nothing on the server reads it.
- **Not in the spec:** spec 0024 §10.2's table of the headers every call sends does not list
  `ngsw-bypass` (deviation 1).

**PC-F178: the studio keeps `?root=`** (core, `report-studio/src/tm-report-studio.ts`)

- The reported sequence (`/1/reports` → a report → `/1/reports/new?root=acme.SalesInvoiceLine`)
  did not reproduce: 16 of 16 runs kept the root, by `page.goto` and by in-app navigation, warm and
  cold, in both languages. What does lose the root: the studio is reused across query changes, and
  it read `?root=` only in `#enter`, once, on its first ready frame. A query that gained or changed
  `root` in place (`/1/reports/new` → `/1/reports/new?root=…`), or a root list that arrived after
  entry, was ignored.
- A new effect applies each `?root=` value once (`#rootTaken`), after entry (`#entered`, now a
  signal), on a create, as soon as the Root select lists it. With no root chosen it preselects it
  clean, as before (`setRoot(root, true)`); with one chosen it goes through `chooseRoot`, which asks
  before clearing terms. A restored draft's root, or a copy's, marks the opening query's root as
  taken, so it does not override them. Without a usable root the select still takes focus.
- Unit test (`tm-report-studio.spec.ts`), "preselects the query's root when the address gains it in
  place, and asks before a new one clears the terms": it fails without the fix.

**PC-F182: "Add to → Filter" leaves the focus in the editor** (core, `report-studio/src/`)

- `TmStudioState.add` now returns whether the field went into a shown expression editor at its
  caret. When it did, `#add` closes the Add-to menu with `restoreFocus: false`, so the focus stays
  in the editor `insertAtCaret` focused (spec 0034 §12.5, spec 0029 §10.4). The other targets
  (Columns, Rows, Measures) still give focus back to the field's row, which suits adding several.
- Unit test: the "adds a date part…" test now asserts the tree row keeps focus after "Columns
  (sum)" and the filter's textarea holds focus, with the inserted text selected, after "Filter". It
  fails without the fix.
- E2E: `keyboard-insert` asserts the filter is focused after the insertion and no longer refocuses
  it before the undo.

**PC-F187 and the 10 px settle of PC-F181: a parameter field's placeholder at its control's size**
(core, `reports/src/tm-report-parameter-field.ts`, `tm-report-parameter-control.ts`)

- While its control's code loads, a field draws its label's line and a box. The box was always
  `--field-height` (38 px, `md`) with the `md` label gap, but the form field that replaces it takes
  the workspace's size step, `sm` by default (30 px): so the band was 10 px taller until the
  editors' chunk landed. Which one the skeleton state caught depended on that chunk's timing (the
  one-in-eight flake), and in a warm launch the output moved up 10 px.
- The placeholder now resolves the size the form field takes (`ɵtmControlSize(size)`: the `size`
  input, else the default from `sm` up, `lg` below) and takes that step's height and label gap.
- The "Default" hint (`tmLabelExtra`) takes `line-height: 1`: in Arabic its own line was taller than
  the label's and grew the label 0.1 px when the first run's default showed, which moved the band
  and failed the first-load comparison in Arabic once the 10 px gap was gone.
- Unit test (`tm-report-parameter-field.spec.ts`): with the defer block held at its placeholder
  and the field size ladder set on the page, the field's box equals the box it has once the
  control lands. It fails without the fix (60 px held against 69 px landed: the test page is
  narrower than `sm`, so the field takes `lg`).
- E2E: `report-geometry`'s first-load test is un-quarantined; its comment now states why the band
  holds.

**PC-F181: the report pages draw their final geometry from the first frame**

- **The coded report's band draws at once** (`tm-report-page-body.ts`). The page body deferred the
  parameter bar in a block of its own with no placeholder, so a coded report's band (whose
  parameters are known from local metadata) appeared a frame or more after the page, moving the
  output down 77 px. The body now renders the bar directly; its code comes with the body's chunk
  (statically imported; the `tm-report-parameter-bar` chunk stays a file of its own, which the
  dashboard's loader still imports lazily). Spec 0034 §3.2 step 3 asks for exactly this ("the band
  draws at once"). With the placeholder fix the band is at its final height in its first frame.
- **The reports page's tabs hold their width** (`search/src/tm-search-host.ts`,
  `styles/tm-search.css`). From `lg`, the search host's tabs are a segmented control whose code
  loads after the first render over a stand-in that had the control's height but no width, so the
  title row's end slot moved 305 px left when the control landed. The stand-in now draws the
  control's track with one segment per tab, its label's text unpainted (`color: transparent`,
  `aria-hidden`), from the same tokens as the control, as the view toggle's stand-in already does.
  It applies to every search page with tabs. No unit test: the unit runner does not load the
  global stylesheets the stand-in's geometry lives in (a test written for it measured 0x0); the
  `warm-launch` reports-page step covers it, in both languages.
- **The stored report's band** appears when its record lands. Spec 0034 §3.2 step 2 says so ("the
  header's band appears when the record lands, because its height depends on the document"), as
  D-518 applied to dashboards. Its height is now final when it appears (the placeholder fix).
- E2E (`warm-launch`, report pages):
  - the coded page's and the reports page's no-shift steps are unpinned, and the reports page's
    English/Arabic split and its Arabic `@quarantine` are gone: one test per page, both languages;
  - the stored page's step drops its band's appearance, as `dashboard-geometry` does: in the first
    shift that moves the details body down, the body's move and any part that had no box before;
  - every step ignores a shift source whose box is the same before and after: Chrome names an
    Arabic date field's inner text box (a UA shadow node, "removed node") with an unchanged box
    when its value fills or clears, a 0.00001 shift nothing visible causes (deviation 3);
  - the stored page's pin is narrowed to "A stored report's title row moves as its record lands."
- `dashboard-geometry`'s PC-F197 pin: its "band settles 10 px shorter" half is fixed by the
  placeholder change (checked with the pin lifted: only the title row's `h1` and end slot move). The
  pin stays, its comment and message narrowed to the title row.

### Dropped and partial

- **PC-F181, the stored report's title row (needs Ahmad).** As the record lands, the title replaces
  the details frame's 14rem, 8 px placeholder line. The title's width cannot be known before the
  record, so the title row moves in every case: in English the end slot's start moves with the
  title (it grows to fill the row), in Arabic the `h1`'s own left edge moves. The `h1` also moves
  vertically (the line skeleton is block-level, so the `h1` is 8 px tall until the title lands);
  that part is fixable in the details frame, but alone it would not lift the pin, and the details
  route has 0.02 KB of headroom (92.48 of 92.5). This is the same gap as PC-F197 on dashboards.
  Spec 0034 §15 asks for "no shift to the loaded page" on `/reports/42`, while §3.2 step 2 only
  excuses the band. Options for Ahmad: excuse the title row's arrival as §3.2 excuses the band;
  remember the last title on the device for a warm launch; or a header layout whose end slot does
  not follow the title (an end slot that does not grow, which changes the search field's phone
  layout). Decision for the orchestrator.
- **"Studio" in PC-F181's row.** PC-201's finding 7 names the stored report's page, the coded
  report's and the reports page; no warm-launch test or pin covers the studio, so nothing was done
  for it.

### Deviations

1. **`ngsw-bypass` is not in spec 0024 §10.2's header table.** Every call and the online probe send
   it; the spec should list it.
2. **The stored report's no-shift test excuses its band's appearance** (spec 0034 §3.2 step 2, as
   D-518 did for dashboards), and keeps a pin for the title row.
3. **The report pages' no-shift tests ignore a shift source whose box did not move** (the Arabic
   date input's inner text, above). A shift the browser gives no source for still counts.
4. **The report page loads the parameter bar's code with its body,** where the body's comment had
   it load "with the first report that has any". A report without parameters now loads the bar's
   code too: the `tm-report-parameter-bar` chunk (2.34 KB gzip) is now fetched with the
   `tm-report-page-body` chunk (5.42 KB), not after it.

### Open risks

- **The menu form of the tabs** (from `sm` to `md`) still has a stand-in of the control's height and
  no width; a search page with tabs at those widths still moves its title row's end when the menu
  button lands. No test covers it; the warm-launch tests run at desktop width.
- **The Arabic date input's inner-text shift** is a browser behaviour of a fixed-height input whose
  fallback font's line is taller than the primary font's (`tm-input--in-field` has
  `line-height: normal` in an 18 px box). An explicit line height on in-field inputs would likely
  end it, but it is a global input change with screenshot tests; worth a fix item.
- **The stand-in's text widths** must match the control's: it uses the same font tokens, weight,
  `tabular-nums`, padding and border. A change to `tm-segmented`'s geometry must also be made in
  `tm-search.css` (its header comment says so).
- **Timing.** The warm-launch steps ran on a quiet local machine only.

### What reviewers should examine hardest

- The `?root=` effect's interplay with `#enter`, a restored draft, a copy (`?clone=`), the handoff
  and a user's own root choice made before the root list loads.
- Whether `restoreFocus: false` is right for both Filter and Having, and for a hidden editor (the
  `add` returns `false` then, and the menu gives focus back as before).
- The tabs' stand-in against the control, in both directions, at `sm`, `md` and `lg` size steps.
- The two new filters in `warm-launch` (band appearance, unmoved boxes): that they cannot hide a
  real shift.

### Checks

All runs are local, on this slot, on the batch's final code unless noted. E2E ran under D-515 only:
the specs whose pins flip, plus the pinned neighbours the fixes touch, on `chromium` and
`chromium-ar` with `--repeat-each 3`, against the Acme e2e host (`TELLMA_E2E_SQL=container`, the
Release build as the web root). Vitest's default browser port (63315) is reserved by Windows on this
machine, so `ng test` ran through a local runner-config wrapper that moves it (D-490), for the
client and for Acme.

| Check | Result |
| --- | --- |
| `pnpm run lint` (eslint, stylelint) | pass |
| `pnpm run typecheck`, `typecheck:emitted` | pass |
| `pnpm run build` (client) | pass |
| `size:check` | pass after the D-519 raise: `@tellma/core` 58.03 of 58.1 (58.03 over the old 58), at gzip 9 57.94; `./reports` 20.15 of 20.25, its `tm-report-page-body` chunk 5.42 of 6, `tm-report-parameter-bar` 2.34 of 2.5; `./search` 30.17 of 30.5 |
| `api:check` | one drift, approved after reading it: `core.reports.api.md` gains `TmReportParameterField`'s protected `placeholderSize` |
| Acme Release build | pass: initialJs 244.72 (245), corePrimaryFirstFrame 56.48 (56.5), detailsRoute 92.49 (92.5), searchRoute 117.80 (118), initialCss 9.62 (40) |
| `ng test core`: api (`tm-http-api`, `tm-api-online`), `report-studio`, `reports`, `dashboards`, `tm-search-host` | 742 of 745 in one run of 33 files. The 3 misses: the studio's first create-mode test timed out on "the definition loads" (a cold chunk; it passed in the rerun), and two first drafts of new tests (a date field's placeholder test, which measured unstyled date-picker markup, and a search stand-in test, which cannot see the global stylesheet). Rerun of the parameter-field, studio and search-host files with the final tests: 189 passed |
| The new parameter-field test against the old placeholder | fails (60 px against 69 px), as expected |
| Acme unit tests | 41 passed |
| Acme E2E `lint` (prettier check), `typecheck` | pass |

| E2E spec, tests (`--repeat-each 3`, both projects) | Result |
| --- | --- |
| `run-supersede`, `typing-aborts`, `paging-aborts`, `discover-abort`, `keyboard-insert` (whole files) | 42 passed |
| `warm-launch` report pages (skeleton and no-shift steps, all three pages), `report-geometry` first load, `dashboard-geometry` "the page's header keeps its rows…" (pinned), `warm-launch` details and dashboard controls | 66 passed; the stored page's and the dashboard's pinned steps failed as pinned in every run |
| `dashboard-geometry` "the page's header keeps its rows…" with its pin lifted (a scratch copy, once per project) | fails on the title row alone (`h1` and end slot), no band move: the pin's new wording |

Before the fixes, scratch copies of the shift steps recorded, per page, each shift's sources and a
frame-by-frame record of the header, band, fields and output boxes; that is where the causes above
come from. Not run: `report-journeys` and `studio-overlay`, which open `?root=` by `page.goto` and
have no pin here.

## Review 1

Reviewed commit b337a2f8 by reading the diff, the five LEDGER rows, D-517, D-519, spec 0024 §5 and
§10, spec 0034 §3.2, §4.1-§4.2, §12.1, §12.5 and §15, PC-201's findings 4, 7 and 8, and the product
code the changes touch (`tm-http-api.ts`, `tm-api-online.ts`, `tm-menu.ts`, `tm-form-field.css`,
`tm-segmented.css`, `tm-control-size.ts`, the details frame's hatch inputs). Nothing was built or
run (D-424); where a claim needs a run, the finding says so. The pc/PC-FB04 CI run (48943085976)
was skipped on push, so no CI evidence exists yet.

Confirmed and not raised:
- **PC-F186, the bypass.** Every path out of the HTTP layer builds its headers in `#headers`: the
  fetch attempt, the XHR upload, `send`'s keepalive post (so telemetry batches go past the worker
  too) and the blob fetcher. The `online` probe sets the header itself. The only other `fetch` in
  `src/` is `tm-metadata-loaders.ts`, whose files the worker should keep serving, and the build's
  `as="fetch"` preloads are those same metadata files. Spec 0024 §5.3 has no data groups, so no API
  response was ever cached and none is lost. Every call already sent `Tellma-Client` and
  `traceparent`, so the new header changes no CORS status, even after a cross-origin redirect.
- **Offline.** Through the worker, a call with no network got Angular's synthetic 504, and the
  probe took that 504 as "any HTTP answer", so it could set `online` back to true while the network
  was down. Past the worker, both fail at the network level and classify `offline` per §10.6. That
  is the spec's behaviour, so the change corrects it rather than regressing it. The worker's idle
  tasks (update checks) now run sooner, since API traffic no longer postpones them, and spec 0024
  §5.5's checks don't rely on that traffic.
- **run-supersede.** `relayed` reads `context.on('request')`, which reports a worker's own requests
  with `serviceWorker()` set. Before the fix every run went through the worker, so the new
  assertion would have failed. The `test.fail` is gone, as D-519 ruled.
- **PC-F182.** `TmMenu.ɵactivate` runs the action before its own `close()`. So `#add` closing with
  `restoreFocus: false` wins, and the later `close()` returns early. When the editor is hidden,
  `add` returns `false`, the menu gives focus back to the row, and the text goes at the
  expression's end. Filter and Having behave the same way. Drags ignore the return value. The unit
  test and `keyboard-insert` would both fail without the fix.
- **PC-F187 and the 10 px settle.** `ɵtmControlSize` is the same function `tm-form-field` resolves
  its step with, read from the same injector chain and given the same `size` input. The
  placeholder's gap and box heights per step match `tm-form-field.css`'s three steps. The unit test
  failed against the old placeholder.
- **PC-F181, coded page.** Spec 0034 §3.2 step 3 asks for the band at once. Rendering the bar
  without `@defer` does that. The bar's fields still defer their controls behind correctly sized
  placeholders.
- **0024 §10.2** (deviation 1) and the stored report's title row (deviation 2) are flagged for
  Ahmad. Neither is raised again here.

### Findings

**Major**

- **R1-1. `withoutStill` can hide a real shift: content that moves inside a clip it overflows**
  (`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/warm-launch.spec.ts:537-547`, applied at
  `:485` to all three report pages).
  - **Cause.** The layout-instability sources' `previousRect` and `currentRect` are visual rects,
    clipped by the viewport and by clipping ancestors. Chrome counts a node as shifted when its
    starting point moves, even if its clipped rect does not change. The date input's inner text is
    exactly this case. The notes' claim "moves nothing the user sees" holds only for that case.
  - **Scenario.** An element taller or wider than its scroller or the viewport moves inside it: a
    pivot or list body under a sticky header that grows, or the output inside a fixed-height host
    that the band pushes. Its clipped rect is the clip's box before and after, so the string
    compare drops the source. A shift whose sources all look still is then removed entirely,
    whatever its `value`, and the test passes while the user sees the content jump.
  - **Suggested fix.** Narrow the filter to the observed case:
    - drop a still source only when its node is the text inside an `input` (the path ends in
      `input`, or is `(removed node)`);
    - keep any shift whose `value` is above an epsilon, for example 0.0001; the observed one was
      0.00001.
    - Better still, fix the cause (an explicit line height on in-field inputs, as Open risks
      suggests) and delete the filter.
- **R1-2. The stored report's no-shift step is pinned as a whole, so the band fix on that page is
  unverified, and so is the new band filter** (`warm-launch.spec.ts:464`, `:490`, `:508-529`).
  - **Cause.** `test.fail` covers the one `toEqual([])`. Any departure keeps it "failing as
    expected":
    - the band settling at the wrong height;
    - the output moving;
    - `bodyDown` matching nothing, for example after a class rename (`appearance` is then `-1`, and
      nothing is filtered).
  - **What wasn't checked.** The notes lifted the dashboard pin once to confirm that only the title
    row is left. They did no such check for the stored report. So the narrowed message ("title row
    moves") is asserted nowhere.
  - **Suggested fix.** Split the step:
    - one unpinned test drops the title row's sources (the `h1` and the end slot inside
      `tm-page-header`'s title row) and asserts the rest is `[]`;
    - a second, pinned test asserts only the title row's sources.
    - Confirming that the unpinned part passes needs a run.
- **R1-3. PC-F178: the cause the row names has no regression test** (`client/projects/core/tellma-core/report-studio/src/tm-report-studio.ts:486-501`;
  test `tm-report-studio.spec.ts:345`).
  - **Is the reported bug gone?** By construction, very likely. The old code read `?root=` once, in
    `#enter`, and dropped it for good if the Root select did not yet list it. The new effect tracks
    `#entered`, `root()` and `state.roots()`, so the root applies whichever of the three arrives
    last. That covers the row's hypothesis (the studio opens before its root list loads). It also
    covers a hatch input that arrives after the first ready frame.
  - **The gap.** The only new test covers the in-place query change, a path the implementer found.
    No test opens the studio with `?root=` while `roots()` lacks the root and then supplies it. PC-201's
    sequence never reproduced, so nothing would catch a regression of the reported bug.
  - **Suggested fix.** Add a unit test: grant `query` on `acme.Customer` only after the studio's
    first ready frame, and assert that the root is then preselected, with no "Unsaved changes"
    badge. Without the fix it would fail, since the old `#enter` focused the select and never
    looked again. If convenient, add PC-201's exact in-app sequence (`/1/reports` → a report →
    `/1/reports/new?root=…`) as a step of an existing studio e2e.

**Minor**

- **R1-4. A restored create draft with no root no longer focuses the Root select**
  (`tm-report-studio.ts:642-648`).
  - **Before.** `else if (state.root() === '')` focused the select whenever no root was set,
    restored or not.
  - **Now.** `if (restored || state.root() !== '')` takes every restored draft. A draft saved
    before its author chose a root (titles typed, no root) reopens with nothing focused. Spec 0034
    §12.1 says "without it, the Root entity select opens focused".
  - **Suggested fix.** Keep `#rootTaken = root` for the restored or copied case, then focus the
    select when `state.root() === ''` and either the draft was restored, the query has no root, or
    the query's root isn't listed. Add a unit test with a rootless draft.
- **R1-5. The tabs' stand-in lacks `tabular-nums`, unlike the control it stands for**
  (`client/projects/core/tellma-core/styles/tm-search.css:103-113` against
  `client/projects/core/tellma-core-ui/segmented/tm-segmented.css:125-128`).
  - **Cause.** `.tm-segmented__label` sets `font-variant-numeric: tabular-nums`. The commit adds it
    to the view toggle's stand-in (`:143`) but not to the new tabs' stand-in. The notes say the
    stand-in "uses the same … `tabular-nums`".
  - **Scenario.** A distribution's tab label with digits ("2026", "Q1") measures differently in the
    stand-in than in the control. The title row's end slot then moves when the control lands, on
    every search page with tabs from `lg`.
  - **Suggested fix.** Add `font-variant-numeric: tabular-nums;` to `.tm-search-tabs-standin > span`.
- **R1-6. Some e2e covering touched behaviour did not run locally** (PLAN.md §7.1 item 4).
  - **Offline.** The bypass changes what every call does without a network, and what the probe
    sees. The offline flows didn't run:
    - `updates-network` (the offline banner opens and closes);
    - `attention-warm` (offline launch);
    - `attention-banners`;
    - `warm-launch` "every route family shows its chrome within a second offline".
  - **Search tabs.** The tabs' stand-in changes every search page with tabs. `search-geometry`'s
    tabs step and `search-page` didn't run.
  - **The un-quarantined first-load test.** It flaked about 1 run in 8 and passed 6 local runs.
    With the old flake rate, 6 runs pass about 45 % of the time. The unit test pins only the `lg`
    step, while the desktop failure was at `sm`.
  - **Suggested fix.** Under D-424 these can't run here. Cite the pc/PC-FB04 CI run once it
    exists, and close LEDGER's two Flaky rows (report-warm-launch Arabic, report-geometry first
    load) only after nightly confirms them.

### Responses

R1-1: fixed in fix1 at the cause, and the filter is gone (PC-F214 closed).
- `withoutStill` is deleted; the report pages' no-shift tests count every source again.
- `.tm-input--in-field` (`tm-input.css`) now sets `line-height: var(--leading-snug)` (17.55 px at the 13 px field font, inside the 18 px box) in place of the UA's `normal`. Under `normal`, an Arabic figure from the fallback font made the text's line taller than the input, so the browser re-centred the inner editor as the value filled or cleared. That was the 0.00001 shift with identical rects.
- A scratch probe on the coded report in `chromium-ar` clears the date input, refills it, clears it and types an ASCII date. Before the change it logged a layout shift on each fill. After it, none.
- Every in-field input sits in a box of `--field-height`, so the input's own line height moves nothing else. No screenshot baselines exist in the client.

R1-2: fixed in fix1. The stored page's no-shift step is now two tests.
- "the stored pivot's page draws its output in place of its skeleton with no shift" has no pin. It drops the band's appearance as before, and the title row's sources (`inTitleRow`: the `h1`, or `span.tm-page-header__end`, directly in `div.tm-page-header__title-row`). It asserts that the rest is `[]`. It passed 4 of 4 (2 per project).
- "the stored pivot's page draws its title in place of its placeholder with no shift" asserts only the title row's sources. It is pinned with `test.fail` ("A stored report's title row moves as its record lands.", pending D-524). It failed as pinned 4 of 4.
- With its pin lifted (once per project), it fails on the title row alone:
  - `chromium`: the end slot moves 323→331→266 and the `h1` grows from the 224x8 placeholder;
  - `chromium-ar`: the `h1` alone.
- The coded and list pages filter nothing.

R1-3: fixed in fix1. New studio test: "preselects the query's root once the Root select comes to list it after the studio opens".
- The user may create reports and read customer contacts, but not customers. The studio opens on `/17/reports/new?root=acme.Customer`, and the Root select neither lists nor shows Customers.
- The access document then moves to a summary that grants `acme.Customer` Read. The root is preselected, with no "Unsaved changes" badge.
- Against the studio before this batch, it fails, as does the in-place test.

R1-4: fixed in fix1. In `#enter`'s create branch, a restored or copied root still marks the query's root as taken. Then the Root select is focused whenever no root is set and the draft was restored, the query names no root, or the query's root is not listed.
- New test: "focuses the Root select when a restored draft has no root". A create with no root switches to Summary, and its draft is written under the create key. A fresh app restores it: the notice shows, the kind is Summary, the Root select shows its placeholder and takes focus.
- Against the first commit's studio, it fails.

R1-5: fixed in fix1. `.tm-search-tabs-standin > span` sets `font-variant-numeric: tabular-nums`, as `.tm-segmented__label` does. The view toggle's stand-in keeps its own, which it already had.

R1-6: run locally, as the coordinator asked (`chromium` and `chromium-ar`, against the Acme e2e host on the fix1 Release build).
- Offline: `updates-network`, `attention-warm` and `attention-banners` (whole files, `--repeat-each 3`): 42 passed, 18 skipped (the three pre-existing `test.fixme` 412 flows). `warm-launch` "every route family shows its chrome within a second offline": 6 of 6.
- Search tabs: `search-geometry` (whole file) 126 of 126 and `search-page` (whole file) 36 of 36, `--repeat-each 3`.
- `report-geometry` "the first load draws its skeleton in the boxes the output then keeps", `--repeat-each 12`: 24 of 24 passed (12 per project).
- `warm-launch` report pages (all seven tests, `--repeat-each 2`): 28 passed, the title test failing as pinned in each of its 4 runs.
- LEDGER's Flaky rows stay for the orchestrator to close after nightly, as the review asks.

Fix1 checks, on the final code:

| Check | Result |
| --- | --- |
| `ng test core`: `report-studio`, `reports`, `tm-search-host` | 431 passed (19 files) |
| `ng test core-ui`: input, date picker, date-time, entity picker, number, form field | 345 passed (10 files) |
| The two new studio tests against the old studio | the late-root test fails against the pre-batch studio; the rootless-draft test fails against b337a2f8 |
| `pnpm run lint`, `typecheck`, `build` | pass |
| `api:check` | pass, no drift |
| `size:check` | pass: `@tellma/core` 58.03 of 58.1, `./report-studio` 11.44 of 11.5, `./reports` 20.15 of 20.25, `./search` 30.17 of 30.5, `@tellma/core-ui` 9.24 of 9.26 |
| Acme Release build | pass: initialJs 244.72 (245), corePrimaryFirstFrame 56.48 (56.5), detailsRoute 92.47 (92.5), searchRoute 117.79 (118), initialCss 9.63 (40) |
| Acme E2E `lint`, `typecheck` | pass |

## Integration

origin/platform-core (9d18d820, with PC-B10's 4c7b5551) was already an ancestor of the branch, so
nothing was merged and nothing conflicted. The integration commit carries one correction to
PC-F186, found by the touched e2e run.

**The keepalive send goes through the service worker again** (an integration-time correction to
PC-F186).
- **What broke.** PC-F186 put `ngsw-bypass` on every request, the keepalive `send` included. The
  pagehide telemetry post then left from the page itself, and the browser cancels it as the page
  unloads; the worker's relay of it, which spec 0024's design relies on, outlives the unload.
- **How it showed.** `warm-launch` "every route family shows its chrome within a second with the
  telemetry relay held open" failed 5 of 10: its route held no relay call (`held` stayed 0). Each
  relay request was seen from the page (`serviceWorker()` null, `ngsw-bypass: true`) and then
  failed `net::ERR_ABORTED`. A scratch build without the header passed 5 of 5, holding 4 to 7
  calls through the worker.
- **The fix.** `send` takes the header off the headers every call builds, with a comment. A send's
  worth is in outliving the page, and nothing aborts it, so it gains nothing from the bypass. Its
  callers are the telemetry relay, preferences and the locale write. Calls, uploads, blob reads
  and the `online` probe keep the header.
- **Docs.** `TM_WORKER_BYPASS_HEADER`'s TSDoc, the core README's "Past the service worker" bullet
  and ARCHITECTURE.md's PWA bullet name the exception.
- **Tests.**
  - The keepalive send test now expects no bypass header.
  - New `tm-http-api` test: "sends the telemetry relay's batch through the service worker, where
    an ordinary call goes past it".
  - Both fail with the header put back on `send`.
- The held-relay assertion in `warm-launch` is unchanged.

Checks on the integration tree:

| Check | Result |
| --- | --- |
| `ng test core`: `src/api`, `src/observe`, `src/state/prefs`, `src/l10n` | 483 passed (19 files) |
| `pnpm run lint`, `typecheck`, `typecheck:emitted`, `build` | pass |
| `api:check` | pass, no drift |
| `size:check` | pass: `@tellma/core` 58.04 of 58.1, its gzip 9 cap 57.95 of 58 |
| Acme Release build | pass, none broken: corePrimaryFirstFrame 56.50 (56.5, compared unrounded; no headroom left), detailsRoute 92.49 (92.5), initialJs 244.74 (245), searchRoute 117.79 (118), initialCss 9.63 (40) |

E2E, on `chromium` and `chromium-ar` against the Acme e2e host on this build:

| Run | Result |
| --- | --- |
| `warm-launch:303`, the relay held open, `--repeat-each 5`, twice | 18 of 20. The relay assertion held in all 20; both misses were "a search page" timing (medians 1064 and 1101 ms against 1000) |
| `warm-launch`, whole file, `--repeat-each 2` | 62 passed, 2 failed, every pinned step failing as pinned. `:303` 4 of 4. The two misses were in My settings (`:415`): one timing miss (1011 ms) and one `page.goto('/1')` aborted. That test then passed 10 of 10 on its own |
| `run-supersede`, `typing-aborts`, `paging-aborts`, `discover-abort`, `--repeat-each 3` | 24 passed |

Before the correction, the earlier run also included report-geometry and report-journeys (3 per project); outside the failures above, everything passed. Those failures included:
- `report-journeys:536`, the goto interrupted by a navigation to `/` after the cookie swap. It also failed 1 of 10 on the build without the header, so this batch didn't cause it; the orchestrator is logging it.
- One EPERM on the sign-in file's rename (PC-F212).

The "a search page" timing misses in `:303` fell from 5 of 18 to 2 of 20, and the plain launch
test (`:257`) passed every run. My settings' timing missed 3 of 20 even on the build without the
header, so this machine's timing is noisy at these margins.

The D-524 pin on the stored report's title row stays. PC-F214 is closed by fix1.

## Integration: CI fixes (run 48954033677 on 1ac9d89d)

Three causes. Each was reproduced locally before it was fixed. One note on method: the e2e host
rebuilds the client from the working tree each time it starts. Each "base" or "probe" build
below therefore had its source in place for the whole time the host ran.

**1. Held preference writes reached the server.** This was behind search-page `:41`, `:82` and
`:155`, telemetry `:55`, view-toggle `:55` and `:101`, and layout-shift `:28`.
- The address carried preference values nobody set in it: `cols=Code,Name,CreditLimit` from
  path-picker `:71`, then `size=20` and `view=…` as the failing tests ran long enough to flush.
- In CI, layout-shift `:28`'s page showed a stored expression column (`ƒ Cre…`), and its header
  moved as that column settled.
- Every one of these flows holds the user's preference writes and aborts them at its end. On
  1ac9d89d, the page-hide flush got past that anyway:
  - Calls carried `ngsw-bypass` while sends went through the worker.
  - Playwright reported the worker's relay as failed, yet the host logged the set (`499`) and the
    value was stored.
- Local leak check: clear the user's `search.*` keys, run path-picker `:71`, read the keys back.

  | Build | Leaked |
  | --- | --- |
  | Base 9d18d820 | 0 of 2 |
  | 1ac9d89d | every run |
  | Every request past the worker, sends included (fix-time behaviour) | 2 of 3 |
  | Only abortable calls past the worker (this fix) | 0 of 2, and none after path-picker + view-toggle + column-filter-geometry + expression-editor + keyboard-only + search-axe |

- Fix, in `tm-http-api.ts`: `#headers` sets the bypass only for a call its caller can abort.
  That covers reads, downloads and blob reads (`call.cancel !== null`), and uploads. Writes, whose
  `cancel` is `null`, and keepalive sends stay with the worker, as every request did before
  PC-F186. The online probe keeps its header.
- PC-F186's purpose still holds: a read's abort reaches the server. run-supersede,
  typing-aborts, paging-aborts and discover-abort passed 24 of 24.
- A unit assertion pins that a write carries no bypass header.
- prefs-apply's comment goes back to its base text, which is true again.
- Not root-caused: why Chromium lets a page-hide keepalive escape the route abort in one
  arrangement and not the other. The fix restores the base arrangement for writes and sends, and
  the evidence is the leak check above.

**2. A row opened as soon as the rows landed was not remembered.** This was page-state-return
`:58`; Back read the server.
- `#loadReturn` loads the return's code beside the first read without awaiting it. Past the
  worker, the read now lands in about 20 ms, while the return chunk can take over 1 s on a cold
  worker. So the test opened a row before the page had a return to remember itself with.
- A trace showed:
  - Failing runs: the chunk landed at about 1430 ms, the row was opened at about 470 ms.
  - Passing runs: the chunk landed at about 310 ms.
- Results:

  | Build | page-state-return `:58` |
  | --- | --- |
  | Base | 6 of 6 |
  | Base + the HTTP layer alone | 2 of 6 |
  | HEAD | 2 of 6 |

- Fix, in `tm-search-host.ts`: `#loadReturn` returns a promise that settles once the code has
  loaded or failed, and the first read awaits it before its rows land, as a tree's model already
  is awaited. A failed load still settles, and the page then remembers nothing, as before.

**3. The fixture's `initialJs` was 243.01 KB against its 243 warn line.** This is the PC-F186
header code in the primary (accepted under D-519).
- The fix's bytes are neutral: the fixture measured 243.00 locally with the HTTP change, and
  243.02 with both fixes.
- The warn line goes to 243.5, the next 0.5 KB, with a sentence appended to its note. The fixture
  spec's table assertion moves with it, as on earlier raises. The error level and Acme's 245 are
  untouched.

CI's other reds:
- warm-launch report pages `:468` (s1 flaky, s2 credit exposure failed twice) and pivot-rtl `:65`
  (s2, flaky) did not reproduce: 42 of 42, both projects ×3. They ran after the leaks above in
  CI and may share the cause; they were not traced further.
- warm-launch `:492` and pivot-rtl `:115` fail as pinned.

Checks on the fix tree:

| Check | Result |
| --- | --- |
| `ng test core`: `tm-http-api`, `tm-api-online` | 158 passed |
| `ng test core`: search host, search host tree, search return | 160 passed |
| `pnpm run lint`, `typecheck` | pass |
| `size:check` | pass, `@tellma/core` 58.04 of 58.1 |
| Acme build | pass: initialJs 244.73 (245), corePrimaryFirstFrame 56.49 (56.5), searchRoute 117.81 (118), detailsRoute 92.48 (92.5) |
| Fixture build spec (`--project fixture-build`) | 15 passed; initialJs 243.02 against 243.5 |

E2E on `chromium` and `chromium-ar`, against the Acme e2e host on this tree:

| Run | Result |
| --- | --- |
| search-page, telemetry `:55`, page-state-return `:58`, layout-shift `:28`, view-toggle, `--repeat-each 3` | 36 of 36 per project |
| warm-launch `:468`, pivot-rtl `:65`, `--repeat-each 3` | 42 of 42 |
| run-supersede, typing-aborts, paging-aborts, discover-abort, `--repeat-each 3` | 24 of 24 |
| warm-launch `:303` (relay held) and prefs-apply, `--repeat-each 3` | 18 of 18 |
| session and entity-language-switch | 20 passed, 2 skipped |

## Integration: CI fix 2 (run 48966429067 on 4827c29c)

**The stored pivot's band collapsed for one frame as its field's control landed.** This was
warm-launch `:468`, chromium-ar, flaky.
- In CI, for about 6 ms the band was 14.7 px shorter: the form field's box sat at the band's top
  at 38 px (no label line, no `--sm`), then took its label and its 30 px box.
- That is the control's form field after the defer block's creation pass, before its first update
  pass:
  - The block removes its `@placeholder` and inserts the control at once.
  - The label's `@if` and the size class bind only in the update pass.
  - A frame can paint in between.
- The search page's segmented stand-ins already handle the same Angular behaviour (tm-search.css).
- Locally the swap landed whole in every recorded frame (12 of 12 passed before the fix too), so
  the CI frame was not reproduced. The fix follows the mechanism the CI geometry shows.
- Fix, in `tm-report-parameter-field.ts`:
  - The stand-in moves from the block's `@placeholder` to beside the block (`aria-hidden`).
  - The control binds `tm-report-parameter-control--ready` in its first update pass (a host class
    binding, compiled as `hostBindings`, not a static class).
  - Until then the control takes no room. The stand-in gives way only once the control is ready,
    so the swap is whole in one frame.
- The field's unit test now:
  - asserts the stand-in hides once the control renders;
  - asserts that a control without the ready class takes no room while the stand-in keeps the
    same field box.
- The dashboards helper `headerSettled` waits for no *visible* stand-in, since the stand-in now
  stays in the DOM, hidden.

Checks:

| Check | Result |
| --- | --- |
| warm-launch "the stored pivot's page draws its output…", chromium-ar, `--repeat-each 12` | 12 of 12 |
| warm-launch report pages, both projects, `--repeat-each 3` | 42 passed (`:492` failing as pinned) |
| report-geometry, both projects, `--repeat-each 3` | 9 + 9 passed (`:198` failing as pinned) |
| dashboard-geometry, both projects | 20 passed, 12 skipped (`:324` failing as pinned) |
| `ng test core`: reports and dashboards | 376 passed (26 files) |
| lint (touched files), `typecheck` | pass |
| `size:check` | pass: `@tellma/core` 58.04 of 58.1, `@tellma/core/reports` 20.15 of 20.25 |
| Acme build | initialJs 244.72 (245), corePrimaryFirstFrame 56.48 (56.5), searchRoute 117.81 (118), detailsRoute 92.49 (92.5) |
