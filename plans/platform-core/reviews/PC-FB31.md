# PC-FB31: The Windows nightly job's time limit, and WebKit's lost session on the report page

## Implementer notes

PC-FB31 is a fix batch of two items: **PC-F262** and **PC-F261**. It has no CHECKPOINTS.md entry;
the LEDGER rows and the brief scope it. Base c4cb86c8. No .NET source and no product code changed.
The changes are in `nightly-tier.yml`, the page watch in `@tellma/core-testing/e2e` (test support,
not shipped), the Acme E2E package's `page-watch.spec.ts` and README, and one line of
HUMAN-TESTING.md.

### PC-F262: `acme-e2e-windows` ran out of its 75 minutes (sharded at the cause)

**Where the time goes.** Measured from the log of nightly 50301970049, which was cancelled at test 935
of 990. That run was not free of failures: `nightly.spec.ts:117` (@perf) failed both attempts,
`search-feedback.spec.ts:120` (@perf) failed in chromium and chromium-ar, and
`details-axe.spec.ts:148` failed once, then passed on retry. None of the three bears on the time
limit; they are handed back to the ledger (see Deviations).

- 958 result lines add up to 130.9 min of test time: chromium 84.5, chromium-ar 46.4.
- The longest files are hidden-leader-soak (15.2 min), multi-tab (7.6), multi-tab-polling (5.3)
  and users (3.6). The longest tests are the soak (912 s), the polling flow (318 s) and
  multi-tab:1013 (126 s).
- Setup takes about 6 min (the Acme publish about 4.5 of them). Starting the host takes 1.7-2 min.
- The smoke takes about 1.3 min (from nightly 50257306911, where 972 tests ran in 59.8 min and the
  job took 67.3).

CI runs 2 workers on the 4-vCPU windows-latest runner (50% of cores). The suite's current list
(`--list`, chromium + chromium-ar, `@quarantine` out) holds 992 tests, 136.7 min of measured
time. A 2-worker greedy simulation over that list gives 68.4 min of wall time, plus setup and host
start: the job no longer fits in 75 min. The suite simply outgrew one runner. No single slow test
or stall explains it, and raising the limit would only postpone the same overrun.

**What was built.** In `.github/workflows/nightly-tier.yml`:

- `acme-e2e-windows` is a matrix of three shards: `strategy.matrix.shard: [1, 2, 3]` and
  `fail-fast: false`, so one red shard never cancels the others.
- The job is named `acme-e2e-windows (shard N/3)`.
- Each leg runs the same setup as before: checkout, Node, .NET, LocalDB, the Release publish and
  the certificate trust.
- The suite step passes `--shard=N/3 --global-timeout 2700000` and has its own
  `timeout-minutes: 50`. A shard that runs out of time therefore ends itself and writes its report
  and traces before the step is killed.
- The job limit stays at 75 min.
- The clean-clone smoke runs once per run, on shard 3's leg (`matrix.shard == 3` added to its `if:`,
  `!cancelled()` and the certificate condition unchanged). Shard 3 ends soonest; shard 1 holds the
  long flows.
- The failure upload is still `if: failure()` per leg. It is now named
  `nightly-acme-e2e-windows-report-shard-N`, because artifact names must be unique within a run.
- The comments above the job and in the file header say why.

HUMAN-TESTING.md now names the job that runs the smoke: `acme-e2e-windows (shard 3/3)`.

**Why three shards, from the measured durations.** Playwright 1.61.1 shards by test count in
project order (fullyParallel: one test per group), not by duration. Simulated wall time for each
shard's tests on 2 workers:

| Layout | Shard wall times (min) |
| --- | --- |
| 2 shards | 41.7 / 26.7 |
| **3 shards (chosen)** | **31.3 / 19.7 / 17.4** |
| 4 shards | 26.0 / 16.1 / 12.5 / 14.2 |
| Soak in its own job + 2 shards | 34.1 (soak job ~15 + setup) / 26.6 |
| Soak in its own job + 3 shards | 23.7 / 19.7 / 17.4 |

Three shards keep the longest leg well inside the limit, and one more leg than two is cheap. A
separate soak job would add a fourth full setup (about 8 min of publish and host start) to save
about 7 min on shard 1. That job would need its own grep plumbing and would remove the soak from
the shard in which it now overlaps other work. Shard 1's tests add up to 62.6 min over 2 workers
(31.3 wall), so the soak does not leave a worker idle there.

