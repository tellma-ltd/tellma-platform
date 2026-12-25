# Spec: Distribution Host and Multi-Tenancy

- **Author:** Ahmad Akra
- **Date:** 4 September 2026

**Status:** Implemented. This spec is kept in line with what ships and with what has been decided.

## Context

A Tellma distribution is a deployable ASP.NET Core application that composes the platform's Core
packages, zero or more module packs, and its own entities and logic, and serves many tenants — each
tenant one SQL Server database — behind one public origin. This spec ships the skeleton every later
CRUD-stack spec plugs into: the reference distribution `distributions/acme/` with its composition
library and its Web and Migrator projects, the `AddTellma` composition root and feature contract,
tenant routing and the tenant state model, the catalog database and the in-memory tenant registry,
per-tenant connection resolution without per-tenant secrets, the immutable request context and the
tenant scope for background work, the distribution's own BFF session over the shared OpenID Connect
authority of spec 0003, the CSRF posture of the cookie-authenticated JSON surface, the provisioning
seam and the migrator commands, and the distribution's information, health and admin surfaces.

It builds on four earlier specs. Spec 0001 supplies the table types the catalog and the membership
reconciliation ride on, and the `EXECUTE ON TYPE` grants the migrator emits. Spec 0003 fixes the
distribution's role as a confidential relying party (BFF cookie, refresh-anchored liveness,
back-channel logout by `sid`, the `401 insufficient_user_authentication` step-up challenge) and the
in-proc identity mode a standalone deployment runs. Spec 0007 requires every host to register
`ISandboxContext` explicitly and defines `DeploymentIdentity`. Spec 0008 §10.6 defines `today()` as
the current date in the tenant's zone, which fixes how the request context binds time.

The sibling specs written alongside this one consume what it defines. Spec 0012 opens every tenant
connection through this spec's `ITenantConnectionProvider` or `ITenantConnectionFactory`; spec 0014
fills the request context's `UserId` through the connect initializer at `Order` 100 and spec 0013
fills its locale at `Order` 200; spec 0015 reads `RequestContext` in every service; spec 0016
projects endpoints onto the route groups `MapTellma` returns and maps this spec's exceptions to
problem details; spec 0017 mounts the blob endpoints on the `Blobs` group; spec 0018 ships the first
feature (`GlFeature`) and the first provisioning step; spec 0020 is the only background caller of
`ITenantScopeFactory`; spec 0021's hub implements this spec's two listeners.

Deliberately left to later specs: everything a tenant database contains (spec 0012 onward), the
endpoint projection and the MCP tools (spec 0016), self-serve provisioning beyond a trigger seam,
sandbox cloning, and the manifest generator, Builder tool and bypass analyzer of the full
feature-composition design. The identity-server amendments the MCP surface needs come first, in
spec 0010 Part A.

Other specs that carry parts of this design:

- spec 0024 §6 — the SPA hosting rules `MapTellma` implements (§5.1);
- spec 0024 §8.1 and §9.3 — the client side of the profile cookie and the launch redirect that
  reads the membership list (§3.8, §5.5);
- spec 0013 §7.3 and §9.2 — the regioned language codes `Languages` takes and the culture's
  region (§1.3, §4.1);
- spec 0024 §3.2 — the client metadata `emit-client-assets` writes (§6.1) and `TellmaRoutes`, the
  reserved words the endpoint audit reads (§5.3);
- spec 0026 §6, §12.3 and §12.7 — the client telemetry relay, the support-request alert (§9) and
  the admin support-request routes `MapTellma` maps (§5.1, §5.9);
- spec 0021 §6.1 — the hub claims the tenant middleware adds on a `Hub` request (§4.3);
- spec 0010 §A.11 — the identity database's collation and migrations, and the store check an
  in-proc host runs (§5.7, §6.7);
- spec 0010 §G.1 — the builder call behind `TenantMembershipList.Subject`'s collation (§7.3).

Server pieces whose owning section sits in a client spec:

- spec 0025 §1 — `ClientSyncService` and `client/sync`;
- spec 0026 §12.3 — the support-request stack;
- spec 0029 §1, §2.1, §5.2 and §9 — `EntityClientAssetContributor`, `DisplayNames` and the
  display-name rendering rule, and `QueryexService` (`queryex/discover`);
- spec 0032 §12 — the settings, users, jobs and emails changes and the securables section's label
  chains.

## Goals / Non-goals

**Goals**

- Ship `Tellma.Core.AspNetCore` and `Tellma.Core.Migrator`, grow `Tellma.Core` into the
  host-agnostic composition root and tenancy runtime, and place every contract a module or
  distribution names in `Tellma.Core.Abstractions`.
- Ship the reference distribution `distributions/acme/` in the shape a customer distribution
  repository takes, deployable as the platform's smoke deployment, with `Program.cs` reduced to
  three platform calls.
- Ship feature composition at minimal fidelity: a BCL-only feature contract, `Requires` edges,
  data-only contribution items realised by Core, and two aggregated gates that report every problem
  at once.
- Ship the catalog database, the tenant registry with a bounded staleness, the tenant state model
  with its verdict table, connection resolution through credential profiles, the `tellma_app`
  database role, and the secrets policy every host obeys.
- Ship the request context, its two writers, the tenant access guard, and the tenant scope factory
  background work rebinds through.
- Ship the distribution's session subsystem: the catalog-backed ticket store, compare-and-set token
  refresh, the back-channel logout receiver, the BFF endpoints, per-surface authentication schemes
  and policies, the CSRF middleware, the step-up challenge, and the endpoint audit that makes an
  unsecured endpoint a startup failure.
- Ship the migrator commands, the provisioning-step seam and its completion table, the platform
  steps' ordering, and the local-development story from a fresh clone.
- Ship `/api/distribution-info`, `/health/live`, `/health/ready`, the minimal admin surface, and the
  per-tenant MCP endpoint topology with its protected-resource metadata document.

**Non-goals (explicitly out of scope)**

- **Tenant database contents** — entity bases, `TellmaDbContext`'s surface beyond registration,
  the batch executor, the emitter (spec 0012).
- **The connect prologue and the securables registry** — the connect initializer's statement, the
  permission cache, `SecurableEndpointMetadata` (spec 0014).
- **Endpoint projection, wire shapes, problem-details bodies, limits, the MCP tools** (spec 0016);
  this spec fixes only the route groups, the schemes and policies, the CSRF rules and the MCP
  endpoint's topology and audience.
- **Locale negotiation and tenant settings** (spec 0013); this spec reserves the context members
  that initializer fills.
- **The hub, its groups and events** (spec 0021); this spec defines the listeners the hub
  implements, the `Hub` route group and its front door (§4.3).
- **Job scopes' contents and the worker** (spec 0020); this spec defines the scope factory and the
  snapshot the worker composes.
- **Self-serve provisioning, sandbox cloning, the manifest source generator, the Builder tool,
  the bypass analyzer, `Recommends`/`Excludes`/slots** — later releases.
- **Identity-server changes** — spec 0010 Part A's (listed in §5.9). They are prerequisites of the
  MCP surface, of sandbox invites and of any caller of the admin surface, not of this spec's
  definition of done.
- **The client** — the SPA's boot, launch redirect, session handling and caches (specs 0024 and
  0025); this spec serves the SPA and the endpoints it calls.
- **The distribution template** — `dotnet new tellma-distribution` scaffolds a distribution's
  server and client projects together. A later distribution-tooling spec owns it; this spec fixes
  the shape it scaffolds (§1.2).

## 1. Placement and architecture

### 1.1 Packages and dependency edges

Contract blocks are C# sketches: names and shapes are normative; `using` directives, XML
documentation, cancellation-token parameters, method bodies and accessibility details are omitted,
so a block is never pasted into code. SQL statements are the exact shape to emit.

| Package | Location | References | Owns from this spec |
|---|---|---|---|
| `Tellma.Core.Abstractions` | `src/core/Tellma.Core.Abstractions/` (existing) | `Tellma.Core.Queryex` only | namespaces `.Tenancy` (§3, §4) and `.Composition` (§2): every enum, record and contract a module or distribution names; the three exceptions of §4.6; `TenancyTelemetryNames` and `HostTelemetryNames`; `Hosting.DatabaseCollations` (§6.7) |
| `Tellma.Core` | `src/core/Tellma.Core/` (existing, grows) | `Tellma.Core.Abstractions`, `Tellma.Core.EntityFrameworkCore`, `Microsoft.EntityFrameworkCore.SqlServer`, `Microsoft.EntityFrameworkCore.SqlServer.HierarchyId`, `Microsoft.Data.SqlClient`, `Microsoft.Extensions.*`, `Microsoft.AspNetCore.DataProtection.Abstractions`, `Cronos`, `DocumentFormat.OpenXml`, `MessageFormat` | `Tellma.Core.Composition` (the composition pipeline, `TellmaBuilder`, realizers, `TellmaStartupGate`, `CoreFeature`, `TellmaLinks`), `Tellma.Core.Tenancy` (`CatalogDbContext`, `CatalogMigrations`, registry, catalog, connection factories, holder, guard, scope factory, `TenantSandboxContext`), the `Tellma.Core.Data.TellmaDbContext` model |
| `Tellma.Core.AspNetCore` | `src/core/Tellma.Core.AspNetCore/` (new) | `Tellma.Core`, `FrameworkReference Microsoft.AspNetCore.App`, `Microsoft.AspNetCore.Authentication.OpenIdConnect`, `Microsoft.AspNetCore.Authentication.JwtBearer`, `Serilog.AspNetCore`, `OpenTelemetry.*` | `AddTellma(WebApplicationBuilder)`, `UseTellma`, `MapTellma`, the BFF and session store, CSRF, tenant middleware and access filter, the endpoint audit, route groups, `/api/distribution-info`, health, the admin surface, `SessionSweepService`, `MembershipReconcileService`, Data Protection and forwarded headers |
| `Tellma.Core.Migrator` | `src/core/Tellma.Core.Migrator/` (new) | `Tellma.Core`, `Tellma.Core.EntityFrameworkCore.Design`, `Microsoft.EntityFrameworkCore.Design` | `TellmaMigrator`, the platform-owned catalog migrations (`catalog.__EFMigrationsHistory`) and their `CatalogDesignTimeFactory`, `TellmaDesignTimeDbContextFactory<TContext>`, the commands of §6.1 |
| `Tellma.Defaults.Azure` | `src/defaults/Tellma.Defaults.Azure/` (new) | `Tellma.Core`, `Tellma.Core.Email`, `Tellma.Connector.AcsEmail.Adapter`, `Tellma.Connector.SendGrid.Adapter`; spec 0017 adds `Tellma.Core.Imaging` and `Tellma.Connector.AzureBlobs.Adapter` | `UseAzureDefaults(TellmaBuilder)`: email, Azure blobs and imaging in one call (§1.3) |
| `Tellma.Defaults.Azure.AspNetCore` | `src/defaults/Tellma.Defaults.Azure.AspNetCore/` (new) | `Tellma.Core.AspNetCore`, `Tellma.Core.Webhooks`, `Azure.Extensions.AspNetCore.DataProtection.Blobs`, `Azure.Extensions.AspNetCore.DataProtection.Keys`; spec 0021 adds `Microsoft.Azure.SignalR` | `UseAzureWebDefaults(TellmaBuilder)`: webhook receivers, the Data Protection key ring and the Azure SignalR backplane, web host only (§1.3) |

`Tellma.Core` carries the data-access, pipeline, access, settings, blobs, Excel, jobs and
notifications runtimes of the sibling specs as namespaces; it takes no ASP.NET dependency (the Data
Protection abstractions package carries no framework reference), so the migrator and any worker host
compose it without the web stack. `Tellma.Core.AspNetCore` and `Tellma.Core.Migrator` are adapters
of `Tellma.Core`, not optional peers; the migrator package is the migration host — the command
runner, the locks and fan-out, the provisioning-step runner, the grant recomputation and the
design-time factory — and carries pre-generated migrations for the catalog alone, because no
distribution contributes to the catalog schema and every catalog must be identical for the identity
engine's schema to sit beside it; the tenant model's migrations, core, packs and distribution tables
together, are generated in the distribution's Migrator project. `Tellma.Core.Imaging`
(`Tellma.Core.Abstractions` + SkiaSharp, spec 0017) is never referenced by `Tellma.Core`.
`Tellma.Defaults.Azure` and `Tellma.Defaults.Azure.AspNetCore` are distribution-layer packages: the
two defaults bundles sit above the connectors and adapters they reference, and no Core package
references either. Modules (`Tellma.Module.<M>`) reference only Abstractions packages; the feature
contract lives in Abstractions because a module must ship a feature without an edge to
`Tellma.Core`.

**Package pins added or moved by this spec.** `Microsoft.Data.SqlClient` 6.1.6 (required by EF
SqlServer 10.0.11 and by spec 0012's `hierarchyid` reader), `Microsoft.EntityFrameworkCore.*`
10.0.11, `Microsoft.AspNetCore.Authentication.OpenIdConnect`, `…JwtBearer` and
`Microsoft.AspNetCore.SpaProxy` at the repository's ASP.NET line,
`Microsoft.Extensions.Configuration.KeyPerFile` 10.0.11,
`Azure.Extensions.AspNetCore.Configuration.Secrets` 1.5.2, `Testcontainers.MsSql` 4.14.0. When
SqlClient moves to 7.x, `Microsoft.Data.SqlClient.Extensions.Azure` is added in the same bump, or
every Entra authentication mode fails at runtime.

### 1.2 The reference distribution

```
distributions/acme/
├── README.md
├── src/
│   ├── Tellma.Distro.Acme.Web/
│   │   ├── Program.cs                          # three platform calls (§1.3)
│   │   ├── Endpoints/                          # custom endpoints mapped onto the returned groups
│   │   ├── Properties/launchSettings.json      # tracked; fallback ports; the SPA proxy on in Development
│   │   ├── appsettings.json / appsettings.Development.json
│   │   ├── wwwroot/                            # the published SPA (build output; untracked)
│   │   └── Tellma.Distro.Acme.Web.csproj       # SpaRoot, SpaProxyServerUrl, SpaProxyLaunchCommand
│   ├── Tellma.Distro.Acme/
│   │   ├── AcmeComposition.cs                  # Slug + Compose(TellmaBuilder); shared by both hosts
│   │   ├── Entities/                           # sealed leaves and distribution-only entities
│   │   ├── Services/                           # custom services, validators, effects
│   │   └── Tellma.Distro.Acme.csproj           # class library; referenced by the Web and Migrator projects
│   ├── Tellma.Distro.Acme.Client/              # the Angular application (spec 0024 §2.1)
│   │   ├── src/, public/                       # the distribution's client code, manifest, icons and brand files
│   │   ├── generated/                          # written by emit-client-assets (§6.1); gitignored
│   │   ├── angular.json / package.json / tsconfig.json / eslint.config.mjs
│   │   └── Tellma.Distro.Acme.Client.esproj    # Microsoft.VisualStudio.JavaScript.Sdk; → the Migrator, ReferenceOutputAssembly=false
│   └── Tellma.Distro.Acme.Migrator/
│       ├── Program.cs                          # one line (§1.3)
│       ├── AcmeDesignTimeFactory.cs            # derives TellmaDesignTimeDbContextFactory<TellmaDbContext>
│       ├── Migrations/                         # tenant-model migrations and snapshot, generated by dotnet ef
│       └── Tellma.Distro.Acme.Migrator.csproj  # → Tellma.Distro.Acme, Tellma.Core.Migrator, Tellma.Identity.Migrations
└── test/
    ├── Tellma.Distro.Acme.Web.Tests/
    ├── Tellma.Distro.Acme.IntegrationTests/
    └── Tellma.Distro.Acme.E2E/                 # Playwright; scaffolded with no tests until the UI specs ship
```

- **Slug and names.** Slug `acme`; project and namespace prefix `Tellma.Distro.Acme`;
  `DeploymentIdentity("acme", environment.EnvironmentName)`; OIDC `client_id = acme`, service client
  `acme-svc`. Acme is a fictional customer so the folder exercises the real distribution shape; the
  deployment `acme.app.tellma.com` is the platform's smoke deployment.
- **Composition library.** The class library `Tellma.Distro.Acme` (project, package and namespace
  name alike) holds `AcmeComposition`, `Entities/` and `Services/`, everything both hosts compose.
  It references `Tellma.Core` and `Tellma.Defaults.Azure` (which brings `Tellma.Core.Email`,
  `Tellma.Core.Imaging` and the Azure connectors, §1.3) and gains `Tellma.Module.Gl` and
  `Tellma.Module.Gl.Abstractions` with spec 0018. It never references an ASP.NET package, directly
  or transitively, and never `Tellma.Core.Mcp`, a `*.Design` package or the Client esproj.
- **Web project references.** `Tellma.Distro.Acme`, `Tellma.Core.AspNetCore`,
  `Tellma.Defaults.Azure.AspNetCore`, the Client esproj with `ReferenceOutputAssembly=false`, and
  `Microsoft.AspNetCore.SpaProxy`; it gains `Tellma.Core.Mcp` with spec 0016. For in-proc mode it
  also references `Tellma.Identity`. It never references `Tellma.Identity.Migrations` or a
  `*.Design` package: the engine's store check reads a constant, not the migrations (spec 0010
  §A.11).
- **Migrator project references.** `Tellma.Distro.Acme` and `Tellma.Core.Migrator`. Because Acme
  can select in-proc identity mode (§5.7), it also references `Tellma.Identity.Migrations`, whose
  migrations `migrate` applies. A migrator build never builds the Client esproj and needs no Node.
  ASP.NET Core's shared framework reaches it only through the identity engine.
- **Client project.** The recommended ASP.NET Core + Angular shape: a JavaScript-SDK esproj beside
  the Web project. The distribution template (a non-goal here) scaffolds it with the rest of the
  distribution, and it is a member of the repository-root pnpm workspace (spec 0024 §2.1).
  - **Build.** The esproj references the Migrator with `ReferenceOutputAssembly=false`, so MSBuild
    builds the Migrator first; the reference sets `SkipGetTargetFrameworkProperties=true`. The esproj
    runs its client build, `build:esproj` with `--configuration`, only under `dotnet publish` or
    `-p:ShouldRunBuildScript=true`, whose default is false, so an ordinary `dotnet build` builds no app.
    That build is `tellma-client build
    --no-dotnet-build`, which emits the client metadata through the Migrator (§6.1) and builds the
    app. `dotnet publish` of the Web project copies
    `dist/<app>/browser` into `wwwroot`, which `MapTellma` serves (§5.1).
  - **Development.** `dotnet run` on the Web project starts the SPA proxy. The proxy launches
    `pnpm start` (`tellma-client serve`, spec 0024 §2.6) and redirects the browser to the Angular
    dev server, so the browser's origin is the dev server's. `tellma-client serve` exports the
    development certificate on first start. Outside Development the SPA proxy is inert.
  - **Proxied routes.** The dev server forwards the server's reserved words (`TellmaRoutes`, spec
    0024 §9.1) to the Web project, with websockets on for the hub. Every other route is an SPA deep
    link. The `__Host-` session cookie works unchanged behind the proxy, because both origins are
    `https` on `localhost`.
  - **Ports.** Each worktree may set its ports in the gitignored `.dev-ports.local` at the
    repository root. The dev server listens on `<SLUG>_CLIENT` (`ACME_CLIENT`) from that file, else
    4200; the Web project listens on `<SLUG>_WEB`, else 7052. In Development `AddTellma` reads the
    same file: the web host listens on the web port, `Tellma:PublicOrigin` is
    `https://localhost:<client port>`, and the SPA proxy targets the client port. The tracked
    `appsettings.Development.json` and `launchSettings.json` carry the fallback ports. MSBuild computes
    the proxy's target from the same file at build time, so a changed port needs a rebuild.
  - **Overrides.** The values `AddTellma` derives from `.dev-ports.local` sit below environment
    variables and command-line arguments, so `Tellma__PublicOrigin`, `--urls` and `--webroot` win.
    Only the launch profile's `ASPNETCORE_HOSTINGSTARTUPASSEMBLIES` enables the SPA proxy, so
    `dotnet run --no-launch-profile` runs Development without it.
- **Folders.** `Entities/`, `Services/`, `Endpoints/` name what a distribution adds. There is no
  `Data/` folder (a distribution owns no data-access code) and no per-feature folder tree. "Data,
  service, web" remain prose names for the layers.
- **`taxonomy.json`** at the repository root, created by this spec: `modules: []` (spec 0018 adds
  `"Gl"`), `compliance: []`, `reservedSlugs` (the platform's reserved-slug list plus `acme`, taken
  by the platform), `distributions: ["acme"]`. A unit test in `Tellma.Core.Tests` asserts every
  `distributions/<slug>/` folder is listed, every listed slug is lowercase, starts with a letter and
  is at most 15 characters, and no distribution slug appears in `reservedSlugs` except `acme`.

### 1.3 The three calls

Illustration — `Program.cs` of the Web project:

```csharp
WebApplicationBuilder builder = WebApplication.CreateBuilder(args);
builder.AddTellma(AcmeComposition.Slug, AcmeComposition.Compose, tellma => tellma.UseAzureWebDefaults());
WebApplication app = builder.Build();
app.UseTellma(); app.MapTellma();
app.Run();
```

Illustration — `Program.cs` of the Migrator project:

```csharp
return await TellmaMigrator.RunAsync(args, AcmeComposition.Slug, AcmeComposition.Compose, TellmaIdentityStore.MigrateAsync);
```

Illustration — the shared composition method:

```csharp
public static void Compose(TellmaBuilder tellma) => tellma.UseAzureDefaults().AddFeature<GlFeature>().Languages(["en-GB", "ar-SA"]);
```

Each language code may carry the region its users get by default (`ar-SA`); spec 0013 §7.3 owns
the rule.

`UseAzureDefaults()` (`Tellma.Defaults.Azure`) is the Azure deployment's common composition, three
explicit calls in one: `AddTellmaEmail()` with the ACS and SendGrid transports registered and the
sender chosen by `Email:Provider` (spec 0007; the call is the explicit email composition spec 0007
requires of every host), the blob store, and `AddTellmaSkia()`. The blob store is
`AddAzureBlobStore(configure, credential)` bound from `Tellma:Blobs:Azure` with the host's
`TokenCredential` when that section is present; in Development without it,
`AddFileSystemBlobStore()` (spec 0017 §6.2). Outside Development the Azure store is always
registered, so a missing section fails the `blobs` startup check (spec 0017 §9).

`UseAzureWebDefaults()` (`Tellma.Defaults.Azure.AspNetCore`), called from the web host's
`composeWeb` delegate (§5.1), calls `AddTellmaWebhooks()`, keeps the Data Protection key ring in
Azure Blob storage under a Key Vault key when `Tellma:DataProtection:BlobUri` and `KeyId` are set
(§5.8), and selects the Azure SignalR backplane when `Azure:SignalR:ConnectionString` is present
(spec 0021 §6.6). So the composition library carries no ASP.NET package, and
`Tellma.Core.AspNetCore` no Azure package.

A distribution that wants a different sender, store, processor or backplane composes those calls
itself instead of the bundles. On-premises deployments compose a different set (SMTP, the
file-system store, a Redis backplane) and receive their own pair of bundles with the first
on-premises distribution. The web host and the migrator build byte-identical EF models from the same
method; a test pins the parity.

### 1.4 Design principles

1. **Fail closed.** Every cache has a stated maximum staleness and a stated behaviour when its
   backing store is unreachable; every tenant-routed endpoint passes the tenant middleware and the
   access guard or fails the startup audit; an unbound sandbox context throws.
2. **One code path per concern.** One catalog database for single-live and multi-live
   distributions; one connection-resolution path for every deployment; one access guard called from
   three front doors; one composition method for the web host and the migrator.
3. **No per-tenant infrastructure secret.** The catalog stores locations; databases are reached
   by managed identity or integrated security; configuration providers deliver the few secrets a
   host needs; a tenant's own integration credentials live inside its database as spec 0013's
   `Secret` settings.
4. **Minimal distribution ceremony.** A distribution writes one composition method, an optional
   feature class, and nothing for tenancy, sessions, CSRF, health or provisioning.

## 2. Feature composition

### 2.1 The feature contract

