# PC-FB37: The admin-feedback popup frame after PC-FB35, and a cheaper pivot scroll frame

## Implementer notes

PC-FB37 is a fix batch of two items under D-517, from D-572's triage: **PC-F275** (admin-feedback's
first F2 popup in frame 2) and **PC-F267** (the pivot's scroll frame, and its quarantine). It has
no CHECKPOINTS.md entry; the LEDGER rows, D-572 and the brief scope it. Base de817d0b.

### PC-F275: fix1 did not cause it; the grid's idle-only preload starves on a busy page

**Bisect.** The brief's three points, on the Acme Release build each (webroot via
`TELLMA_E2E_WEBROOT`, `TELLMA_E2E_SQL=container`), `admin-feedback.spec.ts --project chromium
--project chromium-ar --retries 0 --workers 2 --repeat-each 20`. The product trees of b1708ecd
(fix1) and de817d0b (head) are identical (head adds only PC-FB36's test and workflow files and
SampleDataTests), so the head point is the b1708ecd build run with head's tests. Alongside the
real test ran a scratch probe of the same steps that records, per run, the frame F2's popup showed
in and the scripts the page fetched after F2 (not committed).

| Build | admin-feedback.spec.ts:28 failures | Probe: F2 popup past frame 1 | All |
|---|---|---|---|
| 1f20b517 (before fix1) | 3 of 40 | 6 of 40 | 9 of 80 |
| b1708ecd = head | 6 of 40 | 9 of 40 | 15 of 80 |
| head + this fix | 0 of 40 | 0 of 40 | 0 of 80 |

- The failure is there before fix1, at a rate not told apart from after it (9 of 80 against 15
  of 80). fix1 changed only `tm-details-frame.ts` in the product (an `aria-label` while the title
  is unresolved), which runs nowhere near F2.
- **The signature is the same in both:** every late popup is a run whose
  `@tellma/core-ui/grid-editing` chunk is fetched 2-8 ms *after* F2, the `grid-deferred` chunk
  70-100 ms after. The grid preloads the editing code with `requestIdleCallback` (timeout 2 s);
  the page was still loading chunks in the ~150 ms between the role page landing and F2, so no
  idle moment came, F2 found no code, set the pending popup and loaded it, and the popup showed a
  frame or more later.
- **CI history.** Before fix1, the test failed 0 times in 32 runs (16 nightly or dispatch
  acme-e2e jobs, chromium and chromium-ar); after, 2 of 4 (dispatch 50566301434 on chromium,
  nightly 50569767456 on chromium-ar), each passing on retry. The likeliest reason it surfaced
  then is load, not the product: fix1 also changed the e2e axe harness, and admin-feedback runs
  beside the admin axe batteries (#1, #2 on chromium; #81, #82 before #83 on chromium-ar). That
  is not proven; the local bisect is what clears fix1.

**Fix** (`client/projects/core/tellma-core-ui/grid/internal/grid-core.ts`): a preload still
waiting for idle starts at once when the user reaches for the grid, a press inside it or focus
arriving in it (the document `pointerdown` and `focusin` listeners the grid already has), through
a new `hurryPreload()` that calls `loadEditing()` only while `cancelPreload` is set. A grid that
needs no editing code (no preload scheduled) or already has it is untouched, and a press or focus
outside leaves the idle preload as it was. On the role page, Edit's press and the Filter cell's
focus come well before F2, so the code is there.

- FEEDBACK_FRAME and the measurement are unchanged.
- fix1's naming (R1-1) is untouched; /details is unchanged by this batch (no Acme or details code
  changed; see the budgets below).
