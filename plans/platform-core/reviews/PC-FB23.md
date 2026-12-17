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
| Transfer's Export (`tm-search-transfer.ts`) | gapped flex slot | was patched locally; now by core-ui (covered by the selection bar test) |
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
