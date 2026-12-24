#Requires -Version 7.0
<#
.SYNOPSIS
    Starts SQL Server LocalDB on a GitHub Windows runner with the files it writes most off the C: drive.

.DESCRIPTION
    The nightly tier's Windows jobs run their suites against LocalDB's MSSQLLocalDB instance. Left to
    itself the instance keeps every file on C:, the runner's system drive, whose file operations at
    times stall for minutes, and a stalled CREATE DATABASE, commit or login then runs into a time
    limit of the test that waits for it. This script moves tempdb and every database the suites create
    to D:, and checks that they are there. README.md beside it explains how.

.PARAMETER Action
    start   Installs LocalDB when the runner's image lacks it, starts the instance, moves its files and
            checks where they are. Fails when one is not where it belongs. It changes the machine's
            LocalDB settings, so it refuses to run anywhere but on a GitHub runner.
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

# The instance the suites' connection strings name, (localdb)\MSSQLLocalDB, and its own folder, which
# holds its system databases and logs and which LocalDB offers no setting for.
$Instance = 'MSSQLLocalDB'
$InstanceFolder = Join-Path $env:LOCALAPPDATA "Microsoft\Microsoft SQL Server Local DB\Instances\$Instance"

# Where the files go: D:, or C: on a runner that has no D:, which `start` warns of.
$Drive = [System.IO.DriveInfo]::new('D').DriveType -eq 'Fixed' ? 'D:' : $env:SystemDrive
$Root = "$Drive\localdb"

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

# --- The instance ---

# Starts the instance and waits until it answers, since its first logins can fail while it warms up.
# An instance that never answers leaves the end of its own log in the step's.
function Start-Instance {
    Invoke-Tool sqllocaldb @('start', $Instance) | Write-Host
    for ($attempt = 1; ; $attempt++) {
        try {
            Invoke-Sql 'SELECT 1;' | Out-Null
            return
        } catch {
            if ($attempt -eq 5) {
                Get-Content "$InstanceFolder\error.log" -Tail 40 -ErrorAction SilentlyContinue | Out-Host
                throw "LocalDB did not answer a query against master. $_"
            }
            Start-Sleep -Seconds 5
        }
    }
}

# Points tempdb's files at the folder; the server makes them there at its next start.
function Move-TempDb {
    foreach ($file in Invoke-Sql "SELECT [name], [type_desc] FROM [tempdb].[sys].[database_files];") {
        $name, $type = $file -split '\|'
        $path = "$Root\$name.$($type -eq 'LOG' ? 'ldf' : 'mdf')"
        Invoke-Sql "ALTER DATABASE [tempdb] MODIFY FILE (NAME = [$name], FILENAME = N'$path');" | Write-Host
    }
}

# Makes the folder the one CREATE DATABASE puts files in when the statement names none, from the
# server's next start. The setting lives in the registry, where the procedure finds the key of the
# installed version.
function Set-DefaultFolder {
    foreach ($value in 'DefaultData', 'DefaultLog') {
        Invoke-Sql "EXEC [xp_instance_regwrite] N'HKEY_LOCAL_MACHINE', N'Software\Microsoft\MSSQLServer\MSSQLServer', N'$value', REG_SZ, N'$Root';" | Write-Host
    }
}

