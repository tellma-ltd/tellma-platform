# PC-FB27: CSP in blob frames, cross-engine and Windows failures, CI split

## Implementer notes

PC-FB27 is a fix batch of five items (D-517): **PC-F172**, **PC-F242**, **PC-F243**, **PC-F171**
and **PC-F250**. It has no CHECKPOINTS.md entry; it is scoped by the LEDGER rows and the brief. Four
items change code; PC-F171 changes none (see below). Base 299cf43a.

### PC-F172: the app's CSP in its own `blob:` frames (D-496 option A, D-549)

**Root cause.** A `blob:` document inherits the policy of the document that made it, beside any
policy of its own. The app frames two: the outgoing email's body and the file preview's PDF. Under
the app's `frame-ancestors 'none'`, WebKit refused both frames' documents (the frame's embedder is
the app itself); under `font-src 'self'`, every engine refused an email's `data:` fonts, which the
frame's own policy admits. Probed outside the app (Playwright 1.61.1, WebKit 2311): with
`frame-ancestors 'none'` WebKit logs "Refused to load blob:… because it does not appear in the
frame-ancestors directive" and cancels the frame's load; with `'self'` it loads.

**What was built.**

- `src/core/Tellma.Core.AspNetCore/Surfaces/SpaHosting.cs`: `frame-ancestors 'self'` and
  `font-src 'self' data:`, with an inline comment saying why. The identity server's pages keep
  `frame-ancestors 'none'` and `X-Frame-Options: DENY` (unchanged;
  `InProcIdentityTests` still pins `'none'` there).
- `test/core/Tellma.Core.AspNetCore.Tests/Surfaces/SpaHostingTests.cs`: a new test,
  `The_policy_without_its_variations_is_pinned_in_full`, pins the whole policy string (no identity
  form-action origin, no connect-src additions); the in-process identity test now expects
  `frame-ancestors 'self'`.
