# PC-FB28: Owned fixmes and fixtures: the 412 page reads, an isolated development tenant, confirmable import warnings, pivot scroll frames, the e2e SQL container

## Implementer notes

PC-FB28 is a fix batch of five items (D-517), worked in the brief's order: PC-F254, PC-F166,
PC-F170, PC-F169 and PC-F251. It has no CHECKPOINTS.md entry; it is scoped by the LEDGER rows and
the brief. One item was dropped (PC-F170, below). No EF model changed, so no migration was
regenerated (nothing for the D-552 train).

### PC-F254: the e2e host's SQL Server container outlives a run on Windows

**Root cause.** Playwright 1.61 stops a `webServer` on Windows without a signal:
`attemptToGracefullyClose` throws "Graceful shutdown is not supported on Windows", and the fallback
`killProcess` runs `taskkill /pid <shell pid> /T /F`. That ends the host's whole process tree at
once, so none of the host's handlers (`SIGTERM`, `exit`) runs, and its `docker rm -f` cleanup never
happens. On Linux Playwright sends `SIGTERM` to the process group and the existing handler runs; a
Ctrl+C on either system races the same way when the console kills the tree first.

**Fix** (`distributions/acme/test/Tellma.Distro.Acme.E2E/host/`):
- `container-reaper.mjs` (new): a watcher the host starts once the container runs. It is spawned
  `detached` with `stdio: 'ignore'` and `unref`ed, through a short-lived launcher process, so it is
  outside the host's process tree (Windows) and process group (Linux): `taskkill /T` and a group
  signal do not reach it. It holds a loopback TCP connection to the host and, when that
  connection closes for any reason (normal exit, signal, `taskkill /F`, crash), removes the
  container by id with `docker rm -f`. Its log is `.artifacts/host/reaper.log`.
- `acme-e2e-host.mjs`: removes the container by id rather than by name, starts the reaper
  (`startReaper`) after `docker run`, and keeps its own cleanups on `SIGINT`, `SIGTERM`, `SIGHUP` and
  Windows' `SIGBREAK` (exit codes 128 + n); a reaper that does not connect within 15 s is logged
  and the run goes on, with the old cleanups only.
- The pure decisions are unit-tested in `container-reaper.test.mjs` (6 tests, added to `run test`):
  the argument parsing (valid orders, and refusals of a bad mode, port, container or log), the
  removal command (forced, by id), and `watchHost` settling `closed` when the host closes the
  connection, `refused` when nothing listens, and `closed` when a stand-in host process is killed
  with `SIGKILL` (the `taskkill /F` case: no handler of the host runs).

**Shown on a real run** (Windows, `TELLMA_E2E_SQL=container`, the updates-network run below):
`docker ps -a --filter label=tellma-e2e=pc4` listed nothing before and nothing 5 s after the run
ended; the reaper's log reads "watching the host on port 52151 for container 97f0c294…" at the start
and "the host is gone (closed); docker rm -f exited 0: 97f0c294…" at the end. The two later runs
ended the same way. A scratch probe (not committed) also killed a stand-in host with
`taskkill /pid <shell> /T /F`: the reaper survived the tree kill and acted.

### PC-F166: the three 412 page-read flows

Written against the delivered surface, in `specs/updates-network.spec.ts` (the three fixmes are
gone; no fixme is left in the file). Each refuses the customers' search page's read
(`POST /1/api/web/customers/query`) with `412 client-outdated` and a `Tellma-Build` header, until
the flow releases it:
1. **Newer server build** (`999.0.0+0000000`): the read is refused once and never retried; the
   page shows "{Acme} was updated" with Reload; the deployment is published with the refusal, so
   Reload gets the new version and reloads into it (the worker reports it is on the latest), and
   the released read shows the rows.
2. **Older server build** (`0.0.1+0000000`): the first refusal shows nothing; the read is tried
   once more at least 29 s later (the client waits 30 s); the second refusal shows "{Acme} is being
   updated" with Try again and is not retried on its own; Try again after the release shows the
   rows. The test takes 120 s.
