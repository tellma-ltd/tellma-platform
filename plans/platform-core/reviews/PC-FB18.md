# PC-FB18: Report bar room below sm, Windows unit-step connection, and three flakes looked into

## Implementer notes

PC-FB18 is a fix batch of five items (D-517): PC-F229, PC-F203, PC-F158, PC-F224 and PC-F122. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. Two are fixed in commit 1
on `pc/PC-FB18`: **PC-F229** and **PC-F122**. **PC-F203, PC-F158 and PC-F224 are dropped**: none of
their mechanisms could be established on this machine (see each below), and the brief asks for a
proven mechanism rather than a longer wait. Their quarantines and the Windows skip stay as they are.

### What was built

**PC-F229: below sm, the report host's bar room is the compact bar's height**
(`client/projects/core/tellma-core/reports/src/tm-report-host.ts`, styles)

- Cause. The placeholder that holds the parameter bar's room while its chunk loads was one size for
  every width: a label line over an sm field, plus the bar's end padding (66.8 px in English). Below
  sm the bar that lands is its compact form, the sm Parameters button beside its summary (42 px),
  so the output moved up by about 25 px when the chunk landed.
- Fix. The placeholder is sized per breakpoint, from the same tokens the bar uses:
  - below sm: `max(var(--field-height-sm), 1lh) + var(--space-3)`. The compact row centres the
    button and a one-line summary, so it is as tall as the taller of the two. In Arabic the body's
    leading (1.9 at 16 px) makes the summary's line 30.4 px, taller than the 30 px button. The e2e
    caught that: the bar measured 42.39 against a 42 px room until `1lh` was added.
  - from sm, in an assistant's answer: `var(--field-height-sm) + var(--space-3)`. That bar's fields
    are sm with their labels inside, so there is no label line. This case was not part of the item;
    the old single rule over-sized it the same way.
  - from sm, elsewhere: the old rule, unchanged.
  - The `@media (width >= 576px)` is the sm breakpoint from `breakpoints.json`, as the other
    component styles write it.
- Tests:
  - `tm-report-host.spec.ts` 'holds the room of the bar that replaces it while its code loads, below
    sm, from sm, and in an assistant'. It runs page and assistant modes at 390 and 1280 px, with a
    16 px / 2 line so the below-sm room takes the line, not the button. It checks the room against
    the token arithmetic, then that the bar replaces it. The bar's own height needs the app's
    stylesheets, which a unit run does not load, so the comparison of the two is the e2e's.
  - e2e `report-geometry.spec.ts`, 'the host’s own bar': 'the output keeps its box when the bar’s
    code lands' now runs at 1280 (as before) and 390. At 390 the studio shows one pane at a time, so
    the flow waits for the definition to load, then switches the studio's Show toggle to Preview.
    The bar's chunk is held, the room is measured, the chunk is released, and the flow checks that
    the bar comes in its form for the width (`__compact` below sm, `__fields` from it), that the
    bar's height matches the room, and that the output's box is unchanged. The file header comment
    names the below-sm case.

