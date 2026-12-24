#Requires -Version 7.0
<#
.SYNOPSIS
    Starts SQL Server LocalDB on a GitHub Windows runner with every file it writes off the C: drive.

.DESCRIPTION
    The nightly tier's Windows jobs run their suites against LocalDB's MSSQLLocalDB instance. Left to
    itself the instance keeps every file on C:, the runner's system drive, whose file operations at
    times stall for minutes, and a stalled CREATE DATABASE, commit or login then runs into a time
    limit of the test that waits for it. This script puts the instance on D: before its first start.
    README.md beside it explains how.

    It replaces the runner's LocalDB folder and writes the machine's LocalDB defaults, so it refuses
    to run anywhere but on a GitHub runner.

.PARAMETER Action
    start   Installs LocalDB when the runner's image lacks it, moves it to D:, starts the instance and
            checks where its files are. Fails when a file is not where it belongs.
    warm    Starts the instance again, which stops itself after a few idle minutes, and waits until it
            answers a query.
    report  Prints where the files are, the longest database creations and the I/O requests the
            server itself found slow.

.EXAMPLE
    pwsh eng/localdb/localdb.ps1 start
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('start', 'warm', 'report')]
    [string] $Action
)

Set-StrictMode -Version 3.0
$ErrorActionPreference = 'Stop'

# The instance the suites' connection strings name, (localdb)\MSSQLLocalDB.
$Instance = 'MSSQLLocalDB'

# Where LocalDB keeps its instances' own folders, tempdb's files among them. It offers no setting for it.
$ProfileFolder = Join-Path $env:LOCALAPPDATA 'Microsoft\Microsoft SQL Server Local DB'

# --- Where the files go: D:, or C: with a warning on a runner that has no D: ---
$Drive = [System.IO.DriveInfo]::new('D').DriveType -eq 'Fixed' ? 'D:' : $env:SystemDrive
$Root = "$Drive\localdb"
$InstancesFolder = "$Root\profile"
$DatabasesFolder = "$Root\databases"
$CreationsTrace = "$Root\creations"

# Runs a command-line tool and throws when it fails, with what it printed.
function Invoke-Tool([string] $Tool, [string[]] $Arguments) {
    $output = & $Tool @Arguments 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) {
        throw "$Tool $($Arguments -join ' ') failed (exit $LASTEXITCODE): $output"
    }
    return $output.TrimEnd()
}

# Runs a query against master and returns its rows as lines, columns separated by '|'. The instance's
# pipe, which changes at each start, serves either sqlcmd (the ODBC one or the Go one).
function Invoke-Query([string] $Query) {
    $pipe = [regex]::Match((Invoke-Tool sqllocaldb @('info', $Instance)), 'np:\S+').Value
    if (-not $pipe) { throw "The $Instance instance is not running." }
    $output = Invoke-Tool sqlcmd @('-S', $pipe, '-E', '-d', 'master', '-l', '30', '-b', '-h', '-1', '-W', '-s', '|', '-Q', "SET NOCOUNT, QUOTED_IDENTIFIER ON; $($Query -replace '\s*\r?\n\s*', ' ')")
    return @($output -split '\r?\n' | Where-Object { $_.Trim() })
}

