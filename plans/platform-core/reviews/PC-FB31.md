# PC-FB31: The Windows nightly job's time limit, and WebKit's lost session on the report page

## Implementer notes

PC-FB31 is a fix batch of two items: **PC-F262** and **PC-F261**. It has no CHECKPOINTS.md entry;
the LEDGER rows and the brief scope it. Base c4cb86c8. No .NET source and no product code changed.
The changes are in `nightly-tier.yml`, the page watch in `@tellma/core-testing/e2e` (test support,
not shipped), the Acme E2E package's `page-watch.spec.ts` and README, and one line of
HUMAN-TESTING.md.

### PC-F262: `acme-e2e-windows` ran out of its 75 minutes (sharded at the cause)

**Where the time goes.** Measured from the log of nightly 50301970049, which was cancelled at test 935
of 990 with no failures:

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