- Unit tests (`tm-grid-lazy-editing.spec.ts`): a press in the grid, and focus arriving in it,
  each start the waiting preload once (a second press and focus load nothing more, and the
  editing code's status bar arrives); a press and focus outside leave it waiting. With
  `hurryPreload()` emptied, the press and focus tests fail (2 of 28), so they pin it.

### PC-F267: a cheaper frame, measured; the quarantine stays (dropped from the batch's lift)

**Profile.** The large cube's scroll (the test's 60 wheel steps, a screen at a time, down then
sideways), traced (CDP Tracing, per heavy task over 12 ms, `ThreadControllerImpl::RunTask`) and
profiled at 1x on the production showcase. Mean of a heavy task, before this batch: ~29 ms under
tracing: animation-frame script (Angular's change detection re-binding the reused row and cell
elements) ~7.9, layout ~7.3, paint ~4.6, style ~3.3, pre-paint ~2.3, layerize ~1.5. The CPU
profile puts ~82 ms (over 60 steps) in `removeChild` and ~28 ms in `insertBefore`: the lanes
(`ɵtmAssignSlots`) give entering rows and columns the leaving ones' slots in mirror order, so a
full-screen jump moves elements. The story's own per-cell `queueMicrotask` costs ~10 ms in all.

**Found in the cells' CSS:** every body cell was `position: relative` (to anchor the totals'
rules) and `overflow: hidden`. In Blink the first gives each cell a paint layer and the second
makes each a scroll container, for the ~550 cells a jump re-binds.

**Change** (`client/projects/core/tellma-core-ui/pivot/tm-pivot.css`, `tm-pivot.ts`):

- `.tm-pivot__cell` is no longer positioned; only the cells that anchor a rule
  (`.tm-pivot__rule-block`, `.tm-pivot__rule-inline`) are, besides the sticky ones (the sticky
  header cells still anchor the resize handles).
- `.tm-pivot__cell` clips with `overflow: clip` in place of `overflow: hidden`. The ellipsis holds
  in all three engines (checked with a scratch page per engine: Chromium, Firefox and WebKit draw
  "1,234,567,890.1…" in the same 150 px cell either way).
- A clip box is not a scroll container, and Firefox then reports a cell's `scrollWidth` as its
  client width, so the tooltip's "is this text cut" test could no longer read the cell. The new
  `isCut()` reads a label (header and attribute cells; still `overflow: hidden`, as before), else a
  header's flex content row's own scroll width, else a value's inline text box against the cell's
  content box.
- Unit tests: a plain cell is `position: static` and clips with `clip` on both axes, a total row's
  and a total column's cells are positioned; the cut-value test asserts the text runs past the
  cell and the cell clips, in place of the scroll-width check that only `hidden` satisfied.

**Measured.**

- **Trace, 1x, in one run** (old CSS added back as a style tag on the same build, variants
  interleaved): mean heavy task old ~29.3 ms (27.5, 31.4, 28.9) against ~22.5 ms (22.4, 20.4,
  24.7), about a quarter less; dropping `position: relative` alone gave ~24.9 ms. Later
  interleaved runs were noisier (old 27.4-31.8, new 24.8-28.3 per half).
- **Long animation frames at 3x CPU throttle** (four interleaved pairs): mean old 132,
  147, 151, 120 ms against new 129, 128, 128, 73 ms.
