# PC-FB13: Client fixes: chunk-failure retry, token fallbacks, RTL slow message, details-axe load, WebKit expression undo

## Implementer notes

PC-FB13 is a fix batch of five items (D-517): PC-F130, PC-F219, PC-F220, PC-F207 and PC-F126. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All five are fixed in
one commit on `pc/PC-FB13`. **One part of PC-F130 is dropped**: the search host's lazy loads (see
below); it needs a row of its own.

### What was built

**PC-F130: Try again after a module that failed to load** (core primary, `/attention-pages`,
`/admin`, `/details`, `/entity-editing`, `/dashboards`)

- One rule, now the primary's: `tmRetryInPlace(injector, error, reload = true)` in
  `src/app/tm-chunk-error.ts`, exported as `ɵtmRetryInPlace`. A failure that is not a module's
  (`tmIsChunkError` false) returns true, so the caller loads again in place. A module's failure
  returns false and, unless the browser is offline (`navigator.onLine === false`) or `reload` is
  false, reloads the document through `TM_SESSION_HOST` (drafts survive per spec 0025 §11). The
  route host's inline version of the same rule (an earlier batch's fix) now calls it, so the primary pays
  for it once: `@tellma/core` 58.11 → 58.15 of 58.2.
- Sites switched to it:
  - `attention-pages/src/tm-chunk-load.ts`: `TmChunkLoad` keeps the last load and its rejection
    and gains `retry(again = last)`. The three shells (`tm-job-details`,
    `tm-notification-open-page`, `tm-notification-settings`) bind the offline view's Try again
    to `retry()` instead of `load()`; `tm-notification-open-body` binds the `@tellma/core/errors`
    load's Try again to `retryErrors()`, which runs `open()` again in place only when the rule
    allows.
  - `tm-notification-settings-body.ts` (not in the row, same bug): the errors chunk's failure
    kept a Try again that reloaded the model in place; it now keeps the rejection and follows the
    rule.
  - `admin/src/settings/tm-settings-page.ts`: `TmEntities.load()`'s rejection is kept; Try again
    reloads the document after a module failure (the Entities model is a lazy chunk of the
    primary), else calls `loadEntities()` again.
  - `details/src/tm-details-controller.ts`: `#loadLayout`'s rejection is kept in `#layoutError`.
    `refresh()` with a failed layout asks the rule first. Only a refresh the user asked for may
    reload: `refresh({ quiet })` and `refresh({ background })` pass `reload = false`, so a
    follow-the-source quiet re-read or a coded page's background refresh never reloads the
    document under the user; they leave a module failure as it is (and return, reading
    nothing).
  - `entity-editing/src/tm-lazy-picker-page.ts`: `load()` became private `#load()`; the button
    calls `retry()`.
  - `dashboards/src/tm-dashboard-chunks.ts` (already right): its copy of the chunk regex and
    rule is replaced by the shared helper. The file's comment said the copy existed because the
    primary had no room for an export; there was room for this one. `/dashboards` 12.87 → 12.88;
    the report widget's chunk 3.06 → 2.95.
- Tests (one or more per site): `tm-job-details.spec` (reload, no second import),
  `tm-notification-open.spec` (the body's module: reload; the error views' module after a failed
  read: reload, no second read), `tm-notification-settings.spec` (the body's module: reload;
  offline: no reload, view kept; the error views' module after a failed read: reload, no second
  read), `tm-settings-page.spec` (a fetch failure loads again in place; a module failure reloads
  and loads nothing in place), `tm-details-host.spec` (a module failure: a background refresh
  does not reload, Try again reloads, no import and no read; offline: no reload, view kept),
  `tm-lazy-picker-page.spec` (reload with one import; offline keeps the failure). The specs fake
  the browser with a new `tmFakeSessionHostProvider(host)` in `tm-session.testing.util.ts`,
  since an entry point's spec may not import `TM_SESSION_HOST` by a relative path (the
  `tm/core-import-boundary` lint rule).
- Budgets: `/details` 29.23 → 29.26 against 29.25, raised to 29.5 under D-031 with a budgetNotes
  entry (the kept error, the call, and the quiet/background guard; the rule itself lives in the
  primary). `/attention-pages` 5.05 → 5.12 of 6; its settings body chunk 8.22 → 8.26 of 8.5;
  open body chunk 1.90 → 1.92 of 2; `/admin` 30.41 → 30.44 of 30.5; `/entity-editing` 12.62 →
  12.66 of 13.

