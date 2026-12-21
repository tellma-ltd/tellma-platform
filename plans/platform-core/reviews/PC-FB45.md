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

ARCHITECTURE.md's Identity section now states items 1 and 2; the READMEs state all four.

### Open risks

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
hang. The suite is only slow on this loaded machine: the run above took 40 minutes. The Acme e2e
suite was not run locally, so CI is the first to run session-sign-out.spec.ts with the new cookie
name and the host's new rate setting.

## Review 1

### Findings

### Responses
