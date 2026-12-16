# PC-FB14: Client geometry: RTL pivot gutter, Arabic title row, pivot column widths, dashboard header shift, details New frame

## Implementer notes

PC-FB14 is a fix batch of five items (D-517): PC-F176, PC-F177, PC-F183, PC-F197 and PC-F146. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. Four are fixed in commit 1
on `pc/PC-FB14`. **PC-F197 is dropped**: what is left of it needs Ahmad's answers to D-518 and D-524
(see "PC-F197" below).

### What was built

**PC-F176: a right-to-left pivot opens scrolled by its scrollbar gutter** (`tm-pivot.css`,
`tm-pivot.ts`)

- Cause, verified with a scratch Chromium probe. A right-to-left scroller with
  `scrollbar-gutter: stable` whose reserved gutter holds no scrollbar opens at `scrollLeft` -15, its
  start clipped, and setting `scrollLeft = 0` does not bring it back. The gutter holds no scrollbar
  with overlay scrollbars (the headless test browsers hide them), and also with classic scrollbars
  while nothing overflows vertically. `overflow: auto` with no reserved gutter, or a scrollbar that
  shows, opens at 0.
- Fix. The scroller drops `scrollbar-gutter`. The component keeps the gutter's promise itself: it
  reads a classic scrollbar's width from a hidden probe (`.tm-pivot__gutter`, `overflow-y: scroll`,
  `offsetWidth - clientWidth`, 0 where scrollbars overlay). While the scroller shows no vertical
  scrollbar, it lays the columns out in `clientWidth` minus that width (`viewport().available`).
  Once one shows, `clientWidth` already excludes it. A scrollbar that comes or goes therefore moves
  no column, as before; the free room at the columns' end paints as the body.
- The dead `headerHeight` computed in `tm-pivot.ts` went with the rewrite of `readSizes`.
- Tests: `tm-pivot.spec.ts` 'opens a right-to-left pivot wider than its box at its start' (fails
  with the gutter put back: -15), and 'leaves a classic scrollbar’s width free at the columns’ end
  while none shows, so one that comes moves nothing' (a stubbed 15 px probe). e2e: the
  `pivot-rtl` pin is flipped.

**PC-F183: one measure widens on a refresh, another narrows** (`pivot-widths.ts`, `tm-pivot.ts`)

- Ruling: a defect. Spec 0034 §6.2 says "A later result only widens a measure, at its swap", and
  §15's stable-layout row says the pivot's widths are "fixed before first paint and only widened at
  a swap". With slack, the plan recomputed every share from the new fits, so a widened measure took
  slack from the others. The `pivot-geometry` header comment calling that allowed is corrected.
- Fix. The plan is a `linkedSignal` over `{ model, input }`. When the model changes (a swap) and
  the layout is the same (`ɵtmPivotSameLayout`: host width, available width, attribute and slot
  counts, the number of measures, no drag, the same user widths), each measure's previous width is
  passed as `held`, a floor for its fit. A measure whose new values still fit keeps its width; one
  that no longer fits widens past its share, and the pivot scrolls sideways rather than narrow the
  others. While the model stays the same, the floors carry over unchanged, so a re-plan inside one
  result (a drag that ends, a probe re-measure) keeps them. Any layout change (a resize, a measure
  added, a user width) plans afresh from the fits, as before.
- Tests: `pivot-widths.spec.ts` (held widths kept, only the outgrown measure widened and none
  narrowed, held widths at 112 px or more when already scrolling, user widths beat held ones,
  `ɵtmPivotSameLayout`); `tm-pivot.spec.ts` 'keeps every measure’s width when a later result widens
  one, unless its values no longer fit' (a 1400 px host with slack, through a resize that re-plans).
  e2e: `pivot-geometry`'s flow now runs without slack (600 px), where a measure widens, and with
  slack (1440 px). At 1440 it first asserts that the pivot fits its box, then that every column
  keeps its width after the refresh, since the billion-times values still fit the held shares.
  Before the fix, the widened fit took a larger share and the others shrank.

