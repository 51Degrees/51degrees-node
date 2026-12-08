param (
    [Parameter(Mandatory=$true)]
    [string]$RepoName,
    [Parameter(Mandatory=$true)]
    [string]$Name
)

# The published graphs are measured with the licensed data files only, the
# TAC file for device detection and the Enterprise file for IP Intelligence.
# The run fails when one is missing, or when the tier the example prints for
# the file it loaded is not a licensed one. Both examples write
# DetectionsPerSecond and AvgMillisecsPerDetection. Their figures go in the
# one results file of this configuration, results_<Name>.json, because the
# shared performance comparison reads no other, and each figure's name names
# its graph, so IP Intelligence gives lookups where device detection gives
# detections, as the Go, Rust and C graphs do.
$tests = @(
    @{
        DataFile = 'cxx/data/device-detection/TAC-HashV41.hash'
        Tier = 'Using a (TAC|Enterprise) data file'
        Evidence = 'cxx/data/device-detection/20000 Evidence Records.yml'
        Script = 'device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/performance-console/performance.js'
        Output = 'summary-device-detection.json'
        Figures = @{
            HigherIsBetter = @{ DetectionsPerSecond = 'DetectionsPerSecond' }
            LowerIsBetter = @{ AvgMillisecsPerDetection = 'AvgMillisecsPerDetection' }
        }
    }
    @{
        DataFile = 'cxx/data/ip-intelligence/51Degrees-EnterpriseIpiV41.ipi'
        Tier = 'Using a IPIV4Enterprise data file'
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
        # Pass the files explicitly, so the graph is measured with the
        # licensed data file rather than whichever file the example's folder
        # search finds first. The example prints the tier and path of the
        # file it loaded.
        if (-not (Test-Path $test.DataFile)) {
            throw ("$($test.DataFile) is missing. The performance tests " +
                "run only on the licensed data files.")
        }
        $fileArgs = '--evidence', $test.Evidence, '--datafile', $test.DataFile
        Remove-Item -Path $test.Output -ErrorAction SilentlyContinue
        node $test.Script @fileArgs --jsonoutput $test.Output | Tee-Object -Variable lines
        if ($LASTEXITCODE -ne 0) {
            $testsFailed = $true
        }
        # The tier is read from the data set the engine loaded, so a free
        # file put under a licensed name is found here, before any figure is
        # taken.
        if (-not ($lines -match $test.Tier)) {
            if ($LASTEXITCODE -ne 0) {
                throw "$($test.Script) failed with exit code $LASTEXITCODE."
            }
            throw ("$($test.Script) did not load a licensed data file. " +
                "Expected a line matching '$($test.Tier)'.")
        }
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