**PC-F122: the Windows unit step's "Cannot connect to the server in 60 seconds"**
(`patches/@vitest__browser@4.1.9.patch`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`,
`client/tools/tests/vitest-browser-client.spec.mts`)

- Mechanism. This is an upstream bug in `@vitest/browser`'s browser client (`dist/client.js`),
  fixed upstream in vitest-dev/vitest#12304 (merged 2026-12-15, in the 5.2 line; 4.1.12 still has
  it).
  - In 4.1.9, each `registerWS()` created a new `openPromise`, and `waitForConnection()` returned
    whichever promise existed when the wait began.
  - When a tester's first WebSocket closed before opening, the client reconnected after 2 s. But a
    wait that began on the first socket stayed on that socket's promise. That promise never
    resolves; it only rejects with the 60 s timeout.
  - So the tester's file never ran, and the run sat until the watchdog ended it.
- Evidence. The log of run 46949828494, attempt 1 (`gh run view --log-failed`) matches this:
  - Three testers on one port: two connected at 42.898 and 42.901, the third at 46.897, which is
    two 2 s reconnects later.
  - At 300 s the watchdog reported "page error: Cannot connect to the server in 60 seconds".
- Fix. A `pnpm patch` of `@vitest/browser@4.1.9` backports #12304:
  - Waits are kept in a `pendingConnections` map until a socket opens.
  - Each socket's `open` listener resolves and clears every pending wait.
  - A wait on an already-open socket resolves at once.
  - The 60 s limit stays per wait.
  - `pnpm-workspace.yaml` declares the patch in `patchedDependencies`, with a comment on why and
    when to drop it. pnpm refuses an install whose patch matches no installed version, so an upgrade
    cannot silently lose it. The lockfile records the patch hash, and
    `pnpm install --frozen-lockfile` passes.
- Test. `client/tools/tests/vitest-browser-client.spec.mts` (in `lint:test`) loads the installed
  `client.js` of every unit-test workspace (the client and Acme's) as a real ES module. It runs
  over a stand-in `WebSocket` and `BroadcastChannel`, under fake timers, and checks two things:
  - A wait that began on a socket that failed ends when a reconnect opens, exactly once.
  - A wait that no socket answers still fails at 60 s.

  Pointed at the unpatched `client.js` (a temporary path swap, then reverted), the first case
  fails in both workspaces. With the patch, all 5 cases pass.
- The watchdog (`vitest-base.config.mjs`) is unchanged. It still ends a run that makes no
  progress, and it still names what was pending.

### Dropped

**PC-F203 (report-journeys.spec.ts:421, `@quarantine`)**

- The test is unchanged and stays quarantined.
- Locally it passed 10 of 10 (chromium-ar, `--repeat-each 10 --retries 0`), so the failure did not
  reproduce.
- The CI page watch (run 48861883248) shows no request or error around the pick. It shows the
  dialog without a grant row 5 s after the option click.
- What I examined in `tm-entity-picker`, without proving any of it:
  - A click commits through `onListboxClick` → `activateActive(domActiveKey())`. That returns
    silently when aria's active option is not the clicked row, or when the row is not among
    `resultItems` (any state other than `results`).
  - The share dialog's `add()` also returns silently for the owner. In Arabic the owner (admin)
    sorts before the sales representative.

  Any of these turns a click on a stale or mis-activated row into a no-op that matches the
  symptom. No trace distinguishes them.
- Next step: let the picker report a click that commits nothing (telemetry or a debug attribute),
  so the next CI failure names the branch taken.

**PC-F158 (expression-editor.spec.ts:89, path-picker-rtl.spec.ts:129 and :209, `@quarantine`)**

- The tests are unchanged and stay quarantined.
- Locally expression-editor :89 passed 10 of 10 (chromium-ar, `--repeat-each 10 --retries 0`).
- The CI page watch (run 47336862720) is a cold boot. It shows:
  - a held `users/me/preferences/set` sent at 4.96 s;
  - a leader sync reporting `changed: me` after 1.8 s;
  - `tm.l10n.locale-changed ar → ar-SA`.

  The telemetry is flushed in a batch at the end, so its order against the Filters popup is lost.
- What can take the textarea away:
  - `ɵTmSearchFiltersForm` folds Advanced only when its `linkedSignal` source changes. That source
    is the `host` input or `focusEditor`; the panels never change the first, and `focusEditor`
    changes only through `toggleFilters`.
  - `TmPopover` closes on Escape, an outside click, focus leaving the panel, or an out-of-band
    detach.
- All the failures are Arabic only. That points at the late locale settle (`ar` → `ar-SA`) or a
  late `me` change re-rendering something that moves focus out of the popup, but I could not show
  it.
- Next step: a page-watch line for the popover's close reason (which path closed it), so the next
  failure names it.

**PC-F224 (multi-tab-polling :110, hidden-leader-soak :71, skipped on win32)**

- The skip stays.
- On this Windows 11 machine, I ran a scratch probe of `launchRealTabs` with the same switches.
  It connects over CDP, opens a follower with `context.newPage()`, reads each page target's window
  through `Browser.getWindowForTarget`, brings the leader to the front, and reads
  `visibilityState`. Results:
  - 5 serial runs: every pair in one window, leader visible, follower hidden.
  - 12 runs in parallel, to load the machine: the same.
  - 3 runs with the leader also opened by `newPage()` instead of the startup tab: the same.
- So the tabs-in-separate-windows shape that PC-FB12 inferred from the runner does not reproduce
  on an interactive Windows desktop.
- My lead is Chrome's choice of window for a new target, which is not documented anywhere I could
  read. `Target.createTarget` navigates a new foreground tab without naming a window, so Chrome
  picks a tabbed browser for it. That choice can depend on the session the runner's desktop runs
  in. I could not read Chromium's source from here to confirm it.
- Two changes would remove the dependence on that choice:
  - open the follower with `window.open` from the leader (with `--disable-popup-blocking`), which
    always opens in the opener's window;
  - assert one window per flow via `Browser.getWindowForTarget`.

  Either needs a dispatched Windows run to show the skip can go, which this batch cannot make.

### Deviations

1. PC-F203 dropped: no mechanism established; the quarantine stays (above).
2. PC-F158 dropped: no mechanism established; the three quarantines stay (above).
3. PC-F224 dropped: not reproducible on an interactive Windows desktop; the win32 skip stays
   (above).
4. PC-F229 also corrects the assistant-mode room from sm. The item named only the below-sm case,
   but the same single rule over-sized the assistant's bar, whose labels sit inside its fields.
5. The `./reports` bundle cap is raised from 20.3 to 20.5 KB for PC-F229's placeholder rules
   (measured 20.33), with a `budgetNotes` entry. See "Budget raise" above.

### Budget raise (PC-F229)

- The first `size:check` failed on the `@tellma/core/reports` cap: 20.33 KB measured against 20.3.
  It measured 20.29 before this batch. PC-F229's placeholder rules are the only change in that
  entry point.
- No smaller form of the fix fits. On the built entry point, gzip -9, against the old single rule:
  - the full fix: +54 B;
  - the same fix without the assistant rule: +56 B;
  - the same through custom properties: +75 B;
  - only a `width < 576px` override, without the `1lh` term: +27 B.

  The margin under the cap was about 10 B.
- On the orchestrator's ruling, under D-501, the cap is raised from 20.3 to 20.5. That is the
  measurement rounded up to the next 0.5 KB, still under the spec's 22 KB. A `budgetNotes` entry in
  `client/projects/core/tellma-core/package.json` says what the rules add and why.

### Open risks

- PC-F122: why a tester's first WebSocket fails on the Windows runner is still unknown. The patch
  makes the reconnect recover instead of stranding the file. If the second socket also fails, the
  wait still ends at 60 s and the watchdog still reports it.
- The patch pins `@vitest/browser@4.1.9`. A Vitest upgrade must drop it once the version includes
  #12304, or redo it; pnpm fails the install otherwise.
- PC-F229's below-sm room uses `1lh`, the placeholder's own line height. It matches the summary
  because both inherit the host's font. A page that styles the summary's font apart from the host's
  would break the match.

### What reviewers should examine hardest

- The patch hunk in `patches/@vitest__browser@4.1.9.patch` against upstream #12304. Check that
  every waiter is settled exactly once, on open or at its own timeout, and that the reconnect's
  `tries` reset is kept.
- The `client.js` loader in `vitest-browser-client.spec.mts`: the module is evaluated fresh per test
  over stubbed globals. Check that it really exercises the installed (patched) file in each
  workspace, and that nothing leaks between cases.
- The placeholder's cascade in `tm-report-host.ts`: the assistant rule from sm sits inside the
  media query with the same specificity as the base rule, and the page rule overrides it by
  `:not(...)`.

### Local checks

- `pnpm run lint` (client): pass.
- `pnpm run typecheck`, `typecheck:emitted`, `tokens:check`: pass.
- `pnpm run lint:test`: pass (54 files, 609 tests, including the new spec).
- `pnpm exec ng test core --include …/tm-report-host.spec.ts`: 55 passed.
- `pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E run lint`: pass.
- `pnpm run build`: pass. `pnpm run size:check`: the first run failed on `./reports` only (20.33
  against 20.3). After the raise to 20.5 it passes (see "Budget raise").
- `pnpm run api:check`, `pnpm run docs:build`: pass.
- Acme unit tests (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client test`, on the
  patched client): 9 files, 41 tests passed.
