# PC-FB06: Held-tile stale mark, tabs stand-in width, studio warm-launch test, chip Backspace, placeholder contrast

## Implementer notes

PC-FB06 is a fix batch of five items (D-517): PC-F209, PC-F213, PC-F215, PC-F201 and PC-F208. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All five are in commit 1
on `pc/PC-FB06`, and none was dropped. PC-F215 fixes two of the four things its test found and
leaves two as known gaps the test names (deviation 5).

### What was built

**PC-F209: a held tile keeps its stale mark** (core dashboards, `tm-dashboard-context.ts`,
`tm-dashboard-tile.ts`)

- `TmHeldTile` gains `readonly stale?: boolean`. `ɵTmReportTileCommands.held()` still returns the
  held shape without `endedAt` and now without `stale`, because the tile stamps both.
- `TmDashboardTile.ɵheld()` adds `stale: true` when the tile's numbers are stale.
- The tile keeps `#staleAt`: the `executedAt` of the stale numbers a held tile handed over. The
  constructor's seed sets it from `held.stale` (`held.result.executedAt`, else `null`).
- In `#report`, a result whose `executedAt` equals `#staleAt` keeps the stale mark. Any other result
  clears both the mark and `#staleAt`, and so does a clearing refresh.
  - So a body that shows the held numbers again marks them stale.
  - A run that fails over them keeps the mark, as before.
  - A success clears it.
- Test, in `tm-dashboard-page.spec.ts`: "keeps the stale mark on held numbers through edit mode and
  back, and through a return, until a run over them succeeds". The scheduled-runs rig the existing
  stale test used is now a shared `scheduled()` helper. The test checks four things:
  - Both scheduled runs fail.
  - The page goes to edit mode and back; both tiles stay marked, with no new calls.
  - The page goes to another dashboard and back; memory holds `stale: true` and both tiles are still
    marked.
  - The next minute's run keeps the mark while it loads, and its success clears it.
- Against the reverted tile, the test failed at the edit-mode step ("expected +0 to be 2"). Restored,
  the spec passed 27 of 27.
- `client/api/core.dashboards.api.md` approved; its only change is the new `stale?` line.

**PC-F213: the tabs' menu stand-in has the menu button's width** (core search,
`tm-search-host.ts`, `tm-search-tabs-menu.ts`, `styles/tm-search.css`)

- The `@placeholder` (an empty span of the control's height) is gone. Beside the `@defer` block
  there is now a stand-in, `.tm-search-tabs-menu-standin`: an inert `tmButton` ghost button holding
  every tab's label in one grid cell, with only the current label painted, and an `::after` box the
  chevron icon's size.
  - The stand-in is the same button as the menu's trigger, so it is as wide as the widest label.
  - It follows the segmented control's stand-in pattern: the block inserts the control before its
    first update, so the stand-in sits beside the block rather than in `@placeholder`.
- `tm-search-tabs-menu` binds `data-tabs` once its inputs are set, and hides itself until then
  (`:host(:not([data-tabs]))`). The global rule
  `tm-search-tabs-menu[data-tabs] ~ .tm-search-tabs-menu-standin { display: none }` swaps the two
  in one frame.
- The stand-in's geometry lives in the global `tm-search.css`, next to the segmented stand-in's, so
  the route's code does not carry it.
- Tests:
  - Unit, `tm-search-host.spec.ts`: "inserts the tabs' menu button out of layout beside a stand-in
    that alone gives its wrapper its box, the same button". The unit runner loads no global styles,
    so it asserts structure only, not widths.
  - Warm launch, `warm-launch.spec.ts`: "the reports page, its tabs a menu button, draws its rows in
    place of its skeleton with no shift", at a 700 px viewport.
- Against the dist built before the fix, the warm-launch test failed on chromium: the title row's
  end slot moved, 580 px to 437 px wide. It passed on chromium-ar, where the move is not reported.
  Rebuilt, it passed on both.

**PC-F215: the report studio's warm launch** (Acme E2E `warm-launch.spec.ts`; core
`tm-report-studio.ts`; core-ui `tm-switch.css`)

- New describe, "warm launch, the report studio". Each case saves its own report, warms the studio
  once, then opens it warm with every server request held, releases, and records shifts until
  `studioSettled`:
  - the edit studio of a pivot it saves (and deletes after);
  - the create studio over `acme.Customer`.
