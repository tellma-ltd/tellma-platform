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

# The instance's own folder, which holds its system databases and logs. LocalDB offers no setting for it.
$InstanceFolder = Join-Path $env:LOCALAPPDATA "Microsoft\Microsoft SQL Server Local DB\Instances\$Instance"

# --- Where the files go: D:, or C: with a warning on a runner that has no D: ---
$Drive = [System.IO.DriveInfo]::new('L').DriveType -eq 'Fixed' ? 'L:' : [System.IO.DriveInfo]::new('D').DriveType -eq 'Fixed' ? 'D:' : $env:SystemDrive
$Root = "$Drive\localdb"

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
            if ($attempt -eq 5) {
                Get-Content "$InstanceFolder\error.log" -Encoding unicode -Tail 40 -ErrorAction SilentlyContinue | Out-Host
                throw "LocalDB did not answer a query against master. $_"
            }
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

# Prints every database file and returns those of tempdb and of the user databases outside the given
# root. The other system databases stay in the instance's own folder, which LocalDB fixes.
function Get-StrayFiles {
    foreach ($row in Invoke-Query "SELECT CONCAT(IIF(database_id IN (1, 3, 4), 'fixed', 'moved'), '|', DB_NAME(database_id), '|', physical_name) FROM sys.master_files ORDER BY database_id, file_id;") {
        $kind, $database, $path = $row -split '\|', 3
        Write-Host "  $database -> $path"
        if ($kind -eq 'moved' -and -not ($path.StartsWith("$Root\", 'OrdinalIgnoreCase') -and (Test-Path -LiteralPath $path))) { "$database ($path)" }
    }
}

function Test-Drive {
    New-Item -ItemType Directory -Force $Root | Out-Null
    try {
        Invoke-Query "CREATE DATABASE [localdb_probe] ON (NAME = data, FILENAME = '$Root\explicit.mdf') LOG ON (NAME = log, FILENAME = '$Root\explicit.ldf');" | Out-Host
        Invoke-Query 'DROP DATABASE [localdb_probe];' | Out-Host
        return $true
    } catch {
        Write-Host "PROBE FAILED on ${Drive}: $_"
        return $false
    }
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

        if (-not (sqllocaldb info | Where-Object { $_.Trim() -eq $Instance })) {
            Invoke-Tool sqllocaldb @('create', $Instance) | Write-Host
        }
        Start-Instance
        fsutil fsinfo sectorInfo C: | Out-Host
        fsutil fsinfo sectorInfo D: | Out-Host

        if (-not (Test-Drive)) {
            Set-Content "$env:RUNNER_TEMP\vhd.txt" "create vdisk file=D:\localdb.vhdx maximum=61440 type=expandable`nattach vdisk`ncreate partition primary`nformat fs=ntfs quick label=localdb`nassign letter=L"
            diskpart /s "$env:RUNNER_TEMP\vhd.txt" | Out-Host
            fsutil fsinfo sectorInfo L: | Out-Host
            $Drive = 'L:'; $Root = 'L:\localdb'
            if (-not (Test-Drive)) { throw 'Neither drive serves.' }
        }

        # --- tempdb's files ---
        foreach ($row in Invoke-Query "SELECT CONCAT(name, '|', type_desc) FROM sys.master_files WHERE database_id = 2;") {
            $name, $type = $row -split '\|', 2
            $file = "$Root\$name.$($type -eq 'LOG' ? 'ldf' : 'mdf')"
            Invoke-Query "ALTER DATABASE [tempdb] MODIFY FILE (NAME = [$name], FILENAME = N'$file');" | Write-Host
        }

        # --- The folder CREATE DATABASE puts files in when the statement names none ---
        $paths = "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(260)), CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(260)), SERVERPROPERTY('ProductVersion');"
        Write-Host "Before: $(Invoke-Query $paths)"
        $attempts = [ordered]@{
            xp = {
                Invoke-Query @"
EXEC xp_instance_regwrite N'HKEY_LOCAL_MACHINE', N'Software\Microsoft\MSSQLServer\MSSQLServer', N'DefaultData', REG_SZ, N'$Root';
EXEC xp_instance_regwrite N'HKEY_LOCAL_MACHINE', N'Software\Microsoft\MSSQLServer\MSSQLServer', N'DefaultLog', REG_SZ, N'$Root';
"@ | Write-Host
            }
            hklm = {
                foreach ($key in Get-ChildItem 'HKLM:\SOFTWARE\Microsoft\Microsoft SQL Server' | Where-Object { $_.PSChildName -like '*E.LOCALDB' }) {
                    New-ItemProperty "$($key.PSPath)\MSSQLServer" DefaultData -Value $Root -Force | Out-Null
                    New-ItemProperty "$($key.PSPath)\MSSQLServer" DefaultLog -Value $Root -Force | Out-Null
                }
            }
            hkcu = {
                foreach ($key in Get-ChildItem 'HKCU:\Software\Microsoft\Microsoft SQL Server\UserInstances') {
                    foreach ($at in $key.PSPath, "$($key.PSPath)\MSSQLServer") {
                        if (-not (Test-Path $at)) { New-Item $at -Force | Out-Null }
                        New-ItemProperty $at DefaultData -Value $Root -Force | Out-Null
                        New-ItemProperty $at DefaultLog -Value $Root -Force | Out-Null
                    }
                }
            }
            userprofile = { $env:USERPROFILE = $Root }
            shellprofile = {
                $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
                Get-ItemProperty "HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\$sid" | Out-Host
            }
        }
        foreach ($attempt in $attempts.GetEnumerator()) {
            try { & $attempt.Value } catch { Write-Host "$($attempt.Key): $_" }
            Invoke-Tool sqllocaldb @('stop', $Instance) | Write-Host
            Start-Instance
            $now = "$(Invoke-Query $paths)"
            Write-Host "After $($attempt.Key): $now"
            try {
                Invoke-Query 'CREATE DATABASE [localdb_probe];'
                $made = "$(Invoke-Query "SELECT physical_name FROM sys.master_files WHERE DB_NAME(database_id) = 'localdb_probe';")"
                Write-Host "  created at $made"
                Invoke-Query 'DROP DATABASE [localdb_probe];'
                if ($made -like "$Root*") { break }
            } catch { Write-Host "  creation: $_" }
        }
        reg query 'HKLM\SOFTWARE\Microsoft\Microsoft SQL Server' /s /f DefaultData | Out-Host
        reg query 'HKCU\Software\Microsoft\Microsoft SQL Server\UserInstances' /s | Out-Host

        # --- A trace of every database creation, which `report` reads; it starts with the instance ---
        Invoke-Query @"
CREATE EVENT SESSION [database_creations] ON SERVER
ADD EVENT sqlserver.sql_batch_completed (WHERE sqlserver.like_i_sql_unicode_string([batch_text], N'CREATE DATABASE%'))
ADD TARGET package0.event_file (SET filename = N'$Root\creations.xel', max_file_size = 10, max_rollover_files = 5)
WITH (MAX_DISPATCH_LATENCY = 5 SECONDS, STARTUP_STATE = ON);
ALTER EVENT SESSION [database_creations] ON SERVER STATE = START;
"@

        # --- The check: a database made as the suites make theirs, and every file on the drive ---
        Invoke-Query 'CREATE DATABASE [localdb_probe];'
        Write-Host 'The database files:'
        $stray = @(Get-StrayFiles)
        Invoke-Query 'DROP DATABASE [localdb_probe];'
        if ($stray) { Write-Host "::warning::STRAY $($stray -join ', ')." }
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
FROM sys.fn_xe_file_target_read_file(N'$Root\creations*.xel', NULL, NULL, NULL) AS x
CROSS APPLY (SELECT CAST(x.[event_data] AS xml)) AS c (d) CROSS APPLY c.d.nodes('/event') AS e (v)
ORDER BY 2 DESC;
"@)
        if ($creations) {
            $median = ($creations[[int][Math]::Floor($creations.Count / 2)] -split '\|')[1]
            Write-Host "$($creations.Count) database creations, half of them within $median ms. The longest (UTC end, ms, result, statement):"
            $creations | Select-Object -First 10 | ForEach-Object { Write-Host "  $_" }
        }

        # --- The I/O requests the server waited on for over 15 seconds, by file, from its own logs ---
        $slow = @(Get-ChildItem "$InstanceFolder\error*.log" | Sort-Object LastWriteTime |
            ForEach-Object { Get-Content $_ -Encoding unicode } | Where-Object { $_ -match 'I/O requests taking longer than' })
        Write-Host "$($slow.Count) reports of I/O requests taking longer than 15 seconds."
        $slow | ForEach-Object { Write-Host "  $_" }
    }
}