- Acme Release build: initialJs 245.36 (warn 245.5), corePrimaryFirstFrame 56.60/56.6,
  detailsRoute 92.50/93, searchRoute 120.80/121.
- e2e (`TELLMA_E2E_SQL=container`):
  - `report-geometry.spec.ts`, whole file, chromium + chromium-ar, `--repeat-each 3 --retries 0`:
    30 passed.
  - Its bar test alone, `--repeat-each 5`: 20 passed.
  - report-journeys :421 and expression-editor :89 on chromium-ar, `--repeat-each 10`: 20 passed
    (evidence for the drops, not a fix).

## Review 1

Scope: commit 1, a8ed8658. The review was read-only. Under D-424 I ran no builds, tests, e2e or
size builds, so the test-run claims below rest on the commit message's list. I did not read the
pc/PC-FB18 CI run, because `gh` is not available to this review.

**The upstream comparison was not done.** The brief asked for a line-by-line comparison of the patch
with vitest-dev/vitest#12304. My `gh api` call for the PR's files and source was denied by the
permission check, and the coordinator ruled that `gh api` is forbidden in this run and that upstream
must not be reached another way. One `gh pr view` call succeeded before the denial. It showed only
that the PR is merged (2026-12-15, merge commit 672f9e21) and changes one file,
`packages/browser/src/client/client.ts` (+18/−13). So the patch is judged on its own merits instead,
against the unpatched 4.1.9 `dist/client.js` that is still in this slot's store. That file is
`node_modules/.pnpm/@vitest+browser@4.1.9_vite@_dc0c…/node_modules/@vitest/browser/dist/client.js`,
and its git blob hash is 878fd43d, the patch's `index` pre-image. The patched copy hashes to 7b253ee2,
the patch's post-image.

### Findings

**Blocking: none. Major: none.**

**R1-1 (minor). Below sm, in Arabic, the compact bar is 0.4 px shorter than its room while its
summary is empty, so the output still moves when the bar lands.**
`client/projects/core/tellma-core/reports/src/tm-report-parameter-bar.ts:133-147`, against
`tm-report-host.ts:657-659`.
- The room below sm is now `max(var(--field-height-sm), 1lh) + var(--space-3)`. In Arabic,
  `1lh` is 30.4 px, so the room is 42.4 px.
- The compact row is `display: flex; align-items: center`. Its summary span is a flex item. When
  `summary()` is `''`, the span has no line box and is 0 px tall, so the row is just the 30 px
  button and the bar is 42 px.
- `summary()` is empty whenever no parameter has a supplied or effective value:
  - before the first run answers, when the bar's chunk usually lands, since `ɵeffective` is still
    empty;
  - for the rest of the waiting state, while a required value is missing.
- Failure scenario: an Arabic report page or studio preview at 390 px with no `p.*` arguments. When
  the bar lands, the output moves up 0.4 px. When the run answers and the summary fills, it moves back
  down 0.4 px.
- This also breaks spec 0034 §4.2, which says the bar's height depends only on the field count and
  the width. Here it also depends on whether the summary has text.
- The e2e misses it because its report's summary is never empty when the chunk is released: the
  flow waits for the run to settle first.
- Suggested fix: give the compact row `min-block-size: 1lh` (or give the summary span
  `min-block-size: 1lh`). The compact bar is then `max(30 px, 1lh)` tall whatever the summary says,
  matching the room's formula exactly. Those bytes land in the bar's own lazy chunk (2.5 KB
  ceiling, measured 2.11), not in `./reports`.
- Suggested test: an empty-summary case in the 390 px e2e. Release the chunk before the run answers,
  or use a parameter without a default. Alternatively, a unit check at 16 px / 2 that the compact
  row is 32 px tall with an empty summary.

**R1-2 (minor). Deviation 4's assistant room from sm is never compared with the bar it stands in
for.** `tm-report-host.spec.ts:1056-1104` and `report-geometry.spec.ts:239-281`.
- The unit test checks the placeholder against token arithmetic only: 'control' at 1280 px in
  assistant mode. It then checks that the bar replaces it, but not that the two heights are equal.
- The e2e compares the real bar with its room only in the studio preview, which is page mode.
- By reading, the rule is right today:
  - the assistant's fields pass `size: 'sm'` and drop the label, so their stand-in is the 30 px box;
  - the ghost Reset button resolves to `sm` from sm through `ɵtmControlSize`, so it is 30 px;
  - the row is therefore 30 px, plus the 12 px end padding.
- But nothing fails if either part changes. For example, a label-inside field that grows a floating
  label, or Reset taking an explicit size, would silently bring back the jump this item fixes, in
  assistant answers only.
- Suggested fix, either of:
  - a unit case that renders the bar in assistant mode at 1280 px with the token stylesheet
    (`tokens()` already emits it), and compares the bar's height with the room's;
  - a short e2e on the assistant surface, if one exists in Acme.

