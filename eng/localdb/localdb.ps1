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
        # TEMPORARY: tries each way to move the instance's files, on a throwaway GitHub runner only.
        if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Runs only on a GitHub runner.' }
        Install-Tools
        New-Item -ItemType Directory -Force $Root, "$Root\named", "$Root\AppData\Local\Temp", "$Root\AppData\Roaming" | Out-Null
        $shellFolders = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders'
        $homeBefore = $env:USERPROFILE
        $localBefore = $env:LOCALAPPDATA
        $registryBefore = (Get-Item $shellFolders).GetValue('Local AppData', $null, 'DoNotExpandEnvironmentNames')
        Write-Host "BEFORE USERPROFILE=$homeBefore LOCALAPPDATA=$localBefore registry=$registryBefore"

        # Runs one probe and prints its outcome, whatever it is.
        function Probe([string] $Name, [scriptblock] $Body) {
            try { foreach ($line in @(& $Body)) { Write-Host "[$route] ${Name}: $line" } }
            catch { Write-Host "[$route] ${Name}: FAILED $("$_" -replace '\s+', ' ')" }
        }
        function Show-Files { Invoke-Sql "SELECT DB_NAME([database_id]), [physical_name] FROM [sys].[master_files] ORDER BY [database_id], [file_id];" }
        function Set-Home([string] $Profile, [string] $Local) { $env:USERPROFILE = $Profile; $env:LOCALAPPDATA = $Local }
        # Opens (localdb)\MSSQLLocalDB, or a pipe, from another process, as a later step's does.
        function Open-Elsewhere([string] $Server) {
            powershell.exe -NoProfile -Command "try { `$c = New-Object System.Data.SqlClient.SqlConnection 'Server=$Server;Integrated Security=True;Connect Timeout=30'; `$c.Open(); `$q = `$c.CreateCommand(); `$q.CommandText = 'SELECT physical_name FROM sys.master_files WHERE database_id = 1 AND file_id = 1'; 'opened, master at ' + `$q.ExecuteScalar() } catch { 'FAILED ' + `$_.Exception.Message }"
        }

        $routes = [ordered]@{
            'control'          = { }
            'profile'          = { Set-Home $Root $localBefore }
            'profile+local'    = { Set-Home $Root "$Root\AppData\Local" }
            'registry'         = { Set-ItemProperty $shellFolders 'Local AppData' "$Root\AppData\Local" }
            'registry+profile' = { Set-ItemProperty $shellFolders 'Local AppData' "$Root\AppData\Local"; Set-Home $Root "$Root\AppData\Local" }
        }
        foreach ($route in $routes.Keys) {
            Write-Host "==================== $route"
            # --- A new instance each time: one made earlier keeps its folder ---
            sqllocaldb stop $Instance -k 2>&1 | Out-Null
            sqllocaldb delete $Instance 2>&1 | Out-Null
            Start-Sleep -Seconds 2
            foreach ($folder in "$localBefore\Microsoft\Microsoft SQL Server Local DB\Instances\$Instance", "$Root\AppData\Local\Microsoft\Microsoft SQL Server Local DB\Instances\$Instance") {
                if (Test-Path $folder) { Remove-Item $folder -Recurse -Force -ErrorAction Continue }
            }
            Get-ChildItem "$homeBefore\probe_*", "$Root\probe_*", "$Root\named\*", "$Root\temp*.?df" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction Continue
            $from = Get-Date
            Probe 'setup' $routes[$route]

            # --- Whether it starts, and where its files and its default folder are ---
            Probe 'start' { Invoke-Tool sqllocaldb @('start', $Instance); for ($i = 0; $i -lt 6; $i++) { try { Invoke-Sql 'SELECT 1;' | Out-Null; 'answers'; return } catch { Start-Sleep 3; $last = $_ } }; throw $last }
            Probe 'info' { (Invoke-Tool sqllocaldb @('info', $Instance)) -split '\r?\n' }
            Probe 'default' { Invoke-Sql "SELECT CAST(SERVERPROPERTY('InstanceDefaultDataPath') AS nvarchar(260)), CAST(SERVERPROPERTY('InstanceDefaultLogPath') AS nvarchar(260));" }
            Probe 'plain' { Invoke-Sql 'CREATE DATABASE [probe_plain];'; 'created' }
            Probe 'named' { Invoke-Sql "CREATE DATABASE [probe_named] ON (NAME = N'probe_named', FILENAME = N'$Root\named\probe_named.mdf') LOG ON (NAME = N'probe_named_log', FILENAME = N'$Root\named\probe_named.ldf') COLLATE Latin1_General_100_CI_AS;"; 'created' }
            Probe 'files' { Show-Files }

            # --- tempdb, moved and then made again by a restart ---
            Probe 'tempdb' {
                foreach ($file in Invoke-Sql "SELECT [name], [type_desc] FROM [tempdb].[sys].[database_files];") {
                    $name, $type = $file -split '\|'
                    Invoke-Sql "ALTER DATABASE [tempdb] MODIFY FILE (NAME = [$name], FILENAME = N'$Root\$name.$($type -eq 'LOG' ? 'ldf' : 'mdf')');" | Out-Null
                }
                Invoke-Tool sqllocaldb @('stop', $Instance); Invoke-Tool sqllocaldb @('start', $Instance)
                for ($i = 0; ; $i++) { try { Invoke-Sql 'SELECT 1;' | Out-Null; break } catch { if ($i -eq 5) { throw }; Start-Sleep 3 } }
                Invoke-Sql "SELECT [name], [physical_name] FROM [tempdb].[sys].[database_files];"
                Get-ChildItem "$Root\temp*.?df" | ForEach-Object { "on disk $($_.FullName) $($_.Length)" }
            }

            # --- Who reaches it: another process with this route's variables, then one with the runner's own ---
            $pipe = try { [regex]::Match((Invoke-Tool sqllocaldb @('info', $Instance)), 'np:\S+').Value } catch { '' }
            Probe 'open, same variables' { Open-Elsewhere "(localdb)\$Instance" }
            Probe 'caches' { "nuget $(dotnet nuget locals global-packages --list)"; "node home $(node -p "require('os').homedir()")"; "certificates $(@(Get-ChildItem Cert:\CurrentUser\My).Count)"; "temp $([System.IO.Path]::GetTempPath())" }
            $envHome, $envLocal = $env:USERPROFILE, $env:LOCALAPPDATA
            Set-Home $homeBefore $localBefore
            Probe 'open, runner variables' { Open-Elsewhere "(localdb)\$Instance" }
            Probe 'open by pipe, runner variables' { Open-Elsewhere $pipe }
            Set-Home $envHome $envLocal
            Probe 'events' { Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = $from } -ErrorAction SilentlyContinue | Where-Object { $_.ProviderName -like '*LocalDB*' -or $_.ProviderName -like 'MSSQL*' -and $_.LevelDisplayName -eq 'Error' } | Select-Object -First 6 | ForEach-Object { ("$($_.ProviderName) $($_.Message)" -replace '\s+', ' ') } }

            # --- Back to the runner's own settings ---
            sqllocaldb stop $Instance -k 2>&1 | Out-Null
            sqllocaldb delete $Instance 2>&1 | Out-Null
            Set-Home $homeBefore $localBefore
            Set-ItemProperty $shellFolders 'Local AppData' $registryBefore -Type ExpandString
        }
        throw 'The diagnostic is over.'
    }
    default { Write-Host 'Nothing to do in the diagnostic.' }
}