- The PDF frame (`client/projects/core/tellma-core-ui/file-preview/internal/tm-file-preview-content.ts`)
  no longer binds `[src]` to a `bypassSecurityTrustResourceUrl` value, which made Angular create its
  `angular#unsafe-bypass` Trusted Types policy (not on the app's allowlist). As PC-215 did for the
  email frame, an `afterRenderEffect` sets `iframe.src` on the element once it renders, and only
  when the URL changed. `DomSanitizer` is gone from the component, and with it the last
  `bypassSecurityTrust*` call in `client/projects`.
  - `file-preview/tm-file-preview.csp.spec.ts` (new, run by core-ui's `test-csp` target): opens a
    PDF under the app's script policy (`require-trusted-types-for 'script'`, allowlist `angular
    angular#bundler tellma`) and expects a `blob:` frame and no violation. It fails on the old
    component with `trusted-types: angular#unsafe-bypass` (checked by swapping the old file back in).
  - `tm-file-preview.spec.ts`: the three PDF waits now wait for the frame's `src`, which the effect
    sets after the frame renders.
- `outgoing-emails.spec.ts`: the Firefox/WebKit skips are gone, and so is the font step's
  `test.fail`. The self-link step is now engine-aware (`SELF_LINK`): measured on this branch,
  Chromium shows `chrome-error://chromewebdata/` then the document again under the click's one
  history entry (as before); WebKit commits the document again and adds no entry; Firefox keeps the
  document and adds no entry. Each engine first waits for the one `frame-src` violation, then
  checks its visits, its history depth and Back.
- The CSP watch (`client/projects/core/tellma-core-testing/e2e/tm-csp-scope.ts`, `tm-app.ts`):
  Firefox runs the watch's init script in the sandboxed email frame and reports each refused remote
  load twice, once against the app's inherited policy and once against the frame's own. The first
  run with the skips removed failed on exactly those (`img-src` and `style-src-elem` against the
  app's policy, two per test). The rule is now: a violation in a `blob:` frame of a load the email
  frame's own policy refused too is left out with it; the app's policy refusing something the
  frame's policy admits still counts (that is the font gap this item closed), as does any violation
  in any other frame. The pairing needs both reports, so `violations()` applies the rule as it is
  read. `tmCspViolationCounts` became `tmCountedCspViolations` (neither is exported from the entry
  point; `api:check` is unchanged). Unit tests: six cases in `tm-csp-scope.spec.ts`, including
  both orders of the pair and that a resembling policy or a non-blob frame excuses nothing.
- `details-files.spec.ts`: a new `@cross-engine` test attaches a one-page PDF to invoice 10 in edit
  mode (never saved), opens it from its chip, and checks the viewer's frame: a `blob:` `src`, no
  `sandbox`, the document reaching the engine (the frame commits it, or an engine without a viewer
  hands it to a download) and no `frame-ancestors` refusal on the console. The fixture's CSP watch
  also catches a Trusted Types violation in Chromium. `navigator.pdfViewerEnabled` is forced true
  by an init script, as the showcase test does, since headless engines report false (WebKit
  reports true).
- ARCHITECTURE.md: the web host bullet now says the policy governs the app's `blob:` frames, with
  `frame-ancestors 'self'` and `font-src 'self' data:` and why, and that the identity pages keep
  `'none'` and DENY.

**Deviation.** Spec 0024 §6 still names `frame-ancestors 'none'` and `font-src 'self'` for the
app's policy, and SPEC-AMENDMENTS.md has no row for it; the code follows Ahmad's ruling (D-496
option A, D-549). The SpaHosting comment cites the spec's text so the amendment can find it.

**Open risks.**

- On Windows, WebKit hands a framed `blob:` PDF to a download ("Frame load interrupted") rather
  than rendering it; the PDF test accepts either outcome, which is what proves the frame was not
  refused. Linux WebKit was not run locally.
- `frame-ancestors 'self'` lets the app frame itself. Nothing in the app does so other than the
  two blob frames, and another origin still cannot frame it.

### PC-F242: Firefox users.spec.ts:148 reload loop

**Finding.** The r16 trace (job 153461791254, retry 1) shows the first `page.reload()` commit the
navigation at 5.1 s, then no DOMContentLoaded or load for 120 s; a full boot's telemetry appears
about 30 s later, and from then on the document answers no `evaluate` within 5 s. It reproduced
neither on Windows Firefox (firefox-1532) with a fresh database (a temporary probe that reloads the
same page 20 times: every reload landed in 1.5 to 3.4 s) nor in this batch's other Firefox runs.
So the hang's cause in Linux CI Firefox stays unknown.

**Fix.** The loop itself is unneeded: the memberships grid re-renders its Period at the next window
boundary among its rows (`tm-user-memberships.ts`, the boundary effect), so "Customer editors"
turns Expired on the open page when its end passes. The step now waits up to 120 s for the Expired
row without reloading. The test no longer reloads at all, so the Firefox reload hang cannot fail it.

**Open risk.** If the hang is a Firefox reload problem with the app rather than with Playwright,
it remains for real Firefox users who reload; nothing in the evidence points at the product (no
console error, no failed request) and it did not reproduce locally.

### PC-F243: Windows admin-keyboard.spec.ts:337, Tab within 6 presses

**Root cause: Tab before the dialog is ready.** The Issue credentials dialog reads the service
account (`users/get`) before it knows whether issuing rotates a secret, and its Issue credentials
button is natively `disabled` until then (`tm-credentials-dialog.ts`: `[disabled]="read().kind ===
'reading'"`, a transient state, as `tmButton`'s TSDoc prescribes). A disabled button takes no
focus, so Tab passes it by. The failing CI page watches show `POST /1/api/web/users/get`
unanswered at the moment of failure (r16 job 153461791479, chromium: sent 12.213 s, waited
0.133 s). Windows runners are slower, so the six presses ran out first. Neither the dialog's
initial focus nor its order is at fault.

**Fix.** The test waits for the dialog's Issue credentials to be enabled before it presses Tab.
Reproduced locally by delaying `users/get` by 2 s through a temporary route: without the wait the
test fails with "Tab reached its target within 6 presses" (chromium); with it, it passes (see
Tests). The temporary route is not committed.

### PC-F171: ScheduleTests on a non-UTC machine

**No product or test change.** The product reads no machine zone: the schedule's zone always comes
from the tenant's settings (`TenantSettingsStore` via `TimeZoneInfo.TryFindSystemTimeZoneById`) and
now from `SYSUTCDATETIME()`; `src/` uses neither `TimeZoneInfo.Local` nor `DateTime.Now`. The
reported value, 2026-12-09T22:00Z, is 01:00 in Asia/Riyadh (UTC+3), the zone an earlier test in the
class sets, not the machine's zone: the built-in evaluated in a tenant zone a previous test left in
the host's settings cache. That is PC-F144, fixed by PC-FB08 (37f848f3: the order-pinned test that
resets the zone and has the next tick evaluate in the restored zone). This machine is in Pacific
time (UTC-8), and `Jobs.ScheduleTests` passes 24/24, and the order-sensitive four (the uninitialised
built-in, the paused owner, the moved zone, the old zone) pass together. PC-F171 is a duplicate of
PC-F144; a deterministic non-UTC test would test a dependency the code does not have.

### PC-F250: split the `client` and `integration` jobs

Run 50152797862 (before): `client` 25.8 min, `integration` 23.1 min, against Acme Linux shards of
16.4, 18.2 and 17.8 min.

- **integration → three legs** (`strategy.matrix`, `fail-fast: false`, names `integration (core)`,
  `integration (identity-and-acme)`, `integration (the-rest)`). Each runs the same
  `dotnet test Tellma.slnx -c Release` with the PR-tier filter narrowed by a suffix:
  - core: `&FullyQualifiedName~Tellma.Core.IntegrationTests.` (9.1 min of tests before);
  - identity-and-acme: `&(FullyQualifiedName~Tellma.Identity.IntegrationTests.|FullyQualifiedName~Tellma.Distro.Acme.IntegrationTests.)`
    (3.5 + 4.1 min);
  - the-rest: the negation of both (Queryex, EFCore, AzureBlobs adapter, Core.Testing, AspNetCore,
    Mcp: about 4 min). It names the other legs' suites only to leave them out, so a suite added
    later lands here rather than nowhere.
  Each leg also builds the solution (about 2.4 min before). The namespaces were checked: every test
  of the three named assemblies is under its assembly's name, and no other assembly's namespace
  contains those prefixes with the trailing dot.
- **client → three jobs**: `client` (lint, typecheck, typecheck:emitted, lint:test, tokens:check,
  build, api:check, docs:build, size:check: about 9 min of steps), `client-unit` (Chromium, build,
  unit suites: about 8 min) and `client-e2e` (Chromium, build, build:showcase, PR-tier e2e and the
  report upload: about 11 min). Each installs the workspace with the same pnpm cache. `lint:test`
  needs no browser (node environment), so `client` installs none.
- `all-checks-passed` now needs `client`, `client-unit`, `client-e2e`, and `integration` (a matrix
  job in `needs` fails the gate when any leg fails, is cancelled or skipped). Every new job carries
  the same push gate and draft guard.
- Comments kept in step: ci.yml (client-windows, acme-client's Chromium comment), nightly-tier.yml
  ("ci.yml's integration legs"), CONTRIBUTING.md (PR tier paragraph), ARCHITECTURE.md (client
  gates).

**No test lost.** Before (run 50152797862 logs): integration 2183 tests over nine assemblies
(35 skipped); client unit 7901 (core 4896, core-testing 82, core-ui 2855, core-ui:test-csp 3,
core-ui-tokens 43, locale-ar 13, module-gl 8, showcase 1); lint:test 609; client e2e 1385. After,
locally (`dotnet test Tellma.slnx --no-build --list-tests`, Debug, after the solution build): the
PR-tier filter alone lists 2183; the legs list 1353 (core: Core.IntegrationTests 1353), 306
(identity-and-acme: Identity 250, Acme 56) and 524 (the-rest: Queryex 368, AzureBlobs 68,
AspNetCore 51, Mcp 23, EFCore 10, Core.Testing 4). 1353 + 306 + 524 = 2183, the per-assembly counts
match run 50152797862's, and the three legs' sorted names joined equal the unfiltered list's
exactly. The client e2e listing (`node client/scripts/e2e.mjs --project chromium --project touch
--grep-invert "@nightly|@perf|@quarantine|@visual" --list`) gives 1385 tests in 108 files, as
before. The client jobs run the same commands as before, unchanged, so their counts do not move
except by this batch's own tests (core-testing +3, core-ui:test-csp +1). The integration CI run is
the proof of timings; they go here once it has run.

### Tests

All local, on Windows. The Acme E2E runs used `TELLMA_E2E_SQL=container` (a fresh SQL Server
container per run): this machine's shared LocalDB instance would not start ("SQL Server process
failed to start"; an orphaned LocalDB `sqlservr.exe` holds it, which other slots may be using, so it
was left alone). The host removed each run's container; none of this slot's is left. No database
was dropped.

- .NET: `dotnet build test/core/Tellma.Core.AspNetCore.Tests` (Build succeeded, 0 warnings);
  `Tellma.Core.AspNetCore.Tests` with the PR-tier unit filter: 1146 passed (20 min on a loaded
  machine; a first attempt under a 15-minute `timeout` was cut off at 1076 passed, 0 failed);
  `SpaHostingTests`: 51 passed. `dotnet format --verify-no-changes` on Tellma.Core.AspNetCore and
  its tests: clean. `Jobs.ScheduleTests` (PC-F171): 24/24, and the order-sensitive four together:
  4/4. Whole solution `dotnet build Tellma.slnx`: Build succeeded, 0 warnings, 0 errors.
- Client: `pnpm run lint`, `typecheck`, `typecheck:emitted`: pass. `ng test core-ui`: 2855 passed;
  `core-ui:test-csp`: 4 passed (the new file fails on the old component, see above);
  `ng test core-testing`: 85 passed (82 + 3). `pnpm run build`, `api:check` (no golden
  changed) and `size:check` (all ok; `@tellma/core-ui/file-preview` 4.08 of 7.3 KB): pass. The
  viewer is a lazy chunk (`tm-child-files-body.ts` imports it dynamically), so none of Acme's
  route budgets can move and the Acme Release build was not run.
- Acme client unit tests: 41 passed.
- Acme E2E: `lint` and `typecheck`: pass.
  - firefox and webkit, `outgoing-emails.spec details-files.spec users.spec`, `--repeat-each 3
    --retries 0`: 46 passed, 2 failed, neither in a changed step: the customer picture test
    (unchanged) got 409 on a save, its three repeats editing the same customer at once; and one
    Firefox outgoing-email test, the run's first, reached the test timeout in its first `goto`
    after spending 51 s signing in while the cold host served the parallel workers. Every changed
    or new test passed all its repeats in both engines.
  - chromium and chromium-ar, the changed tests of the same three specs and admin-keyboard's
    credentials test (`--grep "outgoing email page|PDF attached|sample New user|issues and
    copies"`), `--repeat-each 3 --retries 0`: 42 passed.
  - PC-F243's cause, with a temporary 2-second route on `users/get` (not committed): without the
    wait, chromium fails with "Tab reached its target within 6 presses"; with it, chromium and
    chromium-ar pass 5 of 6, the sixth failing earlier, in the passkey enrolment (`withPasskey`),
    when parallel repeats enrolled the same steward at once.
  - PC-F242 probe (temporary, not committed): 20 reloads of the New user's page in Firefox, each
    1.5 to 3.4 s.
- CI files: both workflows parse as YAML; every job's `if:` carries the push gate; the
  `all-checks-passed` needs list holds every other job (checked by script).

### What reviewers should examine hardest

- The CSP watch's pairing rule (`tmCountedCspViolations`): it must not excuse an app-policy refusal
  the frame's own policy would have admitted.
- The engine table in the self-link test: each row is what the engine did on this branch (one
  Windows run each with `--repeat-each 3`), not a documented behaviour.
- ci.yml's three integration filters: complementary and covering, with the third leg as the
  catch-all.
