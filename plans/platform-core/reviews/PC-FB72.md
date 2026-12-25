# PC-FB72: three flaky-test issues (the studio's first open, two arrival toasts, tests on wall time)

## Implementer notes

Base origin/platform-core 195afa100. Tests, test helpers and the browser suite's README only: no product file changed, so no
bundle did either.

### PC-F402 (#30): the studio's first open

**The studio was not what was slow, in any of the three sightings.** They have two causes, neither of them in the studio;
the second is inferred.

| Run | Flow | What the artifacts show |
|---|---|---|
| 50739264197 | studio-overlay, 5 s | The service worker claimed the page at 1.66 s. The 17 studio chunks and the hub's negotiate, all sent at 1.70 to 1.76 s, had no answer 4.1 s later |
| 50359290443, 51019117820 | report-rtl-widths, 15 s | The app never started. The page showed the boot page's "Couldn't start" with Try again, after 2 and 3 files ended in net::ERR_ABORTED some 50 ms after the document loaded. The worker had finished its install before that document, so its install is not the cause here |

1. **The worker's install holds the page's chunks, on `localhost` alone.** Angular's worker prefetches the whole app before it
   answers any request there; a production scope does so at idle. The suite's README already asks a flow that waits on a lazy chunk
   to block the worker, and the studio's and the reports' flows did not all do so. Twelve more spec files now do (the sweep below).
2. **The lost start-up files: a fix is in since 22 December, by inference.** The logs show hashed names only. The main bundle had run,
   since the startup's own code draws the "Couldn't start" page, so the lost files are ones the startup loads itself. I infer that
   they were the language's files: the build of 51019117820 already reloaded when the startup lost another file, but not when it lost
   those, because the language loader's error hid that a module was lost. 567d935dc fixes that, and neither run's build had it.
   The build of 50359290443 is older still: it recovered from a lost script of the boot, the main bundle, a route or a lazy part, but
   not from one the startup's initializers load. That these losses are the known Chromium fault for files the worker answers is the
   likely cause, not a shown one.

**The sweep (review 1).** I searched every spec of the suite for a flow that opens a report, the studio or a dashboard, by its address,
its helpers and its elements, and read how each one starts.

| What | Specs |
|---|---|
| Now block the worker | studio-overlay, studio-keyboard, studio-read-only, report-rtl-widths, report-axe, report-geometry, expression-editor-geometry, keyboard-insert, chart-rtl, pivot-geometry, pivot-rtl, dashboard-axe |
| Blocked it already | pivot-sticky, report-feedback, home-transfer, chunk-retry |
| Keep it: they warm the app up first with `warmUp` | report-journeys, report-keyboard, run-supersede, recovery-reload, warm-launch, nightly, home-geometry, entities-load, credit-review's first flow |
| Keep it: they warm the app up through `openTenant` of support/details.ts, which calls `warmUp` in Chromium | dashboard-feedback, dashboard-geometry, dashboard-hang, dashboard-journeys, dashboard-keyboard, dashboard-widths, refresh-scheduler, and details-axe, details-files, details-geometry, details-keyboard, details-reload and users, whose customer's page has a card with a report |
| Need it | recovery-reload, warm-launch and nightly are about the worker. dashboard-journeys' home flow goes from cold to warm in one page |
| Left | details-draft and details-save open a customer's page cold: each has an `openTenant` of its own, with no warm-up. The report is one card there and not the page, and I know of no failure of this kind in them. credit-review's second flow opens a refused page, with no report |

I first blocked the worker in the dashboards' flows too. dashboard-feedback then failed at `openTenant`, whose warm-up waits for the
worker, so I put them back as they were.

**The profile.** A cold open of `/1/reports/new?root=acme.Customer`, HTTP cache off, two runs of each, milliseconds from the
navigation to the first field, on a busy machine:

| | English | Arabic |
|---|---|---|
| Worker blocked | 2,444 and 2,458 | 2,384 and 2,599 |
| Worker installing | 14,616 and 12,083 | 10,208 and 8,394 |
| Worker blocked, processor slowed 4 times | 8,684 and 8,633 | 10,564 and 9,438 |
| Worker installing, processor slowed 4 times | 20,778 and 17,423 | 18,550 and 17,439 |

