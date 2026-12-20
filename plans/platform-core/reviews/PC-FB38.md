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
  changes, no write in flight) are unchanged.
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

1. Spec 0024 §4.4 (the recovery reload, as D-477 (2) and D-514 shaped it, with the register's
   0024 §4.4 row) lets only an update check of `none` reload. Now an `unreachable` that comes
   from the update service's own lost chunk reloads too, under the boot side's scope (online, a
   controlling worker). Ahmad's ruling asks the recovery to cover every lost first-party script
   "with no newer app version to blame". This case has no version verdict at all, because the
   checker's own code was lost. The register's row needs this refinement.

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
