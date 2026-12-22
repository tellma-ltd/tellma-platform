# PC-FB38: The warm-up stall: the service worker never controls the page, and two first-visit waits

## Implementer notes

PC-FB38 is a fix batch of three items under D-517, from the nightly triage D-573: **PC-F253**
(warmUp's wait for a controlling worker), **PC-F276** (warm-launch.spec.ts:862, the studio of a
new report) and **PC-F277** (keyboard-only.spec.ts:285, chromium-ar, the import dialog). Base
20910c88. Evidence came from the CI artifacts of runs 50601784934 (Windows shards and
long-flows), 50258697605 (Windows) and 50566301434 (Linux): host logs, traces and the HTML
reports' annotations. All local runs used the Release Acme build on a held e2e host (container
SQL, `--retries 0`).

### PC-F253: two causes, both in the harness; the product registers and claims as specified

The four sightings have two different causes. Neither is the product's registration or claim:
`tmRegisterWorker` registers after the first page is stable, as spec 0024 §5.3-§5.5 says, and the
worker calls `skipWaiting` on install and `clients.claim()` in activate.

**Cause A: warmUp's navigation races the install (dashboard-journeys.spec.ts:536, twice on
Windows).** The journey opens `/1` cold, then calls `warmUp(page, '/1')` at once. The cold
document registers the worker; warmUp's `goto` starts its navigation while the worker is still
installing (the page watch: register at 0.98 s, the navigation at 1.075 s, the worker activated
at 1.081 s). That navigation goes to the network, and `clients.claim()` skips a client that was
not yet execution-ready, so the new document is never controlled for its whole life.
What a user would see: nothing visible. A document loaded during the worker's first install
stays uncontrolled until the next navigation, and its update checks answer `disabled` meanwhile.
The spec accepts that, so no product change.

**Cause B: animation-frame polling in a hidden real tab (hidden-leader-soak.spec.ts:45 on
Windows long-flows, multi-tab-polling.spec.ts:91 on Linux).** The host logs show one `/1`
document and a worker that activated and prefetched its shell. In the failed attempts, the
reports' `tabs` annotation says "The tabs share one window, and none alone is visible", with the
leader recorded as `start hidden focus=false` from its document's start. `page.waitForFunction`
with no `polling` option polls by requestAnimationFrame (playwright-core 1.61.1), and a hidden
tab gets no frames. So the predicate ran once, before control, and never again. Why the leader
was hidden: `launchRealTabs` took `context.pages()[0] ?? context.newPage()` the moment the
DevTools endpoint opened. On a busy machine the browser's own startup tab is not attached yet;
the flow then opens a second tab through the protocol, and the late startup tab can end up in
front of it. A launch probe of 80 launches at 16 workers saw that two-tab state twice, one of
them with a hidden tab.

**Fix (harness only):**
- `client/projects/core/tellma-core-testing/e2e/tm-app.ts`: warmUp's worker step is the new
  `tmAwaitControl`. It polls with `expect.poll`, a timer in the test, never the page's frames.
  It reads the controller and whether the registration's worker is `activated`. When the worker
  is active and the page is still uncontrolled one second later, it reloads once (the active
  worker answers the new document) and waits for the boot state `run` again.
- `distributions/acme/test/Tellma.Distro.Acme.E2E/support/tabs.ts`: `launchRealTabs` waits for
  the browser's startup tab (`waitForEvent('page')`) instead of racing it with `newPage`, and
  brings it to the front.

**Load reproduction, before and after (counts):**

| Run | Before | After |
|---|---|---|
| Forced race: warmUp's `goto` the moment the cold page calls `register()` (scratch spec, chromium, 10 runs, 2 workers) | 5 of 10 failed at the controller wait | 0 of 10 failed; 4 of 10 took the reload |
| Forced hidden leader: a tab in front of the leader, then warmUp (scratch spec, real tabs, 10 runs, 2 workers) | 10 of 10 failed (control came at about 1.2 s; 0 frames ran) | 0 of 10 failed |
| Natural load: the home journey (dashboard-journeys.spec.ts:536), chromium and chromium-ar, `--repeat-each 20`, 8 workers | 4 of 40 failed at the controller wait (tm-app.ts:223) | 0 of 40 failed |
| Natural load: real-tab warm-up (scratch spec, chromium, 40 runs, 8 workers) | 40 of 40 passed | 40 of 40 passed |
| Launch probe: 80 launches of a real-tab browser, 16 workers | 2 of 80 left two tabs (one with a hidden tab) | 0 of 80 (3 hit the late startup tab and waited for it) |

