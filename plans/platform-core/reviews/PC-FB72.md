# PC-FB72: three flaky-test issues (the studio's first open, two arrival toasts, tests on wall time)

## Implementer notes

Base origin/platform-core 195afa100. Tests, test helpers and the browser suite's README only: no product file changed, so no
bundle did either.

### PC-F402 (#30): the studio's first open

**The studio was not what was slow, in any of the three sightings.** They have two causes, neither of them in the studio.

| Run | Flow | What the artifacts show |
|---|---|---|
| 50739264197 | studio-overlay, 5 s | The service worker claimed the page at 1.66 s. The 17 studio chunks and the hub's negotiate, all sent at 1.70 to 1.76 s, had no answer 4.1 s later |
| 50359290443, 51019117820 | report-rtl-widths, 15 s | The app never started. The page showed the boot page's "Couldn't start" with Try again, after 2 and 3 files of the main bundle's own imports ended in net::ERR_ABORTED some 50 ms after the document loaded |

1. **The worker's install holds the page's chunks, on `localhost` alone.** Angular's worker prefetches the whole app before it
   answers any request there; a production scope does so at idle. The suite's README already asks a flow that waits on a lazy chunk
   to block the worker, and the studio's flows did not. Eight spec files now do: studio-overlay, studio-keyboard, studio-read-only,
   report-rtl-widths, report-axe, report-geometry, expression-editor-geometry and keyboard-insert.
2. **The lost start-up files are fixed already**, by 567d935dc of 22 December, which neither run's build had: the known Chromium
   fault for files the worker answers. The recovery reload did not run, because the language loader's error hid that a module was
   lost. provide-tellma.spec.ts covers it. The first run's build had no recovery reload at all.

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
badge still counts it. The leading tab is exposed only until its launch read, about a second. I read this from the code; the
unit test above is the same case with an older row. A fix needs a server time in the summaries, so a contract and a spec decision.

### PC-F404 (#45): tests on wall time

| Test | What I did |
|---|---|
| tm-notification-settings.spec | The 600 ms wait before a save is on a clock the test moves (`tmHoldTimers`, new, in tm-app.testing.util). The first test now checks 599 ms and 600 ms |
| tm-details-actions.spec | "Below 200 ms" is now "with the scrim's 200 ms delay held, the scrim shows", at three places. The test of the delay itself checks 199 and 200 ms |
| tm-grid-list.spec | Waits for each announcement, not 200 ms |
| tm-grid-selectable.spec | The checked-count test moves a fake clock over the 150 ms debounce, not 250 ms of real time |
| tm-chart.csp.spec | Waits for the canvas, at most 10 s, not for 50 frames. A failure lists what the policy refused |
| tm-popover.spec | One fixed 50 ms wait is a wait for the new height. The issue does not name the test that timed out, so I cannot say it was this one |
| tm-search-host.spec | Fixed since the sighting: f6c29371f (2 December) put its waits on conditions and a still clock |
| tm-details-restore.spec | Fixed since: 78119d501 (23 December) makes the row's flash outlast the test |
| tm-grid-lazy-editing.spec, the forced-colors test of tm-grid-selectable.spec | Left. Neither waits a fixed time nor measures any: their steps ran past the 15 s test timeout |
| vitest-instances.spec | Left: it reads package folders from a cold disk |
| mcp-server.spec, build.spec, serve.spec, the fixture-build budget test | Left: a child process or a cold build is what is slow |

`tmHoldTimers(length)` holds the timers of one length and leaves the rest to the browser, since the harnesses and Angular's
scheduler need theirs. A timer whose length changes in the product is no longer held, and the test then fails.

**Each rule taken out once, and seen to fail:** the scrim at once (3 tests), the save's wait at 500 ms (9 tests), the grid's
debounce not restarted (1), the popover not re-fitted on scroll (1), no canvas (1, at 10 s and with its message, below the test's
own timeout). My first version of the checked-count test passed without the debounce's restart, so I rewrote it.

### Risks, and what to examine hardest

- Eight spec files no longer meet the worker's install. The flows about the worker (warm-launch, recovery-reload, the updates
  specs) keep it.
- `tmHoldTimers` replaces `setTimeout` for the test's life and restores it with `onTestFinished`. A timer of the same length from
  another part would be held too.
- The verdict on run 50739264197 rests on its page watch and the profile above, not on a repeat of that run.

### Checks

- Unit: tm-notification-settings and tm-details-actions (84 tests); tm-grid-list, tm-grid-selectable and tm-popover (94);
  tm-chart.csp (1). All pass.
- Browser, Chromium in English and Arabic, no retries: attention-axe, studio-overlay, studio-keyboard, studio-read-only,
  report-rtl-widths, report-axe, report-geometry, expression-editor-geometry and keyboard-insert. All pass; the 5 skipped are the
  flows of the other language. The cross-engine flows of studio-read-only and keyboard-insert pass in Firefox and WebKit too.
- `typecheck`, `typecheck:emitted`, `lint`, `api:check`, `size:check` (bundle-size gate OK) and `lint:test` (662 tests); the browser suite's own `lint` and `typecheck`.
- The client's build ran before these edits, which no build reads.
- Not run: the full unit suites, the other browser flows, Linux.

## Spec sentences to change

None.

## GitHub comments

### #30

> The three sightings have two causes, and the report studio is neither.
>
> In one, the service worker was still installing. On `localhost` it downloads the whole app before it answers any request, so the studio's files waited behind it; in production it does that when the browser is idle. We measured a first open at 8 to 15 s with the worker installing and about 2.5 s without it. The browser tests that open the studio or a report on their first page now run without the worker, as the suite's own rule asks.
>
> In the other two, the app had not started at all: the browser dropped some of its first files, a known Chromium fault. The app now reloads itself in that case, since a change of 22 December that those runs did not have.
>
> A failure to open the studio now names the step that was late. No wait was made longer. This can be closed.

### #32

> Toasts are neither lost in the stack nor dismissed early. The log read the other way round: there was no toast, then one, never two.
>
> A notification shows as a toast only when it was created after the tab opened the tenant, so that opening the app does not replay old news. The bell counts it either way. The test sometimes created its notification a moment before the reloaded page had opened the tenant, so no toast was due. The test now waits until the page is open and connected.
>
> While checking this we found a small gap from reading the code: on a computer whose clock runs some minutes ahead, a second tab can skip the toast of the first notification that arrives in those minutes. The bell still counts it. That needs a separate decision.
>
> This can be closed.

### #45

> Six test files no longer depend on wall time: the notification settings, the details page's actions, the grid's announcements (two files), the chart under a strict security policy and one popover test. They wait for the state they check, or move the clock themselves, and none proves less than before.
>
> The search page and the restored details page were fixed earlier in December.
>
> Left as they are: the grid's lazy editing and forced-colors tests, which wait on no fixed time, and the tests whose cost is a child process, a cold build or a cold disk (the Vitest copies check, the MCP server, the client tool's build and serve commands, and the fixture build's budget test).
>
> We suggest closing this after a quiet period, and opening an issue of its own for any test left here that fails again.
