# PC-FB51: Service clients and retired origins

## Implementer notes

PC-FB51 is a fix batch of two items, done in this order, one local commit each: **PC-F319** (#121) and
**PC-F320** (#65). Base c2804a81c. No item was dropped. No `docs/` file changed, no store schema changed, so no
migration was regenerated, and no client file changed.

### PC-F319: the identity server enforces who owns a service client

**The defect.** An account recorded the origin of the distribution that created it and nothing else. Any tenant of
a distribution could read or delete another tenant's client by its id, and a copied database (which keeps the
client ids of its original) would have deleted the original's client on the first rotation or deactivation.

**The rule now.**

- `POST service-accounts` requires `tenantId`, and the account records it (`tellma:tenant_id`).
- `GET` and `DELETE service-accounts/{clientId}` take `?tenantId=`. An account is found only when the caller's
  origin and the tenant both match its record.
- A mismatch answers the `404` of an unknown id, body included, and changes nothing. The operator gets a Warning
  and a `ServiceAccountRefused` audit row naming the operation, the caller and both owners.
- The control plane still reaches every account and may leave the tenant out. If it names one, it must match.
- An account that records no tenant is reachable by the control plane alone. Every start logs a Warning naming it.
- While the caller's origin is off the distribution-origin list (its move or registration is not finished), a create
  and a call that does not find its account answer `503`, with a Warning. Core reports that as unavailable.
- `UserService` passes the tenant its scope is bound to (`IIdentityServerClient` takes it first). No request can
  name it.

**Tests.** `ServiceAccountApiTests`: same tenant, another tenant, another distribution with the same tenant id, no
tenant, an untagged account, the control plane, the audit rows, the start's Warning. `UserCredentialsTests`,
`UserEffectsTests`, `UserIdentityActionTests` and the `IdentityServerClient*` tests now also pin the tenant.
Acme end to end (`UserIdentityTests`): two sandbox accounts hold the live client's id; a rotation of one and a
deactivation of the other leave the live client working, and the live tenant then deletes it.

Seen failing: the tenant not compared (2 of 7 API tests, and the Acme test, where the live client was gone); the
distribution not compared, with untagged accounts not named at start (3 of 7); the wrong tenant passed by
`UserService` (10 of the 18 tests of `UserCredentialsTests` and `UserEffectsTests`).

**How it could still be bypassed, and why not.**

- *By guessing.* A client id has 128 random bits, and the answer for another's id equals the answer for none. One
  difference is left: a mismatch writes an audit row and so takes longer. A caller that measures it must already
  hold the id, and learns only that it exists.
- *By leaving the tenant out.* That is `400` before anything is looked up, and `0` or less is refused.
- *By claiming the control plane's authority.* It is read from the validated token: scope, audience and machine kind.
- *By naming another tenant.* This works for a distribution's own backend: one service client speaks for all its
  tenants, so the tenant id is its word. The check stops clones and defects, not a distribution backend whose
  secret is stolen. That matches the ruling, and the README says so. Inside the backend the id comes from the
  bound tenant.
- *By two distributions on one origin.* Ownership by distribution is the origin, so they are not told apart, and equal tenant
  ids there would match. This is the shared-origin case that specs already treat as one place.

### PC-F320: a retired origin's grants are spent

**The defect.** When a distribution moved, new grants for the old origin stopped, but refresh tokens granted before
kept renewing for it, and a code issued before could still be redeemed.

**The rule now.**

- `OriginRetirements`: the `tellma_api` scope records `tellma:retired_origins`, origin to retirement number, in the
  write that takes the origin off its list. Numbers count over all origins. Entries are never removed.
- Every interactive grant carries the last number it was made after (`tellma_origin_sequence`, a claim without a
  destination, so in no access or identity token). Refresh tokens inherit it. A device code carries the number of
  its request, and an approval that comes after the retirement is refused on the page.
- The token endpoint refuses a code, device code or refresh token with `invalid_grant` when one of its resources
  belongs to an origin that is out of use, or was retired after the grant. It does so before it looks at the
  requested resource, logs it and audits it as `RetiredGrantRefused`. Nothing is ever moved to the new origin.
- Remembered consent for the origin lapses with it: the authorization keeps the number too
  (`tellma:resources_sequence`).
- The order of a move: the old origin is retired, its service accounts move, the `-svc` client is rewritten, accounts
  that appeared meanwhile move, and the BFF client is rewritten last. A convergence that fails anywhere before that
  finishes all of it on its next run. Before this batch the clients came first, and such a failure lost the retirement
  for good.
- An origin another distribution carries is kept, with its grants. It is asked again after the move, so two
  distributions that leave at once do retire it. If one registers at the origin while it is being retired, the origin
  is put back, with a Warning; grants older than the retirement stay spent.

**Tests.** `MovedOriginTests` (end to end, SQL Server): refresh tokens for the origin and for a tenant under it,
with no resource and with four others; the BFF's own; a rotated one; the user's grant for another distribution on the same
authorization; a code, an approved and a waiting device code; the origin used again, with two refreshes of a grant
made since, by code and by device; a shared origin until the last one leaves; the claim in no token; the audit rows.
`DocumentClientTests`: a request pushed before the move. `ConsentTests`: consent asked again.
Unit: `OriginRetirementsTests`, `ResourceGrantHandlersTests`, `AuthorizationResourcesTests` and
`DistributionSeedTests` (each retirement recorded once, a move that fails at each of four writes, two leaving at once,
an account that appears during a move, a distribution that registers during one).

Seen failing: each rule was taken out in turn.

| Rule taken out | Failures |
|---|---|
| The check at the token endpoint | 6 unit tests, and 4 of the 5 end-to-end tests |
| The comparison of the numbers | 6 |
| The refusal of an origin that is out of use | 2 |
| The device request's own number | 1 end to end |
| Consent lapsing | 1 unit, 1 end to end |
| Retiring before the clients are rewritten | 3 of the 4 failed writes |
| Asking again after the move | 1 |
| A retirement recorded once | 2 |
| The second pass over the service accounts | 2 (the account inserted before the `-svc` rewrite) |
| The BFF client rewritten last | 1 (that account, when its move fails), and 1 whose set-up assumes the order |
| Withdrawing an account created while the origin is off the list | 1 unit |
| `503` instead of `404` for an account not found then | 1 unit, 1 end to end |
| Putting the origin back | 1 |
| The claim dropped from refreshed tokens alone | 2 end to end (the second refresh of each grant) |
| The origin leaving the list | 1 end to end (the pushed request) |

The end-to-end `503` test was run with both service-account rules out at once and stopped at the delete.

**How it could still be bypassed, and why not.**

- *An exchange in flight.* A grant made from a reading before the retirement carries the lower number, so it is
  refused whenever it is redeemed. A refresh in flight can yield one more access token; its rotated refresh token
  keeps the old number.
- *A request that names the new origin, or none.* The grant's own resources decide first.
- *Moving away and back.* Entries stay, so only grants with a later number pass.
- *Forging or dropping the claim.* It is inside the encrypted token. A missing or malformed number counts as the
  oldest. A malformed record on the scope is an error, not "nothing retired".
- *Other grants.* Client credentials and token exchange keep no stored grant. They are checked against the client's
  present permissions. The service accounts move with the distribution, those that appear during the move included, and
  one whose creation outlasts the move is withdrawn before anyone learns its secret (see R1-1).
- *What stays by ruling.* Access tokens issued before live out their ten minutes. An origin another distribution
  carries keeps every grant for it, those of users of the distribution that left included.
- *What an operator can undo.* Deleting the `tellma_api` scope's row in the database deletes the record.

### Deviations

1. **PC-F319 contract.** `tenantId` is a body member on `POST` and a query parameter on `GET` and `DELETE`; the
   response of `GET` gains `tenantId`. A distribution that leaves it out gets `400`, not `404`. The control plane may leave it out, and one it names must
   match. The specs say only that all three carry it.
2. **PC-F319, refused reads** are logged and audited like refused deletes. The ruling asks for deletes.
3. **PC-F320, refused at redemption.** The ruling says "revoke". The token rows are not marked revoked: the check at
   the token endpoint gives the same answer, covers exchanges in flight and needs no sweep of all tokens. Introspection by
   a refresh token's own client may still call it active.
4. **PC-F320, where the number is taken.** 0010 §A.2 says the check runs at the token endpoint alone, and it does.
   The authorization and device endpoints also read the record, to stamp the grant and to refuse at once one that could never be redeemed
   (`invalid_target`). None of these is a distribution API request.
5. **PC-F320, remembered consent** lapses too. The ruling asks for "fresh authorization"; a silent one from an old
   consent would not be that.
6. **PC-F320, order.** Retirement comes first in a move, and the BFF client last. In between, sign-ins to that
   distribution fail for moments, and after a failed move until it is run again.
7. **PC-F319, API version.** A new required member is a breaking change by the management API's own rule. It ships inside version 1,
   since nothing is deployed and spec 0003 §11.4 states it for that version.
8. **Names**: the properties, the claim, `ServiceAccountRefused`, `RetiredGrantRefused` and the log events.
9. **PC-F319, `503`** (fix round 1). A new answer of the three service-account calls, which no spec has.

### Spec sentences to change

- **0003 §10.2, §11.4**: `tenantId` in the body on create and in the query on get and delete; `400` when a
  distribution omits it; the control plane's named tenant must match; refused reads are logged too; the audit action;
  `503` while the distribution's origin is off the list, for a create and for an account not found.
- **0003 §6.2, 0010 §A.2**: "stored grant refused" gains how it is told (the retirement number on the scope and on the grant), that a
  device code counts from its request, and that remembered consent lapses.
- **0010 §A.2**: "The check runs at the token endpoint alone" gains: a request for an origin already retired is refused
  where it is made.
- **0003's audit catalog**: the two actions.

ARCHITECTURE.md already stated both rules in part. It now says who a service account belongs to and what is answered
during a move, how a retirement is recorded, that a stored grant is refused at the token endpoint (`invalid_grant`) and a
new request where it is made (`invalid_target`), and that no distribution API request reads any of it.

### Open risks

1. **A distribution onboarded onto an origin while another leaves it.** The origin is now put back, and its sign-ins
   fail for moments only. If the leaving convergence dies between taking the origin off and putting it back, nothing
   does: a seeded distribution is repaired by its next start, an onboarded one only by onboarding it again, which
   rotates its secrets. This takes two operator actions on one origin at once and a failure in the same moment.
2. **A move that fails part way and is then called off.** The service accounts may already carry the new origin, and
   going back does not bring them home: their owner is answered `404`. Finishing the move does. Before, the same
   failure left them behind on the old one.
3. **A delete answered `404` that Core counts as done, on a shared origin.** The case during an ordinary move is closed
   (`503`). It stays when another distribution keeps the old origin: the accounts stay there, as before this batch,
   since their owner cannot be told apart, and the moved distribution no longer finds them. The client lives on. The
   operator sees the Warning of the move ("another distribution's clients carry the old origin") and, for each delete, a
   Warning and a `ServiceAccountRefused` row naming both origins, which reads like an intrusion and is not one. The
   control plane can delete the account. The same is true for moments when the new origin was already in use and the
   account was created during the move.
4. **The last to leave a shared origin takes every account there along**, those of a distribution that left earlier
   included. This is older than the batch and unchanged; the accounts now carry a tenant id, which does not say whose.

### What to examine hardest

1. `ClientRegistrationConverger.ConvergeDistributionAsync` and `RetireOriginAsync`: the order, the second pass over
   the accounts, putting an origin back, and the second call.
2. `OriginRetirements.IsRetired` and the reading being one snapshot: list and record come from one row, once per request.
3. `TellmaPrincipalFactory`: the stamp for a device grant is the request's test but the approval's number.
4. `ClientProvisioningService.FindVisibleServiceAccountAsync`: every path out of it; and `CreateServiceAccountAsync`,
   which asks for the list after the insert.

### Sizes

No client file changed, so no budget moved and none was measured. No limit was raised.

### Checks run

On the code of fix round 1:

| Check | Result |
|---|---|
| Solution build | Build succeeded, no warnings |
| `dotnet format --verify-no-changes` on every C# file the round changed | Clean |
| Tellma.Identity.Tests, whole | 1,424 passed |
| Tellma.Identity.IntegrationTests on a SQL Server container, whole | 271 passed |
| Tellma.Identity.E2E on a container, whole (Chromium was already installed) | 42 passed |
| Tellma.Core.Tests: the identity client, credentials, user effects and composition classes | 122 passed |
| Tellma.Core.IntegrationTests on a container: `UserIdentityActionTests` | 49 passed |
| Tellma.Distro.Acme.IntegrationTests on a container: `UserIdentityTests`, `WebHostTests`, `ProvisioningTests` | 14 passed |
| Tellma.Distro.Acme.Web.Tests: `IdentityClientTests` | 3 passed |

Before it, on 3c289b7f3:

| Check | Result |
|---|---|
| Solution build | Build succeeded, no warnings |
| `dotnet format --verify-no-changes` on every changed C# file | Clean |
| Tellma.Identity.Tests, whole | 1,419 passed |
| Tellma.Core.Tests, whole | 7,946 passed, 2 skipped |
| Tellma.Core.Abstractions.Tests, whole | 1,092 passed |
| Tellma.Identity.IntegrationTests on a SQL Server container, whole | 269 passed |
| Tellma.Core.IntegrationTests on a container: `UserIdentityActionTests` | 49 passed, before PC-F320, which changes nothing it runs |
| Tellma.Distro.Acme.IntegrationTests on a container: `UserIdentityTests`, `WebHostTests`, `ProvisioningTests` | 14 passed |
| Tellma.Distro.Acme.Web.Tests: `IdentityClientTests` | 3 passed |

After the integration and Core runs, three cosmetic edits followed: a shorter name in `ClientDescriptorFactory`, an annotation in
`OriginRetirementsTests` and README wording. The solution build, the format check and Tellma.Identity.Tests ran again on the result.

**Not run**: the client checks (no client file changed), the browser suites other than Tellma.Identity.E2E, the other
integration classes of Core and Acme, and the Acme Release budget build. In fix round 1 also not the rest of
Tellma.Core.Tests nor Tellma.Core.Abstractions.Tests, since no file of Core changed.

## Review 1

### Findings

Reviewed by reading `git diff c2804a81c 3c289b7f3`, the changed files in full, 0003 §6.2, §10.2 and §11.4, 0010 Part A
and §A.2, and issues 121 and 65. No build or test was run (D-424). The pc/PC-FB51 CI run (51250940823) was skipped, so
there is no CI evidence for this head. Counts: 0 blocking, 1 major, 3 minor.

**R1-1 (major): a service account created while its distribution moves is left on the retired origin.**

- **Where.** `ClientRegistrationConverger.cs:99` retires the old origin before the rewrite. `RetireOriginAsync` lists
  the origin's carriers once (`:360-363`) and moves only the accounts in that list (`:391-397`). The `-svc` client is
  rewritten after all of it (`:111-121`). `ClientProvisioningService.cs:90-108` creates an account on whatever origin
  the `-svc` client carries at that moment and checks nothing else.
- **Scenario.** `acme` moves from A to B while its host still serves at A. A tenant admin issues credentials after the
  carriers were listed and before `acme-svc` is rewritten. That window now holds the scope write, one write per
  platform client, one write per existing service account (each in its own scope, with retries) and the BFF rewrite,
  so it grows with the number of accounts. At the base commit the accounts were listed after `acme-svc` was rewritten,
  so the window was one read-then-insert. The new account records origin A and `rsrc:A`. Nothing moves it later: the
  second `RetireOriginAsync` (`:149-156`) runs only when the first one refused, and every later run sees
  `moved == false`.
- **Effect.** (1) Its owner, now at B, can never read or delete it: a rotation or deactivation answers 404, which
  `IdentityServerClient` counts as deleted, and writes a `ServiceAccountRefused` row. (2) It keeps authenticating, and
  `client_credentials` for A is decided by the client's own permissions (`ResourceGrantValidator.cs:212`), which the
  retirement check never sees. So it mints tokens for the retired audience for as long as it exists, also after
  another distribution takes A. (3) No start-up Warning names it, since it records a tenant; only the control plane
  can remove it, and only if someone knows its id. The notes' answer under "Other grants" ("the service accounts move
  with the distribution") does not hold for it.
- **Fix.** When `moved`, list the old origin's service accounts again after the `-svc` client is rewritten and move
  them (`MoveServiceAccountAsync` may run again); keep the first pass, which is what makes a failed move resumable.
  Do it only while no other distribution carries the origin (the check at `:366-371`), or R1-2's fix would hand that
  distribution's accounts over. As a second wall, refuse a machine request that names a resource whose origin is
  recorded as retired and is off the list (the same single scope read as `FindRetiredAsync`), or refuse
  `CreateServiceAccountAsync` while the caller's origin is off the list. Test: with the `Applications.BeforeUpdate`
  hook of `DistributionSeedTests`, create an account between the retirement and the `-svc` rewrite and assert it ends
  on the new origin.
- **Related, older than this batch.** A delete that arrives while the accounts and `-svc` are on different origins is
  also answered 404 and counted as deleted by Core. The base had the mirror image of it. It now also writes a
  `ServiceAccountRefused` row that reads like an intrusion.

**R1-2 (minor): open risk 1 is rare, but its effect is larger than the notes say, and it can be undone cheaply.**

- **Where.** `ClientRegistrationConverger.cs:360-376`: the carriers are listed, then the scope is written, and nothing
  looks again. `TellmaPrincipalFactory.cs:216-220` refuses every grant for an origin that is recorded and off the list.
- **How likely.** Distribution Z must create its clients on origin A in the moments between X's list and X's scope
  write: two operator actions on one origin at the same time. Rare.
- **Effect when it happens.** A is off the list and recorded as retired, so every sign-in to Z is refused with
  `invalid_target`, the BFF's included, and the CLI may lose `rsrc:A` too. At the base the BFF still signed in, and
  only the CLI, the control plane and document clients were cut off. "Until it converges again (the next start)" is
  true of a seeded distribution only. An onboarded one
  converges when the operator onboards it again, which rotates both secrets (`ClientProvisioningService.cs:46-48`).
  Nothing tells the operator: Z's onboarding answered success, and X's logged an ordinary `OriginRetired`.
- **Would refusing the onboarding be simple?** No: Z cannot see that X is about to leave. Undoing the retirement is
  simple. At the end of `RetireOriginAsync`, after the scope write and the revokes, list the carriers again. If
  another distribution carries the origin now, append it back to the scope, grant it again to the platform clients,
  log a Warning and return false. The record stays, so grants older than it stay spent. Z creates its clients before
  it appends and grants (`:103-144`), so either X's second list sees Z and restores, or all of Z's writes come after
  X's and stand. Otherwise, say in the README that Z must be onboarded again after such a race, and correct "the next
  start" in the notes.

**R1-3 (minor): ARCHITECTURE.md's new sentence says more than the code does.**

- **Where.** `ARCHITECTURE.md:911`: "each grant carries the number of retirements it was made after, so the token
  endpoint alone decides, by comparing the two".
- **What differs.** The authorization endpoint and the device approval page read the record too. They stamp the
  grant, refuse a request for an origin that is off the list (`invalid_target`, `TellmaPrincipalFactory.cs:216-220`),
  and drop remembered consent (`AuthorizationResources.Read`). This is deviation 4, which the notes list as a sentence
  to change in 0010 §A.2; the new ARCHITECTURE.md sentence repeats the old wording. The sentence before it says the
  refresh grants "are revoked", while the code refuses them at redemption and marks no row (deviation 3). 0003 §6.2
  already says "refused with `invalid_grant`".
- **Fix.** Say that a stored grant is refused at the token endpoint, that a new request for an origin that is out of
  use is refused where it is made, and that no distribution API request reads any of it. Replace "revoked" with
  "refused from then on".

**R1-4 (minor): two tests do not test the rule they are listed under.**

- **The pushed request.** `MovedOriginTests.cs:184-207`: the request pushed before the move is refused after it
  because its `redirect_uri` is no longer registered, as the test's own comment says. It passes at the base commit, so
  it shows nothing about PC-F320, yet the notes list "a pushed request" among the cases covered. By reading, a pushed
  request is judged when it is authorized, not when it was pushed (unlike a device code). Either assert that (a CLI
  request pushed for the old origin is `invalid_target` at the authorization endpoint after the move) or drop the
  claim.
- **A rotated token after the origin's return.** `MovedOriginTests.cs:243-246` redeems the first refresh token of a
  grant made after the origin returned, and stops. The claim reaches the rotated token only because
  `TokenController.cs:165-166` copies every stored claim. If a later change dropped it there, the rotated token would
  count as older than every retirement: each user of a re-used origin would be signed out one access-token lifetime
  after signing in, and no test would fail (the rotation at `:117-120` is before the move, where a lost claim changes
  nothing). Add a second refresh with `renewed`'s refresh token, and the same for the device grant at `:220-223`.

### Responses

**R1-1: fixed, with the second form of the second wall.**

- *Second pass.* After the `-svc` rewrite the old origin's service accounts are listed again and moved, only while no
  other distribution carries the origin. The first pass stays. The BFF client is now rewritten last, so a move that
  fails in the second pass is still found and finished by the next run.
- *The wall.* Refusing the machine request was not safe, so creation is refused instead. It would have refused a
  distribution that is live: between the retirement and the end of a move, and for as long as a failed move is not
  resumed, the distribution still serves at the old origin while that is recorded and off the list; an origin that comes
  back is recorded and off the list until the end of the move onto it, while the accounts already carry it; and in the
  race of R1-2 the other distribution is refused until its origin is put back. Only a shared origin, which is not
  retired, was safe from it.
- *How creation is refused.* The account is inserted and only then the list is asked, in a fresh reading. If the
  caller's origin is off it, the account is withdrawn and the call answers `503`. A move takes the origin off the list
  before it looks for accounts, so either the creation sees that, or the move sees the account. Asking before the insert
  would have left the reviewer's window open, only smaller. So no stranded account comes to exist whose secret anyone
  holds. "An account stranded on a retired origin gets no token" is therefore tested as "none is created there".
- *The related older point.* Closed for a move: a read or delete that does not find its account answers `503` while the
  caller's origin is off the list, whether or not the id exists. Core reads that as unavailable, logs the failed delete
  and does not count it as done. What stays, on a shared origin, is Open risk 3.
- *Tests.* `DistributionSeedTests`: an account inserted before the scope write or before the `-svc` rewrite, also when
  the move then fails, ends on the new origin, where its owner reads and deletes it; a stopped move creates nothing and
  denies no account. `ServiceAccountApiTests`: the same over HTTP.

**R1-2: fixed as proposed.** The look after the scope write and the revokes is the one that lists the accounts to move,
so nothing of the other distribution's is moved. The origin returns to the list and to the platform clients, a Warning
says so, and the retirement stays on record. The test creates the twin's clients between the list and the scope write,
and checks that older grants stay spent and that the origin is retired when the twin leaves. The notes no longer say
"the next start"; what is left is Open risk 1.

**R1-3: fixed** as proposed in ARCHITECTURE.md. The project's README now says the same.

**R1-4: fixed, the pushed request with another client.** The CLI is not permitted the pushed-authorization endpoint
(`unauthorized_client`), so its request cannot be pushed at all. A document client is, and its callback does not move. A
new test in `DocumentClientTests` pushes two requests for the origin: one reaches consent before the move, the other is
`invalid_target` after it. It fails when the origin stays on the list. The old step is gone from `MovedOriginTests`. Both
grants made after the origin's return are now refreshed twice; with the claim dropped from refreshed tokens alone, both
tests fail.

One existing test changed its set-up, not its assertions: `Two_distributions_that_leave_a_shared_origin_at_once_retire_it`
lets the twin in at the `-svc` write, since the BFF client now leaves last.

## CI fixes and size recovery on the merged tree

By the orchestrator, on the tree that joins PC-FB50 to PC-FB55. A later batch's reviewer reads them.

- **`/details` was 0.08 KB over its limit.** Cancel's "Discard changes?" moved from the details controller to the
  editor's dialogs' chunk, which now loads as an edit starts, so a network that drops later takes no question away. When
  the chunk cannot load, the edit stays and the error presenter says why. The strings moved from `tm.details.discard` to
  `tm.detailsDialogs.discard`, in English and Arabic. The controller's repeated tests for "the routed record is on
  screen" are one signal, and the record's name is read once.
- **The platform's `searchRoute` default was 0.02 KB over.** The host now says `tm.errors.offline.title` in place of its
  own copy of that text, and two diagnostic fields that nothing read are gone, as are checks that could not fail.
- **grid-engine was 0.01 KB over.** `reclamp()` now follows each axis through the shared rule.
- **Tests that raced a lazily loaded part.** Those that press Cancel on a changed record wait for the question, and those
  that expect a resumed draft's notice wait for it. The hub-lock poll in `session-sign-out.spec.ts` has the connection's
  own time.
- **One quarantine:** `attention-warm.spec.ts`, offline. Three scripts the service worker answers were lost with
  `net::ERR_ABORTED` just after the launch, which is the Chromium bug the recovery reload works around. That reload runs
  only online.
- **Browser run here:** 145 passed, 2 failed, on a machine four other builds shared. In both failures the page's files
  were still loading while the service worker installed, and nothing on the page was wrong.
- **CI on the first push (run 51331440246) found two things.**
  - The web API's snapshot (`web.json`) was not regenerated after PC-FB55 reworded the export's ordering. Only two
    descriptions changed.
  - `warm-launch.spec.ts`, the studio's title row: the Chromium bug lost a script behind the studio's deferred
    Definition panel. The recovery reload covered routes, pages and the views with an error block, but not a `@defer`
    block without one: Angular reports it (`NG0750`) to the error handler, and its place in the page stays empty. The
    app's error handler now asks for the recovery with the same guards (once, online, nothing unsaved). Every deferred
    block without an error view gains it: about twenty files, the studio, reports, sharing and tiles among them.
    `tmIsChunkError` accepts the code. Offline, or when the guards refuse, the panel stays empty as before.
- **The two local browser failures above** did not come from this branch. With two workers it passed 16 of 16, and the
  tree before it 15 of 16, under the same load.
- **Checked here before the second push:** build, typechecks, lint, sizes, the API reports and the tooling tests. In the
  full `core` run 15 of 5,289 tests timed out on the loaded machine; their ten files then passed 570 of 570 with two
  workers. `recovery-reload.spec.ts` has a new flow that loses the Definition panel's code: it fails on the build before
  this change and passes on this one, in English and Arabic. Of 62 browser tests one failed, a speed gate (1.1 s against
  1 s, chromium-ar), which only CI's machine can judge.