**R1-3 (minor). The three drops follow D-517, but two of them are now repeat drops, and both name
a cheap diagnostic step that neither batch took.** LEDGER rows PC-F203 and PC-F158, and "Dropped"
above.
- PC-F203 was dropped from PC-FB07 and now from PC-FB18. PC-F158 was dropped from PC-FB12 and now
  from PC-FB18. Every time the reason was the same: not reproduced locally, needs a CI-side probe.
- This batch's notes again name the probe:
  - for PC-F203, report a picker click that commits nothing, recording which silent return it took;
  - for PC-F158, record the popover's close reason in the page watch.
- PLAN.md §6 runs `@quarantine` tests nightly in their own non-blocking job. A probe landed in a
  batch would therefore name the failing branch on the next nightly failure, without un-quarantining
  anything.
- The evidence does support each drop as such:
  - 10/10 local passes on chromium-ar for each;
  - the CI page watches cannot order the telemetry against the popup;
  - PC-F224 cannot reproduce on an interactive desktop: 20 probe runs, always one window.
  Lifting PC-F224's skip needs a Windows nightly run, which a PR-tier gate does not give (the specs
  are `@nightly`).
- The quarantines are untouched: report-journeys :421, expression-editor :89, path-picker-rtl :129
  and :209 keep `@quarantine`, and multi-tab-polling :93 and hidden-leader-soak :44 keep their
  `win32` skips.
- Suggested fix, for the orchestrator: when PC-F203 and PC-F158 next go into a batch, scope them as
  "add the probe" (the debug telemetry the notes describe) rather than "root-cause". Otherwise a third
  drop is likely.
- Nit: the LEDGER Flaky row still says report-journeys `:429`; the test is at `:421`.

### Checked without findings

- **PC-F229 CSS cascade** (`tm-report-host.ts:654-671`):
  - `@defer`'s `@placeholder` renders as a direct child of `tm-report-host`, so the `>` selector
    matches.
  - The `:not(--assistant)` rule (0,3,0) outranks the in-media base rule (0,1,0), which in turn
    follows and overrides the global base rule.
  - `(width >= 576px)` matches `breakpoints.json`'s sm and `TmBreakpoints.atLeast('sm')`, which is
    viewport `matchMedia`, the same signal that decides whether the bar shows fields or the compact
    row. The form the bar renders therefore always agrees with the room's rule.
  - Card mode with `showParameters` takes the label rule from sm, which is correct because its
    fields have outside labels. Widget mode never shows the bar.
  - `lh`, `max()` and media range syntax are supported by all target browsers. The range syntax is
    already used in `tm-app-bar.ts:620` and `tm-search-page-field.css:55`.
- **The room matches the bar below sm, from sm and in both languages** (apart from R1-1):
  - Below sm, the Parameters button is explicitly `size="sm"` (30 px). A non-empty summary is one
    nowrap line of `1lh`. `1lh` resolves on the placeholder from the same inherited line height the
    summary has.
  - From sm in page mode, nothing changed: label line + `--field-label-gap-sm` + 30 px + 12 px.
    This matches the field stand-in at the default `sm` step.
  - The assistant case is covered under R1-2.
- **The new tests fail without the fix.** Against the old single rule:
  - the 390 px e2e case would measure about 65 px of room against a 42 px bar in English, and more in
    Arabic, so `toBeCloseTo` fails;
  - the unit cases 'line' at 390 px and 'control' at 1280 px (assistant) would both fail;
  - the 1280 px page case pins the unchanged rule.
- **D-540 budget raise** (`client/projects/core/tellma-core/package.json`, `./reports` 20.3 → 20.5):
  - The ceiling is the measured 20.33 rounded up to the next 0.5 KB, under spec 0034's 22 KB, as
    D-501 allows with a budgetNotes entry and a reviewer check.
  - The new budgetNotes sentence describes the change accurately: compact form below sm, the taller
    of the sm control and a text line, the labelled and label-inside lines from sm, and the old
    single size. Its "Savings sought" matches the implementer's measured alternatives (+27 B partial,
    +75 B with custom properties, against about 10 B of room).
  - I found no cheaper correct form:
    - dropping the from-sm assistant rule leaves the assistant room 0.4 px off in Arabic, and the
      implementer measured it at +56 B anyway;
    - any form that is correct below sm needs both the media query and the `1lh` term, and the
      placeholder's CSS must ship in `./reports` because it shows before the bar's chunk loads;
    - R1-1's fix goes to the bar's chunk and does not touch this ceiling.
  - No Acme Release budget moved (initialJs 245.36 of 245.5 warn).
- **PC-F122, the patch on its merits** (`patches/@vitest__browser@4.1.9.patch` against unpatched
  4.1.9 `dist/client.js:419-461`):
  - Unpatched, `registerWS()` makes a fresh `openPromise` per socket, with a 60 s timer that starts
    when the socket is created. `waitForConnection()` returns whichever promise exists when the
    wait begins.
    - A wait taken on a socket that closes unopened is never resolved by the reconnect's socket. It
      rejects at 60 s, which is the reported mechanism.
    - Also, every socket that closes unopened leaves an un-awaited promise that rejects at 60 s. If
      no wait took it, that is an unhandled rejection with the same "Cannot connect to the server in
      60 seconds" text, so a page error can appear even after a reconnect succeeded.
    - The patch removes both: no promise or timer exists unless a wait is pending.
  - Patched:
    - Each wait is a promise whose `resolve` is a key in `pendingConnections`, with its own 60 s
      timer started at the wait.
    - Every socket's `open` listener clears each timer, resolves each wait and empties the map. A
      timer that fires deletes its key first and then rejects. So each wait settles exactly once,
      by open or by its own timeout, never both.
    - A wait on an already-open socket returns a resolved promise. The listener is attached
      synchronously after `new WebSocket(...)`, so no `open` is missed.
    - `tries = reconnectTries` on open is kept, so the reconnect budget still resets.
    - The `message` and `close` listeners are byte-identical to the original.
    - A normal connect (one socket opens) resolves every pending wait, as before.
    - A reconnect after an open socket drops resolves waits taken in the gap on the next open.
    - With every retry exhausted, waits still fail at 60 s.
    - Behaviour change: the 60 s now counts from the wait, not from the socket's creation, which
      only lengthens a late wait. This is benign.
  - `WebSocket.OPEN` (static) replaces `ctx.ws.OPEN`; both are 1 in the DOM, and the stand-in
    defines both.
  - The patch is scoped to `dist/client.js` of a dev-only test dependency. The lockfile change is the
    `patchedDependencies` hash and the `@vitest/browser` snapshot key of its one dependent,
    `@vitest/browser-playwright`. The file is LF by `.gitattributes` (`* text=auto eol=lf`), so its
    hash is the same on Windows and Linux.