```csharp
// Tellma.Core.Abstractions.Composition
public interface ITellmaFeature
{
    string Name { get; }                                    // stable, unique, lowercase dotted: "core", "gl", "acme"
    void Declare(FeatureDeclaration declaration);
    void Contribute(FeatureContribution contribution);
}

public sealed class RequiresAttribute(string FeatureName) : Attribute;   // on type; repeatable; sugar for FeatureDeclaration.Requires(featureName)

public sealed class FeatureDeclaration
{
    public FeatureDeclaration Requires(string featureName);   // another feature's Name; "core" is implicit and never declared
    public FeatureDeclaration Options<TOptions>(string configurationPath);
    public IReadOnlyList<string> RequiredFeatures { get; set; }
}

public abstract record FeatureContributionItem;             // every item is a record; Core realises each through IContributionRealizer<TItem>

public enum ServiceLifetimeKind { Singleton, Scoped, Transient }

public sealed record ServiceContributionItem(
    Type ServiceType, Type? ImplementationType, Func<IServiceProvider, object>? Factory,
    ServiceLifetimeKind Lifetime) : FeatureContributionItem;
public sealed record TableTypeContributionItem(Type RowType) : FeatureContributionItem;   // a standalone [TableType] class (spec 0012 §4.4)
public sealed record SecurablesContributionItem(
    Action<SecurableRegistryBuilder> Configure) : FeatureContributionItem;
public sealed record SettingKeysContributionItem(Type DeclaringType) : FeatureContributionItem;
public sealed record CalendarContributionItem(Type CalendarType) : FeatureContributionItem;
public sealed record ValueSetContributionItem(ValueSetDescriptor Descriptor) : FeatureContributionItem;
public sealed record ConfirmationContributionItem(string Key) : FeatureContributionItem;
public sealed record ProvisioningStepContributionItem(Type StepType) : FeatureContributionItem;
public sealed record JobHandlerContributionItem(Type HandlerType) : FeatureContributionItem;
public sealed record BuiltInScheduleContributionItem(
    int Id, string HandlerKey, string Cron, object? Arguments, string? TimeZoneId) : FeatureContributionItem;
public sealed record RetiredJobKeyContributionItem(string Key) : FeatureContributionItem;
public sealed record NotificationTypeContributionItem(
    NotificationTypeDescriptor Descriptor) : FeatureContributionItem;
public sealed record NotificationChannelContributionItem(
    NotificationChannelDescriptor Descriptor) : FeatureContributionItem;
public sealed record ClientEventContributionItem(string Name) : FeatureContributionItem;
public sealed record BlobKindContributionItem(
    string Kind, Func<BlobKindPolicy, BlobKindPolicy> Configure) : FeatureContributionItem;
public sealed record ValidatorContributionItem(
    Type EntityType, Type ComponentType, ComponentKind Kind) : FeatureContributionItem;   // ComponentType: closed over EntityType, or an open definition of one type parameter (spec 0015 §3.2)
public sealed record StackContributionItem(
    Type EntityType, Type? ServiceType, StackOperations? Operations) : FeatureContributionItem;   // spec 0015 §2.1
public sealed record StackCompanionContributionItem(
    Type EntityType, Type CompanionType) : FeatureContributionItem;                // spec 0015 §11.3
public sealed record ApiServiceContributionItem(Type ServiceType) : FeatureContributionItem;   // spec 0015 §11.3
public sealed record ShapeRequirementContributionItem(
    Type EntityType, Type ShapeType) : FeatureContributionItem;                    // §2.4
public sealed record ReportSeedContributionItem(ReportSeed Seed) : FeatureContributionItem;
public sealed record CodedReportContributionItem(string Key, string TitleKey, ReportKind Kind, SecurableRef Securable,
    Type ArgumentsType, (Type Handler, string Method)? ExportAction, string? DescriptionKey) : FeatureContributionItem; // spec 0033 §11.1's hatch report
public sealed record WidgetTypeContributionItem(
    string Key, Type? SettingsType) : FeatureContributionItem;                     // SettingsType null: no settings

public enum ComponentKind { Validator, PersistEffect, DetailsContributor, NamedFilterContributor }

public sealed class FeatureContribution
{
    public FeatureContribution Add(FeatureContributionItem item);
    public FeatureContribution Feature(ITellmaFeature feature);
    public FeatureContribution Singleton<TService, TImplementation>();
    public FeatureContribution Scoped<TService, TImplementation>();
    public FeatureContribution Transient<TService, TImplementation>();
    public FeatureContribution TableType<TRow>() where TRow : class;               // a standalone [TableType] class (spec 0012 §4.4)
    public FeatureContribution Entity<TEntity>();
    public FeatureContribution Entity<TEntity, TService>();
    public FeatureContribution ApiService<TService>();
    public FeatureContribution Validator<TEntity, TValidator>() where TValidator : IEntityValidator<TEntity>;
    public FeatureContribution PersistEffect<TEntity, TEffect>() where TEffect : IPersistEffect<TEntity>;
    public FeatureContribution DetailsContributor<TEntity, TContributor>()
        where TContributor : IDetailsContributor<TEntity>;
    public FeatureContribution NamedFilters<TEntity, TContributor>()
        where TContributor : INamedFilterContributor<TEntity>;
    public FeatureContribution Validator<TEntity>(Type definition);           // an open generic: typeof(EInvoiceRules<>) (spec 0015 §3.2)
    public FeatureContribution PersistEffect<TEntity>(Type definition);
    public FeatureContribution DetailsContributor<TEntity>(Type definition);
    public FeatureContribution NamedFilters<TEntity>(Type definition);
    public FeatureContribution EntityCompanion<TEntity, TCompanion>();
    public FeatureContribution Confirmation(string key);                            // a confirmation key (spec 0015 §7.5)
    public FeatureContribution Securables(Action<SecurableRegistryBuilder> configure);
    public FeatureContribution SettingKeys(Type declaringType);
    public FeatureContribution Calendar<TCalendar>() where TCalendar : ICalendarSystem;
    public FeatureContribution ValueSet(ValueSetDescriptor descriptor);
    public FeatureContribution ProvisioningStep<TStep>() where TStep : ITenantProvisioningStep;
    public FeatureContribution JobHandler<THandler>();
    public FeatureContribution BuiltInSchedule(
        int id, string handlerKey, string cron, object? arguments = null, string? timeZoneId = null);
    public FeatureContribution RetiredJobKey(string key);
    public FeatureContribution NotificationType(NotificationTypeDescriptor descriptor);
    public FeatureContribution NotificationChannel(NotificationChannelDescriptor descriptor);
    public FeatureContribution ClientEvent(string name);
    public FeatureContribution BlobKind(string kind, Func<BlobKindPolicy, BlobKindPolicy> configure);
    public FeatureContribution RequiresShape<TEntity, TShape>();                    // §2.4; TShape is an interface
    public FeatureContribution ReportSeed(ReportSeed seed);
    public FeatureContribution WidgetType(string key);                               // a widget type without settings
    public FeatureContribution WidgetType<TSettings>(string key) where TSettings : class;   // a widget type whose settings bind to TSettings
}

public interface IStartupCheck
{
    string Name { get; }
    bool RequiresInfrastructure { get; }                  // reads deployment configuration, the catalog, a database or a key store
    Task<IReadOnlyList<CompositionProblem>> CheckAsync(IServiceProvider services);
}

public sealed record CompositionProblem(string Source, string Problem, string? Fix);

public sealed class TellmaCompositionException(
    IReadOnlyList<CompositionProblem> Problems) : Exception;                        // one message line per problem; startup only, never mapped
```

| Member | Meaning |
|---|---|
| `ITellmaFeature.Name` | The feature's identity in diagnostics, in `SecurableDescriptor.Feature`, and in the provisioning-step and handler-key grammars (`<name>.<step>`). Duplicate names are a composition problem. |
| `Declare` | Records edges and options bindings only; runs before any contribution. |
| `Contribute` | Adds data-only items. A feature never sees `IServiceCollection` or `ModelBuilder`; it declares schema only through its entity classes, by spec 0012's annotations and conventions (spec 0012 §2.2). |
| `[Requires("name")]` | Equivalent to `Requires("name")` inside `Declare`; both may be used, once per required feature. The name is another feature's `Name`, taken from the `<Module>Module.FeatureName` constant its Abstractions package exposes (`GlModule.FeatureName`, spec 0018 §5.1); `"core"` is never declared (below). |
| `Options<TOptions>(path)` | Binds `TOptions` from the configuration section at `path` with `ValidateDataAnnotations`; the `core.options` check validates it inside the realised gate (§2.3). The same type bound twice to different paths is a problem. |
| `Add` | The escape hatch for an item type defined by another spec without a sugar; an item no realizer handles is a composition problem naming the item type (a pack newer than Core). |
| `Feature` | A nested feature, validated and ordered with the rest. |
| `Singleton/Scoped/Transient<,>` | `ServiceContributionItem` by type. A dependent feature's registration of the same service type overrides its dependency's (topological realisation order): the "distribution replaces a pack service" mechanism. An override follows a dependency, direct or transitive: a required feature, a nested one, or the implicit core. Two unrelated features that register one service type are a graph-gate problem. A **collection service** never overrides: each registration adds one. It is a type marked `[CollectionService]`, such as `IStartupCheck` and `IRequestContextInitializer`, or one of the framework's own multi-registration types. |
| `TableType<T>` | A standalone `[TableType]` class, the row type of a TVP. `TellmaDbContext` maps it as spec 0012 §4.4 states. |
| `Entity`, `Entity<,>`, `ApiService`, `Validator`, `PersistEffect`, `DetailsContributor`, `NamedFilters`, `EntityCompanion`, `Confirmation` | Items realised by spec 0015 (`StackContributionItem`, `ApiServiceContributionItem`, `ValidatorContributionItem` with its `ComponentKind`, `StackCompanionContributionItem` — a companion's `[ApiAction]` methods projected under the stack's segment — and `ConfirmationContributionItem`). A component type is closed over its entity or, through the `Type` overloads, an open generic definition of one type parameter; either way the realizer closes it over the stack's leaf (spec 0015 §3.2). |
| `Securables` | Realised by spec 0014 (`ISecurableContributor`). |
| `SettingKeys`, `Calendar`, `ValueSet` | Realised by spec 0013; `ValueSet` adds a value set (spec 0013 §7.7). |
| `ProvisioningStep` | Registers the step as a scoped service and adds it to the migrator's ordered list (§6.2). A step generic over one substitutable entity, registered closed over the pack's entity (`ProvisioningStep<GlSampleCentersStep<Center>>()`), is closed over the registered leaf, as a stack's service is (spec 0015 §3.3). |
| `JobHandler`, `BuiltInSchedule`, `RetiredJobKey` | Realised by spec 0020. |
| `NotificationType`, `NotificationChannel`, `ClientEvent` | Realised by spec 0021. |
| `BlobKind` | Realised by spec 0017: transforms the policy the kind's `[BlobReference]` preset produced (spec 0017 §1.3). |
| `RequiresShape` | Realised by the `core.entity-shapes` check (§2.3, §2.4). |
| `ReportSeed` | Realised by spec 0033 into one `core.report-seeds/<Code>` provisioning step per seed (§6.2); `ReportSeed` is spec 0033 §13's record. |
| `CodedReportContributionItem` | Added by spec 0033 §11.1's `CodedReport<TArguments>()` extension; realised by spec 0033 into `ICodedReportRegistry` and the `core.coded-reports` check (spec 0033 §11.2). |
| `WidgetType` | Realised by spec 0035 into `IWidgetTypeRegistry` (spec 0035 §4.1). |
| `IStartupCheck` | Registered as a service by any package; the realised gate runs every check and aggregates the problems. `RequiresInfrastructure` is false for a check that reads the composition alone; `emit-client-assets` runs only those (§6.1). |
| `CompositionProblem.Fix` | The remedy, phrased as the code or configuration to add; every built-in check supplies one. |

`CoreFeature : ITellmaFeature` (`Tellma.Core.Composition`, `Name = "core"`) is added first and
unconditionally by `AddTellma`; it contributes the users, roles, permissions, settings and cache
content of specs 0013, 0014 and 0018. Core is implicit: every other feature follows it in the
topological order without declaring it, so `GlFeature` carries no `[Requires]` (spec 0018 §5.5) and
a feature declares only the packs it builds on, by name (`[Requires(GlModule.FeatureName)]`). A
distribution's own feature uses the identical items. Store registrations stay on `Services`
(`AddFileSystemBlobStore`, `AddAzureBlobStore`, `AddTellmaSkia`).

**EF model configurations are Core's.** An EF `IEntityTypeConfiguration<>` reaches the model only
through `ModelContributionItem` (§2.2), which is internal to `Tellma.Core`. A module references no
EF package, and a distribution writes no data-access code (§6.5), so both declare schema by spec
0012's annotations and conventions alone.

### 2.2 The composition root and the builder

```csharp
// Tellma.Core.Composition (runtime)
public static class TellmaServiceCollectionExtensions
{
    public static IServiceCollection AddTellma(
        this IServiceCollection services, string slug, IConfiguration configuration,
        IHostEnvironment environment, Action<TellmaBuilder> compose);
}

public sealed class TellmaBuilder
{
    public IServiceCollection Services { get; set; }
    public IConfiguration Configuration { get; set; }
    public IHostEnvironment Environment { get; set; }
    public TellmaBuilder AddFeature<TFeature>() where TFeature : ITellmaFeature, new();   // idempotent
    public TellmaBuilder AddFeature(ITellmaFeature feature);
    public TellmaBuilder UseEntity<TDefault, TLeaf>() where TLeaf : TDefault;
    public TellmaBuilder Languages(IReadOnlyList<string> codes);
    public TellmaBuilder AddLanguage(LanguageInfo info, LanguageFormats formats);
    public TellmaBuilder Blobs(Action<BlobsBuilder> configure);
}

public sealed record DeploymentVersions(string PlatformVersion, string DistributionVersion);   // Tellma.Core.Abstractions.Composition; singleton

public interface IContributionRealizer<TItem> where TItem : FeatureContributionItem
{
    void Realize(TItem item, ITellmaFeature owner, RealizationContext context);
}

public sealed class RealizationContext
{
    public IServiceCollection Services { get; set; }
    public IReadOnlyList<CompositionProblem> Problems { get; set; }
}

public static class TellmaComposition
{
    public static IReadOnlyList<CompositionProblem> Validate(
        string slug, IConfiguration configuration, Action<TellmaBuilder> compose);   // host-free; steps 1–4 of §2.3
}

// Tellma.Core.Composition (runtime; both internal to Tellma.Core)
internal sealed record ModelContributionItem(Type ConfigurationType) : FeatureContributionItem;   // an EF IEntityTypeConfiguration<>: closed, or open over the leaf (spec 0012 §1.3)

internal static class ModelContributionExtensions
{
    public static FeatureContribution Model<TConfiguration>(this FeatureContribution contribution);
    public static FeatureContribution Model(this FeatureContribution contribution, Type openConfiguration);   // typeof(UserConfiguration<>)
}

// Tellma.Core.Mcp
public static class TellmaMcpBuilderExtensions
{
    public static TellmaBuilder AddMcp(this TellmaBuilder tellma, Action<McpOptions>? configure = null);
}
```

| Member | Meaning |
|---|---|
| `AddFeature<T>()` / `AddFeature(feature)` | Explicit selection; no assembly scanning. Adding the same type twice with different instances is a problem; the same instance twice is a no-op. |
| `UseEntity<TDefault, TLeaf>` | Leaf substitution; the stack, service and securables follow the leaf (spec 0015). |
| `Languages`, `AddLanguage` | The distribution's offered languages, each with an optional default region (`"ar-SA"`), and catalogue additions with their `LanguageFormats` (spec 0013 §7.3). |
| `AddMcp` | Extension shipped by `Tellma.Core.Mcp`; a feature requiring the stack feature (spec 0016). |
| `Blobs` | Kinds and the image processor (spec 0017). |
| `IContributionRealizer<TItem>` | One per item type Core understands; `Tellma.Core` ships every realizer of §2.1; the realizer for an item is found by the item's runtime type, base types excluded. |
| `ModelContributionItem`, `Model` | Core's EF model configurations: `CoreFeature` adds them and `TellmaDbContext` applies them in feature order (spec 0012 §1.3). Internal, so no module or distribution can add one (§2.1). |
| `RealizationContext.Problems` | A realizer reports rather than throws; problems aggregate. |
| `TellmaComposition.Validate` | Runs collect, declare, the graph gate and realisation without a host, for tests and the migrator's `status`, and returns the problems of both the gate and the realizers. |
| `DeploymentVersions` | The informational versions of `Tellma.Core` and of the assembly that holds the composition method, which is the composition library (spec 0024 §3.1), falling back to the entry assembly; both carry the source commit as `+<sha>` because the repositories build with SourceLink and the SDK's `IncludeSourceRevisionInInformationalVersion` default. Registered by `AddTellma`; the information document, the log enricher and the trace resource read it (§5.9, §9). |

### 2.3 The pipeline and the two gates

`AddTellma(services, slug, configuration, environment, compose)` runs, in order:

1. **Collect.** Registers `DeploymentIdentity(slug, environment.EnvironmentName)` and
   `DeploymentVersions` (§2.2); adds `CoreFeature` first (§2.1); constructs `TellmaBuilder`; runs
   `compose`.
2. **Declare.** Each feature's `Declare` records its edges and options bindings; `Name` is read
   from the feature. Then each feature's `Contribute` runs and its items are collected, so a nested
   feature joins the graph and declares in turn.
3. **Graph gate.** Problems collected: a `Requires` name no added feature carries (the problem
   names the feature that requires it); a duplicate name; a cycle; a type added twice with
   different instances; an options type bound twice to different paths; two unrelated features
   registering one service type that is no collection service (§2.1); a slug that is not
   lowercase, letter-first and at most 15 characters. Any problem throws one
   `TellmaCompositionException` from `AddTellma`, before `Build()`.
4. **Realise.** Every collected item is realised, in the features' topological order (dependencies
   first); then the platform registers `CatalogDbContext`, `ITenantRegistry`, `ITenantCatalog`,
   `ITenantConnectionFactory`, `ITenantConnectionProvider`,
   `IRequestContextHolder`/`IRequestContextAccessor`, `ITenantAccessGuard`, `ITenantScopeFactory`,
   `TenantSandboxContext : ISandboxContext`, `ITenantMembershipDirectory`, `ITellmaLinks` (§5.10),
   the `TellmaDbContext` model (§3.5), the options of §8, the
   `IStartupCheck`s below, and `TellmaStartupGate` as the **first** hosted service.
5. **Realised gate.** `TellmaStartupGate` (`IHostedLifecycleService.StartingAsync`) runs every
   registered `IStartupCheck` inside one service scope and throws one `TellmaCompositionException`
   carrying every problem before the host serves traffic.

Built-in checks registered by this spec, each an `IStartupCheck` named `core.<check>`:

| Check | Fails when |
|---|---|
| `core.options` | Any bound options type fails validation, a feature's declared options and §8's alike. |
| `core.model-contributors` | A `ModelContributionItem` type does not implement `IEntityTypeConfiguration<>`, either closed or open over one type parameter (spec 0012 §1.3). |
| `core.deployment-identity` | `DeploymentIdentity.Application != slug`, or `ISandboxContext` does not resolve. |
| `core.globalization` | The process is not running ICU (`CultureInfo("en-US").CompareInfo.Version` probe); invariant and NLS modes break spec 0013's IANA conversion and calendar catalogue. |
| `core.key-vault-literals` | Any configuration value under `Tellma:` begins with `@Microsoft.KeyVault(` (an unresolved App Service reference). |
| `core.sql-profiles` | A profile violates §3.5's rules. |
| `core.public-origin` | `Tellma:PublicOrigin` is missing, relative, carries a path or a trailing slash, or is not `https` outside Development. |
| `core.taxonomy` | The running slug is absent from `taxonomy.json`'s `distributions` (Development only; the file is read from the repository root when present). |
| `core.entity-shapes` | The leaf registered for an entity does not implement a shape another feature requires of it (§2.4); the `Fix` lists the interface and its members. |

`core.options`, `core.key-vault-literals`, `core.sql-profiles` and `core.public-origin` set
`RequiresInfrastructure`; the other checks above read the composition alone.
`Tellma.Core.AspNetCore` adds `host.data-protection` (§5.8) and `host.identity` (in-proc secrets,
§5.7), which set `RequiresInfrastructure`, and `host.endpoint-audit` (§5.3). The sibling specs add
the securables audit, natural-key backing, version-tag registry, language catalogue, calendar
registry, blob kinds and handler keys. A sibling check sets `RequiresInfrastructure` when it reads
configuration, options, the host environment or a store, as spec 0017's `blobs`, spec 0021's
`host.realtime-hosting`, spec 0022's `outbox.sender` and spec 0013's `core.time-zones` do; the
others read the composition alone. A check that needs the catalog and
finds it unreachable reports nothing: reachability is a readiness concern (§3.4), never a startup
failure.

### 2.4 Extending another feature's entity

A feature never alters another feature's class: the distribution's leaf is the only class that adds
columns to a table (spec 0012 §2.8). A pack that needs columns on an entity it does not own — a
compliance pack tracking e-invoice state on the sales module's invoice — has two documented shapes.

- **A required shape, implemented by the distribution's leaf.** The pack declares an interface
  carrying the members it needs (`IEInvoiceTracked { EInvoiceStatus, EInvoiceUuid, … }`) and
  contributes `RequiresShape<SalesInvoice, IEInvoiceTracked>()`. The realised gate's
  `core.entity-shapes` check fails when the leaf registered for `SalesInvoice` does not implement
  the interface, and its `Fix` prints the members to add; the distribution implements it on its leaf
  (`MyInvoice : SalesInvoice, IEInvoiceTracked`) with the column facets it chooses. The pack's
  validators, persist effects and details contributors are generic over
  `TEntity : SalesInvoice, IEInvoiceTracked` and registered by definition
  (`contribution.Validator<SalesInvoice>(typeof(EInvoiceRules<>))`, spec 0015 §3.2), and its
  statements take column names from `EntityMetadata`. The columns are ordinary properties of the
  leaf, so they travel on the wire, appear in the Queryex schema and are written by the emitter like
  any other. Ceremony: one
  interface clause and the properties, on a class the distribution already owns; a missing member is
  a startup failure with the fix in the message.
- **A pack-owned sibling table, no distribution code.** The pack ships a one-row-per-owner entity
  whose primary key is the owner's key (`uae.SalesInvoiceEInvoices`, whose `Id` is the invoice's
  id), marked `[Sibling(typeof(SalesInvoice), "EInvoice")]` (spec 0012 §4.2), writes it from a
  persist effect generic over `TInvoice : SalesInvoice` inside the same persist batch through
  `IDataBatch.Sql` with declared writes, and reads it through a details contributor generic the same
  way, so both follow a substituted leaf (spec 0015 §3.2). Spec 0012 §11.1 declares the one-to-one
  navigation from the owner to the sibling (`EInvoice.Status` on the invoice root), so grids filter
  and sort on the sibling's columns; the sibling never travels inside the owner's wire shape.

The first is the default when the columns belong on the owner's screens and exports; the second
when the pack must own the data's lifecycle outright, or the owner's leaf is not the distribution's
to change.

## 3. Tenancy

### 3.1 The tenant identifier and the route grammar

The tenant identifier is an immutable positive `int`, allocated from `catalog.sq_Tenants` (from
1000) or requested in the band 1–999 (§3.7), never reused and never renamed; there is no tenant
slug. Every tenant surface is prefixed by the tenant
id:

| Surface | Route | Scheme / policy |
|---|---|---|
| Web API (SPA) | `/{tenantId:int:min(1)}/api/web/...` | session cookie; `Tellma.Web` |
| Public API | `/{tenantId:int:min(1)}/api/v{version:apiVersion}/...` | bearer; `Tellma.Api` (seam; nothing mapped this release) |
| MCP | `/{tenantId:int:min(1)}/mcp` | bearer; `Tellma.Mcp` |
| SignalR hub | `/{tenantId:int:min(1)}/hub` | session cookie; `Tellma.Web` |
| Blobs | `/{tenantId:int:min(1)}/blobs/{kind}` (POST), `/{tenantId:int:min(1)}/blobs/{kind}/{id}` (GET) | session cookie; `Tellma.Web` |

Every tenantless route begins with a non-numeric segment, a word of
`TellmaRoutes.ServerFirstSegments` (spec 0024 §3.2), so the integer constraint alone keeps platform
routes and tenant routes from shadowing each other. SPA deep links, `/{tenantId}/…` included, reach
one tenantless `MapFallback` (§5.1). It binds no `tenantId` route value, so `TenantMiddleware` never
resolves a tenant for a navigation. It carries `TenantlessEndpointMetadata("spa-fallback")` and
`AllowAnonymous`, and applies spec 0024 §6's segment rules itself.

Enumerability is not a security property: membership is verified on every request, and a non-member
always receives the same `404 tenant-not-found` as a request for a tenant that does not exist.

### 3.2 The catalog database

Every distribution has exactly one catalog database:

- **Name.** SaaS `tellma-<slug>-catalog`; Development `<Tellma:Sql:DatabasePrefix>.catalog`, with
  the default prefix `Tellma.dev.<slug>`.
- **Connection.** `Tellma:Catalog:ConnectionString` (`Max Pool Size=10`).
- **Lifecycle.** Created as §6.7 states, then migrated by the migrator before any tenant database.
- **Contents.** Schema `catalog` (§7) and, in in-proc identity mode, the identity engine's `idsvr`
  schema. `migrate` migrates `idsvr` (§6.1), whose migration history is the catalog's
  `dbo.__EFMigrationsHistory`.

The catalog holds no connection string and no secret: a tenant row carries `Server`, `Database`
and a `CredentialProfile` name.

A distribution hosts one tenant or many by what its operators register, never by a policy
setting. The registry, the migrator fan-out, the session store and the membership directory are
identical for a catalog with one live tenant and for one with two hundred. Nothing refuses a second
live registration. The BFF's post-sign-in landing (§5.5) and the SPA's launch redirect (spec 0024
§9.3) read the membership list (§3.8), not a policy.

### 3.3 Tenant states and verdicts

```csharp
// Tellma.Core.Abstractions.Tenancy
public enum TenantCategory { Live, Sandbox }

public enum TenantState { Provisioning, Active, ReadOnly, Frozen, Suspended, Retired }

public sealed record TenantDescriptor(
    int Id, string Name1, string? Name2, string? Name3, IReadOnlyList<string> Languages,
    TenantCategory Category, TenantState State, int? LiveTenantId);

public sealed record TenantDisplayNames(                          // the settings' name group and content-language codes, in order
    string Name1, string? Name2, string? Name3, IReadOnlyList<string> Languages);
```

`Category` is immutable after registration. A sandbox is its own row. It may name the live tenant
it derives from in `LiveTenantId`, which is the tenant picker's grouping key and the default source
of a future clone; a standalone sandbox, for demonstrations and training, names none.

- **Display names.** `Name1`, `Name2`, `Name3` and `Languages` mirror the tenant settings' name
  group and content-language codes (§3.7), so the tenant picker localises without opening a tenant
  database. They are numbered like every multilingual group's slots (spec 0012 §2.6), and a reader
  falls back from an empty slot to `Name1`.
- **Pairing.** `Name2` and `Name3` are null when the tenant has no second or third language. Each
  name is paired with its code in `Languages`, which holds the distribution's default language
  alone until the first settings save.
- **No location.** `TenantDescriptor` never exposes the database location.

The verdicts below apply to an active member. Membership is verified first (`401` before it), in every
state, and a caller who is not an active member gets `404 tenant-not-found` whatever the state (§4.3).
Verifying membership for a request the state then refuses stamps no activity and turns no `Invited` user
into `Joined`. When membership cannot be verified, the request is refused without naming the tenant's
state:

| State | Read request | Mutating request | Background scope (`ITenantScopeFactory`) |
|---|---|---|---|
| `Provisioning` | `404 tenant-not-found`, indistinguishable from absent; the membership list (§3.8) carries the state, so the picker can show a tenant being set up | same | throws `TenantUnavailableException`, except an `allowNonActive` caller (§4.4) |
| `Active` | served | served | created |
| `ReadOnly` | served, with normal premises (spec 0014 §7.8) | `403 tenant-read-only`, unless the endpoint is `AllowWhenReadOnly` | created; the worker claims only `RunsWhenReadOnly` handlers (spec 0020 §6.2) |
| `Frozen` | served; the connect initializer composes its premises with `StampActivity = false` and `AllowStateFlip = false`, so reads succeed against a database set `READ_ONLY` | `403 tenant-frozen` | throws `TenantUnavailableException`, except an `allowNonActive` caller (§4.4); the worker skips the tenant |
| `Suspended` | `403 tenant-suspended` | same | throws |
| `Retired` | `404 tenant-not-found`, indistinguishable from absent | same | throws |

