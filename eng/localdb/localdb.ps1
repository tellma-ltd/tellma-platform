#Requires -Version 7.0
<#
.SYNOPSIS
    Starts SQL Server LocalDB on a GitHub Windows runner with its files off the C: drive.

.DESCRIPTION
    The nightly tier's Windows jobs run their suites against LocalDB's MSSQLLocalDB instance. Left to
    itself the instance keeps every file on C:, the runner's system drive, whose file operations at
    times stall for minutes, and a stalled CREATE DATABASE, commit or login then runs into a time
    limit of the test that waits for it. This script makes the instance on D: instead, tempdb and the
    other system databases included, and names a folder there for the databases the test fixtures
    create. README.md beside it explains how, and which databases stay on C:.

.PARAMETER Action
    start   Installs LocalDB when the runner's image lacks it, makes the instance on D: and starts it,
            and fails when a file is not there. It deletes an instance made earlier and changes a
            setting of the account, so it refuses to run anywhere but on a GitHub runner.
    warm    Starts the instance again, which stops itself after a few idle minutes, and waits until it
            answers a query.
    report  Prints where the files are, the longest database creations and the file operations the
            server itself reported as slow.

.EXAMPLE
    ./eng/localdb/localdb.ps1 start
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('start', 'warm', 'report')]
    [string] $Action
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

# The instance the suites' connection strings name: (localdb)\MSSQLLocalDB.
$Instance = 'MSSQLLocalDB'

# Everything goes to D:. A runner without one keeps LocalDB's own places on C:, which `start` warns of.
$Moved = [System.IO.DriveInfo]::new('D').DriveType -eq 'Fixed'
$Root = $Moved ? 'D:\localdb' : "$env:SystemDrive\localdb"

# The account's local application data as LocalDB sees it, the instance's own folder under it, and the
# folder for the databases the test fixtures create.
$LocalAppData = $Moved ? "$Root\AppData\Local" : $env:LOCALAPPDATA
$InstanceFolder = "$LocalAppData\Microsoft\Microsoft SQL Server Local DB\Instances\$Instance"
$DatabaseFolder = "$Root\databases"

# --- The tools ---

# Runs a command-line tool and returns what it printed; throws when it fails.
function Invoke-Tool([string] $Tool, [string[]] $Arguments) {
    $output = & $Tool @Arguments 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        throw "$Tool $($Arguments -join ' ') failed (exit $LASTEXITCODE): $output"
    }
    return $output.TrimEnd()
}

# Runs statements against master and returns the lines they print, a row's columns separated by '|'.
# The instance's pipe, which changes at each start, serves either sqlcmd (the ODBC one or the Go one).
function Invoke-Sql([string] $Sql) {
    $pipe = [regex]::Match((Invoke-Tool sqllocaldb @('info', $Instance)), 'np:\S+').Value
    if (-not $pipe) { throw "The $Instance instance is not running." }
    $output = Invoke-Tool sqlcmd @('-S', $pipe, '-E', '-d', 'master', '-l', '30', '-b', '-h', '-1', '-W', '-s', '|', '-Q', "SET NOCOUNT, QUOTED_IDENTIFIER ON; $($Sql -replace '\s*\r?\n\s*', ' ')")
    return @($output -split '\r?\n' | Where-Object { $_.Trim() })
}

# The runner's image may lack either tool. An installer's PATH change does not reach this shell, and
# LocalDB's folder names the SQL Server version, so its tool is located and its folder added for this
# step and the later ones.
function Install-Tools {
    if (-not (Get-Command sqllocaldb -ErrorAction SilentlyContinue)) {
        choco install sqllocaldb --no-progress -y
        $tool = Get-ChildItem "$env:ProgramFiles\Microsoft SQL Server\*\Tools\Binn\SqlLocalDB.exe" | Select-Object -First 1
        if (-not $tool) { throw 'SqlLocalDB.exe was not found after its install.' }
        $env:PATH += ";$($tool.DirectoryName)"
        Add-Content -Path $env:GITHUB_PATH -Value $tool.DirectoryName
    }
    if (-not (Get-Command sqlcmd -ErrorAction SilentlyContinue)) {
        choco install sqlcmd --no-progress -y
    }
}