- A third test pins the stored pivot studio's title row as a known gap, with `test.fail`, in the
  same way the stored pivot page's title row is already pinned.
- The test found four things (frame-by-frame probe and shift logs; the probe was scratch and is not
  committed):
  1. **The studio grew with its preview.** The details band grows a hatch to its content, so
     `tm-report-studio`'s `block-size: 100%` resolved to the content's height. The split went from
     577 px to 928 px to 1473 px as the preview's table landed, the splitter's grip moved down, and
     the band scrolled the whole studio, not its columns.
     - Fixed: `contain: size` on the studio's host. The studio now takes the band's height and never
       its content's, so the columns and the preview scroll on their own, as their
       `overflow: auto` intends.
  2. **The Auto-preview switch's knob slid into place on first draw.** It moved 12 px over 150 ms
     (a layout shift). The switch inside the deferred preview is styled once before its checked
     class binds.
     - Fixed in `tm-switch.css`: the knob's travel and the track's fade now apply only under
       `:host(:hover)` or `:host(:focus-within)`, inside
       `@media (prefers-reduced-motion: no-preference)`. A user's toggle still animates; a switch
       that draws in its state, or is set while the user is elsewhere, does not. The old
       reduced-motion block is gone, because the motion now exists only under `no-preference`.
  3. **The title row moves as the record lands, and its actions change as the checks land.** This
     is not fixed; it is pinned (deviation 5).
     - The title placeholder (224×8) is replaced by the title and the crumb.
     - The loading-state actions are replaced by Save and Cancel.
     - The deferred checks then add Preview and Share, which pushes Save and Cancel along.
  4. **The problems row arrives with the checks.** This is not fixed; it is left out by a filter
     (deviation 5).
     - On a new report the checks find a problem (the definition is empty). The top row then
       appears above the split and moves the split down by 28 px (CLS 0.06).
     - This happens only when the checks land after the studio's first frame: 3 runs of 3 on
       chromium, 1 of 3 on chromium-ar.
- `studioSettled` accepts the preview's first hint (`.tm-studio-preview__empty`) as settled, since a
  new report has no report host.

**PC-F201: Backspace in the chip input is no longer cancelled** (showcase `chip-story.ts`; core-ui
`tm-chip-set.examples.ts`)

- `(keydown.backspace)="input.value === '' ? chips.focusLast() : null"`. The handler never
  evaluates to `false`, so Angular never calls `preventDefault`.
- The library's own example had the same `&&` handler (`tm-chip-set.examples.ts`, the
  `agentInput` example). It is fixed the same way, and the docs data was regenerated (`docs:build`;
  it is gitignored).
- Test, `client/e2e/specs/chip.spec.ts`, renamed "hands focus to the input past the end, Backspace
  edits its text, and Backspace in the empty input comes back". It types "Ad", then:
  - Backspace leaves "A", focused;
  - Backspace leaves "", focused;
  - Backspace then focuses the last chip.

**PC-F208: placeholder text reads at AA** (core-ui tokens, `presets/tellma-default.ts`,
`contract/tokens.ts`; Identity `wwwroot/css/tokens.css`; core-testing `tm-axe.ts`)

- `field.placeholder` is now `{text.muted}` in both schemes, where it was grey-400 and
  darkNeutral-400.
  - Light: 5.1:1 on the field and 4.9:1 on the filled field.
  - Dark: 5.3:1 and 4.9:1.
  - grey-400 stays for icons (3:1 suffices) and for disabled text (exempt).
- The contract's `placeholder` member has TSDoc.
- The Identity copy was regenerated by `identity:copy-assets`; `tokens:check` is clean.
- New test, `tokens.spec.ts`: "reads placeholder text at 4.5:1 or more on the field and the filled
  field, in both schemes". It resolves the emitted `--field-placeholder` against `--field-bg` and
  `--field-bg-filled`.
- The axe carve-out is gone. `tm-axe.ts` excluded `.tm-select__value--placeholder` on the grounds
  that the grey-400 placeholder was a deliberate de-emphasis. With the token at AA, every scan now
  includes it, and `ScanRequest.exclude` is removed.

### Deviations

1. **`TmHeldTile` gains `stale`.** Spec 0035 §11.4's held shape has no such member. It is optional,
   so stored or older held tiles read as fresh.