The natural real-tab run did not show the hidden leader on this machine. The forced run and the
launch probe stand in for it. An earlier natural real-tab run at 10 workers, with the scratch
spec's own 20 s step timeout, failed 17 of 40 at later steps (the shell cache and the store) under
that load. That was the scratch timeout, not this signature, so its count is not used. The real
specs keep the 60 s default, which no change touches.

### PC-F276: not the warm-up family; a gap in the recovery reload, fixed in the product

The page was controlled: warmUp had passed. On the warm held open of
`/1/reports/new?root=acme.Customer`, the trace shows chunks failing with `net::ERR_ABORTED` on
a worker-answered document with no answer begun, the PC-F141 Chromium bug. The studio showed
the offline view ("You're offline ... Try again"), and no `tm.sw.recovery-reload` fired. The
failed chunks included BV21A610, the update service's own entry point (identified by its
`tm.sw.*` event names in the trace's response body). `TM_API_UPDATES` maps a failed load of that
entry to `unreachable`, and `tmChunkFailure` reloads only on `none`. So the one lost chunk that
the recovery depends on turned off the recovery.

What a user sees: on a page whose chunk the bug loses together with the update service's, the
offline view appears while the browser is online, until they press Try again (which reloads).

Local reproduction (scratch spec: the studio's on-demand chunks dropped from the worker's cache
and their fetch aborted, during the warm held open):
- Studio chunks only: the recovery reloaded once and the studio drew its picker.
- The update service's chunk too, before the fix: the offline view, with no mark (1 of 1).
- The same, after the fix: one recovery reload (mark `lazy`, reported), and the studio drew its
  picker (3 of 3).

**Fix:**
- `client/projects/core/tellma-core/src/app/tm-chunk-recovery.ts`: an `unreachable` whose cause
  is the update service's own lost chunk follows the boot side's scope. `tmUpdatesLost` checks
  that the browser is online and a worker controls the page, then loads the update entry again.
  The browser keeps a failed module failed, so the second load fails at once; if it fails as a
  module does, the recovery may reload. The guards (one reload per tab per window, no unsaved
  changes, no write in flight) are unchanged. Fix1 (R1-1) renames it `tmUpdatesLostInReach` and
  adds a probe of the server past the worker before the reload.
- `TmSessionHost` (internal) gains `navigator`, typed as the boot side's `TmRecoveryHost`
  navigator, so the check is testable; `TmFakeSessionHost` is online with a controller by
  default.
- The workaround's comment in `boot/tm-script-recovery.ts` and the TSDoc of `tmChunkFailure` and
  `TmChunkRecovery.reload` say so.
- Unit tests in `tm-chunk-recovery.spec.ts`: the reload when the update service's chunk was lost,
  and the offline view, with no reload, when the browser is offline, when no worker controls the
  page, in a browser with no service workers, and when the update entry failed for another
  reason. `tm-session-host.spec.ts` checks the real navigator.

### PC-F277: load on the server; left as a watch

The dialog did not lose a step change. It moves to `check` only after its upload
(`/blobs/import-file`) and the inspect call return. The page watch shows the upload sent at once
and still unanswered after 5.003 s. The shard-3 host log has that upload taking 8355 ms and
ending 499 (the client had gone). Over the same 10 s (08:34:33-43), tenant 2's writes took 5-8 s
each (three `preferences/set` calls: 6.2, 7.5 and 5.0 s) and identity endpoints took 2-4 s, while
reads stayed fast: a write or I/O stall on the Windows runner's LocalDB. The file was read on time
and the dialog did what it should. No code change; it stays a watch.

### Proof runs for items 2 and 3 (`--retries 0 --repeat-each 20`, chromium and chromium-ar)

Both ran on the fixed Release build, with the config's default local workers
(`max(2, cpus / 3)`, 6 on this machine):

| Test | Result |
|---|---|
| warm-launch.spec.ts, "the studio of a new report draws its title row and its problems badge with no shift" | 40 of 40 passed (20 per project) |
| keyboard-only.spec.ts, "an import runs by keyboard alone, from the Export menu to Done" | 40 of 40 passed (20 per project) |

Neither failure reproduces from the test alone: PC-F276 needs the Chromium bug to lose the update
service's chunk, which the scratch reproduction forces, and PC-F277 needs the runner's write
stall.

### Deviations

