# Spec: Platform Packages

- **Author:** Ahmad Akra
- **Date:** 1 January 2027

**Status:** Proposed. Not implemented yet.

## Context

A **distribution** is an ERP built on the platform for one customer, or for a few similar ones. It has its own
hosts, client application, migrations and deployment, and it lives in its own, usually private, repository.
The platform's repository is public and holds one distribution, the reference distribution Acme.

A distribution takes the platform as packages: .NET packages from nuget.org, client packages from npmjs.com.
Its developers also need to try a platform change before it is published. So the same project files build
against published packages and against an unpublished platform branch. The folder of the clone decides
which, and no file has to be edited (§6.1).

This spec says which packages there are, how they are versioned and published, how to work on both
repositories at once, how a distribution upgrades, how it is checked and deployed, which tests it receives, and
what must never reach the public repository. Related:

- spec 0011 §1.2, the four projects of a distribution; spec 0011 §6, the migrator and its steps;
- spec 0024 §2.6, the `tellma-client` commands;
- spec 0037 Part U, what the migrator and `tellma-client` gain for a distribution in its own repository.

## Goals / Non-goals

**Goals**

- One version for every package, set by one tag, published with no stored secret.
- One command, on Windows and Linux, builds a distribution on platform sources and leaves
  `git status` clean in both repositories. A saved platform change is on the page within 5 seconds.
- One command upgrades a distribution, over several versions at once. A tool catches every breaking change, and no
  upgrade changes a posted row.
- Each distribution chooses in one small file how strictly it is checked.
- An urgent fix is live about 10 minutes after the push, and no later release loses it.

**Non-goals**

- **The resources of a distribution** — its servers, addresses, secrets and operating routines belong to its own
  repository. Of a deployment, this spec covers the workflow that all distributions share (§7.5).
- **Several platform versions in one repository** — distributions that need this have a repository each (§2.2).
- **A `dotnet new` template** — a distribution starts from the files of §2 and Acme's projects.

## 1. Placement and vocabulary

| Piece | Location |
|---|---|
| List of .NET packages | `build/Tellma.Packages.props` |
| Oldest compatible version (§4) | `build/compatible-from.txt` |
| `pack.mjs`, `rehearse.mjs`, `changelog.mjs` | `eng/packaging/` (Node 24, no npm dependency) |
| Link command | `eng/distributions/link.mjs`, root script `distro:link` |
| Commands `upgrade`, `ci-plan` and `e2e-host` | `tellma-client`, in `@tellma/core-tools` |
| Workflows that all distributions share (§7.3) | `.github/workflows/distribution-ci.yml`, `distribution-nightly.yml` and `distribution-deploy.yml` |
| Check of added names (§2.1) | `Tellma.Core`, a startup check |
| Check of migrations, `[AcceptsDataLoss]` | `Tellma.Core.Migrator` |
| Suites for a distribution | `test/shared/Tellma.Testing.Distribution/` |

Code blocks are sketches: names and shapes are normative. `nile` is an invented distribution. The words that
this spec needs:

- *Slug* — the short name of a distribution, such as `nile` or `acme`.
- *Linked clone* — a distribution's clone inside a platform checkout. It builds on the platform's sources (§6).
- *Preview* — a published version with a suffix, such as `1.5.0-preview.3`.
- *Pin* — the version of an outside package, SDK or tool, written in a tracked file. A *shared pin* is one that
  the platform has too.
- *Both families* — the .NET packages and the npm packages.
- *Provisioning step* — code that the migrator runs in a company to fill its data (spec 0011 §6.2).
- *Company* — a tenant, with its own database. Its category is *Live* or *Sandbox* (spec 0011 §7.1).
- *Staging copy* — a Sandbox company with a copy of a Live company's data. A release can be tried on it first.
- *Staging slot* — the second place of the web host in Azure. A new build starts there, and *swapping* the two places
  makes it live. The *previous build* then lies in the slot, ready to be swapped back.
- *Operator* — a person who may deploy a distribution (§7.5).
- *Insert-only table* — a table whose rows are never changed or deleted, such as the posted entries (spec 0037
  Part A).

## 2. What a distribution writes

A distribution says little about the platform: one version, its references and a few settings. Most of the files
that hold them are copied once from a template.

**The version** stands in two files, one for each family. The upgrade command writes both (§7).

- `Directory.Packages.props` has `<TellmaVersion>1.4.0</TellmaVersion>`.
- `pnpm-workspace.yaml` has the `@tellma/*` entries of its catalog, the list of versions that each `package.json`
  refers to as `catalog:`.

**The references** name a package, never a path to the platform: `<PackageReference Include="Tellma.Core" />` and
`"@tellma/core": "catalog:"`. About ten more lines give the distribution the platform's test suites (§8).

**The web project** holds references only. `Tellma.Core.AspNetCore` brings the SPA proxy, the development ports
and the publish settings as build files.

- The build files work these out from `TellmaSlug`, which holds the slug, and from the project's name.
- The ports are those of `.dev-ports.local` at the root of the repository that holds the project. So a linked
  clone has its own ports, not the platform's.

**The client project** sets `BuildCommand`, `StartupCommand` and `BuildOutputFolder`, and turns off the SDK's own
install and build. It references the Migrator, which writes the client's generated files (spec 0024 §2.6).

**The alerts.** The platform's alert queries lie in `@tellma/core-tools/monitoring/`, one file per rule. The
distribution's deployment names the recipients. It may set another value in the `let` lines at the head of a query:

```kusto
let allowed = 5;      // the highest value that raises no alert
let window = 15m;     // the time that one run looks back
let frequency = 5m;   // the time from one run to the next
```

- A query with a second limit names it in the same way, such as `allowedShare`.
- **The name of a query and of its `let` lines never changes** once a release holds it, because deployments refer
  to both.
- **One alert comes first:** `host/insert-only-unprotected.kql`. It fires on any company that is closed because its
  posted rows are not protected (spec 0037 §A.3). It has a recipient before the first Live company opens.

**The root files** are copied from the platform's `templates/distribution/`. What matters in them:

- `Directory.Build.props`: `TellmaSlug`, the distribution's own `<Version>`, a lock file per project, and
  `IsPackable` set to `false`. Warnings are errors, except CS0612 and CS0618 (use of an obsolete member).
  So CS0108, a member that hides one of its base class, is an error (§2.1).
- `nuget.config`: nuget.org as the only source.
- `global.json`: the pinned MSBuild SDK, and the .NET SDK with `rollForward: disable`. Another SDK would change
  implicit packages, and so the lock files.
- `pnpm-workspace.yaml`: catalog, overrides, `allowBuilds`, and `patchedDependencies` with the platform's `patches/`.
  Also `verifyDepsBeforeRun: false` (§6.3) and `minimumReleaseAgeExclude: ['@tellma/*']` (§9).
- `.editorconfig`: the platform's rules with a proprietary file header. The template has no open-source licence.
- `.gitignore` with `.tellma/` and `.dev-ports.local`, `.gitattributes`, the three workflow files (§7.3),
  `tellma-ci.json` with the level of checks (§7.4), and `private-words.txt` (§9).
- Every `package.json` is `"private": true`.

**One file must be absent: `Directory.Build.targets`.** MSBuild takes the nearest file of that name in the folders
above a project. A distribution without one finds such a file only inside a platform checkout. That file is the
platform's own, and it turns linked mode on (§6.2).

### 2.1 Names that a distribution adds

A distribution adds members of its own to the classes of the platform, and later versions of the platform add members
to the same classes. A prefix keeps the two apart.

**Every member that a distribution adds to a class of the platform starts with `Distro`:**

```csharp
public sealed class NilePurchaseInvoiceLine : PurchaseInvoiceLine
{
    [MaxLength(20)] public string? DistroProjectNumber { get; set; }
}
```

- **Members** are properties, lists, `[RequestOnly]` values (spec 0037 Part K), navigations to a sibling table, and
  actions. An action has its name in kebab case, such as `distro-send-to-bank`.
- **Code, queries and the web API** show the prefix: `DistroProjectNumber`, `distroProjectNumber`. Users see only the
  label.
- **No prefix** on the distribution's own tables and document types, because their schema keeps them apart.
- **No prefix** on an override, nor on a member of an interface that a pack asks for with `RequiresShape` (spec 0011
  §2.4). The platform has fixed these names.
- **Indexes and checks** need nothing from the author. Core puts `Distro` after the table in the names of those that the
  distribution's class declares, such as `CK_PurchaseInvoiceLines_Distro_Project` (spec 0037 §B.2).

Startup refuses any other name, and a test of the platform keeps the prefix out of the platform's own classes:

> "NilePurchaseInvoiceLine.ProjectNumber: a member that a distribution adds to a class of the platform starts with
> Distro. Rename it to DistroProjectNumber."

**A type of the distribution's own can clash too,** because it derives from a base class of the platform. Take the
document type `TankerTrip : DocumentEntity` with the member `DriverId`. If the platform later adds a `DriverId` to
`DocumentEntity`, both would stand for one column. Three guards keep this from happening silently:

- **The compiler** reports CS0108, a member that hides one of its base class. This is an error in a distribution.
- **The startup check** refuses such a member also where `new` silences the compiler: "TankerTrip.DriverId hides
  DocumentEntity.DriverId of the platform. Give it another name."
- **The upgrade command** compiles the distribution and runs this check (§7.2), so a clash shows in the pull request of
  the upgrade.