**Estimated job lengths** (setup about 6 + host start about 1.7 + tests):

| Leg | Estimate |
| --- | --- |
| Shard 1 | about 39 min |
| Shard 2 | about 27.5 min |
| Shard 3 | about 25 min, plus the 1.3 min smoke: about 26.5 min |

The worst case a leg can reach is about 6 + 50 + 15 = 71 min, inside the unchanged 75.

### PC-F261: WebKit's lost session on the report page (neither the product nor the test's sign-in)

**Reproduction.** The flow is `warm-launch.spec.ts`, "the credit exposure report's page draws its
output in place of its skeleton with no shift", on webkit with `--workers 1 --retries 0`. Two runs
were made before the fix:

- `--repeat-each 10 --trace on`: 10 of 10 passed (13.9 min).
- `--repeat-each 20 --trace retain-on-failure`, with `DEBUG=pw:browser*`: 19 passed and repeat 17
  failed. The run also logged two non-test errors, "worker process did not exit within 300000ms":
  WebKit hung while closing.

PC-FB29's two local runs of the same flow failed the same way (1 of 5 and 1 of 8). That makes 3 of
43 runs on this machine. The Linux nightly's WebKit logs carry no "internal error".

**What the failing run shows.**

- **The browser's stderr.** At the failure, WebKit printed
  `ERROR: WebKit encountered an internal error. This is a WebKit bug.` from
  `WebLoaderStrategy::internallyFailedLoadTimerFired`.
- **The trace.** The test navigates from /1, signed in and warm, to
  `/1/reports/acme-credit-exposure`:
  - The previous document's keepalive `POST /api/client-telemetry` failed with that internal
    error.
  - The new document's boot ran warm: the profile cookie was present when the boot script read it.
    The app rendered.
  - With no request to the server at all (no `/bff/user`, no API call), the page then showed
    "Your session ended". The app's `check()` had found the profile cookie gone.
  - `ngsw-worker.js` was fetched again (07:18:59.347). In the whole trace it was fetched only at
    the start and at that moment.
  - The final `/ngsw/state` shows a freshly installed worker: no clients, "Last update check 15s".
- **The host's log.** The browser's single long-lived HTTP/2 connection (open since 07:18:11) was
  reset at 07:18:58.716 ("Connection id … reset"). The trace puts the internal error at 07:18:58.705.
  A new connection then fetched the metadata, `ngsw-worker.js` and the worker's whole asset set
  again from 07:19:04.
- **PC-FB29's failures.** They show the same signature, one step further on:
  - internal errors on the manifest, the metadata and the telemetry POST;
  - "page error: Internal error";
  - the boot's redirect to `/bff/login`, ending on the identity engine's Login page, so its cookies
    were gone too;
  - the page watch's "boot record: none" and "controller: none".
- **Windows Error Reporting.** It holds no WebKit crash. The only crash reports are
  chrome-headless-shell and dotnet. That fits WebKit's own termination of an unresponsive network
  process (`NetworkProcessProxy::didBecomeUnresponsive`) at least as well as a crash. Which of the
  two it was is not proven.

**Why the session goes.** In WebKit, three things raise this internal error for a load:

- the web process cannot send the load to the network process over IPC;
- the network process went away (`networkProcessCrashed` fails every pending loader);
- a non-navigation load has no source origin.

The first two mean the network process was lost. The connection reset at the same millisecond,
and the cookies and worker registration disappearing together, point there. A Playwright context is
an ephemeral website data store. Its cookie jar, service worker registrations and storage live in
the network process alone, so they go with it, and the replacement process starts empty. Everything
after that is the app behaving as spec 0024 §4.2 and §8.6 require:

- a boot with no profile cookie leaves for the sign-in;
- a running app whose profile cookie vanished shows the session-ended dialog.

The test's sign-in is not involved: the cookies were present and the app was signed in seconds
before, on the same context. A real Safari keeps its cookies and worker registrations in a
persistent store, so this is not a product fault either.

**What was built.** This is diagnostic only. No retry and no workaround were added, so the flow still
fails red when WebKit loses its network process. The page watch's report now names the loss, so the
next reader does not chase the session:

- `tm-page-report.ts`:
  - `tmBrowserNotes(events)`: when the watch recorded a load failed with "WebKit encountered an
    internal error", the report gets a section "The browser:" right after the page's state. The
    section gives the time and says what the error means and what goes with it.
  - `tmCookieNames(cookies)`: the context's cookie names, each once and sorted, never their
    values.
  - `tmPageReport` writes the new section.
