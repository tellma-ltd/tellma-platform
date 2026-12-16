# PC-FB15: Ended-session cookies, diverged migration histories, the tenant-state flow, step-up coverage, the image validator's settle

## Implementer notes

PC-FB15 is a fix batch of five items (D-517): PC-F140, PC-F137, PC-F147, PC-F149 (identity half)
and PC-F118. None has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All
five are in commit 1 on `pc/PC-FB15`. None was dropped. PC-F147 adds no new flow: the step-up round
trip it asks for was already automated by later checkpoints (deviation 4).

### What was built

**PC-F149 (identity half): a kept cookie of an ended session is refused on use**

- `ISessionRegistry.IsActiveAsync(sid)` is now public (it was a private helper of
  `SqlSessionRegistry`): true while the session's row exists and is not terminated.
- `IdentityConfigurator`'s `OnValidatePrincipal` runs, in order: the security stamp's validation
  (unchanged), then the new `EnsureSessionActiveAsync`, then `TouchSessionAsync` only for a cookie
  that is still standing.
  - A cookie whose `sid` names an ended or missing session: `RejectPrincipal()`, then
    `SignOutAsync(validation.Scheme.Name)`, which deletes the cookie, and an Information log
    (`EndedSessionRefused`). The request runs signed out, so `/connect/authorize` sends the browser
    to the sign-in page (and answers `login_required` under `prompt=none`), the account pages ask
    for a sign-in, and a new sign-in starts a new session. Before, the cookie reached the
    authorization, whose grant was refused with `login_required` while the user stayed "signed
    in" to the engine and could not sign in again.
  - The check runs on every use of the cookie, not on the stamp's 5-minute interval. Registry
    errors propagate (fail closed). A cookie without a `sid` claim is left to the stamp check:
    every sign-in goes through `TellmaSignInService`, which always stamps one.
- The BFF half (login_required treated as signed out) landed in c8cc13aa and is untouched.
- Tests (`test/apps/Tellma.Identity.IntegrationTests/Flows/EndedSessionCookieTests.cs`, four
  negative tests, all four confirmed to fail on the old `IdentityConfigurator`):
  - a cookie whose session was signed out everywhere opens no account page and is deleted
    (`Set-Cookie` clears `tellma.identity.sso`), and nothing revives the session;
  - an authorization under it goes to the sign-in page and registers nothing; with
    `prompt=none` it answers `login_required` with no code;
  - signing in again over it starts a new session (new sid), the ended one stays ended;
  - a cookie whose session row the sweep pruned is refused the same way.
- `ConcurrentGrantTests.A_grant_under_a_session_whose_row_was_pruned_…` now expects the sign-in
  page instead of `login_required` (the grant never runs under a refused cookie). The other
  ended-session grant tests (races inside the grant) are unchanged and still pass: those sessions
  end after the cookie was validated.
- E2E: `session-sign-out.spec.ts`'s pinned known gap is flipped. The last flow signs the tester in,
  keeps the identity cookies, signs out through the app, then in a second browser holding those
  cookies runs `/bff/login` and expects the identity sign-in page with no 5xx and no app session;
  then `signInAs` signs the tester in again (with a code). `support/session.ts`
  (`signInFreshOnFailure`) is deleted: the harness's own round trip now reaches the sign-in page
  and signs in with a code, so the global setup and the spec call `tmSignInToIdentityAs` /
  `signInAs` directly. The E2E README and `src/apps/Tellma.Identity/README.md` say so.

**PC-F140: kept databases a rewritten migration left behind**

- Product guard, `src/core/Tellma.Core.Migrator/Sql/MigrationHistory.cs`. Before `MigrateAsync`,
  the catalog's (`MigrateCommand.MigrateCatalogAsync`) and each tenant's
  (`TenantMigration.MigrateDatabaseAsync`, so provision and migrate both) applied history is
  compared with the migrator's:
  - behind, current, ahead, or a migration added between applied ones: unchanged behaviour;
  - the history records a migration this migrator does not carry **and** the migrator has
    pending migrations: refused with a `MigratorFailureException` naming the database, the
    unknown and the pending ids (three each, then a count), and the remedy. The report line is
    `tenant N: failed (…)` or `catalog: failed (…)`, exit code PartialFailure; nothing is applied.
    Before, EF applied the rewritten migrations and failed part-way on SQL 2714/50501.
  - The message carries the phrase "migration history has diverged" (`DivergedPhrase`).
- The same check guards `TellmaIdentityStore.MigrateAsync` (the identity store, in its own
  assembly, which cannot reference Core; the check is a short inline twin there, throwing
  `InvalidOperationException`; a missing database is skipped, as the migration creates it).
- Host side, `host/stale-databases.mjs` (+ `host/stale-databases.test.mjs`, run by
  `pnpm run test`): the host's `run()` now tees each child's output and, for the Migrator, explains
  a failure. On a kept (non-fresh) server whose Migrator output carries the phrase, the host stops
  with the names of this run's databases (`<prefix>.1`, `.2`, each provisioned id, the catalog
  last, "and any other `<prefix>.*` one"), the `sqlcmd` command for the server, and "drop no other
  database". It drops nothing itself (the brief allowed either; see open risks). Covers the smoke
  too: it runs the same host with `TELLMA_E2E_DATABASES=smoke`.