### 2.2 Repository root and distribution root

The files of a distribution belong to one of two roots. By default both are the same folder.

| Root | Holds |
|---|---|
| **Repository root** | the version of the platform, the pins and lock files, `global.json`, `nuget.config`, the pnpm workspace, the workflows, `private-words.txt`, and code that several distributions share |
| **Distribution root**, the folder with `src/` and `test/` | `TellmaSlug` and the distribution's own `<Version>`, `tellma-ci.json` (§7.4), `infra/` |

- **Why two notions.** A group of companies may want several distributions that share code. They can lie in one
  repository, each in a folder of its own, on one version of the platform.
- **What respects this from the start:** the suites look for the nearest folder with `src/` and `test/` (§8), the
  shared workflows have the input `root` (§7.3), and the tag of a deployment carries the slug (§7.5).
- **Nothing else is built for it** before a repository needs it.
- **Ask first whether companies need distributions of their own.** Companies with the same documents, rules and pages
  share one distribution.

## 3. The packages

The platform publishes one fixed set of packages in each family. A release fails when what was packed differs
from this section (§5).

### 3.1 .NET

`build/Tellma.Packages.props` is the only list; packing, linked mode and the tests read it. It has one line per
package:

```xml
<TellmaPackage Include="Tellma.Core" ProjectFile="src/core/Tellma.Core/Tellma.Core.csproj" />
```

| Group | Packages |
|---|---|
| Core | `Tellma.Core`, and `Tellma.Core.` + `Abstractions`, `Queryex`, `EntityFrameworkCore`, `EntityFrameworkCore.Design`, `AspNetCore`, `Mcp`, `Migrator`, `Email`, `Webhooks`, `Imaging`, `Imaging.PdfWorker`, `Testing`; from spec 0036 on also `Pdf`, `Pdf.Engine.Windows` and `Pdf.Engine.Linux` |
| Modules | `Tellma.Module.Gl` and, from spec 0052 on, `Tellma.Module.Trade`, each with its `.Abstractions`; a new module adds its pair |
| Bundles | `Tellma.Defaults.Azure`, `Tellma.Defaults.Azure.AspNetCore` |
| Connectors | `Tellma.Connector.` + `AcsEmail.Adapter`, `AzureBlobs.Adapter`, `MarminAe`, `SendGrid`, `SendGrid.Adapter`, `Smtp.Adapter` |
| Identity | `Tellma.Identity`, `Tellma.Identity.Migrations` |
| Test kit (§8) | `Tellma.Testing.Distribution`, `Tellma.Testing.Support`, `Tellma.Testing.Resources`, `Tellma.Identity.TestSupport` |

- `IsPackable` is `false` at the repository root and `true` in the listed projects alone.
- `Tellma.Core.Analyzers` travels inside `Tellma.Core.Abstractions`, so every consumer runs its rules.
- **Dependencies between platform packages are exact**, `[1.4.0]`, because several share internals. `dotnet pack`
  writes a minimum version, so a target in the root `Directory.Build.targets` adds the brackets before the
  nuspec is made.
- Every package carries its README, licence (`Apache-2.0`), repository address and commit.
- Symbol packages (`.snupkg`) and Source Link let a debugger step into platform code with no setup.

### 3.2 npm

All packages are under `@tellma`. A module's package is named after its .NET package in kebab case, so
`Tellma.Module.Gl` becomes `@tellma/module-gl`. The others are named here:

| Packages | Holds |
|---|---|
| `core`, `core-ui`, `core-ui-tokens`, `locale-ar` | the app framework, components, tokens, a language |
| `module-gl` and, from spec 0052 on, `module-trade` | the pages of a module |
| `core-testing`, `core-ui-testing` | fakes and harnesses; Playwright helpers in `core-testing/e2e` |
| `core-tools`, `core-ui-mcp` | the `tellma-client` command and presets; the component documentation server |

**Layout.** ng-packagr builds all of them except `core-tools` and `core-ui-mcp`. A package that it builds holds:

- `fesm2022/*.mjs`, with maps that embed the TypeScript source, and `types/*.d.ts`;
- stylesheets, fonts and brand files;
- one `exports` entry per entry point and per asset.

**`pack.mjs`** works on the build output and makes each `package.json` ready for the feed:

- It stamps the version, writes every `@tellma/*` range as that exact version, and each `catalog:` as its value.
- It removes the keys `scripts`, `devDependencies` and `tellma`, and puts the published presets in (§6.3).
- It writes `repository` (address and folder), because npm compares the address with the repository that
  publishes. It also writes `publishConfig` (public, with provenance).

**`core-tools` also carries** `CHANGELOG.md`, the alert queries of `infra/monitoring/`, the patch files and
`versions.json`. That file has the version, its `compatibleFrom` (§4) and every external pin of the platform. The
upgrade command reads it (§7.2):

```json
{ "platform": "1.7.0", "compatibleFrom": "1.2.0",
  "node": "24.23.0", "pnpm": "11.9.0", "sdk": "10.0.300",
  "msbuildSdks": { "Microsoft.VisualStudio.JavaScript.Sdk": "1.0.7204101" }, "tools": { "dotnet-ef": "10.0.16" },
  "nuget": { "xunit.v3": "3.2.2" }, "npm": { "@angular/core": "22.0.5" }, "overrides": { "sass": "1.99.0" },
  "patches": { "@vitest/browser@4.1.9": "patches/@vitest__browser@4.1.9.patch" } }
```

### 3.3 Optional parts of a module

A module is one package, but not every distribution wants all of it. What a distribution may leave out is a feature
class of its own in the same package:

```csharp
// Tellma.Module.Trade
/// <summary>Price lists: sales prices for a time, for one customer or for all.</summary>
[Requires(TradeModule.FeatureName)]
public sealed class TradePriceListsFeature : ITellmaFeature { … } // Name: "trade.price-lists"

// the distribution
tellma.AddFeature<GlFeature>()
      .AddFeature<TradeFeature>()
      .AddFeature<TradePriceListsFeature>();
```

Trade has five optional parts. Each serves purchases and sales together where both have it. Spec 0053 §1 says what a
distribution does without a part.

| Class | Name | Brings |
|---|---|---|
| `TradeContractsFeature` | `trade.contracts` | purchase and sales contracts (spec 0053) |
| `TradePriceListsFeature` | `trade.price-lists` | price lists (spec 0053) |
| `TradeReceiptsAndDeliveriesFeature` | `trade.receipts-and-deliveries` | purchase receipts and returns to suppliers (spec 0054), sales deliveries (spec 0055) |
| `TradePrepaymentInvoicesFeature` | `trade.prepayment-invoices` | prepayment invoices (specs 0054 and 0055) |
| `TradeSpotPurchasesFeature` | `trade.spot-purchases` | spot purchase vouchers (spec 0054) |

- **Without its line** `AddFeature<…>()` a part has no tables, rights, pages, menu entries, reports, jobs or tools for
  assistants.
- **The client needs no second line.** `tmTradeFeature()` carries the pages of all parts. The app leaves out those of a
  part that the server's list `metadata.features` does not hold (spec 0037 Part V).
- **`[Requires]`** names a feature that must be there (spec 0011 §2.1). **`[Excludes]`** is its opposite: it names one
  that must not be there (spec 0037 Part V). One of the two sides declares it, and startup refuses the pair: "nile.a and
  nile.b exclude each other. Remove one of the two AddFeature lines."
- **A table that other code of the module reads too** stays in the module, and is empty where the part is off. No
  shared table has a column for an optional part only.
- **The choice holds for the whole distribution.** Where two of its companies differ, rights decide.
- **Switching a part on later** takes its line and a migration, which creates its tables. Switching it off drops them,
  so `migrate` refuses until the distribution accepts the loss (§7.2).
- **A new part is announced** by the upgrade command (§7.2).

`ARCHITECTURE.md`, "Features and edges", says what may be an optional part.

## 4. Versions

All packages carry one version, even a package whose code did not change. So a distribution names a single number, and
nobody runs a mix that was never tested.

- **The tag is the version.** `v1.4.0` publishes `1.4.0`; `v1.5.0-preview.3` publishes that preview. Tracked
  files hold `0.0.0-dev`, so a build from sources never passes for a release.
- **Semantic versioning.** A breaking change raises the minor while the major is 0, and the major from `1.0.0` on.
  `1.0.0` is tagged with the first production deployment of a distribution.
- **Breaking** means that some correct distribution fails or acts differently after the change. A change in the
  entries that a document posts has a note of its own, `posting` (§7.1), and may come with any version.
- **Fixes** go to the latest minor. They go to an older one, on a branch such as `release/1.4`, only when a
  deployed distribution cannot upgrade.
- **A published version is final.** A faulty one is unlisted or deprecated, and the next patch replaces it.

**The oldest compatible version.** During a deployment the previous build still runs on the migrated tables, and it can
be put back afterwards. So every release states one number, `compatibleFrom`: the oldest version whose build still
works on the tables and data of this release. It decides how far one upgrade may go:

> A distribution may go to any version whose `compatibleFrom` is not above the version that it runs.

| Release | `compatibleFrom` | Why, in the example of §7.2 |
|---|---|---|
| 1.7.0 | 1.2.0 | nothing that 1.2.0 needs is gone |
| 1.9.0 | 1.4.0 | it reads a column that builds before 1.4.0 do not fill |
| 1.14.0 | 1.9.0 | it does not fill a column that builds before 1.9.0 read |

