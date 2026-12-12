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