- **The test itself, production build, `--repeat-each 20 --retries 0 --workers 2`** (the
  quarantine job's shape), each CSS built in turn on the same tree:

  | Cells' CSS | Passed | Runs with a long task | Worst long task | Step median |
  |---|---|---|---|---|
  | before (relative, hidden) | 17 of 20 | 5 | 74 ms | 45.9-50.2 ms |
  | after (static, clip) | 20 of 20 | 0 | none | 46.2-48.5 ms |

- **The full client nightly battery once** (`CI=1 node scripts/e2e.mjs --grep
  "@nightly|@cross-engine|@perf|@visual" --grep-invert "@quarantine"`, 430 tests, 10 workers,
  the test's tag lifted for the run), each CSS in turn:

  | Cells' CSS | Pivot test | Long tasks, first attempt | Worst | Battery |
  |---|---|---|---|---|
  | before | failed, retry timed out | 30 | 87 ms | 401 passed, 3 failed (+ grid-scroll-budget and tiles @perf), 2 flaky |
  | after | failed twice | 9 (retry: 5) | 54 ms (retry: 53 ms) | 404 passed, 2 failed (+ tiles @perf) |

- Also run, not kept: the brief's "alongside" read literally (the 20 repeats at the default
  10 workers *while* the battery ran) saturated the machine: 0 of 20, step medians 84-159 ms,
  worst 89 ms. It measures this machine's saturation, not the frame.

**So the change is real but not enough.** The frame lost roughly a quarter of its work, the
quarantine job's shape went from 3 failures in 20 to none, and in the battery the long tasks fell
from 30 (up to 87 ms) to 9 (up to 54 ms). It is not *clearly* under 50 ms with margin under the
battery's load, so by the brief the quarantine stays: pivot.spec.ts keeps `@quarantine`, and its
comment now records these numbers. The local battery is harsher than the runners' (the tiles
@perf test, which passes on the runners, failed in both local batteries, and grid-scroll-budget in
one), so the runners may well show it under 50 ms; that is for a ruling (see Open risks).

**Not done, and why.**

- Positional element binding (no moves on a full-screen jump), tried as a switch in `laneAxis`:
  style recalc fell (~3 to ~0.3 ms) but layout rose, and three interleaved pairs came out 21.0 /
  24.9 / 23.9 against 29.2 / 22.9 / 22.0 ms: no clear gain, and it would undo the element reuse's
  re-bind rules (tooltips, focus) and touch the grid's shared assigner. Reverted.
- `contain: strict` or `contain: layout paint` on the scroller: no gain (LoAF means within noise).
- `outline: none` on cells, `overflow: clip` on labels: within noise.
- A smaller overscan would cut the work in proportion, but spec 0004 §4 sets the default of 4.

### Deviations

- PC-F275: the register row SPEC-AMENDMENTS 0010 §C.11 / §C.15 says the grid's editing code is
  "preloaded at idle once a grid is editable". It still is, and now also at once on a press or
  focus in the grid before that idle moment. ARCHITECTURE.md's core-ui paragraph says so. No spec
  text contradicts it (spec 0004 §16 asks only that the first F2 show in the next frame).
- PC-F267: none from the specs (spec 0004 §16's 50 ms bound and the default overscan of 4 are
  unchanged). From the brief: the lift is dropped (the quarantine stays), with the numbers above.

### Local checks

- PC-F275 proof at the final tree: the Acme Release build of this commit's tree as the webroot,
  `admin-feedback.spec.ts --project chromium --project chromium-ar --retries 0 --workers 2
  --repeat-each 20`, `TELLMA_E2E_SQL=container`: **40 of 40** (and the bisect table above).
- PC-F267: the measurements above (the test, 20 repeats at 2 workers on each CSS; the full client
  nightly battery once on each CSS).
- Client: `pnpm run lint` clean; `typecheck` and `typecheck:emitted` clean; `ng test core-ui`
  2878 of 2878 (138 files; the lazy-editing file 28 of 28, the pivot file 59 of 59).
- `pnpm run build`, then `size:check` OK: @tellma/core 57.22 of 57.5, /details 29.45 of 29.5,
  /search 31.92 of 32, @tellma/core-ui/grid 41.77 of 41.8, @tellma/core-ui/pivot 14.99 of 15
  (`isCut()` is the pivot's growth; no ceiling raised); `api:check` clean (no public surface
  changed).
- Acme Release build: initialJs 243.73 (warn 244), searchRoute 120.92 of 121, detailsRoute 92.67
  of 93, corePrimaryFirstFrame 55.73 of 56; 0 errors, 0 warnings. Acme unit tests 42 of 42.
- Acme E2E lint and typecheck clean (no Acme file changed; the scratch probes are deleted).
- No .NET touched.

### Open risks

- PC-F275: a page busy enough to hold the network itself back past a press-to-F2 gap of a frame
  would still show the popup late; the fix removes the idle wait, not the fetch. The preload now
  can start on the first press in any editable grid, a little earlier than before.
