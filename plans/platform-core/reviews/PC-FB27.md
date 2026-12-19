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

**Deviation (fix 1, R1-1).** On Windows no engine renders the framed PDF: WebKit hands it to a
download once the frame is admitted, and headless Chromium and Firefox hand it to a download on
every system, before any `frame-ancestors` check. So only WebKit guards the regression here, by
the download it makes under `'self'` and withholds under `'none'`; Chromium and Firefox pass under
either policy, and the rendering path the ruling is about is asserted only where WebKit shows the
PDF (Linux, pending the nightly dispatch).

**Open risks.**

- On Windows, WebKit hands a framed `blob:` PDF to a download ("Frame load interrupted") rather
  than rendering it, and headless Chromium and Firefox do so on every system. Since fix 1 the PDF
  test names the outcome per engine and system (`pdfOutcome`). Linux WebKit was not run locally;
  its row (shown in the frame) is unmeasured until the nightly dispatch on this branch.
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

## Review 1

### Findings

Reviewed by reading only (D-424: no builds or tests run). Ranked: 0 blocking, 1 major, 3 minor.

Checked with no finding:

- **PC-F172 CSP:** `SpaHosting.cs:197-213` changes exactly the two directives D-496's addendum
  names. `SecurityHeadersMiddleware.cs:31` (identity `'none'`) and its `X-Frame-Options: DENY` are
  untouched, and `InProcIdentityTests.cs:52` still pins `'none'` on `/id`. The new
  `SpaHostingTests` pin (`:207-222`) matches the method's output for InProc mode with no SignalR, in
  spec order. `'self'` does not match the email frame's opaque sandboxed origin, so the email
  document cannot frame the app.
- **PDF frame:** no `bypassSecurityTrust*` or `DomSanitizer` is left in `client/projects` or
  `distributions`. `pdfUrl` is private and set only from `mintObjectUrl` over the re-typed
  `application/pdf` blob (`tm-file-preview-content.ts:443-444`). `iframe.src` is not a Trusted
  Types sink, and the allowlist is unchanged. Revocation still runs through `objectUrls`. The new
  `*.csp.spec.ts` would fail on the old binding: Angular creates `angular#unsafe-bypass` lazily on
  the first bypassed resource-URL binding, which here comes after the meta policy is applied, and
  the `securitypolicyviolation` listener on `document` hears that refusal.
- **CSP watch pairing (`tm-csp-scope.ts:78-86`):** a report is excused only when the same
  `blob:` frame also reported the same directive and blocked URI against the exact email-frame
  policy. A load the frame's own policy admits produces no such report, so the app's refusal of it
  always counts. Any mismatch between the two reports (a different `blockedURI` form, a late
  report) makes the test fail rather than hide a violation. Unit cases cover both orders, the font
  gap, another frame and a resembling policy.
- **Chromium self-link row:** unchanged from the old expectations, so nothing was loosened there.
  The font step lost its `test.fail` in every engine, so it now guards the `font-src` change.
- **PC-F243:** the six-press bound and the focus target are unchanged. Waiting for `toBeEnabled()`
  removes only the transient `reading` state (`[disabled]` by design). If the button never
  enables, the wait fails.
- **PC-F171:** I confirm the duplicate. PC-F171 was raised by PC-215 fix2 (6cd747f3, 2026-12-09)
  with the same test, the same 22:00Z-for-01:00Z symptom, and a whole-class run. That commit
  predates PC-F144's fix 37f848f3 (2026-12-15), which is an ancestor of this commit.
- **PC-F250:** run 50152797862's integration log has nine assemblies summing to 2183: core 1353;
  identity-and-acme 250 + 56 = 306; the rest 368 + 10 + 68 + 4 + 51 + 23 = 524. Its client log
  shows "Running 1385 tests" for e2e.
  - The legs cover every test: core = A, identity-and-acme = B∨C, the rest = ¬A∧¬(B∨C). A test
    whose name contained both A and B would run twice; none does today, and a new assembly lands
    in exactly one leg unless its namespace contains two of the prefixes.
  - `all-checks-passed` needs every job; the matrix result aggregates its legs; the job id
    (the required check) is unchanged.
  - Timeouts (45; Chromium install 15; unit step 15), the pnpm cache, the push gate and draft guard
    on every new job, and the `client-e2e-report` upload are all kept. There are no path filters.
  - `client-unit` and `client-e2e` get `@tellma/core-tools`' dist (which `vitest-base.config.mjs`
    imports) from `pnpm run build` (`scripts/build.mjs` builds node packages), not from `prelint`.
    No step left in `client` launches a browser.
  - The filters' `|`, `(` and `!~` sit inside double quotes in bash.
  - Timings are unproven until the integrate run.