1. The recovery reload (spec 0024 §4.4 as the register's 0024 §4.4 row amends it, from D-477 (2)
   and D-514). D-477 (2) covers lazy chunks inside a page and says the update check runs first;
   it does not say which of the check's answers may reload. The implementation (PC-F141, with
   PC-FB25's fix) reloads only on `none`, because `none` proves that a controlling worker has
   just reached the server. Now one more case reloads: the check answered `unreachable` because
   the update service's own entry point failed to load as a module does, the browser is online,
   a worker controls the page, a second load of the entry point fails the same way, and a probe
   of `/health/live` past the worker (`ngsw-bypass`, no-store, at most 10 s) succeeds: a 2xx
   answer that was not redirected.
   The other guards are unchanged: one reload per tab per window, no unsaved changes, no write in
   flight. What this no longer proves, unlike `none`: that the worker itself is healthy or can
   reach the server, and that the update service's chunk failed because of the Chromium bug.
   So a degraded worker (safe mode, sending everything to the network) facing a server that
   answers, or a non-Chromium engine whose entry point failed for some other reason while the
   server answers, gets one reload where it got the offline view before. A down server, an
   error status (a restarting server's 503), a redirected answer (a captive portal's) or a
   hanging probe keeps the offline view, with or without a degraded worker. The register's row needs this refinement (fix1 added the probe).

### Open risks

- `tmAwaitControl` reloads the page once. A flow that calls warmUp with in-page state it relies
  on would lose that state, but warmUp's own `goto` already makes a new document, so no caller can
  hold such state.
- The one-second "missed" confirmation assumes the claim reaches an execution-ready document
  within a second of activation. Under extreme load a late claim would only cost a needless
  reload.
- PC-F277 can recur whenever the Windows runner's LocalDB stalls writes. Its 5 s wait is the
  test's own; the fix belongs to the runner or the database, not the dialog.
- Side observation, not changed: `tmSessionCookies` routes the scratch context's landing
  `/tenants` to a stub. The host logs show the app booting in that context all the same, because
  the landing is reached through a redirect, which the route does not intercept. The comment says
  the app must not start there. Worth a row of its own.

### What reviewers should examine hardest

- `tmAwaitControl`'s states, in tm-app.ts: whether `missed` can fire for a document the claim is
  about to take, and whether a navigation in flight is always read as `navigating`, never as an
  error.
- `tmUpdatesLost`, in tm-chunk-recovery.ts: that loading the update entry a second time never
  succeeds where the first failed in a way that would misclassify, and that every non-chunk
  failure keeps the offline view.
- The launch change in tabs.ts: `waitForEvent('page')` relies on the `about:blank` argument
  always opening a startup tab.

## Review 1

I reviewed commit 39d53763 by reading the diff, the touched tests, the specs, and the Playwright
1.61.1 and `@angular/service-worker` sources in node_modules. I ran no builds or tests (D-424). No
CI run can be cited yet: the pc/PC-FB38 push run 50665664397 was skipped, and nightly dispatch
50665771902 was still queued.

Checked, with no finding:
- **PC-F253, cause A.**
  - Angular's worker calls `skipWaiting()` on install. Its activate handler waits on
    `clients.claim()` (ngsw-worker.js:1577-1583), so the claim is done before the worker's state
    reads `activated`. The one-second wait for `missed` therefore cannot catch a claim still on
    its way. The usual path also never reloads: when warmUp is the first navigation, the claim
    takes its cold, execution-ready document.
  - A document uncontrolled under an active worker is the Service Worker spec's claim rule (the
    claim skips a client that is not execution-ready), not a 0024 or 0025 requirement. No product
    defect is hidden.
  - The reload cannot mask a later regression. Before the change, warmUp's second document was
    controlled at creation whenever the worker was already active, so the old wait never tested
    the claim either. The reload happens once. A still-uncontrolled page then fails the poll with
    `Received: "missed"`.
  - A navigation that destroys the document during the in-page wait reads as `navigating`. An
    error thrown by the poll callback (a failed `page.reload`) ends `expect.poll` at once
    (expect.js:12951-12960), which is a clear failure, not a silent pass.