- **`ReadOnly` is the commercial soft lock** the control plane posts. Members keep reading and
  exporting their data, the platform's bookkeeping writes go on (activity stamps, the first
  sign-in flip, deliveries, retention), and user-initiated changes stop. A descriptor that only
  changes the caller's own presentation or bookkeeping, starts an export, or stops platform work
  that a `ReadOnly` tenant still runs is `AllowWhenReadOnly` (spec 0015 §2.3): the caller's locale
  and preference bag, notification settings and their administrative copies, the inbox verbs,
  cancelling one's own job, cancelling a pending outgoing email (spec 0022 §7.1), and every
  `export/start`. Profile fields (`me/save`) and support requests (spec 0026 §12.3) are not.
- **`Frozen` is a technical freeze**, set only by an operator (the migrator's `set-state`), never
  by the control plane: relocation, a move into SaaS, a cut-over to a point-in-time restore. The
  operator sets the database `READ_ONLY`; the state makes the application stop attempting writes,
  workers stop, and members read "under maintenance" instead of errors.

"Mutating" is endpoint metadata: `TenantEndpointMetadata.IsMutation` with `AllowWhenReadOnly`,
stamped by spec 0016's projection from the operation's descriptor (spec 0015 §2.3), and
`WithMutation(bool)` on hand-mapped endpoints, which are never `AllowWhenReadOnly`; the audit
(§5.3) refuses a tenant endpoint without it. Legal transitions: `Active ⇄ ReadOnly`;
`Active | ReadOnly | Suspended → Frozen` and back to any of the three;
`Active | ReadOnly → Suspended`, `Suspended → Active`; `Provisioning → Active` (the migrator);
any state `→ Retired`; `Retired` is terminal. One verdict is not a state:
`503 tenant-schema-behind`, raised by spec 0012's executor at the head of every round trip against
a database whose recorded schema fingerprints do not include the running model's (spec 0012
§4.3), so a database the migrator has not yet reached — or one two migrations ahead —
is refused before any statement runs, whatever the snapshot says. On a request, the access guard
(§4.3) tells it to an active member only, whom it finds by reading `core.Users` alone; anyone else
gets 404 `tenant-not-found`.

### 3.4 The registry: an in-memory snapshot with a bounded staleness

```csharp
// Tellma.Core.Tenancy (runtime)
public sealed record TenantLocation(string Server, string Database, string CredentialProfile);

public sealed record TenantInfo(
    TenantDescriptor Descriptor, TenantLocation Location, string ConnectionString,
    string? Properties, Guid Version);

public interface ITenantRegistry                            // singleton; snapshot reads, no I/O
{
    IReadOnlyList<TenantInfo> Tenants { get; }
    Guid SnapshotVersion { get; }
    DateTimeOffset? SnapshotLoadedAt { get; }               // last confirmed against the catalog: loaded, or found current by a probe
    bool IsAvailable { get; }                               // loaded, and confirmed within the staleness bound
    TenantInfo? Find(int tenantId);                         // catalog-unavailable when not IsAvailable
    TenantInfo Get(int tenantId);                           // TenantNotFoundException; catalog-unavailable when not IsAvailable
    Task RefreshAsync(bool force);                          // single-flight
}
```

- **Snapshot.** An immutable dictionary of `TenantInfo` by id plus the
  `catalog.CatalogState.Version` it was loaded from. `TenantInfo.ConnectionString` is composed when
  the snapshot is loaded (§3.5) — the snapshot is the process's only cache of tenant locations and
  strings — and never logged; `Properties` is the row's non-secret JSON bag.
- **Refresh loop.** A hosted service (`PeriodicTimer` over `TimeProvider`,
  `Tellma:Catalog:RefreshInterval`, default `00:00:15`) runs the version probe of §7.5 and reloads
  the full snapshot only when the version differs (`!=`, never `<`, so a restored backup with an
  older stamp still reloads). Refresh is single-flight; `RefreshAsync(force: true)` reloads
  regardless of the version.
- **Listeners.** After a reload that changed any descriptor, and after every local write, the
  registry calls each `ITenantStateListener.OnStateChangedAsync(tenant, previous)` (§4.5) for the
  changed tenants, and `OnRemovedAsync(tenant)` for each that left the snapshot.
- **Staleness bound.** A failed refresh keeps serving the snapshot for up to
  `Tellma:Catalog:MaxStaleness` (default `00:05:00`) at Warning; beyond it every tenant request
  answers `503 catalog-unavailable` (`TenantUnavailableException`, `Retry-After: 15`) and
  `/health/ready` reports unhealthy. `Find` and `Get` throw that exception while the snapshot is stale
  or was never loaded, and `IsAvailable` tells the two states from a served one. A suspension takes
  effect immediately on the instance that
  received it and within one interval fleet-wide; a catalog outage never becomes a permanently
  ignored suspension.
- **The one exception: a held job lease.** Beyond `MaxStaleness`, spec 0020's worker may still use a
  tenant's last-known entry for a job lease it already holds: to renew it, and to record that its job
  ended. So a longer catalog outage neither lets a running job start twice elsewhere nor repeats what an
  ended one committed. The exception lasts `Tellma:Catalog:LeaseRenewalGrace` past the end
  of `MaxStaleness` (default `00:15:00`, at most an hour, zero for never). It holds only while the entry is
  `Active` or `ReadOnly` and its location is the one the lease was claimed in, and it sends one of those two
  statements alone (spec 0020 §5.2). A tenant whose state or location this instance wrote is withheld from it until a reload
  that began after the write is published, whatever the snapshot's age. Every request, scope, claim, poll,
  other write of a completion and other connection keeps the `503 catalog-unavailable` refusal. Both bounds are measured on
  the monotonic clock, from the snapshot's last confirmation.
- **Id buffers follow the location.** The process's buffers of reserved ids (spec 0012 §7) are keyed by
  tenant, server and database, so a relocation or a cut-over never hands out ids reserved in another
  database.
- **Startup.** The first load is attempted with a 10-second bound. On success the catalog's
  migration history is compared with the platform's latest catalog migration. `Tellma.Core`
  publishes that migration's id as the constant `CatalogMigrations.Latest` (`Tellma.Core.Tenancy`).
  A test keeps it equal to the last migration in `Tellma.Core.Migrator` (§10). A behind or
  missing catalog fails startup with a message naming the exact migrator command (in Development, a
  missing catalog database prints `dotnet run --project
  distributions/acme/src/Tellma.Distro.Acme.Migrator -- migrate`); the web host never migrates. On
  a reachability failure the host starts, `/health/ready` reports not-ready, and the loop keeps
  retrying — a transient outage during a slot swap must not crash-loop every instance. In the
  migrator, the registry skips this history check: `migrate` creates and migrates the catalog, then
  reloads the registry with `RefreshAsync(force: true)` (§6.1).

### 3.5 Connection resolution, credential profiles and pools

```csharp
// Tellma.Core.Tenancy (runtime)
public interface ITenantConnectionFactory                   // singleton; explicit tenant (migrator, reconcilers)
{
    string GetConnectionString(int tenantId);               // the snapshot's composed string; never logged
    Task<SqlConnection> OpenAsync(int tenantId);
    Task<SqlConnection> OpenCatalogAsync();
}

public interface ITenantConnectionProvider                  // scoped; the executor's door to SQL in a tenant scope; binds IRequestContextAccessor.Current.RequireTenant()
{
    TenantInfo Tenant { get; }
    Task<SqlConnection> OpenAsync();
}
```

- **Composition.** `Tellma:Sql:Profiles:<name>` holds SqlClient connection-string fragments; the
  default profile is `default`. The registry composes a tenant's string at snapshot load with
  `SqlConnectionStringBuilder` — never by concatenation — from the profile fragment, then
  `Data Source` = row `Server`, `Initial Catalog` = row `Database`, `Application Name` =
  `DeploymentIdentity.DeploymentId`. The row never overrides `Encrypt`, `Authentication` or any
  credential keyword (its columns admit neither `;` nor `=`, §7.1). Both factories read the string
  from the snapshot and keep no copy of their own: an identical string reaches the same SqlClient
  pool, so nothing is cached twice and a relocation invalidates one thing.
- **Profiles by deployment.** SaaS: `Authentication=Active Directory Managed Identity;User
  Id=<client id>;Encrypt=True`. On-prem Windows: `Integrated Security=true;Encrypt=True`. On-prem
  Linux: `User Id=tellma_web;Password=<host-injected>;Encrypt=True`. Development: `Integrated
  Security=true` on LocalDB, or the container's `sa`. The migrator runs under its own identity
  (SaaS: the job's managed identity, which owns the databases; on-prem: a DDL service account or
  `tellma_ddl`).
- **Profile rules** (`core.sql-profiles`): every profile sets `Max Pool Size` ≤
  `Tellma:Sql:MaxPoolSizePerTenant` (default 20); `Encrypt` is
  present outside Development; no `Password=`/`Pwd=` outside Development unless
  `Tellma:Sql:AllowSqlPassword = true`; no `@Microsoft.KeyVault(` literal.
- **Allowed servers** (`core.sql-profiles`). `Tellma:Sql:AllowedServers` lists the hosts a tenant
  row's `Server` may name. An entry beginning with `.` matches any host ending with it
  (`.database.windows.net`); any other entry matches one host. Both comparisons ignore case. The
  list is required outside Development. The registry checks the host part of `Server` (before any
  `,port`) at snapshot load. A row outside the list stays out of the snapshot, so the tenant answers
  `404 tenant-not-found`, and the registry logs `TenantServerRefused` at Error. `RegisterAsync` and
  `RelocateAsync` refuse such a location (§3.7). So a catalog row can never send the web identity's
  token or login to another host.
- **Warm profiles.** `Min Pool Size` is a per-profile choice: absent or 0 on the multi-tenant
  default; a small positive value (`Min Pool Size=4`) on a warm profile assigned to a single-live
  deployment or to the few tenants whose first request after an idle period must not wait on a
  connection open. The row's `CredentialProfile` selects it per tenant. Warm sessions count against
  the pool invariant while idle, so `core.sql-profiles` warns — at startup and after every snapshot
  reload, never failing — when more than `Tellma:Sql:MaxWarmTenants` (default 10) tenants are
  assigned to profiles with a non-zero `Min Pool Size`.
- **Pool invariant.** `T` active tenants × `I` instances × `P` per-tenant pool size bounds the
  sessions held against an elastic pool's 30,000-session limit; `P = 20` keeps 200 tenants × 3
  instances at 12,000 and relies on SqlClient's 4–8-minute idle drain so idle tenants on a
  `Min Pool Size = 0` profile hold nothing.
  Spec 0020's worker staggers per-tenant work; the migrator's fan-out parallelism is bounded (§6.1).
- **EF access.** The web host and every worker need the model, never a context. `AddTellma` builds
  the `TellmaDbContext` model once, from a context with no connection, and registers it as a
  singleton `IModel` that spec 0012's metadata provider reads. The migrator creates a short-lived
  `TellmaDbContext` per tenant database from that tenant's composed string, runs `Migrate()` and
  disposes it. Nothing injects a `TellmaDbContext` into distribution or pack code (§6.5);
  `Database.SetConnectionString` is never used.
- **The executor's doors.** Spec 0012's executor opens a connection through
  `ITenantConnectionProvider` in a tenant scope: the provider binds
  `IRequestContextAccessor.Current.RequireTenant()`, so it throws `InvalidOperationException` in a
  `Tenantless` scope. A handle that `ITenantDatabaseFactory` opened uses
  `ITenantConnectionFactory.OpenAsync(tenantId)` instead (spec 0012 §5.1). The executor never
  receives a string; a batch is bound to one tenant for its lifetime and never issues `USE` or
  `ChangeDatabase`. Every SQL span carries `tellma.db.role = tenant | catalog`.
- **The held-lease path.** §3.4's exception has a door of its own, internal to `Tellma.Core`, that sends
  one statement and nothing else: a lease renewal, or the completion that records that a job ended. Neither interface above answers from the last-known entry, and
  neither offers a caller a way to ask for it.

**The application role.** Every tenant database and the catalog have a database role `tellma_app`.
The migrator creates it before the first migration and re-grants it idempotently from the model
after every `migrate`:

- `SELECT, INSERT, UPDATE, DELETE` on every schema the database's model maps;
- `UPDATE` on every `sq_<Table>` sequence (`sp_sequence_get_range` needs it);
- `EXECUTE ON TYPE` for every table type, through spec 0001's configured grant principals
  (`AddTellma` sets `tellma_app` as the default principal set).

The web application's principal — the managed identity's contained user in SaaS, the user of its
login on-prem, both named by `Tellma:Sql:ApplicationPrincipal` (§6.4) — is a member of `tellma_app`;
the migrator's principal owns the database. The role name is a platform constant, so migrations
never carry an environment-specific principal.

### 3.6 Secrets policy

Binding on every host:

- **No plaintext secret in any table, tracked file, log or metric.** No credential, key or token
  is stored in plaintext in `catalog.*` or any tenant table (a tenant's own credentials are spec
  0013's `Secret` keys, ciphertext only), in `appsettings*.json` checked into a repository (a test
  in the reference distribution scans tracked configuration for `Password=`, `Pwd=` and
  `ClientSecret` values), in logs (the factory redacts before logging) or in telemetry tags.
- **SaaS tenant databases and the catalog have no passwords.** The migrator runs
  `CREATE USER [<ApplicationPrincipal>] FROM EXTERNAL PROVIDER` in each fresh one and adds it to
  `tellma_app` (§6.4).
- **Secret configuration values** (`Tellma:Identity:ClientSecret`,
  `Tellma:Identity:ServiceClientSecret`, an on-prem SQL password, `Azure:SignalR:ConnectionString`)
  arrive through configuration providers: App Service Key Vault references or
  `Azure.Extensions.AspNetCore.Configuration.Secrets` (`AddAzureKeyVault`, `ReloadInterval` 15 min)
  in SaaS; environment variables or a key-per-file directory
  (`Microsoft.Extensions.Configuration.KeyPerFile`, fed by Docker or Kubernetes secrets or systemd
  `LoadCredential`) on-prem; user secrets in Development. An unresolved Key Vault reference fails
  startup (`core.key-vault-literals`).
- **No DPAPI** anywhere; every script runs on Linux.
- **Per-tenant secrets are spec 0013's `Secret` setting keys**: a tenant-database value protected
  with Data Protection under a purpose that names the tenant, so a clone or a restore under
  another tenant id cannot read it; `catalog.Tenants.Properties` may hold the *name* of such a
  secret, never its value.

### 3.7 The catalog write side

```csharp
// Tellma.Core.Tenancy (runtime)
public sealed record TenantRegistration(
    string Name, TenantCategory Category, int? LiveTenantId, TenantLocation? Location);

public interface ITenantCatalog                             // every member is one catalog transaction + version bump + local refresh
{
    Task<TenantDescriptor> RegisterAsync(TenantRegistration registration, string actor, int? requestedId = null);
    Task<TenantDescriptor> SetStateAsync(int tenantId, TenantState state, string? reason, string actor);
    Task RenameAsync(int tenantId, TenantDisplayNames names);
    Task RelocateAsync(int tenantId, TenantLocation location, string actor);
    Task<IReadOnlyList<TenantInfo>> ListAsync();            // from the store, never the snapshot
}

// Tellma.Core.Abstractions.Tenancy — derives from spec 0015's TellmaException
public sealed class TenantStateException(string Code, string Detail) : TellmaException;   // 409 tenant-registration-refused | tenant-illegal-transition | tenant-location-refused
```

| Member | Meaning |
|---|---|
| `RegisterAsync` | Inserts a `Provisioning` row, `Name` as its `Name1` (id from `catalog.sq_Tenants`, which starts at 1000, or `requestedId` when free — passed only by the migrator's seed path and `provision --tenant <id>`, §6.1; the admin surface of §5.9 never passes it); `Location` defaults to the catalog's own server and `<DatabasePrefix>.<Id>` under `default`; `Language1` is the distribution's default language. Refuses a `requestedId` outside 1–999, which the sequence could later issue, a `LiveTenantId` on a `Live` registration or one naming a tenant that is not `Live`, and a `Server` outside `Tellma:Sql:AllowedServers` (§3.5) (`TenantStateException` with `Code = tenant-registration-refused`; 409 on the wire, spec 0016 §7.1). |
| `SetStateAsync` | The suspension hook: validates the transition against §3.3's table (an illegal one is `TenantStateException` with `Code = tenant-illegal-transition`; a transition lost to a concurrent one is the same exception, translated from the `THROW 50409` of §7.5), runs the statement of §7.5, refreshes the local registry and notifies the listeners. `actor` is a subject, a client id, or `migrator`. |
| `RenameAsync` | Mirrors the tenant's name group and content-language codes from tenant settings (spec 0013's `SettingsService.Save` calls it post-commit, best effort). |
| `RelocateAsync` | Changes `Server`/`Database`/`CredentialProfile`; the tenant must be `Frozen` or `Provisioning`, since a write after the copy's snapshot would be lost, and the `Server` must be in `Tellma:Sql:AllowedServers` (§3.5); either refusal is `TenantStateException` with `Code = tenant-location-refused`, the state one translated from the `THROW 50409` of §7.5. Every instance reloads the snapshot, and with it the tenant's connection string, within one interval. The runbook: `set-state Frozen`, set the source database `READ_ONLY` (the application's principal holds DML grants only, §6.4), copy, `RelocateAsync`, `set-state` back, then `migrate --tenant <id>` (an unfreeze migrates nothing, §6.1). |

Catalog statements run as parameterised `SqlCommand`s over `OpenCatalogAsync()` inside
`Tellma.Core.Tenancy` (they never pass through the tenant-scoped prologue of spec 0014); the
membership table type is bound by metadata through spec 0012's `TableTypeBinder`. Every catalog
write is one transaction (`SET XACT_ABORT ON`) that also sets `CatalogState.Version = NEWID()`, so
the writing instance is consistent immediately and every other instance converges within one
refresh interval. A THROW from catalog SQL uses the platform band of spec 0012's `TellmaSqlErrors`:
`50409` for a refused state precondition (a transition lost to a concurrent one, or a relocation of
a tenant that is not `Frozen` or `Provisioning`), whose message is the `Code` of the
`TenantStateException` raised; `Detail` is a log-facing sentence naming the tenant and the refused
registration or transition. The catalog is not a home for tenant-data version tags.

### 3.8 The membership directory

```csharp
// Tellma.Core.Abstractions.Tenancy
public sealed record TenantMembership(TenantDescriptor Tenant, bool IsActive, DateTimeOffset UpdatedAt);

public sealed class TenantMembershipRecord                  // [TableType] standalone -> [catalog].[TenantMembershipList]
{
    public int TenantId { get; set; }
    [Collation("Latin1_General_100_BIN2"), Column(TypeName = "varchar(255)")]
    public string Subject { get; set; }                     // printable ASCII, no spaces; as catalog.TenantMemberships.Subject (§7.3)
    public bool IsActive { get; set; }
}

public interface ITenantMembershipDirectory
{
    Task<IReadOnlyList<TenantMembership>> ListAsync(string subject);       // excludes Retired; one catalog query
    Task RecordAsync(IReadOnlyList<TenantMembershipRecord> records);       // upsert; best effort; never fails a save
}
```

`catalog.TenantMemberships` is a navigation hint, never an authorization source. Three writers keep
it current; three readers use it.

- **Subjects** are printable ASCII with no spaces. SQL Server ignores trailing spaces when it compares,
  even under a binary collation, so two subjects that differ by one would read as the same person.
- **Post-commit writes.** Spec 0018 §3.6's `UserService` effects write the hint after an invite,
  activation or deactivation commits. This is a second transaction against the catalog; a failure
  is logged and metered, never surfaced.
- **Provisioning.** The migrator writes the bootstrap administrator's hint.
- **Reconciliation.** `MembershipReconcileService` is a hosted timer in `Tellma.Core.AspNetCore`
  (`Tellma:Tenancy:MembershipReconcileInterval`, default 24 h; first run five minutes after the
  first snapshot). Each instance runs it once per interval. It takes
  `sp_getapplock('tellma:membership-reconcile')` on the catalog with a
  zero timeout, which only keeps two runs from overlapping: a run is idempotent, so a second one by
  another instance changes nothing. It rebuilds the hint for every `Active` tenant from
  `core.Users (Subject, IsActive)` through `TenantMembershipList` with the statements of §7.5: one
  tenant query and one catalog transaction per tenant, a failed tenant logged and the run
  continued. It reads the catalog's clock before the tenant's users and leaves any hint written since
  then as it is, so it never undoes a save that committed meanwhile. The timer repairs any failed post-commit write without a deployment.
- **Readers.** `GET /bff/user` (§5.5), which the tenant picker and the SPA's launch redirect read
  (spec 0024 §9.3); the BFF's post-sign-in landing (§5.5); and the admin
  `GET /api/admin/v1/tenants/{id}/members` (§5.9). The directory answers in one catalog query and
  never opens a tenant database.
- **A stale hint is harmless.** The connect initializer re-verifies every entry into a tenant, so a
  stale hint can at most show a tenant that answers `404`, or hide one reachable by URL, until the
  next deployment. The connect step never writes the hint.

### 3.9 The sandbox context

`TenantSandboxContext : ISandboxContext` (scoped, registered by `AddTellma`) answers
`RequestContext.Tenant.Category == Sandbox` and throws `InvalidOperationException` when no tenant is
bound: a side-effecting connector called outside a tenant scope is a bug that must surface on the
first call rather than leak (unbound treated as live) or hide behind undelivered mail (unbound
treated as sandbox). The invariant is structural: every tenant-routed endpoint passes the tenant
middleware (the audit refuses any that would not) and every background scope is created by the
factory.

**Identity mail is platform mail.** It is about the user's own account, so no tenant's sandbox flag
routes it, whether the identity server is standalone or in-process. In-process, the engine shares the
host's container and cannot register an `ISandboxContext` of its own. The host therefore keys the engine's
email sender, and wraps the composed `ISandboxContext` for it: the wrapper answers `false` only while that
sender sends outside a tenant. A transport configured not to deliver, as in Development and in tests, still
does not.

## 4. The request context

### 4.1 The record

```csharp
// Tellma.Core.Abstractions.Tenancy
public enum PrincipalKind { Anonymous, User, ServiceAccount, System }

public sealed record AuthenticationAssurance(string? Acr, DateTimeOffset? AuthTime, DateTimeOffset? AcrAuthTime);

public sealed record RequestContext                         // immutable; one per unit of work
{
    public TenantDescriptor? Tenant { get; init; }          // null for tenantless work
    public PrincipalKind Kind { get; init; } = PrincipalKind.Anonymous;
    public string? Subject { get; init; }                   // sub, a service account's client id, or "system"
    public string? ClientId { get; init; }
    public string? SessionId { get; init; }                 // the authority's sid
    public string? SessionHandle { get; init; }             // the catalog session's handle (§7.4); cookie scheme only
    public AuthenticationAssurance? Assurance { get; init; }
    public int? UserId { get; init; }                       // late-bound by the connect initializer
    public string Language { get; init; } = "en";           // messages; BCP 47, no extensions
    public string Culture { get; init; } = "en";            // formatting; language and region ("ar-SA"), no extensions
    public CultureInfo CultureInfo { get; init; }           // Culture with the pinned Gregorian formats of spec 0013 §9.2: always Latin digits
    public string Calendar { get; init; } = "gc";           // gc | uq | et
    public ICalendarSystem CalendarSystem { get; init; }
    public int ContentLanguageIndex { get; init; } = 1;     // 1..3; the tenant content language matching Culture, else 1
    public string TimeZone { get; init; } = "UTC";          // the display zone: header -> User.PreferredTimeZone -> tenant
    public string TenantTimeZone { get; init; } = "UTC";    // binds today() and the TimeZone slot
    public DateTimeOffset Now { get; init; }
    public DateOnly Today { get; init; }                    // in TenantTimeZone
    public TenantSettings? TenantSettings { get; init; }    // null for tenantless work
    public string Client { get; init; } = "web";            // web | mcp | worker — spec 0016's client set
    public string? OriginTraceParent { get; init; }         // log correlation only; never a tracing instruction
    public bool IsSandbox { get; }                          // derived
    public bool IsSystem { get; }                           // derived: Kind = System
    public bool IsServiceAccount { get; }                   // derived: Kind = ServiceAccount
    public TenantDescriptor RequireTenant();                // throws InvalidOperationException when not tenant-scoped
    public static RequestContext Tenantless(ICalendarSystem calendarSystem, DateTimeOffset now);   // the tenantless context
}

public sealed record RequestContextSnapshot(
    int TenantId, PrincipalKind Kind, string? Subject, int? UserId, string Client, string? TraceParent);

public interface IRequestContextAccessor
{
    RequestContext Current { get; }                         // Tenantless when nothing set one
}

public interface IRequestContextInitializer
{
    int Order { get; }
    Task<RequestContext> InitializeAsync(RequestContext context, RequestContextInputs inputs);
}

public sealed record RequestContextInputs(
    string? AcceptLanguage, string? RequestedCalendar, string? RequestedTimeZone, string? Client,
    string? MessageLanguage, string? MessageCalendar, bool SuppressActivityStamp = false);
```

| Member | Meaning |
|---|---|
| `Tenant`, `Kind`, `Subject`, `ClientId`, `SessionId`, `SessionHandle`, `Assurance`, `Now`, `Client`, `OriginTraceParent` | Set by the tenant middleware (§4.3) or the scope factory (§4.4) before any initializer runs. `Now` is fixed at the start of the unit of work from `TimeProvider`. |
| `SessionId`, `SessionHandle` | `SessionId` is the authority's `sid`. `SessionHandle` is the handle of the `catalog.Sessions` row (§7.4), read by the tenant middleware from the cookie ticket's properties (§5.5); null on bearer surfaces and in background scopes. It is the value that addresses one BFF session across tenants (spec 0021 §6.2); the session key itself never leaves the session store. |
| `OriginTraceParent` | Log-correlation data: the scope factory copies the snapshot's `TraceParent` into it and the logger scope of §9 carries it. Nothing starts, parents or links an activity from it — the activity a scope runs under belongs to the caller (§4.4; spec 0020 §9). |
| `UserId` | Set by spec 0014's connect initializer at `Order` 100; `null` before it and for `Anonymous`. A `System` snapshot binds `WellKnownIds.SystemUserId`. |
| `Language`, `Culture`, `CultureInfo`, `Calendar`, `CalendarSystem`, `ContentLanguageIndex`, `TimeZone`, `TenantTimeZone`, `Today`, `TenantSettings` | Set by spec 0013's negotiation initializer at `Order` 200 with the precedence request header → the user's stored preference → the tenant's settings → platform defaults (`en`, `gc`, `UTC`); where set, the message inputs of `RequestContextInputs` come first (below). The culture's region follows spec 0013 §9.2. Culture names are stripped of `-u-` extensions before negotiation; the calendar is never encoded in the culture name. |
| `TimeZone` versus `TenantTimeZone` | The display zone formats instants in messages and exports; the tenant zone computes `Today` and binds spec 0008's `today()` and `TimeZone` slots. No client header asserts today: a client cannot move a tenant's business date. |
| `Client` | From the `Tellma-Client` header's name part, one of `ApiOptions.ClientNames` (§5.4); the MCP request filter sets `mcp`. |
| `Tenantless` | `Tenant = null`, `Kind = Anonymous`, platform defaults, with the calendar and the time it is given; the holder's value on tenantless surfaces. |
| `RequestContextSnapshot` | The serialisable copy a background caller hands to `CreateScopeAsync` (§4.4): the principal, the client and the trace parent, never a locale field. Spec 0020's worker composes it from the job row's `RunAsUserId` and `TraceParent` (null for a partition of several jobs, spec 0020 §8); the migrator's step runner composes a `System` one (§6.2). The locale fields are resolved in the scope by spec 0013's negotiation initializer (§4.4). |
| `IRequestContextInitializer` | A pure function from a context and the request inputs to a new context; run in `Order` by the access guard and the scope factory. Spec 0014 at 100, spec 0013 at 200. |
| `RequestContextInputs` | On the web surface, the first four are extracted by the host from `Accept-Language`, `Tellma-Calendar`, `Tellma-Time-Zone` and `Tellma-Client`, and neither message member is passed; spec 0016 §11.4's MCP filter passes both. `MessageLanguage`, when set and offered by the language catalogue, is the message language and formatting culture; `MessageCalendar`, when set, is the formatting calendar even outside the tenant's pair; `ContentLanguageIndex` derives from the rest of the negotiation, never from `MessageLanguage` (spec 0013 §9.2). `SuppressActivityStamp` is set by the front door for a background call, so the connect step stamps no activity (spec 0014 §7.1). Empty in a background scope (§4.4). |

### 4.2 The holder and the two writers

```csharp
// Tellma.Core.Tenancy (runtime)
public interface IRequestContextHolder : IRequestContextAccessor   // scoped; platform-internal writer
{
    void Set(RequestContext context);
}

public interface ITenantAccessGuard
{
    Task EnsureAccessAsync(TenantAccessRequirement requirement);
}

public sealed record TenantAccessRequirement(bool IsMutation, RequireAssuranceMetadata? Assurance);

// Tellma.Core.Abstractions.Tenancy
public sealed record RequireAssuranceMetadata(string Acr, TimeSpan? MaxAge);   // endpoint metadata; stamped from IsSensitive by the projection
```

The holder is scoped. Nothing stores the context in an `AsyncLocal`, a static or a singleton;
singletons take `IServiceScopeFactory` and open a scope. `Activity.Current` carries
`tellma.tenant.id` as a diagnostics mirror only. Exactly two writers exist: the tenant middleware
plus the access guard for requests, and the scope factory for background work. Every service reads
through `IRequestContextAccessor.Current`; `IHttpContextAccessor` never appears in Core services.
SignalR runs hub methods in DI scopes of its own, where the holder stays `Tenantless`; the hub reads
the claims its front door minted instead (§4.3, spec 0021 §6.1).

### 4.3 Requests: the tenant middleware and the access guard

`TenantMiddleware` (`Tellma.Core.AspNetCore`, after `UseAuthorization` and the CSRF middleware)
reads `tenantId` from the endpoint's route values:

- **No route value** → the holder stays at `Tenantless`; the request proceeds (tenantless
  surfaces).
- **A route value** → `ITenantRegistry.Find` (no I/O). Unknown, `Retired` or `Provisioning` → `404
  tenant-not-found`; snapshot beyond `MaxStaleness` → `503 catalog-unavailable`; otherwise the
  holder is set with the tenant part, the principal part (`Kind` per §5.5, `Subject`, `ClientId`,
  `SessionId`, `Assurance` from the authenticated principal's `sub`, `azp`/`client_id`, `sid`,
  `acr`, `auth_time`, `tellma_acr_auth_time`; `SessionHandle` from the cookie ticket's properties,
  §5.5), `Now`, `Client`, and the request `Activity` is tagged `tellma.tenant.id`. Placement after
  authorization means an anonymous probe receives `401` before it can learn whether a tenant id
  exists; binding before the endpoint means any tenant-scoped service injected as a handler argument
  already sees the tenant.

`ITenantAccessGuard.EnsureAccessAsync(requirement)` is the single decision whether the bound
principal may proceed against the bound tenant. Three front doors call it:

- **`TenantAccessFilter`**, an endpoint filter on every tenant route group but `Hub`.
- **Spec 0016's MCP request filters.** The MCP SDK maps request delegates that endpoint filters do
  not reach.
- **`TenantMiddleware`, on the `Hub` group** (the hub's front door, below). `MapHub` maps
  connection endpoints, not route handlers, so no endpoint filter runs on them.

It runs, in order:

1. **The initializers** in `Order`, the connect step first: spec 0014's connect step (resolves
   `Subject` or `ClientId` to
   the tenant user through `IUserConnector.Connect()`; a non-member or a deactivated user raises
   `TenantNotFoundException`), then
   spec 0013's negotiation. On the served path the verification may ride the first business batch,
   whose executor raises the same exception on a failed deferred check, so the optimistic path fails
   closed.
2. **State verdict** per §3.3 for the requirement's `IsMutation` and `AllowWhenReadOnly`
   (`Suspended`; `Frozen` mutations; `ReadOnly` mutations not `AllowWhenReadOnly`; a
   `Provisioning` tenant was already refused by the middleware). A refused request sends no business
   batch to carry a deferred check. So when its connection came from the cache, the guard verifies
   membership in a round trip of its own before it answers, and a non-member gets `404`.
3. **Assurance.** When `requirement.Assurance` is present: a `ServiceAccount` principal, which has
   no `auth_time` to step up, gets spec 0015's `IndividualRequiredException` (403
   `individual-required`); otherwise, when the session's `acr` ranks below `Assurance.Acr` (§5.5), or
   `MaxAge` is set and `AcrAuthTime` (else `AuthTime`) is older than it, the guard raises
   `StepUpRequiredException(Acr, MaxAge)` — as does spec 0014's `RequireAsync` for a sensitive
   pair a service checks in code, under the same bar — which the host answers with spec 0003's
   `401 insufficient_user_authentication` challenge (`StepUpChallenge.Write`).

