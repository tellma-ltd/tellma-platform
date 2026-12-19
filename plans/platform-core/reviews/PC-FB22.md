# PC-FB22: Action bar swap gap; dev-check test follow-ups

## Implementer notes

PC-FB22 is a fix batch of two items (D-517): **PC-F237** and **PC-F236**, the only actionable
rows. Neither has a CHECKPOINTS.md entry; each is scoped by its LEDGER row, the brief and the
review sections it came from (PC-FB21's fix1 response to R1-1; PC-FB18's "Review of CI fixes
(32c24fbb)" S1-S4). Both are fixed in commit 1.

### The branch is stacked on pc/PC-FB21

PC-F237 asks to remove warm-launch's 8 px allowance (`isMenuGapMove`) in the coded no-shift test
that uses `recordBoxMoves`. Both exist only on `pc/PC-FB21`, which holds in the release queue
ahead of this batch (its fix1 03535363). So `pc/PC-FB22` first merges `origin/pc/PC-FB21`
(merge commit 6eccc970, clean, no conflict with 21c1cd6f), and commit 1 sits on that merge.

- To review only this batch: `git diff 6eccc970 <commit 1>`.
- At this batch's integration, PC-FB21 will already be on platform-core, so the merge of
  platform-core brings no new FB21 change. If PC-FB21's own integration needs CI fixes in
  `warm-launch.spec.ts` around the coded test, that merge may conflict there; the resolution is
  to keep this batch's version of the coded assertion (no allowance).
- If PC-FB21 were dropped instead, this batch would carry its commits; the orchestrator should
  hold PC-FB22 behind PC-FB21.

### What was built

**PC-F237: the action bar's view and stand-in now draw identical boxes.**
- *Root cause, confirmed in a unit test.* `@tellma/core-ui/menu`'s host rule is
  `.tm-menu { display: block }`, at zero size: the menu's panel is an overlay, inserted next to
  its trigger (an inline popover) or in the overlay container, never inside the host. In the
  view, `tm-page-action-bar-view` is `display: contents`, so its `<tm-menu>` host is one more
  flex item of the header's end slot, after More. The slot has `gap: var(--page-header-gap)`
  (8 px), so that empty item adds one gap: the view's More ends 8 px short of the slot's end, and
  every button sits 8 px toward the row's start, where the stand-in's are flush.
- *Fix* (`client/projects/core/tellma-core/details/src/tm-page-action-bar.ts`): the bar's
  unencapsulated styles add `tm-page-action-bar-view > .tm-menu` to the existing
  `display: contents` rule. Specificity (0,1,1) beats core-ui's `.tm-menu` (0,1,0) whatever the
  stylesheet order. The host draws nothing and has no children (only the overlay template's
  anchor comment), so it now generates no box and the slot holds exactly the stand-in's items.
  - Screen readers: unchanged. The host has no role and strips its `aria-label` (a host binding
    to `null`); the `role="menu"` list lives in the overlay, which `display: contents` on the host
    cannot reach. Focus order: unchanged, the host holds nothing focusable.
  - The menu still opens anchored to More: the inline popover is inserted after its origin, the
    More button, not inside the host, and a rectangle origin goes to the overlay container.
  - Steady state: the view's buttons are now flush with the row's end, as the stand-in's always
    were. That is the 8 px every page with the bar gains back after the swap.
  - Bytes: the rule is in the bar's element (the `/details` entry point), not in the view's chunk
    (1.99 of 2, unchanged). `/details` 29.37 → 29.38 of 29.5.
- *Unit test* (`tm-details-hatch.spec.ts`):
  - "holds the bar's places before its code lands…" (1280, 700 and 500 px) now also compares
    the first visible button's box and the More trigger's box (left, top, width, height) before
    and after the swap, beside the slot's.
  - "shows the live buttons alone, in the stand-in's place, when the bar's code fails…" also
    compares the first button's box.
  - Both supply the theme's `--page-header-gap` (8 px) for the test (`headerGap()`), since the
    unit-test app loads no theme: without it the gap is none and no extra item could move
    anything. Without it the new checks passed on the broken bar (30 of 30); the earlier
    slot-box check was blind for that reason too, and at 1280 px also because the slot takes the
    row's free space.
  - Must-fail: with the gap supplied and the fix reverted, all three widths fail. At 1280 px the
    boxes differ; at 700 px and 500 px even the slot's width grows by 8 px
    (`[0, 723.42]` vs `[0, 715.42]`, `[0, 672]` vs `[0, 664]`). With the fix: 30 of 30 pass.
- *E2E* (`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/warm-launch.spec.ts`), the coded
  no-shift test:
  - asserts `settledBoxMoves(page)` is empty. `isMenuGapMove`, its at-most-once allowance and the
    unused `AcmeBoxMove` import are gone; `rectOf` stays (other tests use it);
  - **new:** asserts the drawn More trigger ends flush with the slot's end (`moreInset`, the
    inset along the row in the page's direction, close to 0 at one decimal). Why: a frame probe
    (an uncommitted first-draw log in `recordBoxMoves`) showed that on this machine WebKit often
    draws the view before the stand-in is ever drawn: 3 of 3 WebKit runs on the unfixed build drew
    the slot's first button first at the view's 1021.7, with no stand-in frame, so no move could
    be recorded and the test passed on the bug. That is the at-most-once case PC-FB21 allowed for.
    The flush check sees the gap whether or not a swap is drawn. Chromium and Firefox drew the
    stand-in first in every probed run.

**PC-F236: follow-ups to the `ngDevMode` gating (tests and docs only; no primary bytes).**
- S1 (`src/urls/tm-urls.spec.ts`, new describe "a search page's query"): `parseSearch` with
  `q=jed&page=zero` drops the page and keeps `q`. In development, `console.warn` is called once
  with "The parameter 'page=zero' is invalid and was dropped."; with `TM_DEV_MODE` answering
  false it is never called.
- S2 (`src/api/tm-http-api.spec.ts`), with `rig.host.dev = false`:
  - "sends a GET without its body in production": the GET goes to `/bff/user` with method GET,
    no body and no Content-Type, and its answer is read.
  - "sends malformed confirmations as they are in production": 17 keys go out joined, and
    `['A,B']` goes out as `Tellma-Confirm: A,B`.
- S3: the TSDoc of `TmApiHost.devMode` and of `TM_DEV_MODE` now says the checks also need a
  development build, so an optimized build ignores a `true` answer. `TM_DEV_MODE`'s says "apart
  from the telemetry pipeline's": `tm-telemetry-pipeline.ts` reads its host's `devMode()` with
  no `ngDevMode` test (the debug log and `TmTelemetryError`), so a blanket statement would be
  false there.
- S4: the header comments now read "The URL builders' development checks, and the warning for a
  dropped query entry, test `ngDevMode`…" (`tm-urls.ts`) and "The layer's development checks…"
  (`tm-http-api.ts`).
- Core `@tellma/core` measures 57.74 of 58.2 before and after: only comments and TSDoc changed.

### Deviations

- The branch merges `origin/pc/PC-FB21` before commit 1 (see above). Not a spec deviation; a
  queue dependency the orchestrator should know of.
- The coded no-shift test gains a check the brief did not list (More ends flush with the slot),
  because the box-move check alone cannot fail in WebKit when the view draws first (above).
- The fix is local to the bar. Core-ui's `.tm-menu { display: block }` contradicts its own comment
  ("The host renders nothing in-flow"), and any other `<tm-menu>` that is an item of a gapped flex
  or grid row adds the same stray gap. There are about twenty `<tm-menu>` uses in the client; the
  details toolbar's Actions menu (`tm-details-actions.ts`, in a `display: contents` host after its
  trigger) looks like one. I did not audit them. Changing the core-ui rule to
  `display: contents` would fix them all, but would move layouts and geometry tests outside this
  batch; reported as a lead for a later item.

