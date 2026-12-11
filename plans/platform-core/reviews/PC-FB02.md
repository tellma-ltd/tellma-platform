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
