param([Parameter(Mandatory)][string]$OutputDirectory)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = Split-Path -Parent $PSScriptRoot
$root = Join-Path $env:RUNNER_TEMP 'evrima'
$steam = Join-Path $root 'steamcmd'
$server = Join-Path $root 'server'
$bin = Join-Path $server 'TheIsle\Binaries\Win64'
$ue4ss = Join-Path $bin 'ue4ss'
$logs = Join-Path $server 'TheIsle\Saved\Logs'

New-Item -ItemType Directory -Path $steam, $server | Out-Null
Invoke-WebRequest 'https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip' -OutFile "$root\steamcmd.zip"
Expand-Archive "$root\steamcmd.zip" $steam
Push-Location $steam
try {
    if ($env:FORCE -ne 'true' -and (Test-Path "$repo\STEAM_BUILD_ID") -and (Test-Path "$repo\UE4SS.jmap")) {
        $info = (& .\steamcmd.exe +login anonymous +app_info_update 1 +app_info_print 412680 +quit | Out-String)
        $branch = [regex]::Match($info, '(?ms)^\s*"evrima"\s*\{([^}]*)\}')
        $remote = [regex]::Match($branch.Groups[1].Value, '"buildid"\s+"(\d+)"').Groups[1].Value
        if ($remote -and $remote -eq (Get-Content "$repo\STEAM_BUILD_ID" -Raw).Trim()) {
            Write-Host "Steam build $remote unchanged"
            return
        }
    }
    & .\steamcmd.exe +force_install_dir $server +login anonymous +app_update 412680 -beta evrima +quit
    if ($LASTEXITCODE -ne 0) { throw "SteamCMD exited with $LASTEXITCODE" }
} finally {
    Pop-Location
}

$manifest = "$server\steamapps\appmanifest_412680.acf"
if (!(Test-Path $manifest)) { $manifest = "$steam\steamapps\appmanifest_412680.acf" }
$buildId = [regex]::Match((Get-Content $manifest -Raw), '"buildid"\s+"(\d+)"').Groups[1].Value
if (!$buildId) { throw 'Steam build ID not found' }

$release = Invoke-RestMethod 'https://api.github.com/repos/UE4SS-RE/RE-UE4SS/releases/tags/experimental-latest'
$asset = $release.assets | Where-Object { $_.name -like 'UE4SS_*.zip' } | Select-Object -First 1
Invoke-WebRequest $asset.browser_download_url -OutFile "$root\ue4ss.zip"
Expand-Archive "$root\ue4ss.zip" $bin
$mods = Join-Path $ue4ss 'Mods'
New-Item -ItemType Directory -Path "$mods\JMapDumper\Scripts" -Force | Out-Null
Copy-Item "$repo\server\main.lua" "$mods\JMapDumper\Scripts\main.lua"
Set-Content "$mods\mods.txt" 'JMapDumper : 1' -Encoding ascii
$settings = "$ue4ss\UE4SS-settings.ini"
$ini = Get-Content $settings -Raw
$ini = $ini -replace '(?m)^(ConsoleEnabled|GuiConsoleEnabled|EnableDumping)\s*=.*
$config = Join-Path $server 'TheIsle\Saved\Config\WindowsServer'
New-Item -ItemType Directory -Path $config -Force | Out-Null
Copy-Item "$repo\server\Game.ini", "$repo\server\Engine.ini" $config -Force

$process = Start-Process "$bin\TheIsleServer-Win64-Shipping.exe" -WorkingDirectory $bin `
    -ArgumentList '-log', '-forcelogflush', '-unattended', '-nullrhi', '-nosound' -PassThru
try {
    $deadline = (Get-Date).AddMinutes(15)
    do {
        if ($process.HasExited) { throw 'Server exited before generating a JMap' }
        if ((Get-Date) -ge $deadline) { throw 'JMap dump timed out' }
        Start-Sleep -Seconds 2
        $completed = Select-String -Path "$ue4ss\UE4SS.log" -Pattern '\[JMapGenerator\] Output file: (.+\.jmap)\s*$' -ErrorAction SilentlyContinue | Select-Object -Last 1
    } until ($completed)
    $dump = $completed.Matches[0].Groups[1].Value.Trim()
    if (![IO.Path]::IsPathRooted($dump)) { $dump = Join-Path $ue4ss $dump }
} finally {
    if (!$process.HasExited) {
        $process.Kill()
        $process.WaitForExit()
    }
    Get-ChildItem $logs, $ue4ss -Filter '*.log' -File -ErrorAction SilentlyContinue |
        ForEach-Object { Get-Content $_.FullName -Tail 30 -ErrorAction SilentlyContinue }
}

$version = Get-ChildItem $logs -Filter '*.log' -File |
    Select-String 'LogNetVersion: Set ProjectVersion to (\d+(?:\.\d+)+)' |
    Select-Object -Last 1
if (!$version) { throw 'Game version not found in server log' }
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
Copy-Item -LiteralPath $dump -Destination "$OutputDirectory\UE4SS.jmap"
Set-Content "$OutputDirectory\VERSION" $version.Matches[0].Groups[1].Value -Encoding ascii
Set-Content "$OutputDirectory\STEAM_BUILD_ID" $buildId -Encoding ascii
, '$1 = 0'
Set-Content $settings $ini -NoNewline
$config = Join-Path $server 'TheIsle\Saved\Config\WindowsServer'
New-Item -ItemType Directory -Path $config -Force | Out-Null
Copy-Item "$repo\server\Game.ini", "$repo\server\Engine.ini" $config -Force

$process = Start-Process "$bin\TheIsleServer-Win64-Shipping.exe" -WorkingDirectory $bin `
    -ArgumentList '-log', '-forcelogflush', '-unattended', '-nullrhi', '-nosound' -PassThru
try {
    $deadline = (Get-Date).AddMinutes(15)
    do {
        if ($process.HasExited) { throw 'Server exited before generating a JMap' }
        if ((Get-Date) -ge $deadline) { throw 'JMap dump timed out' }
        Start-Sleep -Seconds 2
        $completed = Select-String -Path "$ue4ss\UE4SS.log" -Pattern '\[JMapGenerator\] Output file: (.+\.jmap)\s*$' -ErrorAction SilentlyContinue | Select-Object -Last 1
    } until ($completed)
    $dump = $completed.Matches[0].Groups[1].Value.Trim()
    if (![IO.Path]::IsPathRooted($dump)) { $dump = Join-Path $ue4ss $dump }
} finally {
    if (!$process.HasExited) {
        $process.Kill()
        $process.WaitForExit()
    }
    Get-ChildItem $logs, $ue4ss -Filter '*.log' -File -ErrorAction SilentlyContinue |
        ForEach-Object { Get-Content $_.FullName -Tail 30 -ErrorAction SilentlyContinue }
}

$version = Get-ChildItem $logs -Filter '*.log' -File |
    Select-String 'LogNetVersion: Set ProjectVersion to (\d+(?:\.\d+)+)' |
    Select-Object -Last 1
if (!$version) { throw 'Game version not found in server log' }
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
Copy-Item -LiteralPath $dump -Destination "$OutputDirectory\UE4SS.jmap"
Set-Content "$OutputDirectory\VERSION" $version.Matches[0].Groups[1].Value -Encoding ascii
Set-Content "$OutputDirectory\STEAM_BUILD_ID" $buildId -Encoding ascii
