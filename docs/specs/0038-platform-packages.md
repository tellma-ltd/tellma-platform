# Spec: Platform Packages

- **Author:** Ahmad Akra
- **Date:** 29 December 2026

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
repositories at once, how a distribution upgrades, which tests it receives, and what must never reach the
public repository. Related:

- spec 0011 §1.2, the four projects of a distribution; spec 0011 §6, the migrator and its steps;
- spec 0024 §2.6, the `tellma-client` commands;
- spec 0037 Part U, what the migrator and `tellma-client` gain for a distribution in its own repository.

## Goals / Non-goals

**Goals**

- One version for every package, set by one tag, published with no stored secret.
- One command, on Windows and Linux, builds a distribution on platform sources and leaves
  `git status` clean in both repositories. A saved platform change is on the page within 5 seconds.
- One command upgrades a distribution. A tool catches every breaking change, and no upgrade changes a posted
  row.

**Non-goals**

- **Deploying a distribution** — its hosts and resources belong to its own repository.
- **A `dotnet new` template** — a distribution starts from the files of §2 and Acme's projects.

## 1. Placement and vocabulary

| Piece | Location |
|---|---|
| List of .NET packages | `build/Tellma.Packages.props` |
| `pack.mjs`, `rehearse.mjs`, `changelog.mjs` | `eng/packaging/` (Node 24, no npm dependency) |
| Link command | `eng/distributions/link.mjs`, root script `distro:link` |
| Commands `upgrade` and `e2e-host` | `tellma-client`, in `@tellma/core-tools` |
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
- *Step* — the distance that one upgrade may cover, from one minor version to the next (§4). A *provisioning step* is
  something else: code that the migrator runs in a company to fill its data (spec 0011 §6.2).
- *Company* — a tenant, with its own database. Its category is *Live* or *Sandbox* (spec 0011 §7.1).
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
- `nuget.config`: nuget.org as the only source.
- `global.json`: the pinned MSBuild SDK, and the .NET SDK with `rollForward: disable`. Another SDK would change
  implicit packages, and so the lock files.
- `pnpm-workspace.yaml`: catalog, overrides, `allowBuilds`, and `patchedDependencies` with the platform's `patches/`.
  Also `verifyDepsBeforeRun: false` (§6.3) and `minimumReleaseAgeExclude: ['@tellma/*']` (§9).
- `.editorconfig`: the platform's rules with a proprietary file header. The template has no open-source licence.
- `.gitignore` with `.tellma/` and `.dev-ports.local`, `.gitattributes`, `ci.yml` (§7.3) and
  `private-words.txt` (§9).
- Every `package.json` is `"private": true`.

**One file must be absent: `Directory.Build.targets`.** MSBuild takes the nearest file of that name in the folders
above a project. A distribution without one finds such a file only inside a platform checkout. That file is the
platform's own, and it turns linked mode on (§6.2).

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
| Core | `Tellma.Core`, and `Tellma.Core.` + `Abstractions`, `Queryex`, `EntityFrameworkCore`, `EntityFrameworkCore.Design`, `AspNetCore`, `Mcp`, `Migrator`, `Email`, `Webhooks`, `Imaging`, `Imaging.PdfWorker`, `Testing` |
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
`versions.json`. That file has the version, the minor before it (`previous`, §4) and every external pin of the
platform. The upgrade command reads it (§7.2):

```json
{ "platform": "1.5.0", "previous": "1.4", "node": "24.23.0", "pnpm": "11.9.0", "sdk": "10.0.300",
  "msbuildSdks": { "Microsoft.VisualStudio.JavaScript.Sdk": "1.0.7204101" }, "tools": { "dotnet-ef": "10.0.16" },
  "nuget": { "xunit.v3": "3.2.2" }, "npm": { "@angular/core": "22.0.5" }, "overrides": { "sass": "1.99.0" },
  "patches": { "@vitest/browser@4.1.9": "patches/@vitest__browser@4.1.9.patch" } }
```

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

**A step** leads from one minor to the next, or from the last minor of a major to the next major. A distribution
upgrades one step at a time (§7.2).

| From | To | Distance |
|---|---|---|
| 1.4.0 | 1.4.3 | none, the minor is the same |
| 1.4.3 | 1.5.0 or 1.5.0-preview.3 | one step |
| 1.4.3 | 1.6.0 | two steps: 1.5 comes in between |
| 1.6.2, with 1.6 the last minor of major 1 | 2.0.0 | one step |

Two commands refuse more than one step: `upgrade`, and `migrate` of the distribution's migrator (§7.2). They tell one
step from two by **the minor before** their own version:

- It is the highest minor below the version's own that has a release. So `v1.5.0-preview.1`, tagged after `v1.4.0`,
  has 1.4 before it.
