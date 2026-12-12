# SteamCMD prints a quoted KeyValues object surrounded by diagnostic output.
function Read-SteamVdfToken([string]$Text, [ref]$Offset) {
    $pattern = [regex]'\G\s*(?:"(?<value>(?:\\.|[^"\\])*)"|(?<brace>[{}]))'
    $token = $pattern.Match($Text, $Offset.Value)
    if (!$token.Success) { throw 'Malformed Steam application metadata' }
    $Offset.Value = $token.Index + $token.Length
    return $token
}

function Read-SteamVdfObject([string]$Text, [ref]$Offset) {
    $object = @{}
    while ($true) {
        $key = Read-SteamVdfToken $Text $Offset
        if ($key.Groups['brace'].Value -eq '}') { return $object }
        if (!$key.Groups['value'].Success) { throw 'Expected a Steam metadata key' }
        $name = $key.Groups['value'].Value
        if ($object.ContainsKey($name)) { throw "Duplicate Steam metadata key: $name" }
        $value = Read-SteamVdfToken $Text $Offset
        if ($value.Groups['brace'].Value -eq '{') {
            $object[$name] = Read-SteamVdfObject $Text $Offset
        } elseif ($value.Groups['value'].Success) {
            $object[$name] = $value.Groups['value'].Value
        } else {
            throw "Expected a Steam metadata value for $name"
        }
    }
}

function Get-EvrimaBuildId([string]$Text) {
    $app = [regex]::Match($Text, '(?m)^[ \t]*"412680"\s*\{')
    if (!$app.Success) { throw 'Steam application 412680 metadata not found' }
    $offset = $app.Index + $app.Length
    $node = Read-SteamVdfObject $Text ([ref]$offset)
    foreach ($key in @('depots', 'branches', 'evrima', 'buildid')) {
        if ($node -isnot [hashtable] -or !$node.ContainsKey($key)) {
            throw "Evrima branch build ID not found (missing $key)"
        }
        $node = $node[$key]
    }
    if ($node -isnot [string] -or $node -notmatch '^[0-9]+$') {
        throw 'Invalid Evrima branch build ID'
    }
    return $node
}

function Get-RemoteEvrimaBuildId([scriptblock]$Query, [int]$RetryDelaySeconds = 5) {
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            $result = & $Query $attempt
            if ($result.ExitCode -ne 0) {
                throw "SteamCMD app-info exited with code $($result.ExitCode)"
            }
            return (Get-EvrimaBuildId $result.Output)
        } catch {
            if ($attempt -eq 3) {
                throw "Unable to determine remote Evrima build ID after $attempt attempts: $($_.Exception.Message)"
            }
            Write-Warning "Steam metadata query attempt $attempt failed: $($_.Exception.Message); retrying"
            Start-Sleep -Seconds $RetryDelaySeconds
        }
    }
}

function Test-DumpRequired([string]$BuildId, [string]$RecordedBuildId, [bool]$HasDump, [bool]$Force) {
    return ($Force -or !$HasDump -or $BuildId -ne $RecordedBuildId)
}
