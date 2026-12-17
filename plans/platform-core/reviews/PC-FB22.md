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