- Tests: `MigrationHistoryTests` (7 unit tests); `MigratorTests` gains a diverged tenant (refused,
  history untouched) and a diverged catalog; `MigrationsTests` (identity) gains a diverged store
  (refused, history untouched) and an ahead store (not refused).
- HUMAN-TESTING.md §4.6 and the troubleshooting row now describe the refusal instead of SQL 2714.

**PC-F137: the state tests' tenant, its control plane, and the multi-tab ReadOnly scenario**

- A development principal `state@localhost` (subject `…0027`, "State Tester") in
  `AcmeDevelopmentPrincipals` (with `StateTenantId = 9`) and in the web host's
  `TellmaIdentity:Seed:DevUsers` (the Web.Tests check keeps the two lists equal).
- `AcmeSampleDataStep.UsersAsync`: a tenant whose id is 9 gets the state tester (Administrator) as
  its only bound individual instead of the shared ones, so no other principal's picker lists it.
  Tenants 1 and 2 are unchanged, so the step's version is unchanged (a version bump would re-run
  the step on every kept tenant for nothing).
- The e2e host:
  - `TELLMA_E2E_PROVISION` pairs may name a first administrator, `<id>=<name>|<email>|<subject>`,
    passed as `--admin-email`/`--admin-subject` (Development only, as the migrator enforces).
  - `TELLMA_E2E_CONTROL_PLANE`: when set, the host writes the Migrator's settings (project,
    configuration, cwd, the env it ran the Migrator with) to that file after provisioning, and
    removes it when it stops.
- The browser suite's `playwright.config.ts` alone sets both: it adds `9=Acme State|state@localhost|…0027`
  to `TELLMA_E2E_PROVISION` (once, though every worker reloads the config) and points
  `TELLMA_E2E_CONTROL_PLANE` at `.artifacts/control-plane.json`. The smoke's config sets neither.
- `support/tenant-state.ts`: `STATE_TENANT`, `STATE_TENANT_PROVISION`, and
  `setTenantState(state, reason, { already })`, which runs
  `dotnet run --project <Migrator> -c <cfg> --no-build -- set-state --tenant 9 --state … --reason …`
  with the published env. No product route is added; the in-process identity still offers no
  `tellma_control_plane` scope.
