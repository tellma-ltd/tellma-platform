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
