# PC-FB02: Dashboard fixes: view parameters, settings label, share audience, stale tile, status line

## Implementer notes

Covers PC-F190 to PC-F194 (D-517). Each item's PC-205 e2e pin is removed and its step asserted.

### What was built, and where

- **PC-F190: the `view` extra lists each stored report's parameters.**
  - Root cause: `DefinitionJson` is a `[JsonColumn]`, which the Queryex schema leaves out. The `view` extra's select named it, but it was filtered out without a word, so `ReportDocuments.TryParse` always saw null and every summary carried `parameters: []`.
  - Fix, in `src/core/Tellma.Core/Dashboards/DashboardViewContributor.cs`:
    - The definition documents are now read by a raw statement on the same details batch: `plan.AddRead` over `plan.IdsSource`, keyed by report id.
    - `View` parses each report's document from that map.
    - `DefinitionJson` is dropped from the Queryex select.
  - Test: `test/core/Tellma.Core.IntegrationTests/Dashboards/DashboardTests.cs`, `The_view_extra_lists_each_stored_reports_parameters_from_its_document`. Run without the fix, it fails. With the fix, all 19 `DashboardTests` pass.
- **PC-F191: the settings dialog's parameter label fields.**
  - Where: `dashboards/src/tm-dashboard-settings.ts`.
  - Each content slot's label field is now labelled with a new `parameters.labelSlot` string, "Label ({language})", using the tenant's language symbol from `TmLaunchCache`. It previously reused the title's field label.
  - A one-language tenant keeps the plain "Label".
  - The string is registered in English (`tm-dashboard-editor-strings.ts`) and Arabic (`strings-dashboard-editor-ar.ts`).
  - Unit test: `tm-dashboard-editor.spec.ts`, which covers one-language and two-language tenants.
- **PC-F192: the share dialog's per-tile audience warnings on a dashboard.**
  - Where: `sharing/src/tm-share-dialog-body.ts`.
  - For `core.Dashboard`, the dialog builds the data securables as §7.1 orders them:
    - Distinct securables, ordered by each one's first tile by widget id, at most 24.
    - A stored tile contributes its report's `root:Read`, read from the `view` summary.
    - A coded tile contributes the coded report's own securable, from `TM_APP_DECLARATIONS.reports`, and is marked "(built-in; access through roles)".
    - A tile whose report is gone, and every other type, contributes nothing.
  - Each label lists the tiles behind its securable with `Intl.ListFormat`. A tile is named by its own title, falling back to its report's title.
  - New warning strings `tileUser`, `tileRole`, `tileEveryone` ("can't see"), `builtIn`, and the `audience.lockedTile` badge tooltip are registered in English and Arabic.
  - Unit test: `tm-share-dialog.spec.ts`, "warns, on a dashboard, who can't see the tiles behind each data securable, a coded one marked built-in".
- **PC-F193: a failed silent refresh marks the tile stale.**
  - Where: `dashboards/src/tm-report-widget.ts`.
  - The host's `stale` signal now reaches the tile. While the host is stale, the widget reports `status: 'error'` (in place of `ready`) and withholds `executedAt`. The tile's existing rule then applies: an error with no time over held numbers is marked stale, the marker stays through the next run, and it clears with a result.
  - No public API changed.
  - Unit test: `tm-dashboard-page.spec.ts`, "marks the held numbers stale when a silent run fails over them, and clears the mark with the next result".
  - Found by unpinning the geometry spec in Arabic: once the marker showed, Chromium recorded a layout shift of the time whenever the marker appeared. The time had not moved, but its inline-flex wrapper (`.tm-dashboard-tile__updated`) grew leftward in RTL, which changed the time's offset inside it. The wrapper is now `display: contents`, so the time, the marker and the totals note are items of the fixed-width status line, none of them shrinking. The spacing is unchanged. A probe run showed no new shift in either language; the e2e geometry test asserts it.
- **PC-F194: the status line keeps one height.**
  - Where: `dashboards/src/tm-dashboard-tile.ts`.
  - `.tm-dashboard-tile__status` gets `block-size: var(--card-subtitle-line-height)`, so the 8 px skeleton bar, an empty line and the time all occupy one text line.
  - Unit test: `tm-dashboard-grid.spec.ts`. It sets the token to an odd value and asserts the same height for the skeleton, a failed first run, and the time.
