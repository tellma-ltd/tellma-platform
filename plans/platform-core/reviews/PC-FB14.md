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
