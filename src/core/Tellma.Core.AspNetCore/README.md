# Tellma.Core.AspNetCore

The ASP.NET Core adapter of Tellma's runtime. A distribution's web host composes the platform with
three calls, and gets a fixed request pipeline, the platform's routes and the tenant route groups its
own endpoints go on.

```csharp
WebApplicationBuilder builder = WebApplication.CreateBuilder(args);
builder.AddTellma("acme", tellma => tellma.AddFeature<GlFeature>());

WebApplication app = builder.Build();
app.UseTellma();
TellmaEndpoints endpoints = app.MapTellma();
endpoints.Web.MapGet("/reports/{id:int}", RunReport).RequireSecurable("acme.Report", "Read");
app.Run();
```

## `AddTellma`

Runs the distribution's `compose` and then its optional `composeWeb` on one `TellmaBuilder`, so both
pass the composition's gates in one realisation. `composeWeb` is for web-only registrations; a
feature or entity added there would diverge the web host's model from the migrator's. It then adds:

- the host's options (`Tellma`, `Tellma:Identity`, `Tellma:Session`, `Tellma:Tenancy`,
  `Tellma:DataProtection`, `Tellma:ForwardedHeaders`, `Tellma:Admin`, `Tellma:ClientTelemetry`,
  `Tellma:Links`, `Tellma:Api`), validated by the startup gate's options check (`Tellma:Support` is
  Core's, which the distribution document reads);
- the HTTP JSON options under the platform's JSON rules (`TellmaJson`), so the web API's bodies
  and answers read and write as every other Tellma surface does;
- the access evaluator's step-up bar for a sensitive securable, taken from `Tellma:Session:StepUp`
  in place of Core's default (`urn:tellma:acr:aal2` within 15 minutes, which a session holding
  `urn:tellma:acr:aal3` also meets);
- the `Tellma.Session` cookie scheme, the `Tellma.OpenIdConnect` sign-in scheme and the `Tellma.Bearer` JWT
  scheme, and the policies `Tellma.Web`, `Tellma.Api`, `Tellma.Mcp` and `Tellma.ControlPlane`. No
  scheme is the default: each policy names its own, and the fallback policy requires an
  authenticated session. The default policy names no scheme, so the endpoint audit refuses any
  distribution endpoint under it;
- the session store, the token refresh, the session sweep and the membership reconciliation (see
  [Sessions](#sessions));
- the `host.identity` check: the distribution's client secret, and in-proc an `IEmailSender` (the
  service client's secret is the identity-server client's option, which `core.options` judges in
  every host);
- the identity-server client's service secret, when none is configured, from the secret the host
  resolved for its boot, so in in-proc Development the client authenticates with the one the engine
  seeds;
- with `Tellma:Identity:Mode = InProc`, the identity engine (`Tellma.Identity`, which the web host
  references), configured from the `TellmaIdentity` section overlaid with what the distribution
  dictates: the `/id` path base, the issuer, the catalog as its store, and the distribution's own
  client in its seed. The engine's mail (sign-in codes, invitations, password resets) belongs to no
  tenant: it goes through the distribution's email pipeline under the sender the engine resolves by
  its key, and while that sender sends outside a tenant the sandbox flag answers "never sandboxed",
  as a standalone identity host's does, so the router passes it to the live channel untouched. Every
  other send outside a tenant still fails;
- Data Protection under the application name `tellma-{slug}`, persisted to
  `Tellma:DataProtection:KeyRingPath` when set; outside Development a host with no persistent key
  repository fails `host.data-protection`. The section's `BlobUri` and `KeyId` (a key ring in a
  blob under a Key Vault key, which the Azure web defaults wire) are checked here: both or neither,
  each an absolute https URL, and never beside `KeyRingPath`;
- in Development, the worktree's ports: the gitignored `.dev-ports.local`, looked for from the
  content root up to the repository's root, whose `<SLUG>_WEB` line sets `urls`
  (`https://localhost:<web>`) and whose `<SLUG>_CLIENT` line sets `Tellma:PublicOrigin`
  (`https://localhost:<client>`, the client dev server's origin, which the browser sees through the
  SPA proxy), each just above the configuration files, so environment variables and the command line
  still win; a port the file does not name keeps the configuration's fallback;
- forwarded headers from the configured proxies alone;
- the realtime hub (`AddTellmaRealtime()`, see [Realtime](#realtime)): `Tellma:Realtime`, SignalR
  with the hub's options and its one JSON protocol, the connection tracker as the session and
  tenant-state listener, the SignalR client-event publisher, and the `host.realtime-hosting` check;
- the endpoint audit (`host.endpoint-audit`) and the health checks;
- Serilog from the `Serilog` section with the version enrichers, as the host's own logger (the
  static `Log.Logger` is left alone), replacing the framework's default logger providers: each event
  goes to Serilog's sinks and to OpenTelemetry's logger provider, once;
- OpenTelemetry over the platform's meters and activity sources and the ASP.NET Core, HttpClient
  and SqlClient instrumentation. SQL spans carry no batch text. No exporter is added here.

## `UseTellma`

Installs the pipeline in this order and nothing else:

1. the header stamp (`Tellma-Trace-Id`, `Tellma-Build`) on every response;
2. forwarded headers, when enabled;
3. Serilog request logging, whose completion event of a tenant request carries `TenantId`,
   `TenantCategory`, `Subject` and `UserId`, and of a web API request `Client`, `Resource` and
   `Operation`;
4. the exception handler, answering RFC 9457 problems, then the status-code pages, which answer a
   bodiless refusal (a route miss, a verb the route lacks, a rate limit, a timeout) with the problem
   of its status;
5. HSTS and HTTPS redirection, outside Development;
6. response compression (Brotli, then Gzip, at the fastest level) of JSON and problem bodies alone,
   never a declared body under a kilobyte or a blob surface response, unless
   `Tellma:Api:EnableCompression` is false;
7. routing;
8. the in-proc identity engine's middleware, in in-proc mode;
9. the hub's refusal count (a hub request answered 401 or 403 before its front door counts
   `connects{outcome=refused}`), then authentication, then authorization;