3. **Blocked download**: `/ngsw.json` aborts, so the update cannot download. The first Reload
   shows "Couldn't download the update…" and keeps Reload enabled with no Reload anyway; the
   second adds Reload anyway, which is a plain reload, after which the released read shows the
   rows.

**Deviation (test title):** the old fixme's title for the older build said the page "reloads into
the server build". Spec 0024 §5.6 says an older server's refusal is retried once after 30 s and
then shown inline with Try again; the test follows the spec and is titled after it.

### PC-F170: dropped

An Acme stack whose import raises a confirmable warning is product work, not a fixture:
- No Acme validator raises a confirmation today. One needs a domain rule that warns rather than
  refuses (which rule, and its words in English and Arabic, are Ahmad's call), a confirmation key
  declared by the feature, its strings, and server tests for the rule and the job's
  `PendingConfirmation` path.
- The flows need the warning in a **later chunk** of a background import, so the e2e host must run
  with a small `Tellma:Excel:ImportChunkRows`, or the flows must import more than 10,000 rows; both
  move other import flows' behaviour or cost.
- That is much larger than a fix item, and it needs a decision, so per D-517 it is left for its own
  row. `attention-jobs.spec.ts`'s fixme (CONFIRMABLE_IMPORT) is unchanged.

### PC-F169: the languages tests' tenant, the add-a-language and drift flows

**What was built: an isolated development tenant**, not a single-worker nightly project. It is the
smaller change: the state tests' tenant (9) already shows the pattern end to end (a provisioned
tenant with its own administrator, whom the sample data makes its only individual), so a second
one reuses all of it, and the flows stay in the pull-request tier. A nightly project with one
worker would still share tenants 1 and 2 with every other flow at night, and its language changes
would reach other projects' flows running at the same time.
- `AcmeDevelopmentPrincipals`: `LanguagesTenantId = 10` and `LanguagesTester`
  (`languages@localhost`, subject `…028`), added to `Individuals`; the development identity seed
  (`Tellma.Distro.Acme.Web/appsettings.Development.json`) lists it.
- `AcmeSampleDataStep`: tenant 10 holds the languages tester alone (`Administrator`), as tenant 9
  holds the state tester.
- `SampleDataTests` (integration): the state tenant's test now shares a helper with a new one,
  `The_languages_tests_tenant_holds_its_administrator_and_no_other_individual`; the seed tenants'
  test also asserts the languages tester is not their user.
- E2E: `support/tenant-languages.ts` (the tenant and its provision line), `playwright.config.ts`
  adds it to `TELLMA_E2E_PROVISION` beside the state tenant, `ACME_PRINCIPALS.languages`.