- `tm-page-watch.ts`: the report reads `context.cookies()`, bounded like the other reads, and adds
  a `cookies:` line to the state. It does so whether or not the page is gone, since cookies belong
  to the context. The documented bound moves from about 22 s to about 27 s.
- `tm-page-report.spec.ts`: three unit tests:
  - the cookie names (deduplicated, sorted, `none`);
  - the note and where the report places it;
  - no note for other failures, including a console line that only mentions the error.
- `page-watch.spec.ts`:
  - `REPORT_BOUND_MS` goes from 25 s to 30 s, for the fifth bounded read;
  - the warm-page report must list `__Host-tellma.session` and `tellma.profile` by name.
- The E2E README has a paragraph on the WebKit-on-Windows loss and how the report names it.

Neither `tmBrowserNotes` nor `tmCookieNames` is exported from the entry point. `api:check` is
unchanged.

After the change, the same flow passed `--repeat-each 10` 10 of 10 (13.1 min). The fault is
intermittent, so that run only shows the diagnostic does not disturb the flow. `page-watch.spec.ts`
passed 14 of 14 on chromium and chromium-ar, the new cookies assertion included.

### Deviations

- None against the specs.
- PC-F261 has no product or sign-in fix because neither is at fault (evidence above). The item's
  outcome is the diagnosis plus the report's naming of it. The browser fault itself stays as it
  is. It is local to Playwright's WebKit on Windows, which CI does not run (the nightly runs WebKit
  on Linux).
- PC-F262 fixes the time limit only. The three other failures of nightly 50301970049's Windows job
  (`nightly.spec.ts:117` @perf, both attempts; `search-feedback.spec.ts:120` @perf, both
  languages; `details-axe.spec.ts:148`, failed once then passed on retry) are out of this batch's
  scope and are handed back to the ledger, each to a row of its own.

### Open risks

- **Count-based sharding drifts.** Playwright splits by test count, not duration, so new long
  flows in the English project's early files make shard 1 grow fastest. The 45-minute global
  timeout leaves shard 1 about 1.36 times its estimated 33 min (tests plus host start). If shard 1
  passes about 40 min, the next step is a fourth shard or moving the soak into a job of its own.
- **One smoke, on shard 3 only.** If shard 3's setup fails before the certificate step, no smoke
  runs and its result is missing from that night's run. It still shows red through the leg.
- **The soak sits in shard 1.** The soak and the polling flow land in shard 1 because of their
  files' order, not by design. Renaming or reordering spec files moves them.
- **Not proven in CI.** The three-shard layout is checked only by YAML parsing and by reading. The
  orchestrator's nightly dispatch is the proof.
- **Crash or termination.** Whether WebKit's network process crashed or was terminated as
  unresponsive is unproven. WER holds no WebKit dump, and Playwright's WebKit does not log the
  reason. Either way the effect, and the fault's location, are the same.
- **One more read in the report.** The cookies read adds up to 5 s to a report on a stuck browser.

### What reviewers should examine hardest

- **`nightly-tier.yml`:**
  - the smoke's `if:` (`!cancelled() && matrix.shard == 3 && steps.trust.outcome == 'success'`);
  - the shard index in `--shard=${{ matrix.shard }}/3`;
  - that the global timeout (2 700 000 ms) is below the step's 50 min, and the step plus setup
    plus smoke below the job's 75;
  - the artifact name;
  - that no other job `needs:` this one, and none references its old name or artifact.
- **Whether the PC-F261 evidence supports "browser, not product".** In particular, look for any
  path by which the app itself could delete the profile cookie between the warm boot and
  `check()` on a document that sent no request:
  - `TM_PROFILE_COOKIE_DELETE` runs only after `check()` reports the cookie missing;
  - BFF logout's `Clear-Site-Data` is `"cache"` only, and no logout ran.
- **`tmBrowserNotes`' wording.** It must not over-claim. The note says the error is "as it fails
  the loads in flight when it loses its network process". A lone internal error from WebKit's third
  source (a load with no source origin) would read the same.

## Review 1