### Open risks

- The unit checks need `--page-header-gap` supplied by hand; if the slot's gap moves to another
  token, `headerGap()` must follow it, or the checks go blind again (the e2e still sees it).
- Firefox and WebKit run only the coded no-shift test from `warm-launch` (it is `@cross-engine`);
  `layout-shift.spec.ts` has no `@cross-engine` test, so those projects select none of it.
- `moreInset` assumes the More trigger is the slot's last drawn item on the coded page. A page
  that puts another item after the bar in `[tmPageHeaderEnd]` would need its own reference; the
  coded page has none.
- The WebKit view-first finding was measured on Windows only; Linux WebKit (nightly) was not.

### What reviewers should examine hardest

- That `display: contents` on the view's `<tm-menu>` host cannot hide or misplace the menu's
  panel in any engine (inline popover after the trigger, overlay container for a rectangle).
- That the new hatch assertions fail on the broken bar for the right reason, and that
  `headerGap()` is removed after each test (`onTestFinished`).
- The `TM_DEV_MODE` TSDoc's exception for the telemetry pipeline.
- The new `moreInset` check in the coded e2e, in LTR and RTL.

### Tests run

All local, on Windows; e2e against the slot's container database (`TELLMA_E2E_SQL=container`)
with an Acme Release build as `TELLMA_E2E_WEBROOT`, `--retries 0`.