- `multi-tab.spec.ts`: the fixme is now a flow (`tenantGoesReadOnly`) run by two tests in a
  serial `tenant state` group: the plain one, and a `@perf` twin that holds the latency to 15 s
  (times `TM_PERF_MULTIPLIER`), as the membership flow and its `@perf` twin do. Two browsers of the state tester, each a leader
  (hub connected) and a follower on one customer's page of tenant 9; the tenant starts Active
  (`already: true`, for a killed run's leftover), refreshers settle, `client/sync`s are recorded per
  browser; `set-state ReadOnly`; every tab shows `[data-tm-marker="readOnly"]` and a disabled Edit;
  the latency is annotated and bounded; each browser sent exactly one sync, from its leader; the
  state is restored to Active in a `finally`. The plain flow waits up to 30 s for the marker
  and records the latency as an annotation.
- READMEs (E2E, Acme, Acme library) and HUMAN-TESTING.md (tenants and accounts tables) list the
  tenant and the principal.

**PC-F147: step-up round trip** — documentation only (deviation 4).

**PC-F118: the image field's async validation never settled** (`tm-details-schema.ts`)

- Cause: the `validateAsync` loader returned a promise tied to the upload's end, but nothing
  resolved it when the upload left the running set, so the resource stayed loading and the
  application never became stable (it delayed the service worker's registration).
- Fix: the validator's factory keeps an `effect` (in the form's injection context) over the
  validator's params; when they turn `undefined` (the key left the running set) it settles the
  load in flight. An abort (a new upload on the path, or the form's end) still rejects it. A first
  version watched the running set per load with an `effect` created in the loader; it put
  `@tellma/core/details` 0.01 kB over its 29.25 kB budget, so the watch moved to the factory (one
  effect per image field, no per-load watch; the entry point now measures 29.25).
- Test: "lets the application settle once an upload that spanned a render leaves the running set"
  (a render with the upload running, then without, then `ApplicationRef.whenStable()` within 2 s).
  It failed on the old code (1 failed / 12 passed) and passes now (13 / 13).

### Deviations

1. **Spec 0003 §7.3, §12 and §17 (identity server).** §7.3/§17 defer "immediate server-side
   termination of the SSO cookie via an `ITicketStore`" and rely on the security stamp's
   re-validation; §12 says the server's database is touched only at login, issuance and refresh.
   This batch makes termination immediate by reading the session registry on every use of the
   cookie instead (no ticket store). The cost (fix1, R1-5): in the standalone host the cookie scheme
   is the default, so every request that carries the cookie pays one indexed read, `/error`
   included, except the static assets, which skip the check; in-proc, only the engine's own
   endpoints authenticate the scheme. With the store down, those requests answer 500. The spec and
   ARCHITECTURE.md (which says nothing about it) should record the registry check; I could not
   edit docs/.
2. **Spec 0025 §14, "within 15 s".** The bound cannot hold by design: the web host's tenant
   registry refreshes every 15 s (spec 0011 §3.4) and each leader syncs after a jitter of up to
   10 s on a `tenant` event (spec 0025 §4.4), so the designed worst case is 25 s before the sync's
   round trip. Since fix1 (R1-7) the `@perf` twin asserts that designed bound, 15 + 10 + 2 s for the
   round trip and the render, with no multiplier, and the default flow waits up to 30 s. A first
   version bounded the default flow at 18 s and missed it by 156 ms in a loaded local run. The
   orchestrator is putting the conflict to Ahmad.
3. **Spec 0011 / the control plane.** The state change goes through the Migrator's `set-state` (the
   operator's path) from the test process, not through `/api/admin/v1/tenants/{id}/state`, which
   needs the `tellma_control_plane` scope the in-process identity deliberately does not offer.
4. **PC-F147 adds no flow.** The round trip it asks for (CDP WebAuthn virtual authenticator,
   passkey registered, step-up on a guarded save, completed) already runs on Chromium only (firefox
   and webkit grep `@cross-engine`): `session-sign-out.spec.ts` ("a step-up save asks for the
   stronger sign-in and saves on return"), and `withPasskey`/`saveSteppingUp`/`saveStepped`/`stepUp`
   in `users`, `roles`, `admin-keyboard`, `multi-tab` (role change, membership end) and
   `schedules`. Of PLAN §7.2's four journeys only the General settings save is not exercised: it
   would change the shared sandbox's General settings (its names, which `launch.spec.ts` asserts),
   so it belongs on the state tests' tenant in a follow-up. HUMAN-TESTING.md §4.3 and the known
   issues table are updated.
5. **New development principal** (`state@localhost`) and a third tenant in the browser suite's
   databases. The last new principal was recorded as a decision; this one is flagged for the same.
6. **Spec 0011 §8, `migrate` (fix1, R1-9).** The item asked for the e2e host to detect stale
   databases; the refusal is a product rule. `migrate` and `provision` in every deployment, the
   identity store's migrator entry and the engine's own `Seed:ApplyMigrations` path now refuse a
   database whose history records a migration the build does not carry while the build has
   migrations to apply. §8 says `Migrate()` and reports an ahead database as no failure; it has no
   refusal. A production database that a hotfix branch's build migrated, run by a build that lacks
   that migration and has one of its own, now fails where EF migrated it before. The message names
   both causes (another build, or rewritten migrations) and leads with the production remedy
   (migrate it with a build that carries every migration it records). For Ahmad.

### Open risks, and what reviewers should examine hardest

- **Security (PC-F149).** `IdentityConfigurator.EnsureSessionActiveAsync`: the order of the stamp
  check, the registry check and the touch; that `RejectPrincipal` + `SignOutAsync(scheme)` leaves
  no path where an ended session's cookie authenticates (authorize, end-session, account pages,
  passkey/step-up pages); the fail-closed behaviour when the store errors (a 500, not a sign-in);
  and the cost (deviation 1).
- Since fix1, a cookie with no `sid` claim is refused like an ended one, and a static asset (an
  endpoint with `StaticAssetDescriptor` metadata) skips the check.
- `MigrationHistory.Check` refuses only "unknown applied **and** pending". A history with unknown
  applied ids but nothing pending (ahead) is still migrated as before, and a pending migration
  slotted between applied ones (branch merge) is still applied.
- The host's explanation keys on the Migrator's output text: `DIVERGED` in
  `host/stale-databases.mjs` copies `MigrationHistory.DivergedPhrase` ("migration history has
  diverged"). Rewording one without the other only loses the explanation, not the refusal.
- The `@perf` twin's bound is the design's worst case (deviation 2), with 2 s for the sync's
  round trip and the render; a nightly failure there means a delay beyond the designed parts. The
  flow also spawns `dotnet run --no-build` of the Migrator three times per run (about 5–10 s each).
- `control-plane.json` holds the run's connection strings (for a container, the throwaway `sa`
  password) under `.artifacts/` (git-ignored) for the run's life.

### Local checks

Logs are in the session scratch folder as `PC-FB15-*.log`.

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings |
| `dotnet format Tellma.slnx --verify-no-changes` | clean (no error or warning lines) |
| `Tellma.Identity.Tests`, filter `Category!=Quarantine&(…Session\|…IdentityConfigurator\|…Cookie)` | 12 / 12 |
| `Tellma.Identity.IntegrationTests`, filter `Category!=Quarantine&Category!=Nightly&Live!=true&` EndedSessionCookie, ConcurrentGrant, SessionPrune, SecurityStampRefresh, EndSession, Backchannel, AssurancePolicy, Migrations, StoreCheck, Consent | 60 / 60 |
| `EndedSessionCookieTests` against the old `IdentityConfigurator` | 4 / 4 fail, as they should |
| `Tellma.Core.Tests`, filter `Category!=Quarantine&FullyQualifiedName~Migrator` | 151 / 151 |
| `Tellma.Core.IntegrationTests`, filter `Category!=Quarantine&FullyQualifiedName~MigratorTests` | 33 / 33 |
| `Tellma.Distro.Acme.Web.Tests`, filter `Category!=Quarantine&FullyQualifiedName~AcmeSampleDataTests` | 10 / 10 |
| `Tellma.Distro.Acme.IntegrationTests`, filter `Category!=Quarantine&` SampleDataTests: the two-tenant migrate, the state tests' tenant, a tenant provisioned outside | 3 / 3 |
| E2E host unit tests (`pnpm run test`: `acme-e2e-host.test.mjs`, `stale-databases.test.mjs`) | 8 / 8 |
| E2E lint (eslint + prettier check), typecheck | pass |
| client lint (eslint on the touched files), `pnpm run typecheck`, `pnpm run typecheck:emitted` | pass |
| `ng test core` on `tm-details-schema.spec.ts` | 13 / 13; the new test fails on the old schema (1 failed / 12 passed) |
| `pnpm run build` (client packages), `api:check` | pass; no golden drift |
| `size:check` | pass: `@tellma/core/details` 29.25 of 29.25 (the first F118 version measured 29.28, then 29.26, and was reworked; no budget raised) |
| Acme unit tests (`pnpm --dir …/Tellma.Distro.Acme.Client run test`) | 41 / 41 |
| Acme Release build | 0 errors, 0 warnings: initialJs 245.31 (warn 245.5), corePrimaryFirstFrame 56.56 (56.6), detailsRoute 92.55 (93), searchRoute 120.85 (121), leader 4.00; the details restore chunk unchanged (1.97 in size:check) |
| E2E `multi-tab.spec.ts`, chromium, `--repeat-each 3 --retries 0 --workers 1`, container SQL, `@nightly\|@perf` excluded | 27 / 27, the tenant-state flow included |
| E2E `session-sign-out.spec.ts`, chromium + chromium-ar, `--repeat-each 3 --retries 0 --workers 1`, container SQL | 28 / 30; see below |

E2E notes:

- **Repeats run in parallel interfere.** A first run of both files together with the default
  workers had 9 failures, all flows whose repeats share one principal's state run at the same
  time: the pinned bar, the membership's end, the step-up save, the running save and the tenant
  state (a repeat's `finally` set the tenant Active under another). That run also caught the
  first state flow's 18 s bound missed by 156 ms under the load (deviation 2). With
  `--workers 1` every repeat runs alone and those flows pass. A single CI run holds one copy of
  each, so this concerns only local repeats.
- **The two `session-sign-out` failures** are the third repeat's kept-cookie flow, in each project:
  "No sign-in code … within 30 s", the identity engine's cap of 5 codes per user per hour. The
  flow ends by signing the tester in again, which, after a sign-out that ended the kept sign-in,
  takes a code; three passes in one host run (one database) spent the tester's five. The first
  two passes of the flow passed in both projects, and every other flow passed all three. A
  single run spends one or two of the tester's codes, so CI stays under the cap, but this file
  cannot pass `--repeat-each 3` in one host run any more.
- The `@perf` twin of the state flow was not run (nightly tier).

## Review 1

Reviewed commit 28f721f6 by reading the diff, the changed files in full, spec 0003 §7, §9.3, §12
and §17, spec 0011 §3.3 to §3.4 and §8's `migrate` row, spec 0025 §14, PLAN §6 to §7, D-517, D-506,
D-534 and D-536, the callers of the session registry, the cookie handler's use by both hosts
(`Tellma.Identity.Web/Program.cs`, `Tellma.Core.AspNetCore/Hosting/InProcIdentity.cs`), and
`@angular/core`'s `ResourceImpl.loadEffect` (`_resource-chunk.mjs:386-456`). Nothing was built or
run (D-424), and pc/PC-FB15 has no CI run for this commit yet, so the findings that only a run can
settle say so.

Judged and accepted without a finding:

- **PC-F149, the check itself.** Every use of the SSO cookie goes through the cookie handler's
  `ValidatePrincipal` (the authorization, end-session and device controllers call
  `AuthenticateAsync(ApplicationScheme)`; standalone's `UseAuthentication` and the in-proc
  `AnonymousEnginePolicy` do the same), so no endpoint reads the cookie around the check. A
  refused cookie cannot be renewed: `SignOutAsync` on the same handler sets its sign-out flag, which
  stops the sliding refresh, and the stamp validator's `ShouldRenew` is never applied once the
  principal is rejected. A grant that passed the check and then loses to a sign-out is still
  refused by `RegisterClientAsync`'s locked re-check (unchanged, and the device flow shares it), so
  no code is issued under a session that ended in flight. A pruned row and a deleted user both
  read as not active. Errors of the read propagate. In in-proc mode only engine endpoints
  authenticate this scheme, so the app's API pays nothing.
- **PC-F137, reach.** No product route was added. `state@localhost` is in
  `appsettings.Development.json` only; `AcmeSampleDataStep` writes nothing outside Development
  (`:134`); `--admin-subject` is refused outside Development (`ProvisionCommand.cs:47-49`); the
  control-plane file is written only when the browser suite's configuration names it, under the
  git-ignored `.artifacts/`, and holds the run's connection strings and nothing else.
- **PC-F140, dropping.** Neither the migrator nor the host drops anything: the refusal is thrown
  before `MigrateAsync` on each database, and `staleDatabases` only builds a message. The three
  histories do not share a table (`catalog.__EFMigrationsHistory`, the identity store's
  `dbo.__EFMigrationsHistory` in the catalog, each tenant's own), so one context's rows cannot read
  as another's unknown migrations. Behind, current, ahead and out-of-order-merged histories pass.
- **PC-F147, no new flow.** The round trip the row asks for (CDP virtual authenticator, passkey
  enrolled, a guarded save refused with 401, Continue, the passkey, the save landing) runs in
  `session-sign-out`, `users`, `roles`, `admin-keyboard`, `multi-tab` and `schedules`, none of them
  fixme, nightly or quarantined. See R1-11 for what is left.
- **PC-F118, the fix.** `loadEffect` returns at `request === undefined` without aborting the load
  in flight, as the row says. The factory's effect resolves that load when the params turn
  undefined; the resolved value is discarded (`shouldDiscard`, the request changed) and the
  `finally` releases the pending task. The order of the two effects in a flush does not matter,
  a start and end inside one flush change nothing, and an abort still rejects.

### Findings

**R1-1 (major) — PC-F149: nothing tests that the check fails closed.**
`src/apps/Tellma.Identity/Hosting/IdentityConfigurator.cs:65-71`;
`test/apps/Tellma.Identity.IntegrationTests/Flows/EndedSessionCookieTests.cs`.
The rule "a store that cannot answer fails the request" is stated in the code, the README and the
notes, and no test makes `IsActiveAsync` throw. `TouchSessionAsync`, 40 lines below (`:109-123`),
swallows every store error on purpose. A later edit that gives line 68 the same `catch`, or returns
`true` from one, turns the check fail-open: a kept cookie of an ended session signs in whenever the
read fails, and all four `EndedSessionCookieTests` and the e2e flow still pass.
Fix: an integration test on a host whose `ISessionRegistry` is decorated so `IsActiveAsync` throws.
With a signed-in browser, an account page and an authorization must fail (no 200, no `code`, no
redirect to the sign-in page), and the response must not delete the cookie.

**R1-2 (minor) — PC-F149: the `prompt=none` leg runs without the cookie.**
`EndedSessionCookieTests.cs:88-97`; `test/apps/Tellma.Identity.TestSupport/OidcFlowClient.cs:50-54`.
The browser client handles cookies, so the first authorization at `:88` already deleted the ended
session's cookie. The silent authorization at `:93` is then an anonymous one, which answered
`login_required` before this commit too. No test presents the ended cookie with `prompt=none`.
Fix: give the silent leg its own signed-in browser, and assert `login_required`, the `Set-Cookie`
deletion and an unchanged registration count. In the e2e flow
(`session-sign-out.spec.ts:395-398`), assert that the kept cookies include `tellma.identity.sso`
by name: any other identity cookie (culture, antiforgery) satisfies `kept.length > 0`, and the
flow would then pass without the cookie it is about.

**R1-3 (minor) — PC-F149: a sign-in in flight still revives an ended session.**
`src/apps/Tellma.Identity/Services/Sessions/SqlSessionRegistry.cs:48-52`;
`src/apps/Tellma.Identity/Services/AuthenticationPolicy/TellmaSignInService.cs:69-90`.
Scenario: a step-up POST passes cookie validation while its session is active; another device
ends that session (the sessions list, a sign-out, end-session) before the POST reaches
`SignInAsync`. The service keeps the sid (same user), and `UpsertSessionAsync` finds the row
terminated and sets `TerminatedUtc = null`. The ended session is active again under a fresh cookie,
after its grants were revoked and its logout tokens sent. This contradicts the README ("never
resumes the ended one") and the test class's summary. It needs a completed authentication step
inside that window, so the exposure is small. Since this commit, that assignment has no other
effect: a same-user cookie that reaches `SignInAsync` was validated active in the same request.
Fix: `UpsertSessionAsync` never clears `TerminatedUtc`; when the row has ended it reports so, and
`SignInAsync` mints a new sid (upsert before issuing the cookie). Add a registry test.

**R1-4 (minor) — PC-F149: a cookie without a `sid` is admitted unchecked.**
`IdentityConfigurator.cs:60-63`.
Such a cookie opens every account page (passkeys, email, "sign out everywhere"), no session
sign-out can reach it, and at the authorization endpoint it gets `login_required`
(`TellmaPrincipalFactory.cs:121-125`) instead of the sign-in page, which is the symptom this item
removes for ended sessions. The engine never issues one, so refusing it costs nothing and is the
fail-closed reading; admitting it means a future sign-in path that forgets the claim bypasses the
registry silently.
Fix: treat a missing `sid` as an ended session (reject and sign out), with a test.

**R1-5 (minor) — PC-F149: the deviation omits 0003 §12, and the cost is understated.**
Commit message and notes, deviation 1; `docs/specs/0003-identity-server.md:724-726`;
`src/apps/Tellma.Identity.Web/Program.cs:192-195`.
§12 says "the server's database is touched only at login, issuance, and refresh". The check adds
a read to every request that authenticates the cookie. The notes say that is "sign-in round trips
and account pages only". In the standalone host the cookie scheme is the default one, so
`UseAuthentication` runs the check on every request that carries the cookie, each
`MapStaticAssets` asset and `/error` included; with the store down, those answer 500 too.
Fix: name §12 in the deviation and in D-536's question, with the standalone cost as it is. If the
asset reads are unwanted, skip the check when the matched endpoint is a static asset.

**R1-6 (minor) — PC-F149: a form from a page rendered under the ended session likely answers 400.**
`IdentityConfigurator.cs:73-75`; `src/apps/Tellma.Identity/Areas/Identity/Pages/Account/Logout.cshtml.cs:27-35`.
Scenario: an account page is open; the session is ended from another device; the user presses
Sign out in the open tab (or submits a step-up on a sign-in page rendered while signed in). The
cookie is refused, the request runs anonymous, and the form's antiforgery token was issued for the
user, so Razor Pages' validation answers 400 before `OnPostAsync`. Before this commit the request
went through. `[Authorize]` pages are redirected to the sign-in page instead, which is fine. I
could not run it; a test settles it.
Fix: an integration test for the Logout POST under an ended session. If it is 400, answer an
antiforgery failure on a request whose cookie was just refused with the redirect the page would
have given (LoggedOut for Logout, the sign-in page otherwise).

**R1-7 (minor) — PC-F137: the `@perf` twin does not assert 0025 §14's 15 s, and deviation 2 misstates why.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/multi-tab.spec.ts:94-100, 948-955`;
`client/projects/core/tellma-core/src/state/sync/tm-cache-refresher.ts:466-472`;
`src/core/Tellma.Core/Tenancy/TellmaCatalogOptions.cs:41`; `support/acme.ts:762-780`.
The delay has two designed parts: the registry's refresh (up to 15 s) and the leader's jitter on
a `tenant` event (up to 10 s, `#later(10_000, …)`), so the designed maximum is 25 s, not "15 s plus
delivery under load". With two browsers the last marker is later than 15 s in roughly four runs in
ten (the mean of the larger of two 0 to 10 s jitters is 6.7 s, over a 15 s refresh window). On CI
the multiplier is 2, so the twin asserts 30 s, the plain flow's own wait: the nightly asserts
nothing more than the PR tier, and at multiplier 1 the twin fails by design. D-536 records that the
nightly twin asserts the 15 s bound; it does not. The admin route has the same delay ("effective
within one refresh", `AdminEndpoints.cs:85-111`), so 0025 §14's 15 s cannot hold for any path.
Fix: correct the comment at `:94-100`, the deviation and D-536. Either drop the twin, or bound it
at refresh + jitter + a margin with no multiplier. Put the conflict between 0025 §14's 15 s and
0011's 15 s refresh plus 0025's 10 s jitter to Ahmad.

**R1-8 (minor) — PC-F137: one run's restore can add a sync to the next run's count.**
`multi-tab.spec.ts:479-494, 516-519`; `support/tabs.ts:292-310`.
The `finally` sets the tenant Active and returns at once. The web host notices up to 15 s later
and then sends the `tenant` event, which a leader answers with a `client/sync` up to 10 s after
that. A run that starts next (the nightly twin after the plain flow, or a CI retry) can have its
leaders connected before that event; `refresherSettled`'s quiet window is 2.5 s, shorter than the
jitter, so the late sync can land after `recordSyncs` starts and the "exactly one sync" assertion
sees two. After a killed run that left the tenant ReadOnly, the first tabs can also boot ReadOnly
and miss the 15 s `toBeEnabled`. The three local repeats passed; only more runs settle the rate.
Fix: in the `finally`, after `set-state Active`, wait until every open tab's marker is gone (up to
30 s), so the test ends only when the host serves Active. Do the same wait after the opening
`setTenantState` when it changed the state.

**R1-9 (minor) — PC-F140: the refusal is a product rule beyond spec 0011, not listed as a deviation, and one path lacks it.**
`src/core/Tellma.Core.Migrator/Sql/MigrationHistory.cs:55-73`; `Commands/MigrateCommand.cs:172-173`;
`TenantMigration.cs:484-485`; `src/apps/Tellma.Identity/Services/Seeding/IdentityStoreCheck.cs:85`.
(a) The row asked for the e2e host to detect stale databases. The check changes `migrate` and
`provision` in every deployment. Spec 0011 §8 says `Migrate()` and reports an `ahead` database as
no failure; it has no refusal. The commit lists this under spec coverage. One production history
it now fails where EF migrated before: a database that holds a hotfix branch's migration which
this migrator's branch lacks, while the migrator has a pending one of its own. Refusing is the
safer outcome, but the message then states that "its migrations were rewritten" and leads with
"Drop the database". (b) The standalone engine's own `Seed:ApplyMigrations` path still calls
`MigrateAsync` unguarded, so "for the identity store" holds only through the migrator.
Fix: list the refusal as a deviation against 0011 §8 for Ahmad. Word the message for both causes
(rewritten, or migrated by another branch's build), with the production remedy first. Call the
same check before `IdentityStoreCheck.cs:85`, or say in the notes that the path is left out.

**R1-10 (minor) — PC-F118: `/details` has at most 5 bytes of headroom, and PC-FB13 draws on the same ceiling.**
`client/projects/core/tellma-core/package.json:64`; `client/scripts/bundle-size.mjs:176-177`.
The gate is `gzip / 1024 > 29.25`, so "29.25 of 29.25" means 29,947 to 29,952 bytes. Whether it
fits can only be settled by CI's `size:check` on this commit, which has not run. PC-FB13, in
flight in another slot, must also land `/details` inside 29.25 after its raise was withdrawn
(D-534); whichever of the two integrates second goes red unless PC-FB13 nets no growth. The
ceiling's note (`package.json:112`) still ends at the 29.11 measurement.
Fix: recover a few bytes here (for example `let settle: (() => void) | undefined` with
`settle?.()` drops the no-op arrow), record the new measurement in the note, and have the
orchestrator order the two integrations knowing they share the line.

**R1-11 (minor) — PC-F147: the General settings save is left with no flow and no row.**
`plans/platform-core/HUMAN-TESTING.md` §4.3; `specs/settings.spec.ts:14`.
The row names four journeys; three are covered. The fourth, a step-up on the General settings
save, has no test, and nothing in LEDGER.md tracks it once PC-F147 closes. The reason given (the
shared sandbox's names) no longer holds in this batch, which adds tenant 9 for exactly such
flows.
Fix: add the flow on tenant 9 with the existing passkey helpers, or have the orchestrator file a
fix row for it before PC-F147 is marked done.

### Responses

All eleven are addressed in the `PC-FB15: fix1` commit; none is disputed.

- **R1-1 (fixed).** `EndedSessionCookieTests.A_session_store_that_cannot_answer_fails_the_request_and_keeps_the_cookie`
  runs a host whose session registry is decorated (`Infrastructure/FaultingSessionRegistry.cs`) so
  `IsActiveAsync` throws for the account pages and the authorization endpoint. A signed-in
  browser's account page and authorization both fail (5xx or the test server's exception: no 200,
  no `code`, no redirect to the sign-in page), neither deletes the cookie, and once the store
  answers again the same cookie opens the account page. `EnsureSessionActiveAsync` has no `catch`,
  and its inline comment says why; turning the check fail-open now fails this test.
- **R1-2 (fixed).** The silent leg is its own test
  (`A_silent_authorization_under_an_ended_sessions_cookie_is_told_to_sign_in_and_records_nothing`): the
  ended session's cookie reaches `prompt=none` first, which answers `login_required` with no code,
  deletes the cookie, and leaves the registration count unchanged. The interactive test asserts the
  deletion too. In `session-sign-out.spec.ts` the kept cookies must include `tellma.identity.sso` by
  name, and the second browser must no longer hold it after the round trip.
- **R1-3 (fixed).** `UpsertSessionAsync` now returns whether the session is active and never clears
  `TerminatedUtc`: an ended row is left as it is and reported. `TellmaSignInService.SignInAsync`
  records the session before issuing the cookie; when a step-up's session has ended it composes a
  new session from this step's evidence alone (fresh `sid`, no carried methods) and records that.
  Tests: `Recording_a_sign_in_on_an_ended_session_leaves_it_ended` (registry) and
  `A_step_up_that_completes_after_its_session_ended_elsewhere_starts_a_new_session`, where the
  code's POST passes the cookie check and the decorated registry then ends the session, as another
  device would; the step-up lands on a new sid, the old one stays ended, and the authorization
  issues a code. Both fail on the old upsert.
- **R1-4 (fixed).** A cookie with no `sid` is refused like an ended one (rejected, signed out, logged).
  `A_cookie_without_a_session_identifier_is_refused_and_deleted` mints such a cookie with the host's
  own ticket format; it opened the account page before the change.
- **R1-5 (fixed).** The pipeline allows it cleanly: routing runs before authentication in both
  hosts, so `EnsureSessionActiveAsync` skips the read when the matched endpoint carries
  `StaticAssetDescriptor` (the `MapStaticAssets` endpoints). `A_static_asset_is_served_without_reading_the_session_store`
  gets the engine's stylesheet with the store failing every check, and counts no check. Deviation 1
  now names §12 beside §7.3 and §17 and states the remaining cost: every other request carrying the
  cookie in the standalone host, `/error` included, pays one read and answers 500 with the store
  down; in-proc, only the engine's endpoints.
- **R1-6 (fixed).** It answered 400: with `EndedSessionFormFilter` unregistered,
  `A_sign_out_posted_from_a_page_rendered_before_the_session_ended_answers_signed_out` got
  `BadRequest`. The new always-run result filter, on every page of the engine's area, replaces an
  antiforgery failure only on a request whose cookie this request refused for an ended session
  (a request item the check sets): the Logout page answers with LoggedOut, any other page with the
  sign-in challenge. The page handler never runs, so nothing changes: the test checks the session's
  end time, the logout tokens and the active sessions. A live session's antiforgery check is
  untouched, and so is a failure on a request whose cookie was not refused.
- **R1-7 (fixed).** The `@perf` twin ("…within its designed bound") asserts 15 s refresh + 10 s
  jitter + 2 s for the sync's round trip and the render, with no multiplier, and an inline comment
  names spec 0011 §3.4's 15 s, spec 0025 §4.4's 10 s and §14's 15 s. The PR flow keeps its 30 s
  wait. Deviation 2 is corrected; the conflict is yours to put to Ahmad.
- **R1-8 (fixed).** The `finally` restores Active and then waits up to 30 s for every open tab's
  marker to clear, so the flow ends only once the host serves Active and each leader has synced
  (a flow that already failed keeps its own error). `setTenantState` now reports whether it moved
  the state; when the opening call moved a stopped run's ReadOnly back, the opening checks wait up
  to 30 s for the marker to clear and Edit to enable before the count starts.
- **R1-9 (fixed).** Deviation 6 lists the refusal against 0011 §8 for Ahmad. The migrator's and
  the identity store's messages now name both causes (another build, from another branch or a
  release whose migrations this one lacks; or rewritten migrations) and lead with the production
  remedy, a build that carries every recorded migration; dropping is offered for development or
  test databases only. The check moved into the engine (`IdentityMigrationHistory`), and the
  engine's own `Seed:ApplyMigrations` path calls it before `MigrateAsync`:
  `StoreCheckTests.A_host_that_migrates_refuses_a_store_whose_history_has_diverged_and_leaves_it_as_it_was`.
- **R1-10 (fixed).** `settle` is now `(() => void) | undefined`; the watch is
  `effect(() => params() ?? settle?.())`, the load a `Promise<void>` whose `resolve` is the settle,
  and an abort rejects through `abortSignal.onabort = reject` (the resource discards an aborted
  load, so the event it rejects with is never read). Measured with the gate's own measure:
  `@tellma/core/details` went from 29,951 B to 29,928 B on this branch (24 B under the 29,952 B
  ceiling). After the push of the first fix1 form, merge-tree reported a conflict with PC-FB13 on
  the `./details` note, so I merged origin/platform-core c9285ad1 into the working tree without
  committing, measured and aborted. That merged tree measured 29,963 B with the first form (11 B
  over), 29,953 B with `??` and `onabort` (1 B over), and 29,944 B with the final form (8 B under).
  The ceiling's note records the measurement and the savings.
- **R1-11 (deferred).** The General settings step-up save is tracked as PC-F227, filed by the
  orchestrator.

### Fix 1 local checks

Logs are in the session scratch folder as `PC-FB15-fix1-*.log`.

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | Build succeeded, 0 warnings |
| `dotnet format Tellma.slnx --verify-no-changes` | clean |
| `Tellma.Identity.Tests`, filter `Category!=Quarantine&(…Session\|…IdentityConfigurator\|…Cookie\|…SignIn\|…StoreCheck)` | 30 / 30 |
| `Tellma.Identity.IntegrationTests`, filter `Category!=Quarantine&Category!=Nightly&Live!=true&` EndedSessionCookie, ConcurrentGrant, SessionPrune, SecurityStampRefresh, EndSession, Backchannel, AssurancePolicy, Migrations, StoreCheck, Consent, SignInLanguage, AccountEntry, SelfServiceNav, SignInFormAction | 91 / 91 |
| The five new negative tests against the old code (filter unregistered, upsert reviving, no-`sid` admitted, assets checked) | 5 / 5 fail, the Logout POST with `BadRequest` |
| `Tellma.Core.Tests`, filter `Category!=Quarantine&FullyQualifiedName~Migrator` | 151 / 151 |
| `Tellma.Core.IntegrationTests`, filter `Category!=Quarantine&FullyQualifiedName~MigratorTests` | 33 / 33 |
| `Tellma.Distro.Acme.Web.Tests`, filter `Category!=Quarantine&FullyQualifiedName~AcmeSampleDataTests` | 10 / 10 |
| client eslint (touched file), `pnpm run typecheck`, `typecheck:emitted` | pass |
| `ng test core` on `tm-details-schema.spec.ts` | 13 / 13, on the first and the final form of the R1-10 savings |
| `pnpm run build`, `api:check` | pass, no golden drift |
| `size:check` | pass; `@tellma/core/details` 29,928 B of 29,952 (29.23 KB); merged with origin/platform-core c9285ad1 (not committed), 29,944 B |
| Acme unit tests | 41 / 41 |
| Acme Release build | 0 errors, 0 warnings: initialJs 245.30 (warn 245.5), corePrimaryFirstFrame 56.55 (56.6), detailsRoute 92.53 (93), searchRoute 120.85 (121), leader 4.00, with the final R1-10 form |
| E2E lint, typecheck | pass |
| E2E `session-sign-out.spec.ts`, chromium + chromium-ar, `--repeat-each 2 --retries 0 --workers 1`, container SQL | 20 / 20 |
| E2E `multi-tab.spec.ts`, chromium + chromium-ar (which ignores the file), `--repeat-each 2 --retries 0 --workers 1`, container SQL | 18 / 18, the tenant-state flow with its restore wait included |
