# Tellma.Distro.Acme.E2E

The Acme distribution's browser suite: Playwright flows over the **Acme e2e host**, the fixture every
client spec's browser tests run on. The host is the real deployment shape on one machine: a migrated
SQL Server database, the client app built with `tellma-client build`, and the Acme web host in
Development with the in-process identity engine, serving the built app (its service worker, its
production content security policy and its hashed names) on `https://localhost:<port>`.

It is a pnpm workspace package (`tellma-distro-acme-e2e`), not a .NET project: the flows use
`@tellma/core-testing/e2e`, the platform's Playwright helpers, which resolve to their sources through
`tsconfig.json`'s path mapping.

```
Tellma.Distro.Acme.E2E/
├── playwright.config.ts     # Chromium in English and in Arabic, Firefox and WebKit for @cross-engine; webServer starts the e2e host
├── playwright.smoke.config.ts  # the smoke: one Chromium flow on the e2e host, over databases of its own
├── playwright.dev-server.config.ts  # the development server's check: the app served unbuilt, loaded, its script files read
├── scripts/e2e.mjs          # picks the host's port and runs Playwright
├── scripts/smoke.mjs        # checks the machine, installs Chromium if missing, and runs the smoke
├── scripts/dev-server.mjs   # picks the development server's port and runs its check
├── scripts/firefox-load.mjs # loads and reloads the app in a Firefox whose protocol log firefox-process.spec.ts reads
├── scripts/host-port.mjs    # the host's port: the worktree's pinned one, or one the OS assigns
├── host/acme-e2e-host.mjs   # SQL Server, migrate, provision, client build, the web host
├── host/containers.mjs      # which SQL Server containers a starting run may remove, and its tests
├── host/database-files.mjs  # the run's databases created in a folder of the machine's choice, and its tests
├── host/container-reaper.mjs # removes the run's container once the host is gone, however it ended, and its tests
├── host/stale-databases.mjs # what the host says when the Migrator refuses a kept database, and its tests
├── support/acme.ts          # the fixture (the CSP and page watches), the casts and texts, shared page probes
├── support/attention.ts     # the bell, the tray, their panels, toasts and banners; served summaries, verbs and hub events
├── support/entity.ts        # the entity flows' parts, holds and records (search page, editor, tree, filters)
├── support/search.ts        # the search pages' texts, parts, waits, boxes and keyboard helpers
├── support/details.ts       # the details pages' texts, parts, records and reads
├── support/admin.ts         # the admin pages' texts, the steward's passkey and step-up saves, the mail drop
├── support/support.ts       # the support tools' texts, the fake screen capture, the ways into the support dialog
├── support/transfer.ts      # the search page's Export and Import: texts, controls, the dialog, the imported customers, background starts, an import of more rows than a chunk holds
├── support/emails.ts        # the outgoing email page's routed email: its body's traps, the held read, the frame's probes
├── support/global-setup.ts  # once the host is up: the Arabic project's accounts read Arabic
├── support/tabs.ts          # the flows over several tabs: hub watches, dropped events, the hub lock, what a tab sends, syncs, tab controls, real tabs
├── support/tenant-state.ts  # the state tests' tenant, and its state set through the Migrator as an operator would
├── support/tenant-languages.ts # the languages tests' tenants, one per project, whose content languages their flows alone change
├── support/tenant-imports.ts # the imports tests' tenants, one per project, which alone hold their flows' ten thousand customers
├── support/tenant-jobs.ts   # the jobs tests' tenants, one per project, whose tables and inboxes their flows alone hold
├── support/new-tab.ts        # follows a tab a click opens, which Playwright may never announce
├── support/control-plane.ts # the Migrator's settings and the table lock tool, as the host writes them for the helpers
├── support/table-lock.ts    # holds a table of a tenant's database, so the job that writes it next stands still
├── support/worker-scripts.ts # stores the service worker's scripts afresh, so a Chromium bug cannot lose one of them
├── support/workbook.ts      # writes a one-sheet workbook of plain cells, as the import flows' large files are, and reads a downloaded one's parts, cells and number formats
├── support/reports.ts       # the report pages' and the studio's texts, parts, saves, drags, menus, runs and telemetry
├── support/dashboards.ts    # the dashboard pages' texts, parts and editor; saved dashboards; tile runs held, failed and recorded
├── smoke/                   # the smoke's flow and the tenant it provisions
├── dev-server/              # the development server's check
└── specs/                   # the flows
```

## Running it

Install Chromium once, then run the pull-request tier, the two Chromium projects, from any folder:

```bash
pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install chromium
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --project chromium-ar --grep-invert "@nightly|@perf|@quarantine"
```

Run it on Node.js 24.23.0 or another release without 24.24.0's keep-alive check: under 24.24.0,
Playwright's own HTTP client sometimes fails a fresh request with "socket hang up" (the workflows'
`NODE_VERSION` says why).

The nightly tier runs the tagged gates in Chromium, then the `@cross-engine` flows in Firefox and
WebKit, whose projects select those flows themselves:

```bash
pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E exec playwright install firefox webkit
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --project chromium-ar --grep "@nightly|@perf" --grep-invert "@quarantine|@throttled"
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project chromium --workers 1 --grep "@throttled" --grep-invert "@quarantine"
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --project firefox --project webkit --grep-invert "@quarantine"
```

The `@throttled` command runs a probe that only reports: the warm launch of a stored dashboard, whose
title row and skeleton times join the nightly tier's performance figures. It runs alone, after the
gates, so that no other flow shows in them. With `TELLMA_FIGURES_DIR` naming a folder, the flow writes
them there, and `node client/scripts/performance-figures-summary.mjs <folder>` prints them; without it
they are on the test in the report.