- **The pin fails loudly on an upgrade.** `pnpm-workspace.yaml` names the exact `@vitest/browser@4.1.9`.
  - pnpm 11 (`packageManager: pnpm@11.9.0`) fails an install whose patch matches no installed
    version (`allowUnusedPatches` is off by default, and the workspace doesn't set it or
    `ignorePatchFailures`). An upgrade of the catalog's `vitest`/`@vitest/browser-playwright` to
    another version therefore stops at install rather than dropping the patch. I did not run an
    install to confirm this (D-424).
  - The lint:test spec is a second guard. It reads whichever `client.js` each workspace's provider
    resolves, so it fails if any still-buggy 4.1.x is installed unpatched, for example if someone
    drops the patch on an upgrade to 4.1.12. It passes once a fixed release (5.2+) is in.
- **The lint:test spec fails on the unpatched file** (`client/tools/tests/vitest-browser-client.spec.mts`).
  - Traced against the unpatched source: the wait taken on socket 1 holds socket 1's promise.
    `fail()` schedules the reconnect, and socket 2's `open()` resolves only socket 2's promise, so
    `settled` is never called and line 146 fails.
  - The second case (the 60 s limit) passes on both versions, which is right for a guard against
    regression.
  - Isolation holds: `?load=n` evaluates a fresh `client.js` per test; the globals are restubbed and
    `FakeSocket.made` reset in `beforeEach`; real timers are restored in `afterEach`. The unpatched
    stray timer dies with the fake clock, and its promise has a handler.
  - It resolves the client through each workspace's installed provider, so it reads the snapshot the
    lockfile links (the patched one), not the stale unpatched directory left beside it in this slot.
  - TSDoc is on every declaration.
- **AGENTS.md and PLAN.md §7.1:**
  - TSDoc and inline section comments are present in all three source files.
  - No spec, PC id or decision id appears in code comments, test names or budgetNotes text added
    here.
  - Paths use `join` and `pathToFileURL`, so they work on both OSes.
  - No new project, so no README is needed.
  - The tests the change touches are listed in the commit message: lint:test, the host's unit file,
    Acme unit tests on the patched client, and report-geometry on chromium and chromium-ar. This
    satisfies §7.1 item 4.
- **WATCHLIST and other specs:**
  - The WATCHLIST's c10 and 0034 sections and its 0025 notes raise nothing about the placeholder or
    the test tooling.
  - Specs 0033 (sharing), 0006 (entity picker), 0030 (search filters) and 0025 (multi-tab
    leadership) are touched only by the dropped items. No code under them changed, so there is
    nothing to check for conformance there.

### Responses

**R1-1: fixed in fix1.**
- `.tm-report-parameter-bar__compact` now has `min-block-size: 1lh`. The compact row is
  `max(30 px, 1lh)` tall whether or not the summary has text, which is exactly the room's formula.
  The bar's height therefore no longer depends on its summary (0034 §4.2).
- The bytes land in the bar's lazy chunk; `./reports` is unchanged. size:check passes on every
  entry (figures below).
- Test: the host unit test 'holds the room of the bar that replaces it while its code loads…' now
  lets the bar land in every case and compares its rendered height with the room it replaced.
  - In the below-sm cases (page and assistant, 390 px, 16 px / 2 line), it first checks that the
    summary is empty, since no value is supplied before a run answers.
  - With `min-block-size: 0` in place of the fix, the test fails at its first below-sm case: "page at
    390: expected 34.546875 to be close to 44". The row drops to the unstyled button's height. With
    the fix, all 55 tests in the file pass.

**R1-2: fixed in fix1.**
- The same test now compares the assistant answer's room from sm (1280 px) with the bar's
  rendered height, not with token arithmetic alone.
  - The fields' sm stand-ins, their inside labels and the bar's own rules come from the components'
    styles, which the unit run loads, so a field that grows a floating label or an outside label
    fails it.
  - Reset's height comes from the app's button stylesheet, which a unit run does not load. The test
    therefore also checks that the bar's button resolves to sm (`tm-button--sm`), so Reset taking
    another size fails it too.
- The same height comparison now also covers page mode at 390 and 1280 px.
- Acme has no assistant surface, so there is no e2e for this case.

**R1-3: no code change.** Agreed. The coordinator is re-scoping PC-F203 and PC-F158 in the ledger
to "add the CI probe" for their next batch: for PC-F203, a picker click that commits nothing
reports which silent return it took; for PC-F158, the page watch records the popover's close
reason. The Flaky row's `:429` → `:421` nit belongs to the same ledger update.

**fix1 checks:**
- lint, typecheck, tokens:check: pass.
- `ng test core` on `tm-report-host.spec.ts`: 55 passed.
- build and size:check: every entry passes. `./reports` is 20.33 of 20.5; the tm-report-parameter-bar
  chunk is 2.35 of 2.5 (was 2.34).