- **PC-F253, cause B.**
  - Swapping `waitForFunction` (polled by animation frame) for `expect.poll` over `evaluate` makes
    the wait independent of frames. The in-page `setTimeout` is not nested, so even a hidden
    tab's intensive throttling only aligns it to 1 s.
  - The tabs.ts expression adds no race. `waitForEvent` subscribes in the same tick that
    `pages()` returns empty, and the client dispatches protocol events asynchronously. On timeout
    the launch fails through the existing `end()` path.
  - Waiting for the startup tab also stops a late startup tab from being taken as `newTab()`'s
    page.
  - The counts support the claims: the home journey went from 4/40 to 0/40, which has p ≈ 0.015
    at the old rate. The forced runs show both mechanisms.
- **PC-F276.**
  - The guards are unchanged and still run after the new await: `#unsaved()` and
    `tmRecoveryAllowed` run inside `reload()`.
  - There is no loop. The same session mark caps the reloads at one per tab per 30 s.
  - Truly offline, with no worker, or with no `navigator.serviceWorker`, the result is `offline`.
  - An `unreachable` from the worker's own ngsw.json fetch reloads the entry successfully, so it
    stays `offline` (the existing `unreachable` case of the it.each).
  - A non-chunk failure of the entry stays `offline`.
  - The `TmSessionHost.navigator` seam is one internal member, and its only implementors are the
    real factory and `TmFakeSessionHost`.
  - The new unit tests drive `tmChunkFailure` and observe reloads and the session mark, so they
    test behaviour.
  - `chunk-retry.spec.ts` blocks service workers and spends the recovery first, so the new path
    cannot change it.
  - The diff touches no other product file, so nothing was trimmed to fit the budget. The size
    figures (@tellma/core 57.28, initialJs 243.83, about +0.06 and +0.08 over the recent
    baselines) are plausible for the code added. Only the PR tier's size:check can confirm them.
- **PC-F277.** The watch conclusion is consistent with the evidence as reported:
  - the dialog moves to `check` only after the upload and the inspect call;
  - the upload took 8.4 s and ended in a 499;
  - writes stalled at the same time while reads stayed fast;
  - I did not read the artifacts myself.
- **Rules.** No PC ids, plans/ paths or spec references appear outside inline comments. TSDoc is
  on every new declaration. Nothing is OS-specific.

### Findings