**PC-F130, dropped part: the search host's lazy loads**

- PC-170 R1-8's sites (the display cell, the deferred Filters popup and view toggle, the tree's
  model) have no error view at all: the region stays `aria-busy`. That is not the in-place retry
  bug the rest of the row is: it needs an error state, its markup and strings, and Try again for
  each of four loads. `/search` has 0.05 KB left (31.45 of 31.5) and Acme's `searchRoute` 0.19
  KB (120.81 of 121), so it cannot land without a savings pass or a ruling on the budgets.
  It should become its own row.

**PC-F219: borrowed token names behind a fallback** (`tools/tokens`, styles in six entry points
and the showcase)

- Root cause: `tmCheckCssRefs` skipped any `var()` that carried a fallback, on the theory that a
  miss there is survivable. It is not: the fallback is all that ever renders, which hid
  `--text-danger` (the support dialog's and Diagnostics panel's error text rendered in the body
  colour) and a family of `--tm-space-*`, `--tm-font-mono`, `--tm-color-text-subtle`,
  `--control-height-sm`, `--text-md-font-size`, `--font-heading-sm` and `--surface-raised` names.
- The gate: the skip is gone, so a read with a fallback must name a token or a `--tm-` local that
  a scanned sheet declares or a component binds, like any other read; its message adds "so only
  its fallback ever applies". `tmBoundVars` now also collects a binding with a unit
  (`[style.--tm-popover-inline-cap.px]`), which the popover's `--tm-popover-inline-cap, 100%`
  read needed. Tests in `tools/tests/css-refs.spec.mts`: the old "a miss there is survivable"
  test is replaced by a dangling read with a fallback being flagged, a bound `--tm-` local behind
  a fallback passing, an unbound one flagged, and a binding with a unit collected. The tokens
  README says reads with a fallback are checked.
- The reads, each pointed at the token it meant: `--text-danger, var(--text-body)` → `--error`
  and `--text-md-font-size, 14px` → `--text-sm` (14 px, unchanged) in `tm-support-dialog` and
  `tm-diagnostics-panel`; `--control-height-sm, 28px` → `--field-height-sm` in
  `tm-setting-field` (30 px; the reset row's hidden sm button already held it at 30, so no
  change); `--tm-space-N` → `--space-N` in `tm-column-filter` and `tm-value` (same values);
  `--tm-font-mono, monospace` → `--font-mono` and `--tm-color-text-subtle, inherit` →
  `--text-secondary` in `tm-value` (visible: the mono value takes Noto Sans Mono, and the none
  placeholder the secondary text colour); `font: var(--font-heading-sm, inherit)` → `font:
  inherit` in the search columns and filters forms (no heading token exists; what rendered
  stays); the showcase grid stories' `--surface-raised, transparent` → `--surface-subtle`
  (visible in the showcase only). No deliberate fallback local was found: every fallback read
  `tokens:check` now sees resolves.
- `/entity` 15.00 → 14.97 (it was full); `/support` 14.96 → 14.95; `/column-filter` 4.13 → 4.12.

**PC-F220: the still-running strip centred in either direction** (`/reports`,
`tm-report-host.ts`)

- `inset-inline-start: 50%` with `transform: translateX(-50%)` moved the strip half its width
  left in both directions, so in RTL it sat a whole width off-centre. It is now `inset-inline: 0;
  margin-inline: auto; inline-size: fit-content`, which centres in either direction with no
  transform. `/reports` unchanged at 20.28.
- Tests: `tm-report-host.spec` "centres the still-running strip on the output, left to right and
  right to left" (centre within 1 px of the output's, narrower than the output, under `dir` ltr
  and rtl); and `report-axe.spec`'s pivot test asserts the same centre at the step where Cancel
  shows, which runs in chromium and chromium-ar.

**PC-F207: details-axe "a customer whose user may not edit it" never loads locally**
(`details-axe.spec.ts`, test only)

- Root cause, from the page watch of the failing runs: the test signs in, goes to
  `/{tenant}/customers` (the first load, which installs the Angular worker) and clicks a row at
  once. The worker activated at 4.3 s; the details chunks requested at 5.0 s were still
  unanswered at 10.4 s. On a localhost scope `ngsw-worker.js`'s `scheduleInitialization` awaits
  `initializeFully` inline (`isLocalhost`), prefetching the whole app group before it answers any
  fetch; a production scope schedules it at idle. So it is the e2e host's localhost, not the
  product (the same cause as PC-F221 and the reason `cold-deep-link.spec` blocks the worker).
  The other details-axe tests pass because their flows (sign-in, a read through the API, a
  `goto`) take long enough for the prefetch to end first.
