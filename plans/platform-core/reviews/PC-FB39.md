# PC-FB39: The 412 page-read retry on Windows after PC-FB37, and the warm launch's early sweep

## Implementer notes

PC-FB39 is a fix batch under D-517 with two items: **PC-F278** (updates-network.spec.ts:205,
from D-575) and **PC-F273** (store-boot.spec.ts:96, added by D-576). It has no CHECKPOINTS.md
entry; the LEDGER rows, D-575, D-576 and the brief scope it. Base 53628477 (code 8b0cd3ce).

Every local e2e run below used `TELLMA_E2E_SQL=container` and, where a build is named, the Acme
Release build served through `TELLMA_E2E_WEBROOT`. Scratch probes (not committed) ran beside the
real tests.

### PC-F278: not PC-FB37; the test moved the clock before the page had started the 30 s

**Bisect** (`updates-network.spec.ts:205 --project chromium --retries 0 --repeat-each 20
--workers 2`, CI's two workers):

| Build | Failures |
|---|---|
| 20910c88 (before PC-FB37) | 0 of 20 |
| 3440a947 (PC-FB37 fix1) | the same tree as head outside `plans/` (`git diff 3440a947 53628477 -- . ':!plans'` is empty), so the head run stands for it |
| 53628477 (head) | 0 of 20 |

The failure does not reproduce in isolation on either side, so the bisect alone cannot clear or
blame PC-FB37. The mechanism does, and it is the same on both sides.

**PC-FB37 cannot reach this page.** `hurryPreload()` acts only when a preload is waiting, and the
grid arms one only when it is editable (a `field` binding) or has a popup column. The search page's
grid binds `[data]` and marks every column `[readonly]="true"` with no popup editor, so it never
preloads `./grid-editing` and the press/focus hook is a no-op. The probe also recorded every
`focusin`: none reached the grid in 48 runs.

**What fails.** The probe wrapped the page's `setTimeout` and recorded each timer's delay, the
page clock at arming and the arming stack, beside the test's own steps (24 runs each at
`--workers 8`). The retry's wait (`TmHttpApi.#wait`, the one 30 000 ms timer set inside a
`Promise` in `main-*.js`) was armed 100-380 ms after the route refused the read, and only
**2-99 ms of page time before the test's `fastForward(28_000)`**:

| Build | Margin min / median / max | Armed after the fast-forward |
|---|---|---|
| 20910c88 | 2 / 22 / 99 ms | 0 of 24 |
| head | 2 / 27 / 70 ms | 0 of 24 |

The test waited only for the 412 to reach the network (`waitForResponse`), then fast-forwarded at
once. The page judges the refusal afterwards: it reads the body, loads the `tm-api-verdict`
chunk through the service worker, compares the builds and only then emits `tm.api.retry` and arms
the 30 s. When that lands after the first fast-forward, the timer is set at page time +28 s and is
due at +58 s, past the test's +32 s. The CI page watch of the failing attempt says exactly that:
at the report the read had been pending 36 965 ms of page time (`tm.api.slow ... outcome:
pending`) with no retry, so the wait had started more than 7 s into the read, after the jump.
The race was there before PC-FB37 with the same margins; the two CI failures after it are load on
the Windows shard (the same report shows `inbox/summary` and the hub straddling the jump), not a
product change. D-576's reading ("updates-network:205 passed on this base, which lacks PC-FB37,
consistent with PC-FB39's regression lead") does not hold: one pass on a base is no evidence
against a 2-99 ms race.

**Fix (test only).** The flow now records the app's telemetry (`recordTelemetry`) and, after the
first refusal, waits for the page's own `tm.api.retry { reason: server-outdated }` (spec 0024
§10.5: each retry emits it), which the HTTP layer emits in the same synchronous step as it arms the
wait. It asserts exactly one, takes the item's `at` (the page clock at that step, so the arming
instant) and moves the clock to 2 s short of `at + 30 s`, then 1 s of real time, then 3 s more: the
same +29 s / +32 s checks as before, now measured from the page's own start of the wait instead of
from the network answer. Nothing asserted is loosened, and one assertion is added (one retry
scheduled, of reason `server-outdated`). The support helpers gain what this needs: `SentItem.at`,
and `sentTelemetry`'s optional filter, so a `network` retry item cannot satisfy the wait.

`sentTelemetry` flushes the queue with a synthetic `pagehide`, as report-journeys and the tab
helpers already do mid-flow. On this page it releases the leader and aborts syncs; neither touches
the page read under test, its wait, or the Try again read.

**Checks of the new test against broken products** (Acme Release builds of the mutated client,
`--repeat-each 2`, each restored afterwards):
- `SERVER_OUTDATED_WAIT_MS = 10_000`: fails 2 of 2 at "reads before the retry is due" (2, not 1).
- `SERVER_OUTDATED_WAIT_MS = 45_000`: fails 2 of 2 at "the one retry".