- The job `verify` (§5) works it out from the tags, for releases and previews alike. The job `pack` stamps it into the
  .NET packages, and into `versions.json` as `previous`.
- When no lower minor has a release, as for `0.1.0-preview.1`, `previous` is null and no distance is too great.

## 5. Publishing

A platform change reaches a distribution in two ways: before publication through a linked clone (§6), and after
it as packages, through the upgrade command (§7). The picture follows a change from the branch to a deployment.

```mermaid
flowchart TD
  B["platform branch"] -->|"before publication"| D["linked clone of a distribution"]
  B -->|"merge"| M["main"]
  M -->|"tag v1.5.0, or a preview"| R["release.yml"]
  R --> N["nuget.org and npmjs.com"]
  N -->|"upgrade command"| U["pull request of the distribution"]
  U -->|"CI on packages only"| P["deployment"]
```

Publishing starts when a maintainer pushes a tag `v*`. A tag rule lets only maintainers create one, and it
lets nobody move or delete one. `.github/workflows/release.yml` then runs four jobs, each needing the one before:

| Job | Does | Fails when |
|---|---|---|
| `verify` | reads the tag, and works out the minor before (§4) | the commit failed CI or lies outside `main` and `release/*`; the version is not above its minor's latest; a release has no section in `CHANGELOG.md` |
| `pack` | builds and packs both families once, stamped with the version and the minor before, and lists each file's SHA-256 | the packed set differs from §3, or a package lacks its licence, README or repository address |
| `rehearse` | rehearses Acme on Ubuntu and Windows from the files of `pack` (§6.4) | a hash differs or any step fails |
| `publish` | after a maintainer approves the environment `release`: pushes .NET, then npm, waits until all can be downloaded, creates the GitHub Release | a hash differs, a push is refused, or a package is missing after 45 minutes |

- **CI runs on every commit that may be tagged.** `ci.yml` runs on pushes to `main` and to `release/**`, and on pull
  requests.
- **No stored secret.** Both feeds trust this repository, workflow file and environment through GitHub's
  identity token (`id-token: write`) and give the job a short-lived credential. nuget.org's lives one
  hour, so the job asks for it just before the first push.
- **`publish` runs no code of the repository:** no checkout, no install, only the packed files.
- **npm** packages are public, with provenance, and refuse publishing by token.
- **The npm tag** is `latest` for the highest release, `next` for a preview, and `release-1.4` for a fix of
  that older minor. npm refuses `v1.4` as a tag, because it reads it as a range of versions.
- **A new npm name.** npm keeps the trust in the settings of a package, so the package must exist first. A
  maintainer creates it once, by two-factor sign-in: an otherwise empty `0.0.0` with licence, README and
  repository.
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
checkout. Until it has run, `tellma-client` refuses every command but `upgrade` in the clone (`not-linked`, §6.5).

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
`templates/` or a project file or manifest of §3.

### 6.5 Refusals

The table lists what the commands refuse, each case with its code and its message. Exit codes: 0 done, 1 wrong use,
2 a step failed, 3 a check found a problem.

| Command | Exit | Code | When | Message |
|---|---|---|---|---|
| `distro:link` | 1 | `clone-missing` | no clone and no address | "distributions/nile does not exist. Give its address: pnpm run distro:link nile [address]" |
| any `tellma-client` but `upgrade` | 2 | `not-linked` | clone in a platform checkout where `distro:link` has not run | "This clone is inside a platform checkout and is not linked. In [root], run: pnpm run distro:link nile" |
| `distro:link`, `upgrade --check` | 3 | `targets-file` | the clone has a `Directory.Build.targets` | "Move its content to Directory.Build.props or to the project files; the file hides the platform's." |
| `distro:link` | 3 | `hook-exists` | the checkout has a `pre-push` hook of its own, without the platform's line (§9) | "The clone is linked. Add this line to your pre-push hook: [line]" |
| `upgrade` | 1 | `uncommitted` | uncommitted changes | "Commit or stash your changes first." |
| `upgrade` | 1 | `older` | the target is older | "1.4.0 is older than the current 1.5.0." |
| `upgrade` | 1 | `too-far` | the target is more than one step ahead | "Upgrade to 1.5.x first." |
| `upgrade --check` | 3 | `pin-differs` | a shared pin is neither the platform's nor a newer patch | "@angular/core is 22.0.4; the platform has 22.0.5." |
| `migrate` | 2 | `too-far-behind` | a company is more than one step behind (§7.2) | "Company 42 is at platform 1.3.2. Run the migrator of 1.4.x first." |
| `migrate` | 2 | `step-behind` | in a company, the provisioning step that moved the data is not at `StepVersion` (§7.2) | "Company 42 has not run version 2 of the step gl.move-code. Activate it if it is suspended, then run the migrator of 1.6.x." |
| `migrate`, `provision` | 2 | `preview-live` | a preview would run on a Live company (§7.3) | "1.5.0-preview.3 is a preview. A live company runs releases only." |
| `migrate` | 2 | `data-loss` | a pending migration can lose data and lacks the attribute (§7.2) | "Platform_2_0_0 drops [table].Code. Change the migration, or accept the loss with [AcceptsDataLoss]." |
| `migrate` | 2 | `insert-only` | a pending migration changes an insert-only table as §7.2 forbids | "Platform_2_0_0 changes gl.Entries, whose rows never change. No attribute lifts this." |

