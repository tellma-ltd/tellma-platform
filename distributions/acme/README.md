# Acme: the reference distribution

Acme is a fictional customer whose distribution lives in the platform repository, so the platform is
always built, run and tested in the shape a real distribution repository has. Its deployment,
`acme.app.tellma.com`, is the platform's smoke deployment.

```
distributions/acme/
├── src/
│   ├── Tellma.Distro.Acme/            # AcmeComposition and AcmeFeature: the composition both hosts run, Acme's entities and sample data
│   ├── Tellma.Distro.Acme.Web/        # the web host: three platform calls, configuration, launch profile, SPA proxy
│   ├── Tellma.Distro.Acme.Client/     # the Angular app (an esproj): feature, languages, manifest, icons, theme
│   └── Tellma.Distro.Acme.Migrator/   # the migrator: one call, the design-time factory, tenant migrations
└── test/
    ├── Tellma.Distro.Acme.Web.Tests/          # unit: composition, audit, dependencies, configuration
    ├── Tellma.Distro.Acme.IntegrationTests/   # Category=Integration: migrate, provision, sign-in, sessions
    ├── Tellma.Distro.Acme.TestSupport/        # the plumbing the .NET suites share; no tests
    ├── Tellma.Distro.Acme.E2E/                # Playwright flows over the Acme e2e host (a pnpm package), the smoke
    └── Tellma.Distro.Acme.TableLock/          # a tool of the browser suite: holds a table's lock
```

The slug is `acme`: the OIDC client is `acme` (its service client `acme-svc`), the Data Protection
application name is `tellma-acme`, and development databases are `Tellma.dev.acme.*`. Every Acme
project takes its version from `Directory.Build.props` here: the composition library's is the
distribution version the client metadata carries and the web host reports in `Tellma-Build`.

## Human testing

This section takes you from a clean clone to a signed-in tenant that you can develop against or
explore by hand, on Windows or Linux. Run every command from the repository root. The commands are
for Bash (Git Bash on Windows); where one sets a variable with `export NAME='value'`, PowerShell
writes `$env:NAME = 'value'`.

### Requirements

| Tool | Windows | Linux |
|---|---|---|
| Git | any recent version | the same |
| .NET SDK | 10.0.300 or a later 10.0 feature band (`global.json`) | the same |
| Node.js | 24 or later. CI runs 24.23.0; under 24.24.0 Playwright, which the smoke uses, sometimes fails with "socket hang up" | the same |
| pnpm | 11.9.0, which `package.json` pins: `npm install -g pnpm@11.9.0`, or `corepack enable` where Node bundles Corepack | the same |
| SQL Server | SQL Server 2022 Express LocalDB (version 16) or later, from the SQL Server Express installer or Visual Studio's "Data storage and processing" workload | Docker, able to run `mcr.microsoft.com/mssql/server:2022-latest` (about 2 GB of memory) |
| Browser | Chrome or Edge to explore with; the smoke installs a Chromium of its own | Chrome or Chromium; the smoke's Chromium may also need system libraries (see [Troubleshooting](#troubleshooting)) |

Check them:

```bash
git --version
dotnet --version               # 10.0.3xx or a later 10.0
node --version                 # v24 or later
pnpm --version                 # 11.9.0
sqllocaldb info MSSQLLocalDB   # Windows: "Version: 16.x" or later
docker info                    # Linux: the server answers
```

**An older LocalDB.** The platform needs SQL Server 2022: on an older version some queries fail,
date and calendar filters among them. `sqllocaldb versions` lists the versions installed. If the
`MSSQLLocalDB` instance is older than 16, install the 2022 version, then take one of two routes.

- *A second instance*, the safe route on a shared machine, leaves the old instance alone:

  ```bash
  sqllocaldb create MSSQLLocalDB16 16.0 -s
  ```

  Then point Acme at it in every terminal you use. The smoke reads the first variable, the migrator
  and the web host the second; the tenant databases follow the catalog's server.

  ```bash
  export TELLMA_E2E_SQL='Server=(localdb)\MSSQLLocalDB16;Integrated Security=True;TrustServerCertificate=True'
  export Tellma__Catalog__ConnectionString='Server=(localdb)\MSSQLLocalDB16;Database=Tellma.dev.acme.catalog;Integrated Security=True;TrustServerCertificate=True'
  ```