- **e2e pins removed.**
  - `dashboard-geometry.spec.ts`: the status line (F194) and the silent failure (F193).
  - `dashboard-journeys.spec.ts`: the share warnings (F192), now asserting one warning per securable, pivot then credit exposure; the pivot's bound `Year` (F190); and the label field (F191).
  - The F-8 pin in `dashboard-geometry.spec.ts` is untouched: it is not in this batch.

- **Lazy-chunk ceilings raised** in `client/projects/core/tellma-core/package.json` (`lazyChunkBudgetsInKb`), each to just above the measured weight:
  - `tm-dashboard-settings`: 5.65 → 5.75 (measured 5.71), for the per-language label slots.
  - `tm-share-dialog-body`: 8 → 8.15 (measured 8.06), for the dashboard's tile securables.
  - `tm-dashboard-editor`: 12.15 → 12.2 (measured 12.16).

  The `./dashboards` entry (12.79 of 13), the report widget chunk (2.43 of 2.5) and the core primary (57.95 of 58) are unchanged.

### Deviations

1. **Three statements instead of two.** Spec 0035 §6.1 describes the `view` extra as two statements on the details batch. It is now three, because a JSON column cannot be read through the Queryex select. It still adds no round trip.
2. **Badge tooltip for dashboards.** The share dialog's "can't read" badge tooltip says "They'll see the tile locked" for a dashboard, instead of the report wording, which does not apply to a dashboard. Spec §7.1 gives only sample warning texts. The per-grant warnings follow the dialog's existing user/role/everyone pattern, with "can't see" and the tile names.

### Open risks

- **Lost run time on a stale tile.** The report widget reports a stale host as `error` with no `executedAt`. A widget consumer reading the tile's reported status during a stale run therefore sees `error`, not `ready`. The page's telemetry and context read the tile's status, and they now record `stale` (the unit test asserts `tm.dashboard.tile-state` `{ state: 'stale' }`). That is the intended reading, but it changes what a stale tile reports.
- **Full documents read per open.** The documents statement reads the whole `DefinitionJson` of each report on the dashboard: up to the widget cap, once per open. That is the same data the earlier (silently dropped) select asked for.
- **Client and server securable lists.** The share dialog trusts the `view` summaries for stored tiles. A tile whose summary is missing (gone or invisible to the reader) contributes no securable, as spec says for a gone report. The server's audience list is built from the report rows, so the two orders agree only while the client's `view` matches the server's rows.

### What reviewers should examine hardest

