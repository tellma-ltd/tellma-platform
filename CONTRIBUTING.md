# Contributing to the Tellma Platform

## Test tiers

Tests run in two tiers. The **PR tier** gates every pull request and every push to one
(`.github/workflows/ci.yml`). It does not run again on `main` after a merge, since `main` takes only
pull requests that are up to date with it. The **nightly tier** holds what is too slow, too broad or
too timing-sensitive for that: full viewport and language matrices, Firefox and WebKit, performance
budgets, soaks and long waits (`.github/workflows/nightly-tier.yml`). It also runs three integration
suites on Windows, which the PR tier runs on Linux only. Tests reach the nightly tier only through
the tags below; everything untagged is PR tier.

Before tagging a slow test nightly, try to make it fast: a wall-clock wait (a watchdog, a poll
interval, an expiry) is driven by a fake clock or a test `TimeProvider` wherever that is possible.

Across work that may load a chunk with `import()`, or that waits on the browser's own storage
(CacheStorage, IndexedDB), a client unit spec waits on the state the work produces, never on a
number of task turns: the work goes on only once the chunk's first fetch or the storage's answer
lands, and under load either can take far longer than any fixed count of turns. A fake clock does
not move them either, so under fake timers an advance of any length is still such a count: it
yields one real task, and one more for each timer it fires. The core specs wait with
`tmSettleUntil(condition)`, or, under fake timers, with `tmWaitUntil(condition, () =>
vi.advanceTimersByTimeAsync(0))`, both in `client/projects/core/tellma-core/src/routes/tm-app.testing.util.ts`.
Each fails after a real 4 s deadline (`TM_WAIT_DEADLINE_MS`, below the 5 s test timeout) with an
error naming the condition, and stops waiting there; `vi.waitFor`, whose own budget is 1 s, is not
such a wait. A fixed settle (`tmSettle()`) stays right for work that loads no chunk and waits on no
storage. The testing providers keep the client's storage in memory, `TmClientCache` included, so a
session's clean-up waits on no storage there and leaves the shared test page's stores alone; a
spec that provides the real `TmClientCache` waits on its sweep as above, and removes what it
created.

### Tags