- *Recreating the default instance* loses access to every database it holds, those of other projects
  and other clones included. First drop its Tellma databases (see [Starting over](#starting-over)):
  their files would otherwise stay on disk and block creating them again.

  ```bash
  sqllocaldb stop MSSQLLocalDB
  sqllocaldb delete MSSQLLocalDB
  sqllocaldb create MSSQLLocalDB 16.0 -s
  ```

**The development certificate.** The web host serves HTTPS with the ASP.NET development certificate,
and its sign-in calls its own HTTPS address, so .NET must trust that certificate. Run this once:

```bash
dotnet dev-certs https --trust
```

Windows asks you to accept it. On Linux the command may end with exit code 4 because the OpenSSL or
browser stores stay untrusted, which is fine: the web host needs .NET's own store alone, and the
browser asks you to accept the certificate once.

### Getting the code

```bash
git clone https://github.com/tellma-ltd/tellma-platform.git
cd tellma-platform
pnpm install
```

`pnpm install` installs every JavaScript package of the repository, Acme's app and the browser
suites included. The .NET packages restore on the first build.

On Windows, keep the clone's path short, such as `C:\src\tellma-platform`. The repository's longest
path is about 140 characters past the clone's folder, and Windows refuses paths over 260 characters
unless long paths are on. A deep clone fails with "Filename too long" and leaves every file staged as
deleted. Clone to a shorter path, or run `git config --global core.longpaths true` before cloning;
`git -c core.longpaths=true checkout -f` recovers a clone that failed this way.

### The smoke

One command shows that a clone runs Acme end to end, unattended:

```bash
pnpm run smoke
```

It checks the machine first: it stops with a clear message if something is missing, and only warns of
an old LocalDB or an untrusted certificate. It installs its Chromium once. Then, over databases of
its own (LocalDB on Windows, a throwaway container on Linux), it builds the app, migrates and
provisions the two seed tenants, provisions a third, "Acme Smoke" (tenant 3), and starts the web
host. In the browser it signs in as `admin@localhost`, opens the new tenant from the tenant picker,
searches the customers, opens one, and opens the users, roles and settings pages.

Each step prints as it passes, and the run ends with `[smoke] passed.` or with `[smoke] failed.` and
where to look. The first run takes about 10 to 15 minutes, most of it the builds; a rerun takes a few.
On Windows its databases, `Tellma.smoke.acme.*`, stay in LocalDB for the next run; on Linux the
container is new every time. Its output (the host's log, the mail it wrote, and the report, with a
trace of any failure) goes to `distributions/acme/test/Tellma.Distro.Acme.E2E/.artifacts/smoke/`. In
a deep Windows clone the pictures and other blobs go to a `tellma-blobs-…` folder of the temporary
directory instead, and the smoke prints where.

CI runs the smoke on Linux for every pull request (the first shard of `acme-client`) and on Windows
every night (`acme-e2e-windows (long multi-tab flows)`). The browser suite's
[README](test/Tellma.Distro.Acme.E2E/README.md#the-smoke) has its options.

### Running Acme by hand

The smoke stops its host when it ends. The development host runs until you stop it. On Linux, first
start a SQL Server and point Acme at it, with a password of your own (at least 8 characters, with
upper case, lower case, a digit and a symbol):

```bash
docker run -d --name tellma-sql -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=<password>' \
  -p 127.0.0.1:1433:1433 mcr.microsoft.com/mssql/server:2022-latest

export Tellma__Catalog__ConnectionString='Server=127.0.0.1,1433;Database=Tellma.dev.acme.catalog;User ID=sa;Password=<password>;TrustServerCertificate=True'
export Tellma__Sql__Profiles__default='User ID=sa;Password=<password>;TrustServerCertificate=True;Max Pool Size=20'
```

Keep the two `export`s in every terminal that runs the migrator or the web host. They also serve on
Windows for a SQL Server that is not LocalDB. The container keeps its databases until you remove it.

Then, on either system:

```bash
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Migrator -- migrate
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Web
```

1. `migrate` creates the catalog, `Tellma.dev.acme.catalog`, with the identity engine's `idsvr`
   schema, then registers and provisions the tenants of `Tellma:Seed:Tenants` as `Tellma.dev.acme.1`
   and `Tellma.dev.acme.2`, with their sample data. Rerunning it applies only what is new. A web host
   started before it prints this command instead of a stack trace.
2. The web host listens on `https://localhost:7052`. It serves the API, `/api/distribution-info`,
   `/health/live`, `/health/ready` and the BFF (`/bff/login`, `/bff/user`, `/bff/logout`), with the
   identity engine in process under `/id`.
3. Its launch profile turns on the SPA proxy, which starts the client's development server
   (`pnpm start` in `Tellma.Distro.Acme.Client`) and opens the browser at `https://localhost:4200/`
   once it answers. That server forwards the server's own paths to the web host. The first start
   compiles the app, which takes a minute or two, up to about five on a fresh clone.

On Windows the development server runs in a console window of its own, where its build errors show. If
the browser does not open, open `https://localhost:4200/` yourself. If nothing answers there after
five minutes, or to run the web host without the proxy (`dotnet run --no-launch-profile`), start the
development server in a second terminal:

```bash
pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client start
```

### Signing in

1. Open `https://localhost:4200/`. The app sends you to the identity server's sign-in page.
2. Enter `admin@localhost`, or any account of
   [Tenants, accounts and sample data](#tenants-accounts-and-sample-data), and choose **Email me a
   sign-in code**.
3. Development emails nothing: the web host prints each message to its console. Find the line that
   holds `EMAIL SINK` and your address; the 8-digit code is on a line of its own a few lines below.
4. Enter the code within 10 minutes and choose **Verify**. With one live tenant you land in it,
   otherwise on the tenant picker.

The identity server sends at most 5 codes an hour to an account and 10 to a network address. Past that
it sends none and does not say so: wait, or use another account if only the first limit is reached.
A sign-in lasts across browser restarts, so you rarely need a code.

**Confirming it's you (step-up).** Sensitive changes need a stronger sign-in than an email code, made
in the last 15 minutes: saving, deleting, activating or deactivating a user, a role or a schedule;
inviting a user or issuing a service account's credentials; running a schedule or taking it over; and
saving the General tab of the settings. The other settings tabs do not ask, Integration and its secret
included. When the app says "Confirm it's you":

1. Add a passkey first, if the account has none, at
   `https://localhost:4200/id/Identity/Manage/Passkeys`: Windows Hello, a phone or a password manager.
   Chrome can also make a virtual one, in DevTools under More tools > WebAuthn > "Enable virtual
   authenticator environment".
2. Choose **Continue** and use the passkey. You come back to the same page with your changes.

Without a passkey you come back with your changes too, and with a note, "Couldn't confirm it's you",
whose **My account** button opens the account page.

### Ports and several clones

The web host listens on port 7052 and the development server on port 4200. The second is the public
origin: the browser only ever sees the development server, so the identity engine's issuer and every
sign-in redirect live under it. When a port is taken, or several clones or worktrees run side by side,
set each one's own values in the gitignored `.dev-ports.local` at its root:

```
ACME_WEB=7120
ACME_CLIENT=4220
DB_SUFFIX=mine
```

| Key | What it sets |
|---|---|
| `ACME_WEB` | The web host's port in Development, to which the development server forwards. |
| `ACME_CLIENT` | The development server's port, and so the public origin. Rebuild the web project after changing it: its build points the SPA proxy there. |
| `ACME_WEB_E2E` | The port of the browser suite's own web host, which never listens on `ACME_WEB`. Unset, the OS assigns one; pinning it keeps the suite's origin, and so its kept sign-ins, from run to run. |
| `ACME_WEB_SMOKE`, `ACME_CLIENT_CHECK` | The same for the smoke and for the browser suite's check of the development server. |
| `DB_SUFFIX` | A part of the smoke's and the browser suite's database names: `Tellma.smoke.mine.acme.*` and `Tellma.e2e.mine.acme.*`. |

Environment variables and the command line win over the web host's derived values:
`Tellma__PublicOrigin` and `--urls` override what the file gives.

`DB_SUFFIX` does not reach the development host. Its databases are `Tellma.dev.acme.*` in every clone,
and its blobs are in `%LOCALAPPDATA%\Tellma\acme\blobs` (`~/.local/share/Tellma/acme/blobs` on Linux),
so two clones share them, and one on another commit can fail `migrate` or change the other's data. To
give a clone, here called `mine`, a development host of its own, set these in every terminal that runs
its migrator or web host. On Linux, use the connection string of
[Running Acme by hand](#running-acme-by-hand) with the new database name, and any folder; on Windows
keep the folder's path short.

```bash
export Tellma__Catalog__ConnectionString='Server=(localdb)\MSSQLLocalDB;Database=Tellma.dev.mine.acme.catalog;Integrated Security=True;TrustServerCertificate=True'
export Tellma__Sql__DatabasePrefix='Tellma.dev.mine.acme'
export Tellma__Blobs__FileSystem__RootPath='C:\tellma-blobs\mine'
```

### Provisioning another tenant

```bash
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Migrator -- provision --name "Acme 2" --category Live
```

This registers and provisions a live tenant with `admin@localhost` as its administrator and the same
sample data, in English and the Gregorian calendar alone. Its id is the next from 1000 up, and its
database is named after it, such as `Tellma.dev.acme.1000`; `--tenant <id>` asks for a free id from 1
to 999 instead. `--category Sandbox --live-tenant <id>` registers a sandbox of that live tenant. A
running web host picks the tenant up within seconds: reload the tenant picker.

`provision --tenant <id>` alone resumes a provisioning that stopped part way, and `status` lists the
tenants. In Development, a tenant the admin surface registers (`Tellma:Admin:Enabled`) is provisioned
by running the same migrator from this checkout.

### Starting over

Stop the web host, drop the development databases, the catalog last, and run `migrate` again. On
Windows use SQL Server Management Studio, Visual Studio's SQL Server Object Explorer, or `sqlcmd` once
per database:

```bash
sqlcmd -S "(localdb)\MSSQLLocalDB" -Q "DROP DATABASE [Tellma.dev.acme.1]"
```

On Linux remove the container (`docker rm -f tellma-sql`) and start a new one. The accounts live in
the catalog, so passkeys added to them go with it.

Do the same when `migrate` reports a database as `failed` because its "migration history has
diverged": it was migrated by another branch, or before a migration was rewritten, and `migrate` left
it unchanged. The smoke's and the browser suite's kept databases on Windows can go stale the same way;
their host then stops and names the databases to drop and the command.

### Tenants, accounts and sample data

| Id | Tenant | Kind | Languages | Calendars |
|---|---|---|---|---|
| 1 | Acme | Live | English, Arabic | Gregorian, Umm al-Qura |
| 2 | Acme Sandbox | Sandbox of tenant 1 | English, Arabic | Gregorian, Umm al-Qura |

A sandbox is a test copy of a live tenant. The app bar marks it "Sandbox", and it sends no invitation
emails.

Every account below is a member of both tenants, unless the table says otherwise, and starts in
English; change its language from the account menu.

| Account | Role | Good for |
|---|---|---|
| `admin@localhost` | Administrator | everything; the sample assignments are this account's |
| `admin-ar@localhost` | Administrator | a second administrator; set it to Arabic to test right to left |
| `sales@localhost` | Sales: reads the currencies, customers, centers and sales invoices and the credit exposure report; saves and closes invoices | a user without administration rights |
| `editor@localhost` | Customer Editors: reads and saves the customers, reads the currencies | editing and importing without administration rights |
| `centers@localhost` | Center Readers: reads the sales centers alone (`CenterType = 'Sale'`) | a permission that covers only some records |
| `auditor-en@localhost` | User Readers: reads the users, and no role | a user's page without its Access tab |
| `sara@localhost`, `farah@localhost` | Invoice Approvers: read the sales pages; may assign and post invoices | a second and third person beside the administrator |
| `sandbox@localhost` | Sales, in tenant 2 alone | a user with no live tenant |

The browser suites sign in as more accounts, which are free to use here, since the suites have
databases of their own:

- Administrators: `session-en@localhost`, `session-ar@localhost`, `steward-en@localhost` and
  `steward-ar@localhost`.
- Sales: `pins-en@localhost`, `pins-ar@localhost`, `tabs@localhost`, `access@localhost`,
  `elsewhere-en@localhost` and `elsewhere-ar@localhost`.
- Invoice Approvers: `sara-ar@localhost` and `farah-ar@localhost`.
- User Readers: `auditor-ar@localhost`, `expiring-en@localhost` and `expiring-ar@localhost`.
- Of no tenant here: `state@localhost`, `languages@localhost`, `imports@localhost`, `jobs@localhost`
  and the last three's `-ar` counterparts. Each administers a tenant, 9 to 15, that only the browser
  suite provisions.

Each tenant also holds this sample data:

- **Customers**: 60, `C-001` to `C-060`, named in English and Arabic, some with pictures and
  contacts; four are inactive.
- **Sales invoices**: 20, dated every three days back from the day of provisioning. The six oldest
  are closed, and the three newest are assigned to the administrator.
- **Centers**: a tree of 40, four of them inactive. **Currencies**: SAR and USD.
- **Reports**: "Sales by center", a pivot shared with the Sales role, and "Credit exposure", a report
  built into Acme.
- **Users and roles**: the accounts and roles above; the Auditors role, which has no members; two
  users who have not joined, one new and one invited; and a service account, "Acme Integration", with
  no credentials.
- **An outgoing email**, "Your Acme statement", pending because it is due a year after provisioning.
- **Schedules**: the platform's built-in ones. **Dashboards**: none.

### What to try

Try each journey in English and in Arabic, in a wide and a narrow window, and with the keyboard
alone. The addresses are tenant 1's; the launcher (Ctrl+K, or ⌘K on a Mac) opens every page by name.

| Journey | Where | Notes |
|---|---|---|
| Sign in, sign out, switch user | `/`, account menu > Sign out | See [Signing in](#signing-in). |
| Open and switch tenants | `/tenants`, or the account menu's tenant card | |
| Land on home | `/1` | A greeting, My assignments, Recently visited and Assigned by me. |
| Launcher | Ctrl+K | Finds pages, and sales invoices by number or by customer name. |
| Search a list | `/1/customers`, `/1/sales-invoices`, `/1/users` | Type to search, sort, filter a column, open Filters, choose columns (an expression too), switch between grid and tiles, select rows and act on them. Sales invoices have All and Open tabs. |
| Browse a tree | `/1/centers` | Expand, collapse, search within the tree, switch to List. As `centers@localhost`, use List: the tree's roots are outside that account's permission. |
| Open, edit and save a record | click a row, or press Enter on it | Validation messages: a corporate customer needs a credit limit, and one above 10,000,000 asks you to confirm. |
| Meet a save conflict | the same record in two tabs, save both | The second save offers to reload the saved version or to overwrite it. |
| Keep an unsaved edit | edit a record, then reload the tab | The edit comes back, also in a closed tab the browser reopens; a new tab starts clean. |
| Deactivate and activate | a record's Actions menu, or selected rows | Customers, centers, users and roles. |
| Assignments | the app bar's My assignments, `/1/assignments` | `admin@localhost` starts with three invoices. Assign and Post are in an invoice's Actions menu, and in the search page's for selected rows; posting an invoice completes its assignment. |
| Notifications and jobs | the bell, `/1/notifications`, `/1/jobs` | The bell also shows your running jobs. |
| Reports | `/1/reports`; Credit exposure is in the launcher | Change a parameter, open the rows behind a figure, export to Excel, copy the link, share a report of your own. |
| Report studio | `/1/reports/new` | Choose what the report reads, add fields, switch between list, summary, pivot and chart, preview and save. |
| Credit review | `/1/credit-review` | A page of Acme's own over the credit exposure report. |
| Dashboards | `/1/dashboards/new` | Add widgets, move and resize them, set a refresh interval and parameters, save, present full screen, share. |
| Export to Excel | Export on a search page | Export grid gives the columns as shown; Export for import gives a file you can edit and import. A large export runs in the background and lands in `/1/exports`. |
| Import from Excel | Import on `/1/customers` | Start from the template or from an export for import. The dialog checks the file first; a background import is followed in `/1/imports`. |
| Create and invite a user | `/1/users/new`, then Invite | Both ask for step-up. The invitation prints on the web host's console; try it in a live tenant. |
| Give a role a filtered permission | `/1/roles/new` | The filter is checked as you type; saving asks for step-up. |
| See who can do what | `/1/access`, or the Access tab of a user | By permission or by user, each with the roles that grant it. |
| Settings | `/1/settings` | General, and Acme's Invoicing, Sales and Integration. |
| My settings | `/1/me` | Profile, Language & region, Display and Notifications. |
| Language and direction | account menu > Language, Calendar | Arabic runs right to left; dates follow the calendar. |
| Pins | the pin button of a page's header | The pinned bar and Manage pins. |
| Schedules | `/1/schedules` | Edit a built-in schedule's name or time, and Run now; both ask for step-up. A new schedule has no job to choose, since none in Acme can be scheduled by a user. |
| Outgoing emails | `/1/outgoing-emails` | Read the sample email's body and attachment, and cancel it. Sign-in codes are not listed. |
| Support requests | account menu > Report a problem, then `/1/support-requests` | Send one as `sales@localhost`, with a screenshot; the administrators' bell announces it. |
| Shortcuts and diagnostics | Ctrl+/, account menu > About > Diagnostics | Ctrl+Alt+Shift+D (⌘⌥⇧D on a Mac) copies the diagnostics. |
| Lose the connection | turn the network off in DevTools | "Connection lost. Reconnecting…", then recovery. |

The checks that only a person can make, once per release, are listed in the browser suite's
[README](test/Tellma.Distro.Acme.E2E/README.md#manual-checks-per-release).

### Reporting a finding

Look through the repository's [open issues](https://github.com/tellma-ltd/tellma-platform/issues)
first: they are the list of known defects and gaps. If yours is there, add what is new to it;
otherwise open one issue per finding. Report a security vulnerability privately instead, as
[SECURITY.md](../../SECURITY.md) says. Issues are public, so post nothing private in one.

- **Title**: the area, then what happened, such as "Customer details: Save stays disabled after
  fixing the code".
- **Label**: `bug` for a defect, `enhancement` for a suggestion.
- **Body**:
  - the commit (`git rev-parse --short HEAD`), and Windows or Linux;
  - the browser and its version, the window's width and the language;
  - the tenant and the account;
  - numbered steps, what you expected and what happened;
  - a screenshot or a short recording when the page looks wrong;
  - the diagnostics, which list the recent requests with the trace ids that find the server's log
    lines;
  - for a server error, the web host's console lines around it.

### Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `[smoke] SQL Server Express LocalDB is not installed` | Install it, or set `TELLMA_E2E_SQL=container` to use Docker on Windows too. |
| `[smoke] Docker is not running` | Start Docker, or set `TELLMA_E2E_SQL` to a SQL Server's connection string. |
| `[smoke] Chromium does not start`, on Linux | Install its system libraries once: `sudo pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install-deps chromium`. |
| `[smoke] failed.` | Read the host's log it names, then the report, whose trace replays every step: `pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright show-report .artifacts/smoke/report`. |
| SQL errors in date or calendar filters, or `'LEAST' is not a recognized built-in function name` | LocalDB is older than SQL Server 2022: see [Requirements](#requirements). |
| "Filename too long", or the web host or migrator refuses the blob store's root path as too long | The path is too long for Windows: see [Getting the code](#getting-the-code), and [Ports and several clones](#ports-and-several-clones) for the blobs' folder. |
| A Vite error overlay, `Failed to resolve import` | The packages are out of date: run `pnpm install`, then restart the development server. |
| Sign-in fails, with a certificate or "untrusted root" error in the web host's log | Run `dotnet dev-certs https --trust` (see [Requirements](#requirements)). |
| The browser warns about the certificate | Accept it once: it is the local development certificate. |
| No sign-in code arrives | The hourly limit (see [Signing in](#signing-in)), or the wrong console: the web host prints the code, not the development server. |
| "migration history has diverged" | See [Starting over](#starting-over). |
| A port is in use | See [Ports and several clones](#ports-and-several-clones). |

## Configuration

The web project's `appsettings.json` holds what every environment shares, and
`appsettings.Development.json` the local defaults; the migrator reads the same two files. A
deployment supplies its origin, catalog, SQL profiles, allowed servers and identity authority
through its own configuration, and every secret through its secret store: no tracked file holds a
secret, and the web suite fails if one does.

## Publishing

```bash
dotnet publish distributions/acme/src/Tellma.Distro.Acme.Web -c Release
```

Publishing builds the client app through its esproj (`tellma-client build`, which needs Node and the
repository's `pnpm install`) and copies its output into the web host's `wwwroot`. The web host
publishes framework-dependent, never single-file or self-contained: the PDF thumbnail worker runs
through `dotnet exec` on the host's runtime configuration.

## Regenerating the tenant migrations

The tenant model's migrations live in the Migrator project under `Migrations/Tenant`. A change to the
model, from the platform or from the distribution, adds a migration; run from the repository root
after `dotnet tool restore`:

```bash
dotnet ef migrations add <Name> --project distributions/acme/src/Tellma.Distro.Acme.Migrator --startup-project distributions/acme/src/Tellma.Distro.Acme.Migrator --namespace Tellma.Distro.Acme.Migrator.Migrations.Tenant --output-dir Migrations/Tenant
```

Then remove the byte-order mark from the generated files: the format gate refuses it. The tool
writes the model snapshot under `Tellma/Distro/Acme/Migrator/Migrations/Tenant/`, the folder its
namespace spells, and finds it there on the next run. Scaffolding never connects to a database.
