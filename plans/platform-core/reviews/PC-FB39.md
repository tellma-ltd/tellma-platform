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

## Review 1

Reviewed commit 66707572 by reading only (D-424: no builds, tests or e2e run). The pc/PC-FB39 CI
push run was skipped, and nightly dispatch 50678845389 was still running, so neither can be cited.

Verified and not findings:
- **The PC-FB37 refutation holds.** `tm-search-host.ts:890-1043` binds `[data]` (no `field`), marks
  every column `[readonly]="true"` and binds no `editorPopup` or `*tmGridEditor`. The preload
  effect (`grid-core.ts:6340-6345`) therefore never calls `preloadEditing()`, `cancelPreload`
  stays `null`, and `hurryPreload()` (`grid-core.ts:5243`) does nothing. The tree-grid variant is
  readonly too.
- **`at` is the arming instant.** `TmHttpApi.#run` (`tm-http-api.ts:870-871`) calls
  `event('tm.api.retry')`, then `#wait()`, whose `setTimeout` runs inside the synchronous
  `Promise` executor. `TmTelemetryFront.#take` stamps `TM_NOW()` at the call. `TM_NOW` is the
  `Date.now` captured after `clock.install`'s init script. `tm.api.*` is not sampled
  (`SAMPLED`, pipeline line 148).
- **The other 412 flows are not exposed to this race.** The two newer-build flows and the
  background-sync flow install no clock. They wait on auto-retrying visibility assertions or on
  30 s polls.
- **Sweep timing in the app.** `ɵstart` runs inside an app initializer, so its tail always runs
  before the initial navigation (both blocking and non-blocking). The `router.navigated` branch
  only runs in tests. The router loads every lazy route chunk before activation, so the render
  after `NavigationEnd` holds the tenant shell. `Router` is `providedIn: 'root'` and the primary
  already imports it, so the import adds no new dependency. The sweep cannot run twice: the
  subscription ends at its first `NavigationEnd`, and the two branches exclude each other.
- **The size figures agree.** `size:check` prints two rows for `.`: the budget at the default
  gzip level (57.38 against `budgetsInKb` 57.5) and the cap at gzip 9 (57.28 against
  `capsInKb` 57.5). Both are under 57.5. The growth over the base cannot be settled without a
  build: PC-FB37's "57.22" does not say which row it is.

### Findings

**R1-1 (minor): the 412 flow no longer bounds how soon the page judges the refusal.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/updates-network.spec.ts:233-241`. The clock
is now measured from the `tm.api.retry` item. A product that judges an older build late still
passes, as long as it arms the wait and emits the item together. Examples: one that asks the
worker before trusting ordered builds (up to the 3 s cap), or one that loads the verdict code at
idle. Spec 0024 §5.6 makes the older verdict "at once", and §14's instant-feedback row names the
§13 412 flows as its pin. The newer-build flows cover the shared `#verdict` path only to their 5 s
visibility timeout, and nothing covers delay specific to the older branch. Suggested fix: read the
page clock right after `await first` (`page.evaluate(() => Date.now())`), then assert
`Date.parse(scheduled[0].at) - refusedAt` is under a generous bound, such as 3 s. A bound that
generous cannot bring back the old 2-99 ms race.

**R1-2 (minor, existed before this commit): the "+32 s" check accepts any wait up to about 37 s.**
`updates-network.spec.ts:253-254`. `page.clock.install()` leaves the page clock running in real
time. `expect.poll(() => refused.count).toBe(2)` then waits up to the default 5 s, so the page
clock reaches about `at + 37 s` before the poll gives up. A 35 s `SERVER_OUTDATED_WAIT_MS` passes;
the 45 s mutation was the only long wait tried. The lower side is tight (about 29 s fails). The
old test had the same slack, but the commit message says the change keeps a "+32 s" check, and
that check does not exist as stated. Suggested fix: after `fastForward(3_000)`, either use
`page.clock.pauseAt(...)` / `runFor` so the page clock cannot drift during the poll, or read the
page clock once the count reaches 2 and assert it is under `due + 3_000` plus a small slack. Only
a run can show whether pausing disturbs the rest of the flow.

**R1-3 (minor): the deviation's wording does not match the code, and spec 0024 §4.3 already
defines "first render" to include the routed page.** The review file's "Deviations", the commit
message, and `tm-client-store.ts:630-642`.
- **Code against wording.** The code waits for the first `NavigationEnd`. A first navigation that
  errors (an offline or missing chunk), or is cancelled without a redirect, therefore sweeps only
  after some later successful navigation. "The first navigation's render" describes something
  else.
- **0024 §4.3 already covers it.** Step 3 reads "Initial navigation, then first render: `tm-app`,
  the shell (0027), the route host's skeleton, then the page". By that definition, 0025 §2.6's
  "at idle after first render" already meant after the routed shell. The old code broke the spec,
  and the fix conforms to it. The change needs no amendment to 0025 §2.6, and a register row would
  amend text that is already right.
