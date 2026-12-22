# Tellma.Core.Mcp.IntegrationTests

SQL Server tests (`Category=Integration`) of the Tellma Tenant MCP server, end to end through the
composed web host of the Acme reference distribution: an SDK client holding an access token of a
test issuer drives `/{tenantId}/mcp` as an agent does, over databases Acme's migrator created.

## The deployment

One deployment serves every class over the tenant (`McpDeployment`, the `mcp-suite` collection's
fixture), so the CI job pays for one SQL Server container and one `migrate`:

- the Acme catalog and its two Development tenants, migrated from an empty server: tenant 1 live,
  and tenant 2 set `ReadOnly` before any host starts;
- the members Development seeds: the administrator; the centers reader (a read filtered to some
  centers, no save, no delete); and the sales member, whom one case deactivates while the hosts
  run and no other case uses;
- rows the suite adds to the live tenant before any host starts: an editor (read and save of the
  centers, no delete); a member whose preferred language is Arabic (read, save and delete of the
  centers); another such member under one grant over `Name`, which admits nothing, beside one over
  a slot; and a role held by no one with more permissions than a child window shows;
- two Acme web hosts over the same databases, each trusting the test issuer beside its own engine
  (`PostConfigure<JwtBearerOptions>`), sharing one data-protection key ring folder, and issuing and
  checking confirmations over one `FakeTimeProvider`, each with its own record of the tokens it
  honoured; the second caps a tool's result at 2,000 characters, so a page of centers passes it;
- the suite's own feature (`McpSuiteFeature`), composed into both hosts beside Acme's: a
  confirmation raised by a center rule for a code beginning `FLAG-`; `drill`, a destructive API
  action on the centers any member may run, which writes nothing and counts its runs; and
  `guarded-drill`, a destructive API action secured by the centers' delete. It adds no entity,
  column or securable, so the model the migrator made is the hosts'.

The classes run one at a time: they share the fake clock, which one case advances, and the centers.

| Folder | Covers |
|---|---|
| `Endpoint/` | The bearer rules: no token and a public-API token each `401` naming the tenant's `resource_metadata`; another tenant's token, a token naming a second audience, and an expired one `401 invalid_token`; no `tellma_api` scope `403 insufficient_scope`; an unlisted browser `Origin` `403`; a `GET` `405`; the protected-resource metadata. The front door: a member service account refused as `individual-required`; a non-member, a person or a service account, holding a valid token and answered the `404` of a missing tenant; and a member whose read runs, deactivated in the tenant's database while the host runs, refused by the same client's next call with the same token, then answered that `404` for every read, write and fresh connection. |
| `Tools/` | The eight tools in their fixed order with their hints; each tool against the live tenant: `whoami`, `describe`, `query`, `aggregate` and `get`; a center inserted, read, updated with the stamp it read, refused as `concurrency-conflict` with the instruction to re-read when resent stale, deactivated (then left out of a query unless `includeInactive`) and activated; an API action with its body; a preview and the delete it confirmed. The read tools' shapes: `whoami`'s structured content, equal to its text, and no other tool's; `describe` narrowed by `search`; a child entity queried; an absent id reported; an unknown entity `bad-request`; `tellma://queryex/syntax` read over the wire. A page past the second host's cap cut at a row boundary with `truncated: true` and its guidance; a role's permissions returned in a window with their total, the rest paged with `collection` and `skip`. A member who prefers Arabic reading a refused save's validation messages in English and a delete preview's names in Arabic. The characters each tool's result carried (`tellma.mcp.result.chars`) are collected per tool and written to the test's output, so every run records them. |
| `Safety/` | The confirmed delete: a preview deleting nothing, a token of another record's preview refused as `confirmation-invalid` with a fresh preview, the right token deleting, a spent token confirming nothing, a hand-made token refused as malformed with a fresh preview, a tree's descendants counted and taken, a client declaring form elicitation asked within the call and deleting only on accept, a member without the grant, and the editor who may save but not delete, refused before any preview. A destructive action (`drill`): a preview running nothing, the token running it once, a replay on the same instance refused as used while the other instance accepts it once, a token for other input refused as a mismatch and one past its lifetime as expired, and a client declaring form elicitation asked within the call, with no preview or token (a decline running nothing, an accept running it once); `guarded-drill`'s preview refused to the editor. A warning: answered with its key, text and a token; the token with other records refused as a mismatch and saving nothing, whether or not they would raise a warning, and left unspent, an expired token among them, and so for the token of a delete's preview or of another user; the same call with the token saving; `warned-drill`, an action that is not destructive, held to the same, and warned about afresh with a used or malformed token, naming why. Access: a read-only tenant's reads run and an action it admits runs while a save is `tenant-read-only`; a user's save, invitation, credentials and deactivation refused as `sensitive-operation` and never described; a member without the grant refused a save. |
| `Live/` | `Live=true`: against the identity server named by `TELLMA_MCP_LIVE_AUTHORITY`, the discovery document naming the authority as issuer with signing keys; and an Acme deployment of its own whose bearer reads its metadata from that server, its tenant endpoint answering its own challenge, naming the tenant's `resource_metadata`, to no token, to a token under the live issuer's name signed by another key, and to a token naming another issuer. Skipped, naming the variable, when it is unset. |

## Running

```bash
dotnet test test/core/Tellma.Core.Mcp.IntegrationTests --filter "Category=Integration&Live!=true"
```

The suite starts a SQL Server container through Testcontainers, or uses the server named by
`TELLMA_TEST_SQL`. Pull-request CI runs it with every other integration suite and leaves out the
`Live=true` cases; the nightly tier runs it on Windows against LocalDB, and the nightly workflow's
`mcp-live` job runs the `Live=true` cases once it is switched on.

```bash
TELLMA_MCP_LIVE_AUTHORITY=https://id.example.com dotnet test test/core/Tellma.Core.Mcp.IntegrationTests --filter "Live=true"
```