- PC-F267: the test stays quarantined, so the nightly battery still does not gate the pivot's
  scroll; the quarantine job (ten repeats) still runs it. `overflow: clip` needs Safari 16+ (the
  entity picker already uses it); the ellipsis was checked in all three engines on a scratch page
  only, not in a committed test.
- PC-F267, for a ruling: lift on the runners' evidence instead (the change is in; a dispatch of
  the nightly tier with the tag lifted would show the battery's long tasks on the runners), or
  hold until a deeper change (the frame's remaining cost is spread over script, layout and paint;
  no single part left is large).

### What reviewers should examine hardest

- `hurryPreload()`'s two call sites: that a press or focus inside a grid with its code already
  loaded, or with no editing need, does nothing, and that `loadEditing()` cancels the idle
  callback it replaces (it does, through `cancelPreload`).
- `isCut()` against every cell kind (header with label, header with twisty and level, attribute,
  value, total), in Firefox especially, where a clip box reports no overflow.
- That no absolutely positioned descendant of a body cell relied on the cell's
  `position: relative` (the rules' pseudo-elements are covered by the rule classes; the resize
  handle lives in sticky header cells only).

## Review 1

Reviewed commit 724e650f by reading the diff, the touched tests and the specs (no builds or tests
run, per D-424; the pc/PC-FB37 CI run 50589917913 was skipped and nightly dispatch 50590000829 was
still in progress, so neither is cited).