- `DashboardViewContributor`: the raw statement's SQL and its result-set positions. Check that a report shared by two widgets is read once, and that an unreadable or missing report gives no parameters.
- `tm-share-dialog-body.ts` `#tiles`: check that the client's securable order and cap match the server's `audience` `data` indices exactly. A mismatch would put a count on the wrong tiles.
- `tm-dashboard-tile.ts`: check that the `display: contents` wrapper keeps the separators' spacing and the description-first truncation in a full status line.
- `tm-report-widget.ts`: check that reporting `error` while the host is stale cannot leave a tile stale after a successful run (it clears once the host's `stale` falls).

## Review 1

Reviewed commit 5b737441 by reading the diff, the changed files, the specs (0035 §3.1, §3.3, §6,
§7.1, §8.4-§8.6, §9, §10, §11, §13.5, §16; 0034 §10.4) and the server code the client mirrors.
Nothing was built or run (D-424); where a claim needs a run, the finding says so. The pc/PC-FB02 CI
run on this commit (48873782272) was skipped, so no CI evidence exists yet.

Confirmed and not raised:
- **Pins.** All five PC-205 pins are gone (F-1 to F-5); the three `test.fail` left in the
  `dashboard-*` specs are F-7, F-8 and F-9, none in this batch. F-1 now asserts
  `arguments` equals `{ Year }`, F-3 two warnings naming the pivot then credit exposure, F-4 two
  stale markers with the boxes unchanged, F-5 equal status boxes and no shift. F-2 is R1-7.
- **PC-F190's raw read.** It runs on the tenant's own database, as the two existing raw extras
  do (`ScheduleService`, `UserActivityContributor`), and joins `plan.IdsSource`, the ids the
  read's access filter admitted, so it reads documents only for dashboards the caller reads. It
  has no filter on the reports, which matches statement 1 and §6.1's "no access filter on
  summaries". Only the document's parameters leave the server. A report on several tiles or
  dashboards is one row. The buffer casts follow `DashboardValidator`'s read of the same two
  columns, and an empty set still has typed buffers (`RawResultReader`). The extra statement is
  needed: the query schema holds no JSON column, and the validator already reads the document raw
  for the same reason. The deviation against §6.1's "two statements" is recorded and needs a spec
  edit by Ahmad.
- **PC-F192's list against the server's.** `DashboardService.DataSecurablesAsync` and `#tiles`
  agree rule for rule: widgets by id; a stored tile gives `(Root, Read)`; a coded tile its
  registry securable (the `codedReports` metadata is the whole registry with the same pair, and
  `TM_APP_DECLARATIONS.reports` is that list); a gone report and every other type give none;
  first occurrence wins; at most 24. The cap cannot hide a tile: a dashboard holds at most 24
  widgets (`MaxDataSecurables = Dashboard.MaxWidgets`). A tile the sharer cannot read is still
  named: the `view` summary carries no access filter, and the metadata lists every coded report.
  A coded tile is always marked built-in.
- **PC-F193.** A silent failure reports `error` with no time, so the tile marks the held time
  stale; a clearing refresh, a `403`/`404` and a success each drop the host's `stale`, and the
  next report with a time clears the tile's mark. The host's status type is the tile's, so
  passing it through changes nothing else.
- **`display: contents` on the time's wrapper.** The wrapper is a plain span, so the
  accessibility tree loses nothing; `time`, the icon with its label and the totals note keep their
  roles, and the `::before` separator is still generated. The items join the status line's own
  flex row, so their order follows the line's direction in RTL. Spacing is unchanged because the
  wrapper's gap and the line's gap were both `--space-1`. With no description the line clipped
  without an ellipsis before as well.
- **Lazy ceilings (D-520).** Each raise is under 0.15 KB, on a lazy chunk, and tied to code this
  batch adds (the label string and language lookup; the tile securables and five strings; one
  editor string). Acceptable, subject to R1-4. The measured figures could not be checked without
  a build; CI's size check only proves they fit.
- **PC-F191.** The label follows the platform's own slot rule (`tm-entity-model.ts:250`): plain
  for one language, the language's symbol otherwise.

### Findings

**Minor**

- **R1-1. Six dashboard e2e specs that these fixes change were not run** (PLAN.md §7.1 item 4).
  - The commit lists `dashboard-journeys` and `dashboard-geometry` only. CI on this commit was
    skipped, so their first run is the integrate CI.
  - PC-F190 changes every flow that opens Sales overview with `?p.Year=`: the pivot now sends
    `Year`, shows that year's rows, and its widget dialog gains a Parameters fieldset.
    - `dashboard-axe.spec.ts:169-172` scans "a tile's settings: the pivot's". That fieldset has
      never been rendered in an e2e scan.
    - `dashboard-widths`, `dashboard-feedback`, `dashboard-hang`, `dashboard-keyboard` and
      `refresh-scheduler` open the same dashboard.
  - PC-F193, PC-F194 and the `display: contents` change alter the status line in all of them.
  - By reading, I found no assertion that must fail: `dashboard-hang`'s URL pattern allows a
    query, `dashboard-feedback` commits Customer, which the pivot does not take, and only
    `dashboard-geometry` fails a silent run. Only a run settles it.
  - Fix: run those six on Chromium in en and ar before integrate, or have the orchestrator accept
    their first run at the integrate CI.

- **R1-2. No test holds a report tile's stale marker through its next silent run, or clears it
  by a silent success** (`dashboards/src/tm-report-widget.ts:240-246`,
  `dashboards/src/tm-dashboard-page.spec.ts:885-911`).
  - §8.5: the marker follows the time until the next success. For a report tile that depends on
    `executedAt: stale ? null : host.executedAt()` while the next run loads. If that line went
    back to `host.executedAt()`, the loading report would carry the held time, the tile would
    take it as a result and drop the marker, and it would return when the run failed again.
  - The new page test clears the marker with `tiles[0].refresh()`, a clearing refresh, which
    drops the held numbers. Its title says "clears the mark with the next result", but no silent
    success is tested. `tm-dashboard-grid.spec.ts:590` covers the tile's rule with a fake body
    that reports `loading` with no time, not the report widget's mapping. The e2e step checks
    the marker once, after the first failure.
  - Fix: in the page test, after the failed stale return, start a second non-clearing run with
    its response held (a second stale return, or a scheduler tick). Assert both markers stay
    while it loads, then let it succeed and assert they clear and the time changes.

- **R1-3. PC-F190's test reads the parameters only as the report's owner**
  (`test/core/Tellma.Core.IntegrationTests/Dashboards/DashboardTests.cs:466-482`).
  - §6.1: summaries load with no access filter. The viewers who matter are those who read the
    report only through the dashboard. If the raw statement later gained the caller's `Read`
    filter, they would get `parameters: []` again, the tile would bind nothing and run on the
    report's defaults with no sign of it. That is PC-F190 itself, and the test would still pass.
  - Fix: share the dashboard with a second caller who has no share of the report, and assert the
    same `AsOf` parameter in that caller's view.

- **R1-4. The three raised ceilings have no `budgetNotes` entry, and the notes now disagree with
  them** (`client/projects/core/tellma-core/package.json:102`, `:110` against `:135`, `:143`).
  - D-031 allows a raise only with a `budgetNotes` entry naming the feature, the bytes it adds
    and the savings looked for. The commit changes only the two ceiling lines.
  - `./sharing` still reads "tm-share-dialog-body … at 8 against 7.55 KB". `./dashboards` still
    reads "tm-dashboard-editor at 12.15" and "tm-dashboard-settings at 5.65".
  - Fix: add the three entries (8.15 against 8.06, 5.75 against 5.71, 12.2 against 12.16, each
    with its cause and the savings sought).

- **R1-5. The Tellma.Core README still describes the view extra as two statements**
  (`src/core/Tellma.Core/README.md:3191-3195`; also the inline comment at
  `src/core/Tellma.Core/Dashboards/DashboardViewContributor.cs:125`, "once both statements ran").
  - AGENTS.md asks each project's README to be kept current. The class comment was updated; the
    README and that one comment were not.
  - Fix: describe the three statements in the README, and reword the comment.

- **R1-6. A disagreement between the client's securable list and the server's is silent**
  (`sharing/src/tm-share-dialog-body.ts:553-556`, `:571-572`, `:1000`, built at `:928-962`).
  - The counts are matched to tile names by position only. When the lists differ, a count is
    shown under another securable's tiles, and an index past the client's list is dropped with
    no warning at all, which understates who cannot see a tile.
  - They agree in normal use (see above). They can differ when:
    - another editor saves the dashboard between the dialog's `get` and `audience` (two parallel
      calls at `:635-638`), or before the audience is read again after Save. For example, tile 1
      on root A is removed: the server sends one count, for root B, and the dialog shows it
      under A's tile names and warns nothing for B's tiles;
    - the tab's metadata is older than the server's coded report registry after a deployment.
  - Fix: on a dashboard, when `audience.cannotRead.length` differs from the label count, name no
    tiles: show each non-zero count with a generic label ("some tiles"), or read the record
    again. A unit test should cover a longer and a shorter server list.

