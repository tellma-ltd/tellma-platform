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

1. **Spec 0003 §7.3 / §17 (identity server).** The spec defers "immediate server-side termination
   of the SSO cookie via an `ITicketStore`" and relies on the security stamp's re-validation. This
   batch makes termination immediate by reading the session registry on every cookie use instead
   (no ticket store). The spec and ARCHITECTURE.md (which says nothing about it) should record the
   registry check; I could not edit docs/.
2. **Spec 0025 §14, "within 15 s".** The 15 s bound is asserted only by the `@perf` twin (the
   nightly tier, scaled by `TM_PERF_MULTIPLIER`); the default suite's flow waits up to 30 s. The
   15 s is the web host's tenant-registry refresh interval alone, so the event's delivery and the
   leader's sync come on top: a first version bounded the default flow at 18 s and missed it by
   156 ms in a loaded local run (see the checks).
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

### Open risks, and what reviewers should examine hardest

- **Security (PC-F149).** `IdentityConfigurator.EnsureSessionActiveAsync`: the order of the stamp
  check, the registry check and the touch; that `RejectPrincipal` + `SignOutAsync(scheme)` leaves
  no path where an ended session's cookie authenticates (authorize, end-session, account pages,
  passkey/step-up pages); the fail-closed behaviour when the store errors (a 500, not a sign-in);
  and the cost: one indexed `AnyAsync` on `Sessions` per authenticated request to the identity
  engine (sign-in round trips and account pages only; the app's API never sees this cookie).
- A cookie with no `sid` claim is not checked against the registry. Every engine sign-in sets one;
  reviewers may prefer rejecting such cookies outright.
- `MigrationHistory.Check` refuses only "unknown applied **and** pending". A history with unknown
  applied ids but nothing pending (ahead) is still migrated as before, and a pending migration
  slotted between applied ones (branch merge) is still applied.
- The host's explanation keys on the Migrator's output text: `DIVERGED` in
  `host/stale-databases.mjs` copies `MigrationHistory.DivergedPhrase` ("migration history has
  diverged"). Rewording one without the other only loses the explanation, not the refusal.
- The `@perf` twin's 15 s bound equals the registry's refresh interval, so it leaves no margin
  for the event's delivery and the sync unless `TM_PERF_MULTIPLIER` gives one; a nightly failure
  there means the spec's 15 s needs the refresh shortened or the budget restated. The flow also
  spawns `dotnet run --no-build` of the Migrator three times per run (about 5–10 s each).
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