Scope: commit 83961fda, read against the PC-F262 and PC-F261 rows, D-011, D-517, D-548, D-553,
D-559, D-560, PROCESS §5.3, PLAN §6-§7, spec 0024 §4.2, §8.6 and §14, and the implementer's
scratchpad evidence (PC-FB31-fail1, PC-FB31-lists, PC-FB31-simulate.py, fb29-nightly/win-full.log).
No builds or tests were run (D-424). The dispatch 50331708972 on 83961fda was still running at
review time; its job list already shows the three legs named `acme-e2e-windows (shard N/3)`.

What was checked and holds:

- **PC-F262, the matrix and every `if:`.** The job-level `if:` names no matrix value, so it is
  evaluated before expansion; `name:` may use the matrix. The smoke's `matrix.shard == 3` compares
  a number with a number. `if: failure()` on the upload is unaffected by the smoke being skipped on
  legs 1 and 2. No job `needs:` this one, and nothing outside plans/ names the job or its old
  artifact (`git grep` over the tree; CONTRIBUTING.md and the E2E README never named the job).
- **No test lost or doubled.** The three `--list --shard=N/3` lists (331, 331, 330) are disjoint,
  and their union equals the unsharded list of 992, with no `@quarantine` test in it. Each leg has
  its own runner, so LocalDB, the port (`hostPort`, OS-assigned) and the certificate trust cannot
  collide, and each leg runs its own `globalSetup` on its own database.