| Where | Tag | Meaning |
|---|---|---|
| .NET (xUnit) | `[Trait("Category", "Nightly")]` | Runs in the nightly tier only. Add it beside the test's own category (`Integration`, `E2E`), never instead of it. |
| .NET (xUnit) | `[Trait("Category", "Quarantine")]` | A flaky test taken out of the PR tier. Runs in the nightly tier in a job of its own, so the flake stays visible. Add it beside the test's own categories, never instead of them. No effect on a `Live=true` suite. See [Flaky tests](#flaky-tests). |
| Playwright | `@nightly` | Runs in the nightly tier only, on Chromium. |
| Playwright | `@perf` | A timing or performance budget. Runs in the nightly tier only, on Chromium. |
| Playwright | `@throttled` | A probe on a CPU slowed four times: the rendering probes, and the warm launch of a stored dashboard. Always beside `@perf`, which keeps it out of the PR tier. It reports its figures and judges no time, and the nightly tier runs it after the other tests, alone on one worker, so that nothing else shows in them. |
| Playwright | `@quarantine` | A flaky test taken out of the PR tier. Runs in the nightly tier in every project that selects it (on Chromium, and on Firefox and WebKit too when it is also `@cross-engine`), so the flake stays visible. See [Flaky tests](#flaky-tests). |
| Playwright | `@cross-engine` | Runs on Chromium in the PR tier, and on Chromium, Firefox and WebKit in the nightly tier. Combine it with `@nightly` or `@perf` to run a nightly-only test on every engine. |
| Playwright | `@visual` | A pixel comparison with a committed baseline (the showcase's report renderers). Runs in the nightly tier only, on Chromium. Its baselines are written on CI's Linux runner by a nightly-tier dispatch with `visual-baselines` set, never locally; a comparison whose baseline is not committed yet is skipped. |

A Playwright tag goes in the test or `describe` title, anywhere in it: the tier filters match it
as text in the title path, so a tagged `describe` tags every test inside it. The tier tags
usually open the title (`test('@cross-engine pastes …')`) and `@quarantine` usually closes it
(`test('pastes … @quarantine')`). Playwright's `tag` option would work too, but no test uses it.
Since the filters match text, no other tag or title word may begin with `@nightly`, `@perf`,
`@quarantine`, `@throttled` or `@visual`.

Suites marked `[Trait("Live", "true")]` talk to real third-party services and belong to neither
tier: they need credentials and run in `.github/workflows/nightly.yml`.

### Flaky tests

CI fails a run in which any Playwright test fails first and passes on retry: a flaky test never
turns a red run green. When a test proves flaky, quarantine it by putting the `@quarantine` tag at
the end of its title (`test('pastes … @quarantine')`), as every quarantined test does, with a
comment saying how it failed; a tagged `describe` title quarantines every test inside it. That
takes it out of the PR tier. The
nightly tier runs every quarantined test ten times in a job of its own, which never decides the
nightly verdict, and lists each one in that job's summary, by its title path, with how many runs
passed, flaked or failed. Since the tag is part of the title, each row reads as quarantined, and
the fix that removes the tag also gives the test back its own title. That list is the
quarantine's record: every test on it is tracked there each night, and one that fails every run
is no longer a flake but broken.

A flaky .NET test is quarantined with `[Trait("Category", "Quarantine")]`, beside its own category
(`Integration`, `E2E`, `Nightly`), never instead of it, and a comment saying how it failed. Every
PR-tier filter excludes `Category=Quarantine`, and so does every other nightly-tier filter. The
nightly tier runs the quarantined tests once each night in two jobs of their own, with the
coverage the other tiers give each kind: on Linux all of them, and on Windows those that are
neither integration nor E2E tests plus those in the four integration suites the nightly tier runs
on Windows against LocalDB. Neither job decides the nightly verdict, and each step has a time
limit, so a quarantined test that hangs cannot either. Each job's summary lists every quarantined
test it ran, by its full name, with its outcome, and each failure also shows on the run as a
warning. The trait has no effect on a `Live=true` suite: those run only in `nightly.yml`, whose
filters do not read it, so a flaky live test is fixed or skipped rather than quarantined.

A quarantined test is fixed, never left: the fix removes the tag in the same change, and the tag
is not a way to retire a test that is no longer wanted.

Most flakes are a test that reads, or acts on, a state the page has not reached yet. A slow runner
widens that gap from a frame to hundreds of milliseconds. Wait on the page's own signals, never on
the clock:

- Assert with web-first assertions (`expect(locator)…`, `expect.poll`), not one-shot reads.
- Call `appStable(page)` (`client/e2e/support/settle.ts`) before reading or acting on state that
  the next render updates but the current DOM cannot tell apart from the previous one. Examples:
  the model dump, a highlight that two successive queries share, and focus that a pending render
  could still move. The grid and picker model helpers already call it.
- Call `animationsSettled(locator)` before measuring an element that has an enter animation.
- Keep an in-flight state (a spinner, a pending cell, a panel measured while loading) on screen
  with the story's held-response gate (`client/e2e/support/held-responses.ts`) until it has been
  asserted. Do not give the request a latency that the assertion then has to race.
- After a gesture that opens a list, wait for the rows before you press a key that moves through
  them.
- To test input that arrives faster than the page renders (a barcode scanner, a text expander, a
  stalled main thread), dispatch the burst in one task with `pressInOneTask(page, keys)`
  (`client/e2e/support/keyboard-burst.ts`). Never rely on pressing keys quickly: whether a render
  slips in between two Playwright key presses is itself a matter of timing.
- A gesture that must fit inside a time window is never two separate Playwright actions. For a
  window the browser measures (a double-tap), dispatch the touch events over CDP with explicit
  `timestamp`s, as `tapTwice()` in `grid-touch.spec.ts` does. For a window the page measures
  with a timer (a hover grace, a long-press delay), pause Playwright's clock (`page.clock`) around
  the gesture and advance it explicitly.
- In a route handler that reads the server's answer, call `tmFetchRoute(route)`
  (`@tellma/core-testing/e2e`), never `route.fetch()`. A server closes a connection that has been
  idle for a while, and a request sent on it at that moment dies with "socket hang up", which
  `route.fetch()` does not retry.
- Run one axe scan per test (`expectNoAxeViolations`). A test that walks through several states
  replays the steps to each state in a test of its own, so no test carries several scans against
  its timeout.

### PR tier

Run these from the repository root before opening or updating a pull request. CI runs the same
commands with `-c Release`, the unit suites on Linux and Windows, and the integration suites on
Linux only, in three solution-wide runs side by side, each with the filter below narrowed to its
part; the nightly tier runs two of them on Windows. The client gates run on Linux and Windows too;
on Linux the checks, the unit suites and the e2e suite run in jobs of their own, side by side.

```bash
dotnet build Tellma.slnx
```

CI runs that build through `eng/dotnet-build/build-with-evidence.sh`, which stops a build still
running after 12 minutes (a normal one takes 3 to 4) and keeps its binary log, a time-stamped text
log and the compiler's and MSBuild nodes' own diagnostics. When the build fails, the job uploads
them as the `build-evidence-<OS>` artifact, and a stopped build's step log lists what the stop
ended and the projects and compilations it was still waiting on. The script runs locally too
(`eng/dotnet-build/README.md`):

```bash
bash eng/dotnet-build/build-with-evidence.sh --timeout 30m --evidence artifacts/build-evidence -- Tellma.slnx
```

A machine that runs several builds at once (one per worktree, say) can see a build fail with error
MSB4166, "Child node exited prematurely", and no failure report. MSBuild keeps a build's worker
nodes alive for the next build of the same user and SDK to reuse, as children of the process that
started them, so a tool that ends a process tree (Playwright stopping a web server, `taskkill /T`,
an agent stopping a background command) can end nodes that another build is using at that moment.
The cheaper remedy is a node handshake salt per worktree. MSBuild connects only to nodes started
with the same `MSBUILDNODEHANDSHAKESALT`, so setting it to a value of the worktree's own, in the
shell every build there starts from, keeps reuse within the worktree and keeps other worktrees'
builds off its nodes:

```bash
export MSBUILDNODEHANDSHAKESALT="$(git rev-parse --show-toplevel)"
```

The first build after setting it starts its own nodes and later ones reuse them; on a 20-core
development machine neither was measurably slower than a build without the salt. Each worktree
then keeps its own idle nodes. Two builds in the same worktree still share nodes, so stopping one
there can still end the other's. `-nodeReuse:false` on a build, or `MSBUILDDISABLENODEREUSE=1` in
its environment, keeps that one build to nodes of its own at the cost of starting them on every
build: a full Release rebuild of the solution took 40 to 80% longer on the same machine. The Acme
e2e host builds that way, so that stopping it leaves no reusable nodes in the tree it ends.

```bash
dotnet format Tellma.slnx --verify-no-changes
```

```bash
dotnet test Tellma.slnx --no-build --filter "Category!=Integration&Category!=E2E&Category!=Nightly&Category!=Quarantine&Live!=true"
```

CI also builds the analyzer probe on Linux and Windows and expects it to fail with exactly the six
platform analyzer errors, `TELLMA0001` to `TELLMA0006`, and no other error. The probe holds one
violation of each rule and is not in the solution, so the solution's build stays clean:

```bash
bash test/core/assets/Tellma.Core.Analyzers.Probe/verify-probe.sh test/core/assets/Tellma.Core.Analyzers.Probe artifacts/analyzer-probe.log
```

On Linux, CI runs the unit-suite command with `TELLMA_REQUIRE_PINNED_ICU=1`. The test that regenerates the
pinned culture data (`eng/culture-data`) needs the ICU release the data came from and skips on any
other; with the variable set it fails instead, so a CI runner that moves to another ICU release is
noticed. Leave the variable unset on a development machine. It also sets `TELLMA_REQUIRE_LANDLOCK=1`:
the imaging tests that probe a PDF worker's filesystem confinement skip on a Linux kernel without
Landlock (or under a container runtime that refuses its system calls), and with the variable set
they fail instead.

The integration suites need Docker (they bring up SQL Server with Testcontainers), or
`TELLMA_TEST_SQL` set to a connection string to an existing server, such as LocalDB
(`Server=(localdb)\MSSQLLocalDB;Integrated Security=True;TrustServerCertificate=True`); a run
against an existing server drops the databases it created. Run them one test project at a time:

```bash
dotnet test <test project> --no-build --filter "Category=Integration&Category!=Nightly&Category!=Quarantine&Live!=true"
```

CI adds `--logger "console;verbosity=normal" -- xUnit.DiagnosticMessages=true` to every `dotnet test`
command. At the default verbosity a fixture whose cleanup fails, such as the end-of-suite database
drops, shows only its exception type, and the lines a fixture writes outside a test (a retried drop,
say) are dropped. Add the same flags to see them locally.

The identity browser scenarios need Playwright's Chromium for .NET, installed once with
`pwsh test/apps/Tellma.Identity.E2E/bin/Debug/net10.0/playwright.ps1 install chromium`:

```bash
dotnet test test/apps/Tellma.Identity.E2E --no-build --filter "Category=E2E&Category!=Nightly&Category!=Quarantine"
```

The client gates run from the repository root, which is the root of the one pnpm workspace:
`pnpm-workspace.yaml` lists `client/` (the Angular workspace of every `@tellma/*` package), the
Node packages inside it and every distribution's Client project, and one lockfile
(`pnpm-lock.yaml`) resolves them all, with a single copy of Angular. Install once at the root, with
the lockfile as committed:

```bash
pnpm install --frozen-lockfile
```

Change a dependency only through the `catalog` in `pnpm-workspace.yaml` (a package names it with
the specifier `catalog:`), then run `pnpm install` at the root and commit the regenerated
`pnpm-lock.yaml`; never edit the lockfile by hand. The one entry outside the catalog is the `sass`
override in the same file, which keeps a single sass (and so a single Vite and Vitest) in the
graph: when `@angular/build` changes, set it to the sass version `@angular/build` pins, since
`pnpm run lint:test` fails until the two match. The root `package.json` scripts forward to
`client/`, so each gate below works from either folder. Run `pnpm run assets:generate` first after
switching branches: the tokens CSS and `@tellma/core`'s boot script template are generated, not
committed (`pnpm run tokens:build-css` writes the tokens CSS alone).

```bash
pnpm run lint
pnpm run typecheck
pnpm run typecheck:emitted
pnpm run lint:test
pnpm run tokens:check
pnpm run build
pnpm run test
pnpm run api:check
pnpm run docs:build
pnpm run size:check
pnpm run build:showcase
```

The PR-tier end-to-end suite runs on the Chromium engine only, desktop and touch, with the
nightly-tier tags excluded. Install the browser once with
`pnpm --dir client exec playwright install chromium`. Call the script directly, so the grep
pattern reaches Playwright without a second round of shell parsing; it runs from any folder, and
relative path arguments resolve against `client/`.

```bash
node client/scripts/e2e.mjs --project chromium --project touch --grep-invert "@nightly|@perf|@quarantine|@visual"
```

With the `CI` environment variable set, as CI sets it, the suite runs against the production
build of the showcase rather than the dev server. The script builds that bundle before Playwright
starts, unless the bundle is already newer than every source file (as it is right after
`pnpm run build:showcase`), so the web server only has to serve it.

The reference distribution's client app builds end to end through MSBuild, on Linux and Windows:
publishing the web project builds the Migrator, runs `tellma-client build` through the Client esproj
(any build problem fails it) and copies the app into `wwwroot`. Then its lint and unit tests, which
need the `generated/` folder the build writes:

```bash
dotnet publish distributions/acme/src/Tellma.Distro.Acme.Web -c Release -o artifacts/acme-web
pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client run lint
pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client test
```

The reference distribution's browser suite (`distributions/acme/test/Tellma.Distro.Acme.E2E`) runs
on the Acme e2e host: Playwright's web server brings up SQL Server (LocalDB on Windows, a Docker
container elsewhere, or the server `TELLMA_E2E_SQL` names), migrates it, builds the client app and
runs the web host in Development over the built app. Install Chromium once with
`pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install chromium`. The
PR tier runs the two Chromium projects, English and Arabic:

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --project chromium-ar --grep-invert "@nightly|@perf|@quarantine"
```

The client build takes about five minutes; with `TELLMA_E2E_WEBROOT` set to an app already built,
such as the published `wwwroot` above, the host serves it instead, as CI does. CI runs the suite
on Linux; the nightly tier runs it on Windows too. The web host's sign-in calls its own HTTPS
origin, so .NET must trust the ASP.NET development certificate: the host trusts it on Linux, and
on Windows, where trusting asks for confirmation, run `dotnet dev-certs https --trust` once
yourself. The nightly Windows leg cannot answer that prompt, so it adds the certificate to
`LocalMachine\Root` as the runner's administrator before the suite starts.

The smoke of a clean clone runs on the same host, over databases of its own: it migrates,
provisions a third tenant, starts the web host, signs the administrator in and opens search,
details and the admin pages. CI runs it on Linux after the browser suite, and the nightly tier on
Windows:

```bash
pnpm run smoke
```

The development server's check serves the Acme client as a developer does (`pnpm start`, the
unbuilt app), with no web host or database behind it: it loads the signed-out page in Chromium and
reads every script file of the build, so a package the development server cannot resolve, or
serves without an export the app imports, fails it. CI runs it on Linux as a non-blocking job,
`acme-dev-server`, whose failure `continue-on-error` keeps out of the run's verdict and which
`all-checks-passed` does not wait for:

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/dev-server.mjs
```

### Nightly tier

`nightly-tier.yml` runs each night on `main`. It can also be started by hand on any branch, with
`gh workflow run nightly-tier.yml --ref <branch>`, so a fix to a failure only the nightly tier sees
can be proven on its branch before it merges; each branch's runs queue in a group of their own. Its
commands also run locally; an empty tier passes.

```bash
dotnet test Tellma.slnx --filter "Category=Nightly&Category!=Quarantine&Live!=true"
```

CI runs that command on Linux, and on Windows runs the nightly tests that are neither integration
nor E2E tests, as the PR tier does for the unit suites:

```bash
dotnet test Tellma.slnx --filter "Category=Nightly&Category!=Quarantine&Category!=Integration&Category!=E2E&Live!=true"
```

The PR tier runs no integration tests on Windows. The nightly tier runs the platform's, the web
surface's, the tenant MCP server's and the reference distribution's integration suites there,
against LocalDB, with the PR tier's integration filter. On Windows, with `TELLMA_TEST_SQL` set to
`Server=(localdb)\MSSQLLocalDB;Integrated Security=True;TrustServerCertificate=True`:

```bash
dotnet test test/core/Tellma.Core.IntegrationTests --filter "Category=Integration&Category!=Nightly&Category!=Quarantine&Live!=true"
dotnet test test/core/Tellma.Core.AspNetCore.IntegrationTests --filter "Category=Integration&Category!=Nightly&Category!=Quarantine&Live!=true"
dotnet test test/core/Tellma.Core.Mcp.IntegrationTests --filter "Category=Integration&Category!=Nightly&Category!=Quarantine&Live!=true"
dotnet test distributions/acme/test/Tellma.Distro.Acme.IntegrationTests --filter "Category=Integration&Category!=Nightly&Category!=Quarantine&Live!=true"
```

The other integration suites, and every Nightly integration test, run on Linux only.

The quarantined .NET tests run once each, in jobs that never decide the verdict. On Linux, all of
them:

```bash
dotnet test Tellma.slnx --filter "Category=Quarantine&Live!=true"
```

On Windows, those that are neither integration nor E2E tests, then, with `TELLMA_TEST_SQL` set as
above, the quarantined tests of the four integration suites that run on Windows:

```bash
dotnet test Tellma.slnx --filter "Category=Quarantine&Category!=Integration&Category!=E2E&Live!=true"
dotnet test test/core/Tellma.Core.IntegrationTests --filter "Category=Integration&Category=Quarantine&Category!=Nightly&Live!=true"
dotnet test test/core/Tellma.Core.AspNetCore.IntegrationTests --filter "Category=Integration&Category=Quarantine&Category!=Nightly&Live!=true"
dotnet test test/core/Tellma.Core.Mcp.IntegrationTests --filter "Category=Integration&Category=Quarantine&Category!=Nightly&Live!=true"
dotnet test distributions/acme/test/Tellma.Distro.Acme.IntegrationTests --filter "Category=Integration&Category=Quarantine&Category!=Nightly&Live!=true"
```

CI adds a TRX logger to each, and `node client/scripts/dotnet-quarantine-summary.mjs <folder>`
lists every quarantined test the TRX files in that folder record, with its outcome.

From the repository root, with all three browsers installed
(`pnpm --dir client exec playwright install chromium firefox webkit`):

```bash
node client/scripts/e2e.mjs --grep "@nightly|@cross-engine|@perf|@visual" --grep-invert "@quarantine|@throttled" --pass-with-no-tests
node client/scripts/e2e.mjs --project chromium --workers 1 --grep "@throttled" --grep-invert "@quarantine" --pass-with-no-tests
```

The second command runs the rendering probes on a slowed CPU: the flat grid, the expanded tree grid,
the tiles and the pivot. Their figures are those of a production build, so set `CI` when you compare
them with a night's.

The Acme browser suite's nightly gates (installability, the cold launch on Slow 4G and the warm
chrome under CPU throttling), then the figures of a stored dashboard's warm launch, alone on one
worker, from the repository root with Chromium installed:

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --project chromium-ar --grep "@nightly|@perf" --grep-invert "@quarantine|@throttled" --pass-with-no-tests
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --workers 1 --grep "@throttled" --grep-invert "@quarantine" --pass-with-no-tests
```

Then its `@cross-engine` flows in Firefox and WebKit, whose projects select those flows themselves
(`pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install firefox webkit`):

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project firefox --project webkit --grep-invert "@quarantine" --pass-with-no-tests
```