**R1-1 (major): the cross-engine PDF test may pass with the regression it guards, and it does not
prove that WebKit renders the PDF, as the ruling asks.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/details-files.spec.ts:253-261`.

- **What the ruling asks:** D-496's addendum (Ahmad's rulings file) asks for "a WebKit e2e step
  that the PDF preview renders".
- **What the test accepts:** the poll passes when the frame commits *or* when `downloads > 0`. On
  Windows WebKit, the only engine and OS where it was checked, the outcome is the download.
- **Unknown ordering:** it is not shown whether WebKit applies the inherited `frame-ancestors`
  before its download decision for a type it does not render. If it applies it after, or never on
  a download, then reverting `SpaHosting` to `frame-ancestors 'none'` leaves the poll green there.
- **The fallback check is also unproven:** the only remaining discriminator is `refusals`, a
  `page.on('console')` text match. No run has shown that Playwright surfaces WebKit's
  "Refused to load … frame-ancestors" security message through that event, because no refusal
  happened in any run.
- **Linux not run:** Linux WebKit, where the nightly actually runs this test, was not run at all.

Fix:
1. Run this test once on WebKit with `SpaHosting` temporarily back at `'none'` (Windows locally;
   Linux through a nightly-tier dispatch of pc/PC-FB27), and record that it fails.
2. If it does not fail, key the accepted outcome per engine and OS, as `SELF_LINK` does (frame
   commit required where the engine renders), so a download cannot stand in for a refusal.
3. Either way, state under Deviations that WebKit on Windows downloads rather than renders, so the
   orchestrator can record the gap against the ruling.

This can only be settled by running it.

**R1-2 (minor): the Firefox and WebKit self-link rows pass on their first sample, so a late frame
navigation goes unseen.**
`outgoing-emails.spec.ts:230` and `:250`.

- **Firefox:** with `visits: () => []`, both polls hold the moment they start.
- **WebKit:** `[shown]` holds as soon as the one commit lands.
- **Why it matters:** Chromium's two- and four-entry sequences force a wait. For Firefox and
  WebKit, an error page or an extra re-show arriving a few hundred milliseconds after the violation
  would pass every following check. The `#greeting` and `src` checks also hold on their first
  sample, and `remote()` catches only remote requests.

Fix: after the violation poll, wait `WATCH_MS`, as the trap test does at `:178`, then assert
`visits` with a plain `expect(...).toEqual(...)` rather than a poll.

**R1-3 (minor): the per-engine expectations and the three nightly-only fixes are proven on Windows
only; the nightly runs them on Linux.**
`outgoing-emails.spec.ts:73-86`, `details-files.spec.ts:207`, `users.spec.ts:166`.

- **Where they were measured:** the `SELF_LINK` rows come from one Windows run per engine, but
  WebKit's Windows port and its Linux port can differ (R1-1 already shows WebKit taking a different
  path on Windows).
- **PC-F242:** its failure was Linux-CI Firefox only and was not reproduced.
- **PC-F243:** its failure was Windows-CI only.
- **What ARCHITECTURE.md says:** "a `pc/**` working branch runs the nightly tier only on a manual
  dispatch, so a fix to a nightly-only failure is proven before it merges".
- **Status:** no nightly-tier run exists on pc/PC-FB27 (`gh run list` shows only the skipped CI
  run). Without one, PC-F242 and PC-F243 close unproven, and a wrong Linux row turns the
  platform-core nightly red.

