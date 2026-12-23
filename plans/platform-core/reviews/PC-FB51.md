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
- The old origin is retired **before** the distribution's clients are rewritten. Before this batch it was the other
  way round, so a convergence that failed in between lost the retirement for good.
- An origin another distribution carries is kept, with its grants. It is asked again after the move, so two
  distributions that leave at once do retire it.

**Tests.** `MovedOriginTests` (end to end, SQL Server): refresh tokens for the origin and for a tenant under it,
with no resource and with four others; the BFF's own; a rotated one; the user's grant for another distribution on the same
authorization; a pushed request, a code, an approved and a waiting device code; the origin used again; a shared
origin until the last one leaves; the claim in no token; the audit rows. `ConsentTests`: consent asked again.
Unit: `OriginRetirementsTests`, `ResourceGrantHandlersTests`, `AuthorizationResourcesTests` and
`DistributionSeedTests` (each retirement recorded once, a move that fails at each of four writes, two leaving at once).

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


**How it could still be bypassed, and why not.**

- *An exchange in flight.* A grant made from a reading before the retirement carries the lower number, so it is
  refused whenever it is redeemed. A refresh in flight can yield one more access token; its rotated refresh token
  keeps the old number.
- *A request that names the new origin, or none.* The grant's own resources decide first.
- *Moving away and back.* Entries stay, so only grants with a later number pass.
- *Forging or dropping the claim.* It is inside the encrypted token. A missing or malformed number counts as the
  oldest. A malformed record on the scope is an error, not "nothing retired".
- *Other grants.* Client credentials and token exchange keep no stored grant. They are checked against the client's
  present permissions, and the service accounts move with the distribution.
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
6. **PC-F320, order.** Retirement comes first in a move. Between it and the rewrite, sign-ins to that distribution
   fail for moments.
7. **PC-F319, API version.** A new required member is a breaking change by the management API's own rule. It ships inside version 1,
   since nothing is deployed and spec 0003 §11.4 states it for that version.
8. **Names**: the properties, the claim, `ServiceAccountRefused`, `RetiredGrantRefused` and the log events.

### Spec sentences to change

- **0003 §10.2, §11.4**: `tenantId` in the body on create and in the query on get and delete; `400` when a
  distribution omits it; the control plane's named tenant must match; refused reads are logged too; the audit action.
- **0003 §6.2, 0010 §A.2**: "stored grant refused" gains how it is told (the retirement number on the scope and on the grant), that a
  device code counts from its request, and that remembered consent lapses.
- **0010 §A.2**: "The check runs at the token endpoint alone" gains: a request for an origin already retired is refused
  where it is made.
- **0003's audit catalog**: the two actions.

ARCHITECTURE.md already stated both rules in part. It now says who a service account belongs to, how a retirement is
recorded and decided, and that `invalid_target` is the answer of `ResourceGrantValidator`'s resource rule, not of this one.

### Open risks

1. **A distribution onboarded onto an origin while another leaves it.** If its clients appear after the leaving one
   looked and its audience was already listed, the origin is taken off under it, and its sign-ins fail until it converges again (the
   next start). It fails closed. The race is older than this batch; what is new is that grants fail too.
2. **A move that fails part way and is then called off.** The service accounts may already carry the new origin, and
   going back does not bring them home. Finishing the move does. Before, the same failure left them behind on the old one.

### What to examine hardest

1. `ClientRegistrationConverger.ConvergeDistributionAsync` and `RetireOriginAsync`: the order, and the second call.
2. `OriginRetirements.IsRetired` and the reading being one snapshot: list and record come from one row, once per request.
3. `TellmaPrincipalFactory`: the stamp for a device grant is the request's test but the approval's number.
4. `ClientProvisioningService.FindVisibleServiceAccountAsync`: every path out of it.

### Sizes

No client file changed, so no budget moved and none was measured. No limit was raised.

### Checks run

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

**Not run**: the client checks (no client file changed), the browser suites, the other integration classes of Core and
Acme, and the Acme Release budget build.

## Review 1

### Findings

### Responses