- **R1-7. The PC-F191 e2e step only asserts what the labels are not**
  (`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/dashboard-journeys.spec.ts:513-522`).
  - The test is named "label each parameter in every language of the tenant", but with the pin
    gone it checks only that no parameter label equals a title label. Two fields both reading
    "Label", or a blank second label, would pass.
  - The unit test asserts the exact texts, so the rule is covered; the e2e step is weak.
  - Fix: assert that a parameter's two label fields differ and that each ends with its
    language's symbol, as the title labels read beside them do.

- **R1-8. The "Who can see this" tab still says "can't read" before tile names, and joins the
  lists with commas** (`sharing/src/tm-share-dialog-body.ts:572`, `:1010`;
  `sharing/src/tm-sharing-strings.ts:53`, `:56`; pinned by `tm-share-dialog.spec.ts:543`).
  - The Sharing tab's warnings were reworded for a dashboard ("can't see {tiles}") and the badge
    tooltip too, but the total and the member badge keep the report wording: "1 of them can't
    read Sales by region and Margins", "Can't read Sales by region and Margins, Credit exposure
    (built-in; access through roles)". A tile is seen, not read, and the comma join runs two
    lists into one.
  - Fix: give the dashboard its own `cannotReadOf` and `cannotRead` texts ("can't see"), and
    separate the per-securable lists with a semicolon or put each on its own line.

### Responses