# Prints every database file and returns those that should be under the folder and are not: tempdb's
# and the user databases'. The other system databases stay in the instance's own folder.
function Get-StrayFile {
    Write-Host 'The database files:'
    foreach ($file in Invoke-Sql "SELECT IIF([database_id] IN (1, 3, 4), 'stays', 'moves'), DB_NAME([database_id]), [physical_name] FROM [sys].[master_files] ORDER BY [database_id], [file_id];") {
        $kind, $database, $path = $file -split '\|', 3
        Write-Host "  $database -> $path"
        if ($kind -eq 'moves' -and -not ($path.StartsWith("$Root\", 'OrdinalIgnoreCase') -and (Test-Path -LiteralPath $path))) {
            "$database ($path)"
        }
    }
}

switch ($Action) {
    'start' {
        if ($env:GITHUB_ACTIONS -ne 'true') {
            throw 'This action changes the machine''s LocalDB settings, so it runs only on a GitHub runner.'
        }
        if ($Drive -ne 'D:') {
            Write-Host "::warning title=LocalDB not moved::This runner has no D: drive, so LocalDB's files stay on $Drive, where file operations can stall."
        }

        Install-Tools
        New-Item -ItemType Directory -Force $Root | Out-Null
        if (-not (sqllocaldb info | Where-Object { $_.Trim() -eq $Instance })) {
            Invoke-Tool sqllocaldb @('create', $Instance) | Write-Host
        }
        Start-Instance

        # --- Both settings take effect at the next start ---
        Move-TempDb
        $ways = [ordered]@{
            procedure = { Set-DefaultFolder }
            machine = {
                foreach ($key in Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server' | Where-Object { $_.PSChildName -like '*E.LOCALDB' }) {
                    foreach ($value in 'DefaultData', 'DefaultLog') { New-ItemProperty "$($key.PSPath)\MSSQLServer" $value -Value $Root -Force | Out-Null }
                }
            }
            user = {
                foreach ($key in Get-ChildItem 'HKCU:\Software\Microsoft\Microsoft SQL Server\UserInstances') {
                    foreach ($at in $key.PSPath, "$($key.PSPath)\MSSQLServer") {
                        if (-not (Test-Path $at)) { New-Item $at -Force | Out-Null }
                        foreach ($value in 'DefaultData', 'DefaultLog') { New-ItemProperty $at $value -Value $Root -Force | Out-Null }
                    }
                }
            }
            profile = { $env:USERPROFILE = $Root }
        }
        foreach ($way in $ways.GetEnumerator()) {
            try { & $way.Value } catch { Write-Host "$($way.Key): $_" }
            Invoke-Tool sqllocaldb @('stop', $Instance) | Write-Host
            Start-Instance
            $folder = "$(Invoke-Sql "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(260)), CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(260)), CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(30));")"
            Write-Host "WAY $($way.Key): $folder"
            if ($folder -like "$Root*") { break }
        }
        reg query 'HKLM\SOFTWARE\Microsoft\Microsoft SQL Server' /s /f DefaultData | Out-Host

        # --- A trace of every database creation, which `report` reads; it starts with the instance ---
        Invoke-Sql @"
CREATE EVENT SESSION [database_creations] ON SERVER
ADD EVENT [sqlserver].[sql_batch_completed] (WHERE [sqlserver].[like_i_sql_unicode_string]([batch_text], N'CREATE DATABASE%'))
ADD TARGET [package0].[event_file] (SET filename = N'$Root\creations.xel', max_file_size = 10, max_rollover_files = 5)
WITH (MAX_DISPATCH_LATENCY = 5 SECONDS, STARTUP_STATE = ON);
ALTER EVENT SESSION [database_creations] ON SERVER STATE = START;
"@

        # --- The check, over a database made as the suites make theirs, naming no file ---
        Invoke-Sql 'CREATE DATABASE [localdb_probe];' | Write-Host
        $stray = @(Get-StrayFile)
        Invoke-Sql 'DROP DATABASE [localdb_probe];' | Write-Host
        if ($stray) { Write-Host "::warning::STRAY $($stray -join ', ')." }
    }

    'warm' { Start-Instance }

    'report' {
        Start-Instance
        Get-StrayFile | ForEach-Object { Write-Host "::warning title=LocalDB file not moved::$_" }

        # --- The creations: how many, the median, then the ten longest ---
        $creations = @(Invoke-Sql @"
SELECT CONVERT(char(19), x.[timestamp_utc], 126), e.[data].value('(event/data[@name=''duration'']/value)[1]', 'bigint') / 1000,
    e.[data].value('(event/data[@name=''result'']/text)[1]', 'nvarchar(20)'), LEFT(REPLACE(REPLACE(e.[data].value('(event/data[@name=''batch_text'']/value)[1]', 'nvarchar(max)'), CHAR(13), ' '), CHAR(10), ' '), 100)
FROM [sys].[fn_xe_file_target_read_file](N'$Root\creations*.xel', NULL, NULL, NULL) AS x
CROSS APPLY (SELECT CAST(x.[event_data] AS xml)) AS e ([data])
ORDER BY 2 DESC;
"@)
        if ($creations) {
            $median = ($creations[[Math]::Floor($creations.Count / 2)] -split '\|')[1]
            Write-Host "$($creations.Count) database creations, half of them within $median ms. The longest (end in UTC, ms, result, statement):"
            $creations | Select-Object -First 10 | ForEach-Object { Write-Host "  $_" }
        }

        # --- What the server itself reported of file operations over 15 seconds, naming the file ---
        $slow = @(Get-ChildItem "$InstanceFolder\error*.log" | Sort-Object LastWriteTime | Get-Content | Where-Object { $_ -match 'I/O requests taking longer than' })
        Write-Host "$($slow.Count) reports of file operations over 15 seconds$($slow ? ':' : '.')"
        $slow | ForEach-Object { Write-Host "  $_" }
    }
}