10. the rate limiter (see [Limits](#limits)), after authentication so a partition is the
    principal's: the limits that need no tenant, before one is resolved, so a refusal reads the same
    for a missing tenant and any other;
11. the request timeouts: `504 timeout` when nothing was written, otherwise the connection is
    aborted;
12. output caching, which only the tenant-independent public documents name;
13. the CSRF control;
14. the contract check: a request to a projected web endpoint whose `Tellma-Contract` header names
    another fingerprint than the route's answers `412 client-outdated` before the tenant is resolved
    or the body read; a request without the header passes;
15. the tenant middleware, which binds a tenant request's tenant and principal and hands the
    request's aborted token (linked to its timeout) to the scope's `DataCancellation`, so a client
    that goes away, or a request that outlives its timeout, cancels its reads, validations and retry
    waits; an action whose method called another system switches the scope to its own limit until it
    ends. The access guard behind it verifies the caller's membership first, then reads the tenant's
    state, then takes the tenant's own permits, which the middleware gives back when the request
    ends. A caller who is no active member is answered the `404 tenant-not-found` of a missing
    tenant whatever the tenant's state or load, by the same status, headers and body, and never
    spends or holds one of its permits.

Every answer of a `Web`, `Api` or MCP endpoint that states no caching of its own carries
`Cache-Control: no-store`, refusals included. A distribution's own middleware goes between
`UseTellma` and `MapTellma`.

## `MapTellma`

Maps the tenantless platform routes and returns the tenant route groups:

| Route | Access |
|---|---|
| `GET /api/distribution-info` | anonymous; the information document, output-cached one minute |
| `GET /health/live`, `GET /health/ready` | anonymous |
| `/api/admin/v1/...` | `Tellma.ControlPlane`; when `Tellma:Admin:Enabled` (default: standalone identity) |
| `GET /.well-known/oauth-protected-resource/{tenantId}/mcp` | anonymous; RFC 9728 metadata, output-cached five minutes |
| `GET /openapi/web.json` | anonymous; the web surface's OpenAPI 3.1 document, in Development alone, output-cached five minutes; its schemas are the real wire types, generated under the HTTP JSON options with the document's own nesting limit (`WebOpenApi.SchemaMaxDepth`, 128: a type nesting about 63 objects or 31 polymorphic levels) in place of the wire's 16, which still bounds every body, a member the platform serialized once and serves as bytes (`PreSerializedJson<T>`, the settings of `client/sync`) described as its `T`; in Development the `host.openapi-depth` startup check refuses a web route's body or answer whose schema would not fit |
| `GET /bff/login` | anonymous; the sign-in challenge |
| `POST /bff/logout` | `Tellma.Web`; the sign-out, `global` or `local` |
| `GET /bff/user` | `Tellma.Web`; the user and the tenants the membership hints list |
| `POST /bff/backchannel-logout` | anonymous; the identity server's logout tokens |
| `POST /api/client-telemetry` | `Tellma.Web`; the SPA's telemetry relay (see [The client telemetry relay](#the-client-telemetry-relay)) |
| `/id/...` | the engine's own, in in-proc mode; an engine endpoint that states no authorization is anonymous, and an anonymous one authenticates the engine's sign-in cookie, never the platform's session; that cookie is sent to and read under `/id` alone, so no other route reads the engine's store for it |
| `POST /api/webhooks/{key}` | anonymous; the webhook receivers, when the Azure web defaults compose them |
| `/{tenantId}/hub`, `POST /{tenantId}/hub/negotiate` | the realtime hub on the `Hub` group, a member's read; unless `Tellma:Realtime:Enabled` is false |
| the SPA's files and the navigation fallback | anonymous |

A defaults bundle contributes routes of its own through the internal `IPlatformEndpointSource`
seam: `MapTellma` maps each source's endpoints anonymous and tenantless, stamped as the platform's,
so they may sit under the `api` words the audit reserves. A build's static web assets also map a
development endpoint that serves files from disk; it is stamped like the published files, and
every HTML document it serves, `index.html` under any spelling, carries the shell's security
headers and cache policy, since the service worker caches the shell from whichever endpoint
answers it.

| Group | Route | Policy | Guard | Rate policies | Timeout |
|---|---|---|---|---|---|
| `Web` | `/{tenantId}/api/web` | `Tellma.Web` | the access filter | `tellma-user`, `tellma-tenant` | `tellma-web` |
| `Api` | `/{tenantId}/api/v{version}` | `Tellma.Api` | the access filter | none here | none here |
| `Hub` | `/{tenantId}/hub` | `Tellma.Web` | the tenant middleware | none | `tellma-web` |
| `Blobs` | `/{tenantId}/blobs` | `Tellma.Web` | the access filter | `tellma-user`, `tellma-tenant` | `tellma-web` |
| `Tenantless` | `/api` | each endpoint's own | none; each calls `AsTenantlessEndpoint` | each endpoint's own | none |

The anonymous platform routes (the information document, the health probes, the protected-resource
metadata and the OpenAPI document) take `tellma-anonymous`. The sign-in, `/bff/login`, takes
`tellma-login`, a bucket of its own: an office behind one public address signs in together, and its
probes and documents never spend its sign-ins. The identity server's back-channel logout takes none:
its caller is one server, never a browser.

### The admin surface's support requests

The provider's support team reads a tenant's support requests over the admin surface, under the
`Tellma.ControlPlane` policy like the rest of `/api/admin/v1`:

| Route | Answer |
|---|---|
| `GET tenants/{id}/support-requests?before=&take=` | A page of `AdminSupportRequest`, newest first by when each was sent (the higher number first between two sent at once): each request after the request `before` in that order, the last of the previous page (from the newest when absent), at most `take` (1 to 100, default 50), with its sender's name and email, the trace ids as a list, whether it has a screenshot and the document's size. A `take` or `before` out of range answers `400 bad-request`, and a `before` the tenant holds no request of answers `404 not-found`. Numbers are not issued in the order requests are sent, so the page is by time, not below a number. |
| `GET tenants/{id}/support-requests/{requestId}` | One `AdminSupportRequest` by its number, as the list shows it. The page is for browsing; this answers "request 1042, tenant 17", and a link to one request. |
| `GET tenants/{id}/support-requests/{requestId}/dump` | The diagnostic document exactly as stored, `application/json`, as the attachment `support-request-{id}-{requestId}.json`. |
| `GET tenants/{id}/support-requests/{requestId}/screenshot` | The screenshot under its own type, as the attachment `support-request-{id}-{requestId}.{png,jpg,webp}`. |

Each read runs as the system user in a scope of the tenant, so an `Active`, `ReadOnly` or `Frozen`
tenant answers alike; an unknown, `Provisioning` or `Retired` tenant answers `404 tenant-not-found`
and a `Suspended` one `403 tenant-suspended`, as the rest of the admin surface does. An unknown
request, or a request without a screenshot, answers `404 not-found`. Every answer carries
`Cache-Control: no-store`, and the two files the blob downloads' guards (`nosniff`, `frame-ancestors
'self'`). Each read logs `SupportRequestRead` with the tenant, the request ids it returned and the
control plane's client, so the support team's reads are audited; a read of an unknown request, and a
list refused for an unknown `before`, log that id, since the refusal tells whether it exists.

### The web API

`MapTellma` maps the route model (`IRouteContracts.Routes`) on the `Web` group, one `POST` endpoint
per route and nothing else: each stack's standard operations and actions, each child query surface
and each routed API service. An endpoint binds its body to the request type the route states
(`IdsRequest`, `IdRequest`, `EntityActionRequest`, their argument-carrying forms, or an API
action's own request) and calls the entity service, the API action invoker or the child query
service; an id outside the resource's key answers `400 bad-request` naming its path (`ids[1]`).
Each endpoint carries its tenant facts (mutation, read-only allowance), its one grant (the
securable, or member access for a member-only action), the route's contract fingerprint, the
`tellma-long` timeout policy for a long action, no activity stamp for the client's polling routes,
the session's step-up bar for a sensitive securable, and the problems it may answer.

The tenant filter applies the request's cultures before the handler runs. Every `Web` endpoint
then runs the telemetry stage, which adds `Client`, `Resource` and `Operation` to the request's
logger scope and activity, times a projected operation on `tellma.api.operation.duration`, and
stamps the answer, success or problem, with `Content-Language` (the resolved language),
`Tellma-Calendar`, `Tellma-Version-Tags` (the tags after the request's last batch, the caller's
own `permissions` and `preferences` only when that batch read them) and, when
`Tellma:Api:ServerTiming` is on (by default in Development alone),
`Server-Timing: db;dur=<ms>;desc="<n> calls"`. A request refused before admission (CSRF, a stale
contract, an absent tenant) carries none of these, and neither does a `tenant-not-found` raised
after admission (a member whose access ended since their connection was cached), so it answers
exactly what a missing tenant answers. Every `Web` endpoint runs one more filter after
the telemetry stage: it seeds the request's confirmations from `Tellma-Confirm` (at most 16 keys of 1 to 100
visible ASCII characters each; more, or another character, answers `400 bad-request`; undeclared
keys are dropped). A save holding more entities than the lower of `Tellma:Api:MaxEntitiesPerSave`
and the stack's own limit answers `413 limit-exceeded` before the service runs. A JSON body above
`Tellma:Api:MaxJsonBodyBytes` is refused unless the endpoint states a size of its own or accepts
binary bodies. A success on a guarded group (`Web`, `Api`, `Blobs`) without a recorded access check
answers `500 internal`, whether the endpoint is a route handler or a plain request delegate; one
that already started writing its body loses its connection before its status line leaves.

### The blob endpoints

`MapTellma` maps the blob upload and download on the `Blobs` group (`MapTellmaBlobs`), which runs
the telemetry stage as the `Web` group does. Both are member endpoints: any connected active member
may call them, and the blob service makes the finer decisions. Every storage key the service hands
back is under the request's own tenant, and the download opens it under that tenant alone.

| Endpoint | What it does |
|---|---|
| `POST /{tenantId}/blobs/{kind}?fileName=` | Stages one file: the raw body under its declared `Content-Type`, at most `Tellma:Blobs:MaxUploadSize` (which also raises the server's body limit), `Tellma-Client` required, `tellma-long` timeout. `201 Created` with the staged blob and `Location: /{tenantId}/blobs/{kind}/{id}`; the service's refusals answer `blob-rejected` by code (`404` unknown kind, `411` no `Content-Length`, `413` too large before the body is read, `415` unsupported type, `422` quota or a refused image); a file name over 255 characters answers `400 bad-request`. A mutation, so a `ReadOnly` or `Frozen` tenant refuses it. |
| `GET /{tenantId}/blobs/{kind}/{id}?variant=&download=` | Serves a blob the caller may read under `tellma-blobs` alone. The strong entity tag (`"{id}"`, `"{id}-{variant}"`) comes from the row, so a matching `If-None-Match` answers `304` without the store; otherwise the stored object streams with `Accept-Ranges: bytes` (`206`, `416`, `If-Range`). A blob the caller may not read, of another kind, released, or missing in the store answers `404 not-found` alike. Exempt from `Tellma-Client`; the provenance rules apply. The web timeout covers everything up to the opened object; the transfer then has its own deadline, `Tellma:Api:RequestTimeout` plus the object's length at 32 KiB/s (at most a day), past which the connection is aborted, so a slow or stalled reader holds its `tellma-blobs` permit for no longer than that. |

Every download response, a problem's included, carries `Content-Security-Policy: frame-ancestors
'self'` and `X-Content-Type-Options: nosniff`. A committed blob is cached
`private, max-age=31536000, immutable`, a staged one `private, no-store`; only the object and a
`304` carry the tag and that caching, and every other blob answer (a refusal, a problem, a `416`)
carries `Cache-Control: no-store` and no tag, so a missing object that is restored is served on the
next request. Images, PDF, plain text,
CSV and JSON open `inline` unless `download=true`; every other type is an `attachment`; the file
name travels as `filename*=UTF-8''…`. A stored primary whose length is not its row's answers
`500 internal` rather than serving corrupt bytes. `tellma.blobs.downloads` counts each answer by
kind (a declared one) and outcome (`served` when the response starts as `200` or `206`,
`not_modified`, `not_found`) on the `Tellma.Core` meter; a `416` or `412` is not counted.

### The client telemetry relay

`POST /api/client-telemetry` takes one browser tab's batch of telemetry items
(`ClientTelemetryBatch`: `version`, `tabId`, `tenantId`, `sentAt`, at most 100 `items`) and writes
them into the host's logs and two counters, so the SPA needs no telemetry SDK of its own. It
requires a session (`Tellma.Web`) and passes the CSRF control like any cookie write, serves the
SPA alone (a `Tellma-Client` naming any other configured client is `403 csrf-rejected`, counted and
logged as the CSRF control's `header` rule), takes
`tellma-telemetry` alone (60 batches a minute per user), reads at most 32 KB
(`413 limit-exceeded`), opens no tenant scope and touches no database, is never traced, and never
renews the session. It answers `204` whenever the batch parses, however many items it dropped; with
`Tellma:ClientTelemetry:Enabled` false it answers `204` at once, unread.

| Check | On failure |
|---|---|
| `version` equal to the `Tellma-Client` header's version; `tabId` of 8 to 40 letters, digits, `_` and `-`; `tenantId` null or positive; a `sentAt`; at most 100 items | `400 bad-request`, the batch refused whole; a body that is not a batch's JSON is `400 bad-request` with `reason` `malformed-json` |
| an item's `kind` (`event`, `timing`, `error`), its name (`<scope>.<area>.<event>`, lowercase, at most 64 characters; every error `tm.error.captured`) and its `at` (between a day before `sentAt` and a minute after) | the item dropped; one Information record, `Client telemetry dropped {Count} items`, counts them by reason (`DroppedKind`, `DroppedName`, `DroppedTime`) |
| a `traceId` of 32 lowercase hex digits, not all zeros | the member ignored, the item kept |
| at most 16 properties, camelCase keys of at most 32 characters, each a number, a boolean or a text of at most 128 characters (`message` 256, `stack` 4,096) | the property dropped; the item's record counts them in `DroppedProperties` |

A `message` or `stack` is masked again as the SPA masks it (URLs to `<url>`, then e-mail addresses
to `<email>`), without backtracking, so a crafted text costs linear time. Each kept item is one
record under the `Tellma.ClientTelemetry` category: an event or a timing is an Information record
whose message template is `{microsoft.custom_event.name}`, an Application Insights custom event; an
error is a Warning, `Client error {ErrorClass} on {ClientRoute}`, whose two values are the
error's `errorClass` and `route` only when each is at most 64 letters, digits and `_.:/@+-` (else
`(other)`, or `(none)` when absent), so no client text breaks a log line or carries a terminal
escape. Its logger scope carries the
session's `Subject`, the `UserAgent`, `ClientVersion`, `ClientOutdated` (the version is not the
distribution's), `ClientTabId`, `ClientTenantId` (the client's claim, for filtering alone),
`tellma.deployment.id`, `ClientAt` (the item's time moved by the batch's skew, the server's clock
less `sentAt`), the item's properties with `route`, `pageKind` and `sampleRate` as `ClientRoute`,
`ClientPageKind` and `SampleRate`, and an error's extras as `ErrorSource`, `ErrorKind`,
`ErrorCode`, `Status`, `Fingerprint`, `Stack`, `Message` and `RecentTraceIds`. An item with a trace
id is written while an activity parented to that trace is current, so its record carries the
request's trace id; the activity belongs to no registered source and is never exported.

`tellma.client.errors` (`source`: `api`, `render`, `global`; `kind`: the client's API error kinds,
or `none`) and `tellma.client.requests.slow` (`outcome`: `ok`, `error`, `cancelled`, `pending`)
count the accepted errors and `tm.api.slow` items on the `Tellma.Core.AspNetCore` meter; a value
outside a tag's set counts as `other`, so no client string becomes a tag. The alerts over them are
`infra/monitoring/client/`'s.

### Limits

Every limit is per instance, in memory: no partition is shared across instances. An endpoint's
metadata names its policies (`IRatePolicyMetadata`, which `RequireRatePolicy(policy)` and
`[RatePolicy(policy)]` on an action's method add), and they run in two stages. The framework's rate
limiter runs the ones that need no tenant before one is resolved: the client address's, the
telemetry's, and on every tenant endpoint an implied `tellma-user-across-tenants`, which no endpoint
names and which holds an account that walks tenant ids to a bounded rate. The access guard runs the
others once the caller is known to be a member of a tenant whose state serves the request
(`TenantPermits`): the route's own policy first, then `tellma-user`, then `tellma-tenant`, so a
request queued on its route policy holds no tenant permit, and a later refusal releases the permits
taken before it. The hub's requests take the first stage alone. `tellma-blobs`, `tellma-telemetry`, `tellma-anonymous`, `tellma-login` and `tellma-mcp` stand alone:
an endpoint under one runs under neither `tellma-user` nor `tellma-tenant`. An agent's tool call then
takes the web surface's chain for the work it does, beside the `tellma-mcp` its endpoint charged:
the policy the action it runs declares (`ActionRatePolicies`, which the projection reads too), then
`tellma-user`, then `tellma-tenant`, from the partitions the web requests use. A blob read takes two
permits, both held until its bytes are sent or its transfer's deadline ends it: first one of the
caller's own (`tellma-blobs-user`, which no endpoint names), then one of the tenant's. A read that
waits its caller's turn holds no place of the tenant's, so one user's slow downloads, or a page of
thumbnails, take at most their own share.

| Policy | Partition | Limit (`Tellma:Api`, `Tellma:Mcp`) |
|---|---|---|
| `tellma-user-across-tenants` (implied) | caller | `RequestsPerMinutePerUserAcrossTenants` 1,200 (at least `RequestsPerMinutePerUser`), sliding minute |
| `tellma-user` | tenant and caller | `RequestsPerMinutePerUser` 600, sliding minute of 6 segments |
| `tellma-tenant` | tenant | `ConcurrentRequestsPerTenant` 64 concurrent |
| `tellma-anonymous` | client address (IPv6 by its /64) | `AnonymousRequestsPerMinutePerIp` 60, fixed minute |
| `tellma-login` | client address (IPv6 by its /64) | `LoginRequestsPerMinutePerIp` 300, sliding minute: `/bff/login` alone |
| `tellma-export`, `tellma-import` | tenant and caller | `ConcurrentExportsPerUser` 2, `ConcurrentImportsPerUser` 1 concurrent |
| `tellma-reports` | tenant, caller and lane | interactive `ConcurrentReportsPerUser` 4, queue `ReportQueuePerUser` 8; batch `ConcurrentBatchReportsPerUser` 6, queue `BatchReportQueuePerUser` 24 |
| `tellma-test-notifications` | caller | `TestNotificationsPerHourPerUser` 10, fixed hour: a member's test messages to themselves, each a real send to an address nobody verified |
| `tellma-telemetry` | caller | `TelemetryBatchesPerMinutePerUser` 60, sliding minute |
| `tellma-blobs-user` (implied by `tellma-blobs`) | tenant and caller | `ConcurrentBlobReadsPerUser` 8 (at most `ConcurrentBlobReadsPerTenant`), queue `BlobReadQueuePerUser` 256 |
| `tellma-blobs` | tenant | `ConcurrentBlobReadsPerTenant` 32, queue `BlobReadQueuePerTenant` 256 |
| `tellma-mcp` | tenant and caller | `Tellma:Mcp:ToolCallsPerMinutePerUser` 120, sliding minute |

A caller is a person by subject or a service account by client, each in its own namespace. A report
endpoint that honors the priority (`RequireRatePolicy(TellmaRatePolicies.Reports, honorsPriority:
true)`) takes the batch lane for a request carrying exactly one `Tellma-Priority: low`; every other
request takes the interactive lane. Queues serve the oldest waiter first. A refusal answers
`429 rate-limited` with `Retry-After` (the window's own wait, or a second for a concurrency limit),
counts on `tellma.api.requests.rejected{reason = rate_limited}` (with `lane` on the report policy)
and logs `ApiRequestRejected` with reason `rate_limited`, the policy and lane in its scope
(`RatePolicy`, `RateLane`). A refusal before the tenant reads the same for every tenant id, and a
refusal inside it reaches the tenant's members alone.

The timeout policies are `tellma-web` (`RequestTimeout` 30 s), `tellma-long` (`LongRequestTimeout`
5 min, on every long action) and `tellma-mcp` (`Tellma:Mcp:ToolTimeout` 60 s). A request past its
timeout answers `504 timeout` when nothing was written. Otherwise it loses its connection, and
`ApiResponseAbortedOnTimeout` is logged with its reason: its response had started (`started`), it
had sent a persist, whose write runs to its end and may have committed (`persist`), or its body
writer had begun (`body`). A write's answer is never a 504, a 500 or a body cut short: its client
sees the connection fail and the outcome as unknown. The request's data access is cancelled with
it. A request body member no property of its type declares is skipped and counted on
`tellma.api.unknown_members{type}`. A wait in a permit's queue stops the timeout, which starts again,
whole, when the wait ends (`RequestClock`), so a request that waited its turn still has its time.

### Problems

Every refusal answers `application/problem+json`: `type` (`Tellma:Api:ProblemTypeBase` plus the
code), `title` and `detail` rendered in the request's language from `Problem_<code>` and
`Problem_<code>_Detail`, `status`, `instance` (the trace id), `code`, `errors` (each with its
`path` or import cell, `code`, rendered `message` and raw `arguments`), `errorDetails` (always
present, null when the problem has none) and `arguments` when it has some. The mapping is by
exception type: `BadRequestException`, `InvalidQueryException` (each diagnostic as query discovery
answers it, keyed in `errors` by its clause) and a malformed JSON body
(`arguments.reason = malformed-json`) answer 400, as does one that names a multilingual group
(`name`), whose text is written by its slots (`arguments.reason = localized-member`, with its
`arguments.path`); `StepUpRequiredException` 401 with its
`WWW-Authenticate` challenge; `ForbiddenException` and `IndividualRequiredException` 403; not found
404; concurrency, confirmations, tenant states and count mismatches 409; limits and bodies over
their ceiling 413; validation and imports 422; refused uploads by their blob code; an action known
to have committed whose result was lost `500 committed-result-lost`, without `Retry-After` (no answer when the request's own cancellation
lost it); partial failures 502; stale contexts, unavailable dependencies (a busy image processor as `imaging`) and a
tenant catalog or schema that is not ready 503 with `Retry-After`; and a write whose commit can be neither
proven nor ruled out `503 commit-unknown`, without `Retry-After`, since nothing may send it again. Validation paths are camelCase
(`entities[3].roleMemberships[1].roleId`, `ids[2]`, `id`, `arguments.postingDate`, `body`).

Anything else answers `500 internal` with the trace id alone; in Development `arguments.exception`
names the exception's type and message, never its stack. A missing tenant and a tenant the caller
is no member of answer the same `404 tenant-not-found` body, always in English. A bearer token on
the cookie surfaces answers `401 unsupported-credential`, a missing session `401 unauthenticated`.
Each problem counts on `tellma.api.problems{status, code}` and logs `ApiProblem` (Information for
4xx, Warning for 5xx); an unhandled exception also logs `ApiUnhandledException` at Error. The
in-process identity server's paths and the platform's own tenantless endpoints keep their bare
statuses. The SPA fallback claims every path and verb, so it tells its misses apart itself: a path a
route serves under other verbs answers `405 method-not-allowed` with `Allow`, one a route serves
under the verb but not the body's media type `415 unsupported-media`, and any other
`404 route-not-found` under a tenant id (`not-found` elsewhere); each reads the path alone, never
whether the tenant exists, and tries only the routes of the path's segment count and last segment.
A bare 404 from an endpoint that matched is `not-found`: `route-not-found` is reserved for a request
no endpoint took, the SPA's sign of an outdated client. A bare 403 (a session that fails its
surface's policy) answers `forbidden` with the general refusal as its detail.

A tenant endpoint refuses by throwing one of the mapped exceptions, never by returning
`Results.Problem` or `Results.ValidationProblem`. The platform writes every problem-details body
from its status and the `code` extension alone. It drops the caller's `title`, `detail` and other
extensions, because a free-text detail could carry an exception message to the wire and the codes
are a closed set. A status no code names answers `bad-request` (4xx) or `internal` (5xx).

An endpoint on a tenant group carries exactly one of `RequireSecurable(resource, action)` and
`AllowMember()`. Every `Web`, `Api` and `Blobs` endpoint states whether it changes data with
`WithMutation(bool)`, which also clears any read-only allowance; nothing is inferred from its HTTP
methods. The `Hub` group carries SignalR hubs alone (`MapHub`), whose connections are always
reads.

The endpoint audit fails startup, naming the route and method, for any endpoint a tenant could be
reached through without the platform's controls:

- a tenant endpoint whose surface is not its group's, or that sits outside the tenant groups
  (only MCP's, stamped by MCP's own front door, may);
- a `Web`, `Api` or `Blobs` endpoint whose request delegate is not the one the access guard wraps;
- a `Web`, `Api` or `Blobs` endpoint that does not state `WithMutation`;
- a `Hub` endpoint that is not a SignalR hub's, or that states a mutation;
- an endpoint that short-circuits routing (`ShortCircuit()`) without `AllowAnonymous()`, since
  authentication, authorization, CSRF and the tenant middleware would never run for it;
- a missing or doubled grant, another policy than the group's, anonymous access, CORS on a cookie
  surface, or a cookie mutation answering `GET`;
- a tenant endpoint that lets the cookie handler redirect (`AllowCookieRedirect()`), or disables
  antiforgery, rate limiting or the request timeout (a SignalR hub's endpoint on the `Hub` group
  alone may disable the timeout, as `MapHub` does for its long-lived connection);
- two tenant endpoints on one method and route.

It also fails startup for a distribution route, or a stack's or child query surface's resource
segment, that takes a word the platform or the SPA owns under `/{tenantId}`, and for an action
outside the platform's own assemblies (`Tellma.Core` and `Tellma.Core.*`) that answers
`(byte[] Json, string WireTag)`: only a platform action's bytes are written as they are, as JSON. In
the realised gate it fails for a type the web API reads or writes that has no JSON contract under
the host's JSON options, or whose contract writes no value (a delegate, a `Type`, a native-sized
integer, a multi-dimensional array; a member JSON ignores is never judged), for an editable or
write-once mapped property that is `[JsonIgnore]`, and for any endpoint whose
`RequireSecurable(resource, action)` names a pair no feature registers in the securable registry
(compared ignoring case), or names it only through a renamed resource's alias; `MapTellma`'s own
run leaves the pairs to the gate. When the securable registry did not compose, the gate's audit
skips the pairs and says so in one line, leaving the cause to `core.securables`. Either run that
finds a problem logs `ApiSecurableAuditFailed` at Critical just before startup throws, with the
problem count (`Count`) and every problem rendered on one line with its source and fix
(`Problems`), so the host's logs name what the exception names. A failed gate disposes the host,
which flushes every sink. `MapTellma` throws before the host runs, so it first flushes
OpenTelemetry's export, for at most five seconds. A sink that buffers outside OpenTelemetry may
lose a `MapTellma`-time event.

- a distribution endpoint under a policy that names no authentication scheme;
- an endpoint naming a rate policy that does not exist, more than one route policy, a tenant- or
  caller-within-tenant policy on a route that names no tenant, or a priority on a policy without
  lanes.

The gate's run seals the application's endpoint sources before it reads them. A minimal-API
source builds every endpoint afresh on each read, compiling a request delegate per handler, and
the host reads its endpoints several times as it starts: the audit, the authorization policy
cache, the router's matcher and the route-miss index. Sealed, each source builds its endpoints
once and answers every later read with the same ones, and the set of sources is fixed. So the host
serves exactly the endpoints the gate audited: an endpoint mapped after startup, in a sealed group
or in a source of its own, is never served. The one exception is a source that signals a change,
such as the in-proc identity server's controllers and pages under hot reload: it is read again
after it does, and what it then adds is served without being audited.

## Sessions

The session cookie carries a reference to a row of `catalog.Sessions`, never the ticket: a random
key, protected by Data Protection, whose SHA-256 prefix is the session's handle. The handle is what
logs, the profile cookie and the session-termination listeners see; the key reaches none of them.
Each instance caches the rows it reads for `Tellma:Session:CacheTtl`. The session slides by
`IdleLifetime` up to `AbsoluteLifetime` from the sign-in; the persistent cookie and the readable
`tellma.profile` cookie expire with the row. Background requests (`Tellma-Activity: background`,
the hub, client telemetry) renew neither.

A sign-in pushes its request (PAR) with PKCE as the distribution's confidential client. Its
`returnUrl` must be a local path of visible ASCII characters (anything else arrives
percent-encoded). The distribution's `IAuthenticationPolicyProvider` bounds what the login's query
asks for: the stronger of the policy's and the caller's `acr_values` is sent (ranked by the identity
server's tiers, `aal1` < `aal2`/`phr` < `aal3`/`phrh`, a list as its strongest member, as the
identity server requires the highest tier a list names; when either
cannot be ranked, the caller's wins only when it is `Tellma:Session:StepUp:Acr`), the shorter
`max_age` wins, and the allowed methods are the policy's alone.

An access token within `RefreshSkew` of its expiry is refreshed once per session per instance; the
new ticket is written with a compare-and-set on the row's `TokensVersion`, and an instance that
loses it adopts the winner's. A refused refresh ends the session. The identity server rotates the
refresh token on each redemption and accepts a spent one again only within its reuse leeway (thirty
seconds by default), so the refresh keeps every retry of a token that may be spent inside it:

| Timing | Value | What it bounds |
| --- | --- | --- |
| Redemption deadline | 5 s | One redemption, metadata read included (a cold read the framework does not cancel too). |
| Retries, and the pause before each | 2, 1 s | A redemption that may have spent the token (the deadline after sending, a cut-off or malformed answer), and a failed write of redeemed tokens. |
| Retry window | 12 s | The latest a retry is sent after the first attempt: (5 s + 1 s) x 2, under half the leeway. |
| A request's wait | 5 s | How long a request waits on its session's refresh before it is served on its current tokens. |
| Backoff | 20 s | A refresh put off: the token never reached the identity server, or the retries are spent. |

Tokens the identity server issued are never dropped: an identity token signed by a key its metadata
still does not list after one re-read is stored with the session's current claims
(`SessionRefreshClaimsKept`), and tokens the catalog cannot store are kept on the instance and
stored by the session's next refresh there. An identity server that cannot be reached keeps the
session for `MaxAuthorityOutage` past the access token's expiry. A sign-in that returns to the root
lands on the user's one live tenant when there is exactly one. The identity server's return from a
global sign-out (`/signout-callback-oidc`) always lands on `/signed-out`. A global sign-out whose
identity server cannot be reached, or names no end-session endpoint, signs out locally and logs
`BffGlobalSignOutUnavailable`.

`POST /bff/backchannel-logout` validates the logout token (issuer, audience, `logout+jwt`, the
back-channel event, no nonce, a recent `iat`) and deletes the sessions of its `sid`, or of its
`sub` when it names no session. A sign-out, a back-channel logout, a refused refresh and a sign-in
over an existing session tell every `ISessionTerminationListener` the ended handles; the last says the
session was replaced, once its row is gone and before the answer brings the new cookie.

`SessionSweepService` deletes rows expired for a day, every `SweepInterval`.
`MembershipReconcileService` rebuilds every active tenant's membership hints from its users five
minutes after the registry's first snapshot and then every `Tellma:Tenancy:MembershipReconcileInterval`.
Both keep their schedule as due times, each an interval after the last one, so neither a run's length
nor a wait that starts late moves the later runs; a run that overruns whole intervals is followed by
one run at once.
The catalog's application lock keeps two instances' runs from overlapping, not from both running:
each instance's timer runs on its own, so each may run once per interval. A run is idempotent, so a
second one over unchanged users changes no row.

## Realtime

`TellmaHub` at `/{tenantId}/hub` is a server-to-client channel of client events: it declares no
method a client can invoke, so every invocation and stream is refused (`connects{outcome=
invocation-refused}`), and it accepts the JSON protocol alone, with frames of at most 4 KB, no
detailed errors, and the keep-alive and client timeout of `Tellma:Realtime`.

| Option | Default | Rule |
| --- | --- | --- |
| `Enabled` | `true` | Off: no hub is mapped (the negotiate answers 404), the publisher and the status are Core's null ones, and the hosting check passes. |
| `KeepAliveInterval` | 15 s | Above zero. |
| `ClientTimeoutInterval` | 150 s | At least twice the keep-alive. |
| `ExpectedInstances` | 1 | At least one; above one without a backplane, the hosting check warns. |

**The front door.** The hub's endpoints are a member's reads on the `Hub` group, stamping no
activity and renewing no session. The tenant middleware runs the access guard, then one guarded
batch's prologue (the user is still active in the tenant's own database, whatever the membership
cache says), and only then adds the hub identity (`tellma_tid`, `tellma_uid`, `tellma_sh`) to the
principal. The negotiate and the connect each pass it; the framework closes a connection when the
session's ticket expires. The hub reads the claims from the connection's principal, never from its
request context, which SignalR leaves tenantless: a connection without each claim exactly once is
refused. A refusal counts `connects{outcome=refused}` and logs `HubConnectionRefused` with its
problem code, and so does a hub request that authentication (`unauthenticated`), authorization or
the CSRF control (`csrf-rejected`) answered 401 or 403 before the door. A server failure at the
door (an answer of 500 or above: an unreachable catalog or tenant database, a schema behind) is no
refusal, and is left to the error handling, so an outage does not read as clients turned away.

**Groups.** A connection joins `t{tid}`, `t{tid}.u{uid}`, `t{tid}.s{subject}` and `t{tid}.x{handle}`,
every one its tenant's, so the same user or session in another tenant shares no group. The
publisher sends an event to the scope's tenant group, or to the user groups it names in that tenant.

**Closes.** `HubConnectionTracker` holds the instance's connections. A session that ends, a session
that a sign-in in the same browser replaced, a user whose access to a tenant is revoked, and a tenant
that is suspended, retired or leaves the registry each send `session.ended` (`session-terminated`,
`session-replaced`, `access-revoked`, `tenant-unavailable`; the first two with the session's handle,
`sessionHandle`, so a client that already holds a newer session tells them apart) to the
instance's own connections concerned, one by one ahead of their abort, and then abort them; any
other tenant-state change sends `cache.changed` with the `tenant` tag to the tenant's connections
on the instance and closes nothing. A session's end and a revoked access are recorded on one
instance, so in a mode that reaches every instance they also go to their group (`GroupExcept` the
instance's own), in every tenant the subject belongs to; a tenant's state change runs on every
instance, so each tells its own connections alone. The sends run side by side and each stands
alone, waiting at most two seconds: one that fails or stalls leaves the others told and delays no
abort past that bound. An ended session's tenants are told side by side too, 32 at a time, so a
sign-in that replaces a session waits for one bound, not one per tenant. A close is remembered, so a
connection whose front door passed before it is told `session.ended` with the close's reason and
refused at its connect: for five minutes on Azure SignalR Service, the life of a negotiate's service
token, and for ten seconds self-hosted, where the connect passes the front door itself, so a user
reactivated at once is admitted again within seconds. With `Enabled` false the tracker does nothing.

**Hosting modes.** `AddTellmaRealtime(configure)` hands the SignalR builder to the hosting bundle:
in-process by default, Azure SignalR Service from the Azure web defaults, or a Redis backplane.
`host.realtime-hosting` fails an unknown lifetime manager, a configured
`Azure:SignalR:ConnectionString` the hub does not run on, an Azure application name other than the
deployment's (`RealtimeApplicationName`) or a deployment id that cannot name one (it must start
with a letter), and an in-process hub with `Tellma:Jobs:Enabled` false
(the job worker's events would reach no connection); it warns, without failing, when App Service
or `ExpectedInstances` says several instances share no backplane.

The meter `Tellma.Core.AspNetCore` carries `tellma.realtime.connections` (by `mode`),
`tellma.realtime.connects` (by `outcome`), `tellma.realtime.closes` (by `reason` and `told`, whether that connection's own `session.ended` reached the transport first) and
`tellma.realtime.events` (by `event`); `infra/monitoring/realtime` holds the alert queries.

## CSRF

Every cookie-authenticated request runs through one control after authorization. A request that
may change data must come from the distribution's own origin (`Sec-Fetch-Site`, `Origin` or
`Referer`), carry `Tellma-Client: <name>/<version>` with a configured name and a version of 1 to
128 visible ASCII characters (the bound the composition holds the distribution version to), and
send JSON unless the endpoint accepts binary bodies. Safe methods and the hub's negotiate answer to the origin rules
alone. Bearer and anonymous endpoints are exempt, and so is the in-proc identity engine, whose
forms carry its own antiforgery token.

## Tests

`test/core/Tellma.Core.AspNetCore.Tests` hosts the real pipeline on a test server over a fake tenant
catalog, in-memory session rows and a fake identity server's back channel, and the in-proc mode over
the real engine. The session statements, the compare-and-set and the application lock run against
SQL Server in `test/core/Tellma.Core.IntegrationTests`.
