# PC-FB45: The SSO cookie's reach, MCP resources, the login limit and changed confirmations

## Implementer notes

PC-FB45 is a fix batch of four items from the owner's rulings of 2026-12-21: **PC-F294** (#71 item 1,
a merge blocker), **PC-F295** (#71 item 18b), **PC-F296** (#71 item 6) and **PC-F297** (#72 item 14).
Base 0ba9ad665. All four are built; none was dropped. No migration, budget or public client surface
changed.

### PC-F294: ordinary API requests read nothing from the identity registry

**The cause.** `AddIdentity` makes `Identity.Application` the default authenticate scheme. In-proc the
engine shares the distribution's pipeline, so `UseAuthentication` ran that scheme on every request,
and its validation reads the user's security stamp and the session registry. The cookie was issued
for `/`, so every API request carried it.

**What changed** (`src/apps/Tellma.Identity`):
- In-proc, the cookie is `tellma.identity.sso.inproc` with `Path` set to the path base (`/id`).
  The standalone host keeps `tellma.identity.sso` for `/`.
- `PathBoundCookieManager` (new) returns no cookie unless the request path is under the path base.
  The cookie's path only governs what a browser sends; this governs what the host reads, so the
  zero does not depend on the client.
- `RootSsoCookieCleanupMiddleware` (new, in-proc only) deletes the old `/` cookie, split parts
  included, on the engine's next answer to a browser that still sends it.
- The session check itself is unchanged: every engine request that authenticates checks once, an
  ended or missing session signs no one in and clears the cookie, and a registry error fails the
  request.

**Duplicate cookie names.** ASP.NET Core reads the last cookie of a repeated name. Browsers send the
longer path first, so an old `/` cookie under the same name would have hidden the new `/id` one.
That is why the in-proc cookie has a new name. `PathBoundCookieManagerTests.Of_two_cookies_of_one_name_the_last_sent_is_read`
pins the framework's behaviour.

**Leftover, not touched:** the `SsoTicket` entity and the `SsoTickets` table are unused. Dropping
them needs a migration, which the brief excludes.

| An attacker could try | Covered by |
|---|---|
| Loading the registry by sending SSO cookies, current or old, to the API, blobs, hub, `/bff/user`, probes or with a bearer | InProcIdentityTests `A_request_outside_the_engine_never_reads_its_sessions…`, `A_bearer_request_that_carries_the_engine_s_cookies…` |
| Reaching an engine page with a terminated session's cookie, or through another spelling of the prefix (`/ID/…`) | `An_engine_request_checks_the_session_of_its_cookie_once`, `An_engine_request_with_an_ended_session…`; EndedSessionCookieTests (standalone) |
| Reusing an old root cookie to sign in | `A_cookie_issued_for_the_whole_origin_signs_no_one_in…`, and the split-cookie case |
| Keeping a session alive by sending both cookies to the sign-out | `A_sign_out_with_both_cookies_ends_the_engine_s_own_session_and_deletes_both`, in either order |
| Acting while the registry is down | `A_session_store_that_cannot_answer_fails_the_engine_s_request_and_no_other` |
| Paths that only look like the prefix (`/idle`, `/1/id/…`, `//id/…`) | PathBoundCookieManagerTests |

### PC-F295: a tenant's MCP resource is a token's only audience

`ResourceGrantValidator`, the one decision point for `resource`, now refuses a tenant's MCP resource
beside any other resource, for every grant type. Requested resources are de-duplicated first. The
rule also applies to a request against a stored grant: to what it names and, when it names nothing,
to the stored grant's own resources, since those would all be carried into the token. An origin grant
still narrows to one tenant's resource, on the redemption and on each refresh.

| An attacker could try | Covered by |
|---|---|
| One token for the origin and a tenant's MCP endpoint, or for two tenants, on authorize, PAR or device | TenantResourceTests `An_authorization_naming_a_tenant_s_resource_and_another…`, the PAR test, `A_device_grant_never_names…` |
| Getting an origin grant and widening at code redemption or refresh | `A_code_and_its_refresh_token_never_redeem_an_origin_grant_for_a_tenant_and_another_resource` |
| The same through token exchange | TokenExchangeTests `Exchange_reaches_one_tenant_s_resource_and_never_two…` |
| Redeeming a grant stored with a pair without naming a resource | ResourceGrantValidatorTests and ResourceGrantHandlersTests `A_stored_grant_request_yields_no_token_for_a_tenant_s_resource_and_another` |
| Hiding a pair by order, by repeating one resource, or among three | ResourceGrantValidatorTests |

### PC-F296: `/bff/login` has its own rate

`TellmaRatePolicies.Login` (`tellma-login`): a sliding minute of six segments per client address (IPv6
by its /64), 300 by default, `Tellma:Api:LoginRequestsPerMinutePerIp`, queue 0. `/bff/login` takes it
in place of `tellma-anonymous`. The Acme e2e host raises it as it raises the other rates.

| An attacker could try | Covered by |
|---|---|
| Flooding the sign-in, each request a push to the identity server | `Sign_ins_past_the_rate_are_refused…`, which also asserts the refused request pushed nothing |
| Buying a fresh window with a forged `X-Forwarded-For`, through the proxy or around it | `Sign_ins_through_a_proxy_are_limited_by_the_client_the_proxy_names` |
| Walking the addresses of one IPv6 /64 | `Sign_ins_from_one_IPv6_network_share_a_window` |
| Spending an office's sign-ins through its public documents, or the reverse | `Sign_ins_and_public_documents_never_spend_each_others_rate` |

The office burst is `An_office_behind_one_address_signs_in_together_past_the_anonymous_rate`: 120
sign-ins from one address through a configured proxy, on default limits. The exact 300 and the 301st
are pinned on the router, where the clock of a slow machine cannot slide the window.

### PC-F297: a confirmation for a changed call writes nothing

`WriteFlow.CheckSameCall` judges the token of `tellma_save` and of an action that is not destructive.
On a mismatch it throws before the write: 409 `confirmation-invalid`, `arguments.reason` `mismatch`,
and an instruction, with no preview, token or warnings. Deletes and destructive actions already
refused a mismatch, with a fresh preview, and are unchanged. Expired, used and malformed tokens keep
their behaviour: they confirm nothing, the call runs, and a warning names the reason.

| An attacker (or a careless agent) could try | Covered by |
|---|---|
| Getting a warning accepted, then saving other records with the token | WarningTests `A_warning_is_confirmed_by_its_token_on_the_same_records_alone` |
| Changing the input so that it no longer warns, and letting the token pass for consent | `A_token_never_saves_changed_records_that_would_raise_no_warning` |
| The same with an action | `A_warned_action_s_token_runs_it_on_the_same_input_alone` |
| Burning the user's token with a mismatched call | Both of the above: the token still confirms its own call afterwards |

### Deviations

1. **0003 §7.2; 0011 §5.5** (PC-F294): in-proc, the SSO cookie has its own name and the path
   base as its path, and is read under the path base alone.
2. **0010 §A.2, §A.5; 0016 §11.2** (PC-F295): resources of one distribution no longer combine when
   one is a tenant's MCP resource, and the rule reaches stored grants. This reverses part of D-034,
   addendum 2.
3. **0016 §1.3, §8.2** (PC-F296): `tellma-login` and its option are new, and `/bff/login` leaves
   `tellma-anonymous`. The option's name is mine.
4. **0016 §11.6, §13.3** (PC-F297): a token for other input is refused with `confirmation-invalid`,
   not with a fresh warning. This replaces D-427's deviation 4.
5. **0011 §5.5** (PC-F294, accepted limit, ruled in reviews 1 and 2): a global sign-out finds its
   session by the engine's cookie alone, in both hosting modes. Whenever the browser no longer holds
   that cookie, the sign-out ends nothing at the engine: the session goes on, and so do the other
   clients signed in under it, until they lapse or the user ends the session from the account pages.
   The cookie is gone after 14 days without a visit to the engine, after the browser closes when the
   user did not choose "remember me", and when all the browser holds is an old `/` cookie. Before this
   batch, every in-proc API request renewed the cookie, so in-proc met the first case only after 14
   days without any use; it now behaves as a standalone authority always has. Ending the session from
   the `id_token_hint` would close the gap; the orchestrator has put that to the owner.

ARCHITECTURE.md's Identity section now states items 1 and 2; the READMEs state all four.

### Open risks

- A global sign-out from a browser that no longer holds the engine's cookie leaves the session, and
  its other clients, signed in. This applies in both hosting modes and not only to old cookies
  (deviation 5).
- A user who holds an old in-proc cookie signs in once more.
- Cookies ignore ports: on `localhost`, an in-proc host deletes the cookie of a standalone authority
  run beside it.
- A client that holds a refresh token stored with a pair must name one of the two resources, or
  sign in again.
- The identity server's own limit of 10 sign-in codes an hour per address is unchanged, so an office
  that signs in by email code still meets it.
- A malformed token does not refuse a save or a plain action: the call runs as if it had no token, as
  the brief asks. A genuine token for other input is judged a mismatch before it is judged used or
  expired, so a changed call never runs with one.

### What to examine hardest

- That nothing in-proc outside `/id` needs the engine's sign-in (`PathBoundCookieManager`).
- `FindRefusedBesideTenantResource` on stored grants that name no resource.
- That every write tool judges the token before it writes.

### Checks

| Check | Result |
|---|---|
| Whole-solution build | succeeded, 0 warnings, 0 errors |
| `dotnet format --verify-no-changes`, output read | no findings |
| Tellma.Core.AspNetCore.Tests, unit filter, in full | 1171 of 1171 |
| Tellma.Identity.Tests, unit filter, in full | 1399 of 1399 |
| Tellma.Core.Abstractions.Tests, unit filter, in full | 1068 of 1068 |
| Tellma.Core.Mcp.Tests, unit filter, in full | 103 of 103 |
| Tellma.Identity.IntegrationTests: the resource, exchange, device, consent, ended-session, path-base, parity, account-entry and in-proc audience classes | 78 of 78 |
| Tellma.Core.Mcp.IntegrationTests: Safety and Endpoint | 21 of 21 |
| Acme E2E lint | clean |

The first full run of Tellma.Core.AspNetCore.Tests was stopped by hand after 12 minutes, taken for a
hang. The suite is only slow on this loaded machine: the run above took 40 minutes.

After review 1's fixes:

| Check | Result |
|---|---|
| Acme e2e, chromium, `--retries 0`, a fresh SQL Server container: global setup, session-sign-out.spec.ts, session.spec.ts, launch.spec.ts | 27 of 27 |
| Tellma.Distro.Acme.IntegrationTests: the two WebHostTests of R1-3 | 2 of 2 |
| Tellma.Core.Mcp.Tests, unit filter, in full | 104 of 104 |
| Tellma.Core.Mcp.IntegrationTests: Safety | 19 of 19 |
| `dotnet format --verify-no-changes` on the two MCP test projects, output read | no findings |
| Client: `lint`, `typecheck`, `typecheck:emitted`, `build`, `api:check` | passed, public surface unchanged |
| `ng test core-testing` | 93 of 93 |

Two earlier e2e runs count for less, and neither is hidden by the one above:

- The first ran no test: the host's cold client build used up Playwright's 20-minute start limit.
  Later runs serve that same build through `TELLMA_E2E_WEBROOT`.
- The second also ran warm-launch.spec.ts, which the filter `launch.spec.ts` matches. The 27 tests
  passed, and 4 of warm-launch's 20 failed. Three missed the one-second budget with every server
  request held (medians 1225, 1079 and 1091 ms), and the dashboard's ran out of its 60 seconds while
  deleting its dashboards. `api:check` and other slots were loading the machine. This batch changes no
  app client code, but the failures were not compared with the base, so CI has to judge them.
- After the second run, the harness's cookie read was narrowed (see R1-1). The 27 e2e tests,
  `ng test core-testing`, the package's build, ESLint and the type check on it, and `api:check` in full
  (124 of 124 reports) were run again, and the table gives those runs. The whole workspace's `lint`,
  `typecheck`, `typecheck:emitted` and `build` ran before the narrowing.

## Review 1

Commit 1050449e. Read only: no build or test was run (D-424). CI run 50922893466 on `pc/PC-FB45`
skipped every job, so no CI evidence exists for this commit yet.

### Findings

#### Blocking

**R1-1 (PC-F294). The e2e sign-in harness drops the `/id` cookie, so the Acme e2e suite fails in its
global setup.** `client/projects/core/tellma-core-testing/e2e/tm-sign-in.ts:182`

- `tmSessionCookies` ends with `scratch.cookies(host.origin)`. Playwright returns only the cookies
  that apply to that URL: `filterCookies` in playwright-core 1.61.1 (`coreBundle.js:12628`) skips a
  cookie when `!parsedURL.pathname.startsWith(c.path)`. The origin's path is `/`, so a cookie with
  `Path=/id` is never returned. The commit does not touch this file.
- What breaks, by reading:
  - `global-setup.ts` calls `tmSignInToIdentityAs`, then opens `/id/Identity/Manage`. The context has
    no engine sign-in, so the engine redirects to its sign-in page. `#locale` has no options there,
    and the setup throws "offers no Arabic". No spec runs.
  - The kept state files never hold the sign-in, so each of the roughly 200 `signInAs` calls asks for
    an email code. The host allows 200 codes an hour per address (`acme-e2e-host.mjs:325`).
  - Every flow that uses `tmExpireSession` or `tmSignInToIdentityAs` (session, launch, home,
    automatic-entries, responsive, smoke) expects a sign-in without a code and would stop at the
    sign-in page.
  - `session-sign-out.spec.ts`, which the commit edited, fails at its `kept … toContain` assertion.
- The harness is public (`@tellma/core-testing/e2e`), so other distributions' suites break the same way.
- Fix: read the cookies of the engine's path as well, for example
  `scratch.cookies([host.origin, host.origin + '/id/'])`, or read them all with `scratch.cookies()`
  (the scratch context only visits this host). Add a comment saying why. Then run the client gates of
  the touched package and at least the Acme specs named above. The notes' statement that CI is the
  first to run them should not stand as the check for a merge blocker.

#### Major

**R1-2 (PC-F294). After the upgrade, a global sign-out does not end the session behind an old root
cookie.** `src/apps/Tellma.Identity/Infrastructure/RootSsoCookieCleanupMiddleware.cs:37-50`,
`src/apps/Tellma.Identity/Controllers/EndSessionController.cs:65-73,117-137`

- Scenario: a user signed in before the upgrade holds a live distribution session and the old
  `tellma.identity.sso` cookie, and has connected an MCP or CLI client under the same SSO session.
  They sign out globally. The engine no longer reads the old cookie, so `cookie.Succeeded` is false
  and `sid` is null. `EndSession` goes straight to `CompleteAsync`, which skips
  `TerminateSessionAsync` and its audit row. The middleware deletes the cookie, and the user sees the
  signed-out page.
- Result: the session stays active in the registry, the client's authorization is not revoked, and its
  refresh token keeps renewing. Before this commit the same click revoked it. The user can still end it
  from the Sessions page after signing in again.
- The window is one sign-out per pre-upgrade session, but the ruling asks for the old cookies to be
  handled during migration, and the notes list only "signs in once more" as the cost. The one test with
  both cookies asserts that the old session is *not* terminated; none covers a sign-out with the old
  cookie alone.
- Fix, either:
  - at the end-session endpoint in-proc, when no session is signed in but OpenIddict validated an
    `id_token_hint`, terminate the hint's `sid` for its subject; or
  - when the middleware deletes an old cookie, unprotect its ticket and terminate that session.

  Add a test for a sign-out holding only the old cookie. If the orchestrator accepts the gap instead,
  state it under Open risks and in the engine's README.

#### Minor

**R1-3 (PC-F294). The in-proc sign-in flows of the Acme integration suite are not in the list of tests
run.** Commit message; `distributions/acme/test/Tellma.Distro.Acme.IntegrationTests/WebHostTests.cs:36,53`

`A_user_signs_in_through_the_BFF_with_the_engine_in_process` and
`A_global_sign_out_at_the_engine_ends_the_host_s_session_over_the_back_channel` are the only .NET tests
that take the new cookie through the real host, BFF and engine together. PLAN.md §7.1 item 4 asks for the
existing tests of the changed code. `InProcIdentityTests` uses hand-made tickets and an in-memory
registry, so it does not replace them. By reading I expect both to pass, since `CookieContainer` honours
the path. Fix: run both with the R1-1 fix and list them.

**R1-4 (PC-F297). Two edges of the mismatch rule have no end-to-end test.**
`test/core/Tellma.Core.Mcp.IntegrationTests/Safety/WarningTests.cs`

- A token that is both expired and for changed input must be refused as a mismatch. That rests on
  `McpConfirmations.Check` judging the binding before the lifetime. If the two checks were swapped, a
  changed save with an old token would be written when it raises no warning, and no test would fail.
- A genuine token of another tool (a delete preview's) or another user, presented to `tellma_save`, is
  covered only by the unit test of the binding, not by a test that nothing is written.

Fix: add the first as a unit test on `McpConfirmations` (expired and changed gives `Mismatch`), and the
second as one more case in `A_token_never_saves_changed_records_that_would_raise_no_warning`.

### What was checked and holds

- **PC-F294.**
  - `UseAuthentication` runs the engine's scheme everywhere, but `PathBoundCookieManager` gives it no
    cookie outside `/id`, so neither the stamp validator nor the registry is reached, with a current,
    old or forged cookie. No other code outside the engine names that scheme except
    `AnonymousEnginePolicy`, which is stamped on engine routes alone. Every engine route is under `/id`.
  - `/idle`, `//id` and `/1/id` do not match. `/ID` is read by the engine, but a browser does not send
    the cookie there (cookie paths are case-sensitive), so the difference fails closed. A path prefix in
    front of the host is already impossible: the options validator requires the issuer's path to equal
    the path base, and `PathBase` is normalised.
  - Refusal, fail-closed and deletion paths are unchanged, and the deletion carries `path=/id`. The
    cleanup deletes split parts. The standalone branch keeps its name, path and cookie manager.
- **PC-F295.**
  - Authorize, PAR, device and token requests all reach the one validator. The rule runs after the grant
    check for every grant type, and again on a stored grant when nothing is named. Exchange and client
    credentials take their audience from the validated resources only, and an explicit resource replaces
    the scopes' audiences, so a scope adds none.
  - Case and trailing-slash variants are not granted at all, and duplicates collapse (OpenIddict's
    setters also drop them). Narrowing an origin grant to one tenant still works on code, device and
    refresh. PAR followed by an extra `resource` in the query has no test; the check runs on the
    restored request, so I see no hole.
- **PC-F296.**
  - The partition is the connection's address after `UseForwardedHeaders`, which trusts configured
    proxies only. A forged header buys nothing through a proxy or around one. The option is validated
    as positive, like its neighbours. Only the bucket changed on `/bff/login`; the other `/bff` routes
    keep theirs. The office test sends 120 sign-ins and would fail under the old limit of 60.
- **PC-F297.**
  - Save and non-destructive actions refuse before the write; deletes and destructive actions already
    did. The mismatch does not spend the token. Member order and spacing do not matter; `1` against
    `1.0`, or `Code` against `code`, is refused, with an instruction that says what to do. Members that
    differ only in case cannot hide a change, because the serializer refuses duplicates.
  - Another user's token answers `mismatch`, which tells the caller only that it is a genuine token.
- **AGENTS.md.** No PC ids, issue numbers, `plans/` or `docs/` references in XML docs, messages or test
  names. The new members have XML docs. The READMEs and ARCHITECTURE.md match the code, apart from the
  gap in R1-2. The four deviations are stated and follow the rulings.

### Responses

- **R1-1: fixed in this commit.** `tmSessionCookies` reads the cookies of the origin and of `/id/`, with
  a comment saying why. I had searched the Acme E2E folder and not the shared harness.
  - I searched every `cookies(`, `clearCookies`, `addCookies`, `storageState` and `CookieContainer` in
    the repository, and the old cookie name. No other place filters by address: the specs read whole
    contexts, `signInAs` and `tmSignInToIdentityAs` clear and add whole contexts, `tmExpireSession`
    clears by the app cookies' names, and the .NET browser jar honours paths. The host script only
    deletes the kept files on a fresh catalog. A file kept from an earlier run holds the old cookie,
    which signs no one in, so that principal gets one more code.
  - Reading all of the context's cookies was tried first. It also kept correlation and nonce cookies of
    `/signin-oidc` that an abandoned round trip leaves, so the two addresses are named instead.
  - Proof: the e2e run in Checks. Its 18 principals took 21 codes: 16 took one, the administrator two
    and the session tester, whom the flows sign out, three. Every kept file holds the engine's cookie
    at `/id`.
- **R1-2: accepted as is, by the orchestrator's ruling; no code.** Nothing is deployed, so no real user
  holds a session that exists only in an old root cookie, and ending a session from an `id_token_hint`
  alone would be a behaviour nobody ruled on. The limit is stated as deviation 5, under Open risks and
  in the engine's README, which no longer leaves room to think the old session is ended.
- **R1-3: done.** Both tests pass and are listed in Checks.
- **R1-4: fixed in this commit.** Today's precedence is pinned: the binding is judged before the
  lifetime and before use, so a token that is expired (or used) and for changed input is a
  **mismatch**, and only a token for the same call answers `expired`.
  - Unit: `A_token_of_another_call_is_a_mismatch_even_once_expired_or_used`.
  - End to end: `An_expired_token_never_saves_changed_records`, and
    `A_token_of_another_tool_or_another_user_saves_nothing` (a delete preview's token, and the editor's
    token presented by the administrator for the very same save). Each asserts that nothing was written.
    They are tests of their own rather than cases of the one named, which stays readable.

## Review 2

Commits 1050449e and 1d761650 together. Read only: no build or test was run (D-424). Both CI runs on
`pc/PC-FB45` (50922893466, 50943309858) skipped every job, so the results in Checks are the
implementer's own and no CI evidence exists yet.

### Findings

#### Blocking

None.

#### Major

**R2-1 (PC-F294). In-proc, a user who works every day but does not visit `/id` for 14 days loses the
engine's sign-in and the registry's record of the session, so a global sign-out ends nothing at the
engine. No document says so.** `src/apps/Tellma.Identity/Hosting/IdentityConfigurator.cs:180-189`,
with `:92-140` (`TouchSessionAsync`), `Services/Sessions/SessionPruneJob.cs:25-31,58-63`,
`Controllers/TokenController.cs:125-179`, `Controllers/EndSessionController.cs:65-73,117-137`

- What changed: until this batch, each in-proc API request authenticated the root cookie. That slid its
  14 days, and marked the session seen at most every 5 minutes. Both now happen under `/id` alone. The
  ruling asks for that; the effect on session life is not mentioned.
- Nothing replaces the mark. `LastSeenUtc` is written at sign-in, at an authorization
  (`RegisterClientAsync`, called only from `TellmaPrincipalFactory`) and by `TouchAsync`. A refresh at
  `connect/token` does not write it. The BFF session lasts 90 days with a 7-day idle window
  (`TellmaSessionOptions.cs:20,23`), refreshing from the server without the cookie.
- Scenario: a user signs in with "remember me", connects an MCP client the same day, and uses both
  daily. On day 14 the cookie expires and the hourly prune marks the live session ended, revoking and
  notifying nothing. After that:
  - `POST /bff/logout` with its default `global` scope reaches `connect/endsession` with no cookie, so
    `sid` is null and `CompleteAsync` skips `TerminateSessionAsync`. The MCP client's authorization
    stays valid and its refresh token keeps renewing. The user sees the signed-out page.
  - The Sessions page does not list the session the user is working in.
  - "Sign out everywhere" sends that session no logout token, because `TerminateAllAsync` skips ended
    rows. The security stamp still stops its renewals, so it ends within one access token (10 minutes)
    instead of at once.
- `SessionPruneJob`'s remarks justify the silent prune by saying no refresh token issued under the
  session can outlive the cookie. In-proc that no longer holds: refresh tokens slide.
- This is R1-2's harm by another route. R1-2 was accepted because only a pre-upgrade cookie could cause
  it and nothing is deployed. This one is permanent, so that reason does not cover it, and deviation 5,
  Open risks and the README name the old cookie as the only case.
- In mitigation: a standalone authority already behaves this way, since a browser sends it the cookie
  only on a visit, and without "remember me" the cookie already went when the browser closed. So the
  batch brings in-proc down to standalone's behaviour; it does not invent a new one.
- Fix:
  1. Mark the session seen when a refresh token is redeemed: `TouchAsync` for the stored principal's
     `sid`, with failures swallowed and logged as `TouchSessionAsync` does. That is one write per
     session per access-token lifetime, on an engine request that already reads the store, and it
     repairs the Sessions page and the fan-out in both modes. An API request can trigger that refresh,
     so the orchestrator should confirm it fits the zero-read ruling.
  2. The global sign-out with a lapsed cookie needs the `id_token_hint`'s `sid`, which R1-2's ruling
     left to the owner. Widen deviation 5, Open risks and the README to this case, and put it to the
     owner as a standing limit of both modes.
  3. Correct the remarks of `SessionPruneJob`.
  4. Test: a session whose client keeps refreshing past the cookie's lifetime is still active after a
     prune, and "sign out everywhere" notifies its client.
- I traced this by reading. Step 4's test would settle it.

#### Minor

**R2-2 (PC-F294). A public XML comment still describes the retired ticket store as an option.**
`src/apps/Tellma.Identity/Data/Entities/SsoTicket.cs:8-13`

"Used when the optional ticket store is enabled" describes a setting that does not exist, and the
ruling retires the proposal behind it. Leaving the table for a later migration is fine; the comment
should say that nothing reads or writes it and that the session registry does its job. No migration is
needed for that.

**R2-3 (all items). The client gates listed for the touched package are incomplete.** Checks, "After
review 1's fixes"; `client/projects/core/tellma-core-testing/e2e/tm-sign-in.ts`

PLAN.md §7.1 item 4 also asks for `lint:test`, `tokens:check`, `docs:build` and `size:check`. They are
neither listed nor excused. The risk is low, since the change is one constant and one call in a test
harness. The second commit's message does not list its tests either, as the same item asks. Fix: run
the four or say why they do not apply, and list the tests in the next commit's message.

### Review 1's findings, checked

- **R1-1: settled.** The harness reads the cookies of the origin and of `/id/`, so the `/id` cookie is
  returned and kept, and the BFF callback's leftovers are not. The kept files in this worktree hold
  `tellma.identity.sso.inproc`, and they are git-ignored.
- **R1-2: accepted, and stated truthfully for the old cookie.** The statement is too narrow for the
  whole change: see R2-1.
- **R1-3: settled** on the implementer's run.
- **R1-4: settled.** `McpConfirmations.Check` judges the binding before the lifetime and before use,
  and the new unit test fails if either order is swapped. The two new end-to-end tests count the saved
  records.

### What was checked and holds

- **PC-F294.**
  - Outside `/id` the default scheme gets no cookie, so it runs neither the stamp check nor the
    registry check. `/bff/user`, the hub, blobs, probes and bearer requests are tested with both
    cookies, issued long enough ago for the stamp check to run if the cookie were read.
  - Under `/id`, one check per request, a refused session deletes the cookie with `path=/id`, and a
    store fault answers 500 and leaves the cookie. Tests cover each.
  - The path base cannot be empty in-proc, and is normalised to one leading slash and no trailing one,
    so the cookie's path and the read's prefix always agree. Standalone forbids a path base.
  - Deleting the old cookie cannot touch the new one: names are compared with their `=`. An answer
    without `Secure` still deletes a `Secure` cookie, because the browser's own connection is TLS.
- **PC-F295.**
  - `FindRefusedBesideTenantResource` runs for every grant type after the grant check, and on a stored
    grant that names nothing. The token's audience comes only from the validated `resource` values, so
    neither a scope nor the token-exchange `audience` parameter adds one.
  - An origin grant still narrows to one tenant on code, device and refresh, with a test for each. The
    rotated refresh token keeps the original grant and is held to the same rule.
- **PC-F296.**
  - The bucket is the only thing the endpoint left. The limiter keys on the connection's address after
    the forwarded-headers step, and trusts configured proxies alone. Behind a proxy nobody configured,
    all clients share one bucket of 300, as they shared one of 60; none can choose its own.
  - Zero and negative limits are refused at startup. The office test needs more than 60 sign-ins and
    fails under the old policy.
- **PC-F297.**
  - `tellma_save` and the action tool's one non-destructive branch, which serves entity and API actions
    alike, refuse before `RunAsync`. Deletes and destructive actions refuse with `mismatch` and a fresh
    preview, as before. Those three are the only write tools.
  - The hash covers every argument that decides the write. Member order, spacing and the order of ids do
    not matter; a number written differently, or a default sent on one call and left out of the other,
    is refused, which is the safe side.
  - Another user's token answers the same `mismatch` as any other, naming neither its owner nor its call.
- **Attacker cases with no test:** a pushed request followed by an extra `resource` in the authorize
  query (the check runs on the restored request); an in-proc cookie refused by the security stamp; and
  R2-1's lapsed sign-in.
- **AGENTS.md.** New members have XML docs or TSDoc. I found no PC id, issue number, `plans/` or
  `docs/` reference in XML docs, messages or test names, and nothing that differs between Windows and
  Linux.

### Responses

- **R2-1: fixed in this commit, as ruled.**
  1. Redeeming a refresh token marks the session as seen (`TokenController`, once the renewal has
     passed its checks). No other path gained a call. The cookie and the renewal share
     `SessionActivity.MarkSeenAsync`, which logs a failed mark and goes on.
     - The throttle is in `TouchAsync`'s own statement: a row seen within the last minute is left
       alone, whichever client or instance asks. It therefore also covers the cookie's mark.
     - The statement updates only a row with no end, so it never revives a session. The existing test
       of that touched the row right after sign-in, which the throttle alone would now pass, so it
       sets the last activity back an hour first and compares it afterwards.
     - A renewal for an ended session is refused as before, by its revoked grant, before the mark.
  2. Deviation 5, Open risks and the engine's README now state the sign-out limit for every case where
     the browser no longer holds the cookie, in both hosting modes. Not fixed here.
  3. `SessionPruneJob`'s remarks, and its comment on the idle window, are corrected. They now also say
     what their reasoning rests on: `RefreshTokenIdle` (7 days by default) being shorter than the
     cookie's lifetime. Nothing validates that, so a deployment that raises it past 14 days could have
     a client renew under a session the sweep has ended.
  4. `SessionRenewalTests` (new), on a `FakeTimeProvider`:
     - a session renewed every five days for twenty days, with the browser's cookie refused by then,
       survives the real `SessionPruneJob`, which ends an idle session of the same user in the same
       run; "sign out everywhere" then sends its client a logout token with its `sid`;
     - a renewal after a sign-out is refused and leaves the row as it was;
     - a renewal let through between a sign-out's two writes leaves the session ended;
     - the mark is written at most once a minute;
     - a store that cannot take the mark is logged, and the client still gets its tokens.

     They run on the standalone host. The controller and registry are the same in-proc, and the renewals
     are sent without cookies, so the hosting mode does not change what they cover.
     Both halves were checked by removing them. Without the mark, the twenty-day test fails with no
     active session left, which confirms the finding, and the failed-mark test fails too. Without the
     ended-session condition, the renewal between the two writes and the registry's own test fail.
- **R2-2: fixed in this commit.** The comment says that nothing reads or writes the table and that the
  session registry does its work. No migration.
- **R2-3: done.** `tokens:check`, `docs:build`, `size:check` and `lint:test` were run; all four apply to
  the package. They are listed below, and the commit message lists the tests.

| Check after review 2's fixes | Result |
|---|---|
| Whole-solution build | succeeded, 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` on Tellma.Identity and its integration tests, output read | no findings |
| Tellma.Identity.Tests, unit filter, in full | 1399 of 1399 |
| Tellma.Identity.IntegrationTests: SessionRenewalTests, SessionPruneTests, RefreshTokenTests, EndedSessionCookieTests, SecurityStampRefreshTests, BackchannelLogoutTests, EndSessionTests, ConcurrentGrantTests, RevocationTests | 47 of 47 |
| Tellma.Core.AspNetCore.Tests: InProcIdentityTests | 30 of 30 |
| Client: `tokens:check`, `docs:build`, `size:check` | passed |
| Client: `lint:test` | 618 of 618 |