With the worker installing, one chunk the studio needs waits 6 to 15 s. With it blocked, no file
took over 0.35 s, and long tasks are about a third of the time (more than half with the slowed processor). What is left in a row is the shell,
the details page's code, the studio's code, then the definition, the preview and the checks. The studio's code could start with the
details page's, which I expect to save 0.2 to 0.4 s of the 2.4 s. I left it: it is not what failed, it belongs in the route host,
which every details page uses, and core has 60 bytes left.

`openStudio` now waits in four named steps that share the same 15 s: the app starts, the details page's code loads, the studio's
code loads, the root's fields show. No wait is longer. With the studio's chunk held, and then the details page's, each failure named its
step, in both languages.

### PC-F403 (#32): two arrival toasts

**No toast was lost in the stack or dismissed early.** The issue read the log the wrong way round: the stack held none, then one,
and never two. The one was the assignment. The notification never toasted, while the bell counted it.

The cause is the test. A row toasts only when it was made after the tab entered the tenant (spec 0028 §8.2), so that a launch
does not replay old news. The test waited for the stored copies, which the warm-up had left, so that wait passed at once and the
notification was stamped before the new document's app had entered: in run 50734119970 the document loaded at 6.249 s and the app
navigated at 6.350 s. The assignment was made after the hub connected, so it toasted.

**Reproduced with controlled timing**, the processor slowed 8 times so that the app enters late: with the notification stamped
as the document commits, one toast, the assignment's, in English and Arabic, as in both sightings; stamped after the entry, two.
The unit test "toasts no row created before the tab entered the tenant" already covers the rule.

The test now makes its rows once the shell shows and the hub is connected. The README says so for the next flow.

**What a user can lose, by design:** a row made between the last stored copy and the entry shows in the badge and not as a toast.

**One gap I found and did not fix.** The entry is stamped by the browser's clock and the row by the server's. On a machine whose
clock runs ahead by some minutes, a second tab that does not lead drops the toast of the first arrival within those minutes; the
badge still counts it. It holds for the first notification and, apart, for the first assignment, each within that many minutes of
the tab opening the tenant. The leading tab is exposed only until its launch read, about a second. I inferred this from the code and
did not run it; the unit test above is the same case with an older row. A fix needs a server time in the summaries, so a contract and a spec decision.

### PC-F404 (#45): tests on wall time

| Test | What I did |
|---|---|
| tm-notification-settings.spec | The 600 ms wait before a save is on a clock the test moves (`tmHoldTimers`, new, in tm-app.testing.util). The first test now checks 599 ms and 600 ms |
| tm-details-actions.spec | "Below 200 ms" is now `expectScrimAtOnce`, at three places: every timer with a wait is held, the page is never blocked without the scrim, and the scrim is there one task after the write is sent. The test of the delay itself checks 199 and 200 ms |
| tm-grid-list.spec | The two announcement waits wait for the announcement, not 200 ms. Six other waits of real time stay: 450 ms at three places (the guard after an activation) and 650 ms at three (a long press) |
| tm-grid-selectable.spec | The checked-count test moves a fake clock over the 150 ms debounce, not 250 ms of real time. The find tests' 400 ms wait of real time stays |
| tm-chart.csp.spec | Waits for the canvas, at most 10 s, not for 50 frames. A failure lists what the policy refused |
| tm-popover.spec | One fixed 50 ms wait is a wait for the new height. The issue does not name the test that timed out, so I cannot say it was this one |
| tm-search-host.spec | Fixed since the sighting: f6c29371f (2 December) put its waits on conditions and a still clock |
| tm-details-restore.spec | Fixed since: 78119d501 (23 December) makes the row's flash outlast the test |
| tm-grid-lazy-editing.spec, the forced-colors test of tm-grid-selectable.spec | Left. Neither waits a fixed time nor measures any: their steps ran past the 15 s test timeout |
| vitest-instances.spec | Left: it reads package folders from a cold disk |
| mcp-server.spec, build.spec, serve.spec, the fixture-build budget test | Left: a child process or a cold build is what is slow |

The waits that stay must pass, however slow the machine: no test above needs one to end by a given time. They are not in the issue's
sightings. Specs the issue does not name wait on real time too; I did not go through them.