- **A second definition of the same moment.** The startup already has one (`tm-app-init.ts:184`
  through `TmPageVisits.ɵstart(firstPage)`, `tm-page-visits.ts:135-155`): the render after the
  first navigation that settles (End, Cancel, Skipped or Error, latest id only). The store now
  uses a narrower one.

Suggested fix: restate the item as conformance to 0024 §4.3's first render, with no 0025
amendment. If a row is kept, word it as "at idle after the render that follows the first
navigation to end successfully". Better still, schedule the sweep from the existing `firstPage`
hook, so the startup has one definition of the first page's render (the hook already does its
other work at idle).

**R1-4 (minor): the unit tests do not pin "once" or the failed-first-navigation path.**
`client/projects/core/tellma-core/src/state/store/tm-client-store.spec.ts:1075-1112`. Each test
navigates once. Deleting `navigation.unsubscribe()` inside the `NavigationEnd` handler
(`tm-client-store.ts:636`) would schedule a readwrite sweep and a `store.changed` broadcast on
every navigation, and no test would fail. Nothing exercises a first navigation that fails or is
cancelled before a later one ends, which is the behaviour the open risks describe. Suggested fix:
add one test that navigates twice and asserts one idle callback and one readwrite. Add another
whose first navigation is cancelled by a guard returning `false` (or errors), asserting no idle
callback until a later navigation ends.

**R1-5 (minor): the tests-run list omits gates PLAN.md §7.1 item 4 names for a touched client
package.** The commit message's "Tests" and the review file's "Tests run" list lint, typecheck,
typecheck:emitted, build, test, api:check and size:check. They do not list `docs:build` (the
change edits TSDoc in `tm-client-store.ts`), `lint:test` or `tokens:check`. The CI gate runs
them, so the risk is small, but the list is what reviewers check. Suggested fix: run `docs:build`
and `lint:test`, and add them to the list (tokens:check too, or say why it does not apply).

### Responses

Fix1 answers all five findings. The commit is "PC-FB39: fix1 (R1-1 to R1-5)".

**R1-1: fixed.** The 412 flow reads the page clock right after `await first`
(`refusedAt`), and asserts that the `tm.api.retry` item's `at` minus `refusedAt` is under
`VERDICT_BOUND_MS`, 2 s. A measurement set the bound. I added a temporary log line, measured
the value on the fix1 build, then removed the line:
- **Measurement:** chromium and chromium-ar, x24 each (48 runs), `--workers 8`, while a client
  build and `lint:test` ran on the same machine. min -153 ms, median 16, p90 37, max 72. A
  negative value means the retry was scheduled before the page answered the evaluate. All 48
  passed with the new pause.
- **Why 2 s and not 3 s:** 2 s is more than 25 times the loaded maximum. It also sits a full
  second under the worker ask's 3 s cap (0024 §5.6), so a verdict that waits out the cap fails
  for certain. At 3 s that case would sit on the bound.
- **What it cannot catch:** a worker ask that answers quickly cannot be told from "at once" by
  any page-time bound.

**R1-2: fixed, both sides exact to 1 s.**
- **The change:** the flow stops the page clock with `page.clock.pauseAt(due - 1_000)` (29 s),
  waits 1 s of real time, and asserts there is still one read and no error shown. It then runs
  `page.clock.runFor(2_000)` to 31 s with the clock still stopped, and polls for the second
  read. `page.clock.resume()` comes only after that, and the rest of the flow (the error state,
  the minute with no retry, Try again) is unchanged.
- **The pause does not disturb the flow:** 48 of 48 in the measurement run above, and the
  proof below.
- **Mutation check, chromium x2 each, `--retries 0`:**

  | Retry wait in the build | Result |
  |---|---|
  | 35 s (new build) | 2 of 2 fail at "the one retry, by 31 s" |
  | 10 s | 2 of 2 fail at "reads before the retry is due" |
  | 45 s | 2 of 2 fail at "the one retry, by 31 s" |

  The 10 s and 45 s builds were rerun against the new test. A wait of 29 s or less now fails
  the 29 s check, and 31 s or more fails the 31 s check.

**R1-3: conformance; the deviation is dropped, and the store now uses the startup's existing
hook.**
- **What changed:** `TmClientStore.ɵstart` no longer schedules anything. Once it has read a
  signed-in user's data, it records the session handle. A new internal
  `TmClientStore.ɵsweepOthers()` sweeps the other sessions once; any later call, a call before
  the boot step has read, a launch with no user, a storage fault and an ended app all sweep
  nothing. `tm-app-init.ts` calls it first in the idle `load` that the `firstPage` hook
  (`TmPageVisits.ɵstart`) schedules. The `Router` subscription, `afterNextRender`, the
  `DOCUMENT` window and the store's own idle scheduling are gone.