2. **The placeholder token is `text.muted`, not a new grey step.** The preset put the placeholder on
   grey-400 as a deliberate de-emphasis. The muted text token already clears AA on both field fills
   in both schemes, so the placeholder now reads in the muted ink, a step lighter than the hint's
   `text.secondary`.
3. **The axe helper scans select placeholders.** The carve-out was a recorded decision in the
   helper's comment, and its reason no longer holds.
4. **The chip-set library example is fixed too,** beyond PC-F201's row, which names only the
   showcase story. It is the same defect in a file that ships in the docs.
5. **PC-F215 leaves two of its findings as known gaps.**
   - The title row (finding 3) is pinned with `test.fail`, as the stored pivot page's is.
   - The problems row (finding 4) cannot be pinned, because it shows on only some runs. The body
     test leaves out the split's first top-down move instead (`withoutProblemsRow`), and its comment
     says why.
   - Fixing either needs a decision. Finding 3 would need the details header to render the studio's
     actions before the record and the checks. Finding 4 conflicts with spec 0034 §12.2's top row,
     which shows only for content, and the checks loading when idle. **Needs Ahmad.**
6. **`tm-switch` animates only under the user's pointer or focus.** This is a component-library
   behaviour change outside the studio. A switch flipped programmatically, such as a form reset or
   a bound value arriving, now jumps rather than slides.

### Open risks

- `contain: size` on the studio makes the band's height the studio's height.
  - Below md, a short viewport scrolls the panel's columns and the preview inside the studio. The
    band no longer scrolls them.
  - A future studio region that relies on the studio growing (none today) would be clipped.
- The hover/focus gate on the switch's transition depends on `:hover` landing before the click's
  state change. That holds for mouse and for touch, where a tap sets hover and focuses the input.
  The showcase's motion spec (`additions-motion.spec.ts`), which clicks the switch and expects the
  knob's transition, was run and passes (see Tests).
- The tabs-menu stand-in duplicates the trigger's geometry: a ghost `tmButton`, labels in one grid
  cell, and the chevron at `--icon-size`. A change to `tm-search-tabs-menu`'s trigger must be
  mirrored in `tm-search.css`, as the segmented stand-in's header comment already says for
  tm-segmented.
- Removing the axe carve-out can surface select placeholders in specs that were not run here (the
  ones not listed under Tests). They should pass at the new contrast, but CI is the first full run.

### What reviewers should examine hardest

- `TmDashboardTile.#report` and the seed effect: whether any path shows the held numbers again
  without `#staleAt` set. Check in particular a held tile whose re-run (`rerun`) lands the same
  `executedAt`, and a clearing refresh between a return and the next run.
- `.tm-search-tabs-menu-standin`'s width against the real trigger at sm..md, in both directions, and
  for a tab label longer than the current one. The warm-launch test checks only the reports page's
  three tabs.
- `contain: size` on `tm-report-studio`, at narrow widths (one pane at a time) and with the
  read-only notice row.
- The switch's CSS: the transition is now absent until hover or focus. Check that forced-colors and
  disabled states are unaffected, and that nothing else relied on the transition being always on.
- `withoutProblemsRow` and `inHeader` in `warm-launch.spec.ts`: that they leave out only what the
  comments say, and nothing in the panel or the preview.

### Tests run locally

- `ng test core`: `tm-dashboard-page.spec.ts` 27/27 (and the mutation run above),
  `tm-search-host.spec.ts` 133/133, `tm-report-studio.spec.ts` passed.
- `ng test core-ui-tokens` 43/43; `ng test core-ui` `tm-switch.spec.ts` passed.
- `pnpm run lint`, `typecheck`, `typecheck:emitted`: clean.
- `pnpm run build` and `size:check`: ok. Measured sizes:
  - @tellma/core: 58.05 of 58.1, and the cap 57.95 of 58;
  - ./search: 30.25 of 30.5;
  - the tm-search-tabs-menu chunk: 1.02 of 1.5;
  - ./dashboards: 12.86 of 13.
- Acme unit tests (`ng test`, Acme client): 41/41 in 9 files.
- Acme Release build, budgets all within:
  - initialJs 244.71 (245);
  - searchRoute 117.88 (118);
  - detailsRoute 92.48 (92.5);
  - corePrimaryFirstFrame 56.49 (56.5).