Verified and not raised: PC-F275's root cause holds on the evidence. The failure is already there
before fix1 (9 of 80), the late runs share one signature (the chunk fetched after F2), and the
2 s-timeout idle preload cannot be relied on in the ~150 ms between landing and F2. `hurryPreload()`
starts at most one load (`loadEditing` guards on `editing`/`editingRequested`/`destroyed` and
clears `cancelPreload`, which also releases the preload's pending task). Nothing runs after
destroy (listeners removed, `onDestroy` cancels the preload, `installEditing` checks
`destroyed`). It is a no-op on a grid with no preload scheduled (read-only, no popup column) or
with the code already in. It is per host, so nested grids hurry both host chains harmlessly, and
it adds no static import. In the pivot CSS, the sticky rules keep winning over the new
`.tm-pivot__rule-*` rule (`.tm-pivot__header-row > th` is more specific, and `.tm-pivot__sticky`
comes later). `inset-inline-start` is only bound on sticky cells. The resize handle lives only in
header-row `th` (always sticky). No code reads cell offsets. The bundle growth is the two new
members only, with nothing trimmed elsewhere. The quarantine comment matches the measured
numbers and holds no PC ids or plans/ paths. TSDoc is on both new members.

### Findings

**R1-1 (major): `isCut()`'s value branch is untested outside Chromium, and is likely wrong in
WebKit.** `client/projects/core/tellma-core-ui/pivot/tm-pivot.ts:336-344`. Spec 0034 §6.2 says a
value that does not fit is cut with the ellipsis and keeps its full text in the cell's tooltip.
The new check compares the `.tm-pivot__text` span's `getBoundingClientRect().width` with the
cell's content box. That only works if the engine keeps the inline box's full geometry after
`text-overflow: ellipsis` truncates it. Chromium does: the unit test at `tm-pivot.spec.ts:1459`
runs in `chromiumHeadless` only. Firefox should too, since its ellipsis is paint-time. WebKit's
modern inline layout truncates the display boxes at the ellipsis (the box's visual width is cut
to the visible part), so the span's rect would be no wider than the room. `isCut` would then
return false, and a cut value would get no tooltip in Safari. The batch moved off the old
`scrollWidth` test precisely because the engines disagree, yet no committed test runs the new
path in Firefox or WebKit: `pivot.spec.ts` has no `@cross-engine` test, and the notes say only
the ellipsis, not the tooltip, was checked per engine on a scratch page.
*Fix:* measure the text's natural width in an engine-independent way. The component's own probe
(`.tm-pivot__probe`, already styled like a value cell) can be used: set its text and the cell's
computed `font-weight`, then compare its width with the cell's border-box width. Then add an
`@cross-engine` e2e that hovers a cut value and an uncut one in the pivot story and asserts the
tooltip. Whether WebKit really drops the tooltip today can only be settled by running that test.

**R1-2 (minor): the new cut test mixes a snapped `clientWidth` with fractional rects, so
exact-fit values can show a tooltip at zoom.** `tm-pivot.ts:341-344`. Chromium's `clientWidth`
is pixel-snapped against the box's position (`round(x + w) - round(x)`), so it can be up to ~0.8
px under the true width. The probe gives columns `ceil`ed widths (`tm-pivot.ts:1965`), so a
column's widest value fits with less than 1 px to spare. At a fractional zoom, or a fractional
sticky offset, a value shown in full can then compare as cut and get a tooltip. The reverse also
happens: a value cut by under ~0.5 px shows the ellipsis and no tooltip. The old
`scrollWidth > clientWidth` snapped both sides on the same basis.
*Fix:* derive the room from fractional geometry (`cell.getBoundingClientRect().width` less the
computed borders and padding) and keep only a small epsilon, or fold this into R1-1's probe
comparison. Only a zoomed run can settle it.

**R1-3 (minor): the press test does not pin the `pointerdown` call site.**
`client/projects/core/tellma-core-ui/grid/tm-grid-lazy-editing.spec.ts:431-461` and
`grid-core.ts:2076-2078`. A mouse press on a cell calls `requestFocusActive()`, which focuses the
cell synchronously (`grid-core.ts:5727-5740`). That fires `focusin`, which hurries the preload on
its own. With the `pointerdown` branch deleted, both `press` and `focus` variants would still
pass, by my reading (the notes only report emptying `hurryPreload()` as a whole). So the
`pointerdown` site, the one that matters when a press moves no focus (a checkbox cell's mouse
press, which calls `preventDefault`, or a touch press before its click), is untested.
*Fix:* make the press case one that moves no focus, for example a mouse press on a
`[data-tm-checkcell]` cell or a `pointerType: 'touch'` press, and assert one load before any
`focusin`. Or drop the `pointerdown` site if it is judged redundant.

**R1-4 (minor): the PR-tier Chromium e2e specs that cover the touched code were not run
(PLAN.md §7.1 item 4).** The commit lists `admin-feedback.spec.ts` (Acme), the pivot scroll test,
and the nightly battery filtered to `@nightly|@cross-engine|@perf|@visual`. That filter excludes
the untagged tests that cover this change most directly:
- `client/e2e/specs/pivot.spec.ts`: axe floor, "each look draws from its tokens, the total
  ruled", the refused-cell tooltip, sticky columns and the keyboard;
- the pivot story in `additions-axe.spec.ts`;
- `grid-lazy-editing.spec.ts` and `grid-popup-editor.spec.ts`: the preload now starts on the
  `activateCell` click instead of at idle.

Each test's outcome should not change, but none was shown. CI is the gate, so the risk is a red
integrate rather than a silent regression.
*Fix:* run those specs on chromium at the final tree and list them in the commit message.

**R1-5 (minor): ARCHITECTURE.md overstates the guarantee.** `ARCHITECTURE.md:841`, the new
clause "so a busy page's first key does not wait for the code". The fix removes the idle wait,
not the fetch. The notes' own open risk says a press-to-key gap shorter than the fetch still
shows the popup late.
*Fix:* reword it to something like "so a busy page's first key does not wait for an idle
moment".

### Responses

- **R1-1: fixed** (fix1). The value branch of `isCut()` now measures the text in the pivot's own
  probe, as suggested: the probe (styled like a value cell, padding and rule included) gets the
  cell's computed weight and text, and its box is compared with the cell's box, both as
  `getBoundingClientRect()` widths. The engine's ellipsis no longer enters the check at all.
  Evidence on the old check, for the record: the scratch page of the impl measured the cut span's
  rect at its full width in WebKit too (153.0 px in a 148 px cell, as Chromium and Firefox), so
  the impl's check held there; it is replaced anyway, since the probe needs no such assumption.
  New `@cross-engine` e2e in `client/e2e/specs/pivot.spec.ts`, "cut values": on the pivot story,
  a value shown in full (Malaz, January) gets no tooltip on focus; after a drag narrows the
  measure's columns to their 64 px least (asserted below what the value needs, read from a range
  while it showed in full), focus coming back shows its full text in the tooltip, and so does a
  hover. Chromium, Firefox and WebKit: 30 of 30 at `--repeat-each 10 --workers 10`, and the whole
  pivot.spec.ts on the three projects 21 of 21. While writing it, the test first failed under load
  (4 of 8 once in Chromium): an instrumented run showed that two arrow keys pressed before the
  first one's focus landed collapse into no focus change at all (focus never leaves the cell, so
  no focus event re-attaches the tooltip); the test now waits for focus to leave before coming
  back, and checks the no-tooltip case after the page settles, where the cut case's tooltip is
  already there (asserted with no wait), so the negative is not vacuous.
