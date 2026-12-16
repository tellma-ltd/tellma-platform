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