- Fix: the test moves into a `with no service worker` describe with `test.use({ serviceWorkers:
  'block' })` and a comment saying why, as `cold-deep-link.spec` does. Reproduced before the fix:
  4 of 12 failed (chromium and chromium-ar, repeat 3, both themes), all on `landed`'s title with
  five chunk requests unanswered; after it, 12 of 12 passed. The test's title path gains the
  describe's name.

**PC-F126: one undo takes back a drop, in every engine** (`/expression-editor`,
`tm-expression-editor.ts`)

- Measured first with a scratch Playwright probe (a draggable span into a textarea, all three
  engines; not committed). Native drop then a second `execCommand('insertText')` to re-space it
  gives Chromium and Firefox two undo steps and WebKit a merged, mangled one. Cancelling the
  drop's `beforeinput` (`insertFromDrop`, cancelable in all three) and inserting the spaced text
  with one `execCommand('insertText')` at the drop caret (the textarea's selection at that
  `beforeinput`, `[4,4]` in all three) gives `Code CreditLimit\n= 1`, then one undo to `Code\n=
  1`, in Chromium, Firefox and WebKit, whether the insert runs synchronously, in a microtask or a
  task. The text comes from `event.data` (all three set it for a textarea), with
  `dataTransfer.getData('text/plain')` as a fallback.
- So the editor now handles `(beforeinput)`: a drop from outside is placed through the same
  `#insert` path as `insertAtCaret`, as one native edit. A move within the textarea is left to
  the browser and re-spaced afterwards as before (`#respaceDrop`), because the probe showed WebKit
  reports a move's drop caret as `[0,0]` after its `deleteByDrag` and smart-deletes the space, so
  taking the move over there lands it at the start. A move is recognised by the `deleteByDrag`
  `beforeinput` that precedes its drop in all three engines; any other `beforeinput` clears that
  mark, so a drag out of the editor cannot leave it set.
- Firefox fires no `input` event for an `execCommand('insertText')` made inside a `beforeinput`
  handler (probe: Chromium and WebKit do; Firefox does only once the edit runs outside the
  handler). The first e2e run caught it: the textarea held the spaced text but the editor's value
  and mirror stayed on the old text, so the tint landed on `= 1`. `#replace` now writes the value
  itself whenever the textarea has moved past it after the edit, which also covers the
  `setRangeText` fallback it already wrote for.
- The e2e drag test (`expression-editor.spec.ts`) loses its WebKit `test.fixme` and now expects
  one undo back to the text before the drop. Unit tests in `tm-expression-editor.spec`: a
  cancelable `insertFromDrop` `beforeinput` is cancelled, placed spaced, tinted, counted as a
  drop and undone in one `execCommand('undo')`; a drop after a `deleteByDrag` is left to the
  browser and re-spaced as before.
- Budget: `/expression-editor` 7.99 → 8.09 against 8, raised to 8.25 under D-031 with a
  budgetNotes entry. Savings taken first: the keyboard's insertion and the drop share `#insert`,
  and every insertion's landing (selection, tint, count) is one method (8.10 before that, 8.08
  after, 8.09 with the Firefox value fix).

### Deviations