- **From 1.4.2 to 1.7.0** is one pull request and one deployment. So is 1.4.2 to 1.9.0.
- **From 1.4.2 to 1.14.0** is refused, because 1.9.0 is above 1.4.2. The distribution upgrades to 1.13.1 first, deploys
  it, and then goes on.
- **Going back** follows the same number. After the deployment of 1.9.0, the build of 1.4.2 can be put back.
- **A preview counts as its release** in this comparison: `1.5.0-preview.3` counts as `1.5.0`. A hotfix (§7.6) counts
  as the version that it starts from: `1.5.2-hotfix.57` counts as `1.5.1`.

**The file.** `build/compatible-from.txt` holds the number in its only line. It starts at `0.1.0`, the first release. It
always names a version that was released, and it never goes down. The job `pack` (§5) stamps the number into the .NET
packages and into `versions.json`. A build from sources reads the file.

**Who raises it.** The author of a change raises it in the same pull request, when an older build cannot live with the
change. There are three kinds:

- The build reads something that an older build does not write, such as a new column in place of an old one.
- It drops something, or stops writing something, that an older build still uses.
- It stores a name or a value that an older build cannot read.

**The reminder.** A pull request whose migration of Acme drops, narrows or requires a column fails in CI, unless it
changes the file too. Where the number may stay, a comment in the migration gives the reason:
`// compatible: this release brought the column`.

**90 days.** From `1.0.0` on, a release raises the number only to a version that is at least 90 days old. So a
distribution that upgrades at least every 90 days never has to stop on the way. The price is that renaming a column
takes nine months or more (§7.2).

**The proof.** Each night `nightly-tier.yml` tests the number in both directions, on tables that hold rows:

1. It builds Acme at the tag of `compatibleFrom`, and creates companies with the samples and with documents of every
   type.
2. It migrates them with the migrator of `main`, and runs the suites of §8 on them with the build of `main`. This
   proves the upgrade.
3. It starts the old build on the same companies and runs the suites of the old version. This proves the deployment,
   and the way back.
4. It starts the build of `main` again and runs its suites once more.

Acme carries one of each customization that a distribution may make: an added column, a table, a document type, an
index and a check. Until `0.1.0` is released, this run is left out.

## 5. Publishing

A platform change reaches a distribution in two ways: before publication through a linked clone (§6), and after
it as packages, through the upgrade command (§7). The picture follows a change from the branch to a deployment.

```mermaid
flowchart TD
  B["platform branch"] -->|"before publication"| D["linked clone of a distribution"]
  B -->|"pull request, tested"| M["main"]
  M -->|"tag v1.5.0, or a preview"| R["release.yml"]
  R --> N["nuget.org and npmjs.com"]
  N -->|"upgrade command"| U["pull request of the distribution"]
  U -->|"checks of its level"| P["deployment"]
  B -->|"emergency only"| P
```

Publishing starts when a maintainer pushes a tag `v*`. A tag rule lets only maintainers create one, and it
lets nobody move or delete one. `.github/workflows/release.yml` then runs four jobs, each needing the one before:

| Job | Does | Fails when |
|---|---|---|
| `verify` | reads the tag, and chooses the environment for `publish` | the commit did not come into `main` or `release/*` by a pull request that passed CI; the version is not above its minor's latest; a release has no section in `CHANGELOG.md`; `compatible-from.txt` breaks a rule of §4 |
| `pack` | builds and packs both families once, stamped with the version and `compatibleFrom`, and lists each file's SHA-256 | the packed set differs from §3, or a package lacks its licence, README or repository address |
| `rehearse` | rehearses Acme on Ubuntu and Windows from the files of `pack` (§6.4) | a hash differs or any step fails |
| `publish` | pushes .NET, then npm, waits until all can be downloaded, creates the GitHub Release | a hash differs, a push is refused, or a package is missing after 45 minutes |

**A preview is published without approval. A release waits for a maintainer.** For this the repository has two GitHub
environments:

| | Environment | Tags | Waits for |
|---|---|---|---|
| Preview | `preview` | `v*-*`, such as `v1.5.0-preview.3` | nobody |
| Release | `release` | the others | the approval of a maintainer |

- **Why a preview needs no approval.** The tag is already a deliberate act of a maintainer, the rehearsal stops a build
  that does not work, and no Live company runs a preview (§7.3).
- **A coding agent pushes no tag unasked,** because what is published stays public for good. `AGENTS.md` says so.
- **CI runs on pull requests only.** `main` and `release/*` take nothing but a pull request that passed and was up to
  date with the branch. So the merge commit holds the same files as the pull request tested, and nothing runs again on
  `main`.
- **No stored secret.** Both feeds trust this repository, the workflow file and the environment through GitHub's
  identity token (`id-token: write`) and give the job a short-lived credential. nuget.org's credential lives one hour,
  so the job asks for it just before the first push.
- **Two entries of trust** stand at each feed, one for each environment. Should nuget.org refuse two that differ only in
  the environment, it gets one entry that names none. npm keeps both.
- **`publish` runs no code of the repository:** no checkout, no install, only the packed files.
- **npm** packages are public, with provenance, and refuse publishing by token.
- **The npm tag** is `latest` for the highest release, `next` for a preview, and `release-1.4` for a fix of
  that older minor. npm refuses `v1.4` as a tag, because it reads it as a range of versions.
- **A new npm name.** npm keeps the trust in the settings of a package, so the package must exist first. A maintainer
  sets it up once, by two-factor sign-in:
  1. publishes an otherwise empty `0.0.0` with licence, README and repository;
  2. adds the two trusted publishers, one for each environment;
  3. allows both to publish directly. Without this, npm only stages a package and waits for a person.
- **A failed run is re-run with the same files, never rebuilt.** What is already on a feed is skipped.
- **A version is published** when its GitHub Release exists.

## 6. Working against unpublished platform changes

Somebody who changes the platform for a distribution wants to see the change in that distribution at once,
without publishing anything. In *linked mode* the distribution builds on the platform's sources, and no tracked
file changes in either repository.

### 6.1 The folder decides

Where a clone lies decides how it builds. No tracked file says which of the two ways holds:

| | Linked clone | Any other clone |
|---|---|---|
| Folder | `distributions/<slug>/` inside a platform checkout | anywhere else |
| .NET references | projects of the platform | packages |
| Client imports | sources of the platform | packages |

The folder alone links the .NET projects. The client is linked by one command, run at the root of the platform
checkout. Until it has run, `tellma-client` refuses every command but `upgrade` and `ci-plan` in the clone
(`not-linked`, §6.5).

```bash
pnpm run distro:link nile https://github.com/example/tellma-distro-nile.git
```

The command does four things:

1. Clones into `distributions/nile/` when the folder is absent; the address is needed only then.
2. Installs the platform from its frozen lock file. Installs the clone without the `@tellma/*` packages,
   from a copy of its lock file kept under `.tellma/`. Then links the two (§6.3).
3. Writes `.tellma/linked.slnx`, the projects of both repositories, for an IDE.
4. Installs the `pre-push` hook of the platform checkout (§9).

Run it again after a pull that changes a lock file.

- **A new platform package that is not published yet** needs no feed in a linked clone. The clone's own lock file
  gains it with the first preview that holds it; until then the distribution's CI fails.
- **Times,** on the CI machines: the link command ends within 10 seconds when nothing changed. A saved
  platform `.ts` file is on the page within 5 seconds. A saved C# file runs within 30 seconds of a restart.

**Example —** A developer changes a GL page on a platform branch and links once, then starts the web project in
the clone. When a platform `.ts` file is saved, the browser reloads. A breakpoint stops in platform C#.

### 6.2 .NET in linked mode

The platform's root `Directory.Build.targets` does the work. It sets `TellmaLinked` for every project under
`distributions/`, Acme's included. In such a project each `PackageReference` that §3.1 lists becomes a
`ProjectReference` to its `ProjectFile`, and its `PackageVersion` item is removed.

- **Example:** the reference of `nile` to `Tellma.Core` builds `src/core/Tellma.Core/Tellma.Core.csproj`.
- **Shared pins.** A package that the platform also pins takes the platform's version, so that a platform
  branch may raise one. A pin that only the clone has stays as it is.
- **Build files** that a package would bring, such as those of `Tellma.Core.AspNetCore`, are imported from the
  sources.
- **Lock files stay as they are.** Linked mode points `NuGetLockFilePath` to a file under `obj/` and sets
  `RestoreLockedMode` to `false`.
- **To turn it off** for one command, pass `-p:TellmaLinked=false`. After adding a package,
  `dotnet restore -p:TellmaLinked=false --force-evaluate` refreshes the lock files.

### 6.3 The client in linked mode

pnpm installs the platform and the clone separately, but the application must load one copy of Angular. So the
clone borrows the platform's copy by links, and reads the platform's code as sources:

```mermaid
flowchart TD
  subgraph clone["distributions/nile"]
    A["application of nile"] -->|"imports @angular/core"| CM["node_modules"]
  end
  subgraph platform["platform checkout"]
    S["@tellma/* sources"] -->|"import @angular/core"| PM["node_modules"]
  end
  A -->|"imports @tellma/core"| S
  CM -->|"link"| PM
```

