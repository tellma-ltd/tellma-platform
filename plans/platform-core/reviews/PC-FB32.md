# PC-FB32: Pivot scroll frames under 50 ms

## Implementer notes

PC-FB32 is a fix batch of one item, PC-F251 (D-554, D-559), measured on a quiet machine. It has no
CHECKPOINTS.md entry; the LEDGER row and the brief scope it.

### Before the change: measured on a quiet machine

**The machine.** Before each measurement, `tasklist` showed no Playwright, test host or `ng`
process: four idle `node.exe` (MCP servers, 0-10 s of CPU time in all), five `node_repl.exe`,
18 idle `dotnet.exe` (MSBuild nodes left by other slots, 19-35 s of CPU time each, none rising),
SQL Server's two services and the user's own Chrome. `typeperf` read 17-32 % total CPU across
20 logical processors (the user's Chrome) before each run.

**The test as written** (`pivot.spec.ts:310`, chromium, production build (CI=1),
`--repeat-each 10 --workers 1 --retries 0`). The test now records every long task it saw as an
annotation, so a passing run also says what it saw.

| Run | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Long tasks over 50 ms | none | none | none | none | none | none | none | none | none | none |
| Step median / max (ms) | 47.6 / 62.5 | 47.5 / 62.9 | 47.5 / 71.1 | 47.7 / 64.4 | 47.8 / 63.9 | 47.6 / 52.8 | 47.5 / 63.7 | 47.6 / 64.8 | 47.7 / 63.1 | 47.3 / 62.8 |

So on a quiet machine the test already passes 10 of 10: PC-FB24's 2 of 10 failures and PC-FB28's
0 of 10 came with other slots' load. A pass only says each task stayed under 50 ms, so two more
measures, with a scratch copy of the test's scroll (the same 60 wheel steps, not committed), give
the margin:

- **A trace** (Chromium timeline categories, unthrottled, one run): the heaviest tasks on the
  renderer's main thread are the frames after a wheel step, 18 to 22 ms here. On average over the
  68 tasks of 16 ms or more: the animation-frame callback (Angular's change detection, creating
  the newly shown rows' and cells' views) 8.1 ms, layout 3.0, paint 2.3, style 1.5, pre-paint
  1.3, layerize 0.8, the rest of the frame's housekeeping about 3.
- **CPU throttling** (`Emulation.setCPUThrottlingRate`, the 0004 §16 throttle profile's
  mechanism; 3 runs per rate): long tasks over 50 ms per run.

  | Rate | Runs: long tasks (longest, ms) |
  | --- | --- |
  | 1× | 0; 0; 1 (50) |
  | 2× | 21 (66); 33 (75); 44 (83) |
  | 3× | 58 (379); 60 (114); 60 (425) |
  | 4× | 60 (165); 60 (166); 62 (482) |

  At 2× a scroll frame already crosses 50 ms in most steps: the frame has about a factor of two
  of headroom on this machine, which a loaded machine or a slower CI runner takes.

### Design (written before the build)

The frame's script cost is change detection creating the rows and cells a wheel step brings in (a
screen of a 1,000 × 500 cube: about 13 rows of 19 cells down, 9 columns of 21 cells sideways) and
destroying those it takes out. The fix stops creating them: the pivot recycles its row and cell
elements, as the data grid already does (spec 0004 §16; ARCHITECTURE.md, "a fixed set of row slots
that a scroll re-binds").

1. **Lanes.** Each rendered body row has a lane: the number its `<tr>` is tracked by. A row keeps
   its lane while it stays rendered; a row a scroll brings in takes the lane of one that left,
   the last of them first, so the rows entering at one end take the elements of those that left
   the other end in mirror order and Angular's list reconciliation moves only the elements it
   re-binds. The same holds for the data columns past the 40-column threshold: each rendered data
   column has a lane, its `<col>`, its value cells in every row and its one-column header cells
   are tracked by it. A column's identity is its member id, subtotal or not, and its measure; a
   row's is its member id, so an expansion or a new result keeps the lanes of the rows and
   columns that stay. Gaps and spacers are tracked by their role (before, between, after), not by
   their offset.
2. **One shared lane assigner.** The grid's `ɵtmGridAssignRowSlots` moves to `grid-engine`, which
   the pivot already imports, as the generic `ɵtmAssignSlots`; the grid calls it unchanged. (The
   tiles keep their own: the size gate forbids them `grid-engine`.)
3. **Fixed-length windows.** Both windows render a fixed count (what the viewport can show, one
   more for the part-rows at its edges, and the overscan each side), so a scroll whose alignment
   differs never creates or destroys a row or column element. At the ends the window keeps its
   length by reaching further in.
4. **Focus.** Real DOM focus stays on the active cell's element (0004 §14, 0034 §6.4); recycling
   must never move that element to another coordinate, and must never leave focus on the body.
   - The active row and column are always rendered (0004 §4), so they keep their lanes: a scroll
     never re-binds the focused element.
   - When the active cell moves to a row or column a render brings in, the lane of the one that
     was active is retired for that render: no entering row or column takes it, so the new
     active cell is a different element, focus moves to it, and the browser reports the change
     (a screen reader announces the new cell). Re-binding the focused element in place would move
     focus silently.
   - Chromium drops focus to the body when the focused element is moved, not only removed. A
     window that jumps across the active row (a scrollbar drag, or `scrollTop` set) makes the
     list reconciliation move the active row's element. That already happened before this change
     (tracking by member moves it too). The pivot now keeps focus across a render: when focus was
     on one of its cells as a render started and is on the body after it, the active cell takes it
     back, without scrolling.
5. **Per-element state.** A re-bound cell must not keep another cell's state. The only such state
   is the cell tooltip and its description (a refused cell's `aria-describedby`): after a render,
   a tooltip whose element now shows another coordinate is dropped.
6. **What the frame keeps.** Style, layout and paint of the newly shown content stay; they are
   about 10 ms of the 20.

Measured afterwards the same way (below), then the quarantine is lifted if 10 of 10 pass.

### What was built, and where

- `client/projects/core/tellma-core-ui/grid-engine/tm-grid-slots.ts` (moved from
  `grid/internal/row-slots.ts`, with its spec): the generic `tmAssignSlots<K>`, exported from
  `grid-engine` as `ɵtmAssignSlots` (an internal export; the API golden ignores `ɵ` names, so
  `api:check` passed with no approve). `grid/internal/grid-core.ts` calls it in place of
  `ɵtmGridAssignRowSlots`, unchanged in behaviour.
- `client/projects/core/tellma-core-ui/pivot/internal/pivot-window.ts`: `ɵtmPivotSpan` (a
  fixed-length span that reaches back at the axis's end) and `ɵtmPivotSegmentKeys` (track keys:
  `<prefix><lane>` for items, `gl` / `gm` / `gt` for the gaps by role). Spacer header pieces no
  longer carry a key; the component keys them by the column after them.
- `client/projects/core/tellma-core-ui/pivot/tm-pivot.ts`:
  - `rowWindow` / `columnWindow` return fixed-length spans (`sameSpan` replaces `sameWindow`).
    The column window's length is what the room right of the sticky block shows, plus one and the
    overscan each side, in column groups.
  - `laneAxis` (module function) and the `renderedRows` / `renderedColumns` computeds: lanes by
    member id for rows and by `s|m<member id>.<measure>` for data columns, the last render's
    active row or column retired. `cols`, `headerRows` and `bodyRows` take their keys from them.
    The corner cells are keyed `k` (they were `c<row>`, which a column lane's `c<lane>` could
    collide with); a one-column header cell takes its column's lane key, a spanning one keeps its
    own key; a spacer header cell is keyed `x` + the key of the column after it.
  - `focusHeld` (set inline by the two computeds when focus is in the pivot) and an
    `afterEveryRender` write hook: if the render left focus on the body, the active cell takes it
    back with `preventScroll`. The same hook drops a cell tooltip whose element is gone or now
    carries another `data-r` / `data-c` (the tooltip records them when it attaches).
- `client/projects/core/tellma-core-ui/package.json`: `./pivot` ceiling 14.5 → 15 with its note
  (below).
- `client/e2e/specs/pivot.spec.ts`: the scroll test's quarantine is lifted (tag and comment; fix1 put it back, R1-1); it
  also records the long tasks it saw (`none` when empty), so a pass says how close it came.
- `ARCHITECTURE.md`: one sentence after the grid's row-slot text says the pivot reuses elements
  the same way on both axes, with the active cell's row and column always rendered.
- Tests: `tm-pivot.spec.ts` (the windowing test now pins the fixed length; a new `element reuse`
  group: rows re-bound true to their rows over screens and jumps; cells, `<col>`s and one-column
  headers re-bound on a sideways scroll; the focused element never moved by screen-by-screen
  scrolls, no blur; focus given back after jumps across the active row; a move onto an entering
  row lands on another element with a focusin; a re-bound cell's tooltip and description dropped),
  `pivot-window.spec.ts` (`ɵtmPivotSpan`, `ɵtmPivotSegmentKeys`), `tm-grid-slots.spec.ts` (a
  numeric-key case).

I checked that the tests mean something. With the focus give-back removed, the jump test (then
one test with the screen scrolls) fails with focus on the body. Against the HEAD component (the
HEAD `tm-pivot.ts` and `pivot-window.ts` with these specs), the windowing, row re-bind, cell
re-bind and tooltip tests fail, as they should, and both focus tests pass. **A correction to the
design note above:** at HEAD those jumps did not drop focus, so the claim that a jump already
moved the active row's element before this change does not hold for them; it is the lane keys
(and the gaps keyed by role) that make the reconciler move the active row's element on such a
jump, and the give-back is what keeps focus there. Reviewers should treat the give-back as part
of the change, not as a pre-existing fix.

### After the change: measured the same way

**The machine.** Before each run `tasklist` showed no Playwright, test host or `ng` process (four
idle `node.exe` MCP servers, five `node_repl.exe`, 9 to 11 idle `dotnet.exe` MSBuild nodes, SQL
Server, the user's Chrome). One check found a `testhost.exe` and 70-100 % CPU from another slot;
I waited until it had gone and `typeperf` read 20-30 % again before measuring.

**The test** (`pivot.spec.ts:307` now, the same test, chromium, CI=1 production build,
`--repeat-each 10 --workers 1 --retries 0`), on the final code:

| Run | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Long tasks over 50 ms | none | none | none | none | none | none | none | none | none | none |
| Step median / max (ms) | 47.2 / 52.3 | 47.1 / 49.7 | 47.2 / 50.3 | 46.8 / 50.9 | 47.0 / 62.9 | 46.9 / 64.6 | 47.2 / 50.5 | 46.7 / 63.0 | 46.8 / 52.1 | 47.4 / 52.8 |

10 of 10 with no long task at all, so the quarantine is lifted (fix1 put it back until runner evidence, R1-1). (A first 10-run measure, on the
build before the lane code was folded into one function, also passed 10 of 10 with none.)

**Trace** (unthrottled, one run, the same scratch scroll): the heaviest tasks are now 14 to 16 ms
(18 to 22 before). Mean over the 74 tasks of 12 ms or more: animation-frame callback 3.8 ms
(8.1 before), its script 3.7 (7.9), layout 2.9 (3.0), paint 2.1 (2.3), style 1.3 (1.5), pre-paint
1.2 (1.3), layerize 0.7 (0.8). Change detection's cost fell by half; style, layout and paint are
unchanged, as expected, and are now most of the frame.

**CPU throttling** (3 runs per rate, final code), long tasks over 50 ms per run:

| Rate | Before: runs (longest, ms) | After: runs (longest, ms) |
| --- | --- | --- |
| 1× | 0; 0; 1 (50) | 0; 0; 0 |
| 2× | 21 (66); 33 (75); 44 (83) | 10 (78); 3 (61); 4 (51) |
| 3× | 58 (379); 60 (114); 60 (425) | 53 (92); 54 (85); 58 (90) |
| 4× | 60 (165); 60 (166); 62 (482) | 60 (121); 60 (126); 60 (136) |

At 2× most steps now stay under 50 ms; at 3× and 4× nearly every step still crosses it, though
the worst frames are far shorter (no more 380-480 ms frames). Sliced scroll frames (the data
grid's `sliceFrom`) were not built: the target is met, and the remaining frame is mostly the
browser's own style, layout and paint of a newly shown screen, which slicing the change detection
would not remove.

### Deviations

1. **Rows and cells are tracked by lane, not by row id** (spec 0004 §4 says the body `@for`
   tracks by row id; spec 0034 §6.2 applies the 0004 windowing to the pivot). The data grid made
   the same deviation for the same reason in PC-F17; the pivot's lane is the grid's slot. Its
   consequence, that a scroll re-binds an element to another row or column, is covered by the
   focus and tooltip rules above.
2. **Fixed-length windows.** Spec 0004 §4's window is the viewport plus overscan, computed per
   offset; both pivot windows now render a fixed count and reach back at the end, so they can
   render up to one more row or column than the formula gives at some offsets.
3. **`./pivot` bundle ceiling raised from 14.5 to 15** (the brief's level was 14.5): measured
   14.87, 14.38 before (+0.49 KB), within spec 0034 §1's 15 KB for the entry point. Savings taken
   are in the note; this is a decision for the orchestrator.
4. **The lane assigner moved to `grid-engine`** as `ɵtmAssignSlots` (was the grid's internal
   `ɵtmGridAssignRowSlots`): an internal export, no public API change.
5. **Spec 0004 §16's throttle profile is not met** (added in fix1, R1-2). 0004 §16 asks for no
   long task over 50 ms on scroll under a mid-tier mobile CPU throttle profile. This change meets
   the limit unthrottled only. Under `Emulation.setCPUThrottlingRate`, after the change: at 2×,
   3 to 10 long tasks per 60-step run (up to 78 ms); at 3×, 53 to 58 (up to 92 ms); at 4×, every
   step, 121 to 136 ms at worst. What remains of a frame is mostly the browser's own work on the
   screen a wheel step brings in: style (about 1.3 ms unthrottled), layout (2.9), pre-paint (1.2),
   paint (2.1) and layerize (0.7), against 3.8 ms of change detection. Slicing the frame, as the
   data grid's `sliceFrom` does, splits the change detection over frames but not that browser
   work: each frame still lays out and paints the full screen it shows, so under a 4× throttle
   that alone is about 33 ms a frame (8.2 ms unthrottled, times four, an estimate) before any
   script. Reaching 0004 §16 under the throttle needs fewer or cheaper elements per screen (for
   example fewer cells per row by default, or simpler cell markup), not reuse; that is a
   follow-up for Ahmad, and the nightly test still asserts at 1× (D-550). The quarantine also
   stays until runner evidence (R1-1).

### Open risks

- The margin is real but not large: at a 2× CPU throttle a few steps still cross 50 ms, so a
  heavily loaded runner can still see a long task. The nightly test asserts at 1×, and stays
  quarantined until the runners show it green (fix1, R1-1).
- The focus give-back runs after any render that began with focus in the pivot. If something
  else in a render deliberately blurs to the body (nothing in the pivot does), the pivot takes
  focus back.
- A screen reader reads the re-bound cells' new content as the same elements: the active cell is
  never re-bound, and moves onto entering rows or columns land on fresh elements, so announced
  focus changes are as before; but an assistive technology that caches nodes off-focus may see
  re-bound content without a mutation event of its own kind.
- The column lanes engage only past 40 data columns (below that the column window is everything).

### What reviewers should examine hardest

- `laneAxis` and the retired key: that the active row's element is never re-bound (it is always
  rendered, so it keeps its lane), and that the previous active's lane is withheld for exactly one
  render.
- The header keys in `headerRows`: one-column header cells keyed by their column's lane, spanning
  ones by their own key, spacers by `x` + the next column's key, the corner by `k`: no two cells
  of a header row may share a key at any window offset or expansion.
- The `afterEveryRender` hook: `focusHeld` is set inside two computeds (a write to a plain field,
  not a signal) and cleared by the hook; check it cannot leave focus moved when the user has left
  the pivot.
- `columnWindow`'s length: `room` uses the viewport width less the sticky width; check right to
  left and narrow viewports.

### Local checks

| Check | Result |
| --- | --- |
| `pnpm run lint` (client) | pass |
| `pnpm run typecheck` | pass |
| `pnpm run typecheck:emitted` | pass |
| `pnpm run api:check` | pass (124 goldens ok; no approve needed) |
| `ng test core-ui`: `pivot/**`, `grid/**`, `tree-grid/**`, `grid-engine/**` | 968 passed (33 files); pivot + slots alone after the last edit: 117 passed |
| `pnpm run build` | pass |
| `pnpm run size:check` | pass after the `./pivot` raise: pivot 14.87 / 15, grid-engine 15.03 / 15.04, grid 41.74 / 41.8, @tellma/core 57.19 / 58.45, report-studio 12.38 / 12.5, /details 29.28 / 29.5, /search 31.92 / 32, /reports 20.34 / 20.5 |
| client e2e `pivot.spec.ts`, `additions-axe.spec.ts`, `report-visual.spec.ts` (chromium + touch, `--grep-invert @perf`, `--retries 0`) | 150 passed, 24 skipped (the visual baselines, Linux only) |
| client e2e `pivot.spec.ts:307` ×10 (chromium, quiet machine) | 10 of 10 |
| Acme Release build (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client run build`) | pass: initialJs 243.72 (warn 245.5; 243.70 before), searchRoute 120.92 / 121, corePrimaryFirstFrame 55.60 / 56.9 |
| Acme unit tests | 42 passed (9 files) |
| Acme e2e, chromium + chromium-ar, `--grep-invert @quarantine --retries 0`: `pivot-geometry`, `pivot-rtl`, `pivot-sticky`, `report-axe`, `report-feedback`, `report-journeys`, `report-keyboard`, `report-geometry`, `report-rtl-widths` (on the build above) | 96 passed, 5 skipped, 3 failed: `report-rtl-widths` at 390, 992 and 1440 px in chromium-ar, the report host never rendering while the web host answered 51 static chunk requests with 500 (LocalDB `SqlException`: "the batch is aborted"). Rerun alone in chromium-ar: 4 of 4 passed. The first start found this slot's kept `Tellma.e2e.pc2.acme.*` databases refused by the migrator (migrated before a migration rewrite); I dropped those three (`.1`, `.2`, `.catalog`) and nothing else |

No .NET code changed, so no .NET checks ran. `lint:test` did not apply (no change under
`client/tools`).

## Review 1

Reviewed commit fa7fddf1 against base 988498d7 by reading the diff, the changed files in full where
they matter (`tm-pivot.ts`, `pivot-window.ts`, `tm-grid-slots.ts`, the specs), the spec sections
(0004 §4, §14, §16; 0034 §1, §6.2, §6.4), D-011, D-031, D-550, D-554 and D-559. Per D-424 nothing was
built or run. The pc/PC-FB32 CI run for this commit (50349261010) was skipped, so no CI run covers
it; the size measure (14.87), the 968 unit tests and the e2e runs are the implementer's claims.
The one CI evidence cited is the pc/PC-FB31 nightly dispatch 50331708972 (pre-change code).

What was checked and holds (no finding):

- **No stale content or attributes on a re-bound element.** Every attribute, class, style and text
  in the row, cell, header and `<col>` templates is bound (`aria-rowindex`, `aria-level`,
  `aria-posinset`, `aria-setsize`, `aria-expanded`, `aria-colindex`, `aria-colspan`,
  `aria-rowspan`, `colspan`, `rowspan`, `data-r`, `data-c`, `tabindex`, `[class]`, insets, the
  twisty and the resize handle's `data-tm-resize`); the only static ones (`role`, `data-c="0"` and
  `aria-colindex="1"` on the row header, `dir="ltr"`) are the same for every element of that key.
  The pivot sets no `aria-selected` or `headers`. All events are delegated on the table and read
  `data-r`/`data-c` at event time; the handle's own listeners decode its bound attribute at press
  time. `@for` updates `$implicit` when a key's item object changes, so a re-bind re-runs every
  binding. Nothing in `tm-pivot.ts` writes classes or attributes imperatively; the only imperative
  per-element state is the tooltip controller (listeners, `aria-describedby`), handled by the
  hook (but see R1-3).
- **Key uniqueness.** Body row list: `r<lane>` and `gl`/`gm`/`gt` (at most one middle gap, since
  there is at most one outlier). Body cell list: `a<i>`, `c<lane>`, `g*`. `<col>` list: `r`,
  `a<i>`, `c<lane>`, `g*`. Header row list: `k`, `a<i>`, `c<lane>` (one-column cells, at most one
  per column per header row), `m<id>`/`g<id>`/`s<id>`/`t` (spanning cells, one member once per
  row), `x` + a segment key (each segment belongs to one piece). No two can collide at any offset
  or expansion, including a group header over a single child column (it takes the child's lane on
  its own row, the child's header sits on the next row). A spacer key never equals a non-spacer
  key, so the `@if (cell.spacer)` branch never flips under one key.
- **The active cell's element is never re-bound in place.** The active row and data column are
  always segments (`ɵtmPivotSegments` outlier), so their ids stay in `keys` and keep their lanes.
  The previous evaluation's active id is retired, so an entering active item cannot take the lane
  of the item that held focus when that item leaves in the same render (the outlier case). The
  `renderedRows`/`renderedColumns` computeds are read only through `bodyRows`/`cols`/
  `headerRows`, so each evaluation is a render, and they re-evaluate on every `active()` change.
- **Fixed-length windows at the edges.** `ɵtmPivotSpan`'s length `ceil(v/h) + 1 + 2·overscan` is
  never shorter than `tmComputeAxisWindow`'s `ceil((o+v)/h) − floor(o/h) + 2·overscan`, so the
  span from `window.start` always covers every visible row; clamped at 0 it still does, and at
  the end it reaches back to `count − length`, which is ≤ the first visible row. Fewer rows than
  the length: `[0, count)`. Empty cube: `[0, 0)`, no segments, no lanes. The column window's
  `room` (viewport less the sticky width) is the most data the viewport can show at any offset,
  since the sticky block is a prefix of the corner; RTL uses the logical `left`, as before.
- **The datagrid after the move.** `tmAssignSlots` is `ɵtmGridAssignRowSlots` with a type
  parameter, body unchanged; `grid-core.ts:4632` passes the same arguments. The spec moved with
  renames only, plus one numeric-key case. Its tests still pin retirement and the
  no-growth-on-jump property.
- **D-031 and the `./pivot` raise.** +0.49 KB rounds up to 0.5, so 14.5 → 15 is the largest raise
  D-031 allows, and it is the second raise of this entry point (14.1 → 14.5 → 15), not the third.
  The budget note names the feature and the bytes. The "savings taken" are design choices, not
  recovered bytes; small ones remain (for example the `focusHeld` probe is set in both lane
  computeds where `bodyRows`, which reads both, would do), worth tens of bytes at most, so no
  finding. Note for the orchestrator: 15 is also spec 0034 §1's own cap, so the next pivot
  growth past 0.13 KB cannot be absorbed by a D-031 raise; it needs savings or Ahmad.
- **AGENTS.md and PLAN §7.1.** TSDoc on every new declaration (spec helpers included); no PC ids,
  `plans/` paths or spec references in TSDoc, test names or messages (the one spec citation,
  `tm-pivot.ts:901`, is an inline comment). No platform-specific code. ARCHITECTURE.md updated.
  The tests listed match §7.1 item 4 for the touched packages (`docs:build` and `tokens:check`
  are not listed; nothing exported or token-related changed, so no finding).

### Findings

**R1-1 (major): the quarantine lift rests on evidence that did not tell the old code from the new.**
`client/e2e/specs/pivot.spec.ts:307` drops `@quarantine`.
- The implementer's own table shows the pre-change code also passed 10 of 10 on the quiet
  machine, so the local 10/10 (D-550's literal condition) does not discriminate. The only
  runner evidence is pre-change: in the pc/PC-FB31 nightly dispatch 50331708972,
  client-e2e-quarantine ran it ten times and saw 1 failed (both attempts) and 1 flaky, each with a
  long task of 51 ms, so the Linux runner sits right at the limit where this machine at 1× sits
  well under it.
- After the change, at a 2× throttle this machine still sees 3 to 10 long tasks per run (up to
  78 ms). If the runner is even 1.5-2× slower than this machine for this workload, the nightly
  client-e2e job (which runs the test once, not ten times, and fails on a flaky pass under
  D-011) will go red intermittently, and the test returns to quarantine through a nightly triage.
- Fix: keep `@quarantine` in the landing commit and have the orchestrator dispatch the nightly
  tier on pc/PC-FB32 (the D-553 pattern), so client-e2e-quarantine runs the new code ten times
  on the runner; lift in fix1 (or a follow-up) if that shows 10 of 10. If the orchestrator
  prefers to land it lifted under D-550's letter, add a watch row so the first red nightly
  re-quarantines it without a new investigation. This can only be settled by a runner run.

**R1-2 (minor): spec 0004 §16's measurement profile is not met, and the gap is not stated as a
deviation.** 0004 §16 measures "no long task > 50ms" on scroll "on a mid-tier mobile CPU throttle
profile". The implementer's after-measures: 2× throttle 3-10 long tasks per run, 3× 53-58, 4× 60
(every step, 121-136 ms). The test asserts at 1× (D-550 ruled on the limit and the long-task
observer, not on the throttle), and the commit message says "the target is met". Failure
scenario: a later reader takes PC-F251 as closing 0004 §16 for the pivot, when it closes it only
on desktop-class hardware. Fix: add a deviation to the commit message / review notes ("measured
unthrottled; under 0004 §16's throttle profile scroll frames still exceed 50 ms; sliced frames
not built") so it reaches SPEC-AMENDMENTS.md or a follow-up row for Ahmad.

**R1-3 (minor): the tooltip check compares coordinates, so a re-bind onto the same coordinate keeps
another cell's tooltip text and `aria-describedby`.** `tm-pivot.ts:1265-1273` drops the tooltip
only when the element's `data-r`/`data-c` changed, and `attachTooltip` (`tm-pivot.ts:1826`)
reuses a controller whose element and text match. Lanes are handed out last-out-first-in, so when
a new result replaces every member id at the same scroll offset (a parameter change), the entering
items take the freed lanes in reverse order and an element near the middle of the reversed run
is re-bound to the same logical row and column, now showing another member's cell. If that
element held the tooltip (the last cell hovered or focused, whose controller stays attached after
the pointer leaves), it keeps the old cut text or the refusal description: a screen reader then
reads "Only the finest cells open…" as the description of a cell that now drills, or the old full
text of a cell that is no longer cut. (With the same ids the element was kept before this change
too, so that half is pre-existing; the different-ids half is new with lanes.) Fix: record the
model in `CellTooltip` and drop it in the hook when `this.model()` changed, or compare the cell's
row and column member ids instead of the logical coordinates; add a case to the "drops the
tooltip" test that swaps in a model with new ids.

**R1-4 (minor): two lane paths have no component test that would fail if they broke.**
`tm-pivot.spec.ts` covers row retirement (`:675`) and flat one-measure columns (`:586`) only.
- Column retirement: no test moves the active cell onto a data column a render brings in while
  the active column rides as the outlier (the `this.active().column - this.lead()` argument at
  `tm-pivot.ts:934`). Passing the wrong index there (for example without subtracting `lead`)
  would re-bind the focused `td` in place in every row and no test would fail. Fix: the column
  twin of the `:675` test (focus a cell, scroll sideways past 40 columns so its column rides,
  ArrowRight, expect another element, the old one disconnected, a focusin).
- Header keys under spanning headers: the implementer asks reviewers to check that no two header
  cells share a key at any offset or expansion, but no test renders a windowed (> 40 columns)
  multi-level axis with expanded groups, subtotals and two measures, where spanning cells,
  spacers and lane-keyed one-column cells share a header row. Fix: a test over such a cube that
  scrolls sideways through several offsets and an expand/collapse, asserting for every rendered
  `columnheader` that its text, `aria-colindex`, `aria-colspan` and `colspan` match its column
  (an `expectTrue` for headers), and that no duplicate-key warning was logged.

### Responses

- **R1-1: fixed in fix1.** `@quarantine` is back on `pivot.spec.ts`'s scroll test, and its
  comment says it stays until the nightly quarantine job shows it green on the CI runners with the
  element reuse, since the local 10 of 10 did not tell the old code from the new. The orchestrator
  dispatches the nightly on pc/PC-FB32 and lifts it in a later batch on that evidence.
- **R1-2: fixed in fix1.** Recorded as deviation 5 above: under the throttle profile scroll steps
  still cross 50 ms (121 to 136 ms at 4×); what remains is style, layout, pre-paint and paint of
  the newly shown screen, which slicing the frame's change detection would not remove.
- **R1-3: fixed in fix1.** The cell tooltip now records the model it was attached under, and the
  render hook drops it when the model changed, as well as when its element is gone or shows
  another coordinate. New test: "drops the tooltip and description of a cell when a new result
  re-binds its element in place" scrolls to row 100, hovers a refused cell at row 107 (the place a
  new result's mirror-order reuse hands back to the same element), swaps in a model whose rows all
  have new ids and every cell drilling, and expects the same element, at the same place, showing
  the new member's text with no `aria-describedby`. With the model check removed it fails.
  `./pivot` measures 14.89 (14.87 before), under its 15; the budget note says so.
- **R1-4: fixed in fix1.** Two new component tests:
  - "moves focus to another element when the active cell moves to a column a render brings in":
    focus a cell in a 300-column cube, scroll sideways so its column rides as the outlier, press
    ArrowRight, and expect another element, the old one disconnected, a `focusin`, and the new
    cell's place and text. With `this.active().column` passed without subtracting `lead()` at
    `tm-pivot.ts:936` (the review's `:934`), this test fails, and so does the existing sideways
    re-bind test.
  - "keys the headers of a wide, nested, two-measure axis apart at every offset and expansion":
    forty groups of three months under a total with two measures (322 data columns expanded),
    scrolled sideways through five offsets, with half the groups collapsed and expanded again.
    At each step every rendered column header has a unique row and column place; each data
    header's text and `aria-colspan` match the slot its `aria-colindex` stands at (a group, its
    month, its subtotal, a collapsed group, the total, or the measure by parity); its `colspan` is
    no wider than its `aria-colspan`; and Angular logged no duplicate-key warning (NG0955). A
    first version compared against a second pivot rendered fresh in the same state, but its
    window differed (its fitted widths, and so its column positions, differ from the first
    pivot's), so the check is against the axis's own structure instead.

Local checks for fix1: client `lint` and `typecheck` pass; `api:check` passes (no golden
changed); `ng test core-ui` over `pivot/**`, `grid/**`, `tree-grid/**` and `grid-engine/**`: 971
passed (33 files); `build` and `size:check` pass, `./pivot` 14.89 / 15, `./grid-engine` 15.03 /
15.04, `./grid` 41.74 / 41.8; client e2e `pivot.spec.ts`, `additions-axe.spec.ts`,
`report-visual.spec.ts` on chromium and touch (`--retries 0`; the client suite has no
chromium-ar project): 150 passed, 24 skipped (the visual baselines), and the quarantined scroll
test failed once with long tasks of 56 to 59 ms. That run shared the machine with the Acme
Release build I started alongside it, so it says nothing about the runners; the test is
quarantined again. Acme Release build: initialJs 243.71, searchRoute 120.91, corePrimaryFirstFrame
55.61. Acme e2e `pivot-geometry`, `pivot-rtl`, `pivot-sticky`, `report-keyboard` and `report-axe`
on chromium and chromium-ar (`--grep-invert @quarantine --retries 0`, on that build): 66 passed.

## Integrate

Merged origin/platform-core 11c8751f (PC-FB31 and its ledger snapshots) into pc/PC-FB32 at d282f126,
with no conflicts. The other side changed 12 files: the nightly workflow, the page report and page
watch in `tellma-core-testing`, the Acme e2e README and page-watch spec, the client telemetry relay
and its tests, and plans. None of them is in this branch's diff: the core-ui `package.json` budgets,
`ARCHITECTURE.md`, and the grid and pivot files come from this side unchanged.

Local checks on the merged tree:

| Check | Result |
| --- | --- |
| client `lint`, `typecheck`, `api:check` | pass (no golden changed) |
| `ng test core-ui`: `pivot/**`, `grid/**`, `tree-grid/**`, `grid-engine/**` | 971 passed (33 files) |
| `build`, `size:check` | pass: `./pivot` 14.89 / 15, `./grid-engine` 15.03 / 15.04, `./grid` 41.74 / 41.8 |
| Acme Release build | pass: initialJs 243.71 (warn 245.5), searchRoute 120.92 / 121, corePrimaryFirstFrame 55.60 / 56.9 |
| Acme e2e `pivot-geometry`, `pivot-rtl`, `pivot-sticky`, `report-keyboard`, `report-axe` on chromium and chromium-ar (`--grep-invert @quarantine --retries 0 --workers 1`, nothing else running) | 66 passed, against a SQL Server container (`TELLMA_E2E_SQL=container`) |

The first two e2e starts failed before any test ran: the machine's LocalDB instance
`MSSQLLocalDB` will not start ("SQL Server process failed to start"). `sqllocaldb` reports it
stopped while a user-session `sqlservr.exe` (PID 29416) is still running. That is shared
infrastructure, so I left both the instance and the process alone. The suite's supported
container mode ran the same specs instead, and its container was removed when the run ended.