On Windows, against LocalDB, the nightly tier runs every flow of the Acme browser suite in the two
Chromium projects, its nightly gates included and the quarantined flows left out, on four legs side
by side. The long multi-tab flows (the hidden-leader soak, multi-tab and multi-tab-polling files)
run on one leg, chosen by their whole file names, since Playwright's shards split by test count and
would put all three on one shard; every other flow runs in three shards, of which this is the first
(`--shard=2/3` and `--shard=3/3` the others). A new file whose flows run for many minutes joins the
long leg by adding its name to the pattern, `ACME_LONG_FLOWS` in `nightly-tier.yml`, and to these
commands:

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --project chromium-ar --grep "(?:^| )(?:hidden-leader-soak|multi-tab|multi-tab-polling)\.spec\.ts(?: |$)" --grep-invert "@quarantine"
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --project chromium-ar --grep-invert "@quarantine|(?:^| )(?:hidden-leader-soak|multi-tab|multi-tab-polling)\.spec\.ts(?: |$)" --shard=1/3
```

The performance probes hand over their figures one way: the rendering probes, the stored dashboard's
warm launch and the reports' performance tests (`ReportPerformanceTests`) each write a JSON file to
the folder `TELLMA_FIGURES_DIR` names. A script then prints the table the job's summary shows and
writes `figures.json`, with every sample and the machine they were taken on, to the same folder:

```bash
node client/scripts/performance-figures-summary.mjs <folder>
```

To compare two nights, compare their jobs' summaries, or their `nightly-figures-reports`,
`nightly-figures-launch` and `nightly-figures-rendering` artifacts. A new probe writes its file
through `client/e2e/support/performance-figures.ts` or, in .NET, `PerformanceFigures` in
`Tellma.Testing.Support`, and fails when it measured nothing.

The quarantined tests, ten runs each:

```bash
node client/scripts/e2e.mjs --grep "@quarantine" --repeat-each 10 --pass-with-no-tests
```

And the Acme browser suite's, in every project that selects them, ten runs each:

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --grep "@quarantine" --repeat-each 10 --pass-with-no-tests
```

## Contributor License Agreement

Before we can merge your contribution, you must sign the
[Tellma Contributor License Agreement](CLA.md). This is a one-time
requirement that confirms you have the right to contribute your work
and grants Tellma Ltd the license described in the agreement.

By submitting a pull request, you agree to the terms in the CLA.
