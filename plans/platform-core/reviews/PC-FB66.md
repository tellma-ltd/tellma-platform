# PC-FB66: Three flaky tests whose cause is known

## Implementer notes

PC-FB66 is a fix batch of three items: **PC-F393** (#62, #24), **PC-F394** (#48) and **PC-F395** (#111).
Base b18442108. No library or app source changed, no time limit was raised, and no `docs/` file changed. ARCHITECTURE.md
says nothing that this batch contradicts, so it needed no edit.

### PC-F393: LocalDB's files off the runners' C: drive

**What was wrong.** LocalDB keeps its files on C:, where a runner's file operations at times stall. `ci.yml` does not start
LocalDB.

**The fix.** `eng/localdb/localdb.ps1` replaces the copied steps in `integration-windows`, `dotnet-quarantine-windows` and
`acme-e2e-windows`:

- **The instance, tempdb included, is made on D:.** LocalDB has no setting for its folder. It asks Windows for the account's
  local application data, so the script points that registry value (`User Shell Folders`, `Local AppData`) at D: and makes the
  instance again. No environment variable of the tools changes.
- **The account itself is given every right to `D:\localdb`**, inherited. Without this the server was refused `master.mdf`.
- **The fixtures' databases go to `D:\localdb\databases`.** The script sets `TELLMA_TEST_SQL_DATA`, and `SqlDatabaseCreation`
  then names both files there. Unset, its statement is what it was.
- **The Acme suites' databases go there too** (fix 1). `AcmeMigrator` creates the databases a `migrate` or `provision` needs,
  empty, before the run; a test of the creation itself opts out with `DatabaseFolder = null`. The browser suite's host does the
  same with `sqlcmd` (`host/database-files.mjs`). No product code changed.
- **The step fails when a file is not on D:.** With no D: drive everything stays on C: with a warning. No runner without a D:
  drive was seen, so that path has only been read.
- A new last step, "Report on LocalDB", prints the files, the longest creations and the server's own reports of slow file
  operations. It cannot fail a job.

**By sighting**, where the databases that failed were and are:

| Sighting | Its databases before fix 1 | Now |
| --- | --- | --- |
| #24, `BlobTests` (post-login timeout on the catalog) | C: | D: |
| #62, `TenantStateTests` (same timeout) | C: | D: |
| #62, `SampleDataTests` (503 on the first tenant request) | C: | D: |
| #62, acme-e2e-windows shard 1 (post-login timeout while provisioning) | C: | D: |
| #62, `TenantScopeTests` | D: | D: |
| #62, `ClientSyncTests` | D: | D: |

**The runs.** Seven dispatches: three allowed by the brief, then two, one and one by the coordinator.

| Run | What it showed |
| --- | --- |
| 51558265168 | LocalDB did not start through a junction to D:. |
| 51558825585 | A bug in my SQL stopped the script. Naming a database's files on D: works. |
| 51559879665 | The default data folder cannot be set: the procedure is denied, the registry values do nothing. |
| 51561179574 | A diagnostic of five routes, the first of them the default on C:. One job started the instance on D: by all four others. In the other, the first route on D: failed, and I cancelled before the rest. I read only the first job's log before the next dispatch. |
| 51564160537 | The registry route without the grant: 0 of 6 jobs started, "OS error 5: Access is denied" on `master.mdf`. |
| 51569393120 | The registry route with the grant, on 2ec1863ff: 6 of 6 started on D:, and every job of the run passed. |
| 51589216800 | Fix 1, on e855008f7: 6 of 6 started on D: again. The four acme-e2e-windows jobs failed by a fault of mine; every other job passed, integration-windows with the Acme databases on D: included. |

**The fault in that run.** The browser suite's host stopped with "sql is not defined": the new function read a constant of another
block. It runs only with `TELLMA_TEST_SQL_DATA` set, and I had not run the host with it set. The function now takes what it needs as
arguments and has tests of its own, and the E2E package's `typecheck` covers `host/*.mjs`, where the same fault is an error (seen).
The unmodified host was then run here with the variable set. LocalDB was stopped on this machine and was left alone, so
`sqllocaldb`, the pipe and the connection string were stubbed to a container; the statements ran for real. The other code that
the variable turns on, `localdb.ps1` and `AcmeMigrator`, ran in that nightly.

**Durations**, in seconds, beside the two nightlies:

| Job | 2026-12-23 | 2026-12-24 | 51569393120 | 51589216800 |
| --- | --- | --- | --- | --- |
| integration-windows | 1646 | 1915 (failed) | 1226 | 1651 |
| its `Tellma.Core.IntegrationTests` step | 839 | 1538 (failed) | 520 | 813 |
| its Acme step | not read | not read | 362 | 405 |
| dotnet-quarantine-windows | 388 | 422 | 436 | 438 |
| acme-e2e-windows, shard 1 | 1516 | 1719 | 1677 | failed |
| acme-e2e-windows, shard 2 | 1854 | 1791 | 1895 | failed |
| acme-e2e-windows, shard 3 | 1803 | 1205 | 1676 | failed |
| acme-e2e-windows, long flows | 1614 | 1625 | 1667 | failed |

integration-windows took as long in the last run as before the batch, its core step included, which fix 1 does not touch. So
the 1226 of the run before says little about the drive: the runners differ as much.

**`CREATE DATABASE`.** The logs before this batch hold no such figures, so there is nothing to compare with. In run 51569393120:

| Job | On D: | In the default folder, on C: |
| --- | --- | --- |
| integration-windows | 207, median 326 ms, longest 2,993 ms | 226, median 1,029 ms, longest 7,228 ms |
| acme-e2e-windows, shards 1, 2, 3 | 0 | 8 in each, longest 998, 732 and 1,153 ms |
| acme-e2e-windows, long flows | 0 | 12, longest 4,615 ms |
| dotnet-quarantine-windows | 0 | 0 (no test is quarantined) |

In run 51589216800, after fix 1:

| Job | On D: | In the default folder, on C: |
| --- | --- | --- |
| integration-windows | 340, median 307 ms, longest 2,125 ms | 101, median 603 ms, longest 1,907 ms |
| acme-e2e-windows, all four | 0 (stopped before) | 0 (stopped before) |
| dotnet-quarantine-windows | 0 | 0 |

Of the 101, 14 are Acme's: the three tests that opt out and the comparison test's own side. The other 87 are the core suites',
mostly the migrator's own tests. No server reported a file operation over 15 seconds in either run.

**What this does not prove.** The stall comes and goes, and this is one run. It shows that the files moved and that the suites
pass there, not that the stall is gone. #62 and #24 should stay open until some nightlies have passed.

**The seeding statement that timed out.** Nothing of ours could have held it, from the code. The tenant database belongs to
that test class alone, and the failing test was the first of its class to report. The fixture builds a service provider with no
host, so no job poller or other background service starts. The statement is five inserts in one batch. Other classes' tests
took 20 to 72 seconds at that time in the log, which points at the server as a whole. There was nothing to fix.

**Tests.** `SqlDatabaseCreationTests.The_statement_names_the_files_in_a_given_folder` failed with the folder ignored (its two
cases that name one). `SqlDatabaseCreationServerTests.The_folder_variable_places_a_new_databases_files`, on a container, failed
with the variable not read. `MigratorTests.Databases_made_ahead_of_the_run_end_up_with_the_settings_of_the_migrator_s_own`
compares a catalog, a seed's database and a provisioned one, each made both ways: every column of `sys.databases` but the
name, ids, dates and log-reuse wait, the files' growth and limits, the query store, the scoped configuration, and the principals
with their permissions. On a container they are equal. It failed with the harness setting another recovery model (`recovery_model`
1 against 3). `host/database-files.test.mjs` pins the host's statements.

The script has no automated test. These were run by hand, against a container with the LocalDB commands stubbed: its SQL; its
failure on a stray file and on an instance that is not deleted; its refusal without GitHub, and with GitHub but not on a hosted
runner; and `report` with no trace and with no server, where it still prints the slow-file reports.

### PC-F394: the invitation tests that raced the send's record

**What was wrong.** The mail is captured before the dispatcher writes the outcome to the row. A test that went on at once could
read `Pending`, or have its own `ExpectsDeliveryEvents` overwritten.

**The fix.** `InviteAsync` in `InvitationDeliveryStatusApiTests` waits until the invitation's `SentUtc` is set, for at most
100 polls of 50 ms, as `InvitationDispatchSweepTests` already does. This covers every test of the file.

**Seen failing.** With a temporary delay of 1.5 s in the recorder and no wait, two tests failed with `Pending`:
`A_delivered_invitation_reports_what_the_provider_said` and its neighbour
`An_invitation_sent_by_a_transport_that_reports_nothing_says_so`. With the wait and the same delay, all six passed.

**The neighbours.** `InvitationDispatchSweepTests` waits already. `DeliveryEventTests` writes its own rows.
`InvitationGenderTests` reads only the mail. `InvitationReturnUrlTests` reads only `ReturnUrl`, `InvitationExistingOnlyTests`
expects no row, and Acme's `UserIdentityTests` polls until `Sent`. The outbox's integration tests run each job through `JobPollDriver.PollOnceAsync`
and read the row after it returns. None has the race.

### PC-F395: the recovery reload's test that counted aborts

**What was wrong.** The test expected more than one aborted request. That says nothing about which file was lost, and a file asked
for twice counts twice.

**What the test can rely on.** Its reload needs two losses: a chunk of the page, or nothing fails, and the update service's
entry point, or the update check answers and another path reloads. In 40 recorded runs the page made the same five requests: the
entry point four times and one of the four dropped on-demand chunks once.

**What changed.** The helper returns the paths it dropped. The test asserts that the entry point was aborted, and at least one of
the dropped on-demand chunks. The checks of one reload, the landed page and the mark are unchanged.

**Proof.** 40 of 40 in English and 40 of 40 in Arabic, with `--retries 0 --repeat-each 40`, on Windows. On a build whose
recovery ignores a lost update service, this test failed and the file's other four passed.

**#111 stays open: this does not fix the flake.** The new assertions need two different files, so any run that failed the old
one (one abort) fails them too. They prove the test's premise; they do not make it hold.

What is known of the sighting: one abort, one reload, the page landed. It was on the build of 2026-12-20, which asked for the
entry point once per document; today's asks four times. The kept trace is of the passing retry, so which file was missing is
unknown. I could not reproduce it: four recorded runs with the page's CPU slowed six times made the same five requests, and at
twenty times the test ran out of time.

*Not the HTTP cache.* A worker's fetch that the browser's HTTP cache answers would never reach the test's route. The cache does
hold the files: all 263 chunks of the worker's cache answered `only-if-cached`. But with a route installed, the same fetch reached
the route and failed in all three modes tried (`default`, `force-cache`, `only-if-cached`), and answered from the cache again once
the route was gone. Playwright turns the cache off for each session it intercepts. For a worker that starts after the route I only
read that in Playwright's source. So the helper does not empty that cache.

*The next failure explains itself.* Whatever expectation fails, the test attaches `lost-chunks`: the aborted paths, the dropped
ones, the number of navigations, and for each dropped file who asked for it (page or worker) and what answered.

## Deviations and open choices

1. **Some databases stay on C:.** The brief asked for every database `CREATE DATABASE` makes. Those that the migrator or EF Core
   creates itself go to LocalDB's default folder, which cannot be changed. After fix 1 these are the databases of the tests that
   pin that creation, and those of core suites that start from no database (counted in the table above).
2. **Seven dispatches instead of three**, each past the third with the coordinator's agreement.

**Spec sentences to change:** none.

## Sizes

No client library or app source changed, so no bundle changed.

## Checks

The first table is of 2ec1863ff, the second of fix 1. "Build succeeded" was read before each .NET run.

| Check | Result |
| --- | --- |
| Solution build | no warning, no error |
| `dotnet format` on the four changed C# files | clean |
| `Tellma.Core.Testing.Tests`, in full, on a container | 191 passed, 1 skipped (a blob test this batch does not touch) |
| `Tellma.Identity.IntegrationTests`, the `Api` classes, on a container | 67 passed |
| `Tellma.Core.IntegrationTests`, the `Outbox` classes and `ClientSyncTests`, on a container | 57 passed |
| `recovery-reload.spec.ts`, English and Arabic, on a container | 10 passed, and the changed test 80 of 80 |
| E2E package: typecheck, lint | clean |
| Client: `lint`, `lint:test`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | clean |
| Acme client: unit tests, Release build with budgets | 55 passed; built |
| Nightly on 2ec1863ff, every job | passed |

| Check of fix 1 | Result |
| --- | --- |
| Solution build | no warning, no error |
| `dotnet format` on the changed C# files | clean |
| `Tellma.Core.Testing.Tests`, in full, on a container | 191 passed, 1 skipped |
| `Tellma.Distro.Acme.IntegrationTests` with `TELLMA_TEST_SQL_DATA` set to a folder of the container | 66 passed; 124 databases in the folder and, late in the run, 14 in the default one, all of tests that opt out or compare |
| Its `MigratorTests` with the variable unset | 10 passed |
| `recovery-reload.spec.ts`, English and Arabic, on a container | 10 passed |
| The browser suite's host with the variable set, LocalDB stubbed to a container; `recovery-reload.spec.ts` on it | 8 databases made in the folder, none in the default one; 5 passed (English) |
| E2E package: typecheck with the host's scripts, lint, its own tests | clean; 22 passed |
| Nightly on e855008f7 | four jobs failed by the host's fault, the rest passed |

**Not run after fix 1:** the four acme-e2e-windows jobs with the corrected host, which the nightly on the joined branch runs;
the real `sqlcmd` over LocalDB's pipe from the host (`localdb.ps1` makes the same call on the runners).

**Not run:** the client projects' unit tests, since no client project changed; the rest of the two integration projects here
(the nightly ran `Tellma.Core.IntegrationTests` on LocalDB); the pull-request tier.

## What to examine hardest

- **Whether the grant is the cause.** 0 of 6 without it and 6 of 6 with it, on one image, but one diagnostic job started without
  it, by routes that included the final one.
- **The registry value stays changed for the rest of the job.** Any later tool that asks Windows, not `LOCALAPPDATA`, for the
  local application data gets the folder on D:.
- **The databases made ahead of the migrator.** Only the tests that opt out and the comparison run what the product does from no
  database at all when the variable is set, as on the Windows runners. Unset, as in the pull-request tier, nothing changed.
- **`TELLMA_TEST_SQL_DATA` in the server test** is set for the whole process while one database is made.
- **The wait of PC-F394** gives up after about five seconds, as its older sibling does.

## Review 1

### Findings

Read by diff, sources and the logs of runs 51561179574, 51564160537 and 51569393120. Nothing was built or run here (D-424).
0 blocking, 2 major, 6 minor.

**R1-1 (major): most of the recorded LocalDB failures are in databases that this change leaves on C:.**
`eng/localdb/README.md:28`, `distributions/acme/test/Tellma.Distro.Acme.TestSupport/AcmeMigrator.cs:178`.
Deviation 1 counts the databases left on C: (226 of 433). It does not say that they are the ones that failed. By sighting:

| Sighting | Its databases now |
| --- | --- |
| #24, `BlobTests` (post-login timeout on the catalog) | C: (made by the migrator) |
| #62, `TenantStateTests` (same timeout) | C: |
| #62, `SampleDataTests` (503 on the first tenant request) | C: |
| #62, acme-e2e-windows shard 1 (post-login timeout while provisioning) | C: |
| #62, `TenantScopeTests` | D: (`CreateEmptyCatalogAsync` uses the helper) |
| #62, `ClientSyncTests` (the one D-610 names) | D: |

*Failure scenario:* C: stalls while an Acme test opens its catalog or a tenant database, and the job goes red as in #24. Only
`master` and tempdb moved for those tests. The last run shows the gap: on C: the median creation took 1,029 ms and the longest
7,228 ms, against 326 and 2,993 on D:.
*Fix:* the note says that moving them needs product code or databases made ahead of the host. The second needs test code only.
The migrator takes an existing empty database as a fresh one: `MigrateCommand.cs:136-150` decides that by the schema, not by who
made it, and `TenantMigration.cs:80-86` prepares both alike. So `AcmeMigrator` can create its catalog and its tenants' databases
through `SqlDatabaseCreation` before `migrate` when `TELLMA_TEST_SQL_DATA` is set. A test that pins the creation itself must
opt out, such as the collation ones. The e2e host can do the same for its fixed names. If that is too much for this window, state
the table above in the notes, and keep #24 open as not addressed, not as waiting for proof.

**R1-2 (major): PC-F395's new assertions are stricter than the old one, so the flake is not fixed.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/recovery-reload.spec.ts:308-309`.
The old check was `aborted.length > 1`. The new ones need the entry point's path and an on-demand chunk's path, which are two
different files, so they imply at least two aborts. Every run that failed the old check fails the new ones.
*Failure scenario:* the sighting of #111 (one abort, one reload, the page landed) comes back and the test is red again. The notes
say this as a possibility ("would fail too"); it is certain. Asking for the entry point four times instead of once does not help
when that file is the one never aborted.
The assertions themselves are right. They prove the premise, and the test still fails when the product does not reload, since the
picker never shows. What is wrong is calling the item fixed.
*Fix:* keep the assertions and leave #111 open, with what is now known. Make the next failure explain itself: attach `dropped` and
`aborted` to the test, since line 309 prints only an empty array. Record also whether the worker's fetch of the missing file
reached the route or was answered elsewhere. One candidate is the browser's HTTP cache, since the helper empties only Cache
Storage. I could not settle that by reading.

**R1-3 (minor): `report` loses the slow-file section whenever the trace is missing.** `eng/localdb/localdb.ps1:202, 217`.
`start` treats a trace that could not be set up as a warning (line 181). `report` then reads the trace first, and
`fn_xe_file_target_read_file` raises an error when no file matches, so the script stops before it prints the server's reports of
slow file operations. Those reports are what the step is for. The same happens when the instance no longer starts.
*Failure scenario:* a runner with no D: drive, where nothing grants the account rights to `C:\localdb`. The trace may be refused,
and the job that can stall is the one that reports nothing. (That refusal is from reading; no such runner was seen.)
*Fix:* read the error logs first, which needs no server, and put the creations query in a `try` that prints a warning.

**R1-4 (minor): four statements in the documentation are not true, or leave something out.**
- `eng/localdb/README.md:31`: "A new folder on D: may give no others". The logs show that it gives Users read and create. What it
  does not give is the right to change files that the administrators group owns, hence the refusal on `master.mdf`.
- `eng/localdb/localdb.ps1:123-125`: the comment the notes already name, "can differ between runners". The suggested replacement
  ("gives those rights to administrators only") is right for changing files. Say so in both places.
- `.github/workflows/nightly-tier.yml:179`: "The step fails when a file is not there". With no D: drive it does not: it warns, and
  the job is green with nothing moved. The script's own help (`start`: "fails when a file is not there") has the same gap.
- `eng/localdb/README.md:39-41` lists what keeps its place, not what moves. Anything that asks Windows for the folder now gets D:,
  the product included: the default blob folder (`FileSystemBlobStoreDefaults.cs:56`) and the identity engine's development
  certificates (`DevelopmentCertificateSource.cs:57`). That is harmless here, but the next reader needs it.

**R1-5 (minor): `Invoke-Tool` does not detect a failure of `sqllocaldb`, and `Test-Instance` is always true.**
`eng/localdb/localdb.ps1:51-58, 94-96, 157-167`.
`sqllocaldb` exits 0 when it fails. In run 51564160537 "Start of LocalDB instance ... failed" was printed as output, not thrown,
and every `start` of run 51569393120 prints "Stop ... failed" and "Delete ... failed: The specified LocalDB instance does not
exist". `sqllocaldb info` lists the automatic instance even when it was never made, so `Test-Instance` said it exists. As a result
the `create` branch never runs, each good job opens with two false failures, and a real failure to delete goes on in silence. The
check of the files' places still catches that last case, so no job passes with an instance on C: that way.
*Fix:* decide from what the tool prints, or from whether the instance's folder exists. Drop the dead branch, and say in the comment
that the exit code tells nothing for this tool.

**R1-6 (minor): the guard admits a developer's machine that runs a self-hosted runner.** `eng/localdb/localdb.ps1:149`,
`eng/localdb/README.md:19-20`. `GITHUB_ACTIONS` is `true` on self-hosted runners too, and in tools that run workflows locally.
There `start` would delete the developer's instance, change the account's shell folder for good and restore neither.
*Fix:* also require `$env:RUNNER_ENVIRONMENT -eq 'github-hosted'`.

**R1-7 (minor): the check that a drop leaves no files can pass without looking.**
`test/core/Tellma.Core.Testing.Tests/Sql/SqlDatabaseCreationServerTests.cs:95`. It expects 0 rows from
`dm_os_enumerate_filesystem` and never shows that the same query finds the two files while the database exists. A pattern or path
that the function does not match on Linux gives 0 as well.
*Fix:* run the same count before the drop and expect 2.

**R1-8 (minor): the notes' list of neighbours for PC-F394 is incomplete.** `plans/platform-core/reviews/PC-FB66.md`, "The
neighbours". It leaves out `InvitationReturnUrlTests` and `InvitationExistingOnlyTests`, which read invitation rows, and
`UserIdentityTests` of the Acme suite, which reads the delivery state. I read all three: the first reads only `ReturnUrl`, the
second expects no row, and the third polls until `Sent`. None has the race, so only the note needs the addition.

**Read and found sound.** The grant is limited to `D:\localdb` and the account's own SID. A second `start` in a job makes the
instance again, and a full or refused D: fails the step. The script's last native command succeeds on every good path, so the exit
code is right, and `continue-on-error` with a time limit keeps `report` from turning a job red. `CREATE DATABASE` is unchanged with
the variable unset. Quotes and spaces in the path, characters no file name holds, and Linux paths are handled. A retry follows only
1807, which leaves no file. PC-F394's wait reads the one `UPDATE` that writes `SentUtc` with the state and the delivery flag, so it
proves what the tests need, and its bound is its sibling's. No time limit was raised and no assertion was dropped.

### Responses

- **R1-1: fixed, the browser suite's host included.** `AcmeMigrator` creates the databases ahead when the variable is set. Three
  tests opt out: the migration from an empty server, the collation one, and the provisioning one that asserts the new database's
  collation. The comparison test is described above. The host's part is one call and a tested module, away from what PC-FB65
  changes; its first version was broken, as the notes say. The sighting table is in the notes, updated. `package.json`'s `test` line will conflict with PC-FB63's,
  which adds a file to the same list: keep both.
- **R1-2: done, and #111 stays open.** The assertions are unchanged. The test attaches what was lost, what was asked for, by whom,
  and what answered; seen in the output of a run made to fail. The HTTP cache is not the cause: with a route installed it does
  not answer. The notes give the experiment, and no longer call the item fixed.
- **R1-3: fixed.** The error logs are read first, without the server. The rest is in a `try` that ends in a warning. `report` also
  says when there is no trace, where it would have printed zero creations.
- **R1-4: fixed, all four statements.** Deviation 3 is gone with the comment it was about.
- **R1-5: fixed.** Whether there is an instance to delete is read from its `master.mdf`, in the account's own folder and on D:. A
  file that is still there after the delete fails the step. The `create` branch is gone, since `start` makes a missing automatic
  instance, as every job of the last run showed. The comment says that neither the exit code nor the list tells anything.
- **R1-6: fixed.** The guard also requires `RUNNER_ENVIRONMENT` to be `github-hosted`.
- **R1-7: fixed.** The same count finds two files before the drop.
- **R1-8: fixed.** The three classes are in the notes.