All eight findings are addressed in fix1 (the commit titled "PC-FB02: fix1").

- **R1-1: fixed (run).** Each of `dashboard-axe`, `dashboard-widths`, `dashboard-feedback`,
  `dashboard-hang`, `dashboard-keyboard` and `refresh-scheduler` was run on its own, on chromium
  and chromium-ar with `--repeat-each 3`, followed by the one-worker leak check over every
  dashboard spec. The results are under "fix1 local checks" below.
- **R1-2: fixed.** In `tm-dashboard-page.spec.ts`, the new test "marks the held numbers stale when
  a scheduled silent run fails over them, keeps the mark through the next one, and clears it with
  that one's result" drives the scheduler itself, not a return. Both tiles refresh every minute.
  The page's clock (`TM_NOW`) moves on while the tab is hidden, and showing the tab runs both
  tiles silently with their responses held.
  - The first scheduled run fails, and both markers show over the held time.
  - The second run keeps both markers while it loads.
  - Its success clears them and writes a new time.
  - Mutation check: putting `executedAt: host.executedAt()` back in `tm-report-widget.ts` fails
    this test.
  - Finding: a stale return cannot carry the marker. The page's held entry (`TmHeldTile`)
    keeps no stale flag, so a return shows the held time unmarked until its run ends. That is a
    separate gap and was not widened here; noted for the orchestrator.
  - The old test's Refresh step was dropped. A clearing refresh drops the held numbers, so it
    never tested the marker.
- **R1-3: fixed.** The PC-F190 integration test now shares the dashboard with a viewer who holds
  no share of either report. It asserts that both summaries are unreadable to the viewer and that
  the viewer's view lists the same `AsOf` parameter, and none for the other report.
  `DashboardTests` and `ReportAudienceTests`: 30 passed.
- **R1-4: fixed.** `budgetNotes` now carries the raises.
  - `./sharing`: the body was born at 8 against 7.55 and is now at 8.3. The raise is from 8 to
    8.3: measured 8.06 with the tile securables, and 8.26 with fix1's key matching and the
    dashboard's own wording. The cause and the savings sought are recorded.
  - `./dashboards`: the old figures now point forward ("12.15 (12.2 since)", "5.65 (5.75
    since)"). A closing entry gives both raises with their measurements (12.16 and 5.71), their
    causes and the savings sought. It also records the main module at 12.79 and the report
    widget at 2.43.
- **R1-5: fixed.** The `Tellma.Core` README describes the three statements, the definition
  documents read raw included. The inline comment now reads "once all three statements ran".
- **R1-6: fixed, by key.** Matching by key needs the server's securables, so the audience now
  echoes them.
  - `ShareAudience.Data` is an init-only property, the query's `Data` in order, set by
    `AudienceResolver`. On the wire it is `data: [{ resource, action }]` (`TmShareAudience.data`,
    optional).
  - The dialog keys its own securables as `resource:action`, lowercased, and names each of the
    server's counts by its key.
  - A key the dialog does not know is named "some tiles" (on a report, "some of its data"). Such
    a count is never shown under another securable's tiles and never dropped.
  - A server that echoes nothing is matched by position, with the same generic name past the
    dialog's own list.
  - Two new unit tests:
    - the server's list holds an unknown securable and lacks one of the dialog's;
    - no echo, and a count past the dialog's list.
  - The contract fingerprints of `reports/audience` and `dashboards/audience` changed. The route
    goldens (`fixture-routes.txt`, `gadget-routes.txt`) and Acme's `contracts.json` and
    `web.json` were re-recorded.
  - Deviation: spec 0033 §6.1's `ShareAudience` gains `Data`. It is additive, but it needs a
    spec edit by Ahmad.
- **R1-7: fixed.** The e2e step asserts the exact texts.
  - The title fields end with "(E)" and "(ع)". A pattern meets the label's raw text, so it allows
    the template's surrounding spaces; the first leak check caught a bare `$` on both projects.
  - Each parameter's row (Customer, Year) reads the key's label, then exactly "Label (E)" and
    "Label (ع)" ("التسمية (E)" and "التسمية (ع)" in Arabic).
- **R1-8: fixed.** On a dashboard, Who can see this uses its own wording:
  - the total: "{n} of them can't see {data}";
  - the chip: "Can't see some tiles ({n})";
  - the member badge: "Can't see {data}".
  Each securable's list is separated by `audience.dataSeparator` ("; " in English, "؛ " in
  Arabic), registered in both languages, and the total's parts are separated the same way. A
  report's texts are unchanged.