# Starts the instance and waits until it answers: its first logins can fail while it warms up.
function Start-Instance {
    Invoke-Tool sqllocaldb @('start', $Instance) | Write-Host
    for ($attempt = 1; ; $attempt++) {
        try {
            Invoke-Query 'SELECT 1;' | Out-Null
            return
        } catch {
            if ($attempt -eq 5) { throw "LocalDB did not answer a query against master. $_" }
            Start-Sleep -Seconds 5
        }
    }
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

# Puts LocalDB's own folder on the drive through a junction, taking along what the image left there.
function Move-ProfileFolder {
    New-Item -ItemType Directory -Force $InstancesFolder, $DatabasesFolder | Out-Null
    if (Test-Path $ProfileFolder) {
        Write-Host "The image already has $ProfileFolder."
        # An instance the image never started has nothing to stop, which the tool reports as an error.
        sqllocaldb stop $Instance -k | Out-Host
        Copy-Item "$ProfileFolder\*" $InstancesFolder -Recurse -Force
        Remove-Item $ProfileFolder -Recurse -Force
    }
    New-Item -ItemType Directory -Force (Split-Path $ProfileFolder) | Out-Null
    New-Item -ItemType Junction -Path $ProfileFolder -Target $InstancesFolder | Out-Null
}

# Prints every database file's real path and returns those outside the given root or missing there.
function Get-StrayFiles {
    $stray = @()
    foreach ($row in Invoke-Query 'SELECT DB_NAME(database_id), physical_name FROM sys.master_files ORDER BY database_id, file_id;') {
        $database, $path = $row -split '\|', 2
        # The server reports the instance's own files under the junction, so its target replaces it.
        if ($path.StartsWith("$ProfileFolder\", 'OrdinalIgnoreCase')) {
            $target = (Get-Item $ProfileFolder).Target
            if ($target) { $path = "$target$($path.Substring($ProfileFolder.Length))" }
        }
        Write-Host "  $database -> $path"
        if (-not $path.StartsWith("$Root\", 'OrdinalIgnoreCase') -or -not (Test-Path -LiteralPath $path)) { $stray += "$database ($path)" }
    }
    return $stray
}

switch ($Action) {
    'start' {
        if ($env:GITHUB_ACTIONS -ne 'true') {
            throw 'This action replaces the machine''s LocalDB folder, so it runs only on a GitHub runner.'
        }
        if ($Drive -ne 'D:') {
            Write-Host "::warning title=LocalDB on $Drive::This runner has no D: drive, so LocalDB's files stay on $Drive, where file operations can stall."
        }
        Get-PSDrive -PSProvider FileSystem | Format-Table Name, Root, Used, Free | Out-Host
        Install-Tools

        # --- The instance's own folder: the system databases, tempdb and the logs ---
        Move-ProfileFolder
        if (-not (sqllocaldb info | Where-Object { $_.Trim() -eq $Instance })) {
            Invoke-Tool sqllocaldb @('create', $Instance) | Write-Host
        }
        Start-Instance

        # --- The folder CREATE DATABASE puts files in when the statement names none ---
        $paths = "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(260)), CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(260)), @@VERSION;"
        Write-Host "Before: $(Invoke-Query $paths)"
        Invoke-Query @"
EXEC xp_instance_regwrite N'HKEY_LOCAL_MACHINE', N'Software\Microsoft\MSSQLServer\MSSQLServer', N'DefaultData', REG_SZ, N'$DatabasesFolder';
EXEC xp_instance_regwrite N'HKEY_LOCAL_MACHINE', N'Software\Microsoft\MSSQLServer\MSSQLServer', N'DefaultLog', REG_SZ, N'$DatabasesFolder';
"@ | Write-Host
        Invoke-Tool sqllocaldb @('stop', $Instance) | Write-Host
        Start-Instance
        Write-Host "After xp_instance_regwrite: $(Invoke-Query $paths)"
        reg query 'HKLM\SOFTWARE\Microsoft\Microsoft SQL Server' /s /f DefaultData | Out-Host
        reg query 'HKCU\Software\Microsoft\Microsoft SQL Server\UserInstances' /s | Out-Host
        if ("$(Invoke-Query $paths)" -notlike "$DatabasesFolder*") {
            foreach ($key in Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server' | Where-Object { $_.PSChildName -like '*E.LOCALDB' }) {
                $settings = "$($key.PSPath)\MSSQLServer"
                New-ItemProperty $settings DefaultData -Value $DatabasesFolder -Force | Out-Null
                New-ItemProperty $settings DefaultLog -Value $DatabasesFolder -Force | Out-Null
            }
            Invoke-Tool sqllocaldb @('stop', $Instance) | Write-Host
            Start-Instance
            Write-Host "After the direct write: $(Invoke-Query $paths)"
        }

        # --- A trace of every database creation, which `report` reads; it starts with the instance ---
        Invoke-Query @"
CREATE EVENT SESSION [database_creations] ON SERVER
ADD EVENT sqlserver.sql_batch_completed (WHERE sqlserver.like_i_sql_unicode_string([batch_text], N'CREATE DATABASE%'))
ADD TARGET package0.event_file (SET filename = N'$CreationsTrace.xel', max_file_size = 10, max_rollover_files = 5)
WITH (MAX_DISPATCH_LATENCY = 5 SECONDS, STARTUP_STATE = ON);
ALTER EVENT SESSION [database_creations] ON SERVER STATE = START;
"@

        # --- The check: a database made as the suites make theirs, and every file on the drive ---
        Invoke-Query 'CREATE DATABASE [localdb_probe];'
        Write-Host 'The database files:'
        $stray = @(Get-StrayFiles)
        Invoke-Query 'DROP DATABASE [localdb_probe];'
        if ($stray) { throw "Database files are not under ${Root}: $($stray -join ', ')." }
    }

    'warm' { Start-Instance }

    'report' {
        Start-Instance
        Write-Host 'The database files:'
        Get-StrayFiles | ForEach-Object { Write-Host "::warning title=LocalDB file outside $Root::$_" }

        # --- How long creations took: the count, the median, then the ten longest ---
        $creations = @(Invoke-Query @"
SELECT CONVERT(char(19), CAST(x.[timestamp_utc] AS datetime2), 126), e.v.value('(data[@name=''duration'']/value)[1]', 'bigint') / 1000,
    e.v.value('(data[@name=''result'']/text)[1]', 'nvarchar(20)'), LEFT(REPLACE(REPLACE(e.v.value('(data[@name=''batch_text'']/value)[1]', 'nvarchar(max)'), CHAR(13), ' '), CHAR(10), ' '), 90)
FROM sys.fn_xe_file_target_read_file(N'$CreationsTrace*.xel', NULL, NULL, NULL) AS x
CROSS APPLY (SELECT CAST(x.[event_data] AS xml)) AS c (d) CROSS APPLY c.d.nodes('/event') AS e (v)
ORDER BY 2 DESC;
"@)
        if ($creations) {
            $median = ($creations[[int][Math]::Floor($creations.Count / 2)] -split '\|')[1]
            Write-Host "$($creations.Count) database creations, half of them within $median ms. The longest (UTC end, ms, result, statement):"
            $creations | Select-Object -First 10 | ForEach-Object { Write-Host "  $_" }
        }

        # --- The I/O requests the server waited on for over 15 seconds, by file, from its own logs ---
        $slow = @(Get-ChildItem "$InstancesFolder\Instances\$Instance\error*.log" | Sort-Object LastWriteTime |
            ForEach-Object { Get-Content $_ -Encoding unicode } | Where-Object { $_ -match 'I/O requests taking longer than' })
        Write-Host "$($slow.Count) reports of I/O requests taking longer than 15 seconds."
        $slow | ForEach-Object { Write-Host "  $_" }
    }
}