# Prints who may do what on a file or a folder. For the step's log only, so it never fails the step.
function Show-Permissions([string[]] $Paths) {
    foreach ($path in $Paths) { icacls $path 2>&1 | Out-Host }
    $global:LASTEXITCODE = 0
}

# --- The instance ---

# Whether the instance exists.
function Test-Instance {
    return [bool] (sqllocaldb info | Where-Object { $_.Trim() -eq $Instance })
}

# Starts the instance and waits until it answers, since its first logins can fail while it warms up.
# An instance that does not start or never answers leaves the end of its own log, and the permissions
# of its files, in the step's.
function Start-Instance {
    try { Invoke-Tool sqllocaldb @('start', $Instance) | Write-Host } catch { Write-Host $_ }
    for ($attempt = 1; ; $attempt++) {
        try {
            Invoke-Sql 'SELECT 1;' | Out-Null
            return
        } catch {
            if ($attempt -eq 5) {
                Get-Content "$InstanceFolder\error.log" -Tail 40 -ErrorAction SilentlyContinue | Out-Host
                Show-Permissions $InstanceFolder, "$InstanceFolder\master.mdf"
                throw "LocalDB did not answer a query against master. $_"
            }
            Start-Sleep -Seconds 5
        }
    }
}

# Makes D: the place of every instance created from now on, and of the test fixtures' databases.
# LocalDB has no setting for its folder: it asks Windows for the account's local application data,
# which Windows looks up in this value of the registry. LOCALAPPDATA and USERPROFILE stay as they are,
# so the tools that read those find their caches.
#
# LocalDB runs the server without the rights that the account has only as an administrator, and what
# those rights are to a new folder on D: can differ between runners. So the account itself is given
# every right to the root, by its SID, before anything is made in it.
function Set-Folders {
    Show-Permissions 'D:\', $Root
    $account = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    Invoke-Tool icacls @($Root, '/grant', "*${account}:(OI)(CI)F") | Write-Host
    New-Item -ItemType Directory -Force "$LocalAppData\Temp", $DatabaseFolder | Out-Null
    Set-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' 'Local AppData' $LocalAppData
    Add-Content -Path $env:GITHUB_ENV -Value "TELLMA_TEST_SQL_DATA=$DatabaseFolder"
}