- **R1-2: fixed** (fix1), with R1-1: both sides of the comparison are fractional rects in the same
  geometry, with 0.01 px of slack. Four unit tests in `tm-pivot.spec.ts` set the measure's width
  to what the text needs (read from the probe at the pivot's zoom) plus or minus 0.3 px, at CSS
  zoom 1 and 1.25: a value 0.3 px roomier gets no tooltip, one 0.3 px short gets its full text.
  Run against the impl's check (snapped `clientWidth`, 0.5 px slack), two of the four fail (short
  by 0.3 px at zoom 1: no tooltip; roomier by 0.3 px at zoom 1.25: a tooltip); all four pass now.
- **R1-3: fixed** (fix1). The press variant is now a finger's: a `pointerdown` alone with
  `pointerType: 'touch'`, as a touch press sends it before its click, and the test asserts no
  focus moved into the grid before it asserts the one load. With the `pointerdown` call site in
  `grid-core.ts` removed, that test fails (1 of 28: "a press in the grid starts the preload still
  waiting for idle, once"); restored, 28 of 28.
- **R1-4: done.** On chromium at the fix1 tree, production build: `pivot.spec.ts` 19 passed (the
  quarantined scroll test left out), `additions-axe.spec.ts` 132 passed (the pivot story's scans
  among them), `grid-lazy-editing.spec.ts` 10 passed, `grid-popup-editor.spec.ts` 22 passed;
  `report-visual.spec.ts` 24 skipped by its own rule (its baselines are CI's Linux runner's, and it
  compares on Linux only), so the nightly visual job is its run. Listed in the commit message.
- **R1-5: fixed** (fix1). ARCHITECTURE.md now says the press or focus starts the preload at once
  "so a busy page's first key does not wait for an idle moment before the code is fetched".

Checks at the fix1 tree: client lint, typecheck, typecheck:emitted clean; `ng test core-ui` 2882 of
2882 (before the last trim below; the pivot file again after it, 63 of 63); `pnpm run build` then
`size:check` OK: @tellma/core 57.22 of 57.5, /details 29.45 of 29.5, /search 31.92 of 32,
@tellma/core-ui/grid 41.77 of 41.8, @tellma/core-ui/pivot 14.99 of 15. The first fix1 build put
the pivot at 15.00, over its ceiling; the value branch now reads the cell's own text (a value cell
holds its text alone) instead of querying the text span, which brought it back to 14.99. No
ceiling raised.
`api:check` clean. Acme Release build: initialJs 243.74 (warn 244), searchRoute 120.92 of 121,
detailsRoute 92.68 of 93, corePrimaryFirstFrame 55.74 of 56; 0 errors, 0 warnings; Acme unit 42
of 42. No Acme or .NET file changed. PC-F267's quarantine stays, as ruled.