- Acme Release build: budgets hold (initialJs 245.36, corePrimaryFirstFrame 56.60, detailsRoute
  92.51, searchRoute 120.81).
- report-geometry, whole file, chromium + chromium-ar, `--repeat-each 3 --retries 0`: 30 passed.

## Integration

Merged origin/platform-core at 31abc228 (PC-FB14, PC-FB15, PC-FB16, PC-FB17) with no conflicts.
- `./details` (29.5) and `./reports` (20.5) are separate budget lines, and both budgetNotes stand.
- `pnpm install --frozen-lockfile` passes with the @vitest/browser patch applied.

Budgets on the merged tree:
- size:check, all entries ok:
  - core 58.16 of 58.2;
  - `./details` 29.37 of 29.5;
  - `./reports` 20.34 of 20.5;
  - tm-report-parameter-bar chunk 2.35 of 2.5.
- Acme Release:
  - initialJs 245.37 (warn 245.5);
  - corePrimaryFirstFrame 56.60 of 56.6;
  - detailsRoute 92.29 of 93;
  - searchRoute 120.48 of 121.

Checks on the merged tree:
- lint, typecheck, typecheck:emitted, tokens:check: pass.
- lint:test: 609 passed.
- api:check, run alone after the build: pass. An earlier run in the same chain read the pre-merge
  dist and reported drift in core.details.
- Unit suites: report host (55); report host page and report page (57).
- build: pass.

e2e, report-geometry and pivot-rtl, chromium + chromium-ar, `--repeat-each 2 --retries 0`:
- Parallel runs (6 and 2 workers) each failed one report-geometry flow outside the host's-own-bar
  describe: 'the first load…' and then 'a language switch…'.
- Both failures have the same shape, the localhost service-worker stall that the e2e README
  describes:
  - right after the worker activated during the navigation to `/1/reports/1000`, the page made no
    request for 15 s;
  - `main` stayed empty;
  - a chunk sat unanswered behind the worker.
- Run serially (`--workers 1`), as the README advises for this stall: 36 of 36 passed.

### CI fixes (core primary first frame)

CI failed the Acme Release build's corePrimaryFirstFrame: 56.60 KB, over the 56.6 KB line (57,958.4
bytes). The branch's core primary code is byte-identical to the base's (174,336 bytes raw). The
overrun was hash churn in the lazy chunks' names, which left the base at the line too (57,956 B
locally). Per the ruling, the fix takes real savings instead of raising the line.

**The change.** The production build drops dev-only checks that were in the first frame. Nine checks
in the primary threw or warned only when the app runs in development mode. Each read that mode at
run time, through the API host's `devMode()` or `TM_DEV_MODE`; both default to Angular's
`isDevMode`. So the production build kept the check, its message and the constants it tests, even
though none of it could run in production. Each check now tests `ngDevMode` first, as the
primary's other dev checks already do (banners, page registry, page contexts, localization,
shortcuts, entities, support). A production build defines `ngDevMode` as false, so the optimizer
removes each check whole.

- `tm-http-api.ts`, six checks:
  - a send over 16 KB;
  - a GET with a body;
  - malformed confirmation keys (`MAX_CONFIRMATIONS` and `CONFIRMATION_KEY` go with it);
  - a non-idempotent read;
  - a tenant route with no tenant;
  - a URL that is not a local path.

  The `dev` local is gone. Each check reads the host's mode itself, behind the `ngDevMode` test.
- `tm-urls.ts`, three checks: an entity with no route, a builder outside a tenant, and the dropped
  query entry's `console.warn`.

**Why behaviour is unchanged:**
- In production, `isDevMode()` is already false, so every guarded branch was dead code. Each
  production fallback (return, `null`, the `TmApiError`, the picker URL, a silent drop) still runs
  as before.
- In development, and in unit tests, `ngDevMode` is set, so the guard is transparent.
- Specs that set the host's or `TM_DEV_MODE`'s answer to false still reach the production half.
- Moving `body != null` and `read && !idempotent` after the mode test only reorders
  side-effect-free reads.
- No messages, public members or exports change.

**Bytes**, measured as `measurePrimary` does: the attributed primary code of the initial files,
gzip-9, local Release builds.

| Tree | Before (raw / gzip) | After (raw / gzip) | Saved (gzip) | Headroom under 57,958.4 |
| --- | --- | --- | --- | --- |
| Base 31abc228 | 174,336 / 57,956 | 173,374 / 57,528 | 428 | 430.4 |
| Branch | 174,336 / 57,957 | 173,374 / 57,531 | 426 | 427.4 |

The Acme build's own table: corePrimaryFirstFrame 56.18 of 56.6, and initialJs 244.90 (it was 245.37).

Checks on the fix:
- lint, typecheck, typecheck:emitted, tokens:check: pass.
- api:check, run alone after the build: pass, with no API surface change. No export was removed or
  added.
- Unit suites:
  - `tm-http-api.spec.ts` and `tm-urls.spec.ts`: 215 passed.
  - Their development-mode cases still throw, among them the GET body, the 16 KB send, the
    non-idempotent read, the missing tenant, the foreign URL and the builder outside a tenant.
- build: pass.
- size:check: all ok.
  - core 57.74 of 58.2 (58.16 before); the library's linked measure drops the same checks.
  - `./details` 29.37 and `./reports` 20.34.
- Acme Release build:
  - corePrimaryFirstFrame 56.18 of 56.6, i.e. 57,531 B, with 427.4 B under the line;
  - initialJs 244.90 (warn 245.5);
  - searchRoute 120.49 of 121;
  - detailsRoute 92.30 of 93.
- e2e, chromium, `--retries 0`, shell-axe, tenant-shell and warm-launch:
  - The parallel run: 29 passed. The two pinned known-gap tests in warm-launch fail as expected.
  - It also failed shell-axe's two desktop dialog tests, both on 60 s timeouts. One stalled in the
    warm-up's "the service worker cached its shell group"; the other had its page closed at the
    timeout. This is the localhost service-worker stall.
  - shell-axe rerun serially (`--workers 1`): 4 of 4 passed.

