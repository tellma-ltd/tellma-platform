# Human testing guide

This guide takes you from a clean clone of the repository to a signed-in Tellma tenant that you can
explore by hand. It assumes you have never seen the repository. It covers Windows and Linux.

The product under test is the Tellma platform core (specs 0010–0035) running inside **Acme**, the
reference distribution: a fictional customer whose app lives in `distributions/acme/`. Acme is what
a real customer's deployment looks like: one web host that serves the app and the API, with the
identity server running in the same process, over a catalog database and one database per tenant.

Snapshot: written on 2026-12-04 against `platform-core` after the Tier 1 work and batch reviews
PC-B01…B07 had landed. What works and what is missing (sections 6 and 7) is the state on that
day; [LEDGER.md](LEDGER.md) §Status and §Fix items are the live record.

Contents:

1. Before you start
2. Get the code
3. The one-command smoke
4. Run Acme by hand
5. Tenants, accounts and sample data
6. What to test (what works)
7. What is known to be missing
8. Where to file findings
9. Troubleshooting

---

## 1. Before you start

| Tool | Windows | Linux |
|---|---|---|
| Git | any recent | any recent |
| .NET SDK | 10.0.300 or a later 10.0 feature band (`global.json`) | same |
| Node.js | 24 LTS or later | same |
| pnpm | 11.9.0, the version `package.json` pins: `npm install -g pnpm@11.9.0` (or `corepack enable` on Node 24, which still bundles Corepack) | same |
| SQL Server | SQL Server **2022** Express **LocalDB** (version 16.x or later; the platform needs SQL Server 2022, and an older LocalDB fails the queries that use `LEAST` and `GREATEST` and some date and calendar filters). Install it with the SQL Server 2022 Express installer's LocalDB option, or with Visual Studio 2022's "Data storage and processing" workload | **Docker**, able to run `mcr.microsoft.com/mssql/server:2022-latest` (about 2 GB of memory) |
| Browser | Chrome or Edge for exploring; the smoke installs its own Chromium | Chrome or Chromium; same, and its system libraries once: `sudo pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install-deps chromium` (after `pnpm install`) |

Check them:

```bash
git --version
dotnet --version      # 10.0.3xx or later
node --version        # v24 or later
pnpm --version        # 11.x
sqllocaldb info MSSQLLocalDB   # Windows: "Version: 16.x"
docker info           # Linux: the server answers
```

If `sqllocaldb info MSSQLLocalDB` shows a version below 16, install SQL Server 2022 Express LocalDB
(or a later one), then choose one of two routes. `sqllocaldb versions` lists the versions installed.

**A separate instance (safe on a shared machine).** Create a 2022 instance beside the old one and
point Acme at it. Nothing in the old instance is touched:

```bash
sqllocaldb create MSSQLLocalDB16 16.0 -s
```

Then set these in every terminal that runs the smoke, the migrator or the web host (PowerShell:
`$env:NAME = "value"`; Git Bash: `export NAME='value'`):

- for the smoke (section 3): `TELLMA_E2E_SQL` =
  `Server=(localdb)\MSSQLLocalDB16;Integrated Security=True;TrustServerCertificate=True`