Fix: dispatch nightly-tier on pc/PC-FB27 before landing (it also settles R1-1's Linux half), or
record in the ledger that these rows are proven only by the first platform-core nightly after
landing.

**R1-4 (minor): PC-F242 drops the only cross-engine reproducer of an unexplained Firefox hang after
a reload, and records nothing to track it.**
`users.spec.ts:163-166`.

- **The fix itself is sound:** spec 0032 (line 304-305) requires the Period to "re-render at the
  next boundary among the rows". `tm-user-memberships.ts:490-496` implements it, so waiting on the
  open page tests the spec'd behaviour more directly than reloading did.
- **What is lost:** no other `@cross-engine` Acme test calls `page.reload()`. The only other reload
  in users.spec.ts (`:400`) is in a Chromium-only test, and the support helpers never reload.
- **The gap:** the r16 trace shows the document committed and then answering nothing for more than
  120 s. The review file's open risk concedes it may affect real Firefox users. Nothing now
  exercises that path nightly, and no row tracks it.

Fix: have the orchestrator open a LEDGER row for the Linux Firefox post-reload hang, citing job
153461791254 and its trace artifact, before that artifact expires. Or keep one `@cross-engine`
reload step elsewhere, so a recurrence shows in the nightly.

### Responses

- R1-1: fixed. With `frame-ancestors 'none'` put back (uncommitted, Windows), the old test failed
  on WebKit only (its console refusal; under `'none'` WebKit commits an empty `text/html` document
  at the `blob:` URL and downloads nothing) and passed on Chromium and Firefox (both download the
  PDF under either policy, having no viewer). The test now names the outcome per engine and system
  (`pdfOutcome`): Chromium, Firefox and Windows WebKit must download exactly the frame's URL; WebKit
  elsewhere must commit the frame with `document.contentType` `application/pdf` and download
  nothing. Under `'none'` the new test fails on WebKit ("downloads" stays empty) and passes on
  Chromium and Firefox; under `'self'` it passes 3/3 on all three. The gap is under Deviations.
- R1-2: fixed. The self-link test waits `WATCH_MS` after the visits poll and after Back, then
  asserts `visits` again with a plain `expect` (fix 1 runs below).
- R1-3: no change. The nightly dispatch on pc/PC-FB27 must show green, in the Linux cross-engine
  job (Firefox and WebKit): outgoing-emails.spec.ts's four `@cross-engine` tests (held body,
  sandboxed frame, self-link refusal, `data:` font), details-files.spec.ts's PDF test (WebKit's
  "shown" row is the unmeasured one) and users.spec.ts's New user test (PC-F242); in the
  Windows `acme-e2e-windows` job: admin-keyboard.spec.ts's credentials test (PC-F243) and the PDF
  test on chromium and chromium-ar.
- R1-4: trace downloaded (nightly 49809305905, Firefox retry 1). After the reload, Playwright saw
  "navigated" 64 ms later and then nothing: no `load`, and the evaluations the test timeout's
  teardown sent 120 s on each ran out their 5 s. The page itself was alive: within 0.5 s it reloaded its module graph, finished a
  warm launch (439 ms), read `users/get`, connected realtime and synced, and its telemetry flushed
  30 s later. So the stall was in Playwright's view of the page, not in the app; the ledger row is
  the orchestrator's.

Fix 1 local checks (Windows, `TELLMA_E2E_SQL=container`, `--retries 0`):

- PDF test, `frame-ancestors 'none'` put back in `SpaHosting` (uncommitted, since restored): old
  test chromium pass, firefox pass, webkit fail (`refusals`); new test chromium pass, firefox pass,
  webkit fail (`downloads` stays `[]`). Under `'self'`: old test 3/3 engines pass; new test
  `--repeat-each 3` 9/9 pass.
- Self-link test with the `WATCH_MS` waits, `--repeat-each 3`: chromium 3/3, firefox 3/3,
  webkit 2/3 (the third timed out in `openEmail` waiting for the routed read, before any changed
  step). A second firefox/webkit run at 6 workers failed 4 of 6 on the 60 s test timeout while
  another slot loaded the machine (passing runs took 51 to 53 s, against 35 to 46 s before; one
  Firefox failure was at the click, before the waits). Rerun at 3 workers: 6/6, 27 to 38 s.
- Acme E2E `lint` and `typecheck`: pass. Prettier on both changed specs: clean.

## Integrate

