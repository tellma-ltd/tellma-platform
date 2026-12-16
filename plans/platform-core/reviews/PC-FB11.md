# PC-FB11: Client unit test stability: cold-chunk timeouts, diagnostics timing, page-visits flake, Windows vitest connect, quarantine docs

## Implementer notes

PC-FB11 is a fix batch of five items (D-517): PC-F142, PC-F153, PC-F160, PC-F122 and PC-F159. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All five are in commit 1
on `pc/PC-FB11`. None was dropped, but PC-F153 ends without a product change (deviation 1), and
PC-F159 has no .NET test to move onto the new trait (deviation 3).

### What was built

**PC-F142: admin specs time out on their first test under load** (`tm-locale-fields.spec.ts`,
`tm-role-details.spec.ts`, `tm-setting-field.spec.ts`)

- Cause. Each file's first test waits, under the 4 s `tmSettleUntil` deadline, for code that loads
  lazily:
  - the fields' edit side (`@tellma/core/entity-editing`, through `ɵtmFieldEditorLoader`) in the
    locale and settings specs;
  - the keys' own edit controls (`./tm-setting-field-edit`) in the settings spec;
  - the role page's two `@defer (on immediate)` tabs (`./tm-role-permissions`,
    `./tm-role-members`) in the role spec.
- When the 15 admin files run together, that first fetch from the test server queues behind every
  other file's. The browser keeps at most six requests to one host in flight, so a cold chunk can
  wait several rounds of the queue: the 7 to 10 s the row measured.
- Fix. Each file warms exactly those chunks in a `beforeAll` with a 60 s hook limit, as the access
  and search specs do. Each warm-up has a comment saying why. The 4 s deadline is unchanged: it
  still bounds everything a test does once its code is loaded.

**PC-F160: tm-page-visits 'times a navigation that keeps its page…'** (`tm-page-visits.spec.ts`)

- Cause: the same cold load. Each test waits for its page under the 4 s deadline. The pages are
  the search host and the details host, plus the chunks their first reads load inside their own
  entry points (for search, the return and the bulk bar).
- Test 1 navigates to `/17/centers/5` but ends before the details host's code lands. So the named
  test, the fifth, is the first in the file to wait for the details host to publish its context
  ("the details host publishes its context"). Under load that load is cold, and it timed out.
- Fix. A `beforeAll` (60 s limit) starts the same rig the tests use. It visits `/17/centers`, then
  `/17/centers/5`, and waits with no deadline of its own until each page is ready and the details
  host has published its context. Then it resets the TestBed.
  - The search host's inner chunks are internal to `@tellma/core/search`, and the core import
    boundary forbids importing them from `src/`. Only a visit reaches them, so the warm-up visits
    instead of calling `import()`.
  - `TmPageVisits` keeps all its state on the instance (the `#visit` signal), so the warm-up's
    visits never reach the tests' telemetry or their first-visit rule.
- The rig setup moved into a `start()` helper, which the warm-up and `beforeEach` share.

**How PC-F142 and PC-F160 were reproduced** (no CPU burner: other slots share the machine)

- A local runner config, kept outside the repo, imports the client preset and adds a Vite
  middleware. The middleware holds the first request for each `/chunk-*.js` for a set time.