- Client `pnpm run lint`, `typecheck`, `typecheck:emitted`, `tokens:check`, `lint:test` (54
  files, 609 tests): pass.
- `ng test core` on `tm-details-hatch`, `tm-report-page`, `tm-dashboard-editor` (the bar's three
  suites), `tm-urls` and `tm-http-api`: 5 files, 318 tests pass. Must-fail: the hatch spec with
  the new checks against the unfixed bar, 3 failed (the three widths), 27 passed.
- `pnpm run build`, then `size:check`: gate OK. `@tellma/core` 57.74 of 58.2 (unchanged),
  `/details` 29.38 of 29.5 (29.37 before), the bar's view chunk 1.99 of 2 (unchanged), `/reports`
  20.34 of 20.5.
- `api:check`, run alone after the build: pass, no drift, nothing approved. (A first run before
  the build reported drift in `core-testing.e2e.api.md`: it read the stale `dist`, built before
  the PC-FB21 merge brought `warmUp`'s `timeout`. After the build there is none.)
- `docs:build`: pass.
- Acme E2E `lint` (prettier) and `typecheck`: pass.
- Acme unit tests: 9 files, 41 tests pass.
- Acme Release build (fixed tree): exit 0. initialJs 244.90 (warn 245.5), searchRoute 120.49 of
  121, detailsRoute 92.31 of 93, corePrimaryFirstFrame 56.18 of 56.6.
- E2E with the fixed build:
  - Coded no-shift test plus all of `layout-shift.spec.ts`, 4 projects, `--repeat-each 3`: 53
    passed, 6 skipped, 1 failed. The coded test passed 12 of 12 (3 per project). The failure was
    `layout-shift.spec.ts:228` (support dialog, chromium): six chunk requests unanswered for 15 s,
    the localhost service-worker stall. Rerun of `layout-shift.spec.ts` alone on chromium and
    chromium-ar, `--workers 1`, `--repeat-each 3`: 42 passed, 6 skipped.
  - After adding `moreInset`, the coded test on 4 projects, `--repeat-each 3`: 12 of 12 pass.
- E2E must-fail, an Acme Release build of the same tree with the one CSS line reverted:
  - Box moves only (before `moreInset`), 4 projects once: chromium, chromium-ar and firefox fail
    on the 8 px move (`1029.7 -> 1021.7`; RTL `149.2 -> 157.2`). WebKit then timed out in the
    parallel run, and passed 2 of 2 alone, which led to the probe and `moreInset`.
  - The final test, 4 projects once, `--workers 1`: 4 of 4 fail; this time WebKit drew the
    stand-in first and failed on the move.
  - The final test with the move assertion commented out (uncommitted), 4 projects once: 4 of 4
    fail on the inset alone (8 px in each; 8.00003 in Firefox).
- .NET: nothing touched, so no build, format or test was run.

## Review 1

### Findings

Reviewed by reading only, under D-424: I ran no builds, tests, e2e or size builds. I read
`git diff 6eccc970 5bbd97fe`, the bar, its view, core-ui's `tm-menu` (component, CSS) and
`tmCreateAnchoredOverlay`, the page header's CSS, the tokens preset, the touched specs in full
around the changes, 0031 §5.4, PLAN.md §6-§7, LEDGER rows PC-F236/F237, D-517, D-543, D-544,
and PC-FB18's S1-S4.

Checked and found sound (no finding):

- **PC-F237 root cause and fix.** The view's `<tm-menu>` is a direct child of the view host (not
  inside an `@if`), so `tm-page-action-bar-view > .tm-menu` matches it. The bar's styles are
  unencapsulated, and (0,1,1) beats core-ui's `.tm-menu` (0,1,0) in any order. While the view is
  `display: none` (not yet drawn) its children draw nothing anyway.