1. PC-F126: the ledger row's "give WebKit the same two undo steps" is replaced by the
   orchestrator's instruction (one undo step for the whole drop), in every engine, for a drop from
   outside the textarea. Spec 0029 §10.4 describes the native drop re-spaced on
   `insertFromDrop`; the editor now places such a drop itself in the browser's place, at the
   browser's own caret and with the browser's own text, so the drop target and its feedback stay
   native (decision 10's rejected pointer-based drop is not reintroduced). A move within the
   textarea still takes two undo steps (Chromium, Firefox) and keeps WebKit's own move undo.
2. PC-F130: the search host's lazy loads are dropped from the batch (see above).
3. PC-F130: `tm-notification-settings-body` and `tm-dashboard-chunks` are changed though not
   named in the row: the first had the same bug, the second a duplicate of the rule.
4. `/details` (29.25 → 29.5) and `/expression-editor` (8 → 8.25) ceilings raised under D-031,
   each with a budgetNotes entry.

### Open risks

- `tmRetryInPlace` reloads after a module failure only while `navigator.onLine` is not false.
  A browser that reports online behind a dead network reloads onto its offline page, as the
  route host already did.
- `/admin`'s and `/support`'s own chunk-error views (`tm-admin-chunk-error`,
  `tm-support-chunk-error`) still reload on Try again even when offline; they were not in the row
  and their reload is right online. Worth a look with the search host's row.
- Spec 0024 §11's offline copy ("We'll keep trying") is unchanged, while Try again after a
  module failure offline now does nothing visible. A ruling on that copy may be wanted.
- PC-F126 relies on `beforeinput`'s `insertFromDrop` being cancelable and carrying the text, which
  the probe showed in Chromium 1228, Firefox 1532 and WebKit 2311 (Playwright's builds on
  Windows); the fallback (`#respaceDrop`) still runs if an engine does not cancel or gives no
  text. WebKit on Linux (the nightly tier) is not run locally.
- PC-F219: the tightened gate may flag fallback reads in code merged after this branch's base.

### What reviewers should examine hardest

- `TmDetailsController.refresh()`: a module failure with `quiet` or `background` returns before
  the record's read; check no caller depends on that read happening while the layout is broken.
- `onBeforeInput`'s `#moving` mark: set only by `deleteByDrag`, cleared by any other
  `beforeinput` and by the drop itself. Check a drag that leaves the editor and comes back.
- `TmChunkLoad.retry`'s default `again` (the last `run`) and the open body's `retryErrors`, which
  passes `open()` instead.
- The token replacements whose rendering changes (`--error` for error text, `--text-secondary`
  for the none placeholder, `--font-mono`, the showcase panel), and whether any of them should
  have been a deliberate local instead.

### Tests run locally

- `pnpm run tokens:build-css` after the branch switch: ok. `pnpm run tokens:check`: ok (1366
  stylesheets).
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run typecheck:emitted`, `pnpm run tokens:check`
  (final tree): all exit 0.
- `pnpm run lint:test` (client tools): 52 files, 600 passed; `css-refs.spec.mts` alone 17 passed.
- `ng test core` (vitest browser port 63315 sits in this machine's excluded TCP range, so the
  runs used a local runner config with another port, deleted before the commit): the
  touched suites (`tm-job-details`, `tm-notification-open`, `tm-notification-settings`,
  `tm-settings-page`, `tm-details-host`, `tm-lazy-picker-page`, `tm-report-host`,
  `tm-route-host`, `tm-app`, the dashboards suites, `tm-expression-editor`, the session suites):
  29 files, 526 passed; the expression editor's three suites again after the Firefox value fix:
  160 passed.
- `pnpm run build` (client): exit 0. `pnpm run size:check`: all ok with the two raises;
  `@tellma/core` 58.15 of 58.2, gzip-9 cap 58.05 of 58.5, `/details` 29.26 of 29.5,
  `/expression-editor` 8.09 of 8.25.
- `pnpm run api:check`: four reports changed, each a protected member only (`retry()` on
  `TmSettingsPage`, `TmNotificationSettings` and `TmLazyPickerPage`, whose `load()` became
  private; `onBeforeInput()` on `TmExpressionEditor`); approved after reading the diff.
- Acme Release build (final tree): exit 0; initialJs 245.32 (warn 245.5), corePrimaryFirstFrame
  56.57 of 56.6, detailsRoute 92.54 of 93, searchRoute 120.81 of 121.
- Acme unit tests (`ng test`, the same port workaround): 9 files, 41 passed.
- Acme E2E `lint` (prettier check) and `typecheck`: ok.
- Acme E2E (container SQL, the Release build above as `TELLMA_E2E_WEBROOT`), `--repeat-each 3
  --retries 0`:
  - `details-axe` "may not edit", chromium and chromium-ar: before the fix 8 passed, 4 failed
    (the reproduction); after it 12 passed.
  - `expression-editor` "dragged", chromium, chromium-ar, firefox and webkit: first run 9 passed,
    3 failed (Firefox, all three: the value fix above); after the fix 11 passed, 1 failed (WebKit,
    before the drop: `goto('/1/customers')` landed on the identity sign-in page and
    `settleSearch` timed out, so the session was not carried, not this change); WebKit alone,
    `--repeat-each 5`: 5 passed.
  - `report-axe` "the pivot's page in each state of its output", chromium and chromium-ar (the
    new centre assertion): 12 passed.
