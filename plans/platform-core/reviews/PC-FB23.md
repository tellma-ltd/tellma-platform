# PC-FB23: Menu host stray gaps

## Implementer notes

PC-FB23 is a fix batch of one item (D-517): **PC-F238**, from PC-FB22's Review 1, R1-3. It has no
CHECKPOINTS.md entry; it is scoped by its LEDGER row, the brief and R1-3. Fixed in commit 1.

### Root cause

`@tellma/core-ui/menu` styled the `<tm-menu>` host `display: block`, at zero size. The menu's panel
is never inside the host: `tmCreateAnchoredOverlay` uses an inline popover inserted after the
origin element, or the overlay container for a point or rectangle origin. So the host is an empty
box, and wherever a `<tm-menu>` is an item of a gapped flex or grid row, that empty item adds one
more gap. Three places had already patched it locally (the bulk bar, the transfer controls, and
PC-FB22's page action bar); the other sites in R1-3 had not.

### What was built

- **The fix, once, in core-ui** (`client/projects/core/tellma-core-ui/menu/tm-menu.css`):
  `.tm-menu { display: contents; }`, with the comment rewritten to say why. The host now
  generates no box, so it is no item of any row.
  - Why `contents` and not `none`: the inline popover is a sibling of the trigger, not a child of
    the host, so either would work today. But `none` would hide anything that ever did render
    inside the host, and a top-layer element under a `display: none` ancestor does not render.
    `contents` is the honest statement: "this element has no box of its own".
  - What reads the host's box: nothing. Checked in `tm-menu.ts`, `TmMenuTrigger` and
    `tmCreateAnchoredOverlay`: outside press uses the overlay element and the registered
    triggers; focus returns to the invoker; the host's `aria-label` is bound to `null` and it has
    no role (`role="menu"` is on the list inside the pane); no `ElementRef` of the host is
    measured.
- **TSDoc** (`tm-menu.ts`): `TmMenu` gains a paragraph saying the element draws no box and can sit
  among a toolbar's controls. `docs:build` regenerates the MCP `components.json` from it; that
  output is git-ignored, so nothing generated is committed.
- **The three local patches are gone:**
  - `tm-page-action-bar.ts`: `tm-page-action-bar-view > .tm-menu` removed from the
    `display: contents` rule (PC-FB22's), with its comment.
  - `tm-search-bulk-bar.ts`: the `tm-menu { display: none; }` rule and its comment removed.
  - `tm-search-transfer.ts`: `tm-menu` removed from the `:host, tm-menu { display: contents }`
    rule.

### Audit of every `<tm-menu>`

Every `<tm-menu>` in `client/projects` (no distribution uses one):

| Site | Context | Effect of the fix |
| --- | --- | --- |
| Search selection bar (`tm-search-host.ts`, More's menu below sm) | gapped flex slot | count no longer 8 px in (pinned, unit + e2e) |
| Bulk bar's Actions (`tm-search-bulk-bar.ts`) | gapped flex slot | was patched locally; now by core-ui (pinned, unit) |
| Transfer's Export (`tm-search-transfer.ts`) | gapped flex slot | was patched locally; now by core-ui (pinned in fix1: unit test in `tm-search-transfer.spec.ts`, and the e2e stand-in test; see R1-1) |
| Page action bar view | header end slot | was patched locally; still pinned by `tm-details-hatch.spec.ts` (fails without the fix, see below) |
| Bell panel header (`tm-attention-panels`) | 4 px gap | More now ends flush (pinned) |
| Dashboard tile options (`tm-dashboard-grid`) | 4 px gap | options button now ends flush (pinned) |
| Tenantless shell bar | 6 / 8 px gap | one gap between language and account; account ends at the padding (pinned) |
| Search filters form | 16 px block gap | one gap before Advanced (pinned) |
| Manage pins dialog | 12 px block gap | one gap between the list and the switch (pinned) |
| Report studio | 8 px block gap | the split reaches the region's end (pinned) |
| Details toolbar Actions (`tm-details-actions.ts`) | start-packed slot | 8 px less intrinsic width; nothing visible moves |
| Studio checks badge | trails a start-packed row | none visible |
| Search tabs menu | inline-flex host, no gap | none |
| Me hub bar, dashboard editor cell | block / positioned contexts | none |
| Pin overlays, session menu | inside `position: absolute` panels | none |
| Grid context menu (deferred chunk) | its own host is the box | none |
| Reorder list | block host | none |
| Showcase stories | outside the stories' grid `.stack` | none |

No e2e or harness locates a `tm-menu` element. ARCHITECTURE.md does not mention it.

### Tests added (each fails without the fix)

A small shared test util, `client/projects/core/tellma-core/src/routes/tm-layout.testing.util.ts`,
measures direction-aware insets (`tmStartInset`, `tmEndInset`), the space between two boxes
(`tmSpaceBetween`), a container's gap (`tmGapOf`), the drawn items of a row through
`display: contents` (`tmLayoutItems`), and waits for finite animations (`tmAnimationsEnded`). It
sits beside the other test utils there (`tm-app.testing.util.ts`, `tm-axe.testing.util.ts`) and,
like them, is not exported by the library's public API.

All unit geometry tests use `onTestFinished(tmUseTokens())`, so the theme's gaps apply.

- `tellma-core-ui/menu/tm-menu-rich.spec.ts`, "a menu among the items of a row": an inline-flex
  row (gap 10 px) of a trigger, a `<tm-menu>`, a Next button and a trailing `<tm-menu>`. Next
  starts one gap after the trigger, the row is trigger + gap + Next wide, neither menu element
  has a client rect, and the panel still opens at its trigger (left and top).
- `tm-attention-panels.spec.ts`, the bell at 1280 and 800 px: header gap 4, Mark all as read to
  More one gap, More's end inset 0.
- `tm-dashboard-grid.spec.ts`: a tile's options button ends flush with the actions and the
  heading row.
- `tm-tenantless-shell.spec.ts`, at 575 (gap 6) and 576 px (gap 8): one gap between the language
  and account buttons, the account's end inset 0.
- `tm-manage-pins-dialog.spec.ts`: one 12 px gap from the list's scroller to the switch.
- `tm-report-studio.spec.ts`: the split reaches the studio's block end (gap 8).
- `tm-search-host.spec.ts`, the Filters popup: one 16 px gap from Add column filter to Advanced.
- `tm-search-bulk-bar.spec.ts`, the selection bar at 1280 px with a menu page action (so More's
  menu loads): the first drawn item of the slot starts at its start, and every drawn item is one
  8 px gap after the previous, ending with count, Actions and Clear selection.
- E2E `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/search-geometry.spec.ts`, "rows 1 and 2
  keep their boxes through a selection, typing and the read it sets off": while a row is
  selected, `selectionBarPlace` (new in `support/search.ts`) must read
  `{ gap, start: 0, spaces: [gap, gap] }`, in LTR and RTL.

Must-fail runs (each an uncommitted revert of the one CSS rule to `display: block`):
- core-ui menu: the new test fails ("expected 20 to be 10").
- core, the 7 files with new tests: 9 failed, 297 passed; the 9 are exactly the new tests:
  bell 1280 and 800 (4 vs 0), tile (4 vs 0), selection bar (spaces 16/8/16 vs 8/8/8), filters
  (32 vs 16), studio (8 vs 0), pins (24 vs 12), tenantless 575 (12 vs 6) and 576 (16 vs 8).
- `tm-details-hatch.spec.ts` (PC-FB22's pin of the page action bar, with its local patch now
  removed): 3 failed (the three widths), 27 passed. So that site stays pinned by the existing
  test.
- E2E, an Acme Release build of HEAD (the unfixed tree), the test on chromium and chromium-ar:
  390 px fails on both (`start: 8`, expected 0); 1440 px passes, as expected, because More's menu
  loads only below sm on Acme customers and the bulk bar's own patch was still in place there.

### Bytes

- `size:check`: `@tellma/core` 57.74 of 58.2 (unchanged), `/details` 29.38 of 29.5, `/search`
  31.99 of 32, `/reports` 20.34 of 20.5, `/shell` 20.03 of 20.5, `@tellma/core-ui/menu` 7.40 of
  7.41. The menu FESM shrinks: the minified styles become `.tm-menu,.tm-menu-rows{display:contents}`
  (28 raw bytes, 3 gzip bytes less). The bulk bar and transfer chunks lose their rules.
- Acme Release build, HEAD vs this tree, both built here: initialJs 244.91 vs 244.92 (warn
  245.5), searchRoute 120.98 vs 120.99 (of 121), detailsRoute 92.31 vs 92.32 (of 93),
  corePrimaryFirstFrame 56.18 vs 56.18 (of 56.6). Every initial file's raw size is identical
  except the menu's chunk, 14 bytes smaller; the +0.01 KB are gzip noise from the changed chunk
  hashes in import strings (main.js is 4 gzip bytes smaller; 13 small chunks each gain 1 byte).
  No real growth, so nothing to save.

### Deviations

- New shared test util (`tm-layout.testing.util.ts`) rather than per-spec helpers: eight specs
  measure the same insets and gaps.
- `TmMenu`'s TSDoc gains a paragraph (the element takes no place); not asked for, but the public
  contract changed.
- Unit-test environment caveats, handled in the tests:
  - The unit-test app loads no global styles (`tm-search.css`, page styles), so the selection-bar
    test sees the Export/Import stand-in drawn before the bar (the global stylesheet hides it).
    The test checks the first drawn item is flush and every drawn item is one gap apart, not that
    the count is first.
  - The report studio has no height in the test app; the test gives it `block-size: 600px`.
- The selection-bar unit test also covers the bulk bar's own internal gaps (count, Actions,
  Clear), which its removed local patch used to guard.

### Open risks

- `display: contents` on a custom element with no role and no content is safe in all three
  engines; the known engine bugs drop semantics of elements that have a role or content. The
  host has neither. If a future change gives `<tm-menu>` content in the host (an in-place
  panel), the rule must change with it.
- The e2e assertion bites only at 390 px; at 1440 px Acme loads no More menu. The unit tests
  cover the wide case.
- Firefox and WebKit were not run for the e2e (the brief asked for chromium and chromium-ar).

### What reviewers should examine hardest

- That no `<tm-menu>` use relied on the host's box (the audit table above), especially the
  `position: absolute` panels and the grid's context menu.
- That each new test fails for the stray gap and not for test setup (the must-fail numbers
  above), and the two unit-environment workarounds (no global styles, the studio's height).
- `selectionBarPlace` in RTL (the content edge and the spaces are computed from the right).

### Tests run

All local, on Windows; e2e against the slot's container database (`TELLMA_E2E_SQL=container`)
with an Acme Release build as `TELLMA_E2E_WEBROOT`, `--retries 0`.

- Client `pnpm run lint`, `typecheck`, `typecheck:emitted`, `tokens:check`: pass. `lint:test`: 54
  files, 609 tests pass.
- `ng test core-ui`: `tm-menu.spec.ts` + `tm-menu-rich.spec.ts`, 94 pass.
- `ng test core`: the 7 files with new tests (attention panels, dashboard grid, tenantless shell,
  manage pins, report studio, search host, bulk bar), 306 pass; and `tm-details-hatch`,
  `tm-details-actions`, `tm-report-page`, `tm-dashboard-editor`, `tm-search-transfer`,
  `tm-me-hub`, 180 pass.
- `pnpm run build`, then `size:check`: gate OK (numbers above).
- `api:check`, alone after the build: pass, no drift, nothing approved.
- `build:showcase`, `docs:build`: pass.
- Acme E2E `lint` (prettier) and `typecheck`: pass.
- Acme unit tests: 9 files, 41 tests pass.
- Acme Release build: exit 0, budgets above.
- E2E `search-geometry.spec.ts` (all tests), chromium and chromium-ar, `--repeat-each 3`: 78
  passed.
- E2E must-fail: above.
- .NET: nothing touched, so no build, format or test was run. No e2e database was dropped.

## Review 1

Reviewer 1, commit 520902e7 (based on platform-core 30408b25). Read-only review under D-424: no
builds, unit tests, e2e or size builds were run; the CI run for pc/PC-FB23 at 520902e7 is
`skipped` (a non-integrate push), so there is no gate run to cite yet.

What I checked and found sound:
- **The rule.** `.tm-menu { display: contents }` (tm-menu.css:15-17). Nothing reads the host's
  box: `TmMenu` measures only `overlayRef.overlayElement` and its registered triggers
  (tm-menu.ts:270-320); focus returns to the stored invoker (tm-menu.ts:410); the host's
  `aria-label` is bound to `null` and it has no role (tm-menu.ts:168-173), so there is nothing a
  `display: contents` engine bug could drop. `tmCreateAnchoredOverlay` passes `usePopover: 'inline'`
  (tm-anchored-overlay.ts:169-177), so an element anchor's popover is inserted after the anchor
  and a point or rectangle anchor's in the overlay container; neither is under the host. The
  submenu host stays `display: none` and anchors to its parent row, unchanged. Every `open()`
  caller passes a trigger, a row, a handle or a point, never the `<tm-menu>` element itself
  (report studio :585, manage pins :746, session menu :229, grid core :2129/:2147, pin overlays
  :344, reorder list :481, the two triggers). RTL: the CDK resolves `start`/`end` against the
  injected `Directionality`, not the host's box. No `:host`, harness, e2e locator or consumer
  stylesheet styles or measures a `tm-menu` element, and no broader rule (`.tm-card__actions > *`,
  `.tm-modal__body:has(...) > *`, `.tm-details__cards > *`) reaches a menu host's `display`.
- **The audit.** I listed every `<tm-menu>` in `client/projects` and `distributions` (19 sites
  outside core-ui's own examples and showcase) and checked each one's container. The table has
  every site. The "none" rows hold: the me-hub bar is a block holding a full-width button; the
  dashboard editor's cell is `position: relative` with its controls absolutely positioned; the
  tabs menu's `inline-flex` host sets no gap; the pin overlays' host is `position: absolute`;
  the reorder list's host is a block; the grid context menu's host is an unstyled element in the
  grid view; the studio checks' badge trails the top row (`flex-wrap`, so the old stray item
  could only ever have pushed a wrap). The details toolbar's slot width feeds nothing: the frame's
  `ResizeObserver` reads the header's width (tm-details-frame.ts:846), not the slot's content.
- **The local patches.** The three removed rules were the only `tm-menu` rules outside core-ui;
  no test asserts their computed style. The page action bar is still pinned by
  `tm-details-hatch.spec.ts`, and the bulk bar's internal gaps by the new selection-bar test and
  the e2e `spaces` at 1440 px.
- **The new geometry checks** assert the strong form (exact one-gap spacing and a zero end or
  start inset against the container's content edge, after checking the gap token itself is
  non-zero), so a stray empty item fails them. The core-ui test's row is self-contained (an
  explicit 10 px gap) and also checks the panel still opens at the trigger. The two unit-env
  workarounds still pin the bug: with the stand-in drawn first, the selection-bar test still sees
  More's stray item (stand-in to count) and the Actions menu's (Actions to Clear), matching the
  reported 16/8/16; the studio's explicit 600 px height is asserted before the split's end inset
  is measured, and the trailing `#addTo` menu is the only item after the split. The LEDGER row's
  seven sites are each pinned.
- **The e2e.** `selectionBarPlace` measures from the slot's content edge in the slot's own
  direction and computes the spaces from the right in RTL; at 390 px the bar's items may shrink
  under the pager but gaps do not, so `{ start: 0, spaces: [gap, gap] }` is sound there.
  1440 px is not skipped: the check runs at every width, and at 1440 px it guards the bulk bar's
  Actions-to-Clear gap now that its local patch is gone.
- **TSDoc and comments.** The `TmMenu` paragraph and the CSS comment are accurate (the panel is in
  the top layer for both insertion points) and cite no spec, PC id or `docs/` path. The new util
  has no PC ids, sits beside its sibling `*.testing.util.ts` files (lint-config and public-API
  treatment identical), and is documented throughout.
- **Bytes.** No ceiling raised; the reported numbers match the change (a smaller menu style rule,
  two chunks losing a rule).

### Findings

**R1-1 (minor). The audit row for Transfer's Export names a test that cannot see it, and the
site's actual pin was never shown to fail.**
`plans/platform-core/reviews/PC-FB23.md:49` says the Export menu's site is "covered by the
selection bar test". It is not: `tm-search-transfer` renders nothing while rows are selected
(`shown = computed(() => !this.page().compact() && !this.page().selecting())`,
`client/projects/core/tellma-core/search/src/tm-search-transfer.ts:177`, used at :123), so the
selection-bar unit test (`tm-search-bulk-bar.spec.ts:425-451`) never has the Export button or its
menu among its drawn items. The reported must-fail numbers say the same thing: three spaces
(16/8/16), so four drawn items (the stand-in, count, Actions, Clear), with no Export or Import.
The site is in fact guarded by the existing e2e "Export and Import's stand-in holds their exact
place" (`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/search-geometry.spec.ts:334-374`):
it compares the real Export (a menu on Acme customers) and Import with the stand-in, which has no
menu, so a stray item between them would put the real Import one gap after the stand-in's. But
the e2e must-fail ran against an Acme build of HEAD, where `tm-search-transfer.ts` still had its
local `tm-menu { display: contents }`, so that test was never seen to fail for this site, and no
unit test pins it. Failure scenario: a later change to core-ui's host rule brings back the gap
between Export and Import, and the only check that would notice is a 1440 px e2e whose failure
for this cause has not been shown.
Fix: correct the audit row to name the e2e stand-in test as the pin. Then either run that test
once on chromium with the core-ui rule reverted (on this tree, not HEAD) and record the failure,
or add a unit check in `tm-search-transfer.spec.ts` (or the search host spec, with no selection)
that Import starts one gap after Export while the Export menu renders.

**R1-2 (minor). Two of the new shared helpers do not do what their TSDoc says.**
`client/projects/core/tellma-core/src/routes/tm-layout.testing.util.ts`:
- `tmSpaceBetween` (:74-91) is documented as measuring "in the direction of the element that
  lays them out", which is the container, but it reads `getComputedStyle(first).direction` (:90).
  An item with its own `dir` (the shell already puts `dir="auto"` on user names, and a `[lang]`
  item of another script could gain one) would measure the wrong way and return a large negative
  space in an LTR row, or the reverse in RTL. Today's call sites pass buttons with no `dir`, so
  nothing fails yet. This helper is now shared, which is where such misuse would come from.
- `tmLayoutItems` (:116-137) is documented as returning "the items a flex or grid container lays
  out", but it returns every displayed child, including `position: absolute` or `fixed` ones,
  which are not flex or grid items and take no gap. A spec that uses it on a row holding an
  absolutely positioned badge or overlay would get a false "two gaps" result.
Fix: in `tmSpaceBetween`, take the direction from the container. Add an optional `container`
parameter, or use `first.parentElement` and climb past `display: contents` ancestors. Or else
reword the TSDoc to say the first box's direction is used. In `tmLayoutItems`, skip children
whose computed `position` is `absolute` or `fixed`, or state in the TSDoc that they are included.

### Responses

- **R1-1: fixed in fix1.** The audit row now names the real pins. `tm-search-transfer` renders
  nothing while rows are selected, so the selection-bar test never saw Export; the reviewer is
  right.
  - New unit test in `tm-search-transfer.spec.ts`, "set Import one gap after Export, the Export
    menu taking no place between them". It runs at 1280 px with the theme's tokens. It checks
    that the `<tm-menu>` is the Export button's next element, that Import is an item of the same
    layout container, that the container's gap is 8, and that the space from Export to Import is
    8.
  - Must-fail, uncommitted: core-ui's rule put back to `display: block`, with the transfer patch
    still removed. The new test fails ("expected 16 to be close to 8"); the other 23 pass. With
    the fix: 24 of 24 pass.
  - E2E on the same reverted tree: an Acme Release build with the rule put back and all three
    local patches still removed, chromium and chromium-ar, `--retries 0`. 6 of 6 selected tests
    fail:
    - "Export and Import's stand-in holds their exact place…" (1440) fails on both projects. In
      chromium the stand-in's Import is at x 205 and the real Import at x 213. This is the stray
      8 px after the Export menu.
    - "rows 1 and 2 keep their boxes through a selection…" fails at 1440 on both projects, with
      spaces `[8, 16]`: the bulk bar's Actions menu, now unpatched.
    - The same test fails at 390 on both projects, with `start: 8` and spaces `[8, 16]`.
    - So the e2e also catches the bulk bar's internal gap at 1440, which the first must-fail
      could not show, because HEAD still had that patch.
- **R1-2: fixed in fix1** (`tm-layout.testing.util.ts`).
  - New exported `tmLayoutContainer(element)`: the nearest ancestor that generates a box,
    climbing past `display: contents`. `tmSpaceBetween` reads the direction from the first box's
    layout container, not the box itself, and its TSDoc says so.
  - `tmLayoutItems` now skips children whose computed `position` is `absolute` or `fixed`, and
    its TSDoc says so.
  - No call site's result changes: the five `tmSpaceBetween` sites measure buttons and blocks
    with no `dir` of their own. The one `tmLayoutItems` site, the selection bar, has no
    out-of-flow child in its slot. The 7 suites that use the helpers pass unchanged.

Fix1 tests, all local on Windows, with the rule as committed:
- Client `lint`, `typecheck`: pass. `lint:test`: 54 files, 609 tests pass.
- `ng test core`: `tm-search-transfer` and the 7 helper suites (attention panels, dashboard grid,
  tenantless shell, manage pins, report studio, search host, bulk bar): 8 files, 330 tests pass.
- Acme E2E `lint` (prettier) and `typecheck`: pass.
- `search-geometry.spec.ts`, chromium and chromium-ar, `--repeat-each 2 --retries 0`, against
  the fixed Acme Release build from commit 1: 52 passed. Fix1 changes no product code.

## Integration

### CI fixes (CI 50124890905, acme-client ubuntu shard 3)

**Failure.** On chromium-ar, the 390 px case of "the selection bar's Clear takes a tap, and the page
stays" failed at `search-geometry.spec.ts:262`. The check "known gap: the pager's Next lies over
Clear" expected `{ next: true, clear: false }` and got `{ next: false, clear: false }`. It failed
on the retry too. It passed locally on Windows.

**Root cause: the fix moved Clear, and the old pin had almost no margin.** The pin sampled one
point, Clear's centre, and required Next at that point.
- Measured locally on chromium-ar at 390 px, with uncommitted probes:
  - Next is at x 123.6-169.6 and Previous at 173.6-219.6. The pager spans 123.6-300 and is drawn
    over the bar.
  - Before the fix, Clear was at 131-191, centre 161, 8.6 px inside Next.
  - The fix removed the stray menu item before the count, so in RTL the bar starts 8 px further
    right. Clear is now at 139-199, centre 169, 0.6 px inside Next.
- On Linux, the Arabic font metrics give the count and Actions slightly different widths.
  Clear's centre then lands in the 4 px between Next and Previous.
- A probe at that point (x 171.6) returns `tm-pager` itself: the pager's box, with
  `pointer-events: auto`. That matches CI's result: neither Next nor Clear.
- So Clear is still covered by the pager, as before. Nothing else lies over it, and the fix
  exposed no new overlap.
- In LTR, Clear's centre stays deep inside Next (238.5, with Next at 220.4-266.4).

**Which row, and how much is closed.** The known gap is **PC-F133**, still open (needs Ahmad):
below sm, the pager overlays the bar's Clear and takes its clicks. The menu fix closes none of
it. Clear moved 8 px, still entirely under the pager, so the gap is unchanged. Only the pin was
too narrow: it named the pager's button under one point rather than the pager.

**Fix (test only; no product code).** `search-geometry.spec.ts` now checks what is drawn at
Clear's centre against the whole pager (`closest('tm-pager')`): `{ pager: true, clear: false }`
below sm, and `{ pager: false, clear: true }` from sm. Clear's centre is about 45 px from either
end of the pager, so a font's few pixels cannot flip it, and the pin still fails once the gap is
fixed and Clear is drawn at its centre. The two comments that said "Next lies over Clear" now
say the pager does.

**Tests.** I could not reproduce the Linux fonts on Windows. The Acme Release build used is the
one built for the integration, from the same product code as HEAD (the merge brought plans
only).
- Local, before the change, on chromium-ar at 390: the probe shows the 0.6 px margin, and that
  `tm-pager` is what lies in the space between its buttons.
- After the change, `search-geometry.spec.ts` on chromium and chromium-ar, `--repeat-each 3
  --retries 0`: 78 passed, including the 390 case 3 times on each project.
- Acme E2E lint (prettier) and typecheck, client lint and typecheck: pass.

### CI fixes 2 (CI 50136815393 on 9f6cf23f)

The search-geometry fix held, and shard 3 passed every test but one. That one was a flaky the
batch did not cause: [chromium-ar] `warm-launch.spec.ts` "the reports page shows its chrome and
skeleton within a second with every server request held". It timed out at 60 s and passed on
the retry.
- What the page watch shows: on a worker-answered `/1/reports` document, two chunks failed with
  net::ERR_ABORTED at 5.1 s, before any answer had begun.
- This is the PC-F141 family: the Chromium service-worker bug D-547 records, which has no fix on
  our side and is blocked on Ahmad. D-011 rules out a retry, a reload or an added wait.

**Fix (test only).** `warm-launch.spec.ts` quarantines the reports page's skeleton step as its
shift step already was.
- The `quarantine` condition is now `report.kind === 'list'`, and the skeleton title carries it.
- The comment now covers both steps. It names only the symptom (a worker-answered chunk fails
  with net::ERR_ABORTED on the Linux runner) and the cause (a Chromium service-worker bug).
- The stored and coded reports' skeleton steps are unchanged.

**Tests.**
- `--list` on chromium-ar, before and after, with line numbers ignored: exactly one title
  differs, the reports page's skeleton test, which now ends in `@quarantine`. Same 20 tests.
- Acme E2E lint and typecheck: pass.
- `warm-launch.spec.ts` on chromium, `--grep-invert @quarantine --retries 0`, 14 tests:
  - First run, default workers: 10 passed, 4 failed. All four failures missed a one-second
    budget, at 1.05-1.31 s medians (search page, centers, customer details, the stored pivot's
    skeleton). Locally the multiplier is 1, where CI's is 2, and parallel workers on this machine
    use up the margin. No failure involved the quarantined test or the change.
  - With `--workers 1`: 14 passed. The two expected-failure tests (the stored pivot's title row
    and the studio's title row) failed as expected.

### CI fixes 3 (CI 50144965612 on 996f5244)

The quarantine held. Shard 1 had one flaky test, which the batch did not cause:
[chromium] `home-transfer.spec.ts:100` "a sign-in that lands on the home loads no code of the
details, entity, reports, sharing or chart entries". It failed on `bodyOf`'s
`page.request.get` of `/chunk-2ZBAWBMF.js` with `apiRequestContext.get: socket hang up`, and
passed on the retry. This is the PC-F234 family: a reset in Playwright's own HTTP client. D-544
gave the GET `route.fetch` calls `maxRetries: 1`, but not the direct `request.get` calls.

**Sites** (line numbers as of 996f5244). These are all the `request.get` / `request.fetch` calls in the Acme E2E `specs/` and
`support/`. Each is a GET, and no test asserts a connection failure on any of them, so each gets
`maxRetries: 1` with the same comment as D-544's sites:
- `specs/home-transfer.spec.ts:68`, `bodyOf`: a GET of a static script. This is the one that
  failed.
- `specs/outgoing-emails.spec.ts:335`: a GET of the attachment's file link. The test asserts its
  status and content type.
- `specs/service-worker.spec.ts:47`: the server's own answer to a navigation, a GET of `/1`. The
  test asserts its status and its policy header.

Left as they are:
- `request.post` calls in `keyboard-only.spec.ts:198`, `support/shell.ts:327/449/554` and
  `support/tabs.ts:334`. These are POSTs, so a retry is not idempotent, the same rule as D-544.
- The `route.fetch` calls, which D-544 already covered: `chunk-retry`, `launch`, `support`,
  `tenant-shell` (GET only), and `support/acme.ts` and `support/attention.ts`.

**Kestrel connection log** (`host/host.log` in the shard-1 artifact; host times are UTC).
- At 20:12:18.745-18.753 the request context opened 28 new connections at once, for `bodyOf`'s
  parallel GETs (0HNQSF5A22U44 to U4V).
- 27 of them each served one GET with a 200. The client closed them with a FIN at 20:12:19.033,
  after the test failed.
- One connection, **0HNQSF5A22U44**, never got past TLS. Kestrel logged "Connection id … reset",
  then "Failed to authenticate HTTPS connection" with `ConnectionResetException: Connection
  reset by peer` (SocketException 104), at 20:12:18.780, 35 ms after it was accepted. This was
  inside `SslStream` reading the handshake, and no request was read.
- No GET of `/chunk-2ZBAWBMF.js` reached the server in that window. The connection that would
  have carried it is U44.
- So the **server saw the reset, from the peer, during the TLS handshake. It did not close the
  connection.** On this runner the reset came from the client side of a loopback connection, while
  the Playwright client opened about 28 connections at once.
- The same log shows 26 "Failed to authenticate HTTPS connection" entries over the whole shard,
  so handshake resets on this runner are not rare.

**Tests.**
- Acme E2E lint (prettier) and typecheck: pass.
- `home-transfer.spec.ts` on chromium and chromium-ar, `--retries 0`: 2 passed (the spec has one
  test).