`tmHoldTimers(length)` holds the timers of one length, or every timer with a wait when no length is given, and leaves the rest to the browser, since the harnesses and Angular's
scheduler need theirs. A timer whose length changes in the product is no longer held, and the test then fails.

**Each rule taken out once, and seen to fail:** the scrim at once, four ways of being late (R1-3 below), the save's wait at 500 ms (9 tests), the grid's
debounce not restarted (1), the popover not re-fitted on scroll (1), no canvas (1, at 10 s and with its message, below the test's
own timeout). My first version of the checked-count test passed without the debounce's restart, so I rewrote it.

### Risks, and what to examine hardest

- Twelve spec files no longer meet the worker's install. The flows about the worker (warm-launch, recovery-reload, the updates
  specs) keep it.
- `tmHoldTimers` replaces `setTimeout` for the test's life and restores it with `onTestFinished`. A timer of the same length from
  another part would be held too.
- The verdict on run 50739264197 rests on its page watch and the profile above, not on a repeat of that run.
- report-rtl-widths has no worker now, so it can no longer meet the fault of the other two runs. Its passes say nothing about that
  fix; only provide-tellma.spec.ts covers the loss of the startup's language files.

### Found while testing, not fixed: the first read of a share's audience is slow on the server

dashboard-axe opens the share dialog and gives its first section the default 5 s. In the failed run the server took 4,486 ms to answer
`dashboards/audience`, while every other call of those seconds took at most about 0.5 s. The other reads of that run, in order, took
326, 1,775 and 649 ms. In the second run they took 3,599, 343, 4,144 and 321 ms: the first read of each language is the slow one.
The worker has no part in it, since the time is the server's own. I did not find which step of the read costs it (compiling the SQL
batch is a guess), nor measure it with the worker allowed or on a quiet machine. A user meets it as a share dialog that shows its
skeleton for some seconds. It needs an issue of its own; until then this flow can fail, and I did not lengthen its wait.

### Checks

- Unit: tm-notification-settings and tm-details-actions (84 tests); tm-grid-list, tm-grid-selectable and tm-popover (94);
  tm-chart.csp (1). All pass.
- Browser, Chromium in English and Arabic, no retries: attention-axe, studio-overlay, studio-keyboard, studio-read-only,
  report-rtl-widths, report-axe, report-geometry, expression-editor-geometry and keyboard-insert. All pass; the 5 skipped are the
  flows of the other language. The cross-engine flows of studio-read-only and keyboard-insert pass in Firefox and WebKit too.
- `typecheck`, `typecheck:emitted`, `lint`, `api:check`, `size:check` (bundle-size gate OK) and `lint:test` (662 tests); the browser suite's own `lint` and `typecheck`.
- The client's build ran before these edits, which no build reads.
- Review 1: tm-details-actions (42 tests); `typecheck`, `lint` and the browser suite's `typecheck` and `lint`; chart-rtl,
  pivot-geometry, pivot-rtl and dashboard-axe in Chromium, English and Arabic, no retries. 31 of 32 passed; dashboard-axe's
  share dialog failed once in English, for the server's reason below. I ran dashboard-axe a second time to measure that read,
  with no change between: 16 of 16 passed, by a margin of about a second, so that pass does not clear the failure.
- Not run after review 1: `typecheck:emitted`, `api:check`, `size:check` and `lint:test`, since only specs, a test helper and the
  README changed.
- Not run: the full unit suites, the other browser flows, Linux.

## Spec sentences to change

None.

## GitHub comments

### #30

> The three sightings have two causes, and neither is the report studio itself.
>
> In one, the service worker was still installing. On `localhost` it downloads the whole app before it answers any request, so the studio's files waited behind it; in production it does that when the browser is idle. We measured a first open at 8 to 15 s with the worker installing and about 2.5 s without it. The browser tests that open the studio, a report or a dashboard now run without the worker, unless they load the app fully first or are about the worker.
>
> In the other two, the app had not started: the browser dropped some of the files it needs at startup. The logs do not say which files or why. We infer that they were the language's files, and a known Chromium fault is the likely cause. Since a change of 22 December, which those runs did not have, the app reloads itself once when that happens. A unit test covers it; the browser test of these sightings no longer can, as it now runs without the worker.
>
> A failure to open the studio now names the step that was late. No wait was made longer. This can be closed, and reopened if the app fails to start again.