- **Two workspaces, two lock files.** The platform's `pnpm-workspace.yaml` names `distributions/acme` alone,
  so no install writes a private name into the public lock file.
- **One copy of Angular.** In each `node_modules` of the clone, the link command replaces every package that the
  platform's installation also has, together with its launcher in `.bin`, by a link to the platform's copy.
- **The link** is a junction on Windows and a symbolic link on Linux. `verifyDepsBeforeRun: false` keeps pnpm from
  undoing it.
- **Sources by preset.** Of the `@tellma/*` packages, the clone's `node_modules` holds only `core-tools`, as a link.
  A distribution extends its presets `tsconfig.json` and `tsconfig.app.json`.
- **What the presets add.** In a platform checkout they map every `@tellma/*` import to the sources, and list the
  lazily loaded entry points. The published presets do not.
- **Generated assets.** `tellma-client` finds the platform by walking up to the folder that holds `taxonomy.json`,
  and writes the platform's generated assets there before a build.
- **A known limit:** a third-party package that only the distribution has, with Angular as a peer dependency,
  runs on a second copy of Angular. The link command names it; the rehearsal tests it.

### 6.4 The rehearsal

The rehearsal shows that the packages work before anybody publishes them.
`node eng/packaging/rehearse.mjs [folder]` builds a distribution, Acme by default, from packages that no feed
holds:

1. Packs everything as `0.0.0-rehearsal.<n>` into `artifacts/packages`. With `--packages <folder>` it packs
   nothing, checks the hashes of the files there and uses them under their own version, as `release.yml` does.
2. Copies the distribution's tracked files to a temporary folder outside any checkout. To Acme's copy it
   adds the files of `templates/distribution/` and the `@tellma/*` dependencies.
3. Points the copy to the packed files and runs `upgrade --check`, so the template keeps the platform's pins.
4. Restores, builds, runs the unit suites and publishes the web project.
5. Migrates a fresh database, signs in, opens a record and uploads a PDF.

It runs every night, in each release, and on a pull request that touches `build/`, `eng/packaging/`,
`templates/` or a project file or manifest of §3. Its database is new. The way from an older version, with rows in the
tables, is tested by the nightly run of §4.

### 6.5 Refusals

The table lists what the commands refuse, each case with its code and its message. Exit codes: 0 done, 1 wrong use,
2 a step failed, 3 a check found a problem.

| Command | Exit | Code | When | Message |
|---|---|---|---|---|
| `distro:link` | 1 | `clone-missing` | no clone and no address | "distributions/nile does not exist. Give its address: pnpm run distro:link nile [address]" |
| any `tellma-client` but `upgrade` and `ci-plan` | 2 | `not-linked` | clone in a platform checkout where `distro:link` has not run | "This clone is inside a platform checkout and is not linked. In [root], run: pnpm run distro:link nile" |
| `distro:link`, `upgrade --check` | 3 | `targets-file` | the clone has a `Directory.Build.targets` | "Move its content to Directory.Build.props or to the project files; the file hides the platform's." |
| `distro:link` | 3 | `hook-exists` | the checkout has a `pre-push` hook of its own, without the platform's line (§9) | "The clone is linked. Add this line to your pre-push hook: [line]" |
| `upgrade` | 1 | `uncommitted` | uncommitted changes | "Commit or stash your changes first." |
| `upgrade` | 1 | `older` | the target is older | "1.4.0 is older than the current 1.5.0." |
| `upgrade` | 1 | `too-far` | the target's `compatibleFrom` is above the current version (§4) | "1.14.0 is compatible from 1.9.0, and this distribution is at 1.4.2. Upgrade to 1.13.1 first, deploy it, then go on." |
| `upgrade` | 1 | `hotfix-missing` | the target's changelog lacks the note that `platform-hotfix.json` names (§7.6) | "1.5.2 does not hold the fix tax-rounding. Take a version whose changelog names it." |
| `upgrade` | 3 | `build-failed` | the files are updated, and the distribution does not compile or a startup check refuses it (§7.2) | "The files are at 1.7.0. The build reports 4 errors. The breaking notes above say what to do." |
| `upgrade --check` | 3 | `pin-differs` | a shared pin is neither the platform's nor a newer patch | "@angular/core is 22.0.4; the platform has 22.0.5." |
| `ci-plan` | 3 | `unknown-check` | `tellma-ci.json` names a level, a check or a value that does not exist (§7.4) | "tellma-ci.json: there is no check browsers. Did you mean browser?" |
| `migrate` | 2 | `too-far-behind` | a company runs a version below the build's `compatibleFrom` (§4) | "Company 42 is at platform 1.4.2, and 1.14.0 is compatible from 1.9.0. Deploy a version in between first; upgrade names it." |
| `migrate` | 2 | `step-behind` | in a company, the provisioning step that moved the data is not at `StepVersion` (§7.2) | "Company 42 has not run version 2 of the step gl.move-code. Activate it if it is suspended, then run the migrator of 1.14.2 again." |
| `migrate`, `provision` | 2 | `preview-live` | a preview would run on a Live company (§7.3) | "1.5.0-preview.3 is a preview. A live company runs releases only." |
| `migrate` | 2 | `data-loss` | a pending migration can lose data and lacks the attribute (§7.2) | "Platform_2_0_0 drops [table].Code. Change the migration, or accept the loss with [AcceptsDataLoss]." |
| `migrate` | 2 | `insert-only` | a pending migration changes an insert-only table as §7.2 forbids | "Platform_2_0_0 changes gl.Entries, whose rows never change. No attribute lifts this." |
| `migrate` | 2 | `database-code` | a pending migration creates a trigger, view, procedure or function (§7.2) | "AddTrips creates the trigger [name]. Write its logic in C#. No attribute lifts this." |

The workflow of a deployment has refusals of its own (§7.5).

With `--json` a Node command gives its result as data, for a coding assistant. `notes` holds the entries that
`upgrade` prints, and `next` the commands to run:

```json
{ "command": "upgrade", "exit": 3, "notes": [], "next": [],
  "problems": [{ "code": "pin-differs", "key": "@angular/core", "found": "22.0.4", "wanted": "22.0.5",
                 "file": "pnpm-workspace.yaml", "message": "@angular/core is 22.0.4; the platform has 22.0.5." }] }
```

## 7. Upgrading, checking and deploying a distribution

An upgrade is one command and one pull request in the distribution's repository (§7.1, §7.2). The checks of its level
run on the pull request (§7.3, §7.4). Later an operator deploys it (§7.5). An urgent fix has a shorter way (§7.6).

Three things keep an upgrade safe:

- **Notes.** A platform change of the kinds that §7.1 names carries a note for the distributions.
- **Tools.** The compiler, a check or a test catches every breaking change (§7.1).
- **The migrator** refuses a company that is too far behind, and a migration that can lose data (§7.2).

### 7.1 Notes with every change

The author of a change writes its note in the same pull request, as `changelog.d/<short-name>.<type>.md`.

- **When.** A pull request needs a note when it changes the folder of a project listed in §3.1, `client/projects/`
  without `internal/`, `infra/monitoring/`, `build/` or `templates/`. CI refuses it without one; the label
  `no-changelog` lifts this.
- **The types** are `breaking`, `posting`, `feature`, `fix` and `security`.
- **A `breaking` entry** states what changed, what to do and what catches it. A new or stricter test in a suite of
  §8 is `breaking`, because it can fail a correct distribution.
- **A `posting` entry** tells of a change in the entries that a document posts, a corrected figure included. It
  says from which document date the change holds. It names the correction job (spec 0049 §9), or says that the entries
  already posted stay as they are.
- **A `feature` entry for a new optional part** (§3.3) begins with the name of its class, as in
  `Optional: TradePriceListsFeature (trade.price-lists)`. A test fails for an optional part that no entry names.

**At a release,** `changelog.mjs 1.5.0` moves the entries into `CHANGELOG.md`, under a heading with the version and its
`compatibleFrom`. Each entry keeps its short name.

- **It needs no pull request of its own.** It runs in the last pull request before the release, whose merge commit gets
  the tag.
- **A fix that cannot wait** brings its code, its note and the changelog of `1.5.1` in one pull request.

**Something always catches a `breaking` or `posting` change:**

| The change | Caught by |
|---|---|
| A member removed or renamed | the compiler; it first stays at least one minor as `[Obsolete]` or `@deprecated`, naming its successor, until a version that may break (§4) |
| A member added to a base class, with a name that a type of the distribution already has | the compiler and the startup check of §2.1 |
| Same signature, other behaviour | a new analyzer `TELLMA00nn`, or a startup check |
| The entries that a document posts | the stored postings of the distribution (§8); a new rule is a class with its own `InForceFrom` (spec 0049 §3.2) |
| The database tables | the check of migrations (§7.2) |
| The web API, as its callers see it | the snapshots of the distribution (§8) |
| A configuration key renamed or retired | a startup check that names the old and the new key |
| A name stored in rows | a test over the released names, by the rules below |

**Names stored in rows.** Rows keep some names of the code as text, and a rename in the code does not reach them.
So each kind of name has its rule:

- **Kept for good** once a release holds it: the name of an entity, an enum member, a purpose, the name of a
  transaction's shape, its part key, the role of an entry in it (spec 0047 §3) and the key of a correction (spec 0049
  §9). Posted rows are never rewritten. A shape or role that is given up keeps its label (spec 0048 §3.2).
