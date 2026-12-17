# PC-FB03: Warm-launch skeleton, light-theme contrast, select focus, header overflow

## Implementer notes

PC-FB03 is a fix batch of five items (D-517): PC-F195, PC-F196, PC-F180, PC-F198 and PC-F199. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row, the pin PC-205 left for it and the
brief. All five are fixed in commit 1 on `pc/PC-FB03`; none was dropped. Every pin the batch covers
(three `test.fail` contrast pins, the warm-launch skeleton pin and the 390 px title-row pin) is
removed, and the step now asserts the fixed behaviour.

### What was built

**PC-F198: `tm-select` keeps focus on the trigger after a pointer pick** (core-ui,
`client/projects/core/tellma-core-ui/select/tm-select.ts`)

- The panel `div` cancels `mousedown` (`$event.preventDefault()`), so a press inside the panel never
  moves focus off the trigger. That is the activedescendant model the component already documents
  ("Focus never leaves the trigger"); a pointer pick now leaves focus where a keyboard pick does.
- `commitFromListbox()` also hands focus back to the trigger, before it closes the panel, when the
  focus is inside the panel at commit (a pick made through a path that did focus a row, such as an
  assistive technology's synthetic click). Either mechanism alone restores the focus in the unit
  tests; both are kept because they cover different routes.
- The same-value re-pick that closed "a frame later" (the item's second symptom) closes at once now:
  the late close came from the focus loss, not from the commit path.
- Unit tests (`tm-select.spec.ts`, real pointer events through `vitest/browser`'s `userEvent`):
  - a pointer pick commits, closes and leaves focus on the trigger;
  - a pointer re-pick of the held value closes at once (`aria-expanded` is `false` right after the
    click) and leaves focus on the trigger;
  - a press inside the panel is default-prevented.
  All three fail without the fix.
- E2E: `dashboard-journeys` "Sales overview made in the editor…" now also asserts that the widget
  dialog's binding select holds focus after each pick; its old comment described the bug.

**PC-F199: the page header's title row fits 390 px** (core-ui,
`client/projects/core/tellma-core-ui/page-header/tm-page-header.css`)

- `.tm-page-header__title-row` wraps (`flex-wrap: wrap`). When the extras and the end slot cannot
  share the line with the title, the end slot moves to a line of its own inside the row's box, then
  the extras; nothing overflows the row and `main` never scrolls sideways.
- The `h1` is `flex: 10000 1 0` with `max-inline-size: max-content`. A zero basis means the title's
  length never forces a wrap; it takes the room its line leaves, up to its own width. The large
  grow factor lets it reach that width before the end slot (`flex: 1 0 auto`, unchanged) grows into
  the rest, which keeps the search page's field filling a phone's row.
- `.tm-page-header__extra` may shrink (`flex: 0 1 auto`, `min-inline-size: 0`) and wraps its own
  badges, for a line too narrow for the extras alone.
- The TSDoc of `TmPageHeader` (row 1) now says the title gives way first and that the row wraps its
  end slot rather than overflow. The API golden is unchanged (see Checks).
- Unit tests (`tm-page-header.spec.ts`, a tight host with a crumb, a long title, a 150 px extra and
  two 100 px end buttons):
  - at 320 px, the end slot wraps onto its own line, every part stays inside the row and the title
    keeps a width;
  - at 560 px, the row stays on one line and the title ellipsizes first.
  Both fail with the old CSS.
- E2E: `dashboard-widths` "at 390 px: the editor's title row…" has its `test.fail` removed and now
  also asserts that the title keeps a width.

**PC-F195: a warm dashboard draws its body's skeleton with the title row** (core,
`client/projects/core/tellma-core/dashboards/src/tm-dashboard-page.ts`)

- While `ready()` is false (the record and the arguments are not read yet), the page draws one
  `tm-skeleton` block (24rem) in the grid's band and centred column, inset as the grid insets its
  tiles. It is in the same template as the rest of the body, so it renders in the change detection
  pass that renders the host's title row. Edit mode and the empty state now sit under `@else`
  branches; their behaviour is unchanged.
- Unit test (`tm-dashboard-page.spec.ts`): with `dashboards/get` held, the page shows exactly one
  skeleton block and no grid; once the read lands, the grid takes its place.
- E2E: `warm-launch` "a dashboard shows its title row … and its body's skeleton in the same frame".
  The in-page `raf` probe that times the title row now also records whether the skeleton is visible
  in that same frame, and the test asserts it for every sample. The `test.fail` pin is removed.

**PC-F180 and PC-F196: muted text at AA, nested dark scopes** (core-ui-tokens)

- `text.muted` (`presets/tellma-default.ts`):
  - light `#5E7076` (was `{grey.400}` #7C8E94): 5.13:1 on white, 4.94 on subtle, 4.63 on sunken
    and on a selected row;
  - dark `#87999F` (was the dark neutral 400 #74888E): 6.08 on the page, 5.30 on a card, 4.54 on
    a hovered row, 4.86 on inverse, 6.19 and 5.37 on the studio's ink-900 and ink-800 panels.
  Grey-400 stays for the field roles (icon, placeholder, disabled text). PC-F196's
  `.tm-report-parameter-bar__summary` is muted text, so the token fix covers it; no component CSS
  changed for it.
- Nested dark scopes (`emit/emit-css.ts`): a custom property resolves its `var()`s where it is
  declared, so a component variable declared only on `:root` (`--badge-neutral-bg:
  var(--surface-sunken)`, `--field-bg`, the focus ring's gap, …) carried its light value into the
  studio's `data-theme="dark"` panel inside a light page. That is why the studio's labels and pills
  failed contrast in the light theme. `schemeDependentVars` finds, as a fixed point over `var()`
  references, every shared variable that reaches a scheme variable, and the dark block now restates
  them, so such a scope resolves them against its own colours. A page whose `<html>` is dark sees
  the same values as before.
- Tests (`tokens.spec.ts`):
  - the dark block restates exactly the shared variables that reach a scheme colour, with root's
    value;
  - secondary and muted text read at 4.5:1 or more on page, subtle, sunken, card and hover, in
    both schemes.
- E2E (Acme): `KNOWN_CONTRAST` and `withoutKnownContrast` are deleted from `support/reports.ts`.
  Every scan in `report-axe`, `dashboard-axe` and `details-axe` now runs every rule unfiltered,
  and the three pinned "known contrast gap" tests are now unpinned assertions:
  - "the report page's muted text reads at AA contrast";
  - "the studio's dark panel reads at AA contrast in either theme";
  - "present mode's parameter summary reads at AA contrast".
  Each runs in both themes (dark is `@nightly`). The E2E README's sentence on the filter is
  rewritten.
- Docs: the tokens README gains "Nested dark scopes" and "Text roles" bullets, and the theming
  paragraph of ARCHITECTURE.md notes that a `data-theme="dark"` scope inside a light page paints
  dark.

### Deviations

1. **Row 1 of the page header wraps** (spec 0023 §7.2). The spec lists row 1's parts and the `h1`'s
   ellipsis but says nothing of wrapping; it says row 2 is `nowrap`. Row 1 now wraps the end slot
   (then the extras) onto a line of its own when they cannot fit beside the title. This is the
   only way to keep every action inside the row at 390 px in both languages. A row that fits is
   unchanged except for one point: the crumb no longer ellipsizes before the title does, because
   the title gives way first, as the component's TSDoc already promised.
2. **The muted text colours are literals**, not brand-ramp references: the ramp has no step between
   grey-400 (too light) and grey-500 (already `text.secondary`) that meets 4.5:1 on the sunken
   surface. The light value sits between those two steps; the dark one between the dark neutral
  400 and 500.
3. **"Studio panels must follow the theme" is read as "the panel's dark scope must paint dark".**
   Spec 0034 §12.2 makes the studio's Fields and Definition panels dark (`data-theme="dark"`,
   `--studio-panel-bg: var(--ink-900)`) in either app theme. The fix keeps that design and makes
   the components inside the panel use dark tokens, instead of turning the panels light in the light
   theme. If Ahmad meant the panels to turn light, that is a spec change (decision for the
   orchestrator).

### Open risks

- **Dark muted on a selected row reads 3.99:1** (#87999F on #203B46); `text.secondary` reads 4.64
  there. The unit test's surface list (page, subtle, sunken, card, hover) leaves out the selected
  row, and so does the axe run unless a selected row shows muted text. The light scheme passes
  there (4.63).
- **Distribution deltas and nested scopes:** a distribution that overrides one of the restated
  component variables under `:root` alone will not reach a nested dark scope. Its delta has to state
  the variable for `[data-theme=dark]` too (written in the tokens README). Acme overrides none of
  them today.
- **The emitted CSS grew** from 31,042 to 38,921 bytes raw (the restated block). No CSS budget
  applies to the tokens file alone; the Acme build's `initialCss` is 9.56 KB gzip of its 40.
- **Seen, not fixed:** `tm-studio-preview.ts` uses `var(--text-primary)`, which no token defines,
  so that text falls back to the inherited colour. It is out of scope here and is worth a fix item.
- **Warm-launch timing on this machine.** The dashboard's warm-launch median misses its 1 s budget
  here in most runs (1.0 to 1.4 s), with this batch's code and equally with the product code at
  `HEAD` (a baseline build, below). The step that misses is the title-row timing, which this
  batch did not change; the skeleton step it now asserts held in every sample that reached it.
  CI is the judge of the timing.

### What reviewers should examine hardest

- The two `tm-select` mechanisms. `preventDefault` on the panel's `mousedown` must not break
  scrolling the panel with its scrollbar, the overlay's outside-click close, or any rich option
  content (a nested input would never take focus; no option renders one today).
- The page-header flex arithmetic (`flex: 10000 1 0` with `max-content`), on every page that uses
  the header: details, search (the field in the end slot below `sm`), reports and dashboards, in
  both directions.
- `schemeDependentVars`: whether restating component variables in the dark block can change any
  dark page's paint (it should not: same declarations, same resolution when `<html>` is dark).
- The muted colours against every surface that shows muted text, especially selected rows in dark.

### Checks

All runs are local, on this slot, on the batch's final code unless noted. The brief both forbids
local e2e and axe runs and asks, under D-515, for each spec whose pin is flipped to run on
`chromium` and `chromium-ar` with `--repeat-each 3`. I followed the explicit D-515 instruction and
ran only the specs this batch touches. The first Acme build failed its budgets against a stale
`tellma-core-tools` output (the levels it read predated the raised ones in `budgets.ts`); `tsc -b`
of that project fixed it, and nothing of that is committed.

| Check | Result |
| --- | --- |
| `pnpm run lint` (eslint, stylelint) | pass |
| `pnpm run typecheck`, `typecheck:emitted` | pass |
| `pnpm run tokens:check` | pass, after `identity:copy-assets` refreshed the Identity server's `tokens.css` copy (committed) |
| `pnpm run build` (client), then `api:check` | pass; no golden changed |
| `size:check` | pass (`@tellma/core-ui/select` 6.14 of 6.5, `page-header` 1.27 of 1.34, the `tm-dashboard-page` chunk 6.80 of 15) |
| Acme Release build | pass: initialJs 244.61 (245), corePrimaryFirstFrame 56.40 (56.5), detailsRoute 92.41 (92.5), searchRoute 117.63 (118), initialCss 9.56 (40). The `tm-dashboard-page` lazy chunk is 134.74 KB gzip against 134.67 at `HEAD` |
| `ng test core-ui` (select, multi-select, popover, page-header, docs examples) | 279 passed |
| `ng test core-ui-tokens` | 42 passed |
| `ng test core` (dashboards, search host, details hatch, launcher, route host, me hub) | 463 of 465 in one run of 17 files; the 2 misses were the first tests of the dashboard page and editor files timing out on "the tiles run" (4 s, a cold chunk). Those two files alone: 57 passed |
| Acme unit tests | 41 passed |
| Acme E2E `lint` (prettier check), `typecheck` | pass |

E2E on Acme (`TELLMA_E2E_SQL=container`, the Release build as the web root), `chromium` and
`chromium-ar`, `--repeat-each 3`:

| Spec, tests | Result |
| --- | --- |
| `dashboard-widths` 390 px title row | 6 passed, and 6 passed again in a second run |
| `report-axe`, `dashboard-axe`, the three new AA-contrast tests, both themes | 36 passed |
| `report-axe`, `dashboard-axe`, `details-axe`, whole files, both themes | 158 passed, 10 failed. No failure is a contrast or any other axe violation: 9 are `details-axe` "a customer whose user may not edit it", which never reaches its scan (its details chunks are not answered, so `landed` times out), and 1 is `report-axe` "the pivot's page…" dark Arabic, whose held run's skeleton did not show in 15 s (it passed 5 of 6) |
| `report-axe` "the pivot's page in each state of its output", both themes, again | 5 of 6 passed; the miss is again dark Arabic at its first step, the loading skeleton, before any scan (2 of its 6 runs in all). This batch changes nothing the report host draws; I did not build a baseline for it |
| `details-axe` "a customer whose user may not edit it", **baseline** (product code at `HEAD`) | 12 failed, the same way: this environment's failure, not the batch's |
| `dashboard-journeys` "Sales overview made in the editor…" (now asserting focus after each pick) | 6 passed |
| `warm-launch` "a dashboard shows its title row…" | 5 of 6 in the first run, then 0 of 6 and 2 of 6; every miss is the timing step (1.0 to 1.6 s) |
| `warm-launch` the same test, **baseline** | 0 of 6, the timing step (0.9 to 1.5 s) |
| `warm-launch` route families and details pages (a control) | 4 passed |

## Review 1

Reviewed commit 2e7bf6ed by reading the diff, the five LEDGER rows, D-517, spec 0035 §12.3 and §17,
0024 §4.4, 0023 §7.2, 0034 §12.2, 0002 §4 and the product code the changes touch. Nothing was built
or run (D-424); where a claim needs a run, the finding says so. The pc/PC-FB03 CI run (48897018671)
was skipped on push, so no CI evidence exists yet.

Confirmed and not raised:
- **Pins.** All five pins are gone: three contrast `test.fail`s, the warm-launch skeleton pin and the
  390 px title-row pin. `KNOWN_CONTRAST` and `withoutKnownContrast` have no callers left. Each
  unpinned step asserts the fixed behaviour:
  - the three contrast tests run axe's `color-contrast` with nothing filtered;
  - warm-launch checks the skeleton in the same rAF sample as the title row;
  - the 390 px test checks that every part stays inside the row and that `main` does not scroll
    sideways.
  The other `test.fail`s in the Acme specs belong to other items.
- **PC-F195.** `ready()` is false until the codec chunk loads and the record is known, so the block
  draws in the same pass as the details frame's title row. On a read error the frame swaps the
  record branch for its error slot and destroys the page, so the skeleton can't outlive a failure.
  Edit, create and the empty state keep their behaviour under the new `@else` branches. 0035 §12.3
  says the band appears when `get` lands, so the band arriving after the block is per spec.
- **PC-F198.** `tm-multi-select` already cancels `mousedown` on the same panel class, so the select
  now matches it. The Acme journey's `binding` locator is the `[role=combobox]` trigger, so
  `toBeFocused()` reads the right element.
- **PC-F180 / PC-F196.** I recomputed the stated contrasts. Light muted reads 5.13 on page, 4.94 on
  subtle, 4.63 on sunken and on `surface.selected`. Dark muted reads 6.08 on page, 5.30 on card,
  4.54 on hover, 4.86 on inverse, and 6.19 and 5.37 on ink-900 and ink-800. All match the notes.
- **0034 §12.2.** The spec says "In both app themes, the dark scope's controls use their dark
  tokens". So keeping the studio panels dark and fixing the tokens inside them is the spec's design,
  not a deviation. The LEDGER row's wording ("the studio panels are dark inside the light theme")
  describes the symptom, not the spec.
- **`schemeDependentVars`.**
  - On a page whose `<html>` is dark, the restated declarations have the same values and resolve
    the same way.
  - A distribution delta in `tm.theme` still wins on `<html>` by layer order, so dark pages are
    unchanged.
  - The only nested `data-theme` scope in the client is the studio's two panels.
  - The loss of a `:root`-only delta inside a nested scope is documented in the tokens README.
- **0023 §7.2.** Row-1 wrapping is a stated deviation and the spec is silent on it. Row 2 stays
  `nowrap`. Flex wrapping follows the inline direction, and `margin-inline-start: auto` keeps a
  wrapped end slot packed at the inline end in both directions. On the search page the title's zero
  basis can't wrap a row the old CSS fitted: a wrap needs the other items to be wider than the row,
  and the old CSS overflowed in that case.

### Findings

**Major**

- **R1-1. The title still collapses to a sliver over a band of widths; only the tested geometry is
  fixed** (`client/projects/core/tellma-core-ui/page-header/tm-page-header.css:97-100`; tests
  `tm-page-header.spec.ts:157`, `dashboard-widths.spec.ts:359`).
  - **Cause.** The `h1` is `flex: 10000 1 0` with `min-inline-size: 0`, so its hypothetical size in
    line breaking is 0. A line keeps the end slot whenever crumb + extras + end + gaps fit, however
    little room that leaves the title. The title then gets the leftover space, which can be 0 to a
    few pixels.
  - **Scenario, the unit test's own fixture.** The `TightHost` row holds:

    | Part | Width |
    | --- | --- |
    | "Centers" crumb with its separator | about 70 px |
    | Badge | 150 px |
    | Two end buttons and their gap | 208 px |
    | Three gaps | 24 px |
    | **Total** | **about 452 px** |

    Between host widths of about 472 and 490 px (an inner width of 452 to 470), nothing wraps and
    the title is 0 to 18 px wide: an ellipsis or nothing.
  - **Real pages.** The dashboard editor and the compact view header meet the same threshold at
    some viewport between 390 and 768 px in each language. In view mode on a phone (crumb, Active
    badge, two icon buttons and More) the title gets only the leftover too.
  - **Why the tests miss it.** PC-F199's first symptom was "the title collapses to 0 px". Both
    tests assert only `width > 0`, and only at 320 px and 390 px, so a 2 px title passes.
  - **Suggested fix.** Give the title a positive basis, so a line wraps the end slot before the
    title drops below a floor: for example `flex: 10000 1 6rem` with `max-inline-size: max-content`.
    The hypothetical size is then min(6rem, the title's width), so a short title never forces a
    wrap.
    - Re-check the search page below `sm`, where the field's 160 px minimum plus the Filters button
      could then wrap. Choose the floor, or a per-page opt-out, with that in mind.
    - Replace the `> 0` assertions with a width sweep in the unit test, about 300 to 600 px in
      10 px steps: the title's width is at least min(floor, its scroll width), and no part leaves
      the row.
    - Settling the exact threshold widths needs a run.

**Minor**

- **R1-2. The "closes at once" test can't detect a one-frame delay**
  (`client/projects/core/tellma-core-ui/select/tm-select.spec.ts:191-192`).
  - The comment says the read happens "in the click's own turn, before any later frame". But
    `await userEvent.click(...)` resolves only after a round trip to the browser provider, and
    several frames can pass in that time. A re-pick that closed one frame late would still read
    `aria-expanded="false"`.
  - The Acme journey's `toHaveCount(0)` polls, so it doesn't pin the timing either.
  - The test still fails on the old code through its focus assertion, so the focus half of PC-F198
    is pinned. The "a frame later" half is not.
  - **Suggested fix.** Either:
    - assert the close synchronously: dispatch a real `mousedown` and `click` on the row with
      `dispatchEvent`, then read the trigger's `aria-expanded` or the panel's presence before any
      `await`; or
    - drop the timing claim from the comment and from the implementer notes.
- **R1-3. The text-role contrast test leaves out the selected surfaces where dark muted fails, but
  the README claims "every surface text sits on"**
  (`client/projects/core/tellma-core-ui-tokens/tokens.spec.ts:447-453`,
  `client/projects/core/tellma-core-ui-tokens/README.md:56-58`).
  - **Measured.** Dark muted `#87999F` reads:

    | Surface | Contrast |
    | --- | --- |
    | `surface.selected` over a card (`#203B46`, the reported case) | 3.99 |
    | `surface.selected` over a hovered row | 3.44 |
    | `selection.bg` (teal-800) | 3.81 |
    | The grid's range highlight over a card | 4.28 |

    Light muted reads 4.49 under the grid's range highlight over white.
  - **Today.** I found no product surface that draws muted text on those fills. The me-hub's
    external glyph on the current link is an icon, so 3:1 applies. The pin and launcher glyphs are
    icons too. So no axe scan fails today.
  - **Risk.** A future muted description on a selected or active row passes this unit test and
    fails only if an axe scan happens to show it.
  - **Suggested fix.**
    - State the limit in the README and in the preset comment: muted text is not for selected or
      highlighted fills, so use `text.secondary` there.
    - Or add `surface.selected`, composited over the card, to the test for `text.secondary`. It
      reads 4.64 there.
  - A muted value that passes on the selected fill would be nearly `text.secondary`, so documenting
    the limit is the practical fix.
- **R1-4. The batch's test list misses several checks that PLAN.md §7.1 item 4 requires for the
  touched packages** (commit message "Tests:" line; the notes' Checks table).
  - **Not listed:** `lint:test`, `docs:build` (the `TmPageHeader` TSDoc changed), and the showcase
    Chromium e2e specs that cover the touched components.
  - **Showcase specs.** `client/e2e/specs/page-header.spec.ts` has the axe floor in both themes and
    directions, and a 390 px crowded-row case. `client/e2e/specs/select.spec.ts` has the
    real-mouse "clicking an option commits and closes" and the focus-retention cases.
  - **Why it matters.** Both showcase specs run the exact CSS and template this batch changed.
  - **Suggested fix.** Run them, or let the integration CI run cover them, and list the result.
- **R1-5. Seen, outside the five items: the field roles the preset now documents as staying on
  grey-400 carry real text below AA**
  (`client/projects/core/tellma-core-ui-tokens/presets/tellma-default.ts:24-28`, `:78-79`;
  consumers `client/projects/core/tellma-core-ui/select/tm-select.css:116`,
  `client/projects/core/tellma-core-ui/styles/tm-input.css:26`).
  - **Measured.** `field.placeholder` reads:
    - light: 3.38:1 on the white field, 3.25 on the filled field;
    - dark: the dark neutral 400 reads 4.23 on the field.
  - **Exposure.** A `tm-select` placeholder is a real `span`, not `::placeholder`, so axe's
    `color-contrast` rule checks it wherever an empty select shows. WCAG 1.4.3 exempts disabled
    text but not placeholder text.
  - The new preset comment makes keeping grey-400 a stated choice.
  - **Suggested fix.** Log a fix item: point `field.placeholder` at `text.muted`, or give it its
    own 4.5:1 value, and keep grey-400 for `field.icon` and `field.textDisabled`. Out of scope for
    this batch.

### Responses

- **R1-1: fixed in fix1.**
  - **The basis.** The title is now `flex: 10000 1 var(--space-24)`, a 96 px floor (the size
    stylelint's token rule accepts; `6rem` is the same 96 px at the default root size), still capped
    by `max-inline-size: max-content`. Its hypothetical size in line breaking is min(96 px, its
    text), so a line keeps the end slot only while the title keeps that floor, and a short title
    never forces a wrap.
  - **The unit test.** A new test sweeps the `TightHost` from 300 to 600 px in 10 px steps. At each
    width every part of row 1 stays inside the row, and the title is at least min(96 px, its
    scroll width) wide. With the old `flex: 10000 1 0` it fails, with a 52 px title at 300 px. The
    320 px test now asserts the 96 px floor too, not `> 0`. The one-line test moved from 560 to
    600 px: at 560 the floor now wraps the end slot, which is the fix working.
  - **The e2e re-checks** (Acme Release build, `chromium` and `chromium-ar`):
    - `dashboard-widths`, the whole file (390, 768, 992 and 1440 px, view and editor): 54 passed,
      `--repeat-each 3`;
    - `search-geometry`, the whole file, including its 390 px cases, the search field after the
      title below `sm`: 42 passed.
    These ran on a build with the `6rem` spelling, which is the same 96 px (no stylesheet sets
    the root font size); the final build's budgets are in the table below.
- **R1-2: fixed in fix1, by narrowing the claim.** I tried a synchronous version: the pointer
  events dispatched in one turn, one `fixture.detectChanges()`, then a read of `aria-expanded`. It
  passes on the old `tm-select` too. Synthetic events move no focus, so the late close cannot show
  without a real press, and a real press goes through `userEvent`'s round trip. The test keeps
  the real click and its focus assertion, which fails on the old code. It is renamed "closes and
  leaves focus on the trigger", and its comment now says the `aria-expanded` read pins that the
  re-pick closes, not how soon. The implementer notes' "closes at once" claim is withdrawn: the
  "a frame later" half of the item is not pinned by any test.
- **R1-3: fixed in fix1.** The tokens README's "Text roles" bullet now names the five surfaces the
  test checks. It says `text.muted` is not for a selected or highlighted fill (a selected row, the
  selection, a grid's range highlight), where text takes `text.secondary`. Both preset comments say
  the same, and the test's name lists the five surfaces instead of "every surface text sits on".
- **R1-4: fixed in fix1.** Run and listed in the commit:
  - `lint:test`: 592 passed;
  - `docs:build`: OK;
  - the showcase's `page-header.spec.ts` and `select.spec.ts` on `chromium`: 43 passed.
- **R1-5: not fixed here,** as the orchestrator directs; it is logged as a fix item.

**Fix1 checks** (final code unless noted):

| Check | Result |
| --- | --- |
| `ng test core-ui` (select, multi-select, popover, page-header, docs examples) | 280 passed |
| `ng test core-ui-tokens` | 42 passed |
| `ng test core` (dashboards, search host, details hatch, launcher, route host, me hub) | 465 passed |
| `lint`, `typecheck`, `tokens:check` | pass |
| client build, `size:check` | pass (`@tellma/core-ui/page-header` 1.28 of 1.34) |
| Acme Release build | pass: initialJs 244.60 (245), corePrimaryFirstFrame 56.40 (56.5), detailsRoute 92.42 (92.5), searchRoute 117.63 (118) |