**PC-F177: the Arabic title row and parameter band are 4 px taller** (tokens, page header, field
labels)

- Cause, measured on the Acme host (a scratch probe on the report page, en and ar). The roots
  carry the language's leading (`--leading-ui`: 1.6 in English, 1.9 in Arabic), and two pieces of
  single-line chrome inherited it:
  - the page title (`h1[tmPageTitle]`, 16 px): 25.6 px against 30.4 px;
  - the field label (13 px): 20.8 px against 24.7 px, which sets the band's height (66.8 against
    70.7).
  - The font is not the cause: the stack is the same in both languages, with the same font box at
    16 px (ascent 17, descent 5).
- Fix, by tokens:
  - `semantic.formField.labelLineHeight` (`--field-label-line-height`) is `{font.leading.body}`,
    the line English already used, so English labels do not move. It is applied wherever a field's
    label is drawn with `--field-label-font-size`: `tm-form-field`, `tm-date-range`,
    `tm-date-time-field`, the details read view's `tm-field`, the settings `tm-setting-field`, and
    the report parameter field's stand-in. Their boxes stay aligned with one another in both
    languages.
  - `component.pageHeader.titleLineHeight` (`--page-header-title-line-height`) is 28px. The title
    clips (`overflow: hidden` for its ellipsis), and at 16 px a fully vowelled Arabic title inks
    18.3 px above the baseline and 7.7 px below. 28 px holds that (checked in a screenshot);
    25.6 px would cut about 1 px off a kasra. The row is at least the field height (38 px) and
    centres the title, so English text does not move; only the h1's own box grows from 25.6 to 28.
  - The contract (`TmTokens.semantic.formField`), the zod mirror, the regenerated identity copy of
    the stylesheet (`src/apps/Tellma.Identity/wwwroot/css/tokens.css`) and the API report follow.
- e2e: the `report-geometry` pin is flipped.

**PC-F146: New changes the screen only after its click's frame** (`tm-details-frame.ts`)

- Cause, measured frame by frame with a scratch probe on the Acme host (en, 1440 px). New is a link
  whose click invokes `details.create`, which the registry marks running synchronously before the
  action calls `Router.navigateByUrl`. On a quiet machine the router gets to the create route
  within the click's own microtasks, so by frame 1 the record's page is gone and the route host's
  details skeleton (`tm-page-skeleton`) shows. The create page and its Save follow in frame 2.
  The pin watched only the bar and Save, so it never saw the skeleton. The real gap was the other
  case: nothing marked `running` for New, so while the router had not yet arrived (a leave guard
  still deciding, a slow match), the old record stayed unchanged.