With `--json` a Node command gives its result as data, for a coding assistant. `notes` holds the entries that
`upgrade` prints, and `next` the commands to run:

```json
{ "command": "upgrade", "exit": 3, "notes": [], "next": [],
  "problems": [{ "code": "pin-differs", "key": "@angular/core", "found": "22.0.4", "wanted": "22.0.5",
                 "file": "pnpm-workspace.yaml", "message": "@angular/core is 22.0.4; the platform has 22.0.5." }] }
```

## 7. Upgrading a distribution

An upgrade is one command and one pull request in the distribution's repository. Three things keep it safe:

- **Notes.** A platform change of the kinds that §7.1 names carries a note for the distributions.
- **Tools.** The compiler, a check or a test catches every breaking change (§7.1).
- **The migrator** refuses a jump of more than one step, and a migration that can lose data (§7.2).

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
- **At a release,** `changelog.mjs 1.5.0` folds the entries into `CHANGELOG.md`; the merge commit of that
  change gets the tag.

**Something always catches a `breaking` or `posting` change:**

| The change | Caught by |
|---|---|
| A member removed or renamed | the compiler; it first stays at least one minor as `[Obsolete]` or `@deprecated`, naming its successor, until a version that may break (§4) |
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
- **Any other stored name** is understood in its old form for one version, while a provisioning step rewrites the
  rows (spec 0014 §4.1). Such names are the resource of a right when it is no entity, the action of a right, a member
  that a stored filter or report names, and a setting key.
