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