**fix1 local checks**
- `ng test` (D-490 wrapper):
  - In one 15-file run of dashboards and sharing, 177 passed. The first test of four files
    (`tm-dashboard-editor`, `tm-dashboard-page`, `tm-share-dialog`, `tm-transfer-dialog`) timed out
    on its 4 s cold-load wait. The run's setup took 75 s, against 35 s before; it failed the same
    way twice.
  - Re-run as their own set, those four files (with the page spec) passed, 81 of 81.
  - Acme client: 41 passed.
- `lint`, `typecheck`, `typecheck:emitted`, `api:check` (no diff), and `build` all passed.
- `size:check`: OK once the sharing body's ceiling went to 8.3.
- Acme Release build:
  - initialJs: 244.58 of 245.
  - corePrimaryFirstFrame: 56.40 of 56.5.
  - detailsRoute: 92.41 of 92.5.
- E2E `lint` and `typecheck` passed.
- E2E, each file on its own on chromium and chromium-ar with `--repeat-each 3`:
  - `dashboard-axe`: 48 passed.
  - `dashboard-widths`: 54 passed.
  - `dashboard-feedback`: 30 passed.
  - `dashboard-hang`: 6 passed.
  - `dashboard-keyboard`: 6 passed.
  - `refresh-scheduler`: 18 passed.
  - `dashboard-journeys` (after the R1-7 pattern fix): 42 passed.
- E2E leak check: every `dashboard-` file, `refresh-scheduler`, and the followers `refresher` and
  `details-axe`, on `--workers 1`, one database, both projects.
  - First run: 99 passed, 12 skipped, 3 failed. Two were the R1-7 title step (its `$` pattern
    met the label's surrounding spaces). The third was the chromium-ar home journey, timing out
    on the service worker's control in `warmUp` in the worker restarted after that failure.
  - After the fix: 102 passed, 12 skipped (25.0 min). The home journey also passed 6 of 6 in the
    `dashboard-journeys` run above.
- .NET:
  - `Tellma.Core.IntegrationTests`, `Tellma.Core.Tests` and `Tellma.Distro.Acme.Web.Tests`
    built.
  - `DashboardTests` and `ReportAudienceTests`: 30 passed.
  - `Tellma.Core.Tests` (route and stack goldens, Sharing; PR filter): 65 passed.
  - `WireSnapshotTests` passed.


**Integration (merge of origin/platform-core, with PC-B09 and PC-FB01)**
- The merge had no conflicts; `src/core/Tellma.Core/README.md` merged automatically (FB01's Excel
  text and fix1's view-extra text sit in separate sections).
- One e2e change: the dashboard share step's two warnings follow the order of each securable's
  first tile by id, and a save of several widgets need not assign ids in array order. One
  chromium-ar run listed credit exposure first, so the step now expects the order of the tiles'
  ids, not of the saved array.
- Checks on the merged tree:
  - `dotnet build Tellma.slnx`: 0 warnings, 0 errors. `dotnet format` on the touched files: clean.
  - `DashboardTests` and `ReportAudienceTests`: 30 passed. `WireSnapshotTests`: 3 passed.
    `Tellma.Core.Tests` (route and stack goldens, Sharing): 65 passed.
  - lint, typecheck, build, typecheck:emitted, size:check, api:check: OK. E2E lint and
    typecheck: OK.
  - `ng test` dashboards and sharing: 181 passed. Acme client: 41 passed.
  - Acme Release budgets: initialJs 244.62 of 245, corePrimaryFirstFrame 56.42 of 56.5,
    detailsRoute 92.46 of 92.5, searchRoute 117.75 of 118.
  - E2E on chromium and chromium-ar, `--repeat-each 3`:
    - `report-keyboard`: 48 passed.
    - `report-journeys`: first run 47 passed, 3 skipped, 4 failed, all on chromium in its first
      minute (a studio preview row twice, an export's telemetry, the quarantined share test);
      second run 51 passed, 3 skipped.
    - `dashboard-journeys`: two runs each lost one test to an `EPERM` rename of a sign-in state
      file in the shared e2e sign-in helper, and the second also to the warning order above.
      After the order fix: 42 passed.