- **Why the hook:** it gives the same timing on the path PC-F273 is about. The hook's moment is
  the render after the first navigation that settles for good (latest id only), and then idle.
  A redirect hands on to the next navigation, and a lazy page's chunk loads before it settles,
  so the render holds the tenant shell. That is 0024 §4.3's "first render" (the shell, the
  route host, then the page), and it is what 0025 §2.6's "at idle after first render" already
  meant. The old code broke that; fix1 conforms. The startup now has one definition of the
  first page's render. Its other work after that render (Contracts, telemetry and the rest)
  already ran there.
- **Deviation:** none. No 0025 §2.6 register row is needed.
- **Where the timing differs from the impl commit:** a first navigation that a guard cancels,
  or that errors, also settles. The sweep then runs at idle after that navigation's render,
  instead of waiting for a later successful one. I chose this deliberately:
  - the property PC-F273 protects (a warm launch renders its chrome after its one readonly
    read alone) has no chrome to protect when the first navigation fails;
  - the impl's open risk ("no sweep in a tab whose first navigation never succeeds") goes away.

  So the coordinator's "runs once, after a later successful navigation" now reads "runs once,
  after the failed navigation's render, and not again after a later successful one". The test
  pins that.
- **Sizes:** dropping the `Router` import makes `@tellma/core` smaller than at the impl commit
  (57.31 against 57.38; cap 57.22 against 57.28).

**R1-4: fixed. The tests now pin "once" and the failed first navigation, and each fails under
mutation.**
- **`tm-client-store.spec.ts`:** the four navigation-based sweep tests are replaced with four
  on the internal call:
  - the boot step only reads, then `ɵsweepOthers()` sweeps every session partition but this
    one's, and a second call writes and broadcasts nothing;
  - a call before the boot step has read sweeps nothing, and the call after it sweeps;
  - no one signed in: no write after the boot step's own;
  - the app ends before the call: nothing swept and nothing reported.

  The spec's idle-callback hold, and the two comments that explained it, are gone: the store no
  longer schedules idle work.
- **`provide-tellma.spec.ts`:**
  - the redirect and chunk-still-loading test now also asserts that `ɵsweepOthers` is not called
    while the outlet is empty, and is called once after the page lands;
  - new: two later navigations after the first page leave one call;
  - new, run twice (`it.each`): a first navigation that a guard cancels, and one whose page
    fails to load. Each gives one call after its render, and none after a later successful
    navigation.
- **Mutations, each run and then restored from a saved copy:**

  | Mutation | Tests that fail |
  |---|---|
  | `pending = undefined` removed in `TmPageVisits` (the hook's once) | the three new startup tests |
  | `this.#othersOf = null` removed in `ɵsweepOthers` (the store's once) | the store's "sweeps them once" |
  | the sweep called from `afterNextRender` at the app's own first render, the PC-F273 shape | the redirect and chunk-loading test ("expected ɵsweepOthers to not be called at all") |

**R1-5: fixed.** At the fix1 tree:
- `docs:build`: OK, 96 components.
- `lint:test`: 54 files, 618 tests passed.
- `tokens:check`: OK. It applies to the client gate even though no token or stylesheet changed,
  so it was run anyway.

**Checks rerun at the fix1 tree:**
- **Client gates:** lint 0, typecheck 0, typecheck:emitted 0, build 0, api:check 0 (no surface
  change: `ɵ` members are not reported).
- **size:check, measured after that `pnpm run build`:** `@tellma/core` 57.31 against 57.5, cap
  (gzip 9) 57.22 against 57.5, `tm-api-verdict` chunk 0.17 against 0.5.
- **Acme Release build (the fix1 webroot) budgets:** initialJs 243.75 (warn 244, error 260),
  corePrimaryFirstFrame 55.74 against 56, searchRoute 120.92 against 121, detailsRoute 92.66
  against 93.
- **Unit:**
  - the three affected spec files: 109 of 109;
  - `ng test core` in full: 263 files and 4977 tests passed, but the run exited 1 on one
    unhandled NG0205 rejection from `tm-message-transpiler.ts:66`, attributed to
    `tm-share-dialog.spec.ts`. That is the PC-F257 signature, and this is its second local
    sighting; nothing in this change reaches the share dialog. It happened while an e2e run
    loaded the machine; rerun on its own afterwards, it passed clean: 263 files, 4977 tests, exit 0;
  - the Acme client's unit tests: 42 passed.
- **Acme E2E:** typecheck and prettier `--check` pass.
- e2e proof, the Acme Release build of the fix1 tree, `--retries 0 --repeat-each 20`:
  updates-network.spec.ts whole and store-boot.spec.ts whole, chromium and chromium-ar, 6
  workers: **320 of 320 passed**.