Merged origin/platform-core (a13e3cd7, which carries PC-FB24) into pc/PC-FB27 (ecb970ec).

- One conflict, the imports of `client/projects/core/tellma-core-testing/e2e/tm-app.ts`: both are
  kept (`tmCountedCspViolations` and `TmHeardCspViolation` from tm-csp-scope, PC-FB24's
  `ɵtmNavigationEnded` from tm-e2e-wire). Nothing else in the merged file needed reconciling: the
  boot-facts helpers (`NO_BOOT`, `tmPolledBootFacts`, the `warmUp` and `openTabs` polls) and the
  CSP watch touch disjoint code, the watch reads no boot facts, and nothing references the old
  `tmCspViolationCounts`. nightly-tier.yml merged on its own (PC-FB24's publish step id and the
  cross-engine step's `if:`); ci.yml was changed only here.
- Checks on the merged tree (Windows, `TELLMA_E2E_SQL=container`):
  - Client: `tokens:build-css`, `lint`, `typecheck`, `typecheck:emitted`, `build`, `api:check`:
    pass. `ng test core-testing`: 86 passed. `ng test core-ui` on `file-preview`: 19 passed;
    `core-ui:test-csp`: 4 passed.
  - Acme E2E `lint` and `typecheck`: pass.
  - ci.yml and nightly-tier.yml parse as YAML. Every `needs:` names a job that exists, and
    `all-checks-passed` needs all ten other ci.yml jobs. Every ci.yml job carries the same push
    gate (`all-checks-passed` adds `!cancelled()`); every nightly job carries the
    platform-core-or-`pc/**`-dispatch gate; every step `if:` names a step id of its own job.
  - Acme E2E `outgoing-emails.spec details-files.spec users.spec admin-keyboard.spec`, chromium,
    firefox and webkit (Firefox and WebKit take the `@cross-engine` tests), `--repeat-each 2
    --retries 0 --workers 3`: 72 passed (chromium 40, firefox 16, webkit 16).

## Integrate (CI fixes 1)

CI run 50242138278 on 44844e07: `client-unit` (Ubuntu) and `client-windows` failed the same test,
`core-ui:test-csp`'s `tm-icu.csp.spec.ts`, with an `EvalError` from Angular's JIT
`compileNgModule`.

**Cause.** The unit builder runs every target with Vitest's `isolate` off, so each worker keeps
one page and runs file after file in it. A CSP `<meta>` can never be lifted. `test-csp` was meant
to give each `*.csp.spec.ts` a page of its own, but that held only while there were no more files
than workers. Before this batch there were three files. This batch's `tm-file-preview.csp.spec.ts`
made four, and CI's 4-vCPU runners give Vitest three workers, so one page ran two CSP files.
`tm-icu.csp.spec.ts` builds its TestBed module (JIT, `new Function`) before it applies its policy.
In a page where an earlier file had already applied one, that build was refused. Locally, 20
cores gave each file its own worker, so it passed. Reproduced from a clean `node_modules/.vite`:
`ng run core-ui:test-csp` with Vitest's `maxWorkers` at 3 (temporary runner config, not
committed) failed `tm-icu` and `tm-chart`; at 1 it failed three files.

**Fix (test configuration only; no product code).** Every `test-csp` target in angular.json sets
the builder's `isolate: true`, so Vitest opens a fresh page for each file. `scripts/test.mjs`'s
self-check now also requires that flag on `test-csp`, in its options and not turned off by any
configuration, and its header says why. The core-ui README says the same. The spec files' "a
page of its own" comments are now true as written.

**Checks.** Merged origin/platform-core (ae2c5d03, plans/ only) first.

- `ng run core-ui:test-csp`, clean `.vite`, with the change: 4/4 passed at `maxWorkers` 3 and
  at 1.