- **The global timeout cannot cut a shard's report.** Playwright's global timeout covers the
  webServer start (as ci.yml's Linux shards already rely on) and the run then tears down and writes
  the HTML report; the 5 minutes between 45 and the step's 50 cover that. Worst case per leg:
  setup about 6.2 (13:09:41 to 13:15:52 in win-full.log) + 50 + 15 (smoke, leg 3) = 71 < 75.
- **The estimates.** Re-running PC-FB31-simulate.py over the lists and win-full.log reproduces
  31.3 / 19.7 / 17.3 min, and the log gives setup 6.2 min and host start 1.8 min (to "Running 990
  tests"), so 39 / 27.5 / 26.5 stand. Note: the fallback log PC-FB31-logs/win-50257306911.log is a
  tab-prefixed `gh run view --log` export that the script's regex never matches, so every duration
  came from win-full.log alone. That is the conservative choice: per test, that run was a median
  1.24x slower than 50257306911 (p10 1.0, p90 1.55, 800 tests in common).
- **Is a separate soak job better now?** Not yet. Shard 1's 33 min (tests plus host start) sit
  12 min under its 45. The soak (912 s) and the polling flow (318 s) are fixed wall-clock waits
  that do not grow on a slow runner; scaling only the other 42 min of shard 1's test time, the
  shard reaches 45 min at about 1.5x the speed of the already slow FB29 run, about 1.85x the speed
  of 50257306911. Count-based sharding keeps shard 1 at a third of the tests, so suite growth
  spreads over the three legs. A fourth setup (about 8 min of runner time) to save 7 min on one
  leg is not worth it today; the implementer's trigger (shard 1 over about 40 min) is the right
  watch.
- **PC-F261, the evidence.** It excludes the product and the test's sign-in:
  - The host log shows the browser's HTTP/2 connection 0HNQT2SQ9JIBH, opened at the sign-in's
    `/bff/login` (07:18:11.798), reset at 07:18:58.716. Between the last answered request
    (07:18:58.627, hub negotiate) and the reset, the host got no request at all. The new document's
    navigation came from the worker's cache. No `/bff/logout`, no 401 and no response that could
    carry a clearing Set-Cookie reached the browser after the cookie-bearing requests at
    trace 45.06 s.
  - The identity and session cookies are HttpOnly, so no app code can delete them. The app's only
    deletions are of the profile cookie, on the expiry and sign-out paths
    (`tm-session-flows.ts:380`, `:601`, `:680`, `tm-session-paths.ts:160`), each after the session
    had already ended. PC-FB29's failures went on to the identity engine's Login page, so the
    HttpOnly identity cookie was gone too. JavaScript cannot do that.
  - The worker's whole asset set was fetched again from 07:19:04 on the new connection. Cache
    Storage was lost along with the registration, and the app clears Cache Storage only on
    sign-out. No client code calls `unregister()`. `ngsw-worker.js` reached the host once per
    repeat (at each sign-in) and once more only at the failure.
  - The test and its support code never touch cookies, storage state or registrations.
- **Should the flow be scoped on Windows WebKit?** No. CI never runs WebKit on Windows. A `skip`
  would hide real regressions of the flow on that engine, and `test.fail` would be wrong 40 times
  in 43. D-011 and PROCESS §5.3's quarantine are for tests that flake in CI, and this one does
  not. With the README paragraph and the new note, a local failure explains itself.
- **No secret in the report.** `tmCookieNames` takes only `name`. The `within` failure line is
  the first line of the error's message, which names no cookie values. The E2E assertion's regex
  matches the sorted order (`_` sorts before `t`), and `\b...session\b` rejects a chunk name such as
  `...sessionC1`, while the base cookie still matches.
- **Rules.** TSDoc is on `tmCookieNames`, `WEBKIT_INTERNAL_ERROR` and `tmBrowserNotes`. No PC ids
  or plans/ paths appear in code, docs, test names or the README paragraph. Neither helper is
  re-exported from the entry point. The core-testing unit run counted 12 files, which matches the
  package's 12 spec files, so the new unit tests ran.

### Findings

**R1-1 (minor): PC-F262's other Windows failures are neither handled nor handed back, and the
notes say the run had none.** `plans/platform-core/reviews/PC-FB31.md:13-14` says 50301970049
"was cancelled at test 935 of 990 with no failures". win-full.log shows otherwise:
- `nightly.spec.ts:117` (@perf) failed both attempts (lines 1372, 1465);
- `search-feedback.spec.ts:120` (@perf) failed in chromium and chromium-ar (lines 1575, 2054);
- `details-axe.spec.ts:148` failed, then passed on retry (lines 1140-1141).

The LEDGER row lists these under "Also seen". The batch does not mention them, in the notes or
under Deviations. Scenario: PC-F262 is marked done when this batch lands, and these failures lose
their only ledger entry, contrary to D-548, which wants every nightly failure tracked. Fix:
correct the sentence, and add a Deviations line saying the three are out of this batch's scope
and need rows of their own. The orchestrator can then open them.

**R1-2 (minor): the browser note states a conclusion that its trigger alone cannot support.**
`client/projects/core/tellma-core-testing/e2e/tm-page-report.ts:116-118` fires on any single
load failed with "WebKit encountered an internal error". It then asserts that the context's
cookies, storage and registrations "go with it", and that a later sign-in page or session-ended
dialog is "not the cause". The first such load in both the FB31 trace and the unit fixture is
the departing document's keepalive `POST /api/client-telemetry`. That is exactly the kind of
load that WebKit's other two sources (no source origin, or an IPC send that fails without
losing the process) could also fail. Scenario: a real product regression ends the session in
WebKit while one stray keepalive fails this way. The report's first section then tells the
reader the browser did it, and sends them away from the fault. The implementer flagged this risk
but left the wording definitive. Fix: make the note conditional on evidence the report already
has. Either word it as "WebKit raises this when it loses its network process; if the cookies line
also lacks the session's cookies, a sign-in page or session-ended dialog after it is the app
answering that loss", or pass the cookie names into `tmBrowserNotes` and only claim the loss when
`none` was read (or say "cookies still present" otherwise). Add a unit test for the branch that
does not claim the loss.

**R1-3 (minor): the "without its value" test cannot fail on a leaked value.**
`client/projects/core/tellma-core-testing/e2e/tm-page-report.spec.ts:303-312` titles itself
"names each cookie once, sorted and without its value". Its inputs carry no `value`, though, so
an implementation that printed `name=value` from the Playwright `Cookie` objects that
`tm-page-watch.ts:257` passes in would still pass the test. The brief makes that very property the
point of the change. Fix: pass objects with a `value` (for example
`{ name: '__Host-tellma.session', value: 'secret-1' }`, cast or typed as Playwright's `Cookie`),
and assert that the output contains no `secret-` and no `=`.

### Responses

- **R1-1: fixed in fix1.** The implementer notes no longer say the run had no failures. They name
  the three failures, and a Deviations line hands them back to the ledger, each to a row of its own.
- **R1-2: fixed in fix1.** `tmBrowserNotes(events, cookies)` now takes the names of the context's
  cookies (`null` when the report could not read them), and `TmPageReportInput` carries them.
  - The note claims the lost session only when the cookies were read and hold no
    `__Host-tellma.session`. It then reads: "If the test had signed in, a sign-in page or a
    session-ended dialog after it is the app answering the loss of its session, not the cause."
  - Otherwise it records the error, says WebKit raises it "when it loses its network process, and
    for other faults too", and adds either "The context's cookies still hold the session cookie."
    or "The report could not read the context's cookies.". It draws no conclusion.
  - New unit test "records WebKit's internal error without a verdict when the session's cookie is
    still there or the cookies were not read", for both branches. The loss test now passes
    cookies with no session.
  - The E2E README paragraph says when the report calls the session lost.
- **R1-3: fixed in fix1.** The cookie-name test passes cookies with values (`secret-profile`,
  `secret-session`, `secret-profile-2`), typed as name-and-value objects. It asserts that the
  output contains neither `secret-` nor `=`.

## Integrate

The train leader, with no follower. This merges origin/platform-core at c5156861 into the fix1 head
59c4d54d. That brings in PC-FB30 fa1a5a34: the lazy entity declarations, the Linux visual
baselines and the `@visual` skip off Linux. The merge had no conflicts. platform-core touches none
of this batch's files: `nightly-tier.yml`, the page watch and its report, `page-watch.spec.ts`, the
E2E README and HUMAN-TESTING.md.

Checks on the merged tree (Windows, local). No e2e and no full suite was run, because another
slot's timing measurement needed a quiet machine:

- Client: lint and typecheck pass. `tm-page-report.spec.ts` alone passes, 23 of 23.
- Acme E2E: lint and typecheck pass.
- `nightly-tier.yml` parses as YAML. `acme-e2e-windows` keeps its name
  `acme-e2e-windows (shard ${{ matrix.shard }}/3)`, its matrix `[1, 2, 3]` with fail-fast off,
  and its 75-minute limit.
- `git merge-tree` against origin/platform-core is clean.
- The nightly tier on pc/PC-FB31 is the orchestrator's dispatch, not repeated here.

The checks above ran on a merge with 5a41b098. Its successor c5156861 changes only LEDGER.md and
DECISIONS.md, so they stand for this merge.

### CI fixes 1 (the exporter test saw another host's span)

CI 50334975214 on 46d2b229 failed one test, only in build-test (ubuntu-latest):
`ClientTelemetryRelayTests.An_exporter_sees_custom_events_and_warning_traces_under_the_item_s_trace_and_no_span`
at `ClientTelemetryRelayTests.cs:254`. The recorder held a span
`Microsoft.AspNetCore.Hosting.HttpRequestIn` for `GET /api/distribution-info`, under trace
`4bf92f3577b34da6a3ce929d0e0e4736`. This batch changed no .NET code.

**Cause: a test-isolation race.** It is not a product fault.

- The test's `TelemetryRecorder` adds a processor to its own host's tracer provider. A tracer
  provider hears ASP.NET Core's activities through an `ActivityListener`, and listeners are
  process-wide: every listener matches every `Microsoft.AspNetCore` source in the process, so each
  host's recorder also records the spans of every other host open in parallel.
- `ObservabilityTests.A_request_runs_under_the_trace_its_traceparent_names` sends exactly that
  request, `GET /api/distribution-info` with `traceparent 00-4bf92f35…-…-01`. That is the W3C
  example trace id. In the CI log it finished just before the failure.
- `ClientTelemetryRelayTests` used the same W3C id as its `OtherTraceId`, and its last assertion
  says no span carries the items' trace ids. When the two classes ran in parallel, the other host's
  span carried this test's id, and the assertion failed.

**Fix, at the cause.**

- The test makes its two trace ids at random (`ActivityTraceId.CreateRandom()`), with a comment
  explaining why. A span under one of them can therefore only be its own host's, and the
  "no span" assertion keeps its full meaning.
- The item-activity assertion is unaffected. `ClientTelemetryWriter` makes those activities with
  `new Activity(...)`, outside any `ActivitySource`, so no listener in any host hears them.
- `TelemetryRecorder`'s XML doc now says that its spans include those of other hosts open in
  parallel, and that a test asserts only on spans it can tell are its own. That stops the next
  test that uses it from repeating the race.

The class's other tests keep their constant ids: they assert on log records captured per host, not
on spans.

**Checks.**

- `dotnet build` of `Tellma.Core.AspNetCore.Tests` in Release: "Build succeeded", 0 warnings.
- `dotnet test` on that project in Release, with `--filter "FullyQualifiedName~Observability"`,
  run seven times: 123 of 123 passed each time.
- `dotnet format --verify-no-changes` on the project is clean.
- No e2e and no full suite was run.