- **A provisioning step** keeps its name for good too: under a new name it would run again. A change of its code
  raises its `Version`, a change of its data gives another `ContentKey` (spec 0037 §U.3).
- **An action** may be renamed, but the history of a record keeps the old name: no provisioning step
  rewrites `core.RecordEvents`. So the module keeps the string `History_<old name>` for good (spec 0039 §7.1).
- **Any other stored name** may change, while a provisioning step rewrites the rows (spec 0014 §4.1). Such names are the
  resource of a right when it is no entity, the action of a right, a member that a stored filter or report names, and a
  setting key. The old form is understood until `compatibleFrom` reaches the version that renamed it (§4).
- **The release that rewrites the rows** comes after one that already understands the coming name, and raises
  `compatibleFrom` to that one. The reason: during the deployment the previous build runs on the rewritten rows, and it
  may be put back.

**The name of an entity** is its schema and its class, such as `gl.JournalVoucher`. Rows of many tables, links, saved
filters and role filters hold it. When the class must have another name in C#, `[EntityName]` keeps the stored one
(spec 0037 §C.4):

```csharp
[Table("JournalVouchers", Schema = "gl"), EntityName("gl.JournalVoucher")]
public class ManualJournal : …
```

**The test over the released names** reads a list of every name that is kept for good. The list gains the new names at
each release, and never loses one.

- **A name that is gone from the code** fails the test. For an entity it says: "gl.JournalVoucher is gone. Put
  [EntityName("gl.JournalVoucher")] on the class that replaces it, or mark the name as retired."
- **An entity that nothing replaces** has its name marked as retired in the list. Old rows still hold that name, so no
  other class may take it: "gl.JournalVoucher is retired. Give the new class another name."
- **A distribution has the same test** for the names that it declares itself (§8).

### 7.2 One command

The target version's own command does the work, in the clone's root:

```bash
pnpm --package=@tellma/core-tools@1.7.0 dlx tellma-client upgrade
```

It does the following, in this order:

1. Sets the platform version in both files and in the three workflow files (§7.3). Aligns every pin, override, patch and
   SDK that `versions.json` also has. A pin that only the distribution has stays as it is.
2. Rewrites the lock files of both families against packages, with `-p:TellmaLinked=false --force-evaluate` for
   .NET.
3. Prints the notes of all versions in between, grouped by type: `breaking`, `posting`, `security`, `feature`, `fix`.
   Within a type the oldest comes first.
4. Lists the optional parts that came in these versions, under "New, not switched on". It leaves out a part whose
   `AddFeature<…>()` stands in the code of the distribution.
5. Compiles the distribution and runs the startup check of added names (§2.1). What fails is the work that is left.
6. Prints `dotnet ef migrations add Platform_1_7_0`, to run once the code compiles. The migration belongs
   to the distribution and holds platform, module and own tables.

In a linked clone it leaves the installed packages alone, skips 5, and ends by asking for `distro:link` again.

Each optional part comes with one sentence and the line to add:

```text
New, not switched on:
  trade.price-lists   Sales prices for a time, for one customer or for all.
                      .AddFeature<TradePriceListsFeature>()
```

**How far one upgrade goes** follows from `compatibleFrom` (§4). It is asked twice:

- **`upgrade` asks early,** about the version in the distribution's files. To name the version to stop at, it reads the
  changelog, whose headings hold the `compatibleFrom` of every release.
- **`migrate` asks with effect,** about the version that each company runs. The two can differ: a repository may have
  merged the upgrades to 1.9.0 and to 1.14.0, while production is still at 1.4.2.
- **`--any` lifts the rule:** for `upgrade` where no database is in production, for `migrate` in a Sandbox
  company, never in a Live one.

**What `migrate` keeps and asks:**

- **The version of a company.** When `migrate` succeeds in a company, it writes its platform version to the company's
  `dbo.__TellmaSchema`, even when no table changed. A company that is ahead of the build, as after the previous build
  was put back, keeps its row (spec 0037 §U.2).
- **A company created since the upgrade** is the only one that stays closed when the previous build is put back. It
  opens with the next deployment.
- **A company far behind,** one that was frozen or restored from an old backup, is brought up by the migrators of
  versions in between: each time the highest version that may follow. So a distribution keeps its builds (§7.5).
- **A view of a module,** such as `gl.LedgerLines`, is replaced during the deployment, and the previous build runs on
  the new one. So a column is added to a view in one release. It is removed in a later one, when `compatibleFrom` names
  a release that does not read it (spec 0037 §D.3).
- **All or none.** `migrate` asks all its questions, for every company that it would migrate, before the first change.
  One refusal stops the run for all of them. With `--tenant`, it asks about and migrates the named companies alone.

The picture shows the questions, of two kinds:

- **About the companies,** outside Development only. Is one too far behind? Has one not run the provisioning step that
  moved its data? Would a Live one get a preview (§7.3)? For a Sandbox company, `--any` lifts the first two.
- **About the migrations,** in every run, Development included. Does the check described below refuse a pending one?

```mermaid
flowchart TD
  A["migrate"] --> O{{"Outside Development?"}}
  O -->|"yes"| B{{"A company too far behind,<br/>or without the provisioning<br/>step that moved its data?"}}
  O -->|"no"| D{{"A migration that<br/>the check refuses?"}}
  B -->|"no"| C{{"A preview, and a<br/>Live company?"}}
  C -->|"no"| D
  D -->|"no"| E["Migrates the companies"]
  B -->|"yes"| X["Refused, nothing changes"]
  C -->|"yes"| X
  D -->|"yes"| X
```

**Data that a platform change moves** is copied by a versioned provisioning step of the module (spec 0011 §6.2),
never by hand in a distribution's migration. The note of the later drop names that step. The step stays in the code as
long as the old column is there, so that neither a jump nor a suspended company leaves it out.

**Example —** The column `Code` gives way to `Number`, over four versions:

| Version | Reads | Writes | Does also | `compatibleFrom` |
|---|---|---|---|---|
| 1.4.0 | `Code` | both | adds `Number`; version 1 of the provisioning step `gl.move-code` copies the values | 1.2.0 (this release does not raise it) |
| 1.9.0 | `Number` | both | raises the provisioning step to version 2, which copies again the rows that an older build wrote during the deployment of 1.4.0 | 1.4.0 |
| 1.14.0 | `Number` | `Number` | makes `Code` nullable and takes it out of every key, index and check, so that a row without it can be saved | 1.9.0 |
| 2.0.0 | `Number` | `Number` | drops `Code`; this is a breaking change, so it waits for the next major (§4) | 1.14.0 |

- **Putting a build back** loses nothing. When 1.4.2 is put back after 1.9.0, it finds every `Code`, because 1.9.0 wrote
  both columns.
- **The versions lie at least 90 days apart** (§4), so the rename takes nine months or more.

**No silent loss of data.** The check of migrations refuses a migration that drops a table or a column, shortens
a text, lowers a precision or scale, narrows a type or runs raw SQL. An attribute on its class lifts the
refusal, here for the drop of `Code`:

```csharp
// Tellma.Core.Migrator
[AcceptsDataLoss("Code moved to Number", Step = "gl.move-code", StepVersion = 2)]
public partial class Platform_2_0_0 : Migration { … }
```

- **With `Step`,** `migrate` refuses an existing company where that step has not reached `StepVersion`, such as one
  that was suspended.
- **An `UPDATE`** that fills a column added by the same migration needs no attribute.
- **On an insert-only table nothing lifts the refusal** (spec 0037 Part A), and a rename is refused too. A column
  of such a table is never replaced, only joined by a new one.
- **The check runs twice:** in the migration suite (§8), and again in `migrate` on the pending migrations. A skipped
  test therefore leaves the ledger protected.

**No customization stops a later migration.** Four measures see to it that what a distribution adds to the tables, and
the rows that it has, do not stand in the way of a platform change:

- **No code in the database.** The check of migrations refuses a migration that creates a trigger, a view, a procedure
  or a function, and no attribute lifts this. Such logic is written in C#. The views of a module are no exception,
  because the migrator makes them itself (spec 0037 Part D).
- **A distribution's `[Check]` names only columns that the distribution declares.** SQL Server refuses another type for
  a column that a check names. So a rule about a column of the platform is a validator in C#. Startup refuses such a
  check: "NileCenter: the check Region names Code, a column of the platform. Write the rule as a validator."
- **The platform mostly adds:** new tables, and new columns that are nullable or have a default. A unique index, a
  check or NOT NULL on a table that has rows takes two versions. The first enforces the rule in the code and cleans the
  rows by a provisioning step. The second adds the constraint, with a `breaking` note and a `compatibleFrom` not below
  the first.
- **Every night a filled Acme is upgraded** from the oldest compatible version (§4), so a migration that fails on rows
  shows before the release.

### 7.3 CI of a distribution, and previews

CI builds the distribution as it will be deployed: on packages only, except while an urgent fix is in force (§7.6).

**The workflows live in the platform.** A distribution has three short files that call them, so an improvement reaches
every distribution with its next upgrade:

| File of the distribution | Calls | Runs |
|---|---|---|
| `ci.yml` | `distribution-ci.yml` | on every pull request; on `main` only when somebody starts it |
| `nightly.yml` | `distribution-nightly.yml` | every night |
| `deploy.yml` | `distribution-deploy.yml` (§7.5) | when an operator starts it; at the level `demo` after every merge |