- **What `display: contents` on the host could touch.** Nothing that depends on the host's box:
  - *Anchoring.* `TmMenuTrigger` opens the menu with the More button as origin and
    `restoreFocus`. `tmCreateAnchoredOverlay` defaults to `usePopover: 'inline'`, so the pane is
    inserted after the origin (More), not inside the host. A rect or point origin goes to the
    overlay container. `tm-menu.ts` holds no `ElementRef` and measures nothing on its host.
  - *Outside press and Escape.* These use the overlay element, the registered triggers and the
    shared Escape stack. None reads the host.
  - *Focus return.* It goes to `invoker`, the More button.
  - *Semantics.* The host has no role, and its `aria-label` is bound to `null`. `role="menu"` is
    on the list inside the pane. The known engine bugs where `display: contents` drops semantics
    hit elements with roles or content, and this host has neither.
  - *RTL.* `display: contents` is direction-neutral.
- **Other rules on `.tm-menu`'s own box.** Core-ui's `.tm-menu { display: block }` and this new
  rule are the only unscoped ones. `tm-search-bulk-bar.ts:170` (`display: none`) and
  `tm-search-transfer.ts:119` (`display: contents`) are emulated-encapsulation rules scoped to
  their own templates. No e2e or harness locates a `tm-menu` element (it is never asserted
  visible), and the only screenshot spec (`report-visual.spec.ts`) shoots charts and pivots.
- **The unit test's 8 px.** It matches the real token: the only preset,
  `tellma-core-ui-tokens/presets/tellma-default.ts:542` (`pageHeader.gap: '8px'`), emits
  `--page-header-gap`, and no component overrides it. Any non-zero gap exposes the bug, so the
  exact value is not load-bearing. `onTestFinished` removes the property (see R1-2 for a sturdier
  source).
- **The new hatch checks.** At 1280 px the slot is `flex: 1 0 auto` with `justify-content:
  flex-end`, so the slot's own box cannot see the move, but the first button's `left` and More's
  `left` can. At 700 and 500 px the slot itself also widens. The checks compare exact floats from
  one layout engine on identical markup. The failed-load check compares the stand-in with the
  live fallback. Neither of those holds a `tm-menu`, so it guards the fallback's geometry, not
  this fix (harmless, and the ledger's ask is met by the swap test).
- **E2E allowance removal and `moreInset`.** Without the fix, the zero-width host is the slot's
  last flex item, so More ends one gap short: `box.right - more.right` is 8 in LTR and
  `more.left - box.left` is 8 in RTL, and `toBeCloseTo(0, 1)` fails. With the fix, More is the
  last item of an end-packed flex box with no padding, so the inset is 0. `rectOf` is still used
  (lines 625, 633, 875). The extra check is a justified deviation, since a view-first draw shows
  no move. I could not confirm the reported must-fail runs (4 of 4) without running them.
- **Bytes.** The rule is in the bar's element (`/details` entry point), not in the view's chunk.
  The `/details` 29.38 of 29.5 and view 1.99 of 2 figures are plausible, but only the size gate
  can confirm them.
- **PC-F236.**
  - *S1:* the dev case asserts exactly one `console.warn` with the dropped-entry text. The
    production case re-rigs with `TM_DEV_MODE` false, the same pattern as `tm-urls.spec.ts:161`,
    and asserts no call.
  - *S2:* the GET test asserts URL, method, `init.body` undefined, no `Content-Type`, and that the
    answer is read. The confirmations test asserts both headers as sent (17 joined, and `A,B`).
    Both are what the review asked.
  - *S3:* `TmApiHost.devMode` is read only by `tm-http-api.ts`, and every read (395, 495, 502,
    515, 651, 789) is behind `ngDevMode`. Of `TM_DEV_MODE`'s readers, only
    `tm-telemetry-pipeline.ts:477` (the debug log) and `:585` (`TmTelemetryError`) skip the
    `ngDevMode` test, through its host's `devMode` (`:781`). Every other reader (banners, page
    contexts and registry, entities, localization and translations, shortcuts, leader documents,
    support, urls) tests `ngDevMode` first. The exception clause is accurate.
  - *S4:* both antecedents are fixed. The primary files change only in comments and TSDoc, so the
    primary stays byte-identical (the implementer measured 57.74 before and after).
