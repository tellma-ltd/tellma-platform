# PC-FB48: Membership before tenant state, blob leases and MCP route limits

## Implementer notes

PC-FB48 is a fix batch of three items, done in this order: **PC-F307** (#116, #71 item 3), **PC-F308**
(#117, #71 item 5) and **PC-F309** (#117, #71 item 19). Base b8fbb6fba. No item was dropped. No client
file, migration or `docs/` file changed. ARCHITECTURE.md says nothing on these points and needed no
change.

### PC-F307: membership comes first

**The defect.** The rate limiter ran ahead of the tenant, and the guard gave the state's verdict before
it connected. A stranger could therefore read a tenant's state, load and schema, and take its permits.

**The order now.** Authenticate; the limits that need no tenant; timeout; CSRF; contract; bind the tenant;
then `TenantAccessGuard`: (1) the initializers, whose connect refuses a non-member, (2) the state's
verdict, (3) the permits partitioned by the tenant (`Limits/TenantPermits.cs`), (4) the assurance bar.
The web and API surfaces, blobs, the hub's negotiate and MCP all take this one path.

- **Two limiter stages.** `RatePolicyDefinition.Stage` says which. Only `tellma-user-across-tenants`,
  `tellma-anonymous`, `tellma-login` and `tellma-telemetry` run ahead of the tenant. The account's cap
  is now implied on every tenant endpoint, blobs, the hub and MCP included.
- **A cached connection does not vouch for a refusal.** A served request's first batch verifies the
  membership. A refused request sends no batch, so the guard asks `IMembershipVerifier` first. A state's
  verdict always costs one round trip. A refused permit or a missed bar accepts a verification at most
  `FastDenyWindow` (5 s) old. **A warm, served request pays nothing** (`MembershipGuardTests`, `A_warm_request_…`).
- **The connect only verifies.** It stamps no activity and flips no invitation; the first business batch
  does (0014 §7.8). So a refused request leaves no trace on the user's row, and neither does an endpoint that
  sends only raw `ITenantDatabase` batches. A search of `src/` for `CreateBatch` found system, job and
  provisioning work, cache loads and side writes, no user read. Acme's read probe was one, so
  TenantStateTests `A_read_on_a_read_only_tenant_stamps_…` failed; the probe now reads through
  `IGuardedBatchRunner`, as a service does, and the assertion is unchanged.
- **MCP integration tests changed with the rule.** Two EndpointTests cases expected a non-member's
  `initialize` to succeed with no tenant named. They now expect the 404 of a missing tenant, and the
  service-account case uses a member. The deactivation case expects the same 404 after the first refusal.
- **`tenant-schema-behind`** is told to active members only. The executor refuses a database of an unknown
  schema before the prologue runs, so the guard then reads `core.Users` alone, on two columns every version has.
- **A membership nobody could verify** (timeout, pool, retries spent) is a 503 only for a caller who
  already knows the tenant: a cached connection, or an active row in their own tenant list. Anyone else
  gets the 404, and it is logged.
- **The checks have a bound of their own** (`MembershipCheckGate`), since no tenant permit holds them back.
- **A queue wait stops the request's timeout** (`RequestClock`). The permits are now taken inside the
  timeout, so a queued report or image would otherwise lose its time to the wait.

**What an outsider could learn or exhaust**

| Attempt by a stranger | Before | Now | Test |
|---|---|---|---|
| Ask a suspended, read-only or frozen tenant | 403 naming the state | The 404 of a missing tenant | TenantVerdictTests `A_stranger_and_a_member_since_deactivated_…`; MembershipGuardTests `A_stranger_and_a_deactivated_user_…` (real SQL) |
| Ask a tenant at its cap | 429 | 404 | RateLimitingTests `A_tenant_at_its_cap_…` |
| Hold the tenant's permits, or fill its blob queue | Yes | None taken | The same test |
| Ask a tenant whose schema is behind | 503 `tenant-schema-behind` | 404 | `A_schema_behind_the_application_…` (unit and real SQL) |
| Ask a tenant whose database is slow or down | 500 or 503 | 404 | MembershipGuardTests `A_database_out_of_reach_…` |
| Send MCP any request at all, a foreign origin or a malformed body included | 200, 400, 403 or 406, so the tenant exists | HTTP 404 | Mcp EndpointTests `A_stranger_is_answered_whatever_the_request_…` |
| Cause writes | None for a stranger; a refused member was stamped | None for either | UserConnectionTests `A_connect_alone_stamps_nothing_…` |
| Flood connects | No bound per tenant beyond the shared pool | 16 checks per tenant at once, 10 s each, and 1,200 requests a minute across tenants | MembershipCheckGateTests |

A user deactivated behind a warm cache entry is a stranger in each of these rows, except that an MCP tool call
tells them so in an `isError` result with status 404, not by the HTTP status (see R1-1 for what is left).

### PC-F308: a user's own share of the blob reads

`tellma-blobs` now brings an implied `tellma-blobs-user`, partitioned by tenant and user and taken first
(`ConcurrentBlobReadsPerUser` 8, `BlobReadQueuePerUser` 256). Both permits are held until the bytes are
sent or the transfer's deadline ends. A read that waits its user's turn holds no place of the tenant's, so
one user's stalled downloads hold at most 8 of the 32. Startup refuses a user cap above the tenant's.
Tests: RatePolicyRouterTests (the four `…blob…` cases) and BlobEndpointTests (a page of 100 images, and a
stalled reader).

### PC-F309: a tool call takes the limits of its work

- `Limits/ActionRatePolicies.cs` now says which policies an action is under. The web projection and
  `tellma_action` both read it, a coded report and its custom export included.
- `RatePolicyRouter.AcquireForToolCallAsync` runs the action's policy, then `tellma-user`, then
  `tellma-tenant`, over the partitions the web requests use. The lane is always the interactive one.
- `McpToolCallFilter` takes the user's and the tenant's permits for every tool but `tellma_action`, a
  distribution's included. `ActionTool` takes the whole chain itself, once it knows the action.
- `ActionTool` takes them **before** it checks a confirmation, so a refused call leaves the user's token
  unspent.
- A refusal goes through the guard (`ITenantAccessGuard.TakePermitsAsync`), so it too is told to a verified
  member only. It reaches the agent as `isError` `rate-limited` with `retryAfterSeconds`, counted and logged
  as an HTTP refusal is.
- The leases are released when the request ends. One granted after that is released at once, whether or not the
  request had held any (R1-5).
- `tellma-mcp` is still charged once, at the door.

Tests: ToolLimitTests (export, import and a coded report shared with HTTP in both directions, the tenant's
cap under mixed traffic, each rate charged once, release on failure, on a client that left and on the
timeout, the unspent confirmation) and RatePolicyRouterTests `A_tool_call_waiting_…`.

### Deviations

1. **`BlobReadQueuePerUser` is 256.** 0016 §1.3 and §8.2 name the option and give no default. It must hold a
   whole cold grid, about a hundred images, and need not pass the tenant's own queue.
2. **Two new options**, `Tellma:Access:MembershipCheckTimeout` (10 s) and
   `ConcurrentMembershipChecksPerTenant` (16). No spec names them. 0011 §4.3 or 0014's options should.
3. **A queue wait stops the timeout** on the web surfaces. 0016 §8.3 does not say whether it counts.
4. **A tool call's queue wait counts towards its 60 s**, unlike a web request's. 0016 §11.4 says "60 s per call".
5. **An unverifiable membership answers 404** to a caller nothing says knows the tenant. The specs give the
   503 without saying to whom.

### Spec sentences to change

- **0011 §3.3:** "One verdict is not a state: `503 tenant-schema-behind`, raised by spec 0012's executor at
  the head of every round trip against a database whose recorded schema fingerprints do not include the
  running model's (spec 0012 §4.3), so a database the migrator has not yet reached — or one two migrations
  ahead — is refused before any statement runs, whatever the snapshot says." Add: the guard tells it to an
  active member only, whom it finds by reading `core.Users` alone; anyone else gets `404 tenant-not-found`.
- **0012 §4.3:** "A database the migrator has not yet brought to this model refuses every request with
  `503 tenant-schema-behind` (spec 0011's `TenantUnavailableException`, `Retry-After: 30`) rather than serving
  a reader that may select a missing column". Change "refuses every request with" to "refuses every batch
  with", and add that a request by a caller who is no active member answers 404 (0016 §5.5). The one
  exception to the guard on every round trip is that membership read.
- **0011 §4.6:** "With code `tenant-schema-behind` (`State = null`, `RetryAfter` 30 s) it is raised by spec
  0012's executor when the tenant database's recorded schema fingerprints do not include the running
  model's (spec 0012 §4.3)." Add the same rule.

### Open risks

- **A whole SQL outage.** A member whose connect is not cached, while the catalog is also down, gets 404
  and not 503. The client clears its local copy of a tenant that answers 404 (0024 §11). This is the price
  of telling a stranger nothing. For the orchestrator or Ahmad to accept or change.
- **Response times still differ.** A tenant that exists costs a round trip and a missing one does not. The
  answers are the same; the ruling asks for that, and I added no padding.
- **A user deactivated on another instance**, with a warm entry here, takes permits on their first request
  until its prologue refuses it.
- **A locked tenant** costs one round trip per refused request, bounded by the account's cap and the gate.
- **A cold request whose only batch is a due prologue** now costs one more round trip. The warm path is unchanged.
- **A rate-refused MCP `initialize` or `tools/list`** is still answered, without the tenant's name. Only a
  tool call can carry the refusal.
- **`RequestTimeout` set below `MembershipCheckTimeout`** answers 504 before the gate gives up.

### Checks run

These are the first round's; the fix round's follow the responses.

| Check | Result |
|---|---|
| Tellma.Core.Abstractions.Tests, whole unit filter | 1078 passed. Run on item 1's code; the project was not changed after |
| Tellma.Core.Tests, whole unit filter | 7735 passed, 2 skipped, 1 failed: MembershipCheckGateTests `A_check_that_outlasts_…`, a race in the test. Fixed; that class then passed three times. The whole project was not run again |
| Tellma.Core.AspNetCore.Tests, whole unit filter | 1193 passed |
| Tellma.Core.Mcp.Tests, whole unit filter | 114 passed |
| Tellma.Defaults.Azure.Tests, unit | 23 passed |
| Tellma.Core.IntegrationTests, MembershipGuardTests and UserConnectionTests | 37 passed, three times |
| Tellma.Core.AspNetCore.IntegrationTests, TenantStateTests, AccessTests, ActivityTests, RoundTripBudgetTests, DrainTests | 13 passed |
| Tellma.Core.Mcp.IntegrationTests, EndpointTests, Safety, ToolTests | 29 passed |
| Acme IntegrationTests, TenantStateTests, RealtimeHubTests, LimitsTests | 14 passed |
| Tellma.slnx build; `dotnet format --verify-no-changes` | Build succeeded, 0 warnings; no change needed, after two import orderings in test files were fixed |

**Two of this batch's own tests were wrong and are fixed.** The gate test let one check's timeout free the
place the other then took. MembershipGuardTests `A_database_out_of_reach_…` held a data lock, which blocks no
reader under read-committed snapshot, so it had passed only because the first call was slow. It now holds a
schema lock, and both callers are members, so an unblocked check would fail it.

**Not run:** the full integration suites, e2e, and the client checks (no client file changed).

### What reviewers should examine hardest

1. `TenantAccessGuard.EnsureMayLearnAsync` and every path that throws before it: does any other answer reach a stranger?
2. `RequestClock` and `TimeoutAbortMiddleware`: the restarted timer, the replaced aborted token, and `DataCancellation`.
3. `TenantPermits`: a lease taken while its request ends.
4. That no warm, served request gained a round trip.

## Review 1

Commits b8fbb6fba..193d65653, by reading only: no build and no test was run. 0 blocking, 2 major, 4 minor.

### Findings

**R1-1 (major): some MCP answers still tell a stranger that a tenant exists.**
`src/core/Tellma.Core.Mcp/Hosting/McpSurfaceSource.cs:88-100`

- **What happens.** The door (`McpRequestAccess.EnsureAsync`) runs only when the SDK configures its session
  options (`McpServerIdentity.ConfigureAsync`). The origin check wraps the endpoint delegate, so it runs after
  `TenantMiddleware` has answered 404 for a missing tenant and before the door has looked at the membership.
- **Scenario.** A signed-in user holds a token for `{PublicOrigin}/7/mcp`, is no member of tenant 7, and posts
  with `Origin: https://evil.example`. An existing tenant, suspended or not, answers 403 `forbidden`. A missing
  one answers 404 `tenant-not-found`.
- **Probably the same for what the SDK refuses first**: a POST whose `Accept` lacks the two types (406), a
  malformed JSON-RPC body (400), an unsupported protocol version. That order is from my knowledge of the SDK's
  handler. Only a run settles it; the origin case is plain from the code.
- **Side effect.** The same requests are never charged `tellma-mcp`, which the limiter used to charge every POST.
  Only the cap across tenants holds them.
- **Against.** The ruling of #116; 0016 §5.5; the README's step 4 ("for every request"); the remarks of
  `McpRequestAccess`. The README also lists the origin (2) ahead of the tenant (3), which is not the code's order.
- **No test sees it.** `A_stranger_is_answered_for_every_request_…` sends well-formed bodies with no `Origin`,
  and the integration test's foreign origin comes from a member.
- **Fix.** Run the door at the head of the wrapped delegate, ahead of the origin check and the SDK. It is decided
  once per request, so the SDK's later call costs nothing. Keep a member's refusal as it is today. Extend the
  stranger test with a foreign `Origin`, a bad `Accept` and a malformed body, each compared with tenant 99.
  Correct the README's order.

**R1-2 (major): the MCP write tools tell the tenant's state to a user deactivated behind a warm cache.**
`src/core/Tellma.Core.Mcp/Tools/WriteGates.cs:116-131`, called from `ActionTool.cs:84`, `SaveTool.cs:56` and
`DeleteTool.cs:58`

- **What happens.** The door asks the guard with `IsMutation: false`, so a read-only or frozen tenant passes with no
  `ConfirmAsync`. `EnsureTenantWritable` then throws `tenant-read-only` or `tenant-frozen` before any batch has run,
  on the word of the cached connection alone.
- **Scenario.** A user is deactivated on another instance, or directly in the database, while this one holds their
  connection. They call `tellma_save` on a frozen tenant and are told `tenant-frozen`. The same user's web save
  answers 404, because there the guard confirms the membership first.
- **Against.** 0016 §5.5 ("Every verdict but 404 … is answered to an active member only"), and the notes' "A user
  deactivated behind a warm cache entry is a stranger in each of these rows".
- **No test covers it.** The integration deactivation test uses a live tenant, and its save comes after a read has
  already dropped the connection.
- **Fix.** Confirm the membership (`acceptRecent: false`) before the gate throws, through the guard as
  `TakePermitsAsync` does, so the failure rules and the metric are shared. Test the three tools on a read-only
  and a frozen tenant with a warm connection and a deactivated user, expecting 404.

**R1-3 (minor): `initialize` gives a deactivated user the tenant's name and category from the cache.**
`src/core/Tellma.Core.Mcp/Hosting/McpServerIdentity.cs:53-68`

- **What happens.** On an active tenant with a warm connection the door admits without a round trip, and
  `initialize` and `tools/list` send no batch that would verify the membership later. They answer 200, with the
  tenant's name and category in the server's title and instructions, until the entry expires or another request
  drops it. The README's step 4 promises the 404 "for every request, the tools' list included".
- **Weight.** Minor: this person was a member and knew the name. A rename, or a change of category, is all they learn.
- **Fix.** Before the identity names the tenant, confirm the membership with `acceptRecent: true`, as the hub's door
  verifies it with a prologue. That adds a round trip to a warm handshake, so either do it or correct the README and
  the notes to say that the first call that reads data refuses.

**R1-4 (minor): `tellma-test-notifications` on an endpoint without a tenant is silently never enforced.**
`src/core/Tellma.Core.AspNetCore/Limits/RatePolicies.cs:61-63` and `:241`

- **What happens.** The policy's partition is the caller, so `NeedsTenant` is false and the audit accepts it on a
  tenantless route. Its stage is now `InTenant`, which only the access guard runs. The limiter used to enforce it there.
- **Scenario.** A distribution maps a platform endpoint that sends a test message and names the policy. Startup passes,
  and the hourly limit on real sends never applies. Nothing in the repository does this today; the one use is a
  tenant's route (`UserService.Notifications.cs:58`).
- **Fix.** Have the audit refuse any policy whose `Stage` is `InTenant` on a route that names no tenant, with a test.

**R1-5 (minor, hardening): a tool call that first asks for its holder after the request ended leaks its permits.**
`src/core/Tellma.Core.AspNetCore/Limits/TenantPermits.cs:109-131`

- **What happens.** `Release` removes the holder from `http.Items`. A later `HeldBy` makes a new one, which nobody
  disposes, so a lease granted into it holds the tenant's concurrency permit until the process ends. The notes' "One
  granted after that is released at once" is true only when the holder was fetched before `Release`.
- **How likely.** Low. The call's token is normally cancelled by then, and a cancelled acquire grants nothing. The
  safety therefore rests on the SDK cancelling every abandoned call before the middleware's `finally`, which no test
  pins. The cost of being wrong is a permit lost for good.
- **Fix.** Leave the released holder in `Items`, so a late `Add` finds it released. Test: `Release`, then
  `TakeForToolCallAsync` with a live token; expect the cancellation and a free permit.

**R1-6 (minor, test): the timeout test cannot tell a call that waited from one refused at once.**
`test/core/Tellma.Core.Mcp.Tests/Hosting/ToolLimitTests.cs:218`

- **What happens.** The queued half of `A_call_its_timeout_ends_…` asserts only that the call did not succeed. A
  `rate-limited` refusal satisfies that too, so the test would pass if a tool call never queued, or if the wait
  stopped counting towards the call's timeout and ended some other way.
- **Fix.** Assert that the answer is not `rate-limited`, and that the call was still pending while the web report held
  the permit.

**Examined, no finding**

- **Permits.** Every path takes them in one order: the route's policy, the user's, the tenant's; for blobs the user's,
  then the tenant's. No request holds the tenant's while it waits for a user's, so I see no deadlock. A refusal or
  cancellation later in a chain releases what was taken before it. `TenantMiddleware`'s `finally` releases the rest on
  failure, abort, timeout and a missed bar. `tellma-mcp` is charged once, and tool calls use the web requests' partitions.
- **Clock.** `RequestClock` restarts before the endpoint binds its token, `DataCancellation` follows it, and `Dispose`
  puts back the feature and the token.
- **Membership read.** `IsActiveMemberAsync` counts `core.Users` rows by a typed `[Subject]` parameter and
  `[IsActive] = 1`, on the scope's own tenant connection (`ITenantConnectionProvider`), which takes no tenant id from
  its caller.
- **`EnsureMayLearnAsync`.** Inside the guard, every failure of an initializer or a confirmation passes through it.
  R1-1 is what is answered before the guard, and R1-2 and R1-3 what is answered after it.
- **Round trips.** A warm, served request gained none.
- **Changed tests.** Those in RatePolicyRouterTests, TenantAccessGuardTests, GuardedBatchRunnerTests,
  UserConnectionTests, TenantStateTests, RateLimitingTests, BlobEndpointTests, WebApiProjectionTests and the MCP
  EndpointTests still test their rules, in the new order.
- **Public text.** No PC id, `plans/` path or `docs/` name in the code comments, messages or test names I read.

**Suites the change touches that were not run**

CI skipped every job on 193d65653 (run 51032708343), as ci.yml does for a push without the integrate marker. The
implementer's local runs are therefore the only evidence until integration. When CI does run, read these with care:

- **The rest of Tellma.Core.IntegrationTests.** The connect no longer stamps activity or flips an invitation, so any
  suite that connects and then reads the user's row is affected. Only two classes ran.
- **The rest of Tellma.Core.AspNetCore.IntegrationTests, Tellma.Core.Mcp.IntegrationTests and the Acme integration
  tests**: blobs, reports, export and import, notifications.
- **Every e2e suite.** The client's 404, 429 and 503 handling now meets the new order.
- **Tellma.Core.Tests as a whole**, not run again after the fix to MembershipCheckGateTests, and
  **Tellma.Core.Abstractions.Tests**, run on item 1's code only.

### Responses

**R1-1: fixed.** The door now runs at the head of the wrapped delegate, ahead of the origin check and the SDK.

- **What the SDK did before the fix, by running it.** One table-driven test sends 17 kinds of request as a stranger
  to tenant 99 and to real tenants (EndpointTests `A_stranger_is_answered_whatever_the_request_…`). On the unfixed
  code nine failed. Tenant 99 answered 404 to each, and tenant 1 answered:

  | Request | Tenant 1, before |
  |---|---|
  | A foreign `Origin` | 403 |
  | An `Accept` with one of the two types | 406 |
  | A malformed body; an empty one; a body that is no message | 400 |
  | An unknown protocol revision; a revision without its method header; a method its revision removed | 400 |
  | An `Mcp-Session-Id` | 400 |

- **Now** the status, the media type and the body (less `instance`) are the same for tenant 99 and for an active, a
  read-only, a frozen and a suspended tenant. A `GET` and another media type are refused by the routes, before any
  tenant, and were already the same.
- **A member's refusals are unchanged** (403, 406, 400). The same test pins them.
- **`tellma-mcp` is charged for every POST again.**
- **The README's order is corrected.**
- **What is left.** A `tools/call` that the SDK itself refuses (a bad `Accept`, a missing header) is answered on the
  cached connection. A user deactivated elsewhere therefore gets that 406 or 400, not the 404, while their entry is
  warm. The answer is the same for every tenant and carries nothing of this one. Closing it costs every tool call a
  round trip, so I left it. A stranger never sees it.

**R1-2: fixed, for every tool answer and not only the write gates.** The rule now sits in `McpToolCallFilter`: no
call is answered before the membership is confirmed, through a new `ITenantAccessGuard.ConfirmMembershipAsync` that
shares the guard's failure rules and metric. It sends nothing when a batch of the call already verified the caller.

- **Other answers from the cached connection alone**, found while looking and fixed by the same rule: the
  `agent-read-only`, `sensitive-operation` and argument refusals, a service account's `individual-required`, a form
  put to the user, an unknown tool, and `tellma_describe`, which runs no batch at all.
- **A distribution's own tool and a mutating API action are confirmed before they run.** They may commit through
  batches that verify nobody, and a check that fails afterwards must not hide a commit.
- **A commit is never hidden behind a check.** A save, delete or action that committed is answered as it stands, even
  when the commit was only proven by the probe after a lost connection, and so is a result known to be lost
  (WriteFlowTests).
- **The tenant's name.** On the 2026-07-28 revision the SDK writes the server's title, with the tenant's name, into
  every result, a refusal included. A tool call's result now names the tenant only once the call has confirmed the
  membership.
- **Tests.** WriteGateTests `A_call_without_a_batch_…`: save, delete and action on a read-only and a frozen tenant,
  the other refusals, describe and a distribution's tool, each for an active member and then the same member
  deactivated. The integration EndpointTests repeat describe and a refused save on real SQL.
- **The web surface, not changed.** `access/check` on the caller's own access answers from the cached set with no round
  trip, as its contract says. `queryex/discover` accepts a check within the fast-deny window. `client/sync` and the
  settings' `client`, `entity-tags` and `details` run a guarded batch. I read those; for the users', reports',
  dashboards', inbox, assignment and support actions I only searched for a batch or pipeline call and found one in each
  file. An argument error (400) on the web is still answered on the cached connection, and names nothing of the tenant.

**R1-3: fixed as ruled.** Every MCP request other than a tool call confirms the membership (`acceptRecent: false`)
before it is answered, so a deactivated user's handshake and tools' list are HTTP 404. A cold connect already is that
check and pays nothing more. To tell a tool call from the rest before the SDK parses the body, `McpMessages` reads the
method from its first 4 KB; anything in doubt is confirmed. If the check cannot be made, the handshake answers without
the tenant's name, as for any member the door refuses. Tests: the table above, `A_membership_that_cannot_be_checked_…`,
McpMessagesTests, and the integration EndpointTests on real SQL.

**R1-4: fixed as suggested.** Test: RatePolicyRouterTests `The_audit_refuses_a_policy_only_the_tenant_s_guard_…`.

**R1-5: fixed as suggested.** `Release` leaves a released holder even where the request held no permit, since a call may
first ask for one after the end. Test: RatePolicyRouterTests `A_tool_call_that_outlives_its_request_…`, both ways.

**R1-6: fixed.** The test now asserts that the queued call was not `rate-limited`, that it lasted its whole three-second
timeout, and that the web report still held the permit when it ended.

**New cost.** One round trip for each of these on a warm connection: a handshake, a tools' list, a notification, a
describe, a refused call, a distribution's tool and a mutating API action. A platform tool that reads or writes rows
gains none. A call that fails because the database is down tries the membership once more before it answers.

**The merge with PC-FB47.** One conflict, in the Core.AspNetCore README; both texts are kept. The write-back still
goes through the guarded runner, so its batch verifies the caller again. It passes for an active caller, also once the
request is cancelled (PC-FB47's own cases), and is refused with nothing written for a caller deactivated while the
identity server answered (new: UserIdentityActionTests `A_caller_deactivated_while_…`).

**Checks run in the fix round**

| Check | Before the merge of PC-FB47 | On the merged tree |
|---|---|---|
| Tellma.Core.IntegrationTests | Whole: 1344 passed, 39 skipped, 1 failed | Users, Access, Tenancy and Outbox: 259 passed, then the new case |
| Tellma.Core.AspNetCore.IntegrationTests, whole | 51 passed | 51 passed |
| Tellma.Core.Mcp.IntegrationTests, whole | 33 passed | 33 passed |
| Acme IntegrationTests, whole | 61 passed | Not run |
| Tellma.Core.Tests | Whole: 7737 passed, 2 skipped | Users, Access, Tenancy, Crud.Writes, Data, Jobs and Outbox: 2283 passed |
| Tellma.Core.AspNetCore.Tests, whole | 1201 passed | Not run |
| Tellma.Core.Mcp.Tests, whole | 159 passed | 161 passed |
| Tellma.Core.Abstractions.Tests, whole | 1078 passed | 1079 passed |
| Tellma.slnx build; `dotnet format --verify-no-changes` | Build succeeded, 0 warnings | Build succeeded, 0 warnings; exit 0 |

The one failure is DataQueryTests `Two_pages_of_one_query_share_one_plan`, a known flake: its scan of the server's plan
cache timed out while three suites ran. It passed alone on the merged tree. **Not run:** e2e, and the client checks (this
batch changes no client file; PC-FB47 and PC-HT03 bring theirs in with the merge).

### After the fixes

Checked at 9e4841c47 by reading only: commits b89d9f7d3 and 9e4841c47, and the conflicts of the merges 0802c7073
(ProblemMapper's usings) and d2203196c (the Core.AspNetCore README). Both resolutions keep both sides.
0 blocking, 0 major, 1 minor. **Safe to land** once CI run 51050528865 is green; it was still running when I looked.

R1-1 to R1-6 are fixed, and each has a test that would fail without its fix.

**R1-7 (minor): a write whose commit is unknown can still be answered as if the tenant did not exist.**
`src/core/Tellma.Core.Mcp/Hosting/McpToolCallFilter.cs:155-168`

- **What happens.** `ConfirmedAsync` exempts `CommittedResultLostException` and `PartialFailureException`. It does not
  exempt a write that lost its connection where nothing could tell whether it committed: a
  `DependencyUnavailableException` over a `DataAccessAmbiguousException` whose verdict is `Unknown`.
- **Scenario.** A confirmed delete of a stack with no delete validator, or a built-in action such as activate, sends one
  round trip, the persist itself. The server commits and the response is lost, so no prologue was read and the
  membership still counts as unverified. The filter then checks it. If the caller was deactivated in between, they get
  404 `tenant-not-found`, which reads as a refusal, in place of the 503 that sends them to look at the record.
- **How likely.** Very low: a lost connection and a deactivation within moments of each other. A save ran its validation
  round first, so it is already verified. If the check itself fails, the answer is the same 503. Nothing is lost or
  written twice.
- **Fix.** Return the answer unchanged when its causes hold a `DataAccessAmbiguousException` that is not `NotCommitted`,
  as `UserService.CommitUnknown` already tests. Add the case to WriteFlowTests or the filter's tests. It can follow in
  a later batch.

**The four points asked**

- **The front door ahead of the origin check and the SDK: no defect found.**
  - *A member's answers.* The same 17 requests are pinned for a member. When the membership cannot be checked, the
    handshake answers without the tenant's name, as documented.
  - *The body.* It is buffered once in memory, under the endpoint's own limit, never on disk, and rewound even when the
    read fails, so the SDK reads it from the start. The cost is a second copy in memory, at most 8 MB by default.
  - *The response* is not wrapped, so streaming is untouched.
  - *A foreign origin.* The policy authenticates the bearer scheme alone, so a cross-site request that carries only
    cookies is 401 before the door, and causes no connect. One with a valid token now costs a connect or a check, and
    is charged `tellma-mcp`; the same token without an `Origin` could already cause both.
- **No write refused after its commit, R1-7 apart.** A committed save, delete or mutating entity action marks the caller
  confirmed before anything else can run, a commit proven by the probe included. A mutating API action and a
  distribution's tool are confirmed before they run, so no check follows them. The web surface checks nothing after its
  handler.
- **The write-back under the guard is right, against the owner's words.**
  - #71 item 8a says an operation *may* finish under its original permissions, and that a change *need not* interrupt
    it. That permits finishing and does not promise it, and it speaks of permissions, not of membership.
  - #72 item 18, which rules on this write-back, says to keep "authorization and transaction checks".
  - 0014's persist re-check voids the write of a caller deactivated since the prologue. The fix round adds a test of
    that behaviour and does not change it.
  - What is left behind: people were invited and the tenant does not record it. No membership results, and another
    administrator can invite them again, which repairs the row and may repeat the mail. Nothing logs that this happened;
    a warning with the number of answered users would help support. I do not count that as a finding.
- **A plain warm web read still pays nothing.** The fixes touch neither `TenantAccessFilter` nor the connector. The new
  `ConfirmMembershipAsync` is called only from the MCP project. Every tenant request now allocates one small permit
  holder at its end.

**For reading CI:** Tellma.Core.AspNetCore.Tests and the Acme integration tests were not run on the merged tree, and
Tellma.Core.Tests and Tellma.Core.IntegrationTests only in part. No e2e suite has run on this batch at all.