- `tokens:build-css`, `identity:copy-assets`, `tokens:check`, `docs:build`: ok.
- `api:check`, then `api:approve`: one golden line.
- Acme E2E `lint` (prettier check) and `typecheck`: clean.
- Acme E2E, each project on its own with `--repeat-each 3`:
  - `warm-launch.spec.ts`, the menu-width test and the three studio tests:
    - chromium-ar: 12/12.
    - chromium: 12/12 on a second run. The first run lost one test in `signInAs` to an EPERM on the
      state file's rename (Windows file locking between workers); it was not a shift.
  - `search-geometry.spec.ts`, the tabs-form tests: 12/12 on each project.
  - `search-axe.spec.ts`, `report-axe.spec.ts` and `dashboard-axe.spec.ts`, which now scan select
    placeholders:
    - chromium-ar: 90/90.
    - chromium: 87/90 on the first run and 47/48 on a rerun of the dashboard and search specs.
    - Every chromium loss was environmental, not axe: two home loads stalled on a service-worker
      chunk request; two sign-ins hit the EPERM above; one clean-up got a 401. Each of those tests
      passed in its other repeats.
- Showcase E2E, chromium (`scripts/e2e.mjs`): `chip.spec.ts`, `switch.spec.ts`,
  `additions-motion.spec.ts` and `select.spec.ts`, 133/133. These include "the switch knob's travel
  runs without the preference", which clicks the switch.
- Not run: the other Acme axe specs, which reach select placeholders only through the shared
  helper; the full suites.

## Review 1

Reviewed commit 8282f4b9 by reading the diff, the five LEDGER rows, D-517, D-519, D-520 and D-524,
spec 0035 §8.5 and §11.4, spec 0034 §12.1, §12.2, §12.7 and §15, spec 0030 §3.2, spec 0023 §2.2 and
§4.3, spec 0010's chip-set keyboard table, PLAN.md §6-§7, the involved WATCHLIST sections, and the
product code the changes touch (`TmDashboardTile`, `TmReportWidget`, the page's swap and
`#remember`, the editor's `ɵheld`, `tm-search-host`, `tm-search-tabs-menu`, `tm-button.css`,
`tm-details-frame`'s band and hatch, `TmReportStudio`, `TmStudioChecks`, `TmStudioPreview`,
`tm-switch.css`, `tm-select.css`, the preset). Nothing was built or run (D-424). The only CI run of
pc/PC-FB06 (49662790593) was skipped, so there is no CI evidence for this commit yet.

Confirmed and not raised:
- **PC-F209, every path.** `executedAt` is the request's own `Now` (spec 0033), so a rerun never
  lands the held time again, and only the handed-over numbers match `#staleAt`. The seed effect
  runs before the body can report: the body is created in the tile's template, and its first
  report is `loading` with no time. A run over the handed numbers reports their time while it
  loads (kept stale), a failure reports no time (third branch, kept), and a success or a clearing
  refresh clears both. A body whose `held` was dropped for changed arguments never shows the
  handed time, so the leftover `#staleAt` is inert. `ɵheld` writes `stale` only while the mark
  shows, so the editor swap, the way back and `#remember` all carry it. The new test fails at the
  edit step against the old tile and covers the return through page memory.
- **PC-F213, geometry.** The stand-in is the trigger's own markup: the same `tmButton` ghost at the
  same resolved size, the labels in one `inline-grid` cell, and an `::after` flex item of
  `--icon-size`, which `.tm-button` sets and which `tm-icon` reads, with the same `flex: none` and
  gap. The host binds `data-tabs` in the same pass that renders the labels, so the swap happens
  in one frame. The `.tm-search-host__segmented-placeholder` rules that lost their `:has()` now
  have only the segmented use. The stand-in is `inert` and hidden by `display: none` once the menu
  lands, so it is out of the accessibility tree and out of axe's reach.
- **PC-F215, `contain: size`.** The band is a size container, `.tm-details__hatch` flexes to it
  and the studio is `flex: 1 0 auto` with `block-size: 100%`. With size containment the studio adds
  no content height, so the hatch is the band's height and the studio resolves to it. Its inline
  size is the stretched cross size as before. Size containment does not clip, and `#addTo` and the
  other popups are in the top layer. This is the layout the columns' own `overflow: auto` was
  written for. `studioSettled` accepts `.tm-studio-preview__empty` only where it lasts: the edit
  studio calls `state.refresh()` on setup, so its preview is a host from the record's first
  frame.