## Review of CI fixes (32c24fbb)

Read-only review of the nine `ngDevMode` gates in `tm-http-api.ts` (6) and `tm-urls.ts` (3). Verdict:
0 blocking, 0 major, 4 minor. The change is behaviour-neutral in every build this repo makes.

What was checked and holds:
- Before the change the run-time mode came from `TM_API_HOST.devMode` (factory: `isDevMode`,
  `tm-api-host.ts:66`) and `TM_DEV_MODE` (factory: `isDevMode`, `tm-dev-mode.ts:16-19`). Angular's
  `isDevMode()` is `typeof ngDevMode === 'undefined' || !!ngDevMode` (core.mjs:3335). Outside specs
  nothing provides either token (the only non-spec provider is `tm-leader.testing.util.ts:338`), and
  `TM_DEV_MODE` is not exported. So in an optimized build, where the CLI defines `ngDevMode` as
  `false`, every one of the nine checks was already off; the new gate only lets the build see that.
- The two expressions could differ only where `ngDevMode` is undefined at run time. Angular core runs
  `initNgDevMode()` at module load (`_pending_tasks-chunk.mjs:868`) when the build leaves `ngDevMode`
  undefined, and both files import `@angular/core`, so that state never reaches these checks. There is
  no SSR, no `define` in `angular.json`, and neither `tellma-core-tools` nor `tellma-core-testing`
  imports either file.
- None of the nine is a real guard. Each sits in front of a production fallback that is unchanged:
  `#local` still throws `TmApiError` `invalid-url` before any request (no foreign origin, no dot
  segment); `#tenantOf` still throws `no-tenant`; the 16 KB send is still dropped; a non-idempotent
  read still runs with `retried: false`; `noTenant` still answers `/tenants` with its telemetry
  event; `summary` still answers `null`. Only the development `Error` and its message go.
- Folding `const dev` into three `this.#host.devMode()` calls is side-effect free (the real host's
  `isDevMode` and the fake's `dev` field are both pure).
- The local `declare const ngDevMode: unknown` shadows Angular's global
  `null | NgDevModePerfCounters` in module scope, and matches `tm-banners.ts`, `tm-page-registry.ts`,
  `tm-localization.ts`, `tm-shortcuts.ts` and the rest of the primary. It emits nothing and
  `api:check` reports no drift.
- Unit specs run unoptimized, so `ngDevMode` is the truthy counters object and the development
  throws still fire: confirmations (spec:295), GET body (spec:315), no tenant (spec:322), foreign URL
  (spec:352), non-idempotent read (spec:393), 16 KB send (spec:1587); urls outside a tenant
  (urls spec:71) and an entity with no route (urls spec:78). No spec sets `ngDevMode`. The production
  halves switch off through `rig.host.dev = false` / `TM_DEV_MODE`, which the new `&&` still honours.
- The README's development/production statements (lines 603-611) stay true.

S1 (minor). `client/projects/core/tellma-core/src/urls/tm-urls.ts:508-513`: the `#report` sink is the
one gated check with no spec in either mode. `tm-urls.spec.ts:130-137` call `parseList` but never spy
on `console.warn`. Failure scenario: a later edit inverts or drops the gate (or the
`tmParseSearchQuery` sink wiring) and development stops warning about a dropped query entry, or
production starts logging it, and nothing fails. Fix: add a spec that spies on `console.warn`, calls
`parseSearch` with an invalid parameter, expects one warning in development and none under
`TM_DEV_MODE` false.

S2 (minor). `client/projects/core/tellma-core/src/api/tm-http-api.spec.ts:295-300, 315-318`: the
confirmations check and the GET-body check have development tests only. In production a GET's body
is silently dropped (`tm-http-api.ts:539`), and malformed confirmations go out verbatim in
`Tellma-Confirm` (`tm-http-api.ts:531-533`, so `['A,B']` reaches the server as two keys). That is
not a regression: those checks never had a production half. Failure scenario: no test pins what
production does, so a change to either fallback passes unnoticed. Fix: add the two production halves
with `rig.host.dev = false`, asserting the GET is sent with no body and the header as sent.

S3 (minor). `client/projects/core/tellma-core/src/api/tm-api-host.ts:45` and
`client/projects/core/tellma-core/src/app/tm-dev-mode.ts:12-15`: the TSDoc still says the host's
`devMode` decides "where a misuse of the layer throws", and that `TM_DEV_MODE` is the mode
"unless a spec provides another answer". After this change both only narrow: an optimized build
ignores a `true` answer. Failure scenario: someone provides a host or `TM_DEV_MODE` answering `true`
to get the strict checks in a production bundle (a staging diagnosis) and gets silence, with docs
that say otherwise. Fix: add one clause to each, such as "the checks also need a development build,
so an optimized build ignores a `true` answer".

S4 (minor). `client/projects/core/tellma-core/src/urls/tm-urls.ts:36-38` (also
`tm-http-api.ts:60-61`): the added inline comment begins "Its development checks", but the sentence
before it is about `preload`, so the antecedent reads as `preload`. Failure scenario: a reader looks
for checks in `preload` and misses the three in `TmUrlResolver` and `#report`. Fix: "The URL
builders' development checks test `ngDevMode` ..." (and "The layer's development checks ..." in
`tm-http-api.ts`).

### CI fixes 2 (warm-launch :383 flake)

CI 50009318591 on 32c24fbb failed one test, then passed it on retry. The test was acme-client ubuntu
shard 3, chromium-ar, warm-launch.spec.ts:383, "a role's page and the Invoicing settings tab show
their title row, toolbar and labels within a second with every server request held".
`detailsShownAt` timed out at 60 s on `/1/settings/invoicing`.