### #32

> No toast was dismissed early. The log read the other way round: there was no toast, then one, never two.
>
> A notification shows as a toast only when it was created after the tab opened the tenant, so that opening the app does not replay old news. The bell counts it either way. The test sometimes created its notification a moment before the reloaded page had opened the tenant, so no toast was due. We reproduced this in English and Arabic with controlled timing. The test now waits until the page is open and connected.
>
> From reading the code, we also infer a small gap that we have not reproduced. On a computer whose clock runs some minutes ahead, a second tab can skip the toast of the first notification, and of the first assignment, that arrives within that many minutes of the tab opening the tenant. The badges still count them. That needs a separate decision.
>
> This can be closed.

### #45

> The tests this issue names in six files no longer depend on wall time: the notification settings, the details page's actions, the grid's announcements (two files), the chart under a strict security policy and one popover test. They wait for the state they check, or move the clock themselves.
>
> The search page and the restored details page were fixed earlier in December.
>
> Two of those files still wait on real time in other tests: `tm-grid-list.spec.ts` (450 and 650 ms, at six places) and `tm-grid-selectable.spec.ts` (400 ms, in its find tests). Other test files that this issue does not name do so too; we did not go through them.
>
> Left as they are: the grid's lazy editing test (`tm-grid-lazy-editing.spec.ts`) and the forced-colors test (`tm-grid-selectable.spec.ts`), which wait on no fixed time, and the tests whose cost is a child process, a cold build or a cold disk (`vitest-instances.spec.mts`, `mcp-server.spec.mts`, `build.spec.ts`, `serve.spec.ts` and the budget test of `build.fixture.spec.ts`).
>
> We suggest closing this after a quiet period, and opening an issue of its own for any test left here that fails again.

## Review 1

### Findings

Range read: `git diff 195afa100 HEAD` (e7cc58e0f). Nothing was built or run (D-424). The page watches and call logs of the five runs were
read again from their job logs. 0 blocking, 1 major, 3 minor.

**R1-1 (major): three report specs with the same exposure are left out, so the new README rule and the comment for #30 are untrue.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/chart-rtl.spec.ts:127`, `specs/pivot-geometry.spec.ts:69`,
`specs/pivot-rtl.spec.ts:106` (and `:204`, a dashboard with a pivot tile); the README's "A flow that opens the studio or a report on
its first page blocks the service worker, unless it warms the app up first".

- None of the three blocks the worker or calls `warmUp`. Each opens `/1` through `clientHeader`, which registers the worker, then goes
  straight to `/1/reports/{id}`. That is the sequence of report-rtl-widths, report-axe and pivot-sticky, which all block it.
- Failure: `reportSettled` gives the report's chunks 15 s, and the notes measure 8 to 15 s for a first open with the worker installing.
  A slow Windows runner then fails one of these as studio-overlay failed.
- The comment for #30 says "The browser tests that open the studio or a report on their first page now run without the worker". These
  three do not.
- Fix: call `blockServiceWorker()` in the three describes. The dashboard specs that open cold with report tiles (refresh-scheduler,
  dashboard-axe, -feedback, -geometry, -hang, -keyboard, -widths) fall under the suite's older, general rule: block it there too, or say in the notes that they are
  left and why.

**R1-2 (minor): the account of the two "app never started" runs says more than the logs show, and one part is wrong.**
This file, PC-F402's table and point 2, and the comment for #30.

- What the logs confirm: in both runs the worker had finished its install before the studio's document was requested, and 3 files (51019117820)
  and 2 files (50359290443) ended in ERR_ABORTED with "Couldn't start" on the page. So the worker's install is not the cause there.
- "The first run's build had no recovery reload at all" is wrong. d282f126 has `boot/tm-script-recovery.ts` with the boot, main, route
  and lazy cases. What it lacks is the reload in the startup's initializers (`tm-app-init.ts`).
- "The main bundle's own imports" misleads. `tm-boot.js` hears the loss of a static import and reloads, in both builds, and the "Couldn't start"
  page is drawn by the startup's initializers, so the main bundle had run. The lost files must be ones the startup loads itself.
- The logs give only hashed names. That they were the language's files is an inference (a sound one for 51019117820, whose build
  already reloaded for a lost Core chunk), and "fixed already" rests on it. The risks section admits as much for run 50739264197 alone.