- **PC-F201.** `focusLast()` returns `void`, so the new handler never yields `false` and never
  cancels the key. The e2e types two characters and deletes them before the empty-input step, so
  it fails against the `&&` form.
- **PC-F208, contrast and the axe carve-out.** `#5E7076` on white is 5.18:1. Even on the disabled
  fill (grey-50) it is 4.6:1, so a disabled select's placeholder passes too. The dark value
  resolves at the dark scope, which redeclares `--field-placeholder`. `tm-select` is the only
  component that draws placeholder text as an element (`tm-input` and the expression editor use
  native `::placeholder`), and its trigger always paints `--field-bg` or `--field-bg-filled`,
  which the new token test checks in both schemes. `axe.run(document, …)` is equivalent to the
  old whole-document context. No other carve-out names the placeholder.
- **Budgets.** No ceiling, `budgetNotes` entry or size configuration changed. The reported
  measures are within the ceilings Ahmad holds: initialJs 244.71 of 245, corePrimaryFirstFrame
  56.49 of 56.5, detailsRoute 92.48 of 92.5, and the core primary 58.05 of 58.1 (D-519).
- **AGENTS.md and PLAN §7.1 item 5.** New declarations carry TSDoc. Inline comments cite specs
  only, with no PC ids, decision ids or `plans/` paths. Test names cite nothing.

The six deviations, judged:
1. **`TmHeldTile.stale`:** justified. It is optional, the memory lives in page state, and spec
   §11.4's `held` shape already differs (`args`, `rerun`). **For Ahmad:** add `stale?` to §11.4's
   held shape (docs/ is his).
2. **The placeholder on `text.muted`:** justified, and verified above. The spec fixes no value.
3. **The axe carve-out removed:** justified and safe, as above.
4. **The library example fixed:** justified. One correction to the notes: the example's old
   handler was not the `&&` form but an unconditional `chips.focusLast()`. It moved focus to the
   last chip on every Backspace, text or not. The new handler fixes that too.
5. **PC-F215's two gaps:** acceptable as known gaps, with R1-1 and R1-2. The notes say the problems
   row "conflicts with spec 0034 §12.2's top row, which shows only for content". §12.2 lists the
   row's content but does not say an empty row is hidden. The template's `@if` decides that
   (`tm-report-studio.ts:109`). So reserving the row at `md` and up is open to Ahmad. The spec does
   not forbid it.
6. **`tm-switch` animates only under hover or focus:** spec 0023 §2.2 lists the knob's motion
   without asking for it on every change, so it conforms. A narrower fix exists (R1-3).

### Findings

**Minor**

- **R1-1. The problems-row filter applies to the edit studio too, and drops any first move of the
  split's top while its bottom stays**
  (`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/warm-launch.spec.ts:717-722`, `:764-777`).
  - **Cause.** `withoutProblemsRow` runs for both studios. Its test is geometric only: the first
    shift where `tm-report-studio__split`'s top moves down and its bottom stays. With
    `contain: size` and the studio at 100% of the band, anything that grows above the body (a
    taller header row, a band, a strip that takes space) moves the split in exactly that way.
  - **Scenario.** A later change makes the studio's header row taller as the record lands. Its
    sources are dropped by `inHeader`, and the split's move is dropped by `withoutProblemsRow`, so
    the body tests stay green. The title-row pin is already `test.fail`, so it cannot report the
    change either. The stored pivot's valid definition has no problems, so the edit studio never
    needs the filter.
  - **Suggested fix.** Apply the filter to the create studio only. There, drop the move only when
    `.tm-report-studio__top` is present once settled, and only when the split moved by that row's
    block size plus the studio's gap (±1 px).