The nightly tier also runs the quarantined flows (`@quarantine`) in a job of their own,
`acme-e2e-quarantine`, that never decides the run's verdict: each ten times in every project
that selects it (the two Chromium projects, and Firefox and WebKit for a `@cross-engine` flow), on
Linux against the published app as the pull-request tier runs them. Its job summary
holds one row per test and project, counting the runs that passed, flaked or failed, with the
first error; the uploaded report holds each failed run's page watch and the host's log. The same
run locally:

```bash
node distributions/acme/test/Tellma.Distro.Acme.E2E/scripts/e2e.mjs --grep "@quarantine" --repeat-each 10 --pass-with-no-tests
```

Arguments pass through to `playwright test`; `--project chromium` or `--project chromium-ar` runs
one language. A run that names no project runs all four, so it needs every engine installed. The report and traces go to `.artifacts/`, beside the host's log
(`.artifacts/host/host.log`), its mail drop and blob root, and the kept sign-ins. The host's log
times each line to the millisecond and names its connection, and it holds Kestrel's connection
events (accepted, closed, reset, refused, a failed TLS handshake), so a request that died with
no answer shows whether the host ever saw it. CI passes
`--global-timeout` below its step's limit, the host's start included, so a run out of time still
writes its report for the upload.
`pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E run typecheck` (the host's scripts
included, by their JSDoc types) and `run lint` check the sources without a host, and `run test` runs the host's own unit tests; `run format` formats the
sources with the client's Prettier settings.

## The smoke

The smoke is the one command that shows a clean clone runs the reference distribution end to end,
on Windows (LocalDB) and Linux (a Docker container). From the repository root, after
`pnpm install`:

```bash
pnpm run smoke
```