- **AGENTS.md / PLAN §7.1.** New helpers carry TSDoc, with no spec, PC or `docs/` references in
  TSDoc or test names. The tests-run list covers the touched suites, the client gates, and the
  Chromium e2e of the touched code (§7.1 item 4).

R1-1 (minor). `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/warm-launch.spec.ts:519-525`
(`moreInset`, 659-669): neither coded-page check proves that the view drew.
- `moreInset` measures the first `.tm-page-action-bar__more` with a width, and
  `settledBoxMoves` samples whatever buttons the slot holds.
- If the bar's deferred chunk fails to load, the `@error` branch draws the live fallback. Both of
  its geometries match the stand-in's, and it holds no `tm-menu`. Lazy chunks aborted on the live
  document are a known flake shape in this suite (PC-F223/PC-F141).
- *Failure scenario:* the bar's chunk fails, both checks see the fallback, and both pass, even on a
  build that brings the 8 px gap back. The same blind pass happens if the report settles before
  the view's first update pass.
- *Fix:* before measuring, assert the view drew. For example, `await expect(page.locator('main
  tm-page-action-bar-view.tm-page-action-bar-view--drawn')).toBeAttached()` and
  `toHaveCount(0)` on `main .tm-page-action-bar__standin`. Alternatively, scope `moreInset`'s
  query to `tm-page-action-bar-view .tm-page-action-bar__more`, so a missing view fails instead of
  measuring the fallback.

R1-2 (minor). `client/projects/core/tellma-core/details/src/tm-details-hatch.spec.ts:472-478`
(`headerGap()`): the test copies the token's value by hand. The suite already has the helper that
installs the real theme: `tmUseTokens()` (`src/routes/tm-axe.testing.util.ts:36`, which emits
`tmTokensDefault`), used as `onTestFinished(tmUseTokens())` in `tm-attention-panels.spec.ts:829`
and others.
- *Failure scenario:* the open risk the notes name. If the slot's gap moves to another token or
  name, the hand-set `--page-header-gap` sets nothing, the gap returns to none, and the three
  checks pass on a broken bar again. With the real tokens, the test follows the theme. It also
  draws the buttons at their themed sizes, which is the geometry the page actually swaps.
- *Fix:* replace `headerGap()` with `onTestFinished(tmUseTokens())` in both tests, and keep the
  must-fail run, since themed sizes may move the 700 and 500 px container-query outcomes.

