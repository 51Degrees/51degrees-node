# Takes no key or address. In GitHub Actions common-ci's
# steps/fetch-assets.ps1 restores every data file, the licensed ones
# included, from the one shared copy that its Nightly Shared Assets workflow
# downloads each day, and fails on a file that is not there. On a
# developer's machine it downloads a missing file, the licensed ones with the
# license key in _51DEGREES_LICENSE_KEY.
$ErrorActionPreference = 'Stop'

# PreBuild is a job from the nightly-publish-main workflow
if ($env:GITHUB_JOB -eq "PreBuild") {
    Write-Output "Skipping assets fetching"
    exit 0
}

$data = "$PSScriptRoot/../cxx/data"
$deviceDetectionData = "$data/device-detection"
$ipIntelligenceData = "$data/ip-intelligence"

# Earlier versions of this script linked the TAC file under these names. A
# developer's machine may still have the links, so they are removed, and no
# test reads the TAC file under a name that is not its own.
foreach ($oldLink in "$deviceDetectionData/Enterprise-HashV41.hash",
    "$PSScriptRoot/../device-detection/fiftyone.devicedetection.onpremise/tests/51Degrees-LiteV4.1.hash") {
    $item = Get-Item -LiteralPath $oldLink -Force -ErrorAction SilentlyContinue
    if ($item -and $item.LinkType) {
        # Deletes the link itself. Remove-Item can try to change a read-only
        # file the link points at.
        [System.IO.File]::Delete($oldLink)
    }
}

# Every data file the tests read is an asset, kept in ./assets, which the run
# caches once, so a test job restores the files rather than downloading them.

$assets = '51Degrees-LiteV4.1.hash', '20000 Evidence Records.yml',
    'TAC-HashV41.hash', '51Degrees.csv'

./steps/fetch-assets.ps1 -Assets $assets
foreach ($asset in $assets) {
    switch -Exact -CaseSensitive ($asset) {
        '51Degrees.csv' {New-Item -ItemType SymbolicLink -Force -Target "$PWD/assets/$_" -Path "$PSScriptRoot/../device-detection/fiftyone.devicedetection.cloud/tests/$_"}
        '51Degrees-LiteV4.1.hash' {New-Item -ItemType SymbolicLink -Force -Target "$PWD/assets/$_" -Path "$deviceDetectionData/$_", "$deviceDetectionData/51Degrees.hash"}
        default {New-Item -ItemType SymbolicLink -Force -Target "$PWD/assets/$_" -Path "$deviceDetectionData/$_"}
    }
}

# The free Lite file, under its asset name and under the name the data
# repository saves it as, which the tests and examples look for.
$liteAsset = '51Degrees-LiteIpiV41.ipi'
./steps/fetch-assets.ps1 -Assets $liteAsset
New-Item -ItemType SymbolicLink -Force -Target "$PWD/assets/$liteAsset" -Path "$ipIntelligenceData/$liteAsset", "$ipIntelligenceData/51Degrees-LiteV41.ipi"

$asset = '51Degrees-EnterpriseIpiV41.ipi'
./steps/fetch-assets.ps1 -Assets $asset
New-Item -ItemType SymbolicLink -Force -Target "$PWD/assets/$asset" -Path "$ipIntelligenceData/$asset"
# The Asn file the IP Intelligence tests use.
$asn = '51Degrees-IPIV4AsnIpiV41.ipi'
./steps/fetch-assets.ps1 -Assets $asn
Copy-Item "assets/$asn" $ipIntelligenceData

# Generate the evidence file used by tests and examples.
Push-Location $ipIntelligenceData
try {
    ./evidence-gen.ps1 -v4 10000 -v6 10000
} finally {
    Pop-Location
}