An attempt to reproduce the old failure locally with 6x CPU throttling (CDP) did not: old and new
both passed 10 of 10, because `fastForward` itself runs in the throttled page and queues behind
its work. Load on the runner, not page CPU alone, opens the window.

### PC-F273: the other-sessions sweep could run before the lazy shell rendered

**The lead is refuted.** PC-FB34's election revalidation can only write documents a server answer
brings, and the test holds every server request. The CI page watch of the second sighting
(pc/PC-FB38 dispatch 50665771902) shows the last document sending `tm.store.sweep
{ rule: session-other-than }` at the watch's pagehide, and no `session-ended` (no backstop).

**Reproduced.** A probe copy of store-boot.spec recorded the stack and whether `tm-tenant-shell`
was in the page at each readwrite transaction (`--project chromium-ar --retries 0
--repeat-each 40 --workers 8`). On head: **4 of 40 failed**, each with one readwrite from
`TmClientStore.sweep` while `tm-tenant-shell` was not yet in the page.

**Cause.** `ɵstart` scheduled the `{ sessionOtherThan }` sweep with `afterNextRender` and then
`requestIdleCallback`. On a launch the app's first render is the bare root: the tenant shell is
`loadComponent`, a chunk of its own. While it loads, the main thread is idle, so the idle callback
can fire and the sweep's readwrite lands before the chrome. Spec 0025 §2.6 and §15 say the warm
path's one readonly `readAll` is its only store access before the chrome; the product broke that
on a loaded machine.

**Fix (product).** The idle wait starts once the first navigation has ended (`NavigationEnd`, or
`router.navigated` already true): `afterNextRender` then renders the routed page with its chrome,
and the idle moment comes after it. A launch whose first navigation never succeeds sweeps nothing
that launch (the next one does); an app that ends first unsubscribes.
- Unit: the two idle-sweep tests now end a navigation first, and two tests are new: a render before
  the first navigation ends starts no wait and writes nothing (fails on the old code: checked by
  restoring it), and a navigation that ended before the boot step still sweeps after the next
  render. `tm-client-store.spec.ts` 75 of 75.
- Probe, the same 40 runs at `--workers 8` on the fixed build: **0 of 40** (from 4 of 40).

### Deviations
- **0025 §2.6** (Sweeps table, `{ sessionOtherThan: sh }` row): "the store, at idle after first
  render" is now "at idle after the first navigation's render": the app's first render precedes
  the routed shell, and an idle moment between them broke §2.6/§15's one-readonly-read warm path.

### Tests run
- e2e, bisect: updates-network:205 chromium x20 at `--workers 2` on 20910c88 and head (0 and 0
  failures); probes x24 at `--workers 8` on each; the old/new pair x10 under 6x CPU throttling;
  the two mutations x2 each.
- e2e, PC-F273: store-boot probe chromium-ar x40 at `--workers 8`, head 4 failures, fixed 0.
- e2e, proof at the fixed head (the Acme Release build of this tree, `--retries 0
  --repeat-each 20`):

  | Run | Result |
  |---|---|
  | updates-network.spec.ts whole and store-boot.spec.ts whole, chromium and chromium-ar, 6 workers | 320 of 320 passed |
  | admin-feedback.spec.ts:28, chromium and chromium-ar, `--workers 2` (PC-F275 kept) | 40 of 40 passed |

- Unit: `ng test core` in full (263 files passed); `tm-client-store.spec.ts` 75 of 75; the Acme
  client's unit tests (42 passed).
- Gates: client lint, typecheck, typecheck:emitted, build, api:check (no surface change),
  size:check (`@tellma/core` 57.38, cap 57.28 against 57.5); Acme E2E lint and typecheck; the
  Acme Release build's budgets (initialJs 243.70 against warn 244, corePrimaryFirstFrame 55.75
  against 56, searchRoute 120.92 against 121, detailsRoute 92.67 against 93). No .NET project is
  touched, so no dotnet build or format ran.

### Open risks
- The 412 flow now depends on the telemetry pipeline sending (a pagehide flush, with telemetry
  on in the e2e host). If telemetry were switched off on the host, the flow would time out at the
  schedule step, loudly, not pass.
- The sweep now never runs in a tab whose first navigation fails or never ends; the next launch
  sweeps. Another tab's sweep covers the same partitions.

### What reviewers should examine hardest
- Whether `at` of the `tm.api.retry` item is the arming instant: `TmTelemetry.#take` stamps
  `TM_NOW` synchronously at the call, and `#run` calls `event()` and then `#wait()` (which calls
  `setTimeout`) in the same synchronous step.
- The `NavigationEnd` wait in `TmClientStore.ɵstart`: that the routed shell is rendered by the
  render after the first `NavigationEnd`, and the subscription's lifetime.
