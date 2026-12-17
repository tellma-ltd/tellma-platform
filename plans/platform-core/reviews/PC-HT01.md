# PC-HT01: Human testing fixes 01

## Review 1

Reviewed 669ce212..c977f4cf (289b52f7, 736e119a, 3e90ae79, 698a6d87, c977f4cf), HEAD c977f4cf. I compared it against Ahmad's two change summaries (app bar and pinned bar), spec 0027 §5, §7, §8 and §9.1, spec 0028 §6, PLAN §6–§7, WATCHLIST ## 0027 and ## 0028, and D-488/D-489. The deviations that D-488 lists are approved and are not findings.

What I ran:
- No builds, test suites or e2e (D-424).
- Contrast ratios: the WCAG 2.x formula applied to the hex values in `tellma-core-ui-tokens/css/tellma-default.css` (`--ink-900` #001722, `--white` #FEFEFE, `--grey-200/300/400`, `--teal-400/500`). Every `color-mix()` is composited over the ink.
- CI run 48154785826, Linux `acme-client` log, read only. Every PR-tier e2e test that covers the touched code passed in both chromium and chromium-ar:
  - `keyboard-shell` (including Alt+Shift+P);
  - `layout-shift` (the relaxed cold-entry guard);
  - `pins.spec`;
  - `shell-layout` (including "a pin goes into More", which now opens the popover);
  - `shell-responsive` at 390 and 1200 px.
  The `client` job (unit tests, size gate) is green.

What I checked and found sound:
- **Breakpoints.** The app bar's CSS (576/768/992, with 1440 kept), the launcher's `#surfaceFor(sm, md)`, `TmLauncher.#fieldShows`, the skeleton's full-screen rule below 576, and the session menu's `atLeast('sm')` all agree. The launcher's content columns and the pinned bar keep their own breakpoints.
- **Hit areas.** The shared inset `calc(50% - var(--tm-app-bar-height, 40px) / 2)` resolves per button, because custom properties inherit unresolved, so every box gives a 40 px target. `--tm-app-bar-height` is written by the shell frame. The anchors and badges are untouched.
- **Bell and tray hover.** The bell and tray paint their hover on an isolated `z-index: -1` layer, which stays under the ring and the counter. Outside the bar, they fall back to inset 0 and `--radius-md`.
- **Removed disabled rule.** `button:disabled` was dead code: no app-bar button binds `disabled`, and the history buttons keep their own rule.
- **Pin drop placement.** I traced it in LTR, RTL and below md with the current pill leading, at More's leading and trailing halves, and with a source that leaves the fit. The More branch's `order[chips.length - 1]` is the first hidden item in each case.
- **Pin drag cleanup.** `finish()` on document `drop` and `dragend` releases a drag whose source chip was detached. The drag-drop service's `ɵend` is idempotent.
- **Disabled pin control.** `--button-disabled-bg-subtle` is the token that `tm-button.css:160` reads for ghost buttons.
- **AGENTS.md and PLAN §7.1 item 5.** Every new declaration has TSDoc. No new spec, decision or PC reference appears in TSDoc, test names or messages.

### Findings

**R1-1 (major): Below 576 px, the Menu button's keyboard focus indicator is almost invisible (about 1.4:1).**
- **Where.** `shell/src/app-bar/tm-app-bar.ts:412-424` and `:670-673`.
  - `.tm-app-bar__group :focus-visible { outline: none }` removes the Menu button's own ring at every width. The group's `:focus-within` treatment is meant to replace it.
  - That treatment changes the group's border color to teal, but below sm the group has `border: 0`. So no teal hairline is drawn.
  - All that remains is the 3 px halo (`--accent` at 22%), at 1.41:1 against `--ink-900`, and the 10% white fill, at 1.30:1.
- **Scenario.** A keyboard user Tabs to Menu in a narrow window. This includes desktop zoom of about 225% or more on a 1280 px window, which is the WCAG 1.4.10 reflow case, and a tablet in split view with a keyboard.
- **Effect.** The focus position is effectively invisible. This fails 1.4.11 (3:1 for state indicators) and the intent of 2.4.7.
  - Before this change, the group drew a 2 px white outline at every width.
  - The summary describes a "teal hairline with a halo", which does not exist at this width.
  - Forced-colors mode is fine: its `Highlight` outline still shows.
- **Fix.** Below sm, give the group a real ring, for example `@media (width < 576px) { .tm-app-bar__group:has(:focus-visible) { outline-color: var(--focus-ring-color); box-shadow: none; } }`. Alternatively, scope `.tm-app-bar__group :focus-visible { outline: none }` to `(width >= 576px)`, so that Menu keeps the platform ring when it stands alone.
- **Test.** Add a unit test at 375 px in the tenant shell spec. It should focus Menu with the keyboard and assert a non-`none` outline of at least `--focus-ring-width` on the group or on Menu. Nothing tests the group's focus treatment at any width today.

**R1-2 (minor): The safe-area inset is applied to the inner sides of the wordmark and the session button too.**
- **Where.** `tm-app-bar.ts:288-289`, `:304-307`, `:344` and `:549`.
  - `padding-inline: var(--tm-app-bar-start-inset)` uses `max(16px, env(safe-area-inset-left))` on both sides of the wordmark.
  - `padding-inline: var(--tm-app-bar-end-inset)` uses `max(12px, env(safe-area-inset-right))` on both sides of the session button.
- **Scenario.** An iPhone in landscape, in a Safari tab or installed: every index.html sets `viewport-fit=cover`, so the insets are live. The width is about 844–932 px (md to lg), and `env(safe-area-inset-left/right)` is about 47–59 px on both sides.
- **Effect.**
  - The gap between the wordmark and Menu grows from 16 to about 59 px.
  - The gap between the tray and the avatar grows by about 47 px.
  - About 90–100 px of an ~850 px bar is lost. The grouped field (basis 280) and the tenant name are squeezed.
  - Before this change, the host padded only the two outer edges (spec 0027 §5.1).
- **Fix.** Keep the inset on the outer side only:
  - wordmark: `padding-inline: var(--tm-app-bar-start-inset) var(--tm-app-bar-start-space)`;
  - session button: `padding-inline: var(--space-3) var(--tm-app-bar-end-inset)`.
  With no inset, both stay symmetric, so the test's padding-equality check still holds. The unit runner reports `env()` as 0 and cannot catch this, so add a code comment that the inset belongs to the outer edge only.

**R1-3 (minor): The search placeholder falls below AA contrast while the field is focused.**
- **Where.** `tm-app-bar.ts:477-480` sets the placeholder to `--grey-400` at `opacity: 1`, at 12 px. `:412-414` lifts the group's fill to 10% white on `:focus-within`.
- **Effect.**
  - At rest, on the 7% fill, the placeholder measures 4.52:1, which only just passes.
  - When the field has focus, which is exactly when the launcher opens and the "Search" placeholder is still showing, it measures 4.13:1. That is below the 4.5:1 that WCAG 1.4.3 requires for 12 px text.
  - The previous placeholder, white at 70%, measured about 8:1.
  - The bar's secondary inks were moved to AA-passing tokens in an earlier checkpoint.
- **Fix.** Use `--grey-300` for `::placeholder` (6.8:1 on the focused fill, 8.9:1 on the ink). Keep `--grey-400` for the magnifier and the seam, which only need 3:1.

**R1-4 (minor): Full-height chips clip the folder highlight during a drag.**
- **Where.**
  - `shell/src/pins/tm-pin-overlays.ts:556-559`: `light()` sets `outline: var(--focus-ring-width) solid var(--accent)` with no offset.
  - `shell/src/pins/tm-pinned-bar.ts:292-300`: the track has `overflow: hidden`.
  - `:355-372`: from md up, chips are now `block-size: 100%`, the full height of the track.
- **Effect.** When a pin is held over a folder's middle, the outline's top and bottom edges fall outside the track and are clipped. Only the inline sides show, and a leading folder chip also loses its start edge.
  - With the old 24 px chips, the outline fitted inside the row.
  - The chips' own focus ring already avoids this with `outline-offset: -2px`.
- **Fix.** Also set `outline-offset: calc(-1 * var(--focus-ring-width))` in `light()`, and remove it with the outline.

**R1-5 (minor): Hiding empty icon boxes misaligns labels in menus that mix locked rows with normal ones.**
- **Where.** `tm-pin-overlays.ts:175-177`: `.tm-pin-overlays__menu .tm-menu__icon:empty { display: none }` applies row by row.
- **Scenario.** A folder menu (spec 0027 §8.8, "with a lock on revoked ones") or More (§8.7, "revoked pins are locked, disabled rows") holds one revoked pin and some ordinary pins.
  - The revoked row keeps its fixed `--menu-icon-size` box and its gap.
  - The other rows lose theirs, so their labels start about one icon plus a gap earlier.
- **Why it matters.** `tm-menu` deliberately keeps the box "so labels line up" (`tm-menu-rich.spec.ts:292`).
- **Fix.** Hide the gutter only when no row in the panel has an icon, for example:

  ```css
  .tm-pin-overlays__menu .tm-menu__panel:not(:has(.tm-menu__icon:not(:empty))) .tm-menu__icon { display: none }
  ```

  Use the equivalent rule for `--sub` panels.
- **Test.** The new menu test covers only link rows (`a.tm-menu__item`). Add a revoked pin to its More fixture and assert that the labels' inline starts are equal.

**R1-6 (minor): The grouped search icon stays at 16 px although the summary and D-488 say 14 px.**
- **Where.** `tm-app-bar.ts:294`, `:368-375`, `:438` and `:459`.
  - Only `.tm-app-bar__menu` and `.tm-app-bar__field` set `--icon-size: 14px`.
  - `.tm-app-bar__group-search` (576–767 px) and `.tm-app-bar__narrow-search` (below 576) inherit the host's 16 px.
- **Effect.** From 576 to 767 px, the grouped control shows a 14 px Menu glyph beside a 16 px magnifier in the same box. Below 576, the Menu glyph is 14 px and the search glyph is 16 px.
- **Fix.** Set `--icon-size: 14px` on `.tm-app-bar__group-search`, and on `.tm-app-bar__narrow-search` if that was meant too. Alternatively, record in D-488 that only the field's magnifier is 14 px.

**R1-7 (minor): The tenantless app bar keeps the old md breakpoint, which none of the change summaries or D-488 mention.**
- **Where.** `shell/src/tenantless/tm-tenantless-shell.ts:60` (`<source media="(width < 768px)">`) and `:195` (the 6 px gap and 18 px mark below 768).
- **Effect.**
  - At 576–767 px, `/tenants` and `/signed-out` show the 18 px mark.
  - Connecting to a tenant switches the same bar position to the 14 px wordmark, and the gap from 6 to 8 px.
  - Spec 0027 §6.1 describes the tenantless bar as "the same ink bar as the tenant shell", with the same mark threshold as §7.1.
- **Fix.** Either move the tenantless bar's two `768px` thresholds to `576px`, or have D-488 state that the breakpoint move covers the tenant app bar only.

**R1-8 (minor): ARCHITECTURE.md and some comments still name the old breakpoints (PLAN §7.1 item 6).**
- **ARCHITECTURE.md:874.**
  - It says the launcher's keys "go to the field from lg and to the skeleton below it". The code now does this from md and below md.
  - It says "the surface's own Menu modal, its below-md form, … loaded once the viewport is below md". The code now uses below sm.
- **TSDoc and comments.**
  - `shell/src/launcher/tm-launcher-strings.ts:21` (TSDoc): "Close, beside the field below md." This is now below sm.
  - `shell/src/launcher/tm-launcher-sheet.ts:25-28`: "The launcher below md … loads once the viewport is below md".
  - `shell/src/app-bar/tm-shell-slots.ts:10-12`: "the session menu's rows below md".
- **Fix.** Change these to sm, and to md where the text means the field. Report the ARCHITECTURE.md change in the return value, as PLAN §7.1 item 6 requires.

**R1-9 (minor): Test gaps for the new rules.**
- **(a) More's leading half is untested.** "appends after all stored pins when dropped beyond More" (`tm-pinned-bar.spec.ts:896`) drops at `rect.right - 1`, which takes the append branch.
  - Nothing exercises the branch where a drop on More's leading half lands before the first hidden item (`tm-pin-overlays.ts:632`).
  - An off-by-one in `order[chips.length - 1]` would pass every test.
  - Add a drop at More's leading quarter, and assert that the source lands just before the first hidden item's stored place.
- **(b) The md and lg transitions are checked only nightly.** No PR-tier check pins the moved 768 and 992 px transitions.
  - The unit tests sit at 575/576 (wordmark), 700 and 1280 (launcher), 800 and 1100 (names), and 375, 700 and 1200 (hit areas).
  - The e2e widths 576, 768 and 992 in `shell-responsive.spec.ts` are `@nightly`, and no commit message lists them as run.
  - A mismatch between the field's CSS threshold and the launcher's `atLeast('md')` would break the launcher at 768–991 px until the nightly run.
  - Either run `shell-responsive.spec.ts` at 576, 768 and 992 (en and ar) once and list it, or add unit checks at 767/768 and 991/992 for the field, the keycap, the user's name and `getSurface()`.
- **(c) Nothing checks the new visual states.** No test covers the group's focus indicator (see R1-1) or the bell and tray's full-height hover surface. The hit-area test proves pointer targeting only. These are checks a test would need to run to settle, and I ran none (D-424).

### Responses

- R1-1: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf), per orchestrator ruling. The group's focus treatment (teal hairline, halo, transparent real outline) and the rule that removes its buttons' own rings now sit in the app bar's existing `width >= 576px` block, so they apply only from 576 px, where the group is a bordered box. Below it, Menu keeps the bar's own button ring: a 2 px `--focus-ring-color` (teal-500) outline at a 2 px offset, 4.6:1 against `--ink-900`, which forced colors maps to a system color. New unit tests in `tm-tenant-shell.spec.ts` ("rings Menu at 3:1 against the bar when the keyboard focuses it below sm", with and without emulated forced colors) Tab to Menu at 375 px with the default theme's values, and require a solid outline of the ring's width on Menu or its group at 3:1 or better against the bar, compositing the colour's alpha. With the old CSS the plain variant fails (1:1, the transparent outline).
- R1-2: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf). The wordmark pads `var(--tm-app-bar-start-inset) var(--tm-app-bar-start-space)` and the session button `var(--space-3) var(--tm-app-bar-end-inset)`, so the safe-area inset grows only the outer edge; with no inset both stay symmetric, as the hit-area tests check. A code comment on each says the inset belongs to the outer edge only.
- R1-3: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf). The placeholder uses `--grey-300` (6.8:1 on the focused fill, 8.9:1 on the ink); the magnifier and the seam keep `--grey-400`, which need only 3:1. This changes one row of the app-bar summary's token table (placeholder from grey-400 to grey-300), for WCAG 1.4.3.
- R1-4: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf). `light()` also sets `outline-offset: calc(-1 * var(--focus-ring-width))` and removes it with the outline. The folder hold-over test now checks the highlight's style (solid, 2 px, -2 px offset), that the folder chip lies inside the track, and that both inline properties are gone after the drop.
- R1-5: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf). The gutter is hidden per panel, only when none of that panel's own rows has an icon: the root panel's own rows are those outside its submenus, and each submenu panel is checked on its own. New test "lines up More's labels when a locked row shares the menu with links" puts a revoked pin in More beside link rows and requires one label start and every icon box shown; it fails with the old row-by-row `:empty` rule. The existing all-links More and folder test still passes.
- R1-6: fixed for the grouped search icon; pushed back for the narrow-screen one. `--icon-size: 14px` now sits once on `.tm-app-bar__group` (replacing the separate declarations on Menu and the field), so the grouped search's magnifier is 14 px too, and from 576 to 767 px Menu's glyph and the magnifier match in their shared box. Below 576 px the standalone search button stays at 16 px: it sits after the spacer, in the row of standalone 30 px icon buttons with the bell and the tray (16 px), whose foreground the summary already gives it ("the same `--grey-200` foreground as the bell and tray"); the summary names only Menu as 14 px on narrow screens, and Menu there is the start of the group, not part of that row. Making the narrow search 14 px would make it the one smaller glyph in that row.
- R1-7: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf), per orchestrator ruling. The tenantless bar's `<source media>` and its narrow-layout media query (mark, 6 px gap, globe, avatar) move from 768 to 576 px, the tenant app bar's threshold, so the logo no longer changes from mark to wordmark as a tenant opens between 576 and 767 px. Its comments and TSDoc say sm. New tests in `tm-tenantless-shell.spec.ts` check 575 px (mark, globe and avatar) and 576 px (wordmark and names) with the brand ratios, matching the tenant shell's 575/576 wordmark tests.
- R1-8: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf). ARCHITECTURE.md's `@tellma/core` row now says the launcher's keys go to the field from md and to the skeleton below it, and that the Menu modal is its below-sm form, loaded once the viewport is below sm. Also updated: `tm-launcher-strings.ts` (Close, below sm), `tm-launcher-sheet.ts` (below sm, full screen), `tm-shell-slots.ts` (session menu rows below sm), and two more the review did not list: `tm-installed-mode.ts` (Back and Forward from sm) and the redundant "full screen below sm" in `tm-launcher-panel.ts` and the app bar's skeleton comment.
- R1-9: fixed in the "HUMAN-TESTING: review 1 fixes" commit (child of c977f4cf). (a) New test "inserts before the first hidden pin when dropped on More's leading half" drops at More's leading quarter and requires the source just before the first hidden pin's stored place. (b) `shell-responsive.spec.ts` at 576, 768 and 992 px (`@nightly`) ran locally once in chromium and once in chromium-ar: 3 of 3 passed in each. (c) The group's focus indicator is covered by the R1-1 tests; a new test "paints the bell's hover on its full-height surface" hovers the bell with a real pointer at 1200 px and requires its hover layer to span the bar's height with a fill while the button stays 30 px.
