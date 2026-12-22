# Tellma.Core.Mcp

The Tellma Tenant MCP server: one stateless Streamable HTTP MCP endpoint per tenant at
`/{tenantId}/mcp`, built on the official MCP C# SDK, through which an agent (Claude, ChatGPT, Cursor,
Codex) reads and changes a tenant's data under the signed-in user's own permissions. A distribution's web host
composes it from its `composeWeb` delegate; the migrator never does, because the server adds no
entity, securable or table.

```csharp
builder.AddTellma(AcmeComposition.Slug, AcmeComposition.Compose, tellma =>
{
    tellma.AddMcp();                                                   // the platform's tools
    // tellma.AddMcp(m => m.ToolTypes.Add(typeof(CreditExposureTools)));  // plus a distribution's own
});
```

`MapTellma` maps the endpoint among the tenant surfaces, and the distribution information document
announces it as the `mcp` surface.

## What a request goes through

1. **The bearer.** The platform's `Tellma.Bearer` scheme validates the token. Its audience must be
   exactly the tenant's resource, `{PublicOrigin}/{tenantId}/mcp`, so a token for another tenant or
   for the public API is refused. A missing or invalid token answers 401 with
   `WWW-Authenticate: Bearer resource_metadata="…"`, pointing the client at the tenant's
   protected-resource metadata, from which it discovers the identity server; a token without the
   `tellma_api` scope answers 403 `insufficient_scope`.
2. **The tenant.** The tenant middleware binds the tenant and the principal as for any tenant
   surface: an unknown tenant is 404.
3. **The front door.** It runs once per request, ahead of everything else that answers one: the
   caller's membership and the request context first, then the tenant's state, then the rate limit.
   A caller who is no active member is answered the 404 of an unknown tenant for every request, the
   tools' list, a foreign origin and a malformed body included. A member the door refuses (the
   state, the rate, a service account) is told so by an `isError` tool result, while the handshake
   and the list answer without the tenant's name.

   The door's connection may be one this instance holds in its cache, which a deactivation committed
   elsewhere has not reached. A request other than a tool call therefore confirms the membership
   against the tenant's users before it is answered, in one round trip unless the connect just made
   it. A tool call is confirmed by the first batch it runs; one that runs none (a refusal by a write
   gate, a description) sends the round trip before it answers, and a caller deactivated meanwhile
   gets an `isError` result with status 404 and no tenant's name, unless the write they sent committed
   or may have: that answer stands, so nobody takes it for a refusal. A distribution's own tool and a
   mutating API action are confirmed before they run, since they may write through batches that
   verify nobody.
4. **The origin.** A request without `Origin` (a native client) passes; a browser origin must be in
   `Tellma:Mcp:AllowedOrigins` (`https://claude.ai` and `https://chatgpt.com` by default), or the
   request is refused with 403. The endpoint answers no CORS preflight.
5. **The limits.** A tool call then takes the permits its work takes over the web surface, from the
   same partitions: the action's own policy when `tellma_action` runs one that declares it (an
   export, an import, a coded report, always in the interactive lane), then `tellma-user`, then
   `tellma-tenant`. They are held until the answer is written. A refusal is an `isError` result with
   the code `rate-limited` and `retryAfterSeconds`, and leaves a confirmation the call carried
   unspent. A call that waits in a report's queue holds no tenant permit, and its wait counts
   towards `ToolTimeout`.
6. **The tool call.** The tool runs in the request's cultures. Messages reach the model in `Tellma:Mcp:MessageLanguage`
   (English by default) with Gregorian dates; display names stay in the user's content language.
   Whatever a tool lets escape is mapped exactly as the web surface maps it and answered as an
   `isError` result carrying the same `code`, `detail`, `errors` and `errorDetails`.

The rate limit (`ToolCallsPerMinutePerUser` per tenant and subject) and the per-call timeout
(`ToolTimeout`) are the host's own `mcp` policies, fed from these options. The rate is charged once
per request, at the front door, beside the limits of step 5; a request the origin check or the SDK
then refuses is charged too.

## The tools

The tool list is static and the same for every caller; permissions are evaluated on every call and
reported by `tellma_whoami`, never by hiding tools. Every input schema is a closed JSON Schema
2020-12 object, and every tool declares `openWorldHint: false`.

| Tool | Does |
|---|---|
| `tellma_whoami` | The caller, the tenant (with its category: live or sandbox), the permission matrix per entity, and the version tags. The only tool with an output schema and structured content. |
| `tellma_describe` | The catalogue of entities (narrowed by `search`), or one entity's columns (a multilingual group's own name, which queries read in the reader's language and no save writes, before its numbered slots), navigations and the columns reachable through them, child collections, operations, actions with their argument schemas, and example filters. Entity descriptions are cached per tenant, entity and language under the tenant's settings tag. |
| `tellma_query` | Rows of a stack or a child entity through the stack's service or the child query service, as a Markdown table or JSON objects, truncated row by row under `MaxToolResultChars`. |
| `tellma_aggregate` | Grouped totals computed in the database. |
| `tellma_get` | Whole records by id, each child collection cut to a window at every depth before any JSON is written, or one window of one record's collection. Each piece is written bounded by the room left, so the work follows what the result shows, never what was loaded, and the trailing lines always fit under `MaxToolResultChars`. |