- for the migrator and the web host (section 4): `Tellma__Catalog__ConnectionString` =
  `Server=(localdb)\MSSQLLocalDB16;Database=Tellma.dev.acme.catalog;Integrated Security=True;TrustServerCertificate=True`
  (the tenant databases follow the catalog's server).

**Recreate the default instance (a machine nobody else uses).** First delete any Tellma databases
it already holds (section 4.6): the new instance does not list the old ones, and their files on
disk would block creating them again. Other projects and other clones of this repository may keep
databases in the instance (`Tellma.e2e.*`, `Tellma.smoke.*`), and this deletes their access too,
so ask their owners first.

```bash
sqllocaldb stop MSSQLLocalDB
sqllocaldb delete MSSQLLocalDB
sqllocaldb create MSSQLLocalDB 16.0 -s
```

**Trust the ASP.NET development certificate (Windows, once).** The web host serves HTTPS with the
ASP.NET development certificate, and its sign-in calls its own HTTPS address, so .NET must trust
that certificate. Run this once and accept the dialog:

```bash
dotnet dev-certs https --trust
```

On Linux the smoke trusts it for you. For running Acme by hand on Linux, run the same command;
it may report that the OpenSSL or browser stores stay untrusted (exit code 4), which is fine:
.NET's own store is the one that matters, and the browser will ask you to accept the certificate
once.

## 2. Get the code

```bash
git clone https://github.com/tellma-ltd/tellma-platform.git
cd tellma-platform
git switch platform-core
pnpm install
```

`pnpm install` installs every JavaScript package of the repository in one go (the platform's client
libraries, the Acme app and the browser test suites). It takes a few minutes the first time.

**On Windows, keep the clone's path short**, for example `C:\src\tellma-platform`. The longest file
path in the repository is about 140 characters past the clone's folder, and Windows refuses paths
over 260 characters unless long paths are on. A deep clone fails in `git clone` with "Filename too
long" and leaves every file staged as deleted. Either clone to a short path, or turn long paths on
for Git once before cloning (`git config --global core.longpaths true`); after a failed clone,
`git -c core.longpaths=true checkout -f` recovers it.

Nothing else is needed: the .NET packages restore on the first build.

## 3. The one-command smoke

Run this from the repository root:

```bash
pnpm run smoke
```

It proves, end to end and unattended, that your clone can run Acme. It:

1. checks the machine (Node, the .NET SDK, LocalDB or Docker, the installed packages and, on
   Windows, the certificate trust) and stops with a clear message if something is missing; it
   warns, without stopping, when the LocalDB instance is older than SQL Server 2022 (section 1);
2. installs a Chromium for the browser automation, once, and checks that it starts;
3. brings up SQL Server: LocalDB on Windows, a throwaway Docker container on Linux;
4. builds the Acme app (about five minutes the first time);
5. **migrates**: creates the catalog database and the identity server's tables, and registers and
   provisions the two seed tenants, Acme and Acme Sandbox, with their sample data;
6. **provisions** a third tenant, "Acme Smoke" (id 3), through the migrator's `provision` command,
   the same command an operator uses for a new customer, then **starts** the web host with the
   identity server inside it;
7. in Chromium, **signs in** as the administrator `admin@localhost` through the identity server's
   email-code sign-in, reading the code from the mail the host wrote to disk;
8. picks "Acme Smoke" on the tenant picker, lands on its home page, opens the **Customers search**,
   searches it, opens a customer's **details**, then the **Users**, **Roles** and **Settings**
   pages.

Each step prints as it passes, and the run ends with `[smoke] passed.` or `[smoke] failed.`,
followed by where the logs are. A first run takes about 10 to 15 minutes (most of it the app build
and the first .NET build); a rerun takes a few minutes.

The smoke uses databases of its own, `Tellma.smoke.acme.*` (`Tellma.smoke.<DB_SUFFIX>.acme.*` when
`.dev-ports.local` sets a `DB_SUFFIX`, section 4.4), separate from the ones you explore by hand in section 4. On Windows they
stay in LocalDB between runs, so a rerun migrates nothing; on Linux the container is new every run.
Its output (the host's log, the mail it wrote, the blobs such as the sample customers' pictures,
and a report with a trace of any failure) is under
`distributions/acme/test/Tellma.Distro.Acme.E2E/.artifacts/smoke/`. On Windows, when that folder's
path is too long for the blob store (a deep clone), the blobs go to a `tellma-blobs-…` folder of
your temporary directory instead, and the smoke prints where.

The smoke runs on every pull-request CI run on Linux (job `acme-client`, step "Acme smoke
(Linux)") and in the nightly tier on Windows (job `acme-e2e-windows`).

## 4. Run Acme by hand

The smoke stops its host when it finishes. To explore, run the development host, which keeps
running until you stop it.

### 4.1 Windows

From the repository root, in one terminal:

```bash
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Migrator -- migrate
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Web
```

- `migrate` creates `Tellma.dev.acme.catalog` and the two tenant databases (`Tellma.dev.acme.1`,
  `Tellma.dev.acme.2`) in LocalDB and fills them with the sample data. Rerunning it is safe: it
  only applies what is new.
- The web host starts on `https://localhost:7052`, and its launch profile also starts the app's
  development server (`pnpm start` in the Acme client project) on `https://localhost:4200`. The
  first start compiles the app, which takes a minute or two (up to about five on a fresh clone).
  The browser opens by itself once the development server answers; if it does not, open
  `https://localhost:4200/` yourself.
- The development server runs in a console window of its own, which the web host opens (on Windows
  it is not the web host's terminal); its build errors show there. If
  `https://localhost:4200/` does not answer after five minutes, or the web host logs
  `Unable to connect to the SPA development server`, start the development server yourself in a
  second terminal and leave it running; the web host then proxies to it:

  ```bash
  pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client start
  ```

### 4.2 Linux

LocalDB does not exist on Linux, so start SQL Server in Docker and point Acme at it. Choose a
strong password (at least 8 characters, with upper case, lower case, a digit and a symbol):

```bash
docker run -d --name tellma-sql -e ACCEPT_EULA=Y -e 'MSSQL_SA_PASSWORD=Your-Str0ng-Pass' \
  -p 127.0.0.1:1433:1433 mcr.microsoft.com/mssql/server:2022-latest

export Tellma__Catalog__ConnectionString='Server=127.0.0.1,1433;Database=Tellma.dev.acme.catalog;User ID=sa;Password=Your-Str0ng-Pass;TrustServerCertificate=True'
export Tellma__Sql__Profiles__default='User ID=sa;Password=Your-Str0ng-Pass;TrustServerCertificate=True;Max Pool Size=20'

dotnet dev-certs https --trust
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Migrator -- migrate
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Web
```

Keep the two `export`s in every terminal that runs the migrator or the web host. The container
keeps its databases until you remove it (`docker rm -f tellma-sql`).

### 4.3 Signing in

1. Open `https://localhost:4200/`. The app sends you to the identity server's sign-in page.
2. Enter `admin@localhost` and choose **Email me a sign-in code**.
3. Nothing is emailed in development. The web host prints each message to its console instead:
   find the line that starts `EMAIL SINK` and names `<admin@localhost>` in its `to=`
   (`to=Development Administrator <admin@localhost>`). The mail's body runs over several lines, so
   the 8-digit code is on a line of its own a few lines below it.
4. Enter the code and choose **Verify**. You land on the tenant picker or, with one tenant, in it.

Every account in section 5 signs in the same way. The identity server sends at most 5 codes per
account and 10 per network address an hour; past that it silently sends none, so wait, or use
another account. Your sign-in lasts across browser restarts, so you rarely need a code.

**Confirming it's you (step-up).** Saving the sensitive records (users, roles, and the General tab
of the settings) asks for a stronger sign-in than an email code: a passkey. When the app shows
"Confirm it's you", first add a passkey to your account on the identity server's account page,
`https://localhost:4200/id/Identity/Manage/Passkeys` (Windows Hello, a phone, a password manager;
in Chrome you can also use DevTools > More tools > WebAuthn > "Enable virtual authenticator
environment"). Then choose **Continue** in the dialog and use the passkey. If you choose
**Continue** without a passkey, you come back to the same page with your changes and a note,
"Couldn't confirm it's you", whose **My account** button opens the account page. This round trip
is not covered by an automated test yet (PC-F147, section 7.2), so report anything that goes
wrong.

### 4.4 Ports and worktrees

The ports are 7052 (web host) and 4200 (development server). If they are taken, or if you run
several clones side by side, create a file `.dev-ports.local` at the repository root:

```
ACME_WEB=7120
ACME_CLIENT=4220
DB_SUFFIX=mine
```

The web host and the development server read their ports from it (rebuild the web project after
changing `ACME_CLIENT`), and the smoke and browser suites add `DB_SUFFIX` to their database names.
Other keys the file may hold: `ACME_WEB_SMOKE` (the smoke's web host port; a free port is picked
when it is unset), `ACME_WEB_E2E` (the same for the browser suite), and `CLIENT_SHOWCASE` (the
platform's component showcase, which this guide does not use).

`DB_SUFFIX` does not reach the development host: its databases stay `Tellma.dev.acme.*` and its
blobs stay in `%LOCALAPPDATA%\Tellma\acme\blobs` (`~/.local/share/Tellma/acme/blobs` on Linux), so
two clones side by side share them, and a clone on another commit can fail `migrate` (section
4.6) or change the other's data. To give a clone a development host of its own, set these three in
every terminal that runs its migrator or web host (here for a clone called `mine` on Windows,
where the blob path must stay short; on Linux, use section 4.2's connection string with the new
database name, and any folder):

```bash
export Tellma__Catalog__ConnectionString='Server=(localdb)\MSSQLLocalDB;Database=Tellma.dev.mine.acme.catalog;Integrated Security=True;TrustServerCertificate=True'
export Tellma__Sql__DatabasePrefix='Tellma.dev.mine.acme'
export Tellma__Blobs__FileSystem__RootPath='C:\tellma-blobs\mine'
```

Its databases are then `Tellma.dev.mine.acme.catalog`, `Tellma.dev.mine.acme.1` and so on, which
section 4.6's commands then name instead.

### 4.5 Another tenant

```bash
dotnet run --project distributions/acme/src/Tellma.Distro.Acme.Migrator -- provision --name "Acme 2" --category Live
```

registers and provisions a new live tenant, administered by `admin@localhost`, with the same sample
data. Without `--tenant`, its id is the next from 1000 up: the first is tenant 1000, with database
`Tellma.dev.acme.1000`. Add `--tenant 3` (any free id from 1 to 999) to choose a small id instead.
The running web host picks it up within seconds; reload the tenant picker.

### 4.6 Starting over

To return to a fresh state, stop the web host and delete the development databases
(`Tellma.dev.acme.catalog`, `Tellma.dev.acme.1`, `Tellma.dev.acme.2`, and any tenant you
provisioned, such as `Tellma.dev.acme.1000`), then run `migrate` again. On Windows, with SQL Server Management Studio, Azure Data
Studio, Visual Studio's SQL Server Object Explorer, or `sqlcmd`:

```bash
sqlcmd -S "(localdb)\MSSQLLocalDB" -Q "DROP DATABASE [Tellma.dev.acme.1]"
```

(one command per database, the catalog last). On Linux, remove the container and start a new one.

You need this after pulling commits that rewrote a migration (the run squashes migrations while
nothing is deployed): `migrate` then fails with SQL error 2714 ("There is already an object named
…") or 50501. The smoke's own databases on Windows can go stale the same way: delete the
`Tellma.smoke.acme.*` databases (section 3) and run the smoke again.

## 5. Tenants, accounts and sample data

### 5.1 Tenants

| Id | Name | Kind | Languages | Calendars | Who is in it |
|---|---|---|---|---|---|
| 1 | Acme | Live | English, Arabic | Gregorian, Umm al-Qura | every account below except `sandbox@localhost` |
| 2 | Acme Sandbox | Sandbox of tenant 1 | English, Arabic | Gregorian, Umm al-Qura | every account below |
| 3 | Acme Smoke | Live (smoke only) | English | Gregorian | as tenant 1; exists only in the smoke's databases |

A sandbox is a test copy of a live tenant. The app marks it with a "Sandbox" marker in the app bar,
and the tenant picker nests it under its live tenant.

### 5.2 Accounts

All accounts sign in with an email code (section 4.3). Each starts in English; change an account's
language on the identity server's account page or in the app's account menu.

| Account | Name | Role in each tenant | Good for |
|---|---|---|---|
| `admin@localhost` | admin (the identity server's display name is "Development Administrator") | Administrator | everything |
| `admin-ar@localhost` | Arabic Administrator | Administrator | a second administrator; set its language to Arabic to test right to left |
| `sales@localhost` | Sales Representative | Sales: reads currencies, customers, centers and sales invoices; saves and closes sales invoices | a non-administrator; hidden admin pages |
| `editor@localhost` | Customer Editor | Customer Editors: reads currencies; reads and saves customers | editing without admin rights |
| `centers@localhost` | Center Reader | Center Readers: reads only the sales centers (filter `CenterType = 'Sale'`) | row-level (filtered) permissions |
| `sandbox@localhost` | Sandbox Tester | Sales, in tenant 2 only | a user with no live tenant |
| `pins-en@localhost`, `pins-ar@localhost` | Pins Tester, Arabic Pins Tester | Sales | spare sales users (the automated suites write their pins) |
| `tabs@localhost` | Tabs Tester | Sales | a spare sales user (the automated multi-tab suites use it) |
| `access@localhost` | Access Tester | Sales | a spare sales user (the automated multi-tab suites change its memberships) |

Every tenant also holds a service account, "Acme Integration" (a Sales member with no
credentials), for the integration and API scenarios.

### 5.3 Sample data (every tenant)

- **Centers** (General ledger): a 40-node tree, four of them deactivated (the Dammam stores with
  their two centers, and security). Administration > Centers.
- **Currencies**: SAR (local) and USD.
- **Customers**: 60, codes `C-001` to `C-060` (the first is "Al Noor Trading"), with English and
  Arabic names, some with pictures and contacts; four are deactivated. Sales > Customers.
- **Sales invoices**: 20, posted every three days back from the provisioning date; the six oldest
  are closed, and the three newest are assigned to `admin@localhost`. The assignments are in the
  data, but the app cannot show them yet (section 7.1).
  Sales > Sales invoices.
- **Roles**: Administrator, Sales, Center Readers, Customer Editors, with the members above.
- **Outgoing emails**: one, "Your Acme statement" to `accounts@example.com`, with an inline logo
  that is also its one attachment; it is due a year after provisioning, so it shows as Pending
  (Cancel works on it). Administration > Outgoing emails.
- **Settings**: the platform's General tab beside Acme's own Invoicing, Sales and Integration tabs
  (Integration holds the secret Marmin API key).

## 6. What to test (what works)

These are the main journeys. The scenario review that follows this guide walks them too, so a
second pair of eyes on each is the goal. Test in English and Arabic, in a wide and a narrow
window, with the mouse and with the keyboard alone.

| Journey | Where | Notes |
|---|---|---|
| Sign in, sign out, sign in as someone else | `/`, account menu > Sign out | Section 4.3. |
| Open a tenant, switch tenants | tenant picker (`/tenants`), the app bar's tenant name | `admin@localhost` has two live tenants with the smoke's, one otherwise. |
| Land on home | `/1` | Greeting and recently visited pages. The assignment lists show no rows for now (section 7.1); if they keep saying "Loading assignments", report it. |
| Launcher and global search | Ctrl+K (⌘K) | Pages, records (customers, invoices by number or customer name). |
| Search a list | `/1/customers`, `/1/sales-invoices`, `/1/users`, `/1/roles` | Type to search, sort by a header, page, grid and tiles views, column filters, the Filters popup, tabs (sales invoices: All, Open), the column editor and expression columns, selection and bulk actions. |
| Browse a tree | `/1/centers` | Expand and collapse, search within the tree, `?list=1` for a flat list. |
| Open details, edit, save | click a row, or Enter on it | Edit, Save, Cancel; validation messages; a corporate customer needs a credit limit. |
| Hit a save conflict | the same record in two tabs, save both | The second save offers Reload saved version or Overwrite. |
| Deactivate and activate | details > Actions, or select rows on the search page | Customers, centers, users, roles. |
| See what a user can do | a user's details > Access tab, or `/1/access` | Each permission with the reasons it is allowed or not, a search, and the All / Allowed / Not allowed filter. |
| Report a problem | account menu > Report a problem | The dialog can attach a screenshot and sends the request; the pages that list sent requests are not built yet (section 7.1). |
| Create a user and invite them | `/1/users/new`, then Invite | Saving asks for step-up (section 4.3). The invitation mail is printed on the web host's console. |
| Give a role a filtered permission | `/1/roles/new` or an existing role | The filter is checked as you type; saving asks for step-up. |
| Edit settings | `/1/settings` | Saving the General tab asks for step-up; Invoicing, Sales and Integration do not, the secret-bearing Integration tab included. |
| Notifications and jobs | the bell, `/1/notifications`, `/1/jobs` | The bell's tray shows notifications and running jobs; its assignments part stays empty for now (section 7.1). |
| Pins | the pin button in a page's header, the pinned bar, Manage pins | |
| Keyboard shortcuts, About, Diagnostics | account menu | Ctrl+Alt+Shift+D copies diagnostics text. |
| Drafts | edit a record, close the tab, open it again | The unsaved edit comes back. |
| Language and direction | account menu > Language | Arabic runs right to left; Umm al-Qura dates where the tenant has them. |
| Offline and updates | turn the network off in DevTools | The "Connection lost" banner, then recovery. |

## 7. What is known to be missing

### 7.1 Not built yet (Tier 2 and 3 work still to come or in flight)

| Area | Status on 2026-12-04 | Checkpoints |
|---|---|---|
| My settings hub: Profile, Language & region, Display pages | in flight (the Notifications section exists) | PC-166 |
| Excel export button, import dialog, and the Exports and Imports pages' own details (job following, downloads, pending confirmations) | in flight or not started; the server side of export and import is built, and the two search pages list the jobs | PC-178, PC-179 (in flight), PC-180 |
| Reports: definitions, compiler, run engine, pivot, coded reports, export, report pages, report studio | not started; the report stack and sharing model, measures, and the pivot and chart components are built | PC-183 (in flight), PC-184…PC-188, PC-191, PC-192, PC-195…PC-201 |
| Dashboards | not started (the home page is the Tier 1 home) | PC-202…PC-205 |
| Assignments read side (the assignment summary and trail): today the tray's and the home page's assignment lists stay empty and there is no Assignments page (`/1/assignments`), although the sample data assigns invoices | in flight; the write side is built | PC-207 |
| Support requests pages (the requests a tester's Report a problem sends) | in flight; the Report a problem dialog itself is built | PC-211 |
| Schedules and Outgoing emails pages' own details (built-in schedule locks, run now, the email body viewer) | not started; the scheduler and outbox are built, and the two search pages list them | PC-215 |
| Remaining automated suites: Acme details and stock pages e2e, attention e2e | in flight or not started (test-only) | PC-171, PC-172, PC-208 |

### 7.2 Known defects and gaps (open fix items)

These are the fix items still open ("todo" or "in progress") in [LEDGER.md](LEDGER.md) §Fix items
on 2026-12-04, the ones a tester can see first.

| Item | What you may see |
|---|---|
| PC-F147 | The step-up round trip has no automated test yet: the users and roles suites stop at the "Confirm it's you" dialog. Report anything that goes wrong after **Continue** (section 4.3). |
| PC-F123 | The centers search page as a user who can read no root center (`centers@localhost`): the tree stays busy and empty. Use `/1/centers?list=1` instead. |
| PC-F149, PC-F150 | After signing out everywhere (or after a session was ended and cleaned up), a browser that kept its sign-in cookie can get "We couldn't sign you in" on its next sign-in instead of the sign-in form; clear the site's cookies for `localhost` and sign in again. |
| PC-F151 | In Firefox and Safari, setting a customer's picture fails ("This type of file isn't accepted." in Safari; no preview after Replace in Firefox). Chrome and Edge work. |
| PC-F133 | In a narrow window (below the small breakpoint), the selection bar's Clear sits under the pager's Next, and clicks go to Next. |
| PC-F128 | Saving a record with a required name cleared (for example a center's) fails with a generic server error instead of a "required" message. |
| PC-F130 | After a page part fails to load (for example offline), **Try again** never recovers on job details, the notification pages, the settings page, a details page's layout and a picker's search page; reload the page instead. |
| PC-F136 | The generic error page can show a raw message pattern (`{reason, select, …}`) instead of its text. |
| PC-F139 | The users page (and a role's members) can show a membership saved just before a minute boundary as "Scheduled" until the page is reopened. |
| PC-F146 | On a details page, **New** shows the new record a few frames after the click. |
| PC-F148 | In Arabic, a screen reader announces a child row by its number in Arabic-Indic digits instead of the row phrase. |
| PC-F135 | Enter on a highlighted search row paints the details page a few frames late; noticeable only on a slow machine. |
| PC-F126 | In Safari (WebKit), the first undo after dropping a column into the expression editor leaves mangled text. |
| PC-F118 | After an image upload that spans a page render, the page stays "busy" until you leave it, which delays the service worker's registration. |
| PC-F119 | The Notifications page's Type column sorts and filters by its raw key. |
| PC-F114 | Some action-field labels in other languages use their own label keys (in progress). |
| PC-F145 | Job progress lines read "Deleted 1 exports" (plural for one). |
| PC-F131 | Many notices at once are slow; Acme refuses to assign more than 100 records in one go. |
| PC-F132 | An assignment change can go unannounced after a save whose outcome was proven late; not visible until assignments show (section 7.1). |
| PC-F162 | Support requests (server side only for now) are listed by id, not strictly newest first. |
| PC-F140 | A kept test database (smoke or browser suite) goes stale when a migration is rewritten (section 4.6). |
| PC-F90, PC-F104, PC-F108, PC-F116, PC-F122, PC-F127, PC-F137, PC-F138, PC-F142, PC-F144, PC-F152 to PC-F156, PC-F158 to PC-F161 | Test, CI or build hygiene, and one deferred migration step; nothing visible. |

### 7.3 Known flaky tests

Some browser tests fail intermittently on the Linux CI runners. A flaky test is quarantined with the
`@quarantine` tag: it leaves the pull-request tier, runs ten times a night in a job of its own
(`acme-e2e-quarantine` and `client-e2e-quarantine` in the nightly tier) and is tracked in
[LEDGER.md](LEDGER.md) §Flaky until its fix lands. The main open family is a Linux-only stall of a
cold launch right after the service worker installs (PC-F141), plus a highlighted-row
off-by-one in keyboard search flows (PC-F143). If you meet a page that never finishes loading on
first visit, that may be the same cause; note it in your finding.

### 7.4 Deferred, human-only or environment-dependent

- Azure staging smokes, a real deployment's smoke job, and the live suites that need secrets
  (SendGrid, Azure Communication Services, Azure SignalR, MCP live tests).
- Excel files saved by Excel, LibreOffice and Google Sheets for the import corpus, and the manual
  Windows Excel check: waits for the import dialog (PC-179, PC-180).
- A manual screen-reader pass (NVDA and VoiceOver) of the rich menus.
- The per-release manual shell checks in `distributions/acme/test/Tellma.Distro.Acme.E2E/README.md`
  ("Manual checks per release"): iOS home-screen back and forward, Ctrl+K in each browser, the
  reserved shortcuts with Arabic and English keyboard layouts.

## 8. Where to file findings

File each finding as an issue in the repository,
<https://github.com/tellma-ltd/tellma-platform/issues>, one finding per issue:

- **Title**: `[human-testing] <area>: <what happened>`, for example
  `[human-testing] Customers details: Save stays disabled after fixing the code`.
- **Label**: `bug` for a defect, `enhancement` for a suggestion.
- **Body**:
  - the commit you tested (`git rev-parse --short HEAD`) and Windows or Linux;
  - the browser and its version, the window width, and the language (English or Arabic);
  - the tenant and the account you were signed in as;
  - numbered steps to reproduce, what you expected and what happened;
  - a screenshot or a short recording when the page looks wrong;
  - the diagnostics text: press Ctrl+Alt+Shift+D (⌘⌥⇧D on a Mac) in the app, or open the
    account menu > About > Diagnostics, and paste what it copies. It lists the recent requests
    with their trace ids, which find the server's log lines;
  - for a server error, the web host's console lines around it (each carries the trace id).

Check the lists in section 7 first; a finding on one of them is still welcome when it adds
something, so mention the item.

## 9. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `[smoke] SQL Server Express LocalDB is not installed` | Install LocalDB (section 1), or set `TELLMA_E2E_SQL=container` to use Docker on Windows too. |
| `[smoke] Docker is not running` | Start Docker, or set `TELLMA_E2E_SQL` to a SQL Server connection string. |
| `[smoke] Chromium does not start` (Linux) | Its system libraries are missing: run `sudo pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install-deps chromium` once (section 1). |
| SQL errors in date or calendar filters, or `'LEAST' is not a recognized built-in function name` | LocalDB is older than SQL Server 2022: section 1. |
| `git clone` fails with "Filename too long", or the smoke stops on the blob store's root path length | The clone's path is too long for Windows: section 2. |
| Every page shows a Vite error overlay, `Failed to resolve import` | The packages are out of date: run `pnpm install` at the repository root, then restart the development server. |
| Sign-in fails with a certificate or "untrusted root" error in the web host's log | Run `dotnet dev-certs https --trust` (section 1). |
| `migrate` fails with SQL error 2714 or 50501 | The databases predate a rewritten migration: section 4.6. |
| No sign-in code arrives | The hourly limit (section 4.3), or you are reading the wrong console: the code is printed by the web host. |
| The browser warns about the certificate on `https://localhost:4200` | Accept it once; it is the local development certificate. |
| A port is in use | Section 4.4. |
| The smoke fails | Read `[smoke] failed.` for the log and report paths. Open the report with `pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright show-report .artifacts/smoke/report`; its trace replays every step. File it as in section 8 with the host log attached. |