- report-rtl-widths now has no worker, so the fault can no longer occur there: its future passes say nothing about this fix. Only the unit test covers a loss
  of the startup's language files.
- Fix: correct the two sentences, say what is inferred, and add to the risks that this flow no longer meets the fault. In the comment,
  "a known Chromium fault" should read as the likely cause.

**R1-3 (minor): the three "scrim at once" tests prove less than before.**
`client/projects/core/tellma-core/details/src/tm-details-actions.spec.ts`, the delete, Deactivate and Archive tests.

- They used to fail when the scrim took 200 ms or more. They now fail only when it waits on a timer of exactly 200 ms. A scrim that
  comes late any other way (after a chunk's load, a request, or a timer of another length) passes, since `tmSettleUntil` waits for it.
- A changed delay is still caught, by the test at 199 and 200 ms, so only the "at once" part is weaker.
- Fix, with no clock: wait until `blocked()` holds, then expect `scrim()` to be true. `TmBusyOverlay` sets both in one call, in `run` with
  `immediate` and in `modalsChanged`. Keep the held timer. Whether a render can fall between the two needs a run to settle.

**R1-4 (minor): the comments for #45 and #32 need three corrections.** This file, "GitHub comments".

- #45: "Six test files no longer depend on wall time" is not true of the files. `grid/tm-grid-list.spec.ts` still waits 450 and 650 ms
  of real time at six places, and `grid/tm-grid-selectable.spec.ts:149` waits 400 ms. Say "the tests named in this issue, in six files".
- #45: "none proves less than before" is untrue until R1-3 is fixed.
- #32: the gap is real as the code reads (`attention/src/tm-arrivals.ts` compares the server's `createdAt` with the browser's entry
  time), but it is wider than the comment says. It applies to assignments as well as notifications, once for each. "Those minutes" are the ones after the
  second tab opens the tenant: say so.

**Checked, with no finding.**

- Studio-overlay's cause is shown by its log: the worker activated at 1.660 s, and every chunk sent from 1.702 s on was unanswered 4.1 s later.
  Angular's worker does await the whole prefetch on localhost alone (`scheduleInitialization`).
- #32: both logs read 0 toasts, then 1. The rule in `tm-arrivals.ts` matches the notes, and the bell and the hub's handshake both come after
  the entry is stamped.
- None of the eight specs warms the app up or relies on the worker.
- tm-grid-list, not seen failing: a wrong or missing text, or a missing announcement, still fails it. Its debounce is covered by tm-grid-selectable, whose
  100 + 100 + 50 ms steps fail without the restart.
- `tmHoldTimers` fires only timers the product started and did not clear, so a missing or longer save wait fails.
- No wait on a fixed deadline was made longer in the browser specs. No banned references in TSDoc, messages or test names.

### Responses

- **R1-1:** applied to chart-rtl, pivot-geometry and pivot-rtl, and to dashboard-axe, which the sweep found cold as well. Disagreed for
  the other six dashboard specs: they are warm, since `openTenant` of support/details.ts runs `warmUp` in Chromium, and blocking the
  worker breaks them (dashboard-feedback failed so). The sweep's table in the notes says what each spec does, and the README names
  `openTenant`.
- **R1-2:** applied. The two sentences are corrected, the language files and the Chromium fault are said to be inferred, the risks say
  that report-rtl-widths can no longer meet the fault, and the comment for #30 says the same.
- **R1-3:** applied in another way than proposed. Waiting for `blocked()` and then reading the scrim still passes when the whole overlay
  comes late, so `expectScrimAtOnce` holds every timer with a wait, watches for a page blocked without the scrim, and reads the scrim
  one task after the write is sent. All three tests fail with each of: a 60 ms timer in place of the
  200 ms one, the scrim after a request, the whole overlay after a request once the write is sent, and the 200 ms delay itself. My
  first version passed the third of these, so I tightened it.
- **R1-4:** applied. The comment for #45 names tm-grid-list.spec.ts and tm-grid-selectable.spec.ts as still waiting on real time, and no
  longer says that none proves less. The comment for #32 says that the gap is inferred, covers the first notification and the first
  assignment, and counts from the second tab's entry.