- Fix, per spec 0026 §9.5 (views render `running` in the click's frame) and 0031 §5.2: the
  details progress bar is active while the record is held **or** while `details.create` (or
  `settings.create`) runs. It shows from the toolbar, the Actions menu or the shortcut until the
  router replaces the page. It's an inline template condition rather than a computed, because the
  `@tellma/core/details` entry has no room for one: it measures 29.24 KB against its 29.25 ceiling,
  and with a computed it measured just over that ceiling.
- Tests: `tm-details-host.spec.ts` 'shows the bar in New’s click, before the router reaches the
  create page' (fails with the old binding). e2e: the `details-feedback` known gap is gone. New is
  held to the same feedback frame as the other gestures, watching the bar, the route skeleton (the
  platform's route feedback, spec 0024 §4.4, as `route-feedback.spec` holds it) or Save.

### PC-F197: dropped (needs Ahmad)

The brief asks to reserve the header band so the body doesn't move. On a cold dashboard record the
page can't know, before `dashboards/get` lands, whether the dashboard has parameters or how many
lines its band wraps to. Reserving a band would leave an empty band on a dashboard without
parameters, or move the body anyway when the real band is shorter or taller. Either way that's
D-518's question (does §18's no-shift rule override §12.3's band-at-`get`?), which is open for Ahmad.

What the scratch probe measured is left, so the decision has numbers:

- the band arriving: the body moves down 75 to 79 px, which the test excludes as §12.3 allows;
- the title placeholder: `tm-skeleton` is a block inside the h1, so the h1 is 8 px tall until the
  title lands and then a full line (the title's block offset moves 9 to 11 px);
- in English, the title's width: the skeleton's 14rem against the real title, which moves the start
  of the title row's end slot by about 6 px. This is D-524's question (a: excuse it; b: remember the
  last title; c: an end slot that doesn't follow the title).

The vertical part is mechanical. It's left alone because the pin can't flip without D-524's answer,
and a partial fix would leave a pin that fails in only one language.

### Deviations

1. PC-F183 is fixed as a defect against spec 0034 §6.2 and §15; the old `pivot-geometry` comment
   said narrowing others at slack was allowed. A measure that outgrows its held share now scrolls
   the pivot sideways even when, re-planned from scratch, everything would have fitted. That's the
   price of "only widened at a swap"; a resize re-plans.
2. PC-F176's stable gutter is emulated in the component rather than with `scrollbar-gutter`, which
   spec 0010 §C.7 and 0034 §15 name; the behaviour (no column moves when a scrollbar comes or
   goes) is the same.
3. PC-F177 adds two public tokens (`formField.labelLineHeight` and `pageHeader.titleLineHeight`).
   `TmTokens` gains a required member, so a theme that spells out its own `TmTokens` must add it.
   The identity server's own label (`.tmi-label`) isn't changed.
4. PC-F146: the pin said nothing changed in New's click's frame. On the usual path the route
   skeleton already did, and the e2e now counts it (spec 0024 §4.4). The bar covers the path where
   the router hasn't arrived by the first frame.
5. PC-F197 dropped (above).
6. `@tellma/core-ui/pivot`'s ceiling is raised from 14.1 to 14.5 (measured 14.38, from 14.00), with
   a budget note, under the spec's 15.

### Open risks

- Both parallel e2e runs had failures that none of these changes touch, all `report-geometry` in
  chromium-ar, where the report host never appeared within 15 s:
  - first run: 2 of 3 for 'the first load draws its skeleton…' and 1 of 3 for '…across a reload,
    an error and no data';
  - second run: 1 of 3 and 2 of 3.
  - Four of the five page watches show the PC-F141 / PC-F98 / PC-F223 service-worker family: a
    stylesheet or chunk fetched "by the worker" never answers and the app root has no children.
    The fifth had drawn the page by the time the watch read it, so that load was just slow.
  - Run serially (`--workers 1`), the three chromium-ar tests passed 9 of 9, the flipped language
    switch included. The en project's failures in that serial run came from a stored language
  that an earlier parallel run on the scratch host had left as Arabic; it was put back to `null`.
- The pivot reads the scrollbar width once per resize observation. A platform whose scrollbars
  change style while the page is open (a system setting) is picked up at the next resize only.
- Held widths compare model identity: a host that hands the pivot a new model object for the same
  result (rather than the same reference) counts as a swap; this only keeps widths, never narrows.
- The 28 px title line makes every page title's own box 2.4 px taller in English. Nothing visible
  moves, but a test that measured the h1's height exactly would see it (none in the client or
  Acme suites did).

### What to examine hardest

- `tm-pivot.ts` `plan` and `ɵtmPivotSameLayout`: what counts as the same layout, and whether a
  re-plan inside one result can ever drop the floors (they must carry over unchanged while the
  model is the same).
- `readSizes`' `available`: the scroller's `scrollHeight > clientHeight` test is what decides
  whether a scrollbar already takes its room.
- The label token's reach: every label drawn with `--field-label-font-size` must take it, or boxes
  in one row stop lining up in Arabic.

## Review 1

Scope: commit f115f5a2 only, read against spec 0034 §6.2 and §15, 0031 §5.2, 0026 §9.5, 0024 §4.4,
0010 §C.7, 0023 tokens, PLAN.md §7.1, D-031/D-414/D-517/D-518/D-524. Per D-424 nothing was built or
run; claims that need a run say so.

Verdicts on the orchestrator's questions:

- **Emulated gutter (PC-F176).** The logic is right at 100 % zoom in both directions: before a
  vertical scrollbar shows, `available` is `clientWidth − bar`; once it shows, `clientWidth` already
  excludes it, so `available` is the same and the RTL free room sits at the inline end, where the
  scrollbar comes. With overlay scrollbars the probe reads 0, matching the old gutter (which
  reserved 0 there too). The scroller is observed, so a scrollbar arriving re-reads the sizes.
  Fractional scrollbar widths (page zoom, some DPI factors) are a risk (R1-3), and no test uses a
  real scrollbar (R1-4).
- **PC-F183 as a defect.** The reading holds: §6.2 "A later result only widens a measure, at its
  swap", and §15 "only widened at a swap". The old `pivot-geometry` comment misread it. Widths now
  ratchet up across swaps within one layout, as the spec asks, and re-plan on a resize or a user
  width. They still narrow in two places the spec doesn't excuse: after a press on a resize handle
  (R1-1), and when a later result changes the column-slot count (R1-2).
- **New tokens and the required `formField` member.** Not a break for distributions in practice:
  ARCHITECTURE.md has distributions author token deltas as CSS custom properties, no distribution
  in the repo types a `TmTokens` object, and `component.pageHeader` is a `Record`, so it gains no
  typed member. Only a third-party preset typed as a full `TmTokens` would fail, and deviation 3
  records that. `--leading-body` is not re-pointed per language (only `--leading-ui` is), so the
  label line really is 1.6 in Arabic.
- **PC-F146.** `tm-progress-bar` has no show delay (only a 250 ms minimum hold), so binding
  `active` to `running().has(ids().create)` paints in the click's frame. `tmButton` never shows
  `pending` on a link, so the bar is the only busy state New's link can show. The unit test fails
  with the old binding. The flipped e2e would also pass without the fix (it counts the route
  skeleton), so the bar's frame is guarded only by the unit test. That's acceptable.
- **Pivot ceiling 14.1 → 14.5.** It's under the spec's 15, so D-414's 1.25 × headroom is not
  used. Under D-031, the change adds 0.38 KB and the raise is 0.4 KB, within "rounded up to
  0.5 KB". The budget note records the one saving taken (the dead `headerHeight`). I couldn't
  re-measure 14.38 under D-424.

### Findings

**R1-1 (major) — A press on any resize handle drops the held widths, so the measures that a refresh
kept narrow anyway.** `client/projects/core/tellma-core-ui/pivot/tm-pivot.ts:665-673` with
`client/projects/core/tellma-core-ui/pivot/internal/pivot-widths.ts:235-236`.
- Mechanism:
  - `onPointerDown` (tm-pivot.ts:1276) sets `drag` with `frozen`, and `effectiveWidths` writes
    the press width into `user`. The plan made during the press therefore fails
    `ɵtmPivotSameLayout` and carries `held: null`. The `frozen` branch hides this while the
    button is down.
  - On `pointerup` with no movement (`drag.width === startWidth`), `widths` is left as it was and
    `drag` goes to `null`. The next computation compares against the press's source (`frozen`
    non-null, a user width set), which fails the same-layout test again, so `held` stays `null`
    and the plan is made afresh from the fits.
  - The same happens on the first press of a double-click and on a drag that returns to its start
    width.
- Scenario: the unit test's own flow (tm-pivot.spec.ts:782). After the third result, Debit has
  widened and Credit kept its 170-odd px slack share, and the pivot scrolls. Press and release
  Debit's handle without moving. The plan is re-made from the fits in the scrolling branch, so
  Credit snaps to `max(112, fit)` = 112 px. That's PC-F183's symptom brought back by a click. The
  implementer notes say "a re-plan inside one result (a drag that ends…) keeps them", which this
  contradicts.
- Fix:
  - Make the drag invisible to the layout key. Build the source's layout input from
    `this.widths()` rather than `effectiveWidths()`, keeping the drag only in what
    `ɵtmPivotWidthPlan` receives.
  - Drop the two `frozen === null` clauses from `ɵtmPivotSameLayout`; the `frozen` branch already
    overrides the measures during a drag.
  - Alternatively, store the layout the held widths were captured in, and compare against that
    rather than against the immediately previous source.
  - Then a press that changes nothing keeps the floors, and a real resize still re-plans because
    a user width changed.
- Tests:
  - In `tm-pivot.spec.ts`, add a press and release on a handle after the widening refresh, and
    assert that Credit's width is unchanged.
  - In `pivot-widths.spec.ts`, assert `ɵtmPivotSameLayout` across a frozen/unfrozen pair with the
    same user widths.

**R1-2 (minor) — A later result that changes the column-slot count still narrows every measure.**
`client/projects/core/tellma-core-ui/pivot/internal/pivot-widths.ts:233`.
- Mechanism: `ɵtmPivotSameLayout` counts `slotCount` as layout. A refresh or parameter change whose
  column axis gains or loses a member (a new period or cost centre) therefore re-plans from the
  fits. With slack, the slack is then shared over more columns, so every measure narrows, at a
  swap.
- Spec: §6.2 states "A later result only widens a measure, at its swap" with no carve-out, and its
  Resizing bullet expects measure widths to survive "a parameter change". Held widths are per
  measure and apply to every slot, so they stay meaningful across a slot-count change. The price
  is the same one deviation 1 already accepts: the pivot scrolls sideways.
- Related, and older than this batch: a column expand or collapse inside one result also changes
  `slotCount` and re-shares the slack. That moves every measure column, against §15's "pivot
  widths fixed before first paint". `pivot-geometry` only expands a row, so nothing catches it.
- Fix: drop `slotCount` from `ɵtmPivotSameLayout`, or record a ruling that a slot-count change is a
  new layout. Add a `pivot-widths.spec` case for a swap with more slots. If the column-expand case
  is left alone, log it as its own fix item.

**R1-3 (minor) — With fractional scrollbar widths, `available` can change by 1 px when a scrollbar
comes, which moves the columns and drops the held widths.**
`client/projects/core/tellma-core-ui/pivot/tm-pivot.ts:1645-1650`.
- Mechanism: with no vertical scrollbar, `available` is `round(W) − (probe.offsetWidth −
  round(probe.clientWidth))`; with one, it is `round(W − bar)`. When `bar` isn't a whole CSS pixel
  (page zoom ≠ 100 %, where Chromium keeps scrollbars at device size), the two can differ by 1.
  For example, at 110 % a 15 px bar is 13.64 CSS px: W = 1000.3 gives 986 without the bar and 987
  with it.
- Consequence:
  - At slack the columns shift by 1 px, so the stable-gutter promise fails.
  - `ɵtmPivotSameLayout` compares `available` strictly, so when a refresh brings more rows and a
    scrollbar, the floors are dropped and the other measures narrow again.
- Running it would settle this: classic scrollbars at 110 % zoom, a refresh that adds a vertical
  scrollbar.
- Fix: derive `available` only from quantities that a scrollbar's arrival doesn't change, for
  example `Math.floor(scroller.getBoundingClientRect().width − bar)` with the probe's `bar`, which
  also removes the `scrollHeight > clientHeight` branch. Optionally, let the same-layout test
  tolerate a 1 px difference in `available`.

**R1-4 (minor) — Nothing tests the emulated gutter with a real scrollbar.**
`client/projects/core/tellma-core-ui/pivot/tm-pivot.spec.ts:826`, and the e2e flips.
- The unit browser and the e2e run headless with scrollbars hidden, which is overlay behaviour.
- The unit test stubs the probe and checks only the no-scrollbar state. Its name says "so one that
  comes moves nothing", but no scrollbar comes. The `scrollHeight > clientHeight ? 0` branch never
  runs with a non-zero bar, so always subtracting the bar would still pass. So would an RTL
  regression that appears only with a classic scrollbar.
- Deviation 2 rests on "the behaviour is the same" as `scrollbar-gutter`. The repo already has a
  pattern for this: `client/e2e/specs/grid-gutter.spec.ts` and Acme's `search-geometry.spec.ts`
  launch with `ignoreDefaultArgs: ['--hide-scrollbars']` (spec 0010 §C.7).
- Fix: add a classic-scrollbar case to `pivot-geometry` or `pivot-rtl`, in en and ar. Expand rows
  until a vertical scrollbar shows, assert that every column's width and inline offset is
  unchanged, and assert that an RTL pivot opens at `scrollLeft` 0 with the scrollbar present.

**R1-5 (minor) — The report host's parameter-band placeholder doesn't follow the new label line, or
the band's field size.** `client/projects/core/tellma-core/reports/src/tm-report-host.ts:656`.
- The placeholder sets `block-size: calc(var(--field-height) + var(--field-label-font-size) * 1.5 +
  var(--field-label-gap) + var(--space-3))`. With the label now at `--field-label-line-height`,
  that is 13 × 1.5 = 19.5 px for a 20.8 px line.
- `--field-height` and `--field-label-gap` are the md tokens (38 px and 6 px). The band the
  implementer measured, 66.8 px = 20.8 + 4 + 30 + 12, is drawn with sm fields. By arithmetic the
  placeholder is 75.5 px against the bar's 66.8 px, so the output moves when the bar's chunk lands.
- This predates the batch. But the label token is now the single source the notes call for ("every
  label drawn with `--field-label-font-size` must take it"), and this calc is the one consumer
  left.
- Measuring the placeholder against the bar on the Acme report page would settle it.
- Fix: use `calc(var(--field-label-font-size) * var(--field-label-line-height))` and the band's
  real field height and gap (the sm tokens, or the size the bar resolves). If that's out of the
  batch's scope, log a fix item for it.

**R1-6 (minor) — `docs:build` was not run.** Commit message, "Local checks".
- PLAN.md §7.1 item 4 lists `docs:build` among the client checks, and the change edits TSDoc that
  the docs build reads: `TmTokens.semantic.formField.labelLineHeight`, the `TmPivot` class
  description and the `ɵTmPivotWidthInput`/`ɵTmPivotWidthPlan` members.
- Fix: run `docs:build` and list it in the fix commit's checks.

### Responses

R1-1: fixed in fix1. The plan's layout key now takes the user widths as written (`widths()`); the drag
is applied only to what the plan draws, as a separate field of the linked signal's source. Both
`frozen === null` clauses are gone from `ɵtmPivotSameLayout`, so a press, and a release that moves
nothing, leave the held widths as they were; a drag that writes a width still re-plans, as before.
- New tests: `tm-pivot.spec` "keeps every measure's width when a later result widens one…" now
  presses and releases Debit's handle after the widening refresh (both widths and the user widths
  unchanged), then drags it 40 px (the user width and Debit's columns take it). With the source
  back on `effectiveWidths()`, it fails. `pivot-widths.spec`'s same-layout case asserts a
  frozen/unfrozen pair with equal user widths holds, both ways round.

R1-2: fixed in fix1, under the coordinator's ruling. `slotCount` is out of `ɵtmPivotSameLayout`.
Held widths are per measure, and every column group draws each measure at that one width, so
there's no per-slot width to match: each surviving measure (by index, with the measure count
unchanged) keeps its held width over more groups or fewer, and a new group takes the same widths.
With more groups the held widths stay and the pivot scrolls sideways; with fewer, the extra slack
only widens. A change in the measure count is still a new layout, because the fits and the user
widths are indexed by measure. The pivot entry stays at 14.38 KB against 14.5.
- New test: `pivot-widths.spec` "keeps every held width when a later result has more column
  groups or fewer…" (5 groups: [124, 158] kept and scrolling, against [112, 130] without held
  widths; 3 groups: [171, 205]).
- Column expand and collapse inside one result: left as it was (it predates this batch), so a
  first result still re-shares the slack across the new column count. One side effect of dropping
  `slotCount`: after a swap, the held widths now carry through an expand or collapse, so they act
  as least widths there too, where before the re-plan started from the fits.

R1-3: fixed in fix1. `available` is now `floor(scroller border-box width − bar)`. The bar is the
probe's box width less its content's (`getBoundingClientRect` on both; the probe gained an empty
child), so it keeps the fraction at a page zoom. Neither number changes when the pivot's own
scrollbar comes, so the `scrollHeight > clientHeight` branch is gone. Rounding down keeps the
columns inside the room a fractional scrollbar leaves.
- The unit test "leaves a classic scrollbar's width free…" now stubs a 13.64 px bar (110 % zoom),
  then lowers the box until the rows overflow, and asserts the table's width doesn't change. With
  the old branch, the table widens (985 to 997 px).

R1-4: fixed in fix1. `pivot-rtl.spec` now runs with classic scrollbars
(`ignoreDefaultArgs: ['--hide-scrollbars']`, as in `search-geometry`), in en and ar.
- The existing "opens scrolled to its start" now runs with a real horizontal scrollbar.
- New test "in a tile, a vertical scrollbar that comes…", at 600 px (scrolling sideways) and
  1440 px (with slack). It opens the seeded pivot as the only widget of a full-width dashboard,
  checks that no vertical scrollbar shows yet, and expands rows until one does. Then each column's
  offset from the inline start and its width are unchanged, `scrollLeft` is 0, and the slack case
  still fits its box beside the bar.
- The test is in a tile, not on the report page, because a probe showed the stored report page
  grows the pivot with its rows (the details hatch is `flex: 1 0 auto`) and scrolls the band
  instead, so the pivot's own scroller never shows a vertical scrollbar there.

R1-5: fixed in fix1. The placeholder is now `calc(var(--field-label-font-size) *
var(--field-label-line-height) + var(--field-label-gap-sm) + var(--field-height-sm) +
var(--space-3))`, 66.8 px, the bar's height.
- New `report-geometry` test, "the output keeps its box when the bar's code lands". It opens the
  stored pivot's studio, whose preview host draws its own bar, with the bar's file held
  (`holdChunks`, service worker blocked). It measures the room and the output after the run
  settles, then releases the file. The bar is the room's height, and the output's box is
  unchanged.
- Still open: below `sm` the bar is the compact one (an sm button and its summary), shorter than
  this room. A narrow viewport would still move the output; the room has no breakpoint today.

R1-6: fixed in fix1. `docs:build` passes (96 components).

Local checks on fix1:
- lint, typecheck and tokens:check pass.
- Unit suites pass: pivot 96, reports 217, tokens 43.
- build passes. size:check passes: `@tellma/core-ui/pivot` 14.38 / 14.5, `@tellma/core/reports`
  20.29 / 20.3, details 29.24 / 29.25.
- api:check passes with no report change, and docs:build passes.
- Acme Release build has no warnings: initialJs 245.30, searchRoute 120.84, detailsRoute 92.54,
  corePrimaryFirstFrame 56.54.
- E2E, `pivot-rtl`, `pivot-geometry` and `report-geometry` on chromium and chromium-ar with
  `--repeat-each 3 --retries 0`:
  - Parallel: 58 of 60. The two failures were existing `report-geometry` tests (the first-load
    skeleton in chromium, the reload flow in chromium-ar). In both the report page never drew its
    host, the service-worker stall family again; one shows an unanswered worker fetch.
  - Serial (`--workers 1`): 60 of 60.

Integration: PC-F146 is dropped from the batch for budget and goes back to todo. With PC-FB13 merged,
`/details` measured 29,964 B against its 29,952 B ceiling, and the bar's binding cost 13 B. The
binding, its unit test and the `details-feedback` change are reverted to platform-core's versions.
Edit's and Refresh's page actions now return their outcome from `async` functions rather than
`Promise.resolve`, which saves 3 B and behaves the same, because the registry awaits each invoke
inside its try.