**Mechanism, from the page watch:** a lazy chunk aborted on the live document, the PC-F223 /
PC-F141 shape.
- The service worker was fresh: installed and activated at 1.1 s of the run.
- The held launches ran under `holdNetwork`: roles at 6.1 to 8.3 s, then settings at 8.9 s and
  9.6 s.
- The last document (loader 9F1996F1…) committed at 9.66 s.
- At 9.988 s that document's request for `chunk-3CE9PGMS.js` failed `net::ERR_ABORTED`. DevTools
  says "still the page's document; no answer had begun, 0 bytes received". No navigation followed,
  so this was not a departing document's abort.
- The route host then showed its offline view. The watch's visible text is the Arabic "You're
  offline / Check your connection, then try again. / Try again", and `tm.page.visit` reports
  `outcome: "error"`.
- Nothing retries a route's failed load, so the title, Edit and label never showed. The other 9
  unanswered requests are the test's own held server calls.

**This batch, ruled out:**
- 32c24fbb's hunks change only the `if` conditions in front of nine `throw new Error` /
  `console.warn` branches. None touches a request, a URL, a header or a fetch.
- Those branches ran only when `isDevMode()` was true, and a production build makes it false. So the
  e2e build's control flow was already identical before the change; the second review of 32c24fbb
  reached the same verdict.
- The failed request is a script chunk the router imports, which never goes through `TmHttpApi`.
  The server requests in the watch are the same set the passing launches make: user, distribution
  info, inbox and assignments summaries, sync, hub negotiate, preferences, telemetry.
- The same test passed on retry in 13.2 s on the same build. It also passed in the local smoke
  run on 32c24fbb (chromium).

**The page action bar (PC-FB17), ruled out:**
- `detailsShownAt` waits for `.tm-details__edit`. That button is the details frame's toolbar button
  (tm-details-frame.ts), rendered only when the header is not compact.
- `tm-page-action-bar` renders only in the compact header, and none of its buttons, stand-in or live
  fallback, carries that class. So the bar's stand-in hiding cannot hide the Edit the test waits for.
- The warm-up `toBeVisible()` on the same page passed, so this page's header is not compact.
- In the failure, the whole route was the offline view, not a page with a missing control.

**Fix:** quarantined the test (`@quarantine`, with a comment naming the symptom), the way :474,
:506 and :732 are. The root cause stays with PC-F223 / PC-F141.

Checks:
- E2E lint (prettier) and typecheck: pass.
- The quarantined test alone (`warm-launch.spec.ts:386` once the comment moved it), chromium-ar,
  `--retries 0 --workers 1`: 1 passed.

### CI fixes 3 (route.fetch resets, D-544)

CI 50015918163 on 378a3686 failed one test, then passed it on retry. The test was acme-client
ubuntu shard 3, chromium-ar, layout-shift.spec.ts:177, "with the worker blocked › the view toggle
replaces its stand-in with zero shift (icons only)".

What failed:
- `holdChunks`'s route (support/acme.ts:501) called `route.fetch()` for
  `GET /chunk-YVSKZRY7.js`, which failed with "socket hang up" before any answer.
- That is Node's ECONNRESET from Playwright's own HTTP client.
- The chunk never reached the page, so the customers heading never showed.

This is the third sighting of the reset. Per the ruling, the harness retries it, and the test is
not quarantined.

**Playwright 1.61.1 (installed):**
- `Route.fetch` takes `maxRetries`. Its documentation: "Currently only `ECONNRESET` error is
  retried. Does not retry based on HTTP response codes … Defaults to `0`".
- `_sendRequestWithRetries` in `lib/coreBundle.js` rethrows any error whose code is not
  `ECONNRESET`. It waits 250 ms before the one retry.

**The change:** `maxRetries: 1` on every `route.fetch` in the Acme e2e harness that fetches an
idempotent GET, each with a one-line comment naming the cause.
- `support/acme.ts` `holdChunks`: `**/*.js`.
- `support/attention.ts` `serveNewerVersion`: `/ngsw.json`.
- `specs/chunk-retry.spec.ts`: the chunk route.
- `specs/launch.spec.ts`: `/bff/user`.
- `specs/support.spec.ts`: `/api/distribution-info`.
- `specs/tenant-shell.spec.ts` `reportServerBuild`: it routes every server path, writes included.
  So it retries only when the request's method is GET; any other method gets `maxRetries: 0`, as
  before.

These calls are left unchanged, since they fetch POSTs:
- `support/shell.ts` (`client/sync`);
- `support/transfer.ts`, twice (`inspect-import`, `imports/get`);
- `specs/details-reload.spec.ts` (the save);
- `specs/display-name-bidi.spec.ts` (`sales-invoices/query`);
- `specs/pivot-geometry.spec.ts` (`reports/run`);
- `specs/search-axe.spec.ts` (`customers/query`).

The client workspace's own e2e harness has no `route.fetch`. tenant-shell:168 stays quarantined.

Checks:
- Acme E2E lint (prettier) and typecheck: pass.
- layout-shift.spec and tenant-shell.spec, chromium + chromium-ar, `--retries 0`:
  - Parallel: 27 passed, 2 skipped by design (:288), 1 failed.
  - The failure was layout-shift :228 (chromium-ar), "the support dialog moves nothing…": the
    session menu never opened.
  - Its page watch shows the localhost service-worker stall. The worker started at 4.28 s, and 13
    lazy-chunk GETs sent from 4.8 to 5.3 s by the page itself (not through any route of the
    harness) sat unanswered for 5.6 s.
  - That test has no `route.fetch`, so the change cannot touch it.
  - Serial (`--workers 1`): 28 passed, 2 skipped by design, 0 failed. tenant-shell:168, still
    tagged `@quarantine`, ran and passed in both runs.