- **The version before such a rename** already understands the coming name. It runs on the rewritten rows during the
  deployment, and it may be put back (§7.2).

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
pnpm --package=@tellma/core-tools@1.5.0 dlx tellma-client upgrade
```

It does the following, in this order:

1. Sets the platform version in both files, and aligns every pin, override, patch and SDK that `versions.json`
   also has. A pin that only the distribution has stays as it is.
2. Rewrites the lock files of both families against packages, with `-p:TellmaLinked=false --force-evaluate` for
   .NET. In a linked clone it leaves the installed packages alone and ends by asking for `distro:link` again.
3. Prints the `breaking` and `posting` entries since the old version, oldest first.
4. Prints `dotnet ef migrations add Platform_1_5_0`, to run once the code compiles. The migration belongs
   to the distribution and holds platform, module and own tables.

**One step per deployment.** During a deployment the previous build still runs on the migrated tables, and it can be
put back afterwards. That works because the platform drops a column only when the version before did not use it any more
(spec 0012 §4.3, spec 0037 §U.2). A jump of two steps would break it, so both `upgrade` and `migrate` refuse one. When
the previous build is put back, only a company created since the upgrade stays closed, until the next deployment.

- **The version of a company.** When `migrate` succeeds in a company, it writes its platform version to the company's
  `dbo.__TellmaSchema`, even when no table changed. A company that is ahead of the build, as after the previous build
  was put back, keeps its row (spec 0037 §U.2).
- **A view of a module,** such as `gl.LedgerLines`, is replaced during the deployment, and the previous build runs on
  the new one. So a column is added to a view in one release and removed in a later one, after a release that does not
  read it any more (spec 0037 §D.3).
- **All or none.** `migrate` asks all its questions, for every company that it would migrate, before the first change.
  One refusal stops the run for all of them. With `--tenant`, it asks about and migrates the named companies alone.
- **A company that was frozen** over several versions is brought up by the migrator of each, in order.
- **`--any` lifts the one-step rule:** for `upgrade` where no database is in production, for `migrate` in a Sandbox
  company, never in a Live one.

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
never by hand in a distribution's migration. The note of the later drop names that step.

**Example —** The column `Code` gives way to `Number`, over four versions:

- **1.4.0** adds `Number`. Version 1 of the provisioning step `gl.move-code` copies the values. The build still reads
  `Code`, and writes both columns.
- **1.5.0** raises the step to version 2. It copies again the rows that the previous build wrote during the deployment
  of 1.4.0. The build reads `Number` and still writes both, so 1.4.0 misses nothing when it is put back.
- **1.6.0** neither reads nor writes `Code`. The column becomes nullable and leaves every key, index and check, so a
  row without it can be saved.
- **2.0.0** drops `Code`. A drop is a breaking change, so it waits for the next major (§4).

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

### 7.3 CI of a distribution, and previews

CI builds the distribution as it will be deployed, on packages only:

- **It restores** with `dotnet restore --locked-mode` and `pnpm install --frozen-lockfile`, and needs no credential for
  a feed.
- **It runs** the build, the unit suites, format and lint on Ubuntu and Windows, and the integration and browser
  suites on Ubuntu.
- **It compares the pins** with `tellma-client upgrade --check`: every shared pin, override and patch equals the
  platform's or is a newer patch version.
- **Dependabot** ignores `Tellma.*` and `@tellma/*`. They move together, by the upgrade command.

**Previews** serve development, CI and companies of category Sandbox. A pull request that needs an unpublished
platform change waits for one. Outside Development, a company of category Live never runs a preview. The platform
promises nothing about the way from one preview to the next.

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

// Both hosts build one model; startup checks and endpoint audit pass; the web output holds no migrator.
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

// Tellma.Distro.Nile.IntegrationTests, with the same record; the suite arrives with spec 0049.
public sealed class Postings : PostingSuite<Nile>;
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

- **Its company.** Used as a class fixture, it gives each test class a company of its own, `TenantId`.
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
- Known vulnerabilities, transitive ones included, fail the .NET restore; `pnpm audit --prod` runs nightly.
- Actions in `release.yml` are pinned by commit.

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
  The npm tag of `1.4.9`, published after `1.5.0`, is `release-1.4`.
- **The minor before** is 1.4 for `v1.5.0-preview.1` after `v1.4.0`, 1.3 for `v1.4.9` after `v1.5.0`, 1.6 for `v2.0.0`
  after `v1.6.2`, and none for `v0.1.0-preview.1`. Both packed families hold the same value.
- **`upgrade`** takes a fixture from 1.4.0 to 1.5.0, linked and not linked, and to `1.5.0-preview.1` without `--any`.
  A fixture that uses an obsolete member still builds.
- **Refusals:** one case for each row of the table in §6.5.
- **The check of migrations:** a dropped, shortened and narrowed column, and raw SQL, each with and without the
  attribute.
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
- Each suite reads the clone, linked or on its own. A stored posting with one changed amount fails.

**Integration** (nightly, Ubuntu and Windows): the rehearsal of Acme, and an invented distribution that is
linked from a local repository, migrated, started and signed in to:

- It references a package that no feed holds, and pins a shared package one patch behind the platform; it links
  and builds. Its ports are those of its own `.dev-ports.local`, not of the platform's.
- The times of §6.1 hold. The build holds one `@angular/core`.
- After the test undoes its edits, `git status --porcelain` is empty in both repositories.
- A file changed after `pack` fails `rehearse`.
- `migrate` to 1.6.0 on two companies, one at 1.4.0 and one at 1.5.0, exits 2 and changes neither.
- A Sandbox company takes a preview and, with `--any`, a jump of two steps. A Live company refuses both, even with
  `--any`.
- After an upgrade that changes no table, the next one still counts as one step.
- **A column is renamed over four versions,** in a fixture module, as in the example of §7.2. The rows are the same
  after each version, even when the previous build writes in between, or is put back and then replaced again.
- **A column of a view** of that module is added in one version, not read any more in the next, and removed in the
  third. After each migration the previous build still reads the view.
- **The drop of that column** is refused when the provisioning step has not run in one of two companies, and neither
  company changes.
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
  - each alert query starts with the `let` lines of §2, and reads its limits and its window from them.
- **First publication:** `0.1.0-preview.1`. A clone outside any checkout then builds and starts from the public
  feeds.
- **CI:** the workflow, rehearsal, checks and tag rule of §5, §6.4, §7.1 and §9 are in place.
- **Docs:** ARCHITECTURE.md and CONTRIBUTING.md describe one version, linked mode and the upgrade. CONTRIBUTING.md names
  `release/**` among the branches on which CI runs.
- **Not in scope of done:** the Non-goals.

## Decisions record

1. **Public feeds** — the source is public, and no machine needs a credential to build (§5).
2. **Linked sources, not a local feed** — a change shows in seconds, without packing every library (§6).
3. **Two pnpm workspaces with shared links** — a single workspace would write the private project into the public
   lock file. Two workspaces without links would load Angular twice (§6.3).
4. **The migrator enforces the step and guards the ledger** — it alone knows which version is live, and no
   distribution can leave it out (§7.2).
5. **The name of an entity never changes** — it stands in rows that nobody may rewrite, in links and in files outside
   the database. One attribute on the class is simpler than readers that know two names (§7.1).

## Review flags

- **A clone nested in the checkout** (§6.1), or two folders side by side. The spec chooses the nested clone, because
  MSBuild then needs no configuration. The first step of §11 is the trial of that choice.
- **A company several versions behind** (§7.2) needs one migrator run per version, in order. The builds of past
  versions must therefore be kept.