- **R1-2. The studio title-row pin hides a shift that can be fixed here, behind one that D-524
  holds** (`warm-launch.spec.ts:731-743`;
  `client/projects/core/tellma-core/report-studio/src/tm-studio-checks.ts:904-944`).
  - **Cause.** The pin covers three moves. The title replacing its placeholder is D-524's question
    (a, b or c). Loading-state actions giving way to Save and Cancel happens as the record lands,
    in the same frame. But Preview and Share arrive later: they are registered by `TmStudioChecks`,
    which loads on idle, and they push Save and Cancel along in a second move. None of D-524's
    options covers that second move. Even option (c), an end slot that does not follow the title's
    width, still moves when two actions join it after the record.
  - **Suggested fix.** Register `studio.preview` and `studio.share` from `TmReportStudio`, in the
    studio's own lazy chunk, so they arrive with the record. Preview's `enabled` reads only
    `state.root()`. Share's reads only permissions and `details`. The checks then only wire
    Preview's `invoke` to their `#run`, through the state. The remaining move is then D-524's
    alone. Otherwise, add the actions' arrival to D-524's question so a ruling on (a)-(c) does not
    leave it pinned unnoticed.
- **R1-3. The switch's hover/focus gate is broader than the defect, and misses one case of it**
  (`client/projects/core/tellma-core-ui/switch/tm-switch.css:83-100`).
  - **Cause.** The defect is one transition: a deferred block paints the switch before its first
    update binds `tm-switch--checked`. The gate instead turns the motion off for every change the
    user does not make under the pointer or with focus. That covers a form reset, a bound value
    arriving and a server revert, library-wide (deviation 6).
  - **Missed case.** A pointer resting over the spot where a switch draws, which is not input for
    the Layout Instability API, turns the transition back on for the first draw, and the 12 px
    slide is a shift again. The warm-launch test moves no pointer, so it cannot see this.
  - **Suggested fix (either).** Add a host class, such as `tm-switch--settled`, in an
    `afterNextRender` from the constructor, and put the transitions under it. The first bound
    state then never animates, and every later change does, as before. Or move the knob by
    `transform` (a logical sign variable for RTL): transform changes are not layout shifts.
- **R1-4. Several existing tests of the changed code were not run** (PLAN §7.1 item 4).
  - **Dashboards.** `TmDashboardTile.#report` changed the stale logic for every tile. Its existing
    specs `tm-dashboard-grid.spec.ts` (seven stale cases), `tm-dashboard-editor.spec.ts`,
    `tm-dashboard-scheduler.spec.ts` and `tm-home.spec.ts` are not in the commit's list. Only
    `tm-dashboard-page.spec.ts` ran.
  - **Studio and switch.** `contain: size` and the switch change reach the studio's e2e specs:
    `studio-overlay` (it clicks the Auto-preview switch), `studio-keyboard`, `report-journeys`,
    `report-rtl-widths` (the studio at four widths) and `expression-editor-geometry`. They also
    reach the Acme switch users: `my-settings`, `search-page` and `users`. None of these ran.
  - **Scenario.** A regression in any of them shows first at the integrate CI run, because the
    branch run was skipped.
  - **Suggested fix.** Run the four dashboards unit specs and the listed Acme specs on Chromium
    (en and ar) before integration, and add them to the commit's test list.

Housekeeping (not a finding): the slot holds two untracked files outside the commit,
`distributions/acme/test/Tellma.Distro.Acme.E2E/zz-reuse.config.ts` and `zz-run.sh`. Remove them
before integrating so a broad `git add` cannot take them.

### Responses

R1-1: fixed in fix1. The body test applies `withoutProblemsRow` to the create studio only. The filter
now also takes the problems row's move, measured once the studio settles: the row's block size plus
the studio's row gap, or `null` when the settled studio has no `.tm-report-studio__top`. It drops a
split move only when that row is present and the split's top moved by that amount (±1 px) while its
bottom stayed. `warmStudio` returns `{ shifts, problemsRow }` (`WarmStudio`). The edit studio's body
test now sees every split move.

R1-2: not changed; the budget does not allow it.
- I moved only Preview's registration and its `refresh-cw` glyph from `TmStudioChecks` into
  `TmReportStudio`, as a measurement. `@tellma/core/report-studio` then measured 11.66 KB against
  its 11.5 KB ceiling (11.45 before). The checks chunk went from 8.64 to 8.49.
- Share would add `#granted`, the scoped registration and `TmEntityActions`'s dialog on top of
  that. I reverted the move.
- **For the orchestrator and Ahmad:** the actions' late arrival belongs with D-524's question. The
  studio's Preview and Share join the end slot when the checks load on idle, which moves Save and
  Cancel. That happens after the record lands, so none of D-524's options (a)-(c) removes it on its
  own. Fixing it means raising the report studio entry's ceiling (by about 0.2 KB for Preview alone,
  more with Share), or giving the actions an order that puts them before Save and Cancel, so that
  they appear without moving them. The pin's comment already names both moves.

