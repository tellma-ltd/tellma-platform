# Tellma.Core.Mcp.IntegrationTests

SQL Server tests (`Category=Integration`) of the Tellma Tenant MCP server, end to end through the
composed web host of the Acme reference distribution: an SDK client holding an access token of a
test issuer drives `/{tenantId}/mcp` as an agent does, over databases Acme's migrator created.

## The deployment

One deployment serves every class (`McpDeployment`, the `mcp-suite` collection's fixture), so the
CI job pays for one SQL Server container and one `migrate`:

- the Acme catalog and its two Development tenants, migrated from an empty server: tenant 1 live,
  and tenant 2 set `ReadOnly` before any host starts;
- the members Development seeds: the administrator; the centers reader (a read filtered to some
  centers, no save, no delete); and the sales member, deactivated before any host starts;
- two Acme web hosts over the same databases, each trusting the test issuer beside its own engine
  (`PostConfigure<JwtBearerOptions>`), sharing one data-protection key ring folder, and issuing and
  checking confirmations over one `FakeTimeProvider`, each with its own record of the tokens it
  honoured;
- the suite's own feature (`McpSuiteFeature`), composed into both hosts beside Acme's: a
  confirmation raised by a center rule for a code beginning `FLAG-`, and `drill`, a destructive API
  action on the centers that writes nothing and counts its runs. It adds no entity, column or
  securable, so the model the migrator made is the hosts'.

The classes run one at a time: they share the fake clock, which one case advances, and the centers.

| Folder | Covers |
|---|---|
| `Endpoint/` | The bearer rules: no token and a public-API token each `401` naming the tenant's `resource_metadata`; another tenant's token, a token naming a second audience, and an expired one `401 invalid_token`; no `tellma_api` scope `403 insufficient_scope`; an unlisted browser `Origin` `403`; a `GET` `405`; the protected-resource metadata. The front door: a service account refused as `individual-required`, and a non-member and a deactivated member, each holding a valid token, learning no tenant and refused every read and write. |
| `Tools/` | The eight tools in their fixed order with their hints; each tool against the live tenant: `whoami`, `describe`, `query`, `aggregate` and `get`; a center inserted, read, updated with the stamp it read, refused as `concurrency-conflict` with the instruction to re-read when resent stale, deactivated and activated; an API action with its body; a preview and the delete it confirmed. The characters each tool's result carried (`tellma.mcp.result.chars`) are collected per tool and written to the test's output, so every run records them. |
| `Safety/` | The confirmed delete: a preview deleting nothing, a token of another record's preview refused as `confirmation-invalid` with a fresh preview, the right token deleting, a spent token confirming nothing, a tree's descendants counted and taken, a member without the grant refused before any preview. A destructive action (`drill`): a preview running nothing, the token running it once, a replay on the same instance refused as used while the other instance accepts it once, a token for other input refused as a mismatch and one past its lifetime as expired, and a client declaring form elicitation asked within the call. A warning: answered with its key, text and a token; the token with other records refused with a fresh warning; the same call with the token saving. Access: a read-only tenant's reads run and an action it admits runs while a save is `tenant-read-only`; a user's save, invitation, credentials and deactivation refused as `sensitive-operation` and never described; a member without the grant refused a save. |
| `Live/` | `Live=true`: against the identity server named by `TELLMA_MCP_LIVE_AUTHORITY`, the discovery document naming the authority as issuer with signing keys, and a token signed by another key or naming another issuer failing validation against them. Skipped, naming the variable, when it is unset. |

## Running

```bash
dotnet test test/core/Tellma.Core.Mcp.IntegrationTests --filter "Category=Integration&Live!=true"
```

The suite starts a SQL Server container through Testcontainers, or uses the server named by
`TELLMA_TEST_SQL`. Pull-request CI runs it with every other integration suite and leaves out the
`Live=true` cases; the nightly workflow's `mcp-live` job runs those once it is switched on.

```bash
TELLMA_MCP_LIVE_AUTHORITY=https://id.example.com dotnet test test/core/Tellma.Core.Mcp.IntegrationTests --filter "Live=true"
```