```yaml
# ci.yml
on: { pull_request: {}, workflow_dispatch: {} }
jobs:
  checks:
    uses: tellma-ltd/tellma-platform/.github/workflows/distribution-ci.yml@v1.7.0
    with: { root: . } # the distribution root (§2.2)
```

- **The tag** is that of the platform version in use. The upgrade command raises it.
- **Restore** runs with `dotnet restore --locked-mode` and `pnpm install --frozen-lockfile`, and needs no credential for
  a feed.
- **The pins** are compared with `tellma-client upgrade --check`: every shared pin, override and patch equals the
  platform's or is a newer patch version.
- **Dependabot** ignores `Tellma.*` and `@tellma/*`. They move together, by the upgrade command.

**Previews** serve development, CI and companies of category Sandbox. A pull request that needs an unpublished
platform change waits for one. Outside Development, a company of category Live never runs a preview, nor a build from
sources with the version `0.0.0-dev`. The platform promises nothing about the way from one preview to the next.

### 7.4 Levels of checks

More checks find more faults, but they cost time and CI minutes. What is right for a system that fifty people work on is
too much for one that is still taking shape. So each distribution chooses a level, in `tellma-ci.json` at its
distribution root:

```json
{ "level": "fast", "exceptions": { "integration": "block", "browser": "off" } }
```

| Level | Meant for |
|---|---|
| `demo` | a trial with Sandbox companies only |
| `fast` | a system in its first months, with many changes a week |
| `standard` | a stable system in daily use |
| `strict` | a system where a fault costs more than a delay |

**What each check does at each level.** *block* means that it runs on every pull request, and that a commit without a
green one is not deployed. *nightly* and *weekly* mean that it runs at night, or in the night to Sunday.

| Check | Runs | `demo` | `fast` | `standard` | `strict` |
|---|---|---|---|---|---|
| `build` | locked restore, comparison of the pins, compiling of both hosts and the client | block | block | block | block |
| `composition` | the suites `Composition` and `Configuration` (§8) | block | block | block | block |
| `migrations` | the suite `Migrations` | block | block | block | block |
| `postings` | the stored postings | nightly | block | block | block |
| `unit` | the other suites without a database, and the distribution's own unit tests | off | block | block | block |
| `documents` | one short life of every document type (§8) | off | block | block | block |
| `style` | format and lint | off | nightly | block | block |
| `integration` | the distribution's own integration tests | off | nightly | block | block |
| `browser` | the browser suite | off | nightly | block | block |
| `documents-deep` | the deep tests of every document type (§8) | off | weekly | weekly | nightly |
| `windows` | `build` and `unit` on Windows; everything else runs on Ubuntu | off | off | nightly | block |
| `audit` | known vulnerabilities in packages | nightly | nightly | nightly | block |
| **A pull request takes** | the target | 5 min | 10 min | 20 min | 30 min |

| Deployment | `demo` | `fast` | `standard` | `strict` |
|---|---|---|---|---|
| Starts | after every merge | by an operator | by an operator | by an operator |
| `copy-first`: the staging copy is migrated before the live companies | off | off | block | block |
| `nightly-green`: the last run of every nightly and weekly check was green | off | off | off | block |
| `second-person`: whoever starts it did not write the commit | off | off | off | block |

In this second table *block* means that a deployment does not go on unless the line holds.

**How the file works**

- **`exceptions`** gives single checks another value, stricter or looser. A distribution without the file has the level
  `standard`.
- **Three checks cannot be lowered:** `build`, `composition` and `migrations`. Where a company is Live, neither can
  `postings`, and the level is not `demo`. The deployment makes sure of both, because only it sees the companies.
- **CI reads the file from `main`,** not from the pull request. So nobody loosens the checks that judge their own
  change.
- **`tellma-client ci-plan`** is the first job. It prints what runs and what does not, and the other jobs follow it. The
  table ships with `@tellma/core-tools`, so a check that a later version adds has its value in every distribution.

**At night**

- **A scheduled check is skipped** when nothing was merged since its last green run. `audit` always runs, because a
  vulnerability becomes known without any change here.
- **A red night** opens one issue for each red check, with a link to the run, and the next green run closes it. At
  `strict` it also stops the next deployment. At the other levels a deployment prints it as a warning.

**What a private repository cannot do.** On GitHub's Free plan it has a limited number of CI minutes a month, so the
table keeps the pull request cheap. And there GitHub cannot demand a green check before a merge. So the deployment looks
for the green checks itself, and refuses a commit without them (§7.5). A red pull request can be merged, but it cannot
go live.

### 7.5 Deployment

`distribution-deploy.yml` brings a commit of `main` into production. The `deploy.yml` of the distribution hands it the
names of its resources, and adds steps of its own where it has any. An operator starts it at the time that suits the
company.

1. **Conditions.** The refusals in the table below are asked first.
2. **Build.** Both hosts are built once. Their version is the distribution's own `<Version>` with the number of the run
   in the last place, such as `1.0.57`. So it rises with each deployment, and open browsers are asked to reload.
3. **The copy first,** with `copy-first`: `migrate` runs on the staging copy. When it fails, the run ends and no live
   company was touched.
4. **Migrate.** `migrate` runs for all companies, with all its questions (§7.2).
5. **Warm the staging slot.** The new build starts there, until `/health/ready` answers 200.
6. **Swap.** The new build is live.
7. **Record.** The commit gets the tag `nile/1.0.57` and a GitHub Release. It names who started the run, when, the level
   and its exceptions, and the platform version before and after. It keeps both hosts as they were built.

| Code | Refused when | Message |
|---|---|---|
| `not-operator` | the person who starts it is no operator | "You are not an operator of nile." |
| `not-on-main` | the commit is not on `main` | "Merge the commit into main first." |
| `not-green` | these files have no run in which every check marked *block* (§7.4) was green | "No green run has tested these files. Start ci.yml on main, then deploy again." |
| `level-too-low` | a company is Live, and the level is `demo` or an exception lowers `postings` | For the level: "Company 1 is Live. Set the level in tellma-ci.json to fast or higher." For the exception: "Company 1 is Live. Remove the exception for postings from tellma-ci.json." |
| `night-red` | with `nightly-green`, the last run of a scheduled check was red | "The check browser was red last night: [link]" |
| `same-person` | with `second-person`, the starter wrote the commit | "You wrote this commit. Another operator has to start it." |

- **Operators** stand in the variable `TELLMA_OPERATORS` in the settings of the repository, which only its
  administrators change. At `demo` the start after a merge needs none.
- **Which run counts for `not-green`.** The run of a pull request tests the files as they will be after the merge. When
  the commit on `main` holds exactly these files, that run counts, and nothing has to run again. After two pull requests
  were merged side by side, no run fits, and an operator starts `ci.yml` on `main`.
- **No stored secret.** Azure trusts the runs of this repository on the branch `main`, through GitHub's identity token.
- **One at a time.** A second run waits for the first.
- **Going back** is a second swap, and takes about 3 minutes in all. The previous build still lies in the slot and runs
  on the new tables (§4). What users saved in between stays. Entries that were posted wrongly are corrected by the job
  of spec 0049 §9.

### 7.6 The emergency route

A fault in the platform's code normally takes a pull request, a release, an upgrade and a deployment, which is a matter
of hours. When a fault stops people's work, this route brings the fix live about 10 minutes after the push.

**First question: did the fault come with the last deployment?** Then swap back (§7.5). This beats any fix.

**A fault in the distribution's own code** needs nothing more than the commit with the fix.

**A fault in the platform's code** is fixed on a platform branch that starts at the tag in production, such as `v1.5.1`.
It does not start at `main`, which may hold changes that are not released. The fix has its note, such as
`changelog.d/tax-rounding.fix.md`. Then `platform-hotfix.json`, at the repository root of the distribution, names the
pushed commit:

```json
{ "base": "1.5.1", "commit": "3f9c2ab41d…", "note": "tax-rounding", "reason": "Invoices in USD cannot be closed" }
```

- **While the file is there,** CI and every deployment build the distribution on the platform's sources at that commit,
  in linked mode (§6).
- **The version** of the platform is then the patch after `base`, with the number of the run: `1.5.2-hotfix.57`. It lies
  above `1.5.1` and below `1.5.2`. `migrate` accepts it in a Live company, and takes `compatibleFrom` from the sources.
- **The platform's repository is public.** So branch, commit and note do not say which customer needs the fix.

**Starting it.** The commit of the distribution is merged to `main` without waiting for its checks. An operator starts
`deploy.yml` with the switch `emergency` and a reason. Nobody else has to approve. It is the same workflow, so the
version number goes on rising. These are the targets:

| Step | Minutes |
|---|---:|
| Push and start | 1 |
| Check out both repositories, install | 1 |
| Build both hosts and the client from sources | 5 |
| `migrate`, when no table changes | 0.5 |
| Upload to the staging slot and warm it | 1.5 |
| Swap | 1 |
| **From push to live** | **10** |

| Never skipped | Skipped, and run right after the swap |
|---|---|
| compiling | the checks of the level (§7.4) |
| the startup check of the new build | packing, rehearsal and publishing of the platform |
| `migrate`, with all its refusals (§7.2) | the staging copy |
| the record: who, when, why, which commits | |

- **`migrate` always runs,** also when no table changes, because a fix may change the data that provisioning steps
  write. When there is nothing to do, it ends within seconds.