Each initializer returns a new immutable context; the guard sets the final one. After
`EnsureAccessAsync` returns, `UserId` is set or the request was refused — the whole contract the
service pipeline relies on. Apart from step 2's own membership check, the guard touches no tenant
database itself. Its verdicts meter
`tellma.tenancy.resolutions` by `outcome`.

The hub and MCP front doors follow the same order. The rate limiter's route, user and tenant permits are
taken once membership and the state verdict have passed (§5.1), before assurance (spec 0016 §5.1).

**The hub's front door.** On an endpoint whose `TenantEndpointMetadata.Surface` is `Hub` (the
negotiate and, self-hosted, the WebSocket connect), `TenantMiddleware` does three things after
binding:

1. It calls `EnsureAccessAsync(new TenantAccessRequirement(IsMutation: false, Assurance: null))`.
2. It runs one prologue-only `Read` batch through spec 0014's `IGuardedBatchRunner`. A connect
   sends no business batch, so the deferred membership check of step 1 above would never run; this
   round trip refuses a deactivated user even when the connect cache is warm.
3. It adds spec 0021 §6.1's hub claims to `HttpContext.User` as one more identity.

A refusal answers like any tenant request (`404 tenant-not-found`, the state verdicts), and the
SPA reads it from the negotiate (spec 0025 §8.5).

### 4.4 Background work: the tenant scope factory

```csharp
// Tellma.Core.Abstractions.Tenancy
public interface ITenantScopeFactory
{
    Task<TenantScope> CreateScopeAsync(RequestContextSnapshot snapshot, bool allowNonActive = false);
}

public sealed record TenantScope(IServiceProvider Services) : IAsyncDisposable;
```

