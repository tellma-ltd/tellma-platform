# LocalDB on the Windows runners

`localdb.ps1` starts SQL Server LocalDB for the nightly tier's Windows jobs (`integration-windows`,
`dotnet-quarantine-windows` and `acme-e2e-windows` in `.github/workflows/nightly-tier.yml`) with its
files on the runner's D: drive.

File operations on a runner's C: drive, the system drive, at times stall for minutes. LocalDB keeps
its files there, so a `CREATE DATABASE`, a commit or a login then waits past the time limit of
whichever test needs it, and a different test fails each time.

## Running

```powershell
./eng/localdb/localdb.ps1 start    # installs LocalDB if the image lacks it, makes the instance on D: and checks it
./eng/localdb/localdb.ps1 warm     # starts it again after an idle stop, and waits until it answers
./eng/localdb/localdb.ps1 report   # where the files are, the longest creations, the server's own slow-file reports
```

`start` deletes the `MSSQLLocalDB` instance and changes a setting of the account, so it refuses to run
anywhere but on a runner that GitHub hosts: a self-hosted one may be a developer's machine. It needs
PowerShell 7, and it is for Windows only, as LocalDB is.

## What goes where

| Files | Where | How |
| --- | --- | --- |
| The instance: `master`, `model`, `msdb` and tempdb | `D:\localdb\AppData\Local\…` | LocalDB asks Windows for the account's local application data and makes the instance under it. The script points that folder at D: (the `Local AppData` value of the account's `User Shell Folders` registry key) and makes the instance again. |
| Databases the test fixtures create | `D:\localdb\databases` | The script sets `TELLMA_TEST_SQL_DATA` for the later steps, and the shared `SqlDatabaseCreation` (`test/shared/Tellma.Testing.Support`) names the files there. |
| The Acme suites' databases | `D:\localdb\databases` | The migrator names no files, so the test harness (`AcmeMigrator`) and the browser suite's host create them there, empty, before the migrator runs. It takes an empty database as one of its own, and a test pins that it leaves both kinds with the same settings. |
| Databases that the migrator or EF Core creates itself: those of the tests of that creation, and of the core suites that start from no database | C:, in the account's profile folder | LocalDB's default folder, which the script cannot change. Their tempdb is on D: all the same. |

LocalDB runs the server with a restricted copy of the account's token, in which rights that the account
has only as an administrator do not count. A new folder on D: lets every user read and create files, but
the files belong to the administrators group, and only administrators may change them. The server is then
refused its own files ("OS error 5: Access is denied" on `master.mdf`). So `start` first gives the
account itself every right to `D:\localdb`. It prints the permissions it found, and when the instance
does not start, those of the instance's files.

`start` fails when a file of the instance, or of a database it makes to try the folder, is not under
`D:\localdb`. On a runner with no D: drive everything stays on C:, with a warning and no failure.

`LOCALAPPDATA` and `USERPROFILE` keep their values, so pnpm, NuGet and Playwright find their caches, and
the development certificate stays in the account's store. Every later process that opens
`(localdb)\MSSQLLocalDB` finds the instance on D:, since it looks the folder up in the same place.

Whatever else asks Windows for the folder, as .NET's `Environment.SpecialFolder.LocalApplicationData`
does, gets the one on D: too for the rest of the job. That includes the product: a host with no folder
of its own configured keeps its blobs, and the identity engine its development certificates, there.

## What does not work

Each was tried on a runner, with LocalDB 17.0.4025:

- Moving tempdb alone (`ALTER DATABASE [tempdb] MODIFY FILE`). The statement succeeds, and at the next
  start LocalDB has tempdb in the instance's folder again.
- A default folder for new databases: `xp_instance_regwrite` is denied, and the `DefaultData` and
  `DefaultLog` registry values change nothing.
- `USERPROFILE` set to a folder on D:. The instance is made there, but only processes with the same
  value find it, and Node takes the folder for the account's home.
