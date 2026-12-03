param (
    [Parameter(Mandatory=$true)]
    [string]$RepoName,
    [Parameter(Mandatory=$true)]
    [string]$Name
)

# The first of the data files that is there is used. Both examples write
# DetectionsPerSecond and AvgMillisecsPerDetection. Their figures go in the
# one results file of this configuration, results_<Name>.json, because the
# shared performance comparison reads no other, and each figure's name names
# its graph, so IP Intelligence gives lookups where device detection gives
# detections, as the Go, Rust and C graphs do.
$tests = @(
    @{
        DataFiles = 'cxx/data/device-detection/Enterprise-HashV41.hash', 'cxx/data/device-detection/51Degrees-LiteV4.1.hash'
        Evidence = 'cxx/data/device-detection/20000 Evidence Records.yml'
        Script = 'device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/performance-console/performance.js'
        Output = 'summary-device-detection.json'
        Figures = @{
            HigherIsBetter = @{ DetectionsPerSecond = 'DetectionsPerSecond' }
            LowerIsBetter = @{ AvgMillisecsPerDetection = 'AvgMillisecsPerDetection' }
        }
    }
    @{
        DataFiles = 'cxx/data/ip-intelligence/51Degrees-EnterpriseIpiV41.ipi', 'cxx/data/ip-intelligence/51Degrees-LiteV41.ipi'
        Evidence = 'cxx/data/ip-intelligence/evidence.yml'
        Script = 'ip-intelligence/fiftyone.ipintelligence.onpremise/examples/onpremise/performance-console/performance.js'
        Output = 'summary-ip-intelligence.json'
        Figures = @{
            HigherIsBetter = @{ DetectionsPerSecond = 'LookupsPerSecond' }
            LowerIsBetter = @{ AvgMillisecsPerDetection = 'AvgMillisecsPerLookup' }
        }
    }
)

$testsFailed = $false
$summary = @{ HigherIsBetter = [ordered]@{}; LowerIsBetter = [ordered]@{} }

Push-Location $RepoName
try
{
    Write-Output "Running performance tests"
    $env:JEST_JUNIT_OUTPUT_DIR = 'test-results/performance'

    $perfSummary = New-Item -ItemType directory -Path test-results/performance-summary -Force

    foreach ($test in $tests) {
        # Pass the files explicitly, so the graph is measured with the full
        # data file rather than whichever file of that name the example's
        # folder search finds first. Without a license key the TAC file isn't
        # downloaded, so the Lite file is used.
        $fileArgs = @('--evidence', $test.Evidence)
        $dataFile = $test.DataFiles | Where-Object { Test-Path $_ } | Select-Object -First 1
        if ($dataFile) {
            $fileArgs += '--datafile', $dataFile
        }
        Remove-Item -Path $test.Output -ErrorAction SilentlyContinue
        node $test.Script @fileArgs --jsonoutput $test.Output || $($testsFailed = $true)
        if (-not (Test-Path $test.Output)) {
            throw "$($test.Script) wrote no summary"
        }
        $figures = Get-Content -Raw $test.Output | ConvertFrom-Json -AsHashtable
        foreach ($section in $test.Figures.Keys) {
            foreach ($figure in $test.Figures[$section].GetEnumerator()) {
                $summary[$section][$figure.Value] = $figures[$section][$figure.Key]
            }
        }
        Remove-Item -Path $test.Output
    }

    $summary | ConvertTo-Json -Depth 3 | Set-Content "$perfSummary/results_$Name.json"
} finally {
    Pop-Location
}
exit $testsFailed ? 1 : 0