- `specs/tenant-languages.spec.ts`, serial, English project only:
  1. **Adds a content language, whose name field then appears**: from the General settings, Arabic
     in the empty second position asks nothing and shows no Name2 field; after the save (stepped
     up with the administrator's passkey) the Name2 field appears and is editable.
  2. **Marks the drift of a filter saved under a language the tenant has since removed**: with
     Arabic as the second language, a new role gets a customers Read permission filtered by
     `Name2 = 'E2E'` (checked live: no problems) and saves; Arabic is removed after its
     confirmation ("Change languages"); the role's permissions grid then shows "1 permission isn't
     in effect. Fix or remove it." and keeps the filter.
  Each flow first brings the tenant back to the languages it starts from, so a rerun on kept
  LocalDB databases finds what it expects.
- The fixmes at `roles.spec.ts` and `settings.spec.ts` are replaced by a comment naming the new
  file.

**Deviations:**
- **Name2, not Name3.** Spec 0032 §14 words the drift fixture as a role whose `Name3` filter was
  saved while the tenant had three languages. Acme offers two languages (`en-GB`, `ar-SA`), so no
  Acme tenant can have a third: the first run failed with no French option. The flow drifts the
  language-gated twin of the tenant's last language, `Name2`, which is the same mechanism (spec
  0014 §9's `FilterInvalid` on a language-gated twin). Offering a third language in Acme is a
  distribution change, for Ahmad if §14's exact fixture matters.
- **English project only.** Both projects would change the one tenant's languages at once; a
  second tenant and principal for the Arabic project would double the fixture. The flows skip in
  chromium-ar with the reason.

### PC-F251: the pivot's scroll frames: not reached, quarantine kept

`pivot.spec.ts:310` (the brief's :288; the test moved) keeps `@quarantine`, and its Flaky row's
status is unchanged. No product code changed for this item: the one change tried was measured,
showed no gain, and was reverted.

**Measured, production build (CI=1), chromium, `--repeat-each 10 --retries 0 --workers 1`.** Other
slots' Acme e2e runs (their SQL containers were up) shared this machine throughout, so these
numbers are noisier and higher than PC-FB24's (8 of 10 passed there):

| Build | Runs passed | Long tasks over 50 ms per run | Range |
| --- | --- | --- | --- |
| Before (HEAD) | 0 of 10 | 23, 4, 6, 4, 2, 31, 31, 1, 25, 28 (155) | 51 to 200 ms, one of 698 |
| After the change below | 0 of 10 | 38, 33, 41, 18, 29, 31, 47, 6, 52, 36 (331) | 51 to 113 ms |

**What was tried.** The frame's script work is change detection creating the window's newly
rendered cells. The change cut each value cell's views from four to three (one `@if`/`@else if`
block per cell kind instead of nested blocks) and set each cell's precomputed classes as its
`className` instead of through the class-map binding (which splits, diffs and adds each class).
The DOM was identical. Under this load it showed no measurable gain (the after-run was worse, which
is the load moving, not the change), so it was reverted rather than shipped unproven.

**Why it is not reachable in a fix item.** Per frame, a wheel step of a screen replaces nearly the
whole rendered window (about 13 of 21 rows, 18 columns each), so the frame creates and lays out a
few hundred cells. The only large lever is to stop creating them: recycle row and cell views across
scrolls (track by window position, not by member). That changes which DOM node holds the focused
cell as rows move (a moved node loses focus in Chromium), so it reworks the pivot's focus and
roving-tabindex model, beyond a fix item. Recommended: a row of its own for view recycling with
the focus kept on a stable node, measured on an idle machine or the CI runner. A trace-based
measurement on an otherwise idle machine is also needed before any number here is trusted.

### Checks run locally

All on Windows. Every Acme e2e ran with `TELLMA_E2E_SQL=container` (LocalDB is stuck on this
machine), so no LocalDB database was created or dropped.
- E2E package: `run lint` clean (changed lines only were formatted; the two new files whole),
  `run typecheck` clean, `run test` 14 tests pass (6 new reaper tests, 5 container sweep, 3 stale
  databases).
- Acme e2e, run 1: `updates-network.spec.ts -g 412`, chromium and chromium-ar, `--repeat-each 3
  --retries 0`: the 412 flows failed 18 of 18 on one locator (the state's title is a paragraph, not
  a heading); fixed. The banner flow passed 6 of 6. `docker ps` before and after: no pc4 container.
- Acme e2e, run 2: the same plus `tenant-languages.spec.ts`: all 18 runs of the three 412 flows
  passed, and the banner flow 6 of 6. The languages flows failed: Acme offers no third language,
  and two repeats of a serial file ran in parallel workers on the one tenant; fixed (Name2, below
  and above). No pc4 container after.
- Acme e2e, run 3: `tenant-languages.spec.ts`, `roles.spec.ts`, `settings.spec.ts`, chromium and
  chromium-ar, `--repeat-each 3 --retries 0 --workers 1`: 30 passed, 18 skipped (the languages flows
  and the invoicing keys in chromium-ar, by design), 0 failed. No pc4 container after.
- Client pivot, CI=1 production build, chromium, `pivot.spec.ts:310 --repeat-each 10 --retries 0
  --workers 1`: before 0 of 10, after 0 of 10 (table above); the change was reverted, so no client
  file is in the commit and no client gate (lint, typecheck, api, unit, size) applies.
- .NET: `dotnet build` of `Tellma.Distro.Acme.IntegrationTests` (with `Tellma.Distro.Acme`):
  Build succeeded. `dotnet format --verify-no-changes` on `Tellma.Distro.Acme` and
  `Tellma.Distro.Acme.IntegrationTests`: clean. `Tellma.Distro.Acme.Web.Tests`, PR filter,
  `AcmeSampleDataTests`: 10 passed (it pins the development principals against the identity
  seed). `Tellma.Distro.Acme.IntegrationTests`, integration filter, `SampleDataTests`: 16 passed.
  Whole solution `dotnet build Tellma.slnx`: Build succeeded, no warnings.

### What reviewers should examine hardest

- The reaper's lifetime on both systems: it must outlive the host's tree and group, never remove a
  container of another run (it removes the one id it was given), and never linger (it exits once
  it acts, and when nothing listens on its port).
- The older-build 412 flow's timing assertion (≥ 29 s between the two refusals) on a slow runner.
- The languages flows' reset at their start on kept databases, and that no other flow signs in as
  `languages@localhost` or opens tenant 10.

## Review 1

Reviewed 74a3b6e8 by reading the diff, the changed files in full, spec 0024 §5.5-§5.6, §10.5,
§11 and §13, spec 0032 §5.5, §7.5, §13 and §14, PLAN.md §6-§7, the LEDGER rows, D-011, D-517,
D-550 and D-552, PC-208's R1-6 and its fixme-owners table, the client's `TmHttpApi` retry and
verdict code (`tm-http-api.ts`, `tm-api-verdict.ts`), and Playwright 1.61.1's webServer stop
(`playwright/lib/runner/index.js`, `playwright-core/lib/coreBundle.js`). No build or test was run
(D-424); the pc/PC-FB28 CI run on the fix commit was skipped, as usual before integration.
Counts: 0 blocking, 1 major, 5 minor.

Checked and found sound, so not raised:
- **Playwright's Windows stop.** Confirmed in 1.61.1: `attemptToGracefullyClose` throws "Graceful
  shutdown is not supported on Windows", and `killProcess` runs `taskkill /pid <pid> /T /F`; on
  Linux it signals the group (`process.kill(-pid, signal)`), then SIGKILLs the group after the
  15 s `gracefulShutdown` timeout. The root cause is right.
- **The reaper removes only its own container.** It removes by the full id `docker run -d` prints,
  and `parseReaperArgs` refuses anything but 12-64 hex digits, so it cannot hit another slot's or
  run's container, or the next run's same-named one. Outside the tree and group: `detached: true`
  is `setsid` on Linux and `DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP` on Windows. libuv puts a
  detached child in no kill-on-close job, and the launcher has exited, so `taskkill /T` (which
  walks parent ids) does not reach it. libuv creates sockets close-on-exec or non-inheritable,
  so the web host and the Migrator never hold the connection open after the host dies. A
  loopback connection survives sleep. The 6 unit tests are cross-platform (`kill('SIGKILL')` is
  `TerminateProcess` on Windows). `import.meta.main` needs Node 22.18 or 24.2; CI pins 24.
- **PC-F166 against 0024 §5.6.** The newer-build flow checks: one refusal and no retry, the
  inline state with Reload, and a reload onto the latest version. The blocked-download flow
  checks: the failure message, Reload kept enabled, no Reload anyway until the second failure,
  then a plain reload. That is a real check, because an `update()` in its place would fail
  again and never fire `load`. The older-build flow's second refusal runs §5.6's rollback
  tie-break: it comes 30 s after the first, so `tmBuildVerdict` returns null and the worker's
  `none` keeps `server-outdated`. Its title is right to follow §5.6 over the old fixme's.
- **PC-F169's isolation.** No other spec or helper signs in as `languages@localhost` or opens
  tenant 10. `AcmeSampleDataStep` binds the tester alone. `SampleDataTests` covers the tenant and
  the seed tenants' absence of the tester. `AcmeSampleDataTests`' ordered seed comparison
  covers the new principal, appended last on both sides. `staleDatabases` takes tenant 10 from
  `provisions`. CI needs no `--workers 1`: the serial describe is one group under
  `fullyParallel` and `--shard`, a CI retry reruns the group after the failure, not beside it,
  and only `--repeat-each` needs one worker locally. Each flow resets the tenant's languages
  first, and its role name is unique, so reruns on kept databases converge. Name2 for §14's Name3
  is acceptable: Acme offers two languages, and it is the same language-gated `FilterInvalid`
  mechanism. It needs a SPEC-AMENDMENTS row at landing (D-551).
- **PC-F170 dropped.** Correct: no Acme validator raises a confirmation (`confirmation` appears
  only in migrations), and `ImportChunkRows` defaults to 10,000, so a later-chunk warning needs a
  product rule and a host setting. That is not fixture work, and the rule's wording is Ahmad's
  call.
- **PC-F251 reverted.** No client file is in the commit. The quarantine stays, as D-550 requires
  until 10 of 10 pass. The reason, that view recycling reworks the pivot's focus model, is
  plausible and goes to its own row.
- **Code rules.** Docs on every new declaration. Spec citations only in inline comments. No PC ids
  or `plans/` paths in code, names or messages. README updated.

### Findings

**R1-1 (major): the older-build 412 flow waits 30 s of real time in the PR tier, and its two
"nothing happens" assertions cannot fail.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/updates-network.spec.ts:203-221`.
- PLAN.md §6 says wall-clock waits are driven by fake clocks, and go to nightly only when that is
  impossible. This flow waits for the client's real 30 s timer (`setTimeout(120_000)`, a 45 s
  poll) in both chromium and chromium-ar on every PR shard. The suite already drives page timers
  with `page.clock` (dashboard-geometry, refresh-scheduler, support), and `TmHttpApi.#wait` is a
  plain `setTimeout`, so clock control is not shown to be impossible.
- Line 212 asserts "the first refusal shows nothing yet" with `toHaveCount(0)` straight after
  `expect.poll(() => refused.count).toBe(1)`. The handler counts the refusal before it fulfils
  it, so this runs before the page has even received the 412. A regression that showed the
  inline state at once, then retried in the background, still passes: it shows "is being updated"
  after the second refusal too. §10.5 requires the page to stay in its loading state meanwhile,
  and this check does not pin that.
- Line 221's `expect(refused.count).toBe(2)` ("never retried on its own") is equally immediate.
  A second automatic retry would come 30 s later, so it can never fail.
- **Fix:** `await page.clock.install()` before `page.goto('/1')`. After the first refusal, assert
  the error state is absent and the grid's loading state is shown. Then
  `page.clock.fastForward(29_000)`: still no second read. Then `fastForward(1_000)`: the second
  read. After the inline state, `fastForward(60_000)`: the count stays 2. Drop the 120 s timeout
  and the `times` difference. If faked timers turn out to break the page, tag the flow `@nightly`
  with the reason, and still replace lines 212 and 221 with checks made after a real wait.

**R1-2 (minor): a reaper that connects after the host's 15 s wait removes the live run's
container.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/host/acme-e2e-host.mjs:532,556` with
`host/container-reaper.mjs:100,134-136`.
- On timeout the host settles `null` and calls `server.close()`, then carries on with the
  container in use.
- A watcher that starts late (a loaded Windows machine, an antivirus scan of `node.exe`) then
  gets ECONNREFUSED. `watchHost` settles `'refused'`, a state it cannot tell apart from "the host
  is gone", and runs `docker rm -f` on the running SQL Server mid-run.
- The documented fallback ("the run goes on, with the old cleanups only") is therefore false in
  exactly the case it describes, and it fails in the hardest way to diagnose.
- **Fix, one of:**
  - Keep the listener open for the host's life when no watcher has connected yet: close it only
    after the first connection, or `unref` it.
  - Pass the host's pid to the watcher, and on `'refused'` remove the container only when
    `processAlive(pid)` (already in `host/containers.mjs`) is false.
- Add a unit test for the chosen guard.

**R1-3 (minor): the watcher waits on Docker without a limit.**
`host/container-reaper.mjs:136`.
- `spawnSync('docker', ['rm', '-f', id])` has no `timeout`.
- A Docker Desktop that hangs (common after sleep on Windows) leaves an invisible detached
  `node` process running indefinitely, one more per run. That defeats "never linger" in the
  implementer notes.
- **Fix:** pass `timeout: 120_000` (and `killSignal`), and log a timeout as such.

**R1-4 (minor): the container id's fallback is dead, and an unusable id silently disables both
removals.**
`acme-e2e-host.mjs:397`.
- `''.split(...).at(-1)?.trim()` is `''`, not `undefined`, so `?? name` never applies.
- If the last stdout line is not an id (an empty stdout, or a future Docker that prints a notice
  on stdout), the host's cleanup runs `docker rm -f ''`. The launcher then exits 2 on the refused
  argument, and the host waits the full 15 s. Nothing removes the container except the next run's
  sweep.
- **Fix:** take the last line that matches `/^[0-9a-f]{64}$/`, or use `docker run --cidfile`. When
  none matches, keep the host's cleanup by name, skip the reaper and log why. Also check the
  launcher's exit status, rather than waiting 15 s for a launcher that refused its order.

**R1-5 (minor): the drift flow is satisfied by any drift, not the one the fixture creates.**
`specs/tenant-languages.spec.ts:197-202`.
- The flow asserts the banner ("1 permission isn't in effect…") and that the filter text stays.
- Spec 0032 §5.5 gives each drifted row a marker with its reason. The fixture's point is
  `FilterInvalid` on a language-gated twin, but a server that marked the row `VersionUnsupported`,
  or any other code, passes the same assertions.
- **Fix:** assert the Customers row (the one holding `NAME2_FILTER`) carries
  `.tm-role-permissions__marker`, and that its reason (the marker's tooltip, or accessible
  description) starts with "The filter isn't valid".

**R1-6 (minor): the languages flows never run in Arabic, and the reason given is cheap to
remove.**
`specs/tenant-languages.spec.ts:119-121`.
- PLAN.md §6's PR tier runs e2e in en and ar, and spec 0032 §14's RTL rule names every §13 e2e
  in ar. The Arabic texts these flows reach have no e2e coverage: the language confirmation, the
  drift banner's plural and the Name2 field's RTL rendering.
- The stated cost, "a second tenant and principal would double the fixture", is now small. This
  commit made `TenantOfItsOwnAsync` and the provision line generic, so a tenant 11
  (`languages-ar@localhost`, subject `…029`) is:
  - one principal;
  - one `AcmeSampleDataStep` branch;
  - one `[Fact]`;
  - one provision line.
- **Fix:** add that tenant, and pick the tenant and admin by `lang` in place of the skip.
  Alternatively keep the skip and record it as an accepted deviation of PLAN §6 and 0032 §14,
  for Ahmad.

### Responses
- R1-1: fixed. The older-build flow installs `page.clock` before its first page and moves it with `fastForward`; it waits for the first 412 to reach the page, then 28 s on finds one read, no error state and the region still busy; 3 s more brings the one retry and the inline state; 60 s more finds two reads and the state kept. The 120 s timeout and the real 30 s wait are gone (the flow takes about 15 s). Three uncommitted client mutations each failed it at the intended line: no retry (`RETRY_LIMITS['server-outdated'] = 0`) failed "no error state yet"; a 10 s wait failed "reads before the retry is due" (2, not 1); an error state that retries itself after 45 s failed "reads a minute after the state showed" (3, not 2). All restored.
- R1-2: fixed. `listenForReaper` keeps the host's listener open (unref'd) for the host's life, so a watcher that connects after the 15 s wait still finds the host alive and waits; a new unit test covers the late connect (the wait settles with no watcher, the late watcher stays pending, and settles `closed` when the listener closes).
- R1-3: fixed. The removal's `spawnSync` has `timeout: REMOVAL_TIMEOUT_MS` (120 s) and `killSignal: 'SIGKILL'`, and a timeout is logged as such, leaving the container to the next run's sweep.
- R1-4: fixed. `containerId` takes the last stdout line that is a full 64-hex id, else null (unit-tested: pull progress then id, CRLF, empty, notice line, short id); with no id the host removes by name and starts no reaper, saying why. The launcher's exit status is checked, so a refused order is logged at once rather than after 15 s.
- R1-5: fixed. The drift flow checks the saved row has no marker before the language goes, then that its marker's icon is named with the filter-invalid reason (`The filter isn’t valid:` / `عامل التصفية غير صالح:`), besides the banner. The icon is matched as `tm-icon[role="img"]`, since its SVG is an image too.
- R1-6: fixed. Tenant 11, "Acme Languages (Arabic)", administered alone by `languages-ar@localhost` (subject …029), across `AcmeDevelopmentPrincipals`, `AcmeSampleDataStep`, the dev users, `SampleDataTests` (new fact; the seed tenants hold none of the three own-tenant testers) and the READMEs; the flows pick tenant, tester and words by `lang` and lost their skip. Two things the Arabic run needed (deviation): the tenant is provisioned with Arabic as its only language (a new optional `|<languages>` field of `TELLMA_E2E_PROVISION`, passed to that provision run alone as a seed entry under the tenant's id), so the second language toggled is English; and the bootstrapped administrator's tenant preference is the distribution's first language, which outranks the account's, so each flow first stores the project's language in the tenant (`storeLanguage` takes an optional tenant) and checks `html[lang]`.

## Integrate

Follower in the merge train behind PC-FB25 (D-552). Merged origin/platform-core (d5d8626b: PC-FB24, PC-FB27, PC-FB26) as 70600e25, then the leader's pushed head origin/pc/PC-FB25 (4276fd6d9a7d931be31432097a740fafea19369f) as 102e5743.

Conflicts: none; both merges were automatic. Checked by hand where the brief warned: the Acme e2e host, `playwright.config.ts`, `support/acme.ts`, `support/shell.ts` and `support/tenant-languages.ts` take no change from the merged branches; `support/search.ts` gains only a comment (the toolbar fold), and `region`, `isRead` and `errorState`'s locator, which the 412 flows use, are unchanged; the E2E README's two edits (the CSP paragraph, the reaper and languages paragraphs) are in different sections; sample data, seeds and dev users are untouched by the merged branches; ci.yml and nightly-tier.yml come from platform-core alone.

Checks on the merged tree:
- dotnet build Tellma.slnx: Build succeeded, no warnings.
- dotnet format --verify-no-changes on Tellma.Distro.Acme and Tellma.Distro.Acme.IntegrationTests: clean.
- AcmeSampleDataTests: 10 pass. SampleDataTests: 17 pass (LocalDB).
- Acme E2E: lint, typecheck clean; `run test` (the host's unit tests, reaper included) 16 pass.
- Client (PC-FB25's client files differ from platform-core): typecheck and lint pass.
- Acme e2e, TELLMA_E2E_SQL=container, chromium and chromium-ar, --retries 0: updates-network, roles and settings 22 passed, 4 skipped (the language-scoped skips); tenant-languages --workers 1, 4 passed. No pc4 container left after either run.