- The CI step's order, from a clean `.vite` after `pnpm run build`: `pnpm run test` failed twice
  locally in `core`, before reaching `core-ui`. The first time it was one unhandled NG0205
  ("Injector has already been destroyed", from `tm-message-transpiler.ts`, during
  `tm-share-dialog.spec.ts`; another slot's logs show the same error in `core`). The second time
  seven files hit 4 s condition timeouts while other slots loaded the machine. Neither is in
  anything this change touches, and CI's `core` passed (260 files). The targets `pnpm run test`
  runs next, run the same way in its order: `core-testing` 86 passed, `core-ui` 2855 passed,
  `core-ui:test-csp` 4 passed.
- ESLint and `node --check` on `scripts/test.mjs`: clean. The flag check passes for all seven
  `test-csp` targets, and fails with the flag removed or turned off by a configuration.

## Integrate (CI fixes 2)

The integrate CI on fff47c50 was green (run 50248950476). The nightly dispatch on 44844e07 (run
50242183857) failed two WebKit tests on Linux.

**1. details-files.spec.ts:228, the PDF test (mine).** The Linux WebKit row ("shown", with
`document.contentType` `application/pdf`) was a guess, and it was wrong. The cross-engine
artifact's trace and page watch, both attempts, show what Linux WebKit does:
- The frame requests the `blob:` URL and gets 200 `application/pdf`.
- The load then fails with "Frame load interrupted".
- The frame stays at `about:blank`: the only frames are the page and an `about:blank` child, and
  the screencast shows an empty viewer.
- There is no download event and no console message.

This is not a refusal by the app's policy. Measured locally on Windows WebKit, with temporary
diagnostics (not committed):
- Under `'none'`, the load ends "Load request cancelled", WebKit commits an empty document at the
  `blob:` URL, and it logs "Refused to load … frame-ancestors".
- Under `'self'`, the load ends "Frame load interrupted", the frame stays `about:blank`, and the
  PDF goes to a download.

"Frame load interrupted" is WebKit's policy decision on a response it has already admitted to the
frame. Linux WebKit makes that same decision, so the frame passed the policy check there too. It
just has no viewer and, unlike Windows, starts no download. No product change.

The test now names both facts per engine and system (`pdfOutcome`):
- **WebKit, every system:** the frame's load must end "Frame load interrupted".
- **Downloads:** Windows WebKit, Chromium and Firefox must download exactly the frame's URL;
  Linux WebKit must download nothing.
- **Every engine:** after a 2 s settle, no frame may hold a document at the PDF's URL, and there
  is no `frame-ancestors` refusal.

Under `'none'`, WebKit fails on three counts: the load's reason, the committed document and the
refusal. The Linux behaviour under `'none'` is not measured; it rests on the same WebCore path
measured on Windows. **The gap from fix 1, restated:** no engine in the suite shows a framed PDF
on any system. WebKit guards the policy through the load's outcome, and Chromium and Firefox
download before any policy applies.

**2. warm-launch.spec.ts:507, the credit exposure report's no-shift test (classified: not this
batch).** Both attempts timed out at 3 min in `reportShownAt`'s `requestAnimationFrame` wait for
the `h1` and the report skeleton, during the visit with the network held.
- **What the page did:** it had already drawn the output ("No data for these parameters, 0 rows,
  Updated 7:24/7:27"), so the skeleton never showed and the wait could not end.
- **The hub error at about 35 s is a cancelled request:** "Failed to complete negotiation …
  Load failed", with "access control checks", came from the negotiate POST, the summaries and a
  chunk being cancelled ("Load request cancelled") as the test navigated from `/1` to `/1` and on
  to the report. Later negotiates in the trace answered 200, with websocket 101.
- **No CSP involvement:** the trace has no "Refused to …" console message, and no violation
  reached the watch.
- **Why none of this batch's changes can cause it:** `frame-ancestors` governs only framing of
  the app's documents, `font-src` only widened to `data:` fonts, this page opens no PDF frame, and
  the CSP watch only changes which violations count.

Left for nightly triage.

**Checks (local, Windows, `TELLMA_E2E_SQL=container`).**
- PDF test with `frame-ancestors 'none'` put back (uncommitted, since restored): chromium pass,
  firefox pass, webkit fail ("Load request cancelled" where "Frame load interrupted" is
  required).
- PDF test under `'self'`, chromium, firefox and webkit, `--repeat-each 2 --retries 0
  --workers 3`: 6/6 passed.
- Acme E2E `lint` and `typecheck`: pass; prettier clean on the spec.
- The Linux WebKit row is proven only by the next nightly dispatch on this branch.