# Prints every database file, and returns those not under the root.
function Get-StrayFile {
    Write-Host 'The database files:'
    foreach ($file in Invoke-Sql 'SELECT DB_NAME([database_id]), [physical_name] FROM [sys].[master_files] ORDER BY [database_id], [file_id];') {
        $database, $path = $file -split '\|', 2
        Write-Host "  $database -> $path"
        if (-not ($path.StartsWith("$Root\", 'OrdinalIgnoreCase') -and (Test-Path -LiteralPath $path))) {
            "$database ($path)"
        }
    }
}

switch ($Action) {
    'start' {
        if ($env:GITHUB_ACTIONS -ne 'true') {
            throw 'This action deletes the LocalDB instance and changes the account''s settings, so it runs only on a GitHub runner.'
        }

        Install-Tools
        New-Item -ItemType Directory -Force $Root | Out-Null
        if ($Moved) {
            # An instance keeps the folder it was made in, so one the image came with is made again.
            if (Test-Instance) {
                Invoke-Tool sqllocaldb @('stop', $Instance, '-k') | Write-Host
                Invoke-Tool sqllocaldb @('delete', $Instance) | Write-Host
            }
            Set-Folders
        } else {
            Write-Host "::warning title=LocalDB not moved::This runner has no D: drive, so LocalDB's files stay on $env:SystemDrive, where file operations can stall."
        }
        if (-not (Test-Instance)) {
            Invoke-Tool sqllocaldb @('create', $Instance) | Write-Host
        }
        Start-Instance

        # --- A trace of every database creation, which `report` reads. It starts with the instance.
        # The suites do not need it, so a failure to set it up is only a warning ---
        try {
            Invoke-Sql @"
CREATE EVENT SESSION [database_creations] ON SERVER
ADD EVENT [sqlserver].[sql_batch_completed] (WHERE [sqlserver].[like_i_sql_unicode_string]([batch_text], N'CREATE DATABASE%'))
ADD TARGET [package0].[event_file] (SET filename = N'$Root\creations.xel', max_file_size = 10, max_rollover_files = 5)
WITH (MAX_DISPATCH_LATENCY = 5 SECONDS, STARTUP_STATE = ON);
ALTER EVENT SESSION [database_creations] ON SERVER STATE = START;
"@
        } catch {
            Write-Host "::warning title=No trace of the database creations::$("$_" -replace '\s+', ' ')"
        }

        # --- The check, over a database made as the test fixtures make theirs ---
        if ($Moved) {
            Invoke-Sql "CREATE DATABASE [localdb_probe] ON (NAME = N'data', FILENAME = N'$DatabaseFolder\localdb_probe.mdf') LOG ON (NAME = N'log', FILENAME = N'$DatabaseFolder\localdb_probe.ldf');" | Write-Host
        }
        $stray = @(Get-StrayFile)
        if ($Moved) {
            Invoke-Sql 'DROP DATABASE [localdb_probe];' | Write-Host
            if ($stray) { throw "Database files are not under ${Root}: $($stray -join ', ')." }
        }
    }

    'warm' { Start-Instance }

    'report' {
        Start-Instance
        Get-StrayFile | Out-Null

        # --- The creations: how many, how many named their files, the median, then the ten longest ---
        $creations = @(Invoke-Sql @"
SELECT CONVERT(char(19), x.[timestamp_utc], 126), e.[data].value('(event/data[@name=''duration'']/value)[1]', 'bigint') / 1000,
    e.[data].value('(event/data[@name=''result'']/text)[1]', 'nvarchar(20)'), IIF(t.[batch] LIKE N'%FILENAME = N''$Root\%', 'named', 'default'), LEFT(REPLACE(REPLACE(t.[batch], CHAR(13), ' '), CHAR(10), ' '), 80)
FROM [sys].[fn_xe_file_target_read_file](N'$Root\creations*.xel', NULL, NULL, NULL) AS x
CROSS APPLY (SELECT CAST(x.[event_data] AS xml)) AS e ([data])
CROSS APPLY (SELECT e.[data].value('(event/data[@name=''batch_text'']/value)[1]', 'nvarchar(max)')) AS t ([batch])
ORDER BY 2 DESC;
"@)
        foreach ($place in 'named', 'default') {
            $those = @($creations | Where-Object { ($_ -split '\|')[3] -eq $place })
            Write-Host "$($those.Count) database creations $($place -eq 'named' ? "in $DatabaseFolder" : 'in the server''s default folder')$($those ? ", half of them within $(($those[[Math]::Floor($those.Count / 2)] -split '\|')[1]) ms. The longest (end in UTC, ms, result, files, statement):" : '.')"
            $those | Select-Object -First 10 | ForEach-Object { Write-Host "  $_" }
        }

        # --- What the server itself reported of file operations over 15 seconds, naming the file ---
        $slow = @(Get-ChildItem "$InstanceFolder\error*.log" | Sort-Object LastWriteTime | Get-Content | Where-Object { $_ -match 'I/O requests taking longer than' })
        Write-Host "$($slow.Count) reports of file operations over 15 seconds$($slow ? ':' : '.')"
        $slow | ForEach-Object { Write-Host "  $_" }
    }
}