`scripts/smoke.mjs` checks the machine first (Node, the .NET SDK, LocalDB or Docker, the installed
packages, and on Windows the development certificate's trust), installs Chromium for Playwright
when it is missing and checks that it starts, and then runs `playwright.smoke.config.ts`. Its web server is the e2e host
below, over databases of the smoke's own, `Tellma.smoke.<DB_SUFFIX>.acme.*`: it migrates the
catalog, the identity store and the two seed tenants, provisions a third live tenant, "Acme Smoke"
(id 3), with the migrator's `provision` command, builds the client app and starts the web host.
The flow (`smoke/smoke.spec.ts`) then signs the development administrator in through the
in-process identity engine, with an emailed code the first time, finds the new tenant on the
tenant picker, opens its home, searches the customers, opens one's details, and opens the users,
roles and settings pages. Each step prints as it passes.

A first run builds the client (about five minutes) and migrates fresh databases; a rerun on
LocalDB keeps the databases and the kept sign-in, so it migrates nothing and spends no code.
The port is `ACME_WEB_SMOKE` from `.dev-ports.local`, else one the OS assigns. The host's inputs
below apply, so `TELLMA_E2E_WEBROOT` serves an app already built, as CI does; arguments pass
through to `playwright test`. The output goes to `.artifacts/smoke/`: the host's log
(`host/host.log`), its mail drop and blob root, the kept sign-in, and the report, which keeps a
failed run's trace. CI runs the smoke on Linux in the pull-request tier and on Windows in the
nightly tier, each after the browser suite.

## The development server's check

```bash
pnpm --dir distributions/acme/test/Tellma.Distro.Acme.E2E run dev-server
```

The browser suite and the smoke serve the built app; a developer serves it unbuilt, with the
development server (`pnpm start` in the Acme client), which resolves the packages the app imports
its own way, so a package that a build resolves can still break every page there. The check
(`playwright.dev-server.config.ts`) starts the development server as `pnpm start` does, with no web
host or database behind it. It loads the signed-out page in Chromium, which needs no session or
server, and fails on any script that does not load or evaluate there, such as a served package that
lacks an export the app imports; then it reads every script file of the build, lazy ones included:
any error answer, or a package import the server left unresolved, fails it. It uses the Chromium the
browser suite installs. The port
is `ACME_CLIENT_CHECK` from `.dev-ports.local`, else one the OS assigns; arguments pass through to
`playwright test`, and the report goes to `.artifacts/dev-server/`. CI runs it on Linux in the
pull-request tier as a job that does not gate the merge.

## The e2e host

`host/acme-e2e-host.mjs`, which Playwright's `webServer` starts and stops:

1. **SQL Server.** `TELLMA_E2E_SQL` picks it: `localdb` (the Windows default), `container` (the
   default elsewhere: a throwaway `mcr.microsoft.com/mssql/server:2022-latest` container through the
   Docker CLI, or `TELLMA_TEST_SQL_IMAGE`), or a connection string to a server. Unset, the
   `TELLMA_TEST_SQL` the integration suites read is used when it is set. The databases are
   `Tellma.e2e.<DB_SUFFIX>.acme.*`, with the worktree's `DB_SUFFIX` from `.dev-ports.local`, never
   the development host's `Tellma.dev.acme.*`; `TELLMA_E2E_DATABASES` replaces the `e2e` in the
   name (the smoke's are `Tellma.smoke.<DB_SUFFIX>.acme.*`). A server that outlives the run keeps
   them, so a rerun migrates nothing; a container is fresh every run. Each container carries the
   labels `tellma-e2e=<DB_SUFFIX>`, `tellma-e2e.pid` (its host's process id) and
   `tellma-e2e.started`. A starting run removes only the stale ones: those whose host process is gone (a killed run's)
   and those older than twelve hours. A concurrent run's container stays (`host/containers.mjs`,
   tested by `run test`). A run removes its own container when it ends, also when it fails or is
   interrupted: the host removes it when it stops cleanly, and a **reaper** removes it however
   the host ended (`host/container-reaper.mjs`, tested by `run test`). On Windows Playwright stops
   the host by ending its process tree (`taskkill /T /F`), which runs none of the host's
   cleanups, and a crashed runner or a closed terminal ends it the same way anywhere. So the host
   starts the reaper detached, outside its process tree and process group, and holds a loopback
   connection to it; once the host is gone the connection closes and the reaper runs
   `docker rm -f` on the container's id (never its name, which the next run on the same port
   reuses), stopping it after two minutes if the daemon does not answer. The host keeps
   listening for the reaper for its whole life, so a reaper that connects late, on a loaded
   machine, still finds the host alive rather than removing a live run's container. A
   `docker run` that printed no container id gets no reaper. It logs to
   `.artifacts/host/reaper.log`.
2. **Client build.** `tellma-client build` of `Tellma.Distro.Acme.Client`, about five minutes cold.
   `TELLMA_E2E_WEBROOT` names an app already built instead (CI passes the published `wwwroot`,
   which the web host published with it then serves, see step 4); a relative path is taken from the
   folder the suite was started in.
3. **Migrate.** On LocalDB with `TELLMA_TEST_SQL_DATA` set, which the nightly tier's Windows
   runners do (`eng/localdb/`), the host first creates the run's missing databases, empty, with
   their files in the folder it names, and the Migrator takes them as its own
   (`host/database-files.mjs`, tested by `run test`); it needs `sqlcmd` on the path. Then the
   Migrator's `migrate`, which creates the catalog and the identity store and
   provisions the two seed tenants with their development data. Both `dotnet run`s (this one and
   the web host's) build with MSBuild's node reuse off (`MSBUILDDISABLENODEREUSE=1`): stopping the
   host ends each `dotnet run`'s whole process tree, which would otherwise take with it the idle
   worker nodes its build left for reuse, and fail any other build on the machine that was using
   them (error MSB4166). Then each live tenant `TELLMA_E2E_PROVISION` names, as `<id>=<name>`
   pairs separated by semicolons (ids from 3, past the seed's), goes through the Migrator's
   `provision --tenant <id> --name <name> --category Live`, administered by the seed's
   administrator with Acme's development data, or by the administrator a pair names as
   `<id>=<name>|<email>|<subject>` (`--admin-email`, `--admin-subject`), and with the content
   languages `<id>=<name>|<email>|<subject>|<languages>` names, comma-separated, such as `ar`, in
   place of Acme's first language (a seed entry under the tenant's id, in that provision run's
   settings alone); a rerun on kept databases finds it provisioned and changes nothing. The browser suite's configuration adds the state
   tests' tenant, 9, "Acme State", administered by `state@localhost`, whom Acme's development data
   makes its only individual, so no other principal's picker or pages list it, and the languages
   tests' tenants, 10, "Acme Languages", in English, and 11, "Acme Languages (Arabic)", in Arabic,
   administered in the same way by `languages@localhost` and `languages-ar@localhost`, and the
   imports tests' tenants, 12, "Acme Imports", in English, and 13, "Acme Imports (Arabic)", in
   Arabic, administered by `imports@localhost` and `imports-ar@localhost`, and the jobs tests'
   tenants, 14, "Acme Jobs", in English, and 15, "Acme Jobs (Arabic)", in Arabic, administered by
   `jobs@localhost` and `jobs-ar@localhost`. With
   `TELLMA_E2E_CONTROL_PLANE` set, which the browser suite's configuration alone sets, the host
   then builds the table lock tool (`Tellma.Distro.Acme.TableLock`), writes the Migrator's settings
   to that file (`.artifacts/control-plane.json`) and removes it when it stops: `setTenantState` in
   `support/tenant-state.ts` runs the Migrator's `set-state` on the state tests' tenant with them,
   as an operator would, and `lockTable` in `support/table-lock.ts` runs the tool on a jobs tests'
   tenant. The web host offers no such route. Kept databases migrated before a migration was rewritten (the migrations are
   squashed while nothing is deployed) are refused by the Migrator, which names each database whose
   migration history has diverged and changes none of them; the host then stops with the names of
   this run's databases (`Tellma.<deployment>.<DB_SUFFIX>.acme.*`, catalog last) and the `sqlcmd`
   command that drops them. It drops nothing itself, and no other database is this run's
   (`host/stale-databases.mjs`, tested by `run test`).
4. **The web host.** `dotnet run --no-launch-profile` of `Tellma.Distro.Acme.Web` (so the SPA proxy
   is off) with `--webroot` set to the built app; or, when `TELLMA_E2E_WEBROOT` is the `wwwroot` of
   a publish that holds the web host, that published host, run from its own folder as production
   runs it (`host/web-host.mjs`, tested by `run test`). Only the published host sends the scripts
   and styles precompressed, so the cold launch's figure is worth reading from it alone: the
   nightly gate fails over a given app that has no published host beside it, and checks that each
   file arrives compressed. The host logs which of the two it runs, and when a published one was
   built, since a publish from last week runs last week's server. `Tellma__PublicOrigin` is the host's own
   origin, which also moves the in-process identity authority. Email goes to the **development mail
   drop** (`Email:Provider` = `development-drop`), which writes one JSON file per message. The
   API's request rates per address and per user, and its per-user export and import slots, are
   raised: every worker reaches the host from one loopback address, and parallel tests share the
   principals. A user's last activity is stamped once, not every minute, for the flows that hold a
   job's save by a table lock (Writing flows). It serves HTTPS on the ASP.NET
   development certificate, which the host creates. The web host's sign-in fetches the identity
   engine's discovery document from its own origin, so .NET must trust that certificate: on Linux
   the host runs `dotnet dev-certs https --trust`, which needs no prompt there; on Windows,
   where trusting asks, trust it once yourself with the same command. The nightly tier's Windows
   leg has nobody to answer that prompt, so a step of its own adds the certificate to
   `LocalMachine\Root` before the suite starts, which an administrator can do without one (see
   `.github/workflows/nightly-tier.yml`). The browsers need no trust:
   the config ignores certificate errors per context and launches Chromium with
   `--ignore-certificate-errors`, without which Chromium refuses to register the service worker
   on Linux, where its own certificate store does not hold the development certificate.

`TELLMA_E2E_CONFIGURATION` sets the .NET build configuration (Debug by default), and
`TELLMA_E2E_HOST_DIR` the folder of the host's log and blob root (`.artifacts/host` by default;
the mail drop's and the kept sign-ins' folders come from the config). The port is
`ACME_WEB_E2E` from `.dev-ports.local`, else one the OS assigns, so the suite never collides with
the development host on `ACME_WEB` or with another worktree.

## Writing flows

- Import `test` and `expect` from `support/acme.ts`. Every context, the test's own and each one
  `newContext()` opens, runs under a watch of the content security policy, and a test fails on any
  `securitypolicyviolation` but those of the policy the outgoing email page's body frame carries in
  its own document, which refuses every remote load by design, and Firefox's second report of such
  a load against the app's policy, which the frame inherits; the app's policy refusing there what
  the frame's own admits, and any violation in another `blob:` frame, still counts. The test's own
  page runs under `tmWatchPage`: a failed test prints,
  with its error, what the page and the service worker did (navigations, loads, errors, failed and
  unanswered requests, the current document's apart from those an earlier document left behind,
  the app's telemetry) and what the page, the store and the worker held at the end, so a failure on
  a CI runner can be read from the run's log alone. Playwright runs the `afterEach` hooks before
  the fixture's teardown, so a helper that leaves or closes the page (`closeHeld`,
  `releaseUserWrites`) first calls `reportIfFailed(page)`, which reads the report while the page
  still shows the app when the test failed; the fixture then prints that report. Each takes the
  test's outcome, the running test's when omitted, so `page-watch.spec.ts` pins that read. A report
  read only after the page went says so in one line instead of reading it.
- Sign in with `signInAs(page, email)` for a ready session, or `tmSignInToIdentityAs(context, email)`
  to sign in through the app's own round trip. The identity engine sends at most ten codes per
  address an hour, so each principal spends one code per host at most: its identity sign-in is kept
  in `.artifacts/state` and every later sign-in completes from it. Every principal signs in from
  the one loopback address, so the e2e host raises that cap for its own identity engine, which runs
  in Development (`TellmaIdentity:Development:MaxEmailCodesPerAddressPerHour`).
- Every flow runs twice, in the `chromium` project (an English browser) and in `chromium-ar` (an
  Arabic one), except those that pick their languages themselves (`responsive`, `rtl-boot`) and the
  nightly gates. Sign in as the `cast` fixture's principals and match the `text` fixture's texts, so
  a flow reads the project's language. The English cast is the administrator, with the sandbox
  tester as the other user; the Arabic cast is the sales representative, with the center reader as
  the other user, both of whose accounts the global setup sets to Arabic (the seed creates every
  account in English). Both casts share the sandbox tester, whose account reads English.
- The principals are `ACME_PRINCIPALS`: the administrator (tenants 1 and 2), the sales
  representative and the center reader (every tenant), the sandbox tester (tenant 2 alone), the
  tabs tester, a sales representative of every tenant whom only the flows over several tabs sign
  in as, two pin keepers, sales representatives of every tenant, one per project (`cast.pins`),
  two session testers, administrators of every tenant, one per project (`cast.session`), two
  elsewhere testers, sales representatives of every tenant, one per project (`cast.elsewhere`), and the
  invoice approvers, Sara and Farah, one pair per project, whom only the assignment flows sign in
  as, so their hand-offs move no other flow's badges or toasts. The session testers are the only principals whose identity sessions a flow ends or steps up
  (`session.spec.ts` signs out as the cast's user but answers the identity engine's end-session
  itself): `session-sign-out.spec.ts` signs in as the project's tester and runs serially, so a
  sign-out that ends the tester's sessions everywhere ends no other flow's. The identity engine refuses a signed-out session's cookie
  wherever a browser kept it, so a tester's kept sign-in that a sign-out ended sends the next
  sign-in to the engine's sign-in page, and the harness signs in again with an email code: the
  file's flows run on a kept database as on a fresh one, and its last flow checks that refusal
  with a cookie it kept itself. The identity engine sends a user at most five codes an hour, and
  each sign-out costs the next sign-in one, so the flow that signs out in another browser signs in
  as the project's elsewhere tester, whose codes are its own: the session testers' serial block
  asks for three codes on a fresh host, and a retry of it after a late failure stays within five.
  A fresh host's run asks
  the identity engine for one code per principal it signs in, all from one loopback address, so
  the host raises the engine's Development-only cap of codes per address an hour from ten to 200.
  The stewards, administrators of tenants 1 and 2, one per project (`cast.steward`), are the only
  principals that save a sensitive record (a user, a role, the general settings): `withPasskey` in
  `support/admin.ts` gives the steward's context a virtual authenticator and registers a passkey
  on its account, and `saveSteppingUp` answers the refused first Save's step-up with it, so no
  other principal's identity session is ever stepped up. The auditors, user readers of tenants 1
  and 2, one per project (`cast.auditor`), are the principals whose own preferences the admin
  flows change (each change is reset in the same flow); their profile saves run in tenant 2,
  whose permission set no flow on PR moves, since a profile save whose set moves between its
  check and its write is refused as stale. The expiring auditors, user readers of tenants 1 and 2,
  one per project (`cast.expiring`), are the principals whose user record only the nightly expiry
  flow edits: it grants the project's one the auditors' role for a minute and a half. Every wait
  for a save's answer (`nextSave`) fails within 30 s, naming the save. A flow that invites a
  person reads the mail drop (`droppedTo`) for the invitation.
  The pin keepers are the only principals whose stored pins a flow writes: `pins.spec.ts` signs
  in as the project's keeper, runs serially, and clears both pin preferences before each test. Every other
  flow that needs pins serves them in the sync's answer (`servePins`) and holds the writes
  (`holdPreferenceWrites`). A held write stays pending, a pending write goes on to the server when
  its page closes, and the page sends it again as it goes, so such a flow ends with `closeHeld`: it
  aborts the held writes and any the page sends as it leaves, leaves the page, deletes the
  principal's two pin preferences through the server and checks that the delete's answer holds
  neither, then closes the page and drops the routes. A write that reaches the server after that
  delete is not caught there: `servePins` first reads the principal's stored preferences and fails
  the flow if a pin is stored, so a leak fails the principal's next flow that serves pins.
- `support/shell.ts` holds the shell's texts in both languages (`SHELL_TEXT`), its parts, the calls
  that set the pin keeper's state through the context's own session, the frame probe
  (`watchFrame`, `shownFrame`), the waits for the launcher's prefetched panel (`launcherLanded`)
  and the shell's overlays (`shellOverlaysLanded`), the contrast reader (`contrastOf`) and the
  box reader (`boxes`); `support/layout.ts` records layout shifts (`recordShifts`, which only
  Chromium reports, so it throws in Firefox and WebKit rather than record none) and, in every
  engine, the moves of a few boxes sampled in every drawn frame (`recordBoxMoves`).
- `support/search.ts` holds the search pages' texts in both languages (`SEARCH_TEXT`), their parts
  (the rows, the headers, the tiles, the field, the progress bar), the wait for a read to settle
  (`settleRead`, `settled`), the record of the reads the app sends and aborts
  (`recordReadSignals`), the boxes of the controls the geometry flows hold still
  (`controlBoxes`) and the keyboard helpers (`pressUntilFocused`, `chooseMenuItem`,
  `highlighted`); a search flow that pins "no request", or waits for a popup's finite
  animations, takes `recordEntityReads`, `readsBeforeBarrier` and `animationsFinished` from
  `support/entity.ts`. A new search flow warms the app up first (`warmUp`), so its lazy chunks come
  from the service worker's cache: a cold load's chunk fetches can abort and leave the page
  loading. `search-page.spec.ts` stays cold on purpose, so the cold load it covers keeps a flow.
- `support/details.ts` holds the details pages' texts in both languages (`DETAILS_TEXT`), their
  parts (`DETAILS`, `field`), the pager's position in Latin digits whatever the language writes
  (`pagerPosition`, `latinDigits`, `arabicDigits`), the wait for a record to land (`landed`), the records each flow
  edits in each language (`DETAILS_CUSTOMERS`, `DETAILS_INVOICES`), so the two projects run in
  parallel and again on a kept database, the reads of a record's id or a column through the
  server (`customerId`, `invoiceId`, `firstRow`), the record of the details reads the app sends
  and aborts (`recordDetailsReads`) and the stored draft (`drafted`). A details flow that saves
  edits a record of its own and checks what it saved through the server. A customer's page runs
  its sales card's report as it lands, for a user who may read the invoice lines: a flow that
  then records or counts the page's requests first waits for that run to land
  (`salesCardSettled`), which waits for nothing when the card does not show, and never leaves the
  run out of what it records, so a run a later step set off still fails it.
- The export and import flows take their texts in both languages (`TRANSFER_TEXT`), the Export and
  Import controls, the import dialog and the Export menu's download (`exportByMenu`) from
  `support/transfer.ts`. An import runs in the sandbox tenant (2), as an update of a customer's
  own export for import, which writes its values back unchanged; each flow and project imports a
  customer of its own (`IMPORT_CODES`), so no two parallel runs write one row. A background export
  or import starts for real on the server's `export/start` or `import/start`
  (`startBackgroundExport`, `startBackgroundImport`): a sample file is far below the limits that
  send one to the background, so the flow answers the synchronous export as refused over the row
  limit, or the inspection's plan as needing the background. A sample job ends within moments, so
  a flow that watches a page follow one answers the page's first read with the job still running
  (`landWhileRunning`); every later read is the server's.
- The flows of an import paused on a warning (`specs/import-confirmation.spec.ts`) import a
  workbook they write themselves (`writeWorkbook` in `support/workbook.ts`) of one more customer
  than a background import's chunk holds, as Add and update: the server sends a file that large to
  the background itself, the first chunk saves ten thousand customers, and the last row's credit
  limit, above Acme's high-limit threshold and new on every run, makes the second chunk wait for
  its confirmation. They sign in as `imports@localhost` on tenant 12 in the English project and
  as `imports-ar@localhost` on tenant 13 in the Arabic one, so no other flow sees those customers;
  each flow imports customers of its own codes, the same on every run, and the two run one after
  the other, so one's notice never toasts on the other's page. Each takes about 7 to 15 seconds,
  most of it the first chunk's save. The two projects run side by side, each in its own
  language, so each has its tenant; provisioning both adds about 30 seconds to the host's start
  on a fresh container (about 12 and 17 seconds, of a start of nearly 5 minutes, on Windows).
- The bell's flows that act on a running job, or read one notice's read state
  (`specs/attention-jobs.spec.ts`), sign in as `jobs@localhost` on tenant 14 in the English project
  and as `jobs-ar@localhost` on tenant 15 in the Arabic one, start with an empty inbox and run one
  after another. A sample job ends within moments, so the flow first locks the table the job writes
  next (`lockTable`, `core.Blobs` for an export's file and `acme.Customers` for an import's rows):
  the job stands still there, running as the server and the app see it, with no change to the
  product and no wait on the clock, and every reader goes on, since a tenant's database serves
  readers the last committed rows. Lock a table only in a tenant no other flow writes to. The
  fixture releases the lock and ends the flow's jobs however the flow ends, in a time of its own. A
  held save also keeps its user's row of `core.UserStamps` until it ends, so whatever writes that
  row waits, and every later request of the user behind it: a preference write, which the import's
  flow holds back (`holdPreferenceWrites`), and the minute's activity stamp, which the host turns
  down to a user's first request. The save gives up after 30 s (`Tellma:Data:CommandTimeout`) and its
  job starts over up to 30 s later, which is how a stopped export that waits to keep its file ends;
  the import's flow lets its lock go before that. The worker reads a stop
  at its next renewal of the job's lease, so the two flows that stop a job take between half a
  minute and two and a half.
- Wait on observable state (a heading, the boot result, the store, a held request), never on the
  clock. `warmUp` waits for the service worker's shell cache and the stored launch documents.
- A flow whose click opens the app or the identity server in a new tab follows the tab with
  `openedBy` (`support/new-tab.ts`), never with `waitForEvent('page')`. Playwright announces a tab
  once Chromium reports its first navigation. For a document with `Cross-Origin-Opener-Policy:
  same-origin`, which both send, Chromium leaves that report out when the document commits just as
  Playwright attaches: the tab runs as it should, and the event never comes. On four cores that was
  1 to 3 tabs in 200, from the service worker and from the network alike. `openedBy` reads the tab
  through the browser's own DevTools session, so such a flow is Chromium's alone.
- The service worker on the host's `localhost` scope prefetches the whole app before it answers
  any request (seconds on Windows), where a production scope prefetches at idle, so a worker that
  registers on a test's first page holds the test's next lazy chunk behind that prefetch. The
  suite keeps the `localhost` scope and decides per flow: a flow about the worker, or one that
  warms the app up first (`warmUp`), keeps the worker; a flow that waits on a lazy chunk or times
  a frame, and is not about the worker, calls `blockServiceWorker()` from `support/acme.ts` in its
  `describe`. A flow that blocks the worker for another reason (its routes must see the page's
  own chunk requests, as `chunk-retry.spec.ts` does) keeps its own `test.use` and says why. A
  non-`localhost` scope such as `e2e.localhost`, which the worker treats as production, was
  weighed and not taken: the development certificate, the host's public origin and the identity
  engine's addresses all name `localhost`, and each engine would have to resolve the new name and
  register a worker on it.
- On Windows, Firefox and WebKit register the worker behind the development certificate too: each
  ignores the certificate's errors per context, with no browser switch, and `warmUp` completes in
  both. WebKit's worker is the slow one there. It fetches the shell's files one by one, as every
  engine's does, but several times slower: about 45 s for the shell's 271 files, against 4 s in
  Chromium and 7 s in Firefox, and over a minute on a busy machine. The Linux runners' engines
  (WebKit's WPE port among them) were not measured: the same mechanism, and slower runners, are
  assumed. So a `@cross-engine` flow that warms the app up calls `test.slow()` off Chromium and
  passes `warmUp` a longer timeout for its steps in WebKit, as `warm-launch.spec.ts`'s report pages
  do. A cross-engine flow that is not about the worker boots the app cold off Chromium and calls
  `blockServiceWorkerOffChromium()` in its `describe`: Playwright neither reports nor routes the
  requests a worker carries in Firefox and WebKit, so the flow's routes and request records would
  miss them.
- The `firefox` project turns Firefox's site isolation on
  (`fission.webContentIsolationStrategy: 1`), as the Firefox users run has it. Playwright turns it
  off, since it cannot follow a frame of another site into a process of its own. The app has no such
  frame, and without the setting Playwright can lose a page as it loads. For a document with
  `Cross-Origin-Opener-Policy: same-origin`, which the app sends, Firefox replaces the page's
  browsing context, and Playwright opens a new channel to it:
  - At a first load without the setting, the new context stays in the blank page's process.
    Playwright takes the two channels for one, though each numbers its messages from 1. When the
    old channel's last acknowledgement is lost in the change, Playwright drops the new channel's
    message of the same number as a repeat, and that is the one that names the page's script world
    (reported to Playwright as [issue 42731](https://github.com/microsoft/playwright/issues/42731)).
    The app runs on: its title and text are still read, and only the scripts a test evaluates in
    the page are never answered.
  - At a reload without the setting, the page changes process, and now and then Playwright reads
    neither its scripts nor its text again. Which step loses the page was not traced. A small page
    with the same header, reloaded in the same way on Windows, had loaded and ran on each of the 20
    times this happened, by the requests its timer went on sending. The app itself was not
    watched in this way, so a silent reload alone does not prove that the app runs.

  Asking again does not help. Another load often does, though not always: of 11 further reloads of
  the small page, 3 fell silent too. On GitHub's Linux runners, three pages of the app at a time,
  2 first loads and 13 reloads in 100 fell silent; with the setting it was none of 2,400 first loads
  and none of 1,800 reloads. The app then has a process of its own, and a reload keeps its channel.
  `firefox-process.spec.ts` checks both in what the browser reports, so it fails when the setting is
  lost or a Playwright update ignores it.

  The setting asks one thing of a flow Firefox runs: leave the app with `leaveApp(page)`, never with
  `page.goto('about:blank')`, which Playwright then reports every time as interrupted by another
  navigation to `about:blank`, the one a new process starts at.

  When a page does not answer, the page watch also asks for its visible text, which Playwright reads
  in a script world of its own: a text means the page runs and only the hold on its scripts is
  lost; no text either means the page stands still, or the whole channel is gone.
- Playwright's WebKit now and then loses its network process in the middle of a flow: on Windows in
  3 of 43 local runs of `warm-launch.spec.ts`'s coded report flow, and once so far on the Linux
  runners, where CI runs WebKit. Every load in flight then fails with
  "WebKit encountered an internal error", the browser's connections to the host are reset at once,
  and the context's cookies, storage, service worker and its caches are gone, since a Playwright
  context keeps them in that process alone. The app answers as it should when its session goes:
  the next page's boot leaves for the sign-in, or the page shows the session-ended dialog. That is
  a fault of the browser, so the flow fails rather than retries. The page watch's report lists the
  context's cookies by name and records the error under "The browser:"; it calls the session lost
  with the network process only when the session cookie is gone too, since WebKit raises the same
  error for faults that lose nothing. A browser with a persistent profile, as a
  user's Safari has, keeps its cookies and its worker on disk.
- A flow that moves the browser's time zone does it per tab, with the DevTools protocol's
  `Emulation.setTimezoneOverride`, and brings the tab into view, as the device-zone flows do. A
  flow that changes a user's stored preferences runs its tests serially, and starts and ends with
  the preference cleared (the device-zone flows reset the time zone through the page, as My
  settings does), so a later run starts from the same state even after one was killed.
- A CPU-bound timing budget is a quiet machine's, times `ACME_PERF_MULTIPLIER`
  (`TM_PERF_MULTIPLIER`, a positive number, else 2 on CI), and judges the `median` of
  `ACME_TIMING_SAMPLES` measurements. The cold launch's network-bound budget takes no multiplier.
- The entity flows (the search page's column editor, its path tree and expression form, the
  Filters popup, the column filters, the pickers and display names) take their parts from
  `support/entity.ts`. A flow that changes the shown columns or the language holds the user's
  preference and locale writes (`holdUserWrites`) and ends with `releaseUserWrites`, which aborts
  them and closes the page, so the shared principals' stored state never changes. A flow that
  pins "no request" records the entity reads (`recordEntityReads`), which leave out the shell's
  own traffic, and reads them up to a barrier request (`readsBeforeBarrier`), so a late report of
  a read the action set off is still counted. The center reader holds a filtered `Read` on centers
  alone: the restricted-role flows sign in as it in both projects.
- A flow over several tabs (spec 0025 §14) takes its parts from `support/tabs.ts`: `openTab` opens
  a tab with a watch of its hub connections (`watchHub`), `hubLock` reads which tab leads and how
  many wait, `recordSends` records a tab's requests in the order its script sends them,
  `recordSyncs` and `refresherSettled` count a context's syncs, and `callWeb` calls the web surface
  through a context's session. A Playwright page reports itself visible in every
  engine and runs its timers unthrottled, and has focus whenever it is visible, so
  `installTabControls` lets a flow hide a tab, take its focus away and stop it hearing and
  answering the others (`setTabHidden`, `setTabFocused`, `setTabMuted`). A flow that needs a tab the
  browser itself hides and throttles opens `launchRealTabs`: Playwright's Chromium build started
  headless without Playwright's switches and attached without its defaults, whose pages are tabs
  of one window, only the front one visible (`bringToFront`). Its context has no base URL and its
  own requests do not ignore the host's certificate, so such a flow navigates by whole URLs and
  calls the server from the page. A flow that counts the syncs a change sets off signs in as the
  tabs tester, since another flow's write of a shared principal's preferences reaches every
  connected tab of that principal through the hub; a flow whose steward changes a user's roles
  or memberships signs in as the access tester, whom no other flow's access depends on, and gives
  a membership a window shorter than any editor offers with `shortenWindow` in
  `support/admin.ts`. The flow in which an operator sets a tenant ReadOnly signs in as
  `state@localhost` on the state tests' tenant, starts it Active, sets it ReadOnly with
  `setTenantState` and restores it in a `finally`, so no other flow sees the state move; its
  `@perf` twin also holds the change to 15 s. `dropHubEvents` drops chosen events from the hub's
  frames before the page hears them, so a flow sees what the leader's polls alone keep current. These flows run in the
  English project alone: no language changes the election, the hub, the bus or the store.
- The flows that change a tenant's content languages (`specs/tenant-languages.spec.ts`: adding a
  language, whose name field appears once the save lands, and the drift of a role's filter that
  names a language the tenant has since removed) sign in as `languages@localhost` on tenant 10 in
  the English project and as `languages-ar@localhost`, whose account reads Arabic, on tenant 11 in
  the Arabic one, a tenant whose first language is Arabic, so no other flow's name fields change
  shape under them, the two projects never change one tenant's languages at once, and each
  project's pages read in its own language throughout. They run one at a time in each project, and each
  first brings its tenant back to the languages it starts from, so a rerun on kept databases finds
  what it expects.
- The attention flows (spec 0028) take their parts from `support/attention.ts`: the bell's and the
  tray's buttons, counters and panels, the toasts and the banner row, the texts they match in both
  languages, and a newer version of the app the worker finds (`serveNewerVersion`). A flow that
  needs known badges or rows serves the user's summaries (`serveSummaries`, with
  `inboxSummary`, `assignmentsSummary`, `servedNotice` and `servedAssignment`) and the verbs
  (`serveVerbs`), and pushes its own events down the real hub (`hubEvents`), so the user's real
  inbox and assignments never change; a flow that checks an event's effect waits for the boot's
  own read (the count `serveSummaries` returns) and the hub's handshake (`connected`) before it
  changes what the next read gets; `attentionStored` waits until the device holds the copies a
  warm launch renders from, which after `warmUp` are there before the next document's app runs,
  so it does not say that the app has started. A row toasts only when it was made after the tab
  entered the tenant, so a flow that waits for a toast makes its row once the shell shows and the
  hub is connected. The assignment flows hand real invoices between the approvers
  through the invoices' own actions.
- The report flows (spec 0034) take their parts from `support/reports.ts`: the texts in both
  languages (`REPORT_TEXT`), the report host and its states (`reportHost`, `reportSettled`), the
  pivot's grid and its sticky columns (`pivotGrid`, `stickyCount`, `expectedSticky`), the stored
  reports a flow saves and deletes through the server (`saveReport`, `deleteReports`), the studio
  (`openStudio`, whose failure names the step that was late, `switchKind`, `focusField`,
  `addThroughMenu`, `chooseMenuItem`, `dragField`) and the language switch through the session
  menu (`switchLanguage`). A flow that opens the studio, a report or a dashboard blocks the
  service worker, unless it warms the app up first, as `openTenant` in `support/details.ts` does. A report flow that switches the
  shared administrator's language reads its stored language first (`storedLanguage`, in
  `support/shell.ts`) and, once its page is gone, writes it back and reads it back
  (`restoreLanguage`), so a locale write that got past the held routes as the page left cannot
  outlive the flow. A keyboard flow reaches each
  control with real Tab presses (`tabTo`), so a control out of the tab order fails it. A flow that
  needs a year with no sales uses `EMPTY_YEAR`, which no seeded invoice falls in whatever the
  date. Other flows post invoices on the same database, so a flow asserts what it reads or sets,
  never what the seed alone would show. A flow whose runs remember their arguments holds the
  user's writes (`holdUserWrites`), so they stay on the device. A scan of a report surface, the
  customer page's Sales card included, runs every rule with nothing left out. A studio drag runs in
  `STUDIO_DRAG_VIEWPORT`, since a native drag starts only when its row and its target are both in
  view. A flow holds, fails or records the report runs on the browser context, which sees every
  tab's, never the page: `context.route`, and `recordRuns`, which reads each run's
  body as sent (`CREDIT_EXPOSURE_RUN` for the coded report's own route); a held route is
  continued before it is unrouted. The telemetry a step sends is read with `recordTelemetry` and
  `sentTelemetry` before the next full navigation, which loses the batch the page sends as it
  unloads.
- The dashboard and home flows (spec 0035) take their parts from `support/dashboards.ts`: the
  texts in both languages (`DASHBOARD_TEXT`), the page's tiles and the editor's cells (`tile`,
  `cell`, `placement`, `tilesSettled`), the header band once its fields have drawn
  (`headerSettled`), the editor (`openEditor`, `cancelEdit`, `dragTowardStart`)
  and its announcements (`recordAnnouncements`), and "Sales overview", the Customer and Year
  dashboard over the stored pivot, the coded credit exposure report and My assignments, which each
  flow saves through the server under a fresh title and deletes when it ends
  (`saveSalesOverview`, `deleteDashboards`); one flow makes it in the editor instead and reads
  back what the server stored (`readDashboard`). A flow that counts the editor's writes records the
  drafts the page persists (`recordDraftWrites`, `draftWrites`) and runs the drafts' debounce out on
  Playwright's clock. A flow records the tile runs with the headers each was sent with
  (`recordTileRuns`), holds, passes or fails them on the context (`holdRuns`), and reads which of
  them the app itself aborted
  (`recordRunFetches`, `runFetches`). A flow that times the scheduler installs Playwright's clock
  before the page opens and moves it with `fastForward`. A flow that opens a dashboard holds the
  user's writes (`holdUserWrites`), since the page remembers its parameters.
- Tag a test `@nightly` or `@perf` for the nightly tier, `@cross-engine` for a behaviour each engine
  implements natively (such as a text drop and its undo), which the `firefox` and `webkit`
  projects run in English in the nightly tier, and `@quarantine` to take a flaky test out of the
  pull-request tier.
- A flow whose surface a later spec ships is a `test.fixme`, with a comment naming that spec. A
  known gap in a shipped surface is pinned as it stands, so its fix shows and any other failure
  stays red: an ordinary test asserting the gap, its message starting "known gap", where the gap
  can be observed directly; else a `test.fail()` with a comment.
- Format with `run format`; CI runs `typecheck`, `lint` and `test` on both of its legs.

## Manual checks per release

The shell's behaviour that no automated browser here can drive is checked by hand once per release,
on the release candidate:

- Back and forward in an iOS home-screen app (Safari's Add to Home Screen), from a pinned page to
  the tenant home and back.
- `Mod+K` opens the launcher, not the browser's own binding, in Chrome, Edge, Firefox and Safari.
- Every reserved shortcut (`Mod+K`, `Mod+/`, `Alt+Shift+P`, `Alt+Shift+J`, `Alt+Shift+U`,
  `Alt+Shift+Q`, `Alt+Shift+H`, `Alt+Shift+I`, `Mod+Alt+Shift+D`) in Chrome and Edge on Windows
  with Arabic and English input languages installed, where the page wins `P` and `I` and the input
  language never switches, and on ChromeOS. `Alt+Shift+H` (help) and `Alt+Shift+I` (the
  assistant) are reserved with no handler yet: until their owners register them, Chrome's own
  `Alt+Shift+I` feedback form opens, so "the page wins `I`" cannot pass, and the check for `H`
  and `I` waits for those handlers.

### The screenshot's capture

The support dialog's Take screenshot asks the browser to share a surface, which needs a person to
pick one: the flows replace the browser's capture with a fake canvas stream (`fakeCapture`), so
the real capture is checked by hand once per release, on the release candidate, in Chrome, Edge,
Firefox and Safari on the desktop, in English and in Arabic. Record each browser's outcome, with
its version and the operating system, in the release's checklist.

- From the session menu's Report a problem, Take screenshot offers the current tab first where the
  browser can (Chrome and Edge), and the dialog is not in the picture.
- Sharing a tab adds its picture to the dialog's 16:9 slot with no note; sharing a window, or the
  whole screen where the browser still offers it (Chrome and Edge leave it out), adds it with the
  note that it may show other windows.
- Cancelling the browser's picker leaves the slot empty with no error; refusing the permission in
  the browser's settings shows the capture's failure and Attach image still works.
- The browser's sharing indicator goes away as soon as the picture is taken.
- Attach image takes a PNG, a JPEG and a WebP file, and refuses another file with its note; a
  photo over 8 MiB is drawn smaller.
- Send uploads the picture: the request's details page under Administration › Support requests
  shows its thumbnail, and a click opens the full image.
- In Safari, which shares only a window or a screen, Take screenshot still works, with the note.
