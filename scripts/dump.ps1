param([Parameter(Mandatory)][string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/steam-build.ps1"
$ProgressPreference = 'SilentlyContinue'
$repo = Split-Path -Parent $PSScriptRoot
$root = Join-Path $env:RUNNER_TEMP 'evrima'
$steam = Join-Path $root 'steamcmd'
$server = Join-Path $root 'server'
$bin = Join-Path $server 'TheIsle\Binaries\Win64'
$ue4ss = Join-Path $bin 'ue4ss'
$logs = Join-Path $server 'TheIsle\Saved\Logs'

$logOffsets = @{}
function Write-LogUpdates([string]$Path, [switch]$Final) {
    $content = Get-Content -LiteralPath $Path -Raw -ErrorAction SilentlyContinue
    if (!$content) { return }
    $offset = [int]$logOffsets[$Path]
    if ($offset -gt $content.Length) { $offset = 0 }
    $end = if ($Final) { $content.Length } else { $content.LastIndexOf("`n") + 1 }
    if ($end -le $offset) { return }
    $name = Split-Path -Leaf $Path
    $content.Substring($offset, $end - $offset) -split '\r\n|\n|\r' |
        Where-Object { $_ -ne '' } | ForEach-Object { Write-Host "[$name] $_" }
    $logOffsets[$Path] = $end
}

function Stop-ChildProcess([System.Diagnostics.Process]$Process) {
    if (!$Process.HasExited) {
        try { $Process.Kill($true) }
        catch { if (!$Process.HasExited) { throw } }
        if (!$Process.WaitForExit(10000)) { throw "Process $($Process.Id) did not terminate" }
    }
}

function Invoke-SteamCmd([string]$Phase, [string[]]$Arguments, [int]$TimeoutSeconds, [switch]$Quiet) {
    $stdout = Join-Path $steam "$Phase.stdout.log"
    $stderr = Join-Path $steam "$Phase.stderr.log"
    Write-Host "Starting SteamCMD: $Phase"
    $child = Start-Process "$steam\steamcmd.exe" -WorkingDirectory $steam `
        -ArgumentList $Arguments -NoNewWindow -PassThru -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        while (!$child.WaitForExit(1000)) {
            if (!$Quiet) { Write-LogUpdates $stdout }
            Write-LogUpdates $stderr
            if ($timer.Elapsed.TotalSeconds -ge $TimeoutSeconds) {
                throw "SteamCMD $Phase timed out after $TimeoutSeconds seconds"
            }
        }
        Write-Host "SteamCMD $Phase exited with code $($child.ExitCode)"
        return @{ ExitCode = $child.ExitCode; Output = (Get-Content -LiteralPath $stdout -Raw) }
    } finally {
        try { Stop-ChildProcess $child }
        finally {
            if (!$Quiet -or !$child.HasExited -or $child.ExitCode -ne 0) { Write-LogUpdates $stdout -Final }
            Write-LogUpdates $stderr -Final
            $child.Dispose()
        }
    }
}

$force = $env:FORCE -eq 'true'
$recordedBuild = if (Test-Path "$repo\STEAM_BUILD_ID" -PathType Leaf) {
    ([string](Get-Content "$repo\STEAM_BUILD_ID" -Raw)).Trim()
} else { '' }
$hasDump = (Test-Path "$repo\UE4SS.jmap" -PathType Leaf) -and (Get-Item "$repo\UE4SS.jmap").Length -gt 0

Write-Host 'Downloading SteamCMD'
New-Item -ItemType Directory -Path $steam, $server | Out-Null
Invoke-WebRequest 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip' -OutFile "$root\steamcmd.zip" -ConnectionTimeoutSeconds 30 -OperationTimeoutSeconds 120
Expand-Archive "$root\steamcmd.zip" $steam
Push-Location $steam
try {
    if (!$force) {
        $remote = Get-RemoteEvrimaBuildId -Query {
            param($Attempt)
            Invoke-SteamCmd -Phase "app-info-$Attempt" -Arguments @('+login', 'anonymous', '+app_info_update', '1', '+app_info_print', '412680', '+quit') -TimeoutSeconds 180 -Quiet
        }
        Write-Host "Remote Steam build $remote"
        if (!(Test-DumpRequired $remote $recordedBuild $hasDump $force)) {
            Write-Host "Steam build $remote unchanged"
            return
        }
    }
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $install = Invoke-SteamCmd -Phase "install-$attempt" -Arguments @('+force_install_dir', ('"{0}"' -f $server), '+login', 'anonymous', '+app_info_update', '1', '+app_update', '412680', '-beta', 'evrima', '+quit') -TimeoutSeconds 600
        if ($install.ExitCode -eq 0 -and (Test-Path "$bin\TheIsleServer-Win64-Shipping.exe")) { break }
        if ($attempt -eq 3) { throw "SteamCMD failed to install Evrima (exit code $($install.ExitCode))" }
        Write-Warning "SteamCMD installation attempt $attempt failed (exit code $($install.ExitCode)); retrying"
        Start-Sleep -Seconds 5
    }
} finally {
    Pop-Location
}

$manifest = "$server\steamapps\appmanifest_412680.acf"
if (!(Test-Path $manifest)) { $manifest = "$steam\steamapps\appmanifest_412680.acf" }
$buildId = [regex]::Match((Get-Content $manifest -Raw), '"buildid"\s+"(\d+)"').Groups[1].Value
if (!$buildId) { throw 'Steam build ID not found' }

Write-Host "Installed Steam build $buildId"
if (!(Test-DumpRequired $buildId $recordedBuild $hasDump $force)) {
    Write-Host "Installed Steam build $buildId unchanged; skipping server launch"
    return
}
Write-Host 'Resolving UE4SS release'
$release = Invoke-RestMethod 'https://api.github.com/repos/UE4SS-RE/RE-UE4SS/releases/tags/experimental-latest' -ConnectionTimeoutSeconds 30 -OperationTimeoutSeconds 120
$asset = $release.assets | Where-Object { $_.name -like 'UE4SS_*.zip' } | Select-Object -First 1
if (!$asset) { throw 'UE4SS release asset not found' }
Write-Host "Downloading UE4SS: $($asset.name) (asset ID $($asset.id))"
Invoke-WebRequest $asset.browser_download_url -OutFile "$root\ue4ss.zip" -ConnectionTimeoutSeconds 30 -OperationTimeoutSeconds 120
Write-Host 'Extracting UE4SS and configuring server'
Expand-Archive "$root\ue4ss.zip" $bin
$mods = Join-Path $ue4ss 'Mods'
New-Item -ItemType Directory -Path "$mods\JMapDumper\Scripts" -Force | Out-Null
Copy-Item "$repo\server\main.lua" "$mods\JMapDumper\Scripts\main.lua"
Set-Content "$mods\mods.txt" 'JMapDumper : 1' -Encoding ascii
$settings = "$ue4ss\UE4SS-settings.ini"
$ini = Get-Content $settings -Raw
$ini = $ini -replace '(?m)^(ConsoleEnabled|GuiConsoleEnabled)\s*=[^\r\n]*', '$1 = 0'
Set-Content $settings $ini -NoNewline
$config = Join-Path $server 'TheIsle\Saved\Config\WindowsServer'
New-Item -ItemType Directory -Path $config -Force | Out-Null
Copy-Item "$repo\server\Game.ini", "$repo\server\Engine.ini" $config -Force

Write-Host 'Launching Evrima dedicated server'
$process = Start-Process "$bin\TheIsleServer-Win64-Shipping.exe" -WorkingDirectory $bin `
    -ArgumentList '/Game/TheIsle/Maps/Game/Gateway/Gateway?', '-log', '-forcelogflush', '-unattended', '-nullrhi', '-nosound' -PassThru
try {
    Write-Host "Server PID: $($process.Id); waiting for JMap generation (15-minute timeout)"
    $deadline = (Get-Date).AddMinutes(15)
    do {
        Get-ChildItem $logs, $ue4ss -Filter '*.log' -File -ErrorAction SilentlyContinue |
            ForEach-Object { Write-LogUpdates $_.FullName }
        if (Test-Path -LiteralPath "$ue4ss\UE4SS.log" -PathType Leaf) {
            $failed = Select-String -Path "$ue4ss\UE4SS.log" -Pattern '\[JMapDumper\] ERROR:' | Select-Object -Last 1
            if ($failed) { throw "Lua dumper failed: $($failed.Line)" }
            $completed = Select-String -Path "$ue4ss\UE4SS.log" -Pattern '\[JMapGenerator\] Output file: (.+\.jmap)\s*$' | Select-Object -Last 1
        }
        if ($process.HasExited) { throw "Server exited before generating a JMap (exit code $($process.ExitCode))" }
        if ($completed) { break }
        if ((Get-Date) -ge $deadline) { throw 'JMap dump timed out after 15 minutes' }
        Start-Sleep -Seconds 2
    } while ($true)
    $dump = $completed.Matches[0].Groups[1].Value.Trim()
    if (![IO.Path]::IsPathRooted($dump)) { $dump = Join-Path $ue4ss $dump }
} finally {
    try { Stop-ChildProcess $process }
    finally {
        Get-ChildItem $logs, $ue4ss -Filter '*.log' -File -ErrorAction SilentlyContinue |
            ForEach-Object { Write-LogUpdates $_.FullName -Final }
        $process.Dispose()
    }
}

$version = Get-ChildItem $logs -Filter '*.log' -File |
    Select-String 'LogNetVersion: Set ProjectVersion to (\d+(?:\.\d+)+)' |
    Select-Object -Last 1
if (!$version) { throw 'Game version not found in server log' }
Write-Host "Collecting JMap for game version $($version.Matches[0].Groups[1].Value)"
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
Copy-Item -LiteralPath $dump -Destination "$OutputDirectory\UE4SS.jmap"
Set-Content "$OutputDirectory\VERSION" $version.Matches[0].Groups[1].Value -Encoding ascii
Set-Content "$OutputDirectory\STEAM_BUILD_ID" $buildId -Encoding ascii