R1-3 (minor; a follow-up item, not this batch). The implementer's lead, checked by reading CSS and
templates. Core-ui's `.tm-menu { display: block }` (`tellma-core-ui/menu/tm-menu.css:12`,
under the comment "The host renders nothing in-flow") makes every `<tm-menu>` that is an item of a
gapped flex box add one gap. Where this matters:
- **The named example is refuted in effect.** The details toolbar's Actions menu
  (`tm-details-actions.ts:202`, in a `display: contents` host and group) is the last item of
  `.tm-page-header__toolbar-start`. That slot is start-packed, so the trailing zero-width item moves
  nothing visible, before or after the placeholder swap, in LTR or RTL. It only adds 8 px of
  intrinsic width to a clipped slot. The studio checks badge (`tm-studio-checks.ts:169`, last in
  the studio's top row) is the same.
- **Confirmed, visible:**
  - *Search page, rows selected* (`tm-search-host.ts:663-669`): once the More block has loaded,
    its `<tm-menu #more>` stays outside the `@if`, while `menuActions()` is `[]` during selection
    (`:1902`). It is then the first item of the toolbar's start slot, so the selection bar's count
    starts one gap (8 px) in from the slot's start. This is the one dynamic case: it appears as
    rows are selected.
  - *Bell panel header* (`tm-bell-panel.ts:198`): More ends 4 px (`--space-1`) short of the header's
    padding.
  - *Dashboard tile* (`tm-dashboard-tile.ts:152`, in `.tm-card__actions`, gap `--space-1`): the
    options button sits 4 px from the end, where a tile's "View all" sits flush.
  - *Tenantless shell bar* (`tm-tenantless-shell.ts:75, 86`): the gap between the language and
    account buttons is doubled, and the account button ends 8 px (6 px below sm) short.
  - *Search filters form* (`tm-search-filters-form.ts:163`, in `.tm-search-filters__sections`, gap
    `--space-4`): an extra 16 px before Advanced.
  - *Manage pins dialog* (`tm-manage-pins-dialog.ts:322`, host column gap `--space-3`): the list's
    flex body loses 12 px.
  - *Report studio* (`tm-report-studio.ts:240`, a trailing item of the host's column, gap
    `--space-2`): 8 px below the split.
- **Not affected** (block or absolute contexts, no gap): the me hub's bar
  (`tm-me-hub.ts:348`), the dashboard editor's cell (`:399`), the reorder list and pin overlays.
  I did not trace where the grid view mounts `tm-grid-context-menu`. Its own host, not the
  `tm-menu` inside it, is the box there, so a core-ui change would not reach it either way.
- **Already worked around locally:** the bulk bar (`display: none`), the transfer controls
  (`display: contents`) and now this bar. So the pattern has been patched three times.
- *Failure scenario:* each case above draws a stray gap. None is caught, because unit tests run
  without a theme (gap none).
- *Fix:* open a LEDGER item to make core-ui's host `display: contents`, or `display: none`, since
  the panel is never inside the host. Then drop the three local rules and check the geometry
  suites. That is outside this batch, which correctly stays local (its deviation 3).

### Responses

**R1-1: fixed in fix1.** Both coded-page checks now measure only a drawn view.
- Before either check, the test waits for
  `main tm-page-action-bar-view.tm-page-action-bar-view--drawn` to be attached, and for
  `main .tm-page-action-bar__standin` to have count 0. A failed chunk (live fallback, stand-in
  kept) or a report that settles before the view's first update pass now fails there instead of
  measuring the fallback.
- `moreInset` reads only `tm-page-action-bar-view .tm-page-action-bar__more`. If the view draws
  no More, it throws a named error instead of measuring another trigger.

**R1-2: fixed in fix1.** `headerGap()` is gone. Both hatch tests call
`onTestFinished(tmUseTokens())` (from `src/routes/tm-axe.testing.util`), so the slot's gap and the
buttons' sizes come from the real theme.
- With the fix, the hatch suite passes 30 of 30.
- Must-fail (the bar's file reverted to 6eccc970, uncommitted, then restored): 3 failed, 27
  passed. All three widths now fail at the button/More boxes (line 782), for example
  `1017.36 -> 1009.36` and `1234 -> 1226`, 8 px each. With the themed sizes, the slot's own box no
  longer changes at 700 and 500 px, so the new box check is the one that catches the bug at every
  width.

**R1-3: acknowledged, no change in this batch.** It stays the orchestrator's new fix row. The
review's correction stands: the details toolbar's Actions menu, which my notes named as a likely
case, moves nothing visible, because its slot is start-packed.

**Reruns for fix1:**
- Client `lint`, `typecheck` and `lint:test` (54 files, 609 tests): pass.
- Hatch unit suite: 30 of 30 pass. On the unfixed bar it fails 3 and passes 27 (R1-2).
- Acme E2E `lint` (prettier) and `typecheck`: pass.
- Coded no-shift test on chromium, chromium-ar, firefox and webkit, `--repeat-each 3 --retries 0`:
  12 of 12 pass, against the fixed Acme Release build of commit 1. fix1 changes only tests, so
  the product code is the same.

## Integration

Merged origin/platform-core at 0ea7d4c9 (PC-FB19, PC-FB20, PC-FB21) with no conflicts, as bd5f4c17.
- `tm-http-api.ts` and its spec auto-merged: PC-FB19's blob retry and this batch's header comment
  and production-mode tests both stand.
- `warm-launch.spec.ts` keeps this batch's coded-page checks. `chunk-retry.spec.ts`,
  `support/details.ts` and the `/details` budget note take the base's changes; this batch made
  none there after PC-FB21.

Budgets on the merged tree:
- size:check, all entries ok: core 57.74 of 58.2; `./details` 29.39 of 29.5; the
  tm-page-action-bar-view chunk 1.99 of 2; `./reports` 20.34 of 20.5.
- Acme Release: initialJs 244.90 (warn 245.5); corePrimaryFirstFrame 56.18 of 56.6; searchRoute
  120.99 of 121; detailsRoute 92.33 of 93.

Checks: client lint, typecheck, typecheck:emitted, tokens:check, lint:test (609); build and
size:check; api:check alone after the build (no drift); hatch, tm-urls and tm-http-api suites
(250); Acme Release build; Acme E2E lint and typecheck. E2E `--repeat-each 2 --retries 0`: the
coded no-shift test on chromium, chromium-ar, firefox and webkit, 8 of 8; chunk-retry on chromium
and chromium-ar, 12 of 12.

### CI fixes (Report this problem's fake missed)

CI 50069737785 on bd5f4c17 failed one test and passed it on retry: acme-client ubuntu shard 2,
chromium, support.spec.ts:117, "a server error's Report this problem sends a request with its
screenshot…". `reportFromError` waited 60 s for the error dialog's Details button.

**What happened:** the fake never answered, and the run succeeded against the live server.
- The page watch's visible text ends "48 customers have a credit limit.", the run's own output.
- Its telemetry has `acme.credit-exposure.run` (48 rows), `tm.action.invoked` with outcome
  `done` in 42 ms, and `customers/query` 1 ok, 0 failed.
- host.log has `POST /2/api/web/customers/query responded 200 in 36.7 ms` at 14:06:37.731, on
  the connection that served this attempt's `GET /2/credit-review` (0HNQS8Q31TTFM). The fake's
  500 never reaches the host. The retry has no such line, and its trace shows the route's
  `Fulfill request` answering the query 500.
- The context's fresh worker activated and claimed the page at 0.862 s. The route was added and
  the click sent within about 50 ms after that: `/ngsw.json` was fetched at 37.647 and the query
  answered at 37.731. In the passing retry, the route also came about 50 ms after the worker's
  first `/ngsw.json`, so both attempts ran inside the same window.

**Cause:** in Chromium, a context route added just after a fresh service worker claims the page
can miss the page's next worker-bypassed read entirely. Playwright then sees neither a route nor
a request event, and the read goes to the server. Reads carry `ngsw-bypass`, so the worker passes
them back to the page's own network. The test added its fake after `openCreditReview`, which
returns as soon as Run review is enabled, about when the worker claims.

**Local probe** (chromium, uncommitted, removed), with the click made as soon as Run review was
enabled:
- route added on `controllerchange`: the fake was missed 15 of 25 times. Each miss had no
  `request` event, and the run drew its output;
- route added before `goto`: 25 of 25 answered 500 and the error dialog showed;
- an earlier probe that added the route at `navigator.serviceWorker.ready`, or on
  `controllerchange` with a separate wait for the response, missed 2 of 20, each a
  `waitForResponse` timeout with the run's output drawn, which is CI's signature.

**Ruled out:**
- This batch: its product change is one selector (`tm-page-action-bar-view > .tm-menu` joins
  the bar's `display: contents` rule), plus comments in `tm-http-api.ts`, `tm-urls.ts`,
  `tm-api-host.ts` and `tm-dev-mode.ts`. No error dialog was ever due, since the read
  succeeded, so nothing could have hidden one or its Details button. The alertdialog is not
  anchored in the action bar.
- D-544's `maxRetries: 1`: it is on `route.fetch` in the "with telemetry off" test's own context
  route for `/api/distribution-info` (support.spec.ts:251). Each test has its own context, and
  `fakeProblem` fulfills without a fetch, so there is nothing to retry. The query was never
  routed at all.
- PC-F223's stall and PC-F234's socket hang-up: the host answered the query in 36.7 ms. The
  attempt's connections end with graceful FINs, with no reset or abort in host.log from 14:06:36.7
  to 14:07:37, and the page watch has no unanswered request.

**The change:** support.spec.ts:117 and support-dialog.spec.ts:47, the other test with this
order, add the `customers/query` fake before the credit-review page loads. That page reads no
customers until Run review. Each has a comment naming the cause. Nothing is quarantined.

Checks: Acme E2E lint (prettier) and typecheck pass. Both tests on chromium and chromium-ar,
`--repeat-each 3 --retries 0`: 12 of 12 pass.