- **The refusals** `not-operator`, `not-on-main` and `level-too-low` of §7.5 hold here too. The others do not.
- **A check that is red afterwards** opens an issue and alerts the operator.

**Back to the normal route.** A hotfix is in force until a release holds the fix:

1. The fix goes into `main` of the platform by a pull request, and is published as `1.5.2`.
2. The distribution upgrades to `1.5.2`. The upgrade command removes `platform-hotfix.json` when the changelog of the
   target names the note `tax-rounding`. Otherwise it refuses (`hotfix-missing`), so no release loses the fix.
3. Until then the nightly run opens an issue when the file is older than 7 days.

Once a quarter the route is practiced on Acme, and its times are written down.

## 8. The test kit

The platform's own tests do not see what a distribution composes, migrates and posts. The test kit brings
ready suites for that. Beside `Tellma.Core.Testing` and the npm testing packages (§3), a distribution gets:

- `Tellma.Testing.Support`: a SQL Server for the run, in a container on Linux, LocalDB on Windows, or the one at
  the address in `TELLMA_TEST_SQL`.
- `Tellma.Identity.TestSupport`: the sign-in flow over HTTP.
- `Tellma.Testing.Distribution`: the suites and the fixture below, and the conformance tests for document types that
  derive from those of a module. Each arrives with the spec of its base (spec 0049 §13 and specs 0050 to 0055).

**The suites.** The distribution names itself once, in a record, and derives a class from each suite:

```csharp
// Tellma.Distro.Nile.Web.Tests
public sealed record Nile() : DistributionUnderTest(
    NileComposition.Slug, NileComposition.Compose, NileWebComposition.Compose,
    typeof(NileWebHostMarker), typeof(NileDesignTimeFactory));

// Both hosts build one model; startup checks, those of §2.1 included, and endpoint audit pass;
// the web output holds no migrator.
public sealed class Composition : CompositionSuite<Nile>;
// No model change without a migration; the collation; the check of §7.2 on every migration.
public sealed class Migrations : MigrationSuite<Nile>;
// No secret in a tracked configuration file; no project or package.json that could be published.
public sealed class Configuration : ConfigurationSuite<Nile>;
// The snapshots contracts.json and web.json; TELLMA_UPDATE_GOLDENS=1 rewrites them.
public sealed class Wire : WireSuite<Nile>;
// Every text key exists, is used and is translated.
public sealed class Strings : StringsSuite<Nile>;
// No released name is gone or used again (§7.1); the list is the snapshot names.json.
public sealed class Names : NamesSuite<Nile>;

// Tellma.Distro.Nile.IntegrationTests, with the same record
public sealed class Postings : PostingSuite<Nile>;                                      // spec 0049 §13
public sealed class TankerTripTests : DocumentConformanceTests<TankerTrip> { … }        // spec 0041 §12.4
```

- **Where they look.** A suite walks up from the test's output folder to the nearest folder that holds `src/` and
  `test/`, and finds the projects there by slug. So it reads the clone, never the platform around it.
- **Snapshots** lie in `Snapshots/` of the test project. `contracts.json` maps every projected route to its
  fingerprint, and lists the long and the idempotent routes (spec 0016 §3.10). `web.json` is the OpenAPI document
  (spec 0016 §12.1).
- **`names.json`** holds the names of §7.1 that the distribution declares itself. `TELLMA_UPDATE_GOLDENS=1` adds the new
  names, and never takes one out. Before the first Live company, names may change freely: delete the file, and it is
  written afresh.
- **`PostingSuite`** saves and closes the document of each file `Postings/*.json`, and compares its entries with
  those that the file expects. Spec 0049 §13 gives the format.
- **Escape hatch.** Every test method is `virtual`, except the check of §7.2. A distribution overrides one with
  `Skip` and a reason.

**Documents are tested in two layers.** A distribution may have dozens of document types, and every test for each of
them would take many minutes on a pull request. What all types share is proven once, in the platform's CI on Acme. So
a distribution proves on a pull request only what differs from type to type:

| Layer | Check of §7.4 | What it does for every document type |
|---|---|---|
| **Short life** | `documents`, on every pull request | One document goes through its whole life once (spec 0041 §12.4). Its page opens once to view, once to edit and once as a new document (spec 0042 §14). |
| **Deep** | `documents-deep`, weekly, and nightly at `strict` | All other rules of documents and of their pages hold for this type too. |

- **On the server** one test class for each type holds both layers, and a trait with the name of the check tells them
  apart. The class derives from `DocumentConformanceTests<T>` (spec 0041 §12.4) or from the class of its base type,
  such as `PostingDocumentConformanceTests<T>` (spec 0049 §13). A test fails for a type without such a class.
- **On the client** `tmDocumentPageMounts` is the short layer and `tmDocumentPageSuite` the deep one. Both walk all
  types, so none needs a test file of its own (spec 0042 §14).
- **Whoever changes a type** runs its deep tests on their own machine, for that type alone.
- **A check or a hook that the distribution writes** has its own test among the distribution's tests.

**The fixture** is for integration tests. It gives them a running web host and a company to work in:

```csharp
public sealed class DeploymentFixture<T> : IAsyncLifetime, IStackConformanceHarness
    where T : DistributionUnderTest, new()
{
    public int TenantId { get; }                                              // a company, its provisioning steps run
    public Task<int> ProvisionAsync(string name);                             // one more company
    public Task<HttpClient> SignInAsync(string email, int? tenantId = null);  // session and CSRF header set
    public CapturingEmailSender Emails { get; }
    public IServiceProvider Services { get; }                                 // of the web host
}
```

- **Its company.** As a class fixture, it gives each test class a company of its own, `TenantId`. As an assembly
  fixture, it gives all of them the same one, which the short lives of the document types share.
- **Its environments.** It migrates in Development and runs the web host in process in the environment `Testing`, with
  test values for what a deployment must supply. So the check of spec 0037 §A.3, which Development skips, runs in every
  distribution's tests.
- **The web host holds the application's rights, never the owner's.** The fixture creates a SQL login with a random
  password and names it to the migrator as `Tellma:Sql:ApplicationPrincipal`.
- **On LocalDB,** which has no SQL logins, each connection of the host switches user as in spec 0037 §A.5.
- **The conformance tests** (spec 0015 §18.3) take the fixture as their harness. It seeds their callers, opens their
  scopes and counts the round trips, in the company `TenantId`.

**`UseDevelopmentTools(string? migratorProject = null)`**, in `Tellma.Core.AspNetCore`, is called in the web
composition. In Development only, it gives the host the mail drop folder and the local provisioning trigger. The
trigger runs `../<web project without .Web>.Migrator` unless the argument names another project.

**`tellma-client e2e-host`** brings up database, migration, client build and web host for the browser suite:

| Option | Default |
|---|---|
| `--port <n>` | `<SLUG>_WEB_E2E` in `.dev-ports.local`, else a free port |
| `--sql localdb\|container\|<address>` | the server that `Tellma.Testing.Support` would take |
| `--configuration <name>` | `Debug` |
| `--webroot <folder>`, an app already built | none: it builds the client |
| `--tenant <id>=<name>`, repeatable: one more company | the seed companies alone |
| `--out <folder>`, for log, files and mail | `.artifacts/host` in the browser suite's project |

- When `/health/ready` answers 200 it prints one line,
  `{"ready":true,"origin":"https://localhost:7121","mail":"<folder>"}`.
- It ends with the process that started it, and its container with it. On a server that outlives the run, its
  databases stay for the next one.

Acme runs on the same suites, fixture and tools.

## 9. Supply chain and the public repository

This section guards two directions. Outside packages must not bring harmful code in, and private facts of a
distribution must not get out into the public repository.

**What comes in:**

- npm install scripts run only for the packages in `allowBuilds`.
- A package version younger than one day is refused. `@tellma/*` is excepted, so that a platform fix can be taken at
  once.
- Known vulnerabilities, transitive ones included, fail the platform's .NET restore; `pnpm audit --prod` runs nightly.
  In a distribution the check `audit` looks for both (§7.4).
- Actions in `release.yml` and in the three shared workflows are pinned by commit. A distribution names these workflows
  by the platform's tag, which nobody can move (§5).

**What must not get out:**

| Never public | Guard |
|---|---|
| A customer's name, chart, rates, limits, prices, reports or legal readings, in a file, commit message, branch name or pull request | the hook below; review |
| The folder or slug of a private distribution | `.gitignore` ignores `distributions/*` except `acme`; CI compares the tracked folders with `taxonomy.json` |
| A package made of a private distribution's code | `IsPackable` and `"private"` in the template (§2); `ConfigurationSuite` |
| Personal data | review; Acme's people are invented |
| A password, key or token | GitHub secret scanning with push protection |

**The hook** runs before each push from a platform checkout. It searches the new commits for private words: file
contents, file paths, messages, and the names of branches and tags. A hit stops the push and names the commit
and the place.

- **The words** are the slug of each linked distribution and the lines of its `private-words.txt`, which stays in
  the private repository.
- **Where it finds them.** `distro:link` stores the file's path in the git configuration that all worktrees of the
  checkout share. A stored file that cannot be read stops the push.
- **A match** ignores case. It is bounded by anything that is not a letter, of any script, or by a change of case.
  So `nile` is found in `NileComposition` and `NILE_WEB`, not in `juvenile`.
