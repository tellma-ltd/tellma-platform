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
- **The step fails when a file is not on D:.** With no D: drive everything stays on C: with a warning. No runner without a D:
  drive was seen, so that path has only been read.
- A new last step, "Report on LocalDB", prints the files, the longest creations and the server's own reports of slow file
  operations. It cannot fail a job.

**The runs.** Six dispatches: three allowed by the brief, two more and then one more by the coordinator.

| Run | What it showed |
| --- | --- |
| 51558265168 | LocalDB did not start through a junction to D:. |
| 51558825585 | A bug in my SQL stopped the script. Naming a database's files on D: works. |
| 51559879665 | The default data folder cannot be set: the procedure is denied, the registry values do nothing. |
| 51561179574 | A diagnostic of five routes, the first of them the default on C:. One job started the instance on D: by all four others. In the other, the first route on D: failed, and I cancelled before the rest. I read only the first job's log before the next dispatch. |
| 51564160537 | The registry route without the grant: 0 of 6 jobs started, "OS error 5: Access is denied" on `master.mdf`. |
| 51569393120 | The registry route with the grant, on 2ec1863ff: 6 of 6 started on D:, and every job of the run passed. |

**Durations of the last run**, in seconds, beside the two nightlies:

| Job | 2026-12-23 | 2026-12-24 | This branch |
| --- | --- | --- | --- |
| integration-windows | 1646 | 1915 (failed) | 1226 |
| its `Tellma.Core.IntegrationTests` step | 839 | 1538 (failed) | 520 |
| dotnet-quarantine-windows | 388 | 422 | 436 |
| acme-e2e-windows, shard 1 | 1516 | 1719 | 1677 |
| acme-e2e-windows, shard 2 | 1854 | 1791 | 1895 |
| acme-e2e-windows, shard 3 | 1803 | 1205 | 1676 |
| acme-e2e-windows, long flows | 1614 | 1625 | 1667 |

**`CREATE DATABASE` in the last run.** The older logs hold no such figures, so there is nothing to compare with.

| Job | On D: | In the default folder, on C: |
| --- | --- | --- |
| integration-windows | 207, median 326 ms, longest 2,993 ms | 226, median 1,029 ms, longest 7,228 ms |
| acme-e2e-windows, shards 1, 2, 3 | 0 | 8 in each, longest 998, 732 and 1,153 ms |
| acme-e2e-windows, long flows | 0 | 12, longest 4,615 ms |
| dotnet-quarantine-windows | 0 | 0 (no test is quarantined) |

No server reported a file operation over 15 seconds.

**What this does not prove.** The stall comes and goes, and this is one run. It shows that the files moved and that the suites
pass there, not that the stall is gone. #62 and #24 should stay open until some nightlies have passed.

**The seeding statement that timed out.** Nothing of ours could have held it, from the code. The tenant database belongs to
that test class alone, and the failing test was the first of its class to report. The fixture builds a service provider with no
host, so no job poller or other background service starts. The statement is five inserts in one batch. Other classes' tests
took 20 to 72 seconds at that time in the log, which points at the server as a whole. There was nothing to fix.

**Tests.** `SqlDatabaseCreationTests.The_statement_names_the_files_in_a_given_folder` failed with the folder ignored (its two
cases that name one). `SqlDatabaseCreationServerTests.The_folder_variable_places_a_new_databases_files`, on a container, failed
with the variable not read. The script has no automated test: its SQL, its failure on a stray file and its refusal to run
outside GitHub were run by hand, against a container with the LocalDB commands stubbed.

### PC-F394: the invitation tests that raced the send's record

**What was wrong.** The mail is captured before the dispatcher writes the outcome to the row. A test that went on at once could
read `Pending`, or have its own `ExpectsDeliveryEvents` overwritten.

**The fix.** `InviteAsync` in `InvitationDeliveryStatusApiTests` waits until the invitation's `SentUtc` is set, for at most
100 polls of 50 ms, as `InvitationDispatchSweepTests` already does. This covers every test of the file.

**Seen failing.** With a temporary delay of 1.5 s in the recorder and no wait, two tests failed with `Pending`:
`A_delivered_invitation_reports_what_the_provider_said` and its neighbour
`An_invitation_sent_by_a_transport_that_reports_nothing_says_so`. With the wait and the same delay, all six passed.

**The neighbours.** `InvitationDispatchSweepTests` waits already. `DeliveryEventTests` writes its own rows.
`InvitationGenderTests` reads only the mail. The outbox's integration tests run each job through `JobPollDriver.PollOnceAsync`
and read the row after it returns. None has the race.

### PC-F395: the recovery reload's test that counted aborts

**What was wrong.** The test expected more than one aborted request. That says nothing about which file was lost, and a file asked
for twice counts twice.

**What the test can rely on.** Its reload needs two losses: a chunk of the page, or nothing fails, and the update service's
entry point, or the update check answers and another path reloads. In 40 recorded runs the page made the same five requests: the
entry point four times and one of the four dropped on-demand chunks once.

**The fix.** The helper returns the paths it dropped. The test asserts that the entry point was aborted, and at least one of
the dropped on-demand chunks. The checks of one reload, the landed page and the mark are unchanged.

**Proof.** 40 of 40 in English and 40 of 40 in Arabic, with `--retries 0 --repeat-each 40`, on Windows. On a build whose
recovery ignores a lost update service, this test failed and the file's other four passed.

**The sighting itself is not explained.** It was on the build of 2026-12-20, which asked for the entry point once per document. The
kept trace is of the passing retry, so which of the two files was missing is unknown. Today's build asks four times. Had either
file been missing then, the new assertion would fail too, but it would name the file. I could not reproduce it: four
recorded runs with the page's CPU slowed six times made the same five requests. At twenty times the test ran out of time.

## Deviations and open choices

1. **Some databases stay on C:.** The brief asked for every database `CREATE DATABASE` makes. Those the migrator or EF Core
   creates name no file and go to LocalDB's default folder, which cannot be changed: 226 of 433 in integration-windows, and all
   of the browser suite's. Moving them needs product code or databases made ahead of the host. The coordinator accepted this.
2. **Six dispatches instead of three**, each past the third with the coordinator's agreement.
3. **A comment in `localdb.ps1` says more than was seen.** At `Set-Folders` it says that the rights to a new folder on D: "can
   differ between runners". The six runners of the last run listed the same rights: full for Administrators and SYSTEM, read and
   create for Users. Why one diagnostic job started without the grant is not known. I left the comment, so that the proof run
   stands on the file as it is. Suggested text: "and a new folder on D: gives those rights to administrators only".

**Spec sentences to change:** none.

## Sizes

No client library or app source changed, so no bundle changed.

## Checks

The code checked is 2ec1863ff; only this file came after it. "Build succeeded" was read before each .NET run.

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

**Not run:** the client projects' unit tests, since no client project changed; the rest of the two integration projects here
(the nightly ran `Tellma.Core.IntegrationTests` on LocalDB); the pull-request tier.

## What to examine hardest

- **Whether the grant is the cause.** 0 of 6 without it and 6 of 6 with it, on one image, but one diagnostic job started without
  it, by routes that included the final one.
- **The registry value stays changed for the rest of the job.** Any later tool that asks Windows, not `LOCALAPPDATA`, for the
  local application data gets the folder on D:.
- **`TELLMA_TEST_SQL_DATA` in the server test** is set for the whole process while one database is made.
- **The wait of PC-F394** gives up after about five seconds, as its older sibling does.

## Review 1

### Findings

### Responses