R1-3: fixed in fix1, with the transform-based knob.
- I tried the settled class first: `afterNextRender` from `ngOnInit`, with an `earlyRead` that
  resolves the first state's style before the `write` adds `tm-switch--settled`. It worked, but
  `@tellma/core-ui/switch` measured 2.92 KB against its 2.88 KB ceiling.
- The knob now stays at the track's start edge in layout. `:host(.tm-switch--checked)` moves it
  with `transform: translateX(calc(var(--switch-track-width) - var(--switch-track-height)))`, with
  the negated distance under `:dir(rtl)`, and the transition is on `transform`.
  - A transform moves no layout, so a deferred switch whose state binds late slides into place
    without a layout shift.
  - Every change slides again, programmatic ones included, so the hover/focus gate and deviation 6
    are gone.
  - The original reduced-motion block is back.
  - `@tellma/core-ui/switch` measures 2.80 of 2.88.
- The knob still visibly slides on such a switch's first draw, a 150 ms cosmetic motion that is
  not a shift. The settled class would have removed it, at the budget cost above.
- New unit test: "carries its knob to the end edge by a transform, which moves no layout". The
  knob's `offsetLeft` stays put and its drawn box moves 12 px (28 − 16). Against the inset-based
  CSS, `offsetLeft` moves and the test fails.
- Showcase E2E chromium, `switch.spec.ts`, `additions-motion.spec.ts` and
  `additions-forced-colors.spec.ts`: 90/90. These include "the knob sits at the inline end when on,
  in both directions" and "the switch knob's travel runs without the preference".

R1-4: run; nothing to fix in the product.
- Unit tests, `ng test core`: the dashboards specs `tm-dashboard-grid`, `tm-dashboard-editor`,
  `tm-dashboard-scheduler`, `tm-home` and `tm-dashboard-page`, 115/115 in 5 files.
- Acme E2E, `--repeat-each 2 --retries 0`, over studio-overlay, studio-keyboard, report-journeys,
  report-rtl-widths, expression-editor-geometry, my-settings, search-page and users:
  - chromium-ar: 69 passed, 2 skipped by the specs, 1 failed.
  - chromium, first run: 57 passed, 10 skipped, 5 failed.
  - chromium, second run: 60 passed, 10 skipped, 4 failed.
- None of the failures is the change's:
  - **studio-overlay and search-page (chromium).** In the full parallel run, the studio-overlay
    test's first expectation (`tm-studio-checks` attached within 5 s) and search-page's first read
    (busy past 5 s) time out on a cold page. Each passed 2/2 alone. The same run against the
    pre-batch Acme dist (built at 4827c29c, the same server) failed the same way: studio-overlay
    2/2, search-page 1/2. studio-overlay is skipped on chromium-ar, and search-page passed there.
  - **users "the expiring auditor … @nightly"** failed 1 of 2 on each project. Its two repeats run
    at once against the same seeded auditor's membership, so one overwrites the other's. The
    serial describe then skips the service-account tests after it.
  - **report-journeys "a pivot is built by dragging …"** missed the drop target once in four runs
    under the full parallel load, and passed 4/4 alone. The drag viewport is 1200 px tall, and
    `contain: size` does not move the term lists, which lay out from the column's top as before.
- The warm-launch menu-width and studio tests: 12/12 on chromium and on chromium-ar, each
  `--repeat-each 3`.

Housekeeping: `zz-reuse.config.ts` and `zz-run.sh` are deleted with `rm`.

Checks rerun for fix1:
- client lint, typecheck and typecheck:emitted: clean.
- build and size:check: ok. `@tellma/core-ui/switch` 2.80 of 2.88; report-studio unchanged at
  11.45 of 11.5.
- api:check: no drift.
- `ng test core-ui` `tm-switch.spec.ts`: 9/9.
- Acme unit tests: 41/41.
- Acme E2E lint and typecheck: clean.
- Acme Release build, budgets within: initialJs 244.71 of 245, searchRoute 117.88 of 118,
  detailsRoute 92.48 of 92.5, corePrimaryFirstFrame 56.49 of 56.5.