- With a 6 s hold and the original specs, 14 tests fail across the four files: every locale,
  setting and role test that waits for the edit side or grid, and every page-visits test. Each
  fails on its `tmSettleUntil` ("the edit controls load", "the editors load", "the permissions grid
  loads", "the page is ready"). This matches the CI and local symptoms.
- With a 2 s hold:

  | Specs | Result | Which tests failed |
  |---|---|---|
  | Original (control) | 3 of 59 fail | page-visits 1 and 2 ("the page is ready"); role-details 1 ("the permissions grid loads") |
  | Fixed | 59 of 59 pass | none |

- At 6 s the fixed specs fail for reasons the simulation creates, not the specs:
  - The page-visits warm-up runs past its 60 s limit: 95 chunks, six in flight, 6 s each, is about
    96 s.
  - The role spec's first test runs past its 15 s limit while `tmEntityRig` loads the shell and
    home chunks. That is the rig's own `start()`, which every admin spec shares, and it is outside
    the 4 s deadline.

  Neither is a realistic load.

**PC-F153: tm-diagnostics "builds the text of 100 requests in under 2 ms"** (`tm-diagnostics.spec.ts`)

- Measured in the browser, locally, with a scratch spec that was deleted afterwards:
  - Steady state: `tmDiagnosticsText` builds 100 lines in 0.11 to 0.20 ms, averaged over batches
    of 500 calls. That is a tenth of the 2 ms figure.
  - The first ten calls take 3.9 to 4.5 ms together.
  - The page's clock reads in 0.1 ms steps (`crossOriginIsolated` is false). The CI value,
    5.199999999953434, is one of those steps.
- The row's suspects:
  - Intl/Arabic formatting: the text uses no Intl. Digits come from `toFixed`, `padStart` and
    arithmetic.
  - Timer resolution: 0.1 ms, far below 5.2 ms.
  - Runner load: the remaining cause. The failing run's client-windows step logged 307 s of tests
    in 116 s of wall time, so the 4-vCPU runner had about three pages busy at once. The test had
    passed on every client-windows run from PC-113 (2026-11-24) until that one.
- The old measure was ten back-to-back single calls after five warm-ups. All ten fall inside one
  burst of about 50 ms, often in code the engine has not optimized yet, and each is read at the
  clock's 0.1 ms step.
- I tried a product change anyway: a line built with no `Date`, array or closure. It saved 15 to
  35 % in steady state and nothing on the first calls, well inside the noise of the old measure.
  That is not a root cause, so I reverted it rather than ship an unexplained micro-optimization.
- Fix: a sturdier measure, with the 2 ms figure unchanged.
  - 50 warm-up calls.
  - 30 samples of ten calls each, so each call's share is read in 0.01 ms steps.
  - A 15 ms timer pause before each sample, which spreads the samples over about half a second so
    no one burst covers them all.
  - The best sample is compared with 2 ms. The skip and its comment are gone.

**PC-F122: "Cannot connect to the server in 60 seconds" on windows-latest**
(`tellma-core-tools/src/vitest/index.ts`, `watchdog.spec.ts`)

- Evidence (CI 46949828494, attempt 1, Acme unit step):
  - Three sessions on `localhost:63315`.
  - The session given `invoice-search.spec.ts` got its tester connected about 4 s after its
    siblings: two of Vitest's 2 s reconnects.
  - That file never ran. At 300 s the watchdog reported the session's page error "Cannot connect
    to the server in 60 seconds", with no open requests.
- Mechanism, from `@vitest/browser`'s `client.js`:
  - A reconnect replaces the client's open promise.
  - The tester's `execute` handler had already awaited the first promise. That promise never
    resolves, and its 60 s timer rejects it.
  - So one failed first connect strands the file. This is an upstream Vitest bug.
- Why only Windows: 63315 (Vitest's default) lies inside Windows' ephemeral range, 49152 to 65535.
  Windows hands out its outgoing connections' ports from that range and reserves blocks of it for
  Hyper-V, WSL and Docker. Linux's range (32768 to 60999) does not contain 63315.
  - The same reservation causes D-490's local `listen EACCES`. This machine excludes 63262 to
    63361.
  - The failed first connect itself could not be reproduced, so its exact trigger is unproven.
- Fix. The shared preset (`tmVitestConfig`, which the client and Acme `vitest-base.config.mjs`
  both re-export) sets `test.browser.api` to `{ port: 31315, strictPort: false }`.
  - 31315 is exported and documented as `TM_VITEST_BROWSER_PORT`.
  - It lies below every ephemeral range (Linux 32768, Windows and macOS 49152), so no Windows
    reservation covers it.
  - With `strictPort: false`, parallel worktrees each move on to the next free port.
  - The builder merges the runner config's `test.browser` with its own, so the CLI's browser
    options still apply.
- A new test in the preset's describe pins the port's range.
- Verified locally without D-490's wrapper:
  - `ng test core` runs. It failed with `listen EACCES` on 63315 before the change.
  - The Acme unit suite passes, 41 of 41.

**PC-F159: quarantine docs, and a .NET Quarantine trait** (`CONTRIBUTING.md`, `ARCHITECTURE.md`,
`.github/workflows/ci.yml`, `.github/workflows/nightly-tier.yml`, Acme integration tests' README)

- Playwright. The doc now matches practice: `@quarantine` goes at the start of the title, as
  `e2e-quarantine-summary.mjs` keys its rows by title path. This was the row's smaller change.
- .NET: a real `[Trait("Category", "Quarantine")]`.
  - Every PR-tier filter (ci.yml, three) and every other nightly filter (Nightly steps and the
    Windows integration steps) gains `Category!=Quarantine`.
  - The nightly `dotnet` job gains a "Quarantined dotnet tests" step: `Category=Quarantine&Live!=true`
    on Linux, and the non-integration, non-E2E subset in `dotnet-windows`.
  - The step runs even when the nightly step before it failed, and has `continue-on-error`, so a
    known flake never decides the verdict and shows as a warning.
  - The Linux job's trace upload also runs when only the quarantine step failed.
- Every filter in CONTRIBUTING.md and in the Acme integration tests' README matches.
- ARCHITECTURE.md's CI bullets now describe the title form and the fourth trait.

### Deviations

1. PC-F153 has no product change. The brief asked for a root cause in product code, but the code
   costs 0.11 to 0.20 ms against the 2 ms figure. The flake is the measure under runner load, and
   the fix is to the measure. Spec 0026 §14's figure is unchanged.
2. PC-F122 changes the repo for what D-490 handled with a local wrapper: D-490 says no repo change
   is made for a local reservation. The row asks for the repo change. Once this lands, the wrapper
   in the shared scratch folder is no longer needed.
3. PC-F159's "move D-476's test onto it" is moot. No .NET test carries a quarantine today: D-476's
   `SupportRequestTests` test was un-quarantined by an earlier fix. The trait, filters and nightly
   step are in place for the next one.

### Open risks

- The Vitest reconnect bug (a stranded `execute`) is upstream and unpatched. If a first connect
  still fails on the new port, the watchdog ends the run at 5 minutes with the same evidence.
- The diagnostics bound is still a wall-clock bound. A runner loaded for the whole half second of
  sampling, at more than ten times this machine's per-call cost, would still fail it. The row asks
  for the figure to be kept, so I did not make the bound runner-aware.
- The warm-ups remove cold loads only from the waits they cover. Other admin specs' first tests
  still wait on the rig's shell and home chunks within the 15 s test limit.
- PROCESS.md §11's local dotnet filters do not exclude `Category=Quarantine`. That file is not
  mine to edit.

### What to examine hardest

- `nightly-tier.yml`: the quarantine steps' `if:` and `continue-on-error`, the trace-upload
  condition, and that no nightly filter still selects quarantined tests.
- `tm-page-visits.spec.ts`: whether a TestBed rendered in `beforeAll` and then reset can leak into
  the first test. The global Angular hooks reset it again before each test.
- `tm-diagnostics.spec.ts`: whether the new sampling still bounds the figure the spec names, and
  does not loosen it.
- `index.ts`: the port's TSDoc claims and the merge with the builder's own browser options.

## Review 1

Reviewed commit d1129a3b by reading the diff, the five touched specs, the Vitest preset and its
test, both workflows, CONTRIBUTING.md, ARCHITECTURE.md, spec 0026 §14, `@angular/build` 22.0.5's
Vitest runner (`plugins.js`, `executor.js`) and `@vitest/browser` 4.1.9's `client.js`. Nothing was
built or run (D-424). The pc/PC-FB11 CI run for this commit (49768185863) was skipped, so there is
no CI evidence yet; the findings that depend on a run say so.

Judged and accepted without a finding:

- PC-F142: the warm-ups import exactly the modules the first tests wait on (`ɵtmFieldEditorLoader`
  loads `@tellma/core/entity-editing`, `tm-setting-field.ts:565` loads `./tm-setting-field-edit`,
  and the role page's two `@defer (on immediate)` blocks load `./tm-role-permissions` and
  `./tm-role-members`). A dynamic import of the same module resolves to the same chunk, so the
  warm-up covers what the deferred blocks fetch. The access and search specs set the precedent.
  This does not hide a product slowness under D-011: the cost removed is the test server's
  delivery of a chunk queued behind 15 files' loads, not the product's chunk size or load path,
  which the size budgets and the e2e launch gates measure. The 4 s settle deadline is unchanged.
- PC-F160: `TmPageVisits` keeps its state on the instance and removes its `pagehide` listener on
  destroy (`tm-page-visits.ts:163-164`), and no module-level state in `observe/`, `context/` or the
  app rig survives `TestBed.resetTestingModule()`, so the warm-up's two visits cannot reach the
  first test's "first visit". The warm-up's `until` has no deadline of its own, but the 60 s hook
  limit bounds it.
- PC-F153: the new measure is still meaningful. A sample is the mean of ten calls, which is never
  lower than the fastest of the same ten, so each sample is stricter than the old one; what it gains
  is 30 samples spread over about half a second, so one burst of runner load no longer covers them
  all. The 2 ms figure is spec 0026 §14's, unchanged, and the skip is gone. The measure now bounds
  the warmed, steady-state cost rather than a cold call, which is what a user's Copy pays; the
  implementer's figure for the first ten calls (3.9 to 4.5 ms together) keeps that well under 2 ms
  too, so I raise no finding, but nothing pins the cold call.
- PC-F122's port choice itself: 31315 is below Linux's (32768), macOS's and Windows' (49152)
  default ephemeral ranges. `strictPort: false` is Vitest's own default, and Vite moves to the next
  port on `EADDRINUSE`, so parallel local worktrees are safe; each CI job runs on its own VM. The
  builder deep-merges the runner config's `test` into its project config (`plugins.js:213-214`,
  Vite's `mergeConfig`), so the CLI's browser options and `browser.api` coexist. The new preset test
  fails if the port or the fallback changes.
- PC-F159's filters: every `dotnet test` filter in ci.yml and nightly-tier.yml now excludes
  `Category=Quarantine`, and VSTest's `!=` on a multi-valued trait is false when any value matches,
  which the existing `Category!=Nightly` already relies on.

### Findings

**R1-1 (major): the documented Playwright quarantine form is not the one practised.**
`CONTRIBUTING.md:56-57` now says to put `@quarantine` "at the start of its title
(`test('@quarantine pastes …')`)", and `ARCHITECTURE.md:1231` says "`@quarantine` at the start of
its title". The commit message says this is "as practised". It is not: all 18 quarantined tests in
the repository put the tag at the end of the title (for example
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/settings.spec.ts:267`, `shell-warm.spec.ts:75`,
and `view-toggle.spec.ts:100`, which appends `' @quarantine'`), and so does the summary script's own
test (`client/tools/tests/e2e-quarantine-summary.spec.mts:79`). PC-F159's Playwright half was to
make the doc and the practice agree, and they still disagree, now in both documents. The next
quarantine will either follow the doc and differ from every existing one, or follow the code and
contradict the doc. Functionally nothing breaks, since the tier greps match the tag anywhere in the
title. Fix: document the practice: the tag goes in the title, conventionally at its end
(`test('pastes … @quarantine')`), and say in CONTRIBUTING.md:45-48's general paragraph that a tag
may sit anywhere in the title (the repository has 76 tags at the start and 75 at the end, and no
use of the `tag` option). Correct the same sentence in ARCHITECTURE.md:1231.

**R1-2 (major): a hanging quarantined .NET test can still decide the nightly verdict.**
`.github/workflows/nightly-tier.yml:110-114` and `:153-156` run the quarantine steps inside the
`dotnet` and `dotnet-windows` jobs, which decide the verdict, with `continue-on-error` but no
`timeout-minutes`. `continue-on-error` covers a failing step, not a job that runs out of time. A
quarantined test that hangs (deadlocks and load timeouts are among this repo's known .NET flakes)
runs the job into its 120-minute limit (`:76`, `:128`). GitHub then cancels the job, the run is red,
and the Linux job's trace upload is cancelled too. That is exactly the case the step exists to keep
out of the verdict. The Playwright quarantine jobs avoid it because they are jobs of their own with
job-level `continue-on-error` (`:500`, `:554`). Fix: move the .NET quarantine into its own job
(Linux and Windows legs, job-level `continue-on-error`, its own build or a reused build artifact),
as the Playwright quarantine does. Failing that, give each quarantine step a `timeout-minutes` that
leaves the job's later steps room inside its limit, and check with a nightly dispatch that a
timed-out step under `continue-on-error` leaves the job green. Only a dispatched run can settle that
last point.

**R1-3 (major): PC-F122 lands as fixed, but the change does not address the failure it records.**
The implementer's own evidence (review notes, "PC-F122") is that, in CI 46949828494, three sessions
used the same server on 63315, two connected at once, and one tester's first WebSocket failed and
reconnected about 4 s later. `@vitest/browser` 4.1.9's `client.js:422-457` then strands the file:
`registerWS()` replaces `openPromise` on each reconnect, and an `execute` that already awaited
`waitForConnection()` holds the first promise. Nothing resolves it, and its 60 s timer rejects it
("Cannot connect to the server in 60 seconds"). A Windows port reservation cannot explain that
pattern: a reserved port fails the server's `listen` with `EACCES` for every session, before any
test (D-490's symptom), not one session's first connect while its siblings on the same port
succeed. The notes concede that "its exact trigger is unproven". So the port move fixes D-490's
local `EACCES`, which is worth keeping, but under D-011 it is not a root cause of PC-F122, and the
commit's Deviations do not say that the item lands without one. On recurrence, the watchdog ends
the step at 5 minutes with the same evidence, which is what the row's "fail with evidence" already
had before this change. Fix: either make the step reliable against the mechanism that was
identified, with a `pnpm patch` of `@vitest/browser` so that a waiter on the connection is resolved
by whichever socket opens first (one long-lived deferred that `registerWS` resolves, instead of a
new promise per attempt), filed upstream; or keep PC-F122 open as unproven, re-scoped to the
stranded `execute`. In either case, record the port move as D-490's fix and add a deviation saying
PC-F122's trigger is not established.

**R1-4 (minor): a quarantined test in the four Windows integration suites loses its Windows run.**
`integration-windows` now excludes `Category=Quarantine` (`nightly-tier.yml:218-221`), and the
Windows quarantine step excludes `Category=Integration` (`:156`). A test in
`Tellma.Core.IntegrationTests`, `Tellma.Core.AspNetCore.IntegrationTests`,
`Tellma.Distro.Acme.IntegrationTests` or `Tellma.Core.Mcp.IntegrationTests` that is quarantined for a
LocalDB-only flake (the kind the Windows job exists to catch, such as TenantScopeTests'
missing-database case) then runs only on Linux, where it passes every night. The quarantine step
can then neither show the flake nor show that it was fixed. CONTRIBUTING.md:67-69 describes this
OS split as intended, but it does not match the coverage the PR and nightly tiers give these four
suites. Fix: add a `continue-on-error` step (with a time limit, see R1-2) to `integration-windows`
that runs `Category=Integration&Category=Quarantine&Live!=true` for the four suites, or its own job,
and update CONTRIBUTING.md's sentence.

**R1-5 (minor): a quarantined .NET test leaves no record, and the "warning" claim is unverified.**
For Playwright, the job summary's per-test table is "the quarantine's record" (CONTRIBUTING.md
63-65). For .NET, a quarantined failure exists only in the log of a step whose job is green. The
nightly triage reads failed jobs, so a quarantined test that becomes permanently broken stays
invisible, which is the "hide a real failure" case. CONTRIBUTING.md:71 and nightly-tier.yml:108 say
the failure "shows on the run as a warning". As far as I know, GitHub reports a failed
`continue-on-error` step as an error annotation ("Process completed with exit code 1") on a green
job, not as a warning; only a dispatched run can settle that. Fix: have the step write the failed
test names to `$GITHUB_STEP_SUMMARY` (for example with a `trx` logger and a short script, or by
grepping the console log for `[FAIL]`) and emit a `::warning::` per failed test, then word the docs
to match what the run actually shows.

**R1-6 (minor): CONTRIBUTING.md's nightly command list omits the .NET quarantine, and Live suites are
left out silently.**
ci.yml's header says CONTRIBUTING.md "lists the commands of both tiers; keep it in step". The
Nightly tier section (CONTRIBUTING.md:289-345) lists the Playwright quarantine commands, but not
the two new .NET ones (`Category=Quarantine&Live!=true` on Linux, and the
`&Category!=Integration&Category!=E2E` subset on Windows). Separately, the quarantine step excludes
`Live=true` and nightly.yml's Live filters (`nightly.yml:52`, `:91`, `:128`, `:170`, `:205`) do not
exclude `Category=Quarantine`, so the trait has no effect on a Live test. CONTRIBUTING.md:66-67
("every other nightly-tier filter") is accurate, but nothing tells a contributor that a flaky Live
test cannot be quarantined this way. Fix: add the two commands to the Nightly tier section, and add
one sentence saying that the Quarantine trait does not apply to `Live=true` suites (or add
`&Category!=Quarantine` to nightly.yml's filters and a matching step there).

**R1-7 (minor): the browser port has no escape hatch, and its TSDoc overstates the guarantee.**
`client/projects/core/tellma-core-tools/src/vitest/index.ts:38-44` says the Windows reserved blocks
"never cover" 31315. That holds only for Windows' default dynamic range. A machine whose dynamic
range was moved down (some Hyper-V and Docker installs set `start=1025`), or an administered
exclusion, can reserve 31315. Then `listen EACCES` fails the run as before, because Vite's fallback
(`strictPort: false`) moves on only from `EADDRINUSE`, as the TSDoc itself notes. The port is a
constant, so the only way out is D-490's out-of-repo wrapper again. The package README's "The
Vitest preset" section (`client/projects/core/tellma-core-tools/README.md:48-70`) describes every
other thing the preset sets, but not the port. Fix: let an environment variable (for example
`TELLMA_VITEST_BROWSER_PORT`) override the port in `tmVitestConfig`, soften "never" to "with
Windows' default dynamic range", and add a README paragraph naming the port, the fallback and the
override.

### Responses

All seven are addressed in the fix1 commit.

- **R1-1 (accepted).** The finding is right: all 18 quarantined tests put the tag at the end of
  the title, and the summary script's own test does too.
  - CONTRIBUTING.md's general tag paragraph now says a tag goes anywhere in the title, since the
    filters match text in the title path. The tier tags usually open the title, `@quarantine`
    usually closes it, and the `tag` option would work but no test uses it.
  - The Flaky tests paragraph now says to put the tag at the end of the title
    (`test('pastes … @quarantine')`), as every quarantined test does.
  - ARCHITECTURE.md now says "in its title (conventionally at its end)".
- **R1-2 (accepted, the better option).** The .NET quarantine now runs in two jobs of its own,
  `dotnet-quarantine` (Linux) and `dotnet-quarantine-windows`, as the Playwright quarantine does.
  - Each job has job-level `continue-on-error`, a job time limit (75 and 90 minutes), its own
    build, and a `timeout-minutes` on every test step (40 on Linux; 20 for the Windows unit step
    and 15 per integration suite).
  - A hanging quarantined test therefore ends its own step. The summary and the upload still run
    (`!cancelled()`), and even a job that runs out of time stays outside the verdict.
  - The `dotnet` and `dotnet-windows` jobs are back to their earlier form, including the trace
    upload's `if: failure()`.
  - The Linux job uploads the TRX files and any identity E2E traces whatever the outcome.
  - Not verified: only a dispatched nightly can confirm that a timed-out step or job under
    `continue-on-error` leaves the run green.
- **R1-3 (accepted).** The finding is right: the port move does not address the failure PC-F122
  records.
  - A reserved port fails `listen` with `EACCES` for every session before any test. CI
    46949828494 instead shows one tester's first WebSocket failing while its siblings on the same
    port connected.
  - That mechanism is the stranded first connect in `@vitest/browser` 4.1.9's `client.js`.
    `registerWS()` makes a new open promise per reconnect, and an `execute` that already awaited
    `waitForConnection()` keeps the first one. Nothing resolves it, and its 60 s timer rejects it.
  - What made the first connect fail is not established.
  - The port move stays, as the fix of D-490's local `listen EACCES`. PC-F122 stays open,
    re-scoped to the stranded `execute`, as the coordinator keeps its row todo.
  - I considered a guard: the watchdog retrying a stranded file once, or a `pnpm patch` of
    `client.js` to keep one deferred that any socket resolves. Neither is small or safe enough
    for this batch.
    - The watchdog runs in Node. It cannot re-queue one file inside a running browser session, so
      a retry would rerun the whole step.
    - A patch would change Vitest's connection handling in every run, on a bug that cannot be
      reproduced locally to prove it.
  - The fix1 commit's Deviations say PC-F122 lands without a root cause.
- **R1-4 (accepted).** `dotnet-quarantine-windows` sets up and warms LocalDB as
  `integration-windows` does. After the unit subset, it runs each of the four suites with
  `Category=Integration&Category=Quarantine&Category!=Nightly&Live!=true`, in a step of its own with
  a time limit. CONTRIBUTING.md now describes that coverage and lists the four commands.
- **R1-5 (accepted).** New script `client/scripts/dotnet-quarantine-summary.mjs`.
  - It reads the TRX files the test steps now write (`--logger trx --results-directory`).
  - It writes a table to the job summary: suite (the test assembly), test, outcome, verdict and
    the error's first line.
  - It emits a `::warning title=Quarantined .NET test failed::` line per failed test. A
    `::warning` workflow command shows on the run as a warning annotation, whatever the step's
    conclusion.
  - The docs no longer claim that the failed step itself shows as a warning.
  - New test `client/tools/tests/dotnet-quarantine-summary.spec.mts` covers the rows, the error
    excerpt, entity decoding, the "not run" outcome, the warnings, and the folder with no TRX file
    or no test.
  - Not verified on CI: only a dispatched run can show the summary and the annotations.
- **R1-6 (accepted).** CONTRIBUTING.md's Nightly tier section now lists the Linux and Windows
  quarantine commands and the four Windows integration-suite ones. I also added the tenant MCP
  server's suite to the existing Windows integration list, which had left it out although
  `integration-windows` runs it.
  - The tags table and the Flaky tests paragraph say the trait has no effect on a `Live=true`
    suite: `nightly.yml`'s filters do not read it, so a flaky live test is fixed or skipped
    instead.
  - ARCHITECTURE.md's traits bullet says the same.
- **R1-7 (accepted).** `tmVitestConfig` reads `TELLMA_VITEST_BROWSER_PORT`. The variable name
  follows the repository's `TELLMA_` environment prefix rather than the constant's name.
  - Set to a port number from 1 to 65535, it replaces 31315. Unset or empty, the preset's port
    stands. Anything else throws an error naming the variable, so a typo cannot quietly fall back
    to the port it was set to avoid.
  - The TSDoc now says "with Windows' default range", and names the lowered range and an
    administrator's exclusion as the cases the variable is for.
  - The package README's Vitest preset section has a paragraph on the port, the fallback and the
    override.
  - `watchdog.spec.ts` gains a test of the override and its refusals. The default-port test now
    clears the variable first.