| `tellma_save` | Inserts and updates records of one stack, sent as JSON objects as `tellma_get` returns them, through the stack's save with its stamps always compared (`Concurrency=Check`, `Source=Agent`). A stale record is a `concurrency-conflict` the agent resolves by reading again. |
| `tellma_delete` | Deletes records by id, all or nothing, or a tree's records with their descendants, only with a confirmation from a preview. |
| `tellma_action` | Runs one of a stack's actions: `activate`, `deactivate`, an entity action (single-target by `id`, otherwise by `ids`), or an API action with its body in `input`. A destructive action is confirmed as a delete is. |

The reserved names of `McpToolNames` are not served yet. A distribution's tool may not take the
`tellma_` prefix; a startup check refuses one that does.

## Write safety

- **Refusals before any service call.** A stack whose agent exposure is read-only, or an action
  whose own exposure is, answers `agent-read-only` for a save, a delete and every mutating action,
  and `tellma_describe` flags exactly those actions as not served over MCP; a hidden stack or
  action is answered as an unknown one. A sensitive operation (a user's save, invite or credentials, a role's save, the
  general settings, a schedule's save) answers `sensitive-operation`: it is the web app's alone,
  whatever the caller's grants. So does every save, delete and entity action of an entity whose
  read is sensitive, since each relies on its stored rows, and every API action that asks for one of
  those securables of its own stack, as an import asks for the save; `tellma_describe` and
  `tellma_whoami` leave the same ones out. A read-only or frozen tenant refuses every write but an action
  allowed there, as the web surface does.
- **Confirmations.** A delete, a destructive action, or a call that raises a warning returns a
  `confirmation` token, valid for `ConfirmationLifetime`, with a preview (the records' names and
  count, and the descendants a tree delete takes) or the warnings; a preview is issued only to a
  caller holding the operation's grant, so one without it is refused before any token or form. The
  token is protected by the
  host's data-protection ring and bound to the subject, the tenant, the tool, the entity, the
  action, a SHA-256 of the ids and the call's canonical input, and `withDescendants`. It is
  single-use per process: a bounded in-memory set of consumed tokens refuses a replay, while
  another instance over the same ring accepts it once within its lifetime. A delete or a
  destructive action with a token for another call, or one used or expired, answers
  `confirmation-invalid` with a fresh preview. A save or any other action with a token for another
  call (its records or input changed since the warning) answers `confirmation-invalid` with
  `arguments.reason` `mismatch` and writes nothing, even when the changed call would raise no
  warning: it is sent again without the token, and warns afresh if it should. The refused token is
  not spent, so the call the user confirmed still goes through with it. A used, expired or
  malformed token on such a call confirms nothing: a warning is answered afresh, naming the reason
  as `refusedConfirmation`. A valid token confirms the warnings it was issued for, and only those.
- **Asking within the call.** A client that declares form elicitation and supports multi-round-trip
  requests is asked to confirm a delete or destructive action within the call; the token travels
  as the request's state, and a refusal deletes nothing. The stateless transport has no
  `initialize` handshake, so the capability is read from the request's own `_meta`.

The resource `tellma://queryex/syntax` is the Queryex reference in Markdown
([Resources/queryex-syntax.md](Resources/queryex-syntax.md)).

## Layout

| Folder | Holds |
|---|---|
| `Hosting/` | The route behind the front door and the origin check, the door's per-request decision and the membership's confirmation, the server's identity and instructions, the request filters and the tool-name check. |
| `Authentication/` | The bearer events that check the tenant audience (exactly one `aud` value, the tenant's resource) and write the MCP challenges. |
| `Tools/` | The tools, their argument reader and schema builder, the entities they reach, the write gates and the confirmation flow the write tools share. |
| `Describe/` | The catalogue and entity descriptions, and their cache. |
| `Rendering/` | The row and record renderings under the character cap, the record shapes that name each collection to window, the bounded JSON writer that stops once its room is spent, and `ReportMarkdownWriter`, which writes a report's flat sheet as one table under a legend naming each header's path, display and calendar, every value in the invariant encoding (numbers ungrouped, ISO dates, an instant in the tenant's zone, a month as `2026-03` in its calendar, a name as its number). No tool calls it yet. |
| `Observability/` | The `Tellma.Core.Mcp` meter (`tellma.mcp.tool.calls`, `tellma.mcp.tool.duration`, `tellma.mcp.result.chars`) and the log messages. |
| `Confirmations/` | The confirmation tokens: issued, bound to a call, honoured once, and the canonical hash of a call's ids and input. |
| `Resources/` | The Queryex syntax resource. |

## Options (`Tellma:Mcp`)

| Option | Default |
|---|---|
| `MaxToolResultChars` | 60,000 |
| `DefaultTop` / `MaxTop` | 50 / 500 |
| `DefaultChildTop` / `MaxChildTop` | 50 / 500 |
| `MaxIdsPerCall` | 100 |
| `MessageLanguage` | `en`; empty for the user's own |
| `ToolCallsPerMinutePerUser` | 120 |
| `ToolTimeout` | 60 seconds |
| `ConfirmationLifetime` | 5 minutes |
| `ListTtlMs` | 300,000 |
| `AllowedOrigins` | `https://claude.ai`, `https://chatgpt.com` |
| `ToolTypes` | none; set in code only |