**R1-1 (minor): the new `unreachable` reload has no proof that the server is in reach, and the
deviation does not say so.**
- Where: `client/projects/core/tellma-core/src/app/tm-chunk-recovery.ts:124-130` and `:160`.
- The current code limits the reload to `none` on purpose (PC-FB25 R1-4's fix): `none` proves that
  a controlling worker has just reached the server.
- `tmUpdatesLost` only reads `onLine` and a controller. A failed second import then counts as
  proof that the bug was at work.
- Failure scenarios:
  - **A degraded worker.** Angular's worker in safe mode sends every request to the network. If
    the server is unreachable while `navigator.onLine` is true (VPN drop, captive portal, server
    restart), the update entry genuinely fails and the second import fails from the module map.
    The document then reloads into the browser's own error page, losing the in-app offline view
    and its Try again. This is the R1-4 scenario, narrowed to a degraded worker.
  - **Firefox and WebKit.** These engines have no such bug, so a genuine failure there costs one
    needless reload before the same offline view.
  - Both cases are bounded by the guards, and unsaved changes stay protected.
- The deviation (commit message and the notes' Deviations 1) also needs fixing:
  - It says the spec "lets only none reload". The `none` limit comes from the PC-FB25
    implementation and the register row, not from the spec's text.
  - The quoted words "with no newer app version to blame" are not in the ruling as recorded
    (D-477, addendum (2)).
- Suggested fix:
  - Reword the deviation. Say that this path, unlike `none`, does not prove the server is in
    reach and uses the boot side's weaker scope. Name the degraded-worker and non-Chromium
    outcomes, so the register row and Ahmad's ruling cover them.
  - Optionally, if the budget allows, add a cheap reachability probe (an `ngsw-bypass` fetch of
    `ngsw.json`) before the reload.

**R1-2 (minor): nothing would fail if the seam stopped mapping a lost entry to `unreachable`, or if
the second import stopped failing.**
- Where: `client/projects/core/tellma-core/src/app/tm-chunk-recovery.spec.ts:109-131`.
- The rig stubs `TM_API_UPDATES` with a fixed answer and stubs `TM_UPDATES_LOAD` on its own.
  The real chain (the seam's `load()` rejects → `unreachable` → the second load rejects → reload)
  is never composed.
- Failure scenarios:
  - Suppose `TM_API_UPDATES` later maps a failed load to `disabled`, or wraps the load with a
    retry. The PC-F276 symptom returns (the offline view while online) and every unit test still
    passes.
  - The browser fact the path depends on, Chromium keeping a failed dynamic import failed, was
    shown only by an uncommitted scratch spec (3 of 3).
- Suggested fix:
  - Add one unit case that uses the real `TM_API_UPDATES` factory with a rejecting
    `TM_UPDATES_LOAD`.
  - Ideally, also commit the scratch reproduction as a second flow in `recovery-reload.spec.ts`:
    the studio's on-demand chunks and the update entry lost during a warm held open.

**R1-3 (minor): `tmAwaitControl`'s `timeout` contract is wrong, and its failure does not say a
reload happened.**
- Where: `client/projects/core/tellma-core-testing/e2e/tm-app.ts:222` and `:261-263`.
- The TSDoc says the timeout bounds the wait "the reload included". After a reload, though, the
  boot-state poll gets a fresh `timeout`, so the step can take up to twice its budget.
- When the reloaded document is still uncontrolled, the failure reads as a plain "the service
  worker controls the page" timeout. Triage cannot tell it apart from a worker that never
  activated.
- Suggested fix:
  - Keep one deadline and give the boot poll only the time that is left, or correct the TSDoc.
  - Put the reload into the poll's message, for example `message: reloaded ? '... (after one
    reload)' : ...`.

**R1-4 (minor): the run list misses tests of the touched code (PLAN.md §7.1 item 4).**
- Where: the commit message's "Tests" paragraph.
- Not run:
  - `recovery-reload.spec.ts` and `chunk-retry.spec.ts`, the PR-tier Chromium specs that drive
    `tmChunkFailure`;
  - `ng test core-testing`, the package that owns the changed `tm-app.ts`;
  - `docs:build` for the touched packages.
- The real-tab specs that use the changed `launchRealTabs` (hidden-leader-soak:45 and
  multi-tab-polling:91) are @nightly. Only the queued dispatch 50665771902 will cover them.
- Untracked scratch files sit in the slot: `specs/zz-*.spec.ts`, `zz-reuse.config.ts` and
  `zz-run.sh` under `distributions/acme/test/Tellma.Distro.Acme.E2E/`. The notes say E2E lint
  already flags them. They can be swept into a fix or integrate commit, or picked up by a local
  Playwright run.
- Suggested fix:
  - Run the two PR-tier specs, `ng test core-testing` and `docs:build`, and list them.
  - Cite the dispatch for the two real-tab specs.
  - Delete the scratch files, or move them out of the worktree, before fix1.

### Responses

- **R1-1: fixed in fix1 ("PC-FB38: fix1 (R1-1 to R1-4)").**
  - The probe is the one the app already sends, so it costs no new request kind:
    `TmApiOnline.reach()` sends the offline banner's `/health/live` probe once, at once, past the
    worker (`ngsw-bypass`, no-store, at most 10 s). Its result counts as a request's would: any
    answer ends an outage, and a failure starts one, so the banner and the probe's backoff stay
    in step. It returns true only for the route's own success, a 2xx answer that was not
    redirected. A restarting server's 503 and a captive portal's redirect therefore keep the
    offline view.
  - `tmUpdatesLostInReach` (it was `tmUpdatesLost`) asks for the probe last: after the online and
    controller checks, and after the second load of the update entry point failed as a module
    does. The probe runs only in the case that used to show the offline view; every other path
    sends nothing.
  - The sizes fit: measured after `pnpm run build` and the Acme Release build, @tellma/core is 57.32
    of 57.5 (57.28 at the impl commit) and Acme initialJs is 243.85 against the 244 warn line
    (243.83). corePrimaryFirstFrame is 55.83 of 56, searchRoute 120.88 of 121, /details 29.45 of
    29.5 and /search 31.92 of 32. No budget was raised. That leaves 0.15 KB under the initialJs warn
    line.
  - The deviation is reworded in the notes (Deviations 1) and in the commit. It now says what
    reloads and under which guards, and what this path no longer proves compared with `none`:
    that the worker is healthy, and that the Chromium bug lost the chunk. It names the two
    remaining extra-reload outcomes: a degraded worker in front of a server that answers, and a
    non-Chromium engine whose entry point failed for another reason. It cites D-477 (2) only for
    what the recorded addendum says (lazy chunks inside a page are covered, and the update check
    runs first). The quoted words do appear in Ahmad's rulings file, but not in the recorded
    addendum, so they are dropped.
  - Tests: `tm-api-online.spec.ts` covers `reach()`:
    - a failure;
    - a 503, which ends the outage but is no success;
    - a redirected 200;
    - a plain 200.

    `tm-chunk-recovery.spec.ts` gains:
    - the probe's request in the reload case;
    - the offline view, with no reload, when the probe fails.
- **R1-2: fixed in fix1 ("PC-FB38: fix1 (R1-1 to R1-4)").**
  - A unit case now runs the app's own `TM_API_UPDATES` factory over a rejecting
    `TM_UPDATES_LOAD`. It checks that the check answers `unreachable`, then that
    `tmChunkFailure` reloads. A seam that maps a lost entry point to anything else, or a load
    that stops failing the second time, fails it.
  - `recovery-reload.spec.ts` gains a second flow. It needs no hand-forced Chromium bug: like
    the first flow, it drops chunks from the worker's caches and aborts the worker's fetch of
    each. It drops the on-demand group's chunks and the update service's entry point, found by
    an event name only that file holds (`tm.sw.register-failed`). It then opens a new
    document of a new report's studio. Expected: one reload (two main-frame navigations), the
    reported mark `lazy`, and the studio's picker drawn.
  - Results: the new flow passed 10 of 10 (5 per project) in the R1-4 run below. Before the product fix, the same steps showed the offline view (the scratch reproduction, 1 of 1).
- **R1-3: fixed in fix1 ("PC-FB38: fix1 (R1-1 to R1-4)").** `tmAwaitControl` keeps one deadline. The control poll gets the step's
  `timeout`, and after a reload the boot poll gets only what is left (at least 1 ms, so it reads
  once). The TSDoc now says the reload and the reloaded document's start share the budget. A
  failure after the reload is rethrown with "The page was loaded again once, as the worker's
  activation left it uncontrolled. Then: ..." ahead of the poll's own message, with the original
  error as its cause.
- **R1-4: fixed in fix1 ("PC-FB38: fix1 (R1-1 to R1-4)").**
  - Runs: all on the fix1 tree, with `--retries 0`.

    | Check | Result |
    |---|---|
    | `recovery-reload.spec.ts` + `chunk-retry.spec.ts`, chromium and chromium-ar, `--repeat-each 5`, one run | 48 of 50 passed |
    | The same, the failing test alone, `--repeat-each 10` | 20 of 20 passed |
    | `ng test core-testing` | 90 of 90 passed |
    | `pnpm run docs:build` | exit 0 |

    - The two failures in the combined run were both chunk-retry.spec.ts:136, "keeps a page's
      action bar usable when its buttons' code fails to load", once per project. In both, the
      report page's `main h1` had not drawn within 5 s: `main` was still empty, and the
      page-watch showed boot `run`. That test blocks service workers, so the new path returns
      before its probe. It does not reach the code fix1 touched, and run alone it passed 20 of
      20. I read the failures as load (50 heavy flows at the default workers); I suggest a
      watch row for it to the orchestrator.
    - The other checks of the brief also ran on the fix1 tree:
      - client lint, typecheck and typecheck:emitted;
      - Acme E2E lint and typecheck;
      - `pnpm run build`, api:check and size:check;
      - the Acme Release build ("Built with 0 error(s) and 0 warning(s)");
      - the Acme unit tests (42 of 42).
    - `ng test core` ran three times on the fix1 tree. None of the runs was clean, and each time
      the trouble was in files that fix1 does not touch:
      - 4980 tests passed, with one unhandled NG0205 from `tm-message-transpiler.ts` during
        `tm-share-dialog.spec.ts`. That is the PC-F257 watch's signature, so this is a second
        local sighting.
      - 4978 of 4980 passed. The failures were `tm-notification-settings.spec.ts` (a 600 ms
        debounce) and `tm-report-studio.spec.ts` create mode (a 4 s wait).
      - 4979 of 4980 passed. The failure was the same report-studio wait, again with the NG0205.

      Run alone, those three files passed 114 of 114. Fix1's own two spec files passed 27 of 27
      alone. The impl commit's full run on this branch was clean (4977 of 4977)..
  - The real-tab specs that use the changed `launchRealTabs` (hidden-leader-soak:45 and
    multi-tab-polling:91) are @nightly. Dispatch 50665771902 on the impl commit covers them; the
    coordinator triages it.
  - The untracked scratch files (`specs/zz-*.spec.ts`, `zz-reuse.config.ts`, `zz-run.sh`) are
    deleted, and `git status` was clean apart from this commit's files before it was made.