`CreateScopeAsync` re-resolves the tenant from the registry (its state may have changed) and throws
`TenantUnavailableException` for every state but `Active` and `ReadOnly`; creates an
`AsyncServiceScope`; sets the
holder from the snapshot with `Kind`, `Subject`, `UserId`, `Client` and `OriginTraceParent` (the
snapshot's `TraceParent`, log-correlation data per §4.1); and runs the initializers:
`IUserConnector.ConnectAsUser` for `User` and `ConnectAsSystem` for `System` (which binds
`WellKnownIds.SystemUserId`), then spec 0013's negotiation initializer at `Order` 200 with empty
`RequestContextInputs`, which resolves the locale fields from the run-as user's stored preferences,
then the tenant's settings (spec 0013 §9.3). It starts no activity: the caller owns the activity the
scope runs under — spec 0020 §9's worker opens the scope inside its `process <key>` root and the
migrator's step runner inside its step activity (§6.2) — so the connect and data spans nest under
the caller's. `allowNonActive: true` is the migrator's door: it also accepts `Provisioning` and
`Frozen` (never `Suspended` or `Retired`) and requires `Kind = System` — any other `Kind` with the
flag set throws `InvalidOperationException` before a scope exists. The migrator's step runner
(§6.2) and the admin surface's support-request reads (spec 0026 §12.7) pass it; a job scope never
does. Beyond §3.4's staleness bound no scope opens: a lease renewal and the record that a job ended
use §3.5's held-lease path, which is no tenant scope. Callers: spec 0020's worker (the only background caller), the migrator's
provisioning steps and those reads (`Kind = System`). Scopes meter `tellma.tenancy.scopes` by
`kind ∈ request | background`.

### 4.5 Listeners

```csharp
// Tellma.Core.Abstractions.Tenancy
public interface ITenantStateListener
{
    Task OnStateChangedAsync(TenantDescriptor tenant, TenantState? previous);
    Task OnRemovedAsync(TenantDescriptor tenant);         // the tenant left the snapshot; it now answers as if it did not exist
}

public interface ISessionTerminationListener
{
    Task SessionsTerminatedAsync(string subject, IReadOnlyList<string> sessionHandles);   // handles of §7.4, never keys
    Task SessionsReplacedAsync(string subject, IReadOnlyList<string> sessionHandles);     // default body: SessionsTerminatedAsync
    Task TenantAccessRevokedAsync(int tenantId, string subject);
}
```

Spec 0021's `TellmaHub` connection tracker implements both: it closes a suspended or removed tenant's
connections, closes a revoked user's connections for that tenant, and ends sessions. Spec 0020's
worker also implements `ITenantStateListener`, to stop polling a tenant that leaves `Active` and
`ReadOnly`. So does spec 0012's id allocator, to forget a tenant's buffered ids when it leaves the
registry, and when it enters or leaves `Frozen`, the state a relocation and a point-in-time restore pass
through: a restored database's sequences restart below ids already issued, at an unchanged location. An
instance that saw no freeze is covered by the buffer's key (§3.4), when the location changed.

- **`OnStateChangedAsync` and `OnRemovedAsync`** are called by the registry.
- **`SessionsTerminatedAsync`** is called by the session store (§5.5) on back-channel logout and
  revocation, with the handles (§7.4) of the deleted rows. `POST /bff/logout` calls it with the
  caller's own handle before that row is deleted. A session key reaches no listener and no log. It
  runs on the instance that served the logout or the revocation.
- **`SessionsReplacedAsync`** is called by the session store (§5.5) when a sign-in in the same
  browser replaces a session: a step-up, a second sign-in, or another user's sign-in over it. The
  subject is the replaced session's. The old session has ended as finally as a terminated one, but
  the browser is about to hold a new one, so the hub's clients wait for it (spec 0025 §8.5).
- **`TenantAccessRevokedAsync`** is called by spec 0018's `UserService` after a deactivation
  commits. It runs on the instance that served the deactivation; spec 0021 §6.5 says how the other
  instances' connections close.

Listener failures are logged, never thrown into the caller.

### 4.6 Exceptions

```csharp
// Tellma.Core.Abstractions.Tenancy — derive from spec 0015's TellmaException
public sealed class TenantNotFoundException(int TenantId) : TellmaException;   // 404 tenant-not-found
public sealed class TenantUnavailableException(
    int TenantId, TenantState? State, string Code, TimeSpan? RetryAfter) : TellmaException;   // 503 catalog-unavailable | tenant-schema-behind; 403 tenant-suspended | tenant-read-only | tenant-frozen; 404 tenant-not-found
public sealed class StepUpRequiredException(string Acr, TimeSpan? MaxAge) : TellmaException;   // 401 step-up-required + WWW-Authenticate
```

`TenantNotFoundException` also covers a `Provisioning` tenant on a request, non-members and deactivated
users (raised by the tenant middleware, the connect initializer and the executor's deferred
verification). `TenantUnavailableException` carries `tenant-not-found` for a background scope on a
`Provisioning`, `Retired` or unknown tenant (§4.4). With code `tenant-schema-behind` (`State = null`,
`RetryAfter` 30 s) it is raised by spec 0012's executor when the tenant database's recorded schema
fingerprints do not include the running model's (spec 0012 §4.3); a request answers it to an active
member only (§3.3). Spec 0016 maps the three, and §3.7's `TenantStateException`, to problem details; CSRF
rejection is `403 csrf-rejected` (§5.4). Problem codes are kebab-case.

## 5. The web host

### 5.1 `AddTellma`, `UseTellma`, `MapTellma`

```csharp
// Tellma.Core.AspNetCore
public static class TellmaWebApplicationBuilderExtensions
{
    public static WebApplicationBuilder AddTellma(
        this WebApplicationBuilder builder, string slug, Action<TellmaBuilder> compose,
        Action<TellmaBuilder>? composeWeb = null);
}

public static class TellmaApplicationBuilderExtensions
{
    public static WebApplication UseTellma(this WebApplication app);
}

public static class TellmaEndpointRouteBuilderExtensions
{
    public static TellmaEndpoints MapTellma(this WebApplication app);
}

public sealed class TellmaEndpoints
{
    public RouteGroupBuilder Web { get; set; }
    public RouteGroupBuilder Api { get; set; }
    public RouteGroupBuilder Hub { get; set; }
    public RouteGroupBuilder Blobs { get; set; }
    public RouteGroupBuilder Tenantless { get; set; }
}

public static class TellmaEndpointConventions                   // fluent on the mapped endpoint
{
    public static TBuilder AsTenantlessEndpoint<TBuilder>(this TBuilder builder, string reason)
        where TBuilder : IEndpointConventionBuilder;
    public static TBuilder WithMutation<TBuilder>(this TBuilder builder, bool isMutation)
        where TBuilder : IEndpointConventionBuilder;
    public static TBuilder RequireSecurable<TBuilder>(this TBuilder builder, string resource, string action)
        where TBuilder : IEndpointConventionBuilder;
    public static TBuilder AllowMember<TBuilder>(this TBuilder builder)
        where TBuilder : IEndpointConventionBuilder;
    public static TBuilder AcceptsBinary<TBuilder>(this TBuilder builder, long maxBytes)
        where TBuilder : IEndpointConventionBuilder;
}

public static class TellmaAuthentication
{
    public const string SessionScheme = "Tellma.Session";
    public const string OidcScheme = "Tellma.OpenIdConnect";
    public const string BearerScheme = "Tellma.Bearer";
    public const string SessionCookieName = "__Host-tellma.session";
    public const string ProfileCookieName = "tellma.profile";
    public const string CsrfHeaderName = "Tellma-Client";
}

public static class TellmaPolicies
{
    public const string Web = "Tellma.Web";
    public const string Api = "Tellma.Api";
    public const string Mcp = "Tellma.Mcp";
    public const string ControlPlane = "Tellma.ControlPlane";
}

public enum TenantSurface { Web, Api, Mcp, Hub, Blobs }

public sealed record TenantEndpointMetadata(TenantSurface Surface, bool IsMutation, bool AllowWhenReadOnly);
public sealed record TenantlessEndpointMetadata(string Reason);
public sealed record AcceptsBinaryMetadata(long MaxBytes);
```

- **`AddTellma(builder, slug, compose, composeWeb)`** calls
  `services.AddTellma(slug, configuration, environment, …)` (§2.3) with one composer that runs
  `compose` and then `composeWeb` when given on the same `TellmaBuilder`, so both pass the gates of
  §2.3 in one realisation (`composeWeb` is web-only composition: a realtime mode, service
  registrations that need `Tellma.Core.AspNetCore`; a feature or entity added there diverges the two
  hosts' models and fails the parity test of §1.3), then `AddTellmaAspNetCore(configuration)`: the
  schemes and policies (§5.5), the session store, CSRF options, Data Protection and forwarded
  headers (§5.8), the endpoint audit and health checks, `SessionSweepService`, Serilog from the
  `Serilog` section, OpenTelemetry (the platform meters and activity sources, ASP.NET Core,
  HttpClient and SqlClient instrumentation — the last with an enrich callback that removes
  `db.query.text` and `db.query.summary` from every span, so the batch text reaches logs only
  through spec 0012's slow-round-trip event, and the span is named per spec 0012 §6.1; Azure Monitor
  gated on `APPLICATIONINSIGHTS_CONNECTION_STRING`), and — when `Tellma:Identity:Mode = InProc` —
  `AddTellmaIdentity` (§5.7). `TellmaMigrator.RunAsync(args, slug, compose)` never sees
  `composeWeb`, so both hosts build their EF models from `compose` alone (§1.3).
- **`UseTellma()`** installs this pipeline in this fixed order and nothing else. Custom middleware
  goes between `UseTellma()` and `MapTellma()`.
  1. The header stamp: `Tellma-Trace-Id` and `Tellma-Build` on every response, so early refusals
     (CSRF 403, 412, 429, tenant 404) carry them (spec 0016 §6.2).
  2. Forwarded headers, guarded as §5.8 states.
  3. Serilog request logging.
  4. The exception handler producing RFC 9457 problem details (the mapping is spec 0016's).
  5. HSTS and HTTPS redirection, outside Development.
  6. Response compression (spec 0016 §8.4).
  7. `UseRouting`.
  8. `UseTellmaIdentity` (in-proc only).
  9. `UseAuthentication`, then `UseAuthorization`.
  10. The rate limiter (spec 0016 §8.2) for the caller's limits that need no tenant:
      `tellma-anonymous`, `tellma-login`, `tellma-telemetry` and `tellma-user-across-tenants`. It comes
      after authentication, so a policy may partition by the principal.
  11. Request timeouts (spec 0016 §8.3).
  12. Output caching (spec 0016 §8.5).
  13. `TellmaCsrfMiddleware`.
  14. `TellmaContractMiddleware` (spec 0016 §3.10).
  15. `TenantMiddleware`. The route, user and tenant permits are taken after it, once membership and the
      state verdict have passed (§4.3), so a caller outside a tenant never spends that tenant's permits.
- **`MapTellma()`** maps the endpoints below, then runs the endpoint audit (§5.3). It returns
  `TellmaEndpoints` so a distribution maps custom endpoints onto `Web` and inherits every filter.
  - **Tenantless platform routes:** `/api/distribution-info`, `/health/live`, `/health/ready`,
    `/bff/*`, `/api/admin/*` (when enabled, §5.9), `/api/webhooks/{key}` (when
    `Tellma.Core.Webhooks` is composed), the in-proc identity endpoints and
    `/.well-known/oauth-protected-resource/{tenantId:int:min(1)}/mcp`.
  - **The client telemetry relay** `POST /api/client-telemetry`, mapped as spec 0026 §6.1 defines
    it.
  - **The tenant route groups** of §5.2, filled by feature contributions: spec 0016's projected
    endpoints (settings, inbox, job and schedule endpoints among them), spec 0021's
    `/{tenantId}/hub`, spec 0017's `/{tenantId}/blobs/{kind}` and `/{tenantId}/blobs/{kind}/{id}`,
    spec 0016's `/{tenantId}/mcp`.
  - **The SPA**, under spec 0024 §6's rules. Static assets are endpoint-routed and stamped
    `TenantlessEndpointMetadata("spa-assets")`, anonymous, with cache headers by the hashed name.
    Navigations fall back to `index.html` through one tenantless `MapFallback` (§3.1); `index.html`
    carries its security headers and CSP.

| Member | Meaning |
|---|---|
| `AsTenantlessEndpoint(reason)` | Stamps `TenantlessEndpointMetadata(reason)`; required on every endpoint a distribution maps outside a tenant group. |
| `WithMutation(isMutation)` | Stamps `TenantEndpointMetadata.IsMutation` on a hand-mapped tenant endpoint; `AllowWhenReadOnly` stays false, so a `ReadOnly` tenant refuses a hand-mapped mutation (§3.3). |
| `RequireSecurable(resource, action)` | Stamps spec 0014's `SecurableEndpointMetadata` on a hand-mapped tenant endpoint; the securable must be registered (spec 0014's audit). |
| `AllowMember()` | Stamps `MemberEndpointMetadata`: any active member may call; no securable. |
| `AcceptsBinary(maxBytes)` | Stamps `AcceptsBinaryMetadata`; the only endpoints with a non-JSON body (spec 0017's upload). |

### 5.2 Route groups and policies

- `Web` = `/{tenantId:int:min(1)}/api/web`, `RequireAuthorization(TellmaPolicies.Web)`,
  `AddEndpointFilter<TenantAccessFilter>()`, metadata `TenantEndpointMetadata(Web, …)`, spec 0016's
  JSON conventions.
- `Api` = `/{tenantId:int:min(1)}/api/v{version:apiVersion}`, policy `Tellma.Api` and
  `TenantAccessFilter` (the public API's seam; nothing mapped this release; spec 0016 §12.2).
- `Blobs` = `/{tenantId:int:min(1)}/blobs`, a sibling group on `TellmaPolicies.Web` with the same
  filter and its own `Surface`.
- `Hub` = `/{tenantId:int:min(1)}/hub`, a sibling group on `TellmaPolicies.Web` with its own
  `Surface` and no endpoint filter: none reaches `MapHub`'s endpoints, and the tenant middleware is
  its front door (§4.3).
- The MCP endpoint `/{tenantId:int:min(1)}/mcp` on `Tellma.Mcp` when spec 0016's MCP feature is
  composed; the guard runs in the MCP request filters.
- `Tenantless` = `/api`, for tenantless endpoints a distribution adds; each must call
  `AsTenantlessEndpoint`.

Endpoint filters reach route handlers alone. So every group that carries `TenantAccessFilter` also adds a
group-level `Finally` convention as a backstop: it runs after an endpoint's own conventions and wraps
every endpoint of the group, whatever mapped it, in the same guard.

The application's fallback authorization policy is `RequireAuthenticatedUser` under the
`Tellma.Session` scheme, so an endpoint with no authorization metadata denies anonymous callers.
`AllowAnonymous` is permitted only on an endpoint carrying `TenantlessEndpointMetadata`: the
information document, the health probes, the BFF login and back-channel receiver, the
protected-resource metadata document, the webhook receivers, the Development OpenAPI document (spec
0016 §12.1), the SPA's static assets (spec 0024 §6), the SPA fallback and the identity engine's own
endpoints.

### 5.3 The endpoint audit

`TellmaEndpointAudit` (`host.endpoint-audit`, a check over `EndpointDataSource` run by `MapTellma`
and again by the realised gate) fails startup, naming route and method, when:

- an endpoint whose route begins with the `tenantId` parameter lacks `TenantEndpointMetadata`, lacks
  a policy from the set allowed for its surface (`Web`, `Hub`, `Blobs` → `Tellma.Web`; `Api` →
  `Tellma.Api`; `Mcp` → `Tellma.Mcp`), carries `IAllowAnonymous`, or does not carry exactly one of
  `SecurableEndpointMetadata` and `MemberEndpointMetadata` (spec 0014 §4.5);
- a cookie-scheme `GET` endpoint is stamped `IsMutation = true`;
- a CORS policy is attached to any cookie-authenticated endpoint;
- an endpoint carrying `IAllowAnonymous` lacks `TenantlessEndpointMetadata`;
- any other endpoint has neither an authorization policy nor `TenantlessEndpointMetadata` — the
  platform stamps the routes it maps, the webhook receivers and the in-proc identity engine's
  endpoints among them (§5.7), and `AsTenantlessEndpoint` marks a distribution's;
- a distribution's endpoint is under a policy that names no authentication scheme, as a bare
  `RequireAuthorization()` puts it under the default policy: its scheme would then depend on the host's
  defaults. The in-proc identity engine's own `[Authorize]` endpoints are exempt and keep the engine's
  scheme (§5.7);
- a distribution endpoint's first segment is a word of `TellmaRoutes.ServerFirstSegments` or
  `SpaFirstSegments` (spec 0024 §3.2), unless it sits on the `Tenantless` group, whose endpoints
  must not sit under a platform route there (`/api/admin`, `/api/distribution-info`,
  `/api/client-telemetry`, `/api/webhooks`);
- a stack's `ResourceSegment`, or the second segment of a distribution's tenant route outside the
  platform's groups, is a word of `TellmaRoutes.ServerTenantSegments` or `SpaTenantSegments`. The
  server words name the platform's tenant surfaces and the SPA words its core pages at
  `/{tenantId}/{word}`, so an entity with that segment could not be routed.

The same walk checks the securable rules of spec 0014 §4.5 and the projection rules of spec 0016
§4.6.

### 5.4 CSRF

`TellmaCsrfMiddleware` (after `UseAuthorization`, before `TenantMiddleware`; it reads the matched
endpoint's metadata) is the one CSRF control of every surface, tenant and tenantless alike, and
runs ahead of every endpoint filter. It applies to every request to an endpoint whose authorization
policy uses the `Tellma.Session` scheme (`Tellma.Web` and the fallback) and whose method is not
`GET`, `HEAD` or `OPTIONS`, in order:

1. If `Sec-Fetch-Site` is present it must be `same-origin` or `none`; else `403 csrf-rejected`
   (`rule = sec_fetch_site`).
2. If `Origin` (or, when absent, `Referer`) is present its origin must equal `Tellma:PublicOrigin`;
   else `403` (`rule = origin`).
3. The request must carry `Tellma-Client: <name>/<version>` with `<name>` in
   `ApiOptions.ClientNames` (default `web`) and a `<version>` of 1 to 128 visible ASCII characters; else
   `403`
   (`rule = header`). The name part is `RequestContext.Client` and spec 0016's `tellma.client`
   tag, a closed set; the version part is logged, never a metric tag. `DeploymentVersions` (§2.2) owns
   the version's bound, and composition refuses a distribution version that the web client could not
   send. A custom header forces a
   CORS preflight for any cross-origin caller, and no CORS policy exists anywhere in the platform,
   so the preflight fails.
4. A request with a body must declare `Content-Type: application/json` (parameters ignored); an
   endpoint carrying `AcceptsBinaryMetadata` accepts any declared type instead, and the header
   stays required; else `415` (`rule = content_type`).

Cookie-authenticated `GET`s (`/bff/user`, blob downloads) and the hub negotiate — requests a
browser cannot decorate — are exempt from the header, subject to rules 1–2 when the headers are
present, and must be side-effect free (§5.3); the hub rejects a cross-origin negotiate outright.
Bearer surfaces, anonymous endpoints and the in-proc identity engine's endpoints, which carry no
`Tellma.Session` policy, are exempt. `SameSite=Lax` stays: `Strict` breaks the post-login redirect
chain and deep links; the required header is the equivalent control.

### 5.5 Authentication: schemes, the session store, refresh, back-channel logout, BFF endpoints

The SPA authenticates through the distribution's own BFF: a cookie session stored in the catalog,
kept alive by token refresh and ended by back-channel logout. Bearer tokens authenticate the MCP,
public API and control-plane surfaces, each under its own policy.

```csharp
// Tellma.Core.AspNetCore
public interface ICatalogSessionStore : ITicketStore        // rows in catalog.Sessions; per-instance cache; revocation
{
    Task RevokeBySidAsync(string sid);
    Task RevokeBySubjectAsync(string subject);
    Task<int> SweepAsync();
}

public static class StepUpChallenge
{
    public static void Write(HttpResponse response, string acrValues, int? maxAge);
}

public interface IAuthenticationPolicyProvider              // login-time constraints; default none
{
    Task<LoginPolicy> GetLoginPolicyAsync(int? tenantId);
}

public sealed record LoginPolicy(string? AcrValues, TimeSpan? MaxAge, IReadOnlyList<string>? AllowedMethods);

public sealed record LogoutResult(string RedirectUrl);     // POST /bff/logout: the end-session URL ("global") or "/signed-out" ("local")
```

- **Cookie scheme `Tellma.Session`.** Cookie `__Host-tellma.session` (`tellma.session` under plain
  HTTP in Development), `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`; sliding
  `Tellma:Session:IdleLifetime` (default 7 days, equal to the authority's refresh-token idle
  window); absolute `Tellma:Session:AbsoluteLifetime` (default 90 days); `SessionStore =
  CatalogSessionStore`; `EventsType = TellmaSessionEvents`. The cookie is persistent, so it survives
  a browser restart: `/bff/login` challenges with `AuthenticationProperties.IsPersistent = true`,
  and the cookie's `Expires` is the row's `ExpiresAt` (§7.4). Every renewal re-issues it with the
  new `Expires`. The cookie carries only a 256-bit random session key (43-character base64url);
  the ticket — principal, `sid`, tokens — is `TicketSerializer` output protected by an
  `IDataProtector` (purpose `Tellma.Core.AspNetCore.Session`) in `catalog.Sessions`. At creation
  the store computes the row's `Handle` (§7.4) and stamps it into the ticket's properties, so every
  `RetrieveAsync` returns it with the ticket and the tenant middleware binds it as
  `RequestContext.SessionHandle` (§4.3); the key stays inside the cookie and the store.
  A sign-in over a live session ends that session, in this order: the new row is stored, the old
  row is deleted and evicted, the listeners hear `SessionsReplacedAsync` (§4.5), and only then the
  answer brings the new cookies. So a copy of the old cookie is worthless before the new one exists.
  `RetrieveAsync` consults a per-instance bounded `MemoryCache` (`Tellma:Session:CacheTtl`, default
  60 s, 50,000 entries) and falls back to one primary-key read (§7.5), which stamps the row's
  `TokensVersion` into the ticket's properties (`StoreAsync` stamps 0); `RenewAsync` writes through,
  guarded by that `TokensVersion` (§7.5), and on zero rows evicts the key and re-reads, so a renewal
  never overwrites a refreshed ticket; `RemoveAsync` deletes and evicts. The TTL is the maximum time
  a revoked session keeps working on an instance other than the one that revoked it.
  `IApiEndpointMetadata` makes API endpoints answer `401`/`403` instead of redirecting.
- **OIDC scheme `Tellma.OpenIdConnect`.** `Authority = Tellma:Identity:Authority` (the host's own
  origin + `/id` in in-proc mode), `ClientId = slug`, `ClientSecret` from configuration,
  `ResponseType = code`, PKCE, `PushedAuthorizationBehavior = Require` (spec 0003 carries assurance
  and allowed methods inside PAR; a downgrade fails closed), `SaveTokens = true`,
  `MapInboundClaims = false`, `GetClaimsFromUserInfoEndpoint = false`, scopes
  `openid profile email offline_access tellma_api`, `CallbackPath = /signin-oidc`,
  `SignedOutCallbackPath = /signout-callback-oidc`, `SignedOutRedirectUri = /signed-out`.
  Principal claims kept: `sub`, `sid`, `name`, `email`, `locale`, `acr`, `amr`, `auth_time`,
  `tellma_acr_auth_time`. `OnTokenValidated` rejects a principal without `sub` or `sid`.
- **Refresh-anchored liveness** (`TellmaSessionEvents.ValidatePrincipal`). The event refreshes when
  the stored access token expires within `Tellma:Session:RefreshSkew` (default 60 s).
  - **Refresh.** The event re-reads the session row, bypassing the cache. If `TokensVersion`
    already moved (another instance refreshed), it adopts the newer ticket. Otherwise it redeems
    the refresh token at the authority and writes the new ticket with the compare-and-set of §7.5,
    stamping the incremented `TokensVersion` into its properties; a lost CAS re-reads and adopts.
  - **Timings.** One redemption has 5 seconds, and is retried at most twice, 1 second apart. One that
    never reached the authority is not retried. When the refresh fails either way, it backs off for 20
    seconds, during which the session is served without another attempt.
  - **One refresh per session.** Concurrent requests on one session refresh once: an in-process
    single flight per key, and the authority's 30 s reuse leeway covers the cross-instance race the
    CAS does not.
  - **Success** → `ReplacePrincipal` + `ShouldRenew`. The refreshed id token's `acr`, evidence
    time, `name` and `locale` replace the principal's.
  - **`invalid_grant` or any 4xx** → `RejectPrincipal`. The row is deleted, and the SPA receives
    `401` and re-enters the challenge. So authority-side sign-out-everywhere, policy tightening and
    user disablement take effect within one access-token lifetime, even when back-channel delivery
    failed.
  - **A 5xx or network failure** keeps the session for up to `Tellma:Session:MaxAuthorityOutage`
    (default 1 h); after that the session is rejected.
- **Back-channel logout receiver** `POST /bff/backchannel-logout` (anonymous by design,
  `application/x-www-form-urlencoded`, parameter `logout_token`; the URI provisioning registers as
  `tellma:backchannel_logout_uri`). Validation with the OIDC handler's own configuration manager:
  signature against the JWKS, `iss`, `aud = slug`, `typ = logout+jwt`, `iat` within ±5 min, `events`
  containing `http://schemas.openid.net/event/backchannel-logout`, no `nonce`, `sid` or `sub`
  present. Then the delete of §7.5 (by `Sid`, or by `Subject` when only `sub` is present) with
  `OUTPUT deleted`, local eviction by the output keys,
  `ISessionTerminationListener.SessionsTerminatedAsync(subject, handles)` with the output handles,
  and `200`. Any validation failure answers `400` with no body. A replayed token deletes nothing
  and answers `200`; `jti` is not tracked. The handler's `RemoteSignOutPath` is front-channel only
  and stays unused.
- **BFF endpoints** (tenantless, cookie scheme):
  - **`GET /bff/login?returnUrl=&acr_values=&max_age=&ui_locales=`** accepts a local-only
    `returnUrl` and challenges the OIDC scheme. It forwards `acr_values`, `max_age`, `ui_locales`
    (the sign-in page's language, spec 0010 §A.10) and the `tellma_allowed_methods` supplied by
    `IAuthenticationPolicyProvider.GetLoginPolicyAsync(null)`. When both the caller and the login policy
    ask for a tier, the stronger one is sent. Initial sign-in requests no tier,
    because the user has no tenant yet. After the callback the BFF redirects to `returnUrl ?? "/"`,
    or to the user's one live tenant when that target is `/` (the post-sign-in landing, below).
  - **`POST /bff/logout`** (`{ "scope": "local" | "global" }`, default `global`) answers
    `200 LogoutResult` and never redirects: the SPA calls it with `fetch`, which cannot follow the
    end-session redirect. In order, it:
    1. calls `SessionsTerminatedAsync(subject, [own handle])` (§4.5);
    2. signs out locally: the session row is deleted and both cookies are cleared;
    3. sends `Clear-Site-Data: "cache"`.

    For `local`, `RedirectUrl` is `/signed-out`. For `global`, it is the RP-initiated end-session
    URL with `id_token_hint` and `post_logout_redirect_uri` = `/signout-callback-oidc`; the
    `OnRedirectToIdentityProviderForSignOut` event captures the URL the OIDC handler builds instead
    of redirecting to it.
  - **`GET /bff/user`** → `{ sub, name, email, locale, acr, tenants: [{ id, name1, name2, name3,
    languages, category, state, liveTenantId, isActive }] }` from §3.8 — each entry is §3.3's
    `TenantDescriptor` plus `isActive` — with `401` when unauthenticated.
- **The post-sign-in landing.** A sign-in that returns to `/` lands on the user's one live tenant.
  - **When.** In `OnTicketReceived`, only when the target (`TicketReceivedContext.ReturnUri`) is
    exactly `/` or absent. Deep links, `/tenants` and step-up returns pass through, so the tenant
    picker never redirects.
  - **What.** The BFF runs one `ITenantMembershipDirectory.ListAsync(sub)` query (§3.8), then
    `TenantLanding.SingleLiveTenant`. A hit sets `ReturnUri = "/{id}"`.
  - **Failure.** A directory error keeps `/` and logs `BffLandingFailed` (Warning); the SPA's launch
    redirect then decides (spec 0024 §9.3).
  - **One rule, two places.** The SPA applies the same rule to an in-app `/` (`tmSingleLiveTenant`,
    spec 0024 §9.3). Both test suites read one vector file, `launch-landing-vectors.json` in
    `@tellma/core` (`src/launch/`), which `Tellma.Core.Tests` links.

```csharp
// Tellma.Core.Abstractions.Tenancy
public static class TenantLanding
{
    public static int? SingleLiveTenant(IReadOnlyList<TenantMembership> memberships);   // the one Live, IsActive membership whose tenant is Active, ReadOnly or Frozen; sandboxes never count; else null
}
```

- **The profile cookie** `tellma.profile` is the SPA's synchronous signed-in signal (spec 0024
  §8.1): without it the SPA goes to `/bff/login` before spending a request.
  - **Value:** `base64url`, without padding, of the UTF-8 JSON `{ v: 2, sub, sh, name, email,
    locale }`. `v` versions the shape; `sh` is the session's handle (§7.4); `name`, `email` and
    `locale` are the ID token's claims (`locale` null when absent). It carries no token and nothing
    tenant-scoped.
  - **Attributes:** `Path=/`, `Secure`, `SameSite=Lax`, not `HttpOnly`.
  - **`sh` is a name, never a credential:** no endpoint accepts it in place of the session cookie.
  - **Lifetime:** written on the callback redirect and re-issued whenever the session cookie is (a
    sliding renewal, or a refresh that replaced `name` or `locale`), with the session cookie's
    `Expires`. `/bff/logout` clears it.
  - **Background requests renew neither cookie.** These are a request carrying
    `Tellma-Activity: background` (spec 0016 §6.1), any request on the `Hub` route group (negotiate
    and connect), and `POST /api/client-telemetry`. `OnCheckSlidingExpiration` sets
    `ShouldRenew = false` for them, so the cookie's life and the server's idle life move together.
- **Tenant data stays out of the BFF.** Everything a tenant shell needs — tenant name,
  preferences, landing page, calendar — is tenant data the BFF never reads. Client caching is spec
  0025's; a `404 tenant-not-found` sends the SPA to the tenant picker (spec 0024 §11).
- **Bearer scheme `Tellma.Bearer`** (`JwtBearer`): `Authority = Tellma:Identity:Authority` (the
  issuer the OIDC scheme uses), the JWKS cached by the handler's configuration manager (no
  per-request identity call), issuer validated, `MapInboundClaims = false` (so `sub` stays `sub`),
  `RequireHttpsMetadata` outside Development, `ClockSkew` 60 s against 10-minute access tokens,
  `ValidTypes = ["at+jwt"]`, `NameClaimType = "sub"`; the audience is validated per request against
  the canonical resource of the route (§5.6), the MCP resource's validator and challenge being spec
  0016 §11.2's.
- **Policies.** `Tellma.Web` = scheme `Tellma.Session` + authenticated; `Tellma.Api` =
  `Tellma.Bearer` + scope `tellma_api` + audience = `Tellma:PublicOrigin`; `Tellma.Mcp` =
  `Tellma.Bearer` + `tellma_api` + the tenant's MCP audience; `Tellma.ControlPlane` =
  `Tellma.Bearer` + scope `tellma_control_plane` + audience = `Tellma:PublicOrigin` (the grant is
  spec 0010 §A.5). A policy names its scheme explicitly: a cookie never authenticates a bearer
  surface and a bearer never authenticates the web surface. A distribution's own policy names its scheme
  too, or the audit refuses the endpoint (§5.3).
- **`PrincipalKind`** at binding: cookie → `User`; bearer with `auth_time` → `User` (a person
  through Claude Code, Codex, the CLI); bearer without it → `ServiceAccount` (`Subject` = the client
  id). A token carrying `tellma_kind` (spec 0010 §A.6) binds from the claim; the `auth_time`
  inference covers a token without it.
- **Step-up.** `Tellma:Session:StepUp { Acr, MaxAge }`, by default `urn:tellma:acr:aal2` within 15
  minutes, is the bar spec 0016's projection stamps as
  `RequireAssuranceMetadata` on every endpoint whose securable is `IsSensitive`. Classes compare by the
  identity server's tiers (0003 §9): `aal1`, then `aal2` or `phr`, then `aal3` or `phrh`. A session at or
  above the bar's tier passes.
  `StepUpChallenge.Write` emits `401` with `WWW-Authenticate: Bearer
  error="insufficient_user_authentication", acr_values="…", max_age=…` per spec 0003.
- **Revocation on deactivation is tenant-level.** Deactivating a user in one tenant records
  `IsActive = false` in the hint table and calls `TenantAccessRevokedAsync(tenantId, subject)`; the
  next connect on that tenant answers `404`; the distribution session survives because the user may
  belong to other tenants (`/bff/user` shows `isActive: false`). `RevokeBySubjectAsync` exists for
  distribution-wide removal (the control plane, or a `sub`-only logout token).
- **`SessionSweepService`** — a hosted timer in `Tellma.Core.AspNetCore`
  (`Tellma:Session:SweepInterval`, default 15 min) calling `ICatalogSessionStore.SweepAsync`, whose
  statement (§7.5) is set-based, idempotent and safe on every instance at once; it is not a job,
  because `core.Jobs` is per tenant and nothing tenantless can ride it; `MembershipReconcileService`
  (§3.8) is its sibling.

### 5.6 MCP topology and the protected-resource document

`/{tenantId:int:min(1)}/mcp` is mapped inside the tenant group when spec 0016's MCP feature is
composed: the SDK's stateless mode (no affinity), policy `Tellma.Mcp`, the access guard in the MCP
request filters, the same context population as the web surface with `Client = "mcp"`. Its
RFC 8707 resource identifier is `{PublicOrigin}/{tenantId}/mcp`. The platform serves the RFC 9728
document at `/.well-known/oauth-protected-resource/{tenantId:int:min(1)}/mcp` (anonymous,
tenantless, `Cache-Control: public, max-age=300`) with `resource` = that URI,
`authorization_servers = [Tellma:Identity:Authority]`, `scopes_supported = ["tellma_api"]`,
`bearer_methods_supported = ["header"]`; the `401` challenge names it. Token validation requires the
exact endpoint audience `{PublicOrigin}/{tenantId}/mcp`; membership is verified by the connect
initializer. Individuals arrive through a client ID metadata document or a pre-registered public
native client and are resolved by `sub`; autonomous agents wait for the machine-token transport
(spec 0016). An agent that needs two tenants configures two servers; live and sandbox are two URLs.
The server name is `tellma-tenant`; tool shape and listing are spec 0016's; the developer-tooling
server stays `dotnet tellma mcp`.

### 5.7 In-proc identity mode

`Tellma:Identity:Mode = InProc` makes `AddTellma` call `AddTellmaIdentity` with these options:

- `Mode = InProc`;
- `PathBase = /id` and `Issuer = {PublicOrigin}/id`;
- the identity store pointed at the catalog connection; the engine's model keeps its tables in
  schema `idsvr`;
- `Seed.ApplyMigrations = false`, and `Seed.MigrateCommand` set to the `migrate` command that
  §3.4's message names.

The OIDC handler's authority is then `{PublicOrigin}/id`; `UseTellma` places `UseTellmaIdentity()`
after routing. `MapTellma` maps the engine's endpoints and applies one convention to them:

- every engine endpoint carries `TenantlessEndpointMetadata("identity")`;
- an engine endpoint with neither `IAuthorizeData` nor `IAllowAnonymous` (`connect/authorize`,
  `connect/token`, `connect/endsession`, `/error`) also gets `AllowAnonymous`, so §5.2's fallback
  policy never applies to it;
- an engine endpoint with `[Authorize]` keeps its own policy and scheme.

`AddIdentity`'s default schemes stay in place for those `[Authorize]` endpoints. No `Tellma.*`
endpoint relies on a default scheme, because every Tellma policy and the fallback name theirs (§5.2,
§5.5), and a distribution's endpoint must do the same (§5.3).

**The engine's cookie stays under `/id`.** Its scheme authenticates requests under the engine's path base
alone. A distribution endpoint never authenticates the engine's SSO cookie, not even a root-scoped one
that an earlier release issued, which the engine expires on its next response. So an ordinary API request
never reads the identity server's registry.

The engine's mail is platform mail, sent outside any tenant's sandbox routing (§3.9).

The migrator's `migrate` applies the engine's migrations to `idsvr` (§6.1). The web process never
migrates. At startup:

1. **The registry's first load** (§3.4) runs before the engine's seeding, so a missing catalog
   prints the `migrate` command (§6.6). `AddTellma` registers the registry's hosted service before
   it calls `AddTellmaIdentity`, and hosted services start in registration order.
2. **The engine's store check** runs next (spec 0010 §A.11). An `idsvr` history without
   `TellmaIdentityConstants.LatestMigration`, or no history at all, fails startup with an error
   naming that command.
3. **Seeding** runs last. With `idsvr` current, it writes rows only: the scopes, the
   `Distribution` seed entry and the administrators of spec 0003 §10.4.

An unreachable catalog fails the store check too, so an in-proc host stops where §3.4 starts a host
not-ready.

The in-proc distribution owns its BFF client (`<slug>`) and service client (`<slug>-svc`) with
stable secrets from `Tellma:Identity:ClientSecret` and `Tellma:Identity:ServiceClientSecret`, because a
standalone deployment
may run several instances and a per-boot generated secret would invalidate the other instances'.
`host.identity` fails outside Development when `ClientSecret` is absent. The `<slug>-svc` secret is
`core.options`'s to check, since every host that calls the identity server needs it: the web host in
either identity mode, and the migrator. In-proc Development alone is exempt.
The engine's `Distribution` seed kind (spec 0010 §A.1) carries `Origin`, `BackchannelLogoutUri`,
`ClientSecret` and `ServiceClientSecret`; `AddTellma` writes that seed entry from configuration and
`PublicOrigin`. In Development, when either secret is absent, the web host generates one per boot.

Development defaults scaffolded in `appsettings.Development.json`:

- in-proc mode;
- the development administrator (`admin@localhost`, subject
  `00000000-0000-0000-0000-000000000001`);
- development signing keys and the email log sink;
- `Tellma:Seed:Tenants`: tenant 1 "Acme" (Live, languages `en` and `ar`, calendars `gc` and `uq`)
  and tenant 2 "Acme Sandbox" (Sandbox of 1).

The migrator's `migrate` provisions both tenants, and in each the bootstrap step creates the tenant
administrator on the development subject. So the first sign-in is the email-code path, with the
code in the console.

### 5.8 Host baseline: Data Protection, forwarded headers, TLS, hosting

- **Data Protection.** `SetApplicationName("tellma-" + slug)` so slot swaps keep sessions valid
  and spec 0013's `Secret` settings readable: the application name and the key ring are part of
  every secret's protection, so a re-slugged deployment or a fresh key ring reads every secret as
  unset.
  Keys: `Tellma:DataProtection:KeyRingPath` (a shared folder, optionally
  `ProtectKeysWithCertificate`), or Azure Blob storage under a Key Vault key, which
  `UseAzureWebDefaults()` configures when `Tellma:DataProtection:BlobUri` and `KeyId` are set (the
  host's `TokenCredential`, §1.3). Outside Development, a host with no persistent key repository
  configured is the startup failure `host.data-protection`; `/health/ready` verifies the key ring
  loads.
- **Forwarded headers.** `AddTellmaForwardedHeaders` requires explicit `KnownProxies` or
  `KnownNetworks` under `Tellma:ForwardedHeaders` and refuses `ASPNETCORE_FORWARDEDHEADERS_ENABLED`
  and enabled-but-empty.
- **TLS.** HTTPS redirection and HSTS outside Development; the `__Host-` prefix makes plain HTTP
  structurally unable to carry a session. `Tellma:PublicOrigin` is required, absolute, `https`
  outside Development and path-less; redirect URIs, MCP resource identifiers, the back-channel URI
  and the CSRF origin check all derive from it.
- **Hosting.** App Service health checks point at `/health/ready`; `Always On` is required;
  `WEBSITES_CONTAINER_STOP_TIME_LIMIT = 30` so spec 0020's drain completes; the host
  `ShutdownTimeout` is 30 s.

### 5.9 Information, health and admin surfaces

Every distribution serves an anonymous information document and two health probes, and, when
enabled, a versioned admin surface for the control plane. All three are tenantless.

```csharp
// Tellma.Core.AspNetCore — the GET /api/distribution-info document, camelCase on the wire
public sealed record DistributionInfo(
    string Slug,
    string DisplayName,                                 // Tellma:DisplayName; one value: the document is anonymous and has no language
    string DeploymentId,
    string PlatformVersion, string DistributionVersion, // DeploymentVersions (§2.2): informational versions carrying the commit
    IdentityInfo Identity,
    IReadOnlyDictionary<string, string?> Surfaces,      // { "web": "/{tenantId}/api/web", "mcp": "/{tenantId}/mcp" | null, "api": null }
    string Login,                                       // "/bff/login"
    IReadOnlyList<int> AdminVersions,                   // the admin versions this instance maps: [1], or [] when the admin surface is off
    DistributionLinks Links,                            // Tellma:Links (§8); the About dialog's links (spec 0027 §12.2)
    SupportInfo Support,
    ClientTelemetryInfo Telemetry,
    SessionInfo Session);

public sealed record IdentityInfo(
    string Authority,
    string Mode,                                        // "Standalone" | "InProc"
    string AccountUrl);                                 // {Authority}/account?client_id={slug}: the Account links (spec 0010 §A.9)
public sealed record DistributionLinks(string? Terms, string? Privacy);    // absolute https URLs, or null
public sealed record SupportInfo(bool Enabled, bool ProviderAccess);       // Tellma:Support:Enabled; ProviderAccess: the admin surface is mapped (spec 0026 §12.1)
public sealed record ClientTelemetryInfo(bool Enabled, double SampleRate); // Tellma:ClientTelemetry (spec 0026 §3.5)
public sealed record SessionInfo(int IdleDays);                            // Tellma:Session:IdleLifetime in whole days, rounded up, at least 1

public interface ITenantProvisioningTrigger                 // Tellma.Core.Tenancy
{
    Task StartAsync(int tenantId);
}
```

- **`GET /api/distribution-info`** (anonymous, `Cache-Control: public, max-age=60`) answers the
  `DistributionInfo` document. No tenant list, no secrets, no instance identity. `links`,
  `support`, `telemetry` and `session` are runtime configuration, so changing one needs no client
  rebuild; `session.idleDays` is the client's idle window for its warm cache (spec 0025 §2.4).
- **`GET /health/live`** (process up; no I/O) and **`GET /health/ready`** (registry snapshot loaded
  and within `MaxStaleness`; Data Protection keys loadable; the authority's discovery document
  cached), both anonymous, both tenantless.
- **Admin surface** (`Tellma.ControlPlane`, tenantless, JSON). The policy's audience and its grant
  are §5.5's.
  - **When mapped.** Only when `Tellma:Admin:Enabled` is true. It defaults to true under
    `Tellma:Identity:Mode = Standalone` and to false under `InProc`, whose engine seeds no
    control-plane client; an on-premises operator uses the migrator commands of §6.1 instead.
    `/api/admin` stays a reserved prefix either way.
  - **Routes.** Every route sits under a version segment `/api/admin/v{n}`. This release maps `v1`:

| `v1` route | Does |
|---|---|
| `GET /api/admin/v1/info` | The information document plus tenant counts by state. |
| `GET /api/admin/v1/tenants` | Descriptors, no locations. |
| `POST /api/admin/v1/tenants/{id}/state` | Body `{ "state": "Active" \| "ReadOnly" \| "Suspended" \| "Retired", "reason": "…" }`, never `Frozen`, an operator's state (§3.3) → the descriptor plus `{ "effectiveWithinSeconds": 15 }`; `409` for an illegal transition. |
| `POST /api/admin/v1/tenants` | Body `{ "name", "category", "liveTenantId" }` → `RegisterAsync` with no `Location` and no `requestedId`, so the id is sequence-allocated and the default placement applies (§3.7), then `ITenantProvisioningTrigger.StartAsync`. `501`, with nothing registered, while only `NotConfiguredProvisioningTrigger` is registered. |
| `GET /api/admin/v1/tenants/{id}/members` | The hint table (§3.8). |
| under `/api/admin/v1/tenants/{id}/support-requests` | The support-request reads (spec 0026 §12.7): the list, one request by its number, a request's dump and its screenshot; each read is logged as `SupportRequestRead`. |

- **Admin versions.** The control plane calls every distribution, and each distribution adopts
  platform releases on its own schedule, so the admin contract carries its own version, independent
  of the public API's. A new endpoint, response member or optional request member stays within a
  version, and a caller ignores members it does not know. A breaking change maps `v{n+1}` beside
  `v{n}` in one platform release; the control plane moves a distribution to `v{n+1}` once its
  `adminVersions` lists it, and the platform removes `v{n}` only after the control plane no longer
  calls it. Instances of one distribution differ during a rolling deployment, so a caller retries a
  `404` on the newer version once on the older one.

Spec 0010 Part A (§A.1–§A.11) specifies the identity-server changes this spec and its siblings
depend on, and ships before them:

- the `Distribution` seed client kind and per-tenant resources under a granted origin;
- client ID metadata documents and the interim native clients;
- the control-plane audience and the optional `tellma_kind` claim;
- the invite API's `existingOnly` flag and the versioned management routes;
- the account entry URL and the sign-in language;
- the identity database's collation and migrations (§5.7, §6.7).

### 5.10 Server-built links

Server code that puts a link into an email, an invitation or a notification builds it through
`ITellmaLinks`, so every such link follows the SPA's route grammar (spec 0024 §9.1).

```csharp
// Tellma.Core.Abstractions.Composition — implemented in Tellma.Core; registered by AddTellma (§2.3)
public interface ITellmaLinks
{
    string Tenant(int tenantId);                               // {PublicOrigin}/{tenantId}
    string Target(int tenantId, string? resource, long? id);   // the record's details page, else Tenant(tenantId)
    string Page(int tenantId, string path);                    // {PublicOrigin}/{tenantId}/{path}
}
```

- **`Target`** answers `{PublicOrigin}/{tenantId}/{segment}/{id}` when `resource` names a stack in
  `IStackRegistry` (spec 0015 §2.2) whose operations include `Details`; `segment` is that stack's
  `ResourceSegment`. For a null resource or id, or any other resource, it answers
  `Tenant(tenantId)`.
- **`Page`** answers a page of the app by its path in the tenant, with each segment escaped.
- **Configuration:** `Tellma:PublicOrigin` only. The migrator composes it too, since `provision`
  sends the administrator's invitation (§6.1).
- **Callers:** spec 0018 §3.3's invitation and welcome links use `Tenant`; spec 0022 §4's
  notification email uses `Target` and `Page`.

**Example —** `Target(42, "acme.SalesInvoice", 17)` answers
`https://acme.app.tellma.com/42/sales-invoices/17`; `Target(42, null, null)` answers
`https://acme.app.tellma.com/42`; `Page(42, "assignments")` answers
`https://acme.app.tellma.com/42/assignments`.

## 6. Provisioning and the migrator

### 6.1 Commands

```csharp
// Tellma.Core.Migrator
public static class TellmaMigrator
{
    public static Task<int> RunAsync(
        IReadOnlyList<string> args, string slug, Action<TellmaBuilder> compose,
        Func<string, Task>? migrateIdentityStore = null);   // exit 0 converged, 1 usage, 2 partial failure, 3 composition problems (emit-client-assets)
}

public abstract class TellmaDesignTimeDbContextFactory<TContext> : IDesignTimeDbContextFactory<TContext>
{
    public abstract void Compose(TellmaBuilder builder);    // the distribution points it at its Compose
}
```

`RunAsync` builds a generic host with the same composition and `Tellma:Jobs:Enabled = false` as its
last configuration source, so no `JobWorker` runs beside a schema change (spec 0020 §12.1). It
starts the host, so the startup gate (§2.3) and the registry's refresh loop (§3.4) run, then runs
one command and stops the host. The exception is `emit-client-assets`, which builds no host:

| Command | Does |
|---|---|
| `emit-client-assets <dir>` | Writes spec 0024 §3.2's client metadata files into `<dir>` without touching a database (details below the table). |
| `migrate [--catalog-only] [--tenant <id>]* [--all-tenants] [--parallelism N]` | Creates a missing catalog and turns on read-committed snapshot in a fresh one (§6.7). Then it takes `sp_getapplock('tellma:migrate:catalog')`. Under that lock it creates the catalog's `tellma_app` role, and the web application's principal in a fresh catalog (§6.4). It migrates the catalog, and `idsvr` in in-proc mode through `migrateIdentityStore` (§5.7). It recomputes `tellma_app`'s grants over schema `catalog`, and over `idsvr` in in-proc mode (§6.4). It reloads the registry (§3.4). It registers every `Tellma:Seed:Tenants` entry not yet in the catalog (the entry's `Id` as `RegisterAsync`'s `requestedId`, §3.7) and runs `provision`'s flow on every seed entry whose row is `Provisioning`. Then, for every `Active`, `ReadOnly` or `Suspended` tenant (the default and `--all-tenants`) or the named ones: the tenant lock of §7.5, `Migrate()`, the schema fingerprint row of spec 0012 §4.3, the `tellma_app` grants (§6.4), the version-tag seed of spec 0013, provisioning steps whose recorded `Version` is behind, spec 0014's `IPermissionDriftScanner.ScanAsync` with its items printed. A `Suspended` tenant stops after the version-tag seed; its steps and scan wait for the first `migrate` after reactivation, reported as `suspended-steps-deferred`. A database that does not list the migrator's fingerprint after the fingerprint step is ahead of this migrator (spec 0012 §4.3): it skips the version-tag seed, the steps and the scan, reported as `ahead`, not as a failure. A `Frozen` tenant is skipped and reported as `frozen`, even when named, so a relocation ends with `migrate --tenant <id>` after the unfreeze. Any other `Provisioning` row is reported as `provisioning` and left to `provision --tenant <id>`. Bounded parallelism (default 4), continues past failures, per-tenant report. |
| `provision [--tenant <id>] [--name …] [--category Live\|Sandbox] [--live-tenant <id>] [--server …] [--database …] [--admin-email …] [--admin-subject …]` | It takes the catalog lock of §7.5 around `RegisterAsync` and the tenant lock for the rest of its run. With `--name` and `--category`, it inserts the row as `Provisioning` (`--tenant` is then `RegisterAsync`'s `requestedId`, in 1–999, §3.7; else the sequence allocates one, from 1000); with `--tenant` alone, resumes the `Provisioning` row of that id (the admin surface's). Creates the database when it is missing, and checks an existing one (§6.7); `ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON` and `SET QUERY_STORE = ON (OPERATION_MODE = READ_WRITE, QUERY_CAPTURE_MODE = AUTO, MAX_STORAGE_SIZE_MB = 1024, CLEANUP_POLICY = (STALE_QUERY_THRESHOLD_DAYS = 30))` on a fresh database (§6.7); the application principal and `tellma_app`; migrations and the schema fingerprint row; the version-tag seed; every step in `Order`; the administrator's membership hint; the administrator's invite (spec 0018 §6.1; `--admin-subject` is Development-only, §6.2); then `SetStateAsync(Active, actor: "migrator")`. Idempotent: rerunning converges. |
| `set-state --tenant <id> --state … [--reason …]` | `ITenantCatalog.SetStateAsync` with actor `migrator`. |
| `status` | Lists tenants with state, the recorded schema fingerprints (`dbo.__TellmaSchema`, spec 0012 §4.3) against the running model's, and pending migrations (the catalog's and each tenant's); runs `TellmaComposition.Validate` and prints its problems. |

`emit-client-assets` in detail:

- **No infrastructure.** It runs §2.3's steps 1–4 with no database, no configuration beyond
  `appsettings.json`, no hosted service and no connection. It then runs every `IStartupCheck` whose
  `RequiresInfrastructure` is false, in one service scope, and aggregates their problems as the
  realised gate does.
- **Exit codes.** 0 written, 1 usage, 3 composition problems (printed as `migrate` prints them).
- **Callers.** `tellma-client build` and `serve` run it (§1.2).

**The migration history.** Before it migrates a database, the catalog or a tenant's,
`migrate` and `provision` compare the database's migration history with the build's own migrations:

- **Behind** — the history is a prefix of the build's: the database is upgraded.
- **Ahead with nothing pending** — the history holds every migration of the build and more: the database
  is left alone and reported as `ahead`.
- **Diverged** — the history holds a migration the build does not carry, while the build still has
  migrations to apply: the command refuses that database before it applies anything to it. The message
  names the unexpected and the pending migrations, the first three on each side and then a count. An
  operator reconciles the two; the migrator repairs nothing by itself.

The migrator is the single DDL-privileged executable. The tenant model's `MigrationsAssembly` is
the distribution's Migrator project.

- **The identity store.** `migrateIdentityStore` receives the catalog connection string. In in-proc
  mode (`Tellma:Identity:Mode = InProc`), `migrate` without it exits 1, naming
  `Tellma.Identity.Migrations`.
- **Design-time factories.** `AcmeDesignTimeFactory :
  TellmaDesignTimeDbContextFactory<TellmaDbContext>` overrides `Compose`, so `dotnet ef` builds the
  tenant context from the same composition without host discovery. `Tellma.Core.Migrator` carries
  the catalog's own factory, `CatalogDesignTimeFactory`, so `dotnet ef` targets that project for
  the catalog migrations.
- **Design-time connections.** Each factory takes its connection string from `--connection`, else
  from an environment variable, else from a LocalDB database:
  - the tenant factory: `TELLMA_TENANT_MIGRATIONS_SQL`, else `TellmaTenantDesign`;
  - the catalog factory: `TELLMA_CATALOG_MIGRATIONS_SQL`, else `TellmaCatalogDesign`.

  Each factory creates the role `tellma_app` before `dotnet ef database update` migrates, because the
  table types' migrations grant to it and would otherwise fail with Msg 15151. A database created this
  way serves migration authoring only: it has no fingerprint row and no catalog row, so no host can
  serve it.
- **Service-client credentials.** The migrator holds `Tellma:Identity:ServiceClientSecret` so
  `provision` can invite a deployed tenant's administrator through the `invite` action of spec
  0018's `UserService` (`ExecuteActionAsync`, spec 0018 §6.1) inside the system scope after the
  steps complete.

### 6.2 Provisioning steps

```csharp
// Tellma.Core.Abstractions.Tenancy
public sealed record TenantProvisioningContext(
    TenantDescriptor Tenant, IServiceProvider Services, bool IsNew, string? AdminSubject, string? AdminEmail);

public interface ITenantProvisioningStep                    // registered through FeatureContribution.ProvisioningStep<T>()
{
    string Name { get; }                                    // key in dbo.__TellmaProvisioning: platform "core.<step>", packs "<module>.<step>", distributions "<slug>.<step>"
    int Order { get; }                                      // platform 0–99 and 900+, packs 100–199, distributions 200–899
    int Version { get; }                                    // the step re-runs when it exceeds the recorded version
    Task RunAsync(TenantProvisioningContext context);
}
```

Steps run in `Order` inside a tenant scope and through the service pipeline. The step runner creates
the scope from a `System` snapshot — `Kind = System`, `Subject = "system"`,
`UserId = WellKnownIds.SystemUserId`, `Client = "worker"` and a null `TraceParent` — with
`ITenantScopeFactory.CreateScopeAsync(snapshot, allowNonActive: true)` (§4.4), because the tenant is
`Provisioning` on `provision`. The step runner opens one
`Provisioning` frame per step (spec 0015 §13.3) and registers it in the scope as `IOpenWriteHost`;
the step injects it, enlists its writes with it and awaits its `PersistAsync`. The step runner
starts one root activity per step, named after the step's `Name`, the way spec 0020 §9's worker
starts `process <key>` — `Activity.Current` cleared, no parent — and opens the scope inside it, so
the step's connect and data spans nest under it. Each completion is recorded in the tenant
database's `dbo.__TellmaProvisioning` table (`Step nvarchar(128) PK`, `Version int NOT NULL`,
`CompletedAt datetimeoffset(3) NOT NULL`, `PlatformVersion nvarchar(64) NOT NULL`). A step runs when
no row exists or its `Version` exceeds the recorded one; a step with the same name registered twice
is a composition problem. `IsNew` is true while the tenant is `Provisioning` — under `provision` and
under `migrate`'s provisioning of a seed tenant — and false on a `migrate` of an `Active` or
`ReadOnly` tenant. `AdminEmail` comes from `--admin-email` or, in Development, from
`Tellma:Seed:AdminEmail`. `AdminSubject` is Development-only: it comes from `--admin-subject`, or is
the fixed development subject when `Tellma:Seed:AdminEmail` supplies the email; the bootstrapper
refuses a subject outside Development (spec 0014 §11), and a deployed administrator obtains one
through the invite of spec 0018 §6.1.

Platform steps:

| Order | Step | Does |
|---|---|---|
| 10 | `core.bootstrap-administrator` | Runs, and is recorded, only when the run names an administrator. Calls spec 0014's `ITenantBootstrapper.BootstrapAdministrator(TenantBootstrapRequest(Email = AdminEmail, Name = AdminEmail's local part, PreferredLanguage = the distribution default, Subject = AdminSubject))`. A deployed administrator is then invited by the provisioning flow. |
| 15 | `core.settings` | Spec 0013 completes the settings placeholder row. |
| 20 | `core.blob-container` | Spec 0017 pre-creates the tenant's container. |
| 900 | `core.report-seeds/<Code>` | One step per seed: spec 0033 §13 upserts that standard report. |

- **A tenant without an administrator.** `migrate` names none, so the bootstrap step neither runs nor is
  recorded on a tenant it migrates. `provision --tenant <id> --admin-email …` on an `Active` or
  `ReadOnly` tenant runs that step alone.
- **The 900 band.** Orders 900 and above are for platform steps that must run after every pack and
  distribution step.
- **Pack and distribution steps.** Spec 0018 adds `100 gl.sample-centers`. Tenant-specific external
  integrations are steps a distribution ships.
- **No version-tag step.** The migrator seeds `core.VersionTags` from the registry on every
  `migrate`.
- **`HasData`** is used only for the reserved id band: system user, Administrator role, permission
  and membership, the `UserStamps` row, the `core.Settings` placeholder row, built-in schedules and
  their states, `JobWorkerState`.

### 6.3 The provisioning trigger

`ITenantProvisioningTrigger.StartAsync(tenantId)` is the self-serve seam the admin surface calls
after `RegisterAsync`. The platform ships `NotConfiguredProvisioningTrigger` (throws
`InvalidOperationException`; the admin surface checks for it first and answers `501` without
registering, §5.9); the reference distribution ships a Development-only local process starter that
runs its own Migrator project with `provision --tenant <tenantId>`; a Container Apps Job starter is
infrastructure work outside this spec. Sandbox cloning (`CREATE DATABASE … AS COPY OF` on Azure,
backup-restore on-prem) is a later command; the row shape supports it. When it ships, the clone
cancels the copy's unsettled `core.OutgoingEmails` rows and their jobs (spec 0022 §7.2).

### 6.4 Role and grants, recomputed after every run

```sql
IF DATABASE_PRINCIPAL_ID('tellma_app') IS NULL CREATE ROLE [tellma_app];
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::[<S>] TO [tellma_app];         -- every mapped schema but dbo
GRANT UPDATE ON OBJECT::[<S>].[sq_<Table>] TO [tellma_app];                     -- every sequence
-- EXECUTE ON TYPE is emitted by the table-type migrations (spec 0001)
GRANT SELECT ON OBJECT::[dbo].[__TellmaSchema] TO [tellma_app];                 -- a tenant database: the schema guard reads it (spec 0012 §4.3)
-- the catalog: schemas [catalog] and, in-proc, [idsvr]; its one table type grants tellma_app too
DENY INSERT, UPDATE, DELETE ON OBJECT::[catalog].[__EFMigrationsHistory] TO [tellma_app];   -- the catalog: history stays the migrator's
GRANT SELECT ON OBJECT::[dbo].[__EFMigrationsHistory] TO [tellma_app];          -- the catalog, in-proc: the engine's store check reads it
-- fresh database only, when Sql:ApplicationPrincipal is set; Azure SQL Database (EngineEdition = 5):
CREATE USER [<ApplicationPrincipal>] FROM EXTERNAL PROVIDER;
-- fresh database only, when Sql:ApplicationPrincipal is set; any other engine:
CREATE USER [<ApplicationPrincipal>] FOR LOGIN [<ApplicationPrincipal>];
-- then, either way:
ALTER ROLE [tellma_app] ADD MEMBER [<ApplicationPrincipal>];
-- provisioning only, fresh database (a no-op on Azure SQL, where it is the default):
ALTER DATABASE CURRENT SET READ_COMMITTED_SNAPSHOT ON;
-- provisioning only, fresh database: the query store backs plan-regression and slow-statement analysis
ALTER DATABASE CURRENT SET QUERY_STORE = ON (OPERATION_MODE = READ_WRITE, QUERY_CAPTURE_MODE = AUTO, MAX_STORAGE_SIZE_MB = 1024, CLEANUP_POLICY = (STALE_QUERY_THRESHOLD_DAYS = 30));
```

`Tellma:Sql:ApplicationPrincipal` names the web application's principal: the managed identity's name
on Azure SQL Database, else the server login it connects as (`CONTOSO\svc-tellma` under integrated
security, `tellma_web` with a SQL login). The database user takes the same name, so it never equals
the role's name `tellma_app`. It is empty in Development, where the web host connects as the
database owner and no user is created. The migrator reads `EngineEdition` as §6.7 states.

### 6.5 The tenant model host

`AddTellma` builds the model of `TellmaDbContext` (`Tellma.Core.Data`) once (§3.5); its
`OnModelCreating` applies every `ModelContributionItem` in feature order, maps every
`TableTypeContributionItem` (spec 0012 §4.4) and calls `UseTableTypes(...)`. Migrations live in the
distribution's Migrator project. The context is platform-internal: no derived context, no injection
into distribution or pack code and no LINQ surface (spec 0012 §1.3); every distribution writes zero
data-access code. Spec 0012 owns everything the context exposes beyond this model.

### 6.6 Local development

From a fresh clone:

1. `pnpm install` at the repository root (one workspace).
2. `dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Migrator -- migrate` creates
   `Tellma.dev.acme.catalog` with its `idsvr` schema and provisions tenants 1 and 2 from
   `Tellma:Seed:Tenants` with the development administrator.
3. `dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Web` starts the Angular dev
   server through the SPA proxy and opens it: `https://localhost:4200/` unless `.dev-ports.local`
   names another port (§1.2).
4. Sign in as `admin@localhost` with the code from the console.

A missing catalog at web startup prints that exact `migrate` command instead of a stack trace. A
missing or behind `idsvr` fails startup with an error naming the same command (§5.7). Development
database names are `Tellma.dev.<slug>.*`.

### 6.7 Database creation and collation

Every platform database uses one collation, `Latin1_General_100_CI_AS`, called the platform
collation. This covers the catalog, every tenant database, the identity database (spec 0010
§A.11), and the development and test databases that stand in for them. `CREATE DATABASE` sets the
collation, and nothing ever alters it.

```csharp
// Tellma.Core.Abstractions.Hosting
public static class DatabaseCollations
{
    public const string Platform = "Latin1_General_100_CI_AS";   // every platform model and the migrator read it
}
```

- **Who creates.** The migrator creates every distribution's catalog, SaaS and on-prem alike:
  `migrate` creates a missing catalog before it takes the catalog lock. `provision` creates every
  tenant database (§6.1). No infrastructure template declares a platform database, and the web host
  never creates one (§3.4).
- **Every model carries it.** The catalog model (§7), the tenant model (spec 0012 §1.3) and the
  identity engine's model (spec 0010 §A.11) call `UseCollation(DatabaseCollations.Platform)`.
  When EF creates a missing database (`Migrate()`, `EnsureCreated()` or `dotnet ef database
  update`), it writes the same `COLLATE` and turns read-committed snapshot on. EF never writes
  Azure's options or `CATALOG_COLLATION`, so the migrator runs its own statement on every engine.
- **No migration alters it.** A model's first migration carries no collation operation, and no
  model ever changes its collation. A later change would scaffold `ALTER DATABASE … COLLATE`,
  which Azure SQL Database refuses. The collation pin enforces this (§10).
- **Where it runs.** The migrator runs the statement in the target server's `master`, as its own
  batch. It connects with the connection string it uses for that database (§3.5), with `Initial
  Catalog = master`. There it reads `SERVERPROPERTY('EngineEdition')`. Its principal holds the
  right to create databases:
  - on SQL Server, `CREATE ANY DATABASE`;
  - on Azure SQL Database, the server administrator or a member of `master`'s `dbmanager` role.
- **The statement.** On SQL Server and LocalDB it is `CREATE DATABASE [<name>] COLLATE
  Latin1_General_100_CI_AS;`. On Azure SQL Database (`EngineEdition = 5`) the migrator appends
  `Tellma:Sql:CreateDatabaseOptions`, when set, and then `WITH CATALOG_COLLATION =
  DATABASE_DEFAULT`.
- **An existing database.** Before it migrates a database, the migrator reads:
  - `DATABASEPROPERTYEX(DB_NAME(), 'Collation')`, which must be `Latin1_General_100_CI_AS`;
  - on Azure SQL Database, the database's `catalog_collation_type_desc` in `sys.databases`, which
    must be `DATABASE_DEFAULT`.

  Any other value fails that database's command, naming the database, the value expected and the
  value found. A database that a concurrent run created after the existence check counts as
  existing and gets the same check.
- **A fresh database.** A database with no history table of its own model is fresh, whoever
  created it: `catalog.__EFMigrationsHistory` for the catalog, `dbo.__EFMigrationsHistory` for a
  tenant database. The in-proc `idsvr` history in the catalog's `dbo` (§3.2) does not count. Before
  it migrates a fresh catalog, the migrator runs `ALTER DATABASE CURRENT SET
  READ_COMMITTED_SNAPSHOT ON` (a no-op on Azure SQL Database, §6.4). `provision` runs §6.4's
  fresh-database statements on a fresh tenant database.
- **Copies.** A sandbox clone (§6.3) carries no collation clause, because `CREATE DATABASE … AS
  COPY OF` accepts none. The existing-database check runs on every clone before its first
  migration, whether copied on Azure or restored on-prem.
- **Development and tests.** EF may create a development or test database when that database's
  model sets the platform collation. Every platform model does, and so does spec 0012's fixture
  model. Any other fixture runs the SQL Server statement itself. Test servers keep their own default
  collation: LocalDB cannot change it, and no suite sets `MSSQL_COLLATION` on the container. So a
  test database's collation differs from `tempdb`'s, as a production database's can.

**Example —** Acme's SaaS catalog, with `Tellma:Sql:CreateDatabaseOptions` set to
`(SERVICE_OBJECTIVE = ELASTIC_POOL(name = pool1))`:

```sql
CREATE DATABASE [tellma-acme-catalog] COLLATE Latin1_General_100_CI_AS
    (SERVICE_OBJECTIVE = ELASTIC_POOL(name = pool1))
    WITH CATALOG_COLLATION = DATABASE_DEFAULT;
```

## 7. The catalog schema

All tables live in the catalog database, schema `catalog`, created by the platform-owned migrations
in `Tellma.Core.Migrator` (history table `catalog.__EFMigrationsHistory`) through `CatalogDbContext`
(`Tellma.Core.Tenancy`). Its model sets the platform collation (§6.7). No IDENTITY;
`datetimeoffset(3)`; enum columns `nvarchar(16)` with CHECK constraints (the catalog keeps its own
conventions; tenant tables follow spec 0012's); explicit constraint names; no temporal tables; no
tenant-data version tags.

### 7.1 `catalog.Tenants`

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Id` | `int` | no | `PK_Tenants`; sequence `catalog.sq_Tenants` (`START WITH 1000`) | the leading route segment; never reused; 1–999 only as a requested id (§3.7) |
| `Name1` | `nvarchar(255)` | no | | display name; mirrored from tenant settings by `RenameAsync` |
| `Name2`, `Name3` | `nvarchar(255)` | yes | | the second and third names of the group |
| `Language1` | `varchar(35)` | no | | the primary content-language code (BCP 47); the distribution's default language at registration, mirrored with the names afterwards |
| `Language2`, `Language3` | `varchar(35)` | yes | `CK_Tenants_Names (((Name2 IS NULL AND Language2 IS NULL) OR (Name2 IS NOT NULL AND Language2 IS NOT NULL)) AND ((Name3 IS NULL AND Language3 IS NULL) OR (Name3 IS NOT NULL AND Language3 IS NOT NULL)))` | the second and third codes, each paired with its name |
| `Category` | `nvarchar(16)` | no | `CK_Tenants_Category IN ('Live', 'Sandbox')` | immutable after registration |
| `LiveTenantId` | `int` | yes | `FK_Tenants_LiveTenantId → catalog.Tenants(Id)`; `CK_Tenants_LiveTenantId (Category = 'Sandbox' OR LiveTenantId IS NULL)` | a sandbox's source live tenant; null for a standalone sandbox |
| `State` | `nvarchar(16)` | no | `CK_Tenants_State IN ('Provisioning', 'Active', 'ReadOnly', 'Frozen', 'Suspended', 'Retired')` | |
| `StateReason` | `nvarchar(1024)` | yes | | operator text |
| `StateChangedAt` | `datetimeoffset(3)` | no | | |
| `StateChangedBy` | `nvarchar(128)` | yes | | subject, client id, or `migrator`; not an FK |
| `Server` | `nvarchar(255)` | no | `CK_Tenants_Server (Server NOT LIKE '%[;=]%')` | host, or host,port |
| `Database` | `nvarchar(128)` | no | `CK_Tenants_Database (Database NOT LIKE '%[;=]%')` | |
| `CredentialProfile` | `nvarchar(64)` | no | `DF_Tenants_CredentialProfile 'default'` | a configured profile name |
| `Properties` | `nvarchar(max)` | yes | | non-secret, distribution-defined JSON |
| `Version` | `uniqueidentifier` | no | | `NEWID()` on every update; carried on `TenantInfo.Version` so a snapshot reload can tell which rows changed (listener calls) |
| `CreatedAt` | `datetimeoffset(3)` | no | | |
| `ModifiedAt` | `datetimeoffset(3)` | no | | |

Indexes: `IX_Tenants_State (State)`, `IX_Tenants_LiveTenantId (LiveTenantId) WHERE LiveTenantId IS
NOT NULL`, `UX_Tenants_Location (Server, Database)`. No password, key, token or connection-string
column may ever be added; a model test asserts the column set.

### 7.2 `catalog.CatalogState`

One row: `Id int PK_CatalogState CK_CatalogState_Id (Id = 1)`, `Version uniqueidentifier NOT NULL`,
`ModifiedAt datetimeoffset(3) NOT NULL`; seeded `(1, NEWID(), SYSUTCDATETIME())` by the first
migration.

### 7.3 `catalog.TenantMemberships`

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Subject` | `varchar(255)` | no | `PK_TenantMemberships (Subject, TenantId)`; `COLLATE Latin1_General_100_BIN2` | the identity `sub` or a service account's client id; case-sensitive, as spec 0014 compares it |
| `TenantId` | `int` | no | PK; `FK_TenantMemberships_TenantId → catalog.Tenants(Id)` | |
| `IsActive` | `bit` | no | | |
| `UpdatedAt` | `datetimeoffset(3)` | no | | |

Index `IX_TenantMemberships_TenantId (TenantId)`. Table type `[catalog].[TenantMembershipList]
(TenantId int, Subject varchar(255) COLLATE Latin1_General_100_BIN2, IsActive bit)` is the
standalone `[TableType]` class `TenantMembershipRecord` registered on `CatalogDbContext`; its
physical name carries spec 0001's content hash. The catalog model installs spec 0012's
`TableTypeConvention` and `CollationConvention` for this class (spec 0012 §1.3).

### 7.4 `catalog.Sessions`

| Column | Type | Null | Constraints | Notes |
|---|---|---|---|---|
| `Key` | `varchar(64)` | no | `PK_Sessions`; `COLLATE Latin1_General_100_BIN2` | base64url of 32 CSPRNG bytes; never leaves the store and the cookie |
| `Handle` | `char(22)` | no | `COLLATE Latin1_General_100_BIN2` | base64url of the first 16 bytes of SHA-256 over `Key`, computed by the store at creation; the session's name for listeners, hub groups (spec 0021 §6.2) and logs |
| `Subject` | `varchar(255)` | no | `COLLATE Latin1_General_100_BIN2` | the identity `sub` |
| `Sid` | `nvarchar(128)` | yes | | the authority's session id |
| `Ticket` | `varbinary(max)` | no | | Data-Protection-encrypted `TicketSerializer` output |
| `TokensVersion` | `int` | no | | compare-and-set for refresh |
| `CreatedAt` | `datetimeoffset(3)` | no | | |
| `RenewedAt` | `datetimeoffset(3)` | no | | |
| `ExpiresAt` | `datetimeoffset(3)` | no | | last renewal + `IdleLifetime`, capped by `CreatedAt` + `AbsoluteLifetime` |

Indexes: `IX_Sessions_Sid (Sid) WHERE Sid IS NOT NULL`, `IX_Sessions_Subject (Subject)`,
`IX_Sessions_ExpiresAt (ExpiresAt)`.

### 7.5 Statements

Parameterised; `SET XACT_ABORT ON` wherever a transaction is opened.

```sql
-- §3.4: refresh probe, every RefreshInterval per instance
SELECT [Version] FROM [catalog].[CatalogState] WHERE [Id] = 1;

-- §3.4: snapshot reload, only when the version changed
SELECT [Id], [Name1], [Name2], [Name3], [Language1], [Language2], [Language3], [Category], [LiveTenantId], [State], [Server], [Database], [CredentialProfile], [Properties], [Version]
FROM [catalog].[Tenants];

-- §3.7: registration (@requestedId: NULL, or 1–999 as RegisterAsync checks; NEXT VALUE FOR may not sit inside COALESCE)
SET XACT_ABORT ON; BEGIN TRAN;
DECLARE @id int = @requestedId;
IF @id IS NULL SET @id = NEXT VALUE FOR [catalog].[sq_Tenants];
DECLARE @database nvarchar(128) = COALESCE(@requestedDatabase, CONCAT(@databasePrefix, N'.', @id));
INSERT INTO [catalog].[Tenants] ([Id], [Name1], [Language1], [Category], [LiveTenantId], [State], [StateChangedAt], [StateChangedBy],
    [Server], [Database], [CredentialProfile], [Properties], [Version], [CreatedAt], [ModifiedAt])
VALUES (@id, @name, @language1, @category, @liveTenantId, N'Provisioning', SYSUTCDATETIME(), @actor,
    @server, @database, @profile, NULL, NEWID(), SYSUTCDATETIME(), SYSUTCDATETIME());
UPDATE [catalog].[CatalogState] SET [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME() WHERE [Id] = 1;
COMMIT;
SELECT @id;

-- §3.7: state transition (@from is the precondition of the validated transition)
SET XACT_ABORT ON; BEGIN TRAN;
UPDATE [catalog].[Tenants]
   SET [State] = @to, [StateReason] = @reason, [StateChangedAt] = SYSUTCDATETIME(), [StateChangedBy] = @actor,
       [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME()
 WHERE [Id] = @tenantId AND [State] = @from;
IF @@ROWCOUNT <> 1 THROW 50409, N'tenant-illegal-transition', 1;   -- §3.7: translated to TenantStateException
UPDATE [catalog].[CatalogState] SET [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME() WHERE [Id] = 1;
COMMIT;

-- §3.7: rename (the name group and language codes mirrored from tenant settings)
SET XACT_ABORT ON; BEGIN TRAN;
UPDATE [catalog].[Tenants]
   SET [Name1] = @name1, [Name2] = @name2, [Name3] = @name3,
       [Language1] = @language1, [Language2] = @language2, [Language3] = @language3,
       [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME()
 WHERE [Id] = @tenantId;
IF @@ROWCOUNT <> 1 THROW 50404, N'tenant-not-found', 1;           -- a missing row bumps no version
UPDATE [catalog].[CatalogState] SET [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME() WHERE [Id] = 1;
COMMIT;

-- §3.7: relocation (the tenant must be Frozen or Provisioning)
SET XACT_ABORT ON; BEGIN TRAN;
UPDATE [catalog].[Tenants]
   SET [Server] = @server, [Database] = @database, [CredentialProfile] = @profile,
       [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME()
 WHERE [Id] = @tenantId AND [State] IN (N'Frozen', N'Provisioning');
IF @@ROWCOUNT <> 1 THROW 50409, N'tenant-location-refused', 1;    -- §3.7: translated to TenantStateException
UPDATE [catalog].[CatalogState] SET [Version] = NEWID(), [ModifiedAt] = SYSUTCDATETIME() WHERE [Id] = 1;
COMMIT;

-- §3.8: membership list
SELECT t.[Id], t.[Name1], t.[Name2], t.[Name3], t.[Language1], t.[Language2], t.[Language3], t.[Category], t.[State], t.[LiveTenantId], m.[IsActive], m.[UpdatedAt]
  FROM [catalog].[TenantMemberships] AS m JOIN [catalog].[Tenants] AS t ON t.[Id] = m.[TenantId]
 WHERE m.[Subject] = @subject AND t.[State] <> N'Retired';

-- §3.8: membership upsert from @rows : TenantMembershipList (no MERGE)
UPDATE m SET m.[IsActive] = r.[IsActive], m.[UpdatedAt] = SYSUTCDATETIME()
  FROM [catalog].[TenantMemberships] AS m JOIN @rows AS r ON r.[TenantId] = m.[TenantId] AND r.[Subject] = m.[Subject]
 WHERE m.[IsActive] <> r.[IsActive];
INSERT INTO [catalog].[TenantMemberships] ([Subject], [TenantId], [IsActive], [UpdatedAt])
SELECT r.[Subject], r.[TenantId], r.[IsActive], SYSUTCDATETIME() FROM @rows AS r
 WHERE NOT EXISTS (SELECT 1 FROM [catalog].[TenantMemberships] AS m WHERE m.[Subject] = r.[Subject] AND m.[TenantId] = r.[TenantId]);

-- §3.8: reconciliation of one tenant; @readAt is the catalog's clock, read before the tenant's users. The INSERT is the upsert's.
UPDATE m SET m.[IsActive] = r.[IsActive], m.[UpdatedAt] = SYSUTCDATETIME()
  FROM [catalog].[TenantMemberships] AS m JOIN @rows AS r ON r.[TenantId] = m.[TenantId] AND r.[Subject] = m.[Subject]
 WHERE m.[IsActive] <> r.[IsActive] AND m.[UpdatedAt] < @readAt;
DELETE m FROM [catalog].[TenantMemberships] AS m
 WHERE m.[TenantId] = @tenantId AND m.[UpdatedAt] < @readAt AND NOT EXISTS (SELECT 1 FROM @rows AS r WHERE r.[Subject] = m.[Subject]);

-- §5.5: ticket store
INSERT INTO [catalog].[Sessions] ([Key], [Handle], [Subject], [Sid], [Ticket], [TokensVersion], [CreatedAt], [RenewedAt], [ExpiresAt])
VALUES (@key, @handle, @subject, @sid, @ticket, 0, SYSUTCDATETIME(), SYSUTCDATETIME(), @expiresAt);
SELECT [Subject], [Sid], [Ticket], [TokensVersion], [ExpiresAt] FROM [catalog].[Sessions]
 WHERE [Key] = @key AND [ExpiresAt] > SYSUTCDATETIME();
UPDATE [catalog].[Sessions] SET [Ticket] = @ticket, [ExpiresAt] = @expiresAt, [RenewedAt] = SYSUTCDATETIME() WHERE [Key] = @key AND [TokensVersion] = @tokensVersion;   -- RenewAsync; zero rows: evict and re-read
DELETE FROM [catalog].[Sessions] WHERE [Key] = @key;                                                                                -- RemoveAsync

-- §5.5: refresh compare-and-set (zero rows = lost the race; re-read and adopt)
UPDATE [catalog].[Sessions]
   SET [Ticket] = @ticket, [TokensVersion] = [TokensVersion] + 1, [ExpiresAt] = @expiresAt, [RenewedAt] = SYSUTCDATETIME()
OUTPUT inserted.[TokensVersion]
 WHERE [Key] = @key AND [TokensVersion] = @expectedVersion;

-- §5.5: back-channel logout and revocation
DELETE FROM [catalog].[Sessions] OUTPUT deleted.[Key], deleted.[Handle], deleted.[Subject] WHERE [Sid] = @sid;           -- Key evicts the local cache; Handle goes to the listener
DELETE FROM [catalog].[Sessions] OUTPUT deleted.[Key], deleted.[Handle], deleted.[Subject] WHERE [Subject] = @subject;

-- §5.5: session sweep (SessionSweepService; repeated until fewer than 1000 rows are deleted)
DELETE TOP (1000) FROM [catalog].[Sessions] WHERE [ExpiresAt] < DATEADD(day, -1, SYSUTCDATETIME());

-- §6.1: catalog and tenant migration locks
EXEC sp_getapplock @Resource = @resource, @LockMode = N'Exclusive', @LockOwner = N'Session', @LockTimeout = 600000;
```

## 8. Configuration

The `Tellma` section; keys are additive-only within a family major. Every option type is bound with
`ValidateDataAnnotations` and validated by the `core.options` check (§2.3).

```jsonc
{
  "Tellma": {
    "DisplayName": "Acme",
    "Copyright": null,
    "PublicOrigin": "https://acme.app.tellma.com",
    "Catalog": { "ConnectionString": "…;Database=tellma-acme-catalog;Authentication=Active Directory Managed Identity;Encrypt=True;Max Pool Size=10", "RefreshInterval": "00:00:15", "MaxStaleness": "00:05:00", "LeaseRenewalGrace": "00:15:00" },
    "Sql": {
      "Profiles": { "default": "Authentication=Active Directory Managed Identity;Encrypt=True;Max Pool Size=20;Min Pool Size=0" },
      "MaxPoolSizePerTenant": 20, "MaxWarmTenants": 10, "AllowSqlPassword": false, "DatabasePrefix": "tellma-acme", "ApplicationPrincipal": "tellma-acme",
      "AllowedServers": [".database.windows.net"], "CreateDatabaseOptions": null
    },
    "Tenancy": { "MembershipReconcileInterval": "1.00:00:00" },
    "Identity": { "Mode": "Standalone", "Authority": "https://identity.tellma.com", "ClientSecret": null, "ServiceClientSecret": null },
    "Session": {
      "IdleLifetime": "7.00:00:00", "AbsoluteLifetime": "90.00:00:00", "CacheTtl": "00:01:00", "RefreshSkew": "00:01:00",
      "MaxAuthorityOutage": "01:00:00", "SweepInterval": "00:15:00", "StepUp": { "Acr": "urn:tellma:acr:aal2", "MaxAge": "00:15:00" }
    },
    "DataProtection": { "BlobUri": null, "KeyId": null, "KeyRingPath": null },
    "ForwardedHeaders": { "Enabled": false, "KnownNetworks": [], "KnownProxies": [] },
    "Admin": { "Enabled": null },
    "Support": { "Enabled": false, "RetentionDays": 30, "MaxRequestsPerUserPerDay": 20 },
    "ClientTelemetry": { "Enabled": true, "SampleRate": 1.0 },
    "Links": { "Terms": null, "Privacy": null },
    "Seed": { "Tenants": [], "AdminEmail": null },
    "Migrator": {
      "CommandTimeout": "00:05:00", "DatabaseCommandTimeout": "00:30:00", "MigrationCommandTimeout": "01:00:00",
      "CreateDatabaseAttempts": 5, "VersionTagBumpTimeout": "00:00:30"
    },
    "ScratchPath": null
  }
}
```

| Key | Meaning |
|---|---|
| `DisplayName` | The distribution's name in the information document (§5.9). `emit-client-assets` copies it into the client metadata's `distribution.displayName`. That value is the fallback for the optional resx key `Distribution_DisplayName` in the distribution's `Strings`, which carries the name users see in each language (spec 0024 §3.1). |
| `Copyright` | The About dialog's copyright line (spec 0027 §11.1). `emit-client-assets` copies it into the client metadata's `distribution.copyright`, the fallback for the optional resx key `Distribution_Copyright` (spec 0024 §3.1); null with no key omits the line. |
| `PublicOrigin` | Every derived URI (§5.8). |
| `Catalog:*` | §3.2, §3.4. |
| `Sql:Profiles`, `MaxPoolSizePerTenant`, `MaxWarmTenants`, `AllowSqlPassword`, `AllowedServers` | §3.5. `DatabasePrefix` names provisioned databases (`<prefix>.<Id>`) and the Development catalog; `ApplicationPrincipal` is the web application's principal, whose database user provisioning creates (§6.4). |
| `Sql:CreateDatabaseOptions` | §6.7; the options the migrator appends after `COLLATE` when it creates a catalog or tenant database on Azure SQL Database; null on-prem. |
| `Tenancy:MembershipReconcileInterval` | §3.8. |
| `Identity:Mode` (`Standalone \| InProc`), `Authority`, `ClientSecret`, `ServiceClientSecret` | §5.5, §5.7, §6.1; spec 0018's `IdentityServerClientOptions` binds the same section, with `ClientId = <slug>-svc` set by the platform. |
| `Session:*` | §5.5; `StepUp` is the assurance bar the projection stamps; `IdleLifetime` is also the client's idle window (`DistributionInfo.session`, §5.9). |
| `DataProtection:*`, `ForwardedHeaders:*` | §5.8; `UseAzureWebDefaults()` reads `BlobUri` and `KeyId` (§1.3). |
| `Admin:Enabled` | §5.9; `null` selects the identity-mode default. |
| `Support:*` | Support requests (spec 0026 §12.3); `Enabled` is published as `DistributionInfo.support` (§5.9). |
| `ClientTelemetry:*` | The client telemetry relay (spec 0026 §6.1); published as `DistributionInfo.telemetry` (§5.9). |
| `Links:Terms`, `Links:Privacy` | `DistributionInfo.links` (§5.9); an absolute `https` URL or empty, and startup refuses anything else outside Development. |
| `Seed:Tenants`, `Seed:AdminEmail` | §5.7, §6.1; a seed entry's members are below. Development only by convention, not enforced. |
| `Migrator:CommandTimeout`, `DatabaseCommandTimeout`, `MigrationCommandTimeout` | The bounds of the migrator's own statements: 5 minutes for its reads, grants and fingerprint row, `status`'s reads included; 30 minutes for `CREATE DATABASE` and `ALTER DATABASE`; 1 hour for each statement of a migration. |
| `Migrator:CreateDatabaseAttempts` | How often a `CREATE DATABASE` runs that could not take the lock on `model` (error 1807), as parallel creations meet it; 5, from 1 to 20. |
| `Migrator:VersionTagBumpTimeout` | The bound of the version-tag move on the way out of a failed tenant run; 30 seconds. Each `Migrator` duration is from 1 second to 1 day, and a bad value fails the startup gate. |
| `ScratchPath` | The temporary directory specs 0017 and 0019 use; default the operating system's. |

A `Seed:Tenants` entry has `Id`, `Name`, `Category`, `LiveTenantId`, and optional `Languages` (such
as `["en", "ar"]`) and `Calendars` (such as `["gc", "uq"]`).

- **`Id`** is `RegisterAsync`'s `requestedId` (§3.7), so it lies in 1–999.
- **`Languages` and `Calendars`** are written into the tenant's settings by its first provisioning
  (spec 0013 §5.7).

`Serilog`, `Azure:SignalR:ConnectionString` and `APPLICATIONINSIGHTS_CONNECTION_STRING` sit outside
the `Tellma` section.

## 9. Observability

```csharp
// Tellma.Core.Abstractions.Tenancy
public static class TenancyTelemetryNames
{
    public const string MeterName = "Tellma.Core";
    public const string Resolutions = "tellma.tenancy.resolutions";
    public const string CatalogRefreshDuration = "tellma.tenancy.catalog.refresh.duration";
    public const string CatalogSnapshotAge = "tellma.tenancy.catalog.snapshot.age";
    public const string CatalogTenants = "tellma.tenancy.catalog.tenants";
    public const string MembershipWrites = "tellma.tenancy.membership.writes";
    public const string Scopes = "tellma.tenancy.scopes";
    public const string OutcomeTag = "outcome";
    public const string CategoryTag = "category";
    public const string StateTag = "state";
    public const string KindTag = "kind";
    public const string SourceTag = "source";
}

// Tellma.Core.Abstractions.Tenancy
public static class HostTelemetryNames
{
    public const string MeterName = "Tellma.Core.AspNetCore";
    public const string SessionOperations = "tellma.session.operations";
    public const string SessionRefreshes = "tellma.session.refreshes";
    public const string BackchannelLogouts = "tellma.auth.backchannel_logouts";
    public const string CsrfRejections = "tellma.auth.csrf_rejections";
    public const string StepUpChallenges = "tellma.auth.stepup_challenges";
    public const string OperationTag = "operation";
    public const string SourceTag = "source";
    public const string OutcomeTag = "outcome";
    public const string RuleTag = "rule";
}
```

| Instrument | Kind | Tags |
|---|---|---|
| `tellma.tenancy.resolutions` | counter | `outcome` ∈ `served \| not_found \| provisioning \| read_only \| frozen \| suspended \| not_member \| catalog_unavailable` |
| `tellma.tenancy.catalog.refresh.duration` | histogram (s) | `outcome` ∈ `unchanged \| reloaded \| failed` |
| `tellma.tenancy.catalog.snapshot.age` | observable gauge (s) | — |
| `tellma.tenancy.catalog.tenants` | observable gauge | `category`, `state` |
| `tellma.tenancy.membership.writes` | counter | `outcome` ∈ `succeeded \| failed`, `source` ∈ `post_commit \| reconcile \| provision` |
| `tellma.tenancy.scopes` | counter | `kind` ∈ `request \| background` |
| `tellma.session.operations` | counter | `operation` ∈ `store \| retrieve \| renew \| remove \| revoke \| sweep`, `source` ∈ `cache \| database` |
| `tellma.session.refreshes` | counter | `outcome` ∈ `refreshed \| adopted \| rejected \| deferred` |
| `tellma.auth.backchannel_logouts` | counter | `outcome` ∈ `accepted \| rejected` |
| `tellma.auth.csrf_rejections` | counter | `rule` ∈ `sec_fetch_site \| origin \| header \| content_type` |
| `tellma.auth.stepup_challenges` | counter | — |

No tenant or user tag on any instrument: per-tenant identity is allowed on traces and logs, never on
metrics.

- **Logger scope.** Every tenant request runs inside a logger scope with `TenantId`,
  `TenantCategory`, `Subject` (never email) and `UserId`. Spec 0016's telemetry filter adds
  `Client`, `Resource` and `Operation`. Background scopes add `JobId` and `OriginTraceParent`
  (§4.1), the one place the enqueuing trace is joined to a job's log lines.
- **Trace tags.** The request activity carries `tellma.tenant.id` and `tellma.deployment.id`; SQL
  spans carry `tellma.db.role`.
- **Logs name their trace and build.** Every log event carries `TraceId` and `SpanId` from the
  current activity, and `PlatformVersion` and `DistributionVersion` as enricher properties from
  `DeploymentVersions` (§2.2). The OpenTelemetry resource sets `service.version` to the
  distribution version and `tellma.platform.version` to the platform version. So any log line joins
  its trace and names the exact commits.
- **Alerts.** Alert queries under `infra/monitoring/`, the client alerts of spec 0026 §6.4 and its
  support-request alert (spec 0026 §12.3) among them, are checked in. The existing instrument-name
  test cross-checks them.

| Log event | Level | Properties |
|---|---|---|
| The registry's reload | `Information` | count of changed descriptors |
| A failed refresh | `Warning` under `MaxStaleness`, `Error` beyond it | — |
| A tenant row naming a server outside `AllowedServers`, `TenantServerRefused` (§3.5) | `Error` | tenant id, server |
| A state transition | `Information` | from, to, actor |
| A membership-hint write failure | `Warning` | — |
| A reconciliation run | `Information`; `Warning` per failed tenant | tenants and rows changed |
| A rejected back-channel token | `Warning` | reason |
| A refresh rejection | `Information` | reason |
| A CSRF rejection | `Warning` | rule, route |
| A failed post-sign-in landing, `BffLandingFailed` (§5.5) | `Warning` | — |

Trace context from the browser:

- **Adopted trace id.** Web, BFF and tenantless requests adopt the trace id of an inbound
  `traceparent`, which the SPA sends on every call (spec 0024 §10.2), so a cancelled or failed call
  still has a reference. Whether the request is recorded is the server sampler's decision over that
  trace id, never the inbound `sampled` flag.
- **Dropped context.** Inbound `tracestate` and `baggage` from browsers are dropped.
- **Scopes in logs.** Logs export with `IncludeScopes`, so the logger scope's members reach every
  sink.
- **The relay is untraced.** `POST /api/client-telemetry` is excluded from request tracing; its
  instruments and records are spec 0026 §6.4's.

## 10. Testing

Test projects mirror `src/`. Two traits select CI tiers: `Category=Integration` (infrastructure the
suite brings up itself; every pull request, on Windows with LocalDB and on Linux with Testcontainers
`mcr.microsoft.com/mssql/server:2022-latest`) and `Live=true` (real third-party services; nightly
and on demand, the only suites the nightly run carries; none in this spec). A `Category=Integration`
suite that needs Docker runs on the Linux pull-request runner; a Windows runner without Docker skips
it. Everything else runs on every pull request on Windows and Linux.
`distributions/acme/test/Tellma.Distro.Acme.E2E` (Playwright) is scaffolded with no tests and runs,
empty, on every pull request until the UI specs ship.

| Suite | Tier | Pins |
|---|---|---|
| `test/core/Tellma.Core.Tests` | unit | The graph gate (aggregation of every problem, cycles, unknown item types, `Fix` text, duplicate names, double options binding, two unrelated features registering one service, a nested feature joining the graph); topological override of a pack service by a dependent feature; registry snapshot semantics with `FakeTimeProvider` (unchanged version → no reload; changed → reload; `!=` on an older GUID; single flight; listener calls only for changed descriptors; staleness bound → `catalog-unavailable`; past it, the last-known entry answering a held lease alone, its renewal or the record that its job ended, within its own bound, for an `Active` or `ReadOnly` tenant at an unchanged location); connection composition (profile precedence, `Application Name`, refusal of `;`/`=`, never logged) and every profile rule; a row whose server is outside `AllowedServers` left out of the snapshot; `ITenantConnectionProvider` throwing in a `Tenantless` scope; the database-creation statement on SQL Server and on Azure SQL Database, with and without `CreateDatabaseOptions` (§6.7); the collation pin over the catalog migrations; `CatalogMigrations.Latest` equals the last migration in `Tellma.Core.Migrator` (§3.4); `migrate` under `Tellma:Identity:Mode = InProc` without `migrateIdentityStore` exits 1 naming `Tellma.Identity.Migrations`; the migrator's host registers no `JobWorker` and runs its command after the startup gate; `emit-client-assets` runs no check with `RequiresInfrastructure` and exits 3 on a composition-only check's problem; the state-transition table including the illegal ones; `RequestContext` immutability, `Tenantless`, `RequireTenant`, snapshot round trip; the holder is set exactly by the two writers; `TenantSandboxContext` throws unbound; `taxonomy.json` consistency; `TellmaComposition.Validate` host-free; `ITellmaLinks` for a stack with `Details`, a stack without it, an unknown resource and a null target; `TenantLanding.SingleLiveTenant` over every row of `launch-landing-vectors.json`, whose rows count a `ReadOnly` and a `Frozen` tenant and skip a `Suspended` and a `Provisioning` one. |
| `test/core/Tellma.Core.IntegrationTests` | `Category=Integration` | `migrate` creates a missing catalog in `Latin1_General_100_CI_AS` with `is_read_committed_snapshot_on = 1` and refuses an existing one created with another collation (§6.7); catalog migrations apply from empty and are idempotent; registration and state transitions bump `CatalogState.Version`; concurrent transitions (one wins, the other raises `TenantStateException` with `Code = tenant-illegal-transition`); `RelocateAsync` of an `Active` tenant and of a server outside `AllowedServers` raises `tenant-location-refused`; membership list and TVP reconciliation (upsert plus per-tenant delete, both sparing a hint written since the tenant's users were read); renaming a missing tenant raises 50404 and bumps no version; `tellma_app` role and grants recomputed from the model and covering every schema but `dbo` and every sequence, with `SELECT` alone on `dbo.__TellmaSchema` and no DML on the catalog's history, in the catalog as in a tenant database; the catalog's role exists before its first migration creates `TenantMembershipList`; session store CRUD (the handle computed at creation, carried by the retrieved ticket and output by the termination deletes; a renewal carrying an older `TokensVersion` writes nothing); refresh CAS with two concurrent refreshers (exactly one redeems); sweep deletes only rows expired for a day; `ITenantScopeFactory` against each state, with and without `allowNonActive` (`ReadOnly` opens without it; `Provisioning` and `Frozen` open only with it and only for `Kind = System`), starting no activity of its own. `migrate` reports a tenant whose database lacks its fingerprint as `ahead` and runs no step on it; it migrates a `Suspended` tenant's schema and reports `suspended-steps-deferred`; it reports a non-seed `Provisioning` row as `provisioning` and leaves it untouched. `migrate` and `provision` refuse a database whose history diverged from the build, before applying anything, naming both sides, and leave one that is ahead with nothing pending alone (§6.1). `migrate` records no `core.bootstrap-administrator`; `provision --tenant N --admin-email …` on an `Active` tenant runs that step alone. |
| `test/core/Tellma.Core.AspNetCore.Tests` | unit (`WebApplicationFactory`, fake authentication) | The host's routing, security, sessions and surfaces; the list below the table. |
| `distributions/acme/test/Tellma.Distro.Acme.Web.Tests` | unit | Composition parity (the web host and the migrator build byte-identical models); `emit-client-assets` exits 0 with no database reachable; the audit passes for every mapped endpoint; one-way dependency (no `src/` project references `distributions/`); the Web project's references reach no `Tellma.Identity.Migrations`; no secrets in tracked configuration; `Program.cs` contains exactly the three platform calls; the collation pin over Acme's tenant migrations. |
| `distributions/acme/test/Tellma.Distro.Acme.IntegrationTests` | `Category=Integration` | `migrate` then `provision` against the tier's SQL Server from an empty server; the seed tenants exist and are `Active`; after `migrate` seeds tenants 1 and 2, `provision --name … --category Live` allocates 1000, and `provision --tenant 1000 --name …` is refused with `tenant-registration-refused`; the catalog and every tenant database report `Latin1_General_100_CI_AS`; `provision` naming an existing database in another collation fails without migrating it; `dbo.__TellmaProvisioning` records the platform steps with their versions and a bumped step re-runs; full sign-in through the in-proc engine (reusing the identity suite's OIDC flow client); `migrate` applies the identity engine's migrations to `idsvr`, and a second run applies none; a web host whose `idsvr` lacks the engine's last migration fails startup naming the `migrate` command; the first tenant request binds `UserId`; a suspension takes effect on the next request and within one refresh on a second host; back-channel logout end to end; a refresh rejection ends the session; readiness before and after catalog availability (standalone identity mode); `Frozen`: a read succeeds and a mutation is `403 tenant-frozen` against a database set `READ_ONLY`; `ReadOnly`: a read stamps activity, a mutation is `403 tenant-read-only`, an `AllowWhenReadOnly` action and a `RunsWhenReadOnly` job succeed, and `migrate` with a changed provisioning step on a `ReadOnly` tenant applies the step. |

`Tellma.Core.AspNetCore.Tests` pins:

- **Routing and hosting.** The tenant verdict matrix (unknown, retired, provisioning, suspended,
  read-only, frozen, active × read, write, write allowed when read-only × anonymous, member,
  non-member), with a non-member receiving `404` in every state, stamping no activity, whether the
  connection came from the cache or not; a membership check that fails answering without the tenant's
  state; the route, user and tenant permits untouched by a non-member; the same verdicts on the `Hub`
  group's negotiate, given by the tenant middleware; in-proc, `connect/authorize`, `connect/token` and
  `connect/endsession` reachable without a session cookie, a signed-in user's form post to the
  engine's sign-in page not refused by CSRF, and an API request that carries the engine's cookie reading
  no identity registry; every endpoint-audit violation named by route and
  method, the SPA route words among them; spec 0024 §6's hosting rules (cache headers by hashed
  name, the navigation-only fallback, `route-not-found`, the metadata chunks served anonymously).
- **Security.** The CSRF matrix (each rule, each exemption, `AcceptsBinaryMetadata`, `415`); scheme
  isolation (a cookie on a bearer route fails, a bearer on the web route fails); `SessionHandle`
  bound on the cookie scheme and null on the bearer schemes; the step-up challenge shape, and a session
  at `aal3` passing an `aal2` bar; a version of 129 characters in `Tellma-Client` refused;
  `PrincipalKind` derivation.
- **Sessions.** Back-channel token vectors (bad `iss`, bad `aud`, wrong `typ`, missing `events`,
  `nonce` present, expired, `sub`-only, replay → `200` no-op) and the listener receiving handles,
  never keys; `/bff/user` shape and `401`; `/bff/login`'s redirect to `returnUrl ?? "/"` and its
  `ui_locales` forwarding; the session cookie written persistent, its `Expires` equal to the row's
  `ExpiresAt` at sign-in and after a renewal; the post-sign-in landing (one live membership →
  `/1`; two, or a sandbox only → `/`; `/tenants` and deep links untouched; a directory failure
  keeps `/`); `/bff/logout`'s `LogoutResult` per scope, `Clear-Site-Data` and the listener call
  before the delete; the profile cookie's v2 value, its re-issue with the session cookie, and no
  renewal for a background request, a `Hub` request or the telemetry relay.
- **Surfaces and timers.** Inbound `traceparent` adoption that ignores the `sampled` flag; the
  information document shape (every member of §5.9) and headers; the admin routes mapped under `v1`
  only, matching `adminVersions`; the tenant POST answering `501` with no row registered under
  `NotConfiguredProvisioningTrigger`; `host.data-protection` failing outside Development with no
  persistent key repository; health before and after the first snapshot; the PRM document shape;
  `SessionSweepService` and `MembershipReconcileService` fire on their intervals, and a
  reconciliation that would overlap another skips.

**The collation pin.** A test that needs no database runs over one migrations assembly and its
model. It asserts:

- the design-time model (`IDesignTimeModel`) answers `GetCollation()` with
  `DatabaseCollations.Platform`;
- `HasPendingModelChanges()` is false;
- no migration's `UpOperations` or `DownOperations` holds an `AlterDatabaseOperation` whose
  `Collation` differs from its `OldDatabase.Collation`. An initial migration's
  `AlterDatabaseOperation` that carries only annotations passes.

It runs over the catalog migrations and Acme's tenant migrations (the rows above), and over the
identity engine's (spec 0010 Part A — Testing).

Fixture: the catalog database is created per test class by `Migrate()` over the platform
migrations, in the platform collation (§6.7). Tenant databases in the distribution suite come from
`provision`. Test names describe behaviour and never cite a document.

## 11. Definition of done

- **Projects**: `src/core/Tellma.Core.AspNetCore`, `src/core/Tellma.Core.Migrator` (new),
  `src/core/Tellma.Core` and `src/core/Tellma.Core.Abstractions` (grown),
  `distributions/acme/src/Tellma.Distro.Acme.Web`, `distributions/acme/src/Tellma.Distro.Acme`,
  `distributions/acme/src/Tellma.Distro.Acme.Client`,
  `distributions/acme/src/Tellma.Distro.Acme.Migrator`, `src/defaults/Tellma.Defaults.Azure` and
  `src/defaults/Tellma.Defaults.Azure.AspNetCore` (with the references §1.1 gives them here),
  `test/core/Tellma.Core.AspNetCore.Tests`, `distributions/acme/test/Tellma.Distro.Acme.Web.Tests`,
  `distributions/acme/test/Tellma.Distro.Acme.IntegrationTests` (new),
  `distributions/acme/test/Tellma.Distro.Acme.E2E` (new; scaffolded empty, §10),
  `test/core/Tellma.Core.Tests` and `test/core/Tellma.Core.IntegrationTests` (new; later specs add
  folders to both, and the integration project carries the catalog fixture of §10) — each with a
  README stating purpose and usage, XML docs on every member, building and testing on Windows and
  Linux under warnings-as-errors, wired into `Tellma.slnx`; `taxonomy.json` at the repository root;
  the package pins of §1.1.
- **Behavior**: the composition pipeline and both gates of §2 (pinned by `Tellma.Core.Tests`); the
  route grammar, catalog, states, registry, connection resolution, `tellma_app`, secrets policy,
  membership directory and sandbox context of §3 (`Tellma.Core.Tests`,
  `Tellma.Core.IntegrationTests`); the request context, guard and scope factory of §4; the host
  pipeline, route groups, audit, CSRF, session subsystem, MCP topology, in-proc mode, baseline,
  surfaces and server-built links of §5 (`Tellma.Core.AspNetCore.Tests`, `Tellma.Core.Tests`, the
  distribution's integration suite); the migrator commands, steps, trigger, local-development
  story and database creation of §6; the schema and statements of §7; every option of §8
  validated at startup.
- **Observability**: every instrument of §9 registered under its meter, asserted by the instrument
  name test; the log events of §9 asserted in the unit suites; `infra/monitoring/` alert queries
  cross-checked.
- **CI**: pull-request tier, including the two `Category=Integration` suites, green on Windows and
  Linux; the `acme` smoke deployment built from `distributions/acme/`.
- **Docs**: the architecture document updated where this spec touches it — the platform repository
  layout (`distributions/acme/` in distribution-repo shape with the Client esproj; `TellmaDbContext`
  platform-internal); library architecture's package naming and dependency rules (one runtime
  `Tellma.Core` referencing EF, SqlClient, HierarchyId, Cronos, OpenXml, the Data Protection
  abstractions; `Tellma.Core.Abstractions` referencing `Tellma.Core.Queryex`;
  `Tellma.Core.AspNetCore`, `Tellma.Core.Mcp`, `Tellma.Core.Migrator` as adapters of `Tellma.Core`;
  `Tellma.Core.Imaging` native-isolated; the two defaults bundles
  `src/defaults/Tellma.Defaults.Azure/` and `src/defaults/Tellma.Defaults.Azure.AspNetCore/` as
  distribution-layer packages that reference connectors and adapters and that no Core package
  references); the distribution repository layout (the `Tellma.Distro.<Slug>` composition library
  both hosts reference, holding `Entities/` and `Services/` and referencing no ASP.NET package;
  `Endpoints/` in the Web project; no `Data/`); multi-tenancy (one catalog database per
  distribution, schema `catalog`, the six states); multi-tenancy and hosting secrets (no SaaS
  tenant database password; credential profiles; Key Vault for OIDC and on-prem-style secrets only);
  the data layer's migrations and migrator (platform-owned catalog migrations; `migrate`,
  `provision`, `set-state`, `status`; `dbo.__TellmaProvisioning`; `dbo.__TellmaSchema` and the
  `tenant-schema-behind` verdict; the migrator's service-client credentials; RCSI at provisioning;
  `tellma_app`; one collation for every database); feature composition (minimal fidelity:
  BCL-only feature contract, `Requires` only, data-only items, explicit `AddFeature<T>()`, two
  gates, the endpoint audit); identity (the reference distribution references `Tellma.Identity`
  and selects in-proc by configuration; the in-proc store is the catalog database's `idsvr`
  schema, which `migrate` migrates; the distribution owns its BFF); hosting on Azure (`Always On`,
  `WEBSITES_CONTAINER_STOP_TIME_LIMIT = 30`); observability (meters `Tellma.Core` and
  `Tellma.Core.AspNetCore`; per-tenant identity on traces and logs only); the open question on
  the ad-hoc SQL permission set (answered by `tellma_app`); rollout and phasing
  (`Tellma.dev.<slug>.*` databases; tracked `launchSettings.json`); the reserved-slug list (`acme`;
  `taxonomy.json` gains `reservedSlugs` and `distributions`). Public XML docs and error messages
  reference no `docs/` paths, per repo rule.
- **Not in scope of done**: the identity-server and table-type amendments (spec 0010 Parts A and
  G); the MCP tools; self-serve provisioning beyond `NotConfiguredProvisioningTrigger` and the
  Development starter; sandbox cloning; every consumer surface the sibling specs ship against
  these contracts.

## Decisions record

The load-bearing decisions, where not already evident above:

1. **`Tellma.Core.AspNetCore` owns everything with an ASP.NET dependency; `Tellma.Core` stays
   host-agnostic** — the migrator and any worker compose Core without the web stack, and Core
   services are testable without `HttpContext` (§1.1).
2. **The feature contract is BCL-only and lives in Abstractions; items are records realised by
   Core** — a module must ship a feature without an edge to `Tellma.Core`, and no feature ever sees
   `IServiceCollection` or `ModelBuilder`; schema reaches the model through spec 0012's annotations
   and conventions, and EF model configurations are internal to `Tellma.Core` (§2.1, §2.2).
3. **Explicit `AddFeature<T>()`; no assembly scanning** — the selection site is visible and
   AOT-friendly (§2.2).
4. **Two aggregated gates** — every composition and startup problem is reported at once, with a
   remedy, before traffic is served; an unreachable catalog is a readiness concern, never a startup
   failure, so a slot swap cannot crash-loop (§2.3, §3.4).
5. **An immutable positive `int` tenant id with a tenant-first route prefix** — the integer
   constraint alone separates platform routes from tenant routes, and membership verified per
   request makes enumerability harmless (§3.1).
6. **One catalog database per distribution, always; one tenant or many is what the operators
   register, never a policy** — one code path for the registry, the migrator, the session store, the
   membership hint and the in-proc identity store; a tenant restore never changes which tenants
   exist (§3.2).
7. **No SaaS tenant database has a password; the catalog stores a location and a profile name**
   — managed identity as a contained user in SaaS, integrated security on Windows on-prem, a
   host-injected SQL login on Linux on-prem (`Tellma:Sql:AllowSqlPassword`); a compromised catalog
   row cannot point the application at an attacker's credential, and `Tellma:Sql:AllowedServers`
   keeps it from sending the web identity's token or login to another host (§3.5, §3.6).
8. **A snapshot registry with a 15-second version poll and a 5-minute staleness bound, then fail
   closed** — a suspension propagates within one interval and a catalog outage cannot become an
   ignored suspension (§3.4).
9. **Six tenant states with a verdict table; `Retired` and `Provisioning` answer `404`; `ReadOnly`
   is a soft lock and `Frozen` a technical freeze** — a commercial lock lasts weeks and must keep
   bookkeeping and exports alive, as Confluence's and Microsoft 365's do, while relocation needs a
   real freeze in which reads still succeed against a `READ_ONLY` database; one state could serve
   only one of the two. The gate stays at the endpoint with a short allow-list, and passive writes
   need no knowledge of the state (§3.3).
10. **The membership hint is navigation, never authorization; written post-commit and reconciled
    daily by a hosted timer; never written by the connect step** — no N+1 across tenant databases,
    no second source of truth for access, no catalog write on the hot path (§3.8).
11. **An unbound sandbox context throws** — a side-effecting connector outside a tenant scope is a
    bug that must surface on its first call (§3.9).
12. **One immutable `RequestContext` in a scoped holder with two writers; no `AsyncLocal`** —
    initializers are pure functions and a stale tenant can never leak into pooled or
    fire-and-forget work (§4.1, §4.2).
13. **`today()` binds to the tenant zone; the display zone only formats; no client today header** —
    spec 0008 §10.6 defines it so, and every user of a tenant must agree on the business date
    (§4.1).
14. **Tenant resolution is middleware after authorization; tenant access is one guard called from
    three front doors** — an anonymous probe gets `401` before learning whether a tenant exists, and
    the web, MCP and hub surfaces cannot diverge (§4.3).
15. **A catalog-backed session store with a per-instance cache, CAS-coordinated refresh and a
    back-channel receiver** — a 43-character cookie, revocation as a `DELETE` that hands listeners a
    derived handle rather than the key, and no cross-instance refresh race that trips the
    authority's reuse detection (§5.5, §7.4).
16. **Refresh-anchored liveness** — authority-side revocation and policy tightening take effect
    within one access-token lifetime even when back-channel delivery fails (§5.5).
17. **Per-surface schemes named explicitly in policies; a denying fallback policy; `AllowAnonymous`
    only on tenantless endpoints; an audit that fails startup** — a cookie can never authenticate a
    bearer surface and an unsecured endpoint cannot ship (§5.2, §5.3).
18. **CSRF by required `Tellma-Client` header plus `Origin`/`Sec-Fetch-Site` plus JSON-only bodies
    and no CORS; no antiforgery tokens** — the .NET antiforgery middleware enforces nothing on JSON
    endpoints, and the header doubles as the client build tag (§5.4).
19. **One MCP endpoint per tenant with a per-tenant audience** — RFC 8707 gives per-tenant audiences
    for free, and one endpoint per distribution would put tenant selection inside every tool call
    (§5.6).
20. **In-proc identity stores in the catalog database's `idsvr` schema, migrated by `migrate`, with
    stable configured secrets** — the catalog is the only distribution-wide database. The web
    process never migrates, so DDL rights never reach the web identity. Multi-instance standalone
    deployments cannot survive per-boot secrets (§1.2, §5.7, §6.1).
21. **Provisioning is a migrator command with a versioned step seam; the web application only
    records intent and calls a trigger** — DDL rights never reach the web identity, and seeds
    re-run by version rather than by force (§6.1, §6.2).
22. **`tellma_app` is a platform-constant role re-granted from the model after every migration** —
    migrations never carry an environment-specific principal, and the ad-hoc SQL permission set is
    answered once (§3.5, §6.4).
23. **`TellmaDbContext` is platform-internal; no derived context, no injection, no LINQ** — every
    distribution writes zero data-access code (§6.5).
24. **The catalog session sweep is a hosted timer, not a job** — jobs are per tenant and nothing
    tenantless can ride them (§5.5).
25. **`acme` is the reference distribution's slug** — a fictional customer exercises the real
    distribution shape and is deployable as the smoke deployment (§1.2).
26. **`UseAzureDefaults()` and `UseAzureWebDefaults()` bundle the Azure deployment's common
    composition** — one call in `compose` composes email, blobs and imaging; one call in
    `composeWeb` composes the webhook receivers, the Data Protection key ring and the SignalR
    backplane, so the composition library carries no ASP.NET package and `Tellma.Core.AspNetCore` no
    Azure package (§1.3).
27. **A pack extends another feature's entity through a required shape or a sibling table, never
    by touching the class** — the leaf stays the one place columns are added (§2.4).
28. **The admin surface carries its own URL version, advertised in the information document** —
    one control plane calls distributions on different platform releases, so a breaking change
    ships beside the old shape and the old one retires once nothing calls it (§5.9).
29. **The BFF picks a tenant only for a sign-in to `/`, by the SPA's rule** — a single-tenant user
    sees the tenant shell first, with no tenantless skeleton and no shell swap. Deep links and the
    picker are never redirected, and one vector file keeps the BFF and the SPA in step (§5.5).
30. **The client's idle window is the session's idle lifetime**, published as `session.idleDays`
    — the warm cache and the server session expire together, with no second setting to drift
    (§5.9).
31. **One link builder, `ITellmaLinks`** — every server-written link follows the SPA's route
    grammar from one place (§5.10).
32. **Every platform database uses `Latin1_General_100_CI_AS`, set at creation, never altered and
    carried by every model; the migrator creates every catalog and tenant database** — the server
    default `SQL_Latin1_General_CP1_CI_AS` defines no order on Amharic text, and one collation
    makes every database and every test compare text alike. Azure SQL Database cannot change a
    collation. EF's own creation writes neither Azure's options nor `CATALOG_COLLATION`, so the
    migrator keeps its own statement. Without `CATALOG_COLLATION`, spec 0001's table-type sweep
    fails with Msg 468 (§6.7).
33. **`catalog.sq_Tenants` starts at 1000; requested tenant ids take 1–999** — seed and
    operator-chosen ids never collide with sequence-allocated ones, as in the tenant model's
    reserved band; advancing the sequence past a requested id would need `ALTER` (§3.7, §7.1).

## Review flags

1. **Session model** (§5.5): a catalog-backed `ITicketStore` with a 60 s per-instance cache and
   CAS-coordinated refresh, versus a stateless encrypted cookie with a throttled `ValidatePrincipal`
   refresh and a polled revoked-`sid` table (fewer tables, no Data Protection dependency; a 3–5 KB
   cookie per call, a ten-minute revocation bound, no session listing). Flips if the catalog read
   per session per instance per minute proves measurable at scale.
2. **Catalog placement** (§3.2): a dedicated catalog database always, versus allowing the `catalog`
   schema to co-locate with the live database by configuration for on-prem single-customer installs
   (one fewer database; a restore hazard and a two-contexts-one-database test matrix). Flips if
   on-prem operators refuse a second database.
3. **`today()` binding** (§4.1): the tenant-zone business date per spec 0008, versus the user's
   zone (one line in the negotiation initializer; two users of one tenant would then disagree on
   today's postings). Flips only with a spec 0008 amendment.
4. **Refresh interval** (§3.4): 15 s, versus 60 s (a quarter of the probes; a one-minute suspension
   latency) or 5 s. Flips with measured probe cost against hundreds of instances.
5. **Membership self-heal** (§3.8): a daily reconciliation timer on every instance beside the
   post-commit writes, versus the connect step also upserting the hint at most once per 24 h per
   (subject, tenant) — faster repair, at the cost of a catalog write on the hot path. Flips if a
   day of staleness after a failed post-commit write proves too long.
6. **MCP audience** (§5.6): the fixed `<origin>/{int}/mcp` pattern on the identity server (spec
   0010 §A.2; the accepted `resource` copied into `aud`), versus per-tenant resource registration
   (identity state per tenant) or a permanent distribution-wide audience with membership as the
   only isolation. Flips with spec 0010's review.
7. **`Provisioning` verdict** (§3.3): `404 tenant-not-found` (a tenant being set up is
   indistinguishable from absent, never counts as a server error, and the picker shows the state
   from the membership list), versus `503` with `Retry-After` (an honest "come back later" that
   reveals the tenant's existence and counts against availability). Flips if a client must poll a
   tenant into readiness.
8. **Feature contribution shape** (§2.1): records plus realizers (reflectable, serialisable for a
   future manifest), versus an interface per item kind. Flips if the realizer indirection proves
   harder to debug than a direct call.
9. **`TellmaDbContext` platform-internal** (§6.5): no derived context and no injection, versus an
   optional distribution `DbContext` for `DbSet` conveniences. Flips only with spec 0012
   reintroducing a LINQ surface.
10. **Composition library** (§1.2): the class library `Tellma.Distro.Acme` both hosts reference,
    so a migrator build never builds the Client esproj and needs no Node, versus the Migrator
    referencing the Web project (one project fewer). Flips if keeping entities and endpoints in
    separate projects proves a burden for distribution authors.
11. **Admin surface now** (§5.9): the minimal surface ships now because bearer authentication exists
    for MCP and spec 0010 §A.5 grants its audience first, versus deferring it until a control plane
    exists. Flips if no control-plane caller arrives before the surface needs maintenance.
12. **CSRF header name** (§5.4): `Tellma-Client` (RFC 6648-clean; doubles as the build tag), versus
    `X-Requested-With: XMLHttpRequest` (set by default in some client libraries). Flips if a
    required client library cannot set custom headers.
13. **Unbound sandbox context throws** (§3.9), versus treating unbound as sandbox (fail-safe, but
    hides the bug behind undelivered mail). Flips if tenantless mail senders multiply.
14. **Explicit feature selection** (§2.2): `AddFeature<T>()` per pack, versus assembly scanning.
    Flips if distributions accumulate dozens of packs.
15. **One `Tellma.Core` runtime package** (§1.1): data, pipeline, access, settings, blobs, Excel,
    jobs and notifications folded into `Tellma.Core`, `Tellma.Core.Abstractions` referencing
    `Tellma.Core.Queryex`, SkiaSharp alone isolated in `Tellma.Core.Imaging`, versus seven runtime
    packages and a separate data Abstractions. Flips if a distribution needs to omit a whole area
    for licence or size reasons.
16. **A provisioning step `Version` with a re-run rule** (§6.2), versus completion-only recording
    with a `--force-steps` switch. Flips if versioned re-runs prove error-prone against tenant data
    that diverged.
17. **`acme` as the reference distribution's slug** (§1.2), versus a slug that says what it is
    (`reference`, which must then be added to the reserved list). Flips on preference.
18. **`UseAzureDefaults()` and `UseAzureWebDefaults()` as bundles** (§1.3) versus per-call
    composition in every distribution (no bundle packages; three explicit calls in `Compose` and
    three in `composeWeb`). Flips if the bundles' package sets diverge across Azure distributions
    faster than a configuration switch absorbs.
19. **Required shapes as the primary cross-feature extension** (§2.4) versus pack-contributed shadow
    columns (no distribution code; invisible on the class and the wire). Flips if distributions
    find the interface ceremony heavier in practice than the sibling table.
20. **Warm profiles by configuration with a warning threshold** (§3.5) versus `Min Pool Size = 0`
    everywhere. Flips if warm profiles are ever assigned broadly enough to threaten the pool
    invariant, in which case the warning becomes a failure.
21. **The migrator references the identity engine's migrations** (§1.2, §6.1) in a distribution
    that runs in-proc, which brings ASP.NET Core's shared framework into the migrator. Alternative:
    `Tellma.Core.Migrator` carries an idempotent script of the identity chain, built from
    `Tellma.Identity.Migrations`, and runs it. That keeps ASP.NET out of the migrator at the cost
    of a build step and a parity test. Flips if the migrator's image size or its coupling to the
    engine's packages matters.
22. **An in-proc host with an unreachable catalog does not start** (§3.4, §5.7). The engine's
    store check and seeding run in a hosted service and throw, so the host stops instead of
    starting not-ready. Alternative: the store check waits until the catalog is reachable. Flips
    when on-premises in-proc delivery is designed.
