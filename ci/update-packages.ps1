param (
    [Parameter(Mandatory)][string]$RepoName,
    [string]$OrgName,
    [bool]$DryRun = $false
)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

# Called by common-ci's nightly package update, which opens a pull request
# when this changes a file. No lock file is kept, so every install already
# takes the latest version each range allows. What this moves is the lowest
# version of each range, to the latest release within it, as npm update
# --save does, so a manifest says which release a build has been tested with.
#
# Each package.json and remote_package.json in git is changed, the second
# being the manifest a package is published with, so the two keep the same
# third party ranges. Only ranges that start with ^ or ~ are moved, and only
# within themselves, so no major version moves. An exact version, any other
# range and this repository's own fiftyone.* packages are left as they are.

# The latest release npm has within a range, or $null when it has none. npm
# ends with an error when nothing satisfies the range, such as when every
# release in it was unpublished. That range is left as it is, with a warning,
# so it does not hold up the others.
function Get-LatestInRange([string]$Name, [string]$Range) {
    $PSNativeCommandUseErrorActionPreference = $false
    $global:LASTEXITCODE = 0
    $answer = npm view "$Name@$Range" version --json 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "::warning::npm has no release of $Name within $Range, so it is left as it is."
        return $null
    }
    if (-not $answer) {
        return $null
    }
    # One version comes back as a string and several as a list, in no
    # order npm promises, so the highest is found by comparing them.
    return @($answer | ConvertFrom-Json) |
        Where-Object { $_ -match '^\d+\.\d+\.\d+$' } |
        Sort-Object { [version]$_ } | Select-Object -Last 1
}

# A full path, because .NET reads a relative path from the process's folder,
# which need not be PowerShell's.
$RepoPath = (Resolve-Path $RepoName).Path

$manifests = git -C $RepoPath ls-files -- '*package.json' '*remote_package.json' |
    Where-Object { (Split-Path -Leaf $_) -in 'package.json', 'remote_package.json' }

# Every third party range in the manifests, each asked of npm once.
$ranges = @{}
foreach ($manifest in $manifests) {
    $json = Get-Content -Raw (Join-Path $RepoPath $manifest) | ConvertFrom-Json -AsHashtable
    foreach ($section in 'dependencies', 'devDependencies') {
        if (-not $json.ContainsKey($section)) {
            continue
        }
        foreach ($name in $json[$section].Keys) {
            $range = $json[$section][$name]
            if ($name -notlike 'fiftyone.*' -and $range -match '^[~^]\d+\.\d+\.\d+$') {
                $ranges["$name@$range"] = @{ Name = $name; Range = $range }
            }
        }
    }
}

$moves = @{}
foreach ($key in $ranges.Keys | Sort-Object) {
    $name = $ranges[$key].Name
    $range = $ranges[$key].Range
    $latest = Get-LatestInRange $name $range
    if ($latest -and $latest -match '^\d+\.\d+\.\d+$' -and $latest -ne $range.Substring(1)) {
        $moves[$key] = @{ Name = $name; From = $range; To = $range[0] + $latest }
        Write-Output "$name $range -> $($range[0])$latest"
    }
}

# Only the range's text is changed, so each file keeps its layout.
foreach ($manifest in $manifests) {
    $path = Join-Path $RepoPath $manifest
    $text = [IO.File]::ReadAllText($path)
    $original = $text
    foreach ($move in $moves.Values) {
        $entry = '("' + [regex]::Escape($move.Name) + '"\s*:\s*")' + [regex]::Escape($move.From) + '"'
        $text = [regex]::Replace($text, $entry, '${1}' + $move.To.Replace('$', '$$') + '"')
    }
    if ($text -ne $original) {
        [IO.File]::WriteAllText($path, $text)
    }
}
if ($moves.Count -eq 0) {
    Write-Output "Every range already starts at the latest release within it."
}