- **A space** in a word also matches a hyphen, an underscore or nothing: `gulf paper` is found in `gulf-paper`
  and `GulfPaper`.
- **An existing `pre-push` hook** is left alone. `distro:link` links the clone all the same, prints the line to add,
  and exits 3 until the hook has it.
- **Its limit:** a platform checkout that never linked a distribution has no words. Review alone guards such a
  checkout, and the text typed on GitHub.

## 10. Testing

The unit tests check each tool and suite on its own. The nightly run plays the whole loop of a distribution, from
the link to an upgrade.

**Unit** (every pull request, Windows and Linux):

- Each project under `src/` is in the list of §3.1, or excluded by name with a reason.
- **What `pack.mjs` makes** has exact ranges in both families, and `repository` in every manifest. It has no
  `catalog:` and no `paths`, and every file of `exports` is present.
- **Linked mode in Acme's projects,** as MSBuild evaluates them: only `Tellma.*` packages become projects, and
  `-p:TellmaLinked=false` undoes it.
- **Tags:** `verify` accepts a tag that meets its conditions in §5, and refuses one for each condition that is not met.
  `v1.5.0-preview.1` gets the environment `preview`, and `v1.5.0` gets `release`. The npm tag of `1.4.9`, published
  after `1.5.0`, is `release-1.4`.
- **`compatible-from.txt`:** `verify` refuses a number that is lower than in the release before, and one that was never
  released. For `1.9.0` it refuses a number raised to a version of 89 days, and accepts one of 90 days. Both packed
  families hold the number.
- **The reminder:** a migration of Acme that drops a column fails. It passes when the file changes too, and with the
  comment of §4.
- **Added names:** startup refuses a property, a list, a `[RequestOnly]` value, a navigation and an action without
  `Distro` on a class of the platform. It accepts an override, a member that `RequiresShape` asks for, and any name on a
  table of the distribution's own. An index that Nile's class declares has `Distro` after the table in its name.
- **Hidden members:** startup refuses a member of a distribution's document type that has the name of one in
  `DocumentEntity`, with and without `new`.
- **Optional parts:** without its line, a part leaves no entity, right, route, menu entry, report or job. Trade composes
  with none of its parts, with each one alone, and with all. A pair that excludes each other is refused, whichever side
  declares it.
- **`upgrade`** takes a fixture from 1.4.2 to 1.7.0, linked and not linked, and to `1.7.0-preview.1` without `--any`.
  A fixture that uses an obsolete member still builds.
- **What `upgrade` prints:** the notes of all versions in between, `breaking` first. A new optional part is listed with
  its line, and is not listed when the code has that line.
- **Refusals:** one case for each row of the tables in §6.5 and §7.5, and two for `level-too-low`, one for each cause.
- **`ci-plan`** gives the table of §7.4 for each level. An exception changes one check, and cannot lower `build`. A file
  in the pull request changes nothing. Without a file the level is `standard`.
- **The check of migrations:** a dropped, shortened and narrowed column, and raw SQL, each with and without the
  attribute. A trigger, a view, a procedure and a function fail with the attribute too.
- **The check on an insert-only table:** a drop, a rename, an `UPDATE` and a `DELETE` fail with the attribute too. An
  `UPDATE` that fills a new column passes.
- **When no suite ran,** `migrate` itself refuses the same migrations, those on an insert-only table included. It does
  so in Development too.
- **The hook** finds `nile` in a file, a path, a message, a branch and a tag, and inside `NileComposition` and
  `NILE_WEB`, but not in `juvenile`. It finds an Arabic word, and it works for a push from a second worktree. A
  stored list that is gone stops the push.
- With an untracked `distributions/nile`, the platform's own suites pass.
- **Stored names:** the test fails when a released entity, enum member, purpose, shape, part key, role, correction or
  provisioning step has another name. It fails too when an action of a tracked class was renamed and has no string
  `History_<old name>`.
- **Names of entities:** a renamed class fails with the message of §7.1, and passes with `[EntityName]`. A new class
  that takes a retired name fails. `NamesSuite` does the same in a distribution, for its own names.
- **Alert queries:** every one starts with the lines of §2. The test fails when a released query or line has another
  name.
- Each suite reads the clone, linked or on its own. A stored posting with one changed amount fails. So does a document
  type without a test class.

**Integration** (nightly, Ubuntu and Windows): the rehearsal of Acme, the nightly run of §4 (on Ubuntu alone), and an
invented distribution that is linked from a local repository, migrated, started and signed in to:

- It references a package that no feed holds, and pins a shared package one patch behind the platform; it links
  and builds. Its ports are those of its own `.dev-ports.local`, not of the platform's.
- The times of §6.1 hold. The build holds one `@angular/core`.
- After the test undoes its edits, `git status --porcelain` is empty in both repositories.
- A file changed after `pack` fails `rehearse`.
- **Two companies** are at 1.4.2 and at 1.13.1. `migrate` of 1.14.0, which is compatible from 1.9.0, exits 2 and changes
  neither.
- **A jump over several versions:** a company goes from 1.4.2 to 1.9.0 in one run. The build of 1.4.2 works on it during
  the run and after it was put back.
- A Sandbox company takes a preview and, with `--any`, a build that it is too far behind. A Live company refuses both,
  even with `--any`.
- An upgrade that changes no table still moves the platform version of the company.
- **A column is renamed over four versions,** in a fixture module, as in the example of §7.2. The rows are the same
  after each version, even when the previous build writes in between, or is put back and then replaced again.
- **A column of a view** of that module is added in one version, not read any more in the next, and removed in the
  third. After each migration the previous build still reads the view.
- **The drop of that column** is refused when the provisioning step has not run in one of two companies, and neither
  company changes.
- **The emergency route:** with a `platform-hotfix.json` the distribution builds from the sources of that commit, as
  `1.5.2-hotfix.1`. A Live company at 1.5.1 accepts the build, and a provisioning step that the fix changed runs. A
  build that fails its startup check is not swapped in.
- An `UPDATE` of an insert-only table from the web host of `DeploymentFixture` is refused, in a container and on
  LocalDB.

## 11. Definition of done

- **First step:** the linked loop of §6.1 meets its times on Windows and Linux before the rest is built.
- **Projects:** the pieces of §1 exist, with READMEs. The helpers of §8 are packed, and Acme's copies of them are
  removed. Acme uses `PackageReference`, the presets and the build files of `Tellma.Core.AspNetCore`.
- **Existing code:**
  - the message that names the migrator command gives a path inside its own repository;
  - the test in `TaxonomyTests` that every distribution folder is registered reads only the folders that git tracks;
  - `RepositoryRoot` looks for `src/` and `test/` in place of the platform's solution file;
  - the SQL fixture takes LocalDB on Windows when no address is given;
  - each alert query starts with the `let` lines of §2, and reads its limits and its window from them;
  - the members that Acme adds to classes of the platform start with `Distro`.
- **First publication:** `0.1.0-preview.1`. A clone outside any checkout then builds and starts from the public
  feeds.
- **CI:** the workflow, the two environments, rehearsal, checks and tag rule of §5, §6.4, §7.1 and §9 are in place.
- **Distributions:** the three shared workflows run for an invented distribution in a private repository, at the levels
  `fast` and `standard`. It was deployed once by the normal and once by the emergency route, and the times of both are
  written down.
- **Docs:** ARCHITECTURE.md and CONTRIBUTING.md describe one version, linked mode, the upgrade and the levels.
  CONTRIBUTING.md says that `release/*`, like `main`, takes only a tested pull request. AGENTS.md holds the rule on tags
  (§5).
- **Not in scope of done:** the Non-goals.

## Decisions record

1. **Public feeds** — the source is public, and no machine needs a credential to build (§5).
2. **Linked sources, not a local feed** — a change shows in seconds, without packing every library (§6).
3. **Two pnpm workspaces with shared links** — a single workspace would write the private project into the public
   lock file. Two workspaces without links would load Angular twice (§6.3).
4. **One number for how far an upgrade may go** — what has to work is the build in use on the tables of the new one. One
   tested number says this exactly. Stops at fixed versions would hold up distributions where nothing changed (§4).
5. **The migrator checks that number and guards the ledger** — it alone knows which version is live, and no
   distribution can leave it out (§7.2).
6. **The name of an entity never changes** — it stands in rows that nobody may rewrite, in links and in files outside
   the database. One attribute on the class is simpler than readers that know two names (§7.1).
7. **One fixed prefix for added members** — a class of the platform has one extension per distribution, so a prefix per
   customer would add nothing. With a fixed one, the platform can keep clear of it (§2.1).
8. **Optional parts are features, not settings or packages** — what is not composed has no table, right or page. The
   mechanism exists, and a package for each part would only add to what is published (§3.3).
9. **Shared workflows with four levels** — a copied workflow would differ in every repository after a year. Levels keep
   the choice to one word, and exceptions cover the odd need (§7.4).
10. **An emergency build comes from sources** — it needs no feed and no packing, and linked mode is in use every day
    (§7.6).

## Review flags

- **A clone nested in the checkout** (§6.1), or two folders side by side. The spec chooses the nested clone, because
  MSBuild then needs no configuration. The first step of §11 is the trial of that choice.
- **The 90 days** of §4 are a choice. With fewer, the platform gets rid of an old column sooner, but a distribution that
  upgrades seldom has to stop on the way more often.
