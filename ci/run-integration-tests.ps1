param (
    [Parameter(Mandatory)][string]$RepoName,
    # False, from select-options.ps1, on every entry of a pull request but
    # one, so the browser contract runs once.
    [bool]$SeleniumContract = $true
)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

# The tests read each key under its own _51DEGREES_ name, which is in the
# environment before this runs.

# Each part runs whatever the parts before it gave, and the run fails at the
# end naming every part that failed, so one failure does not hide the results
# of the tests after it. run-unit-tests.ps1 runs just before this and leaves
# this file when the unit tests failed.
$unitTestsFailed = Join-Path $RepoName 'test-results/unit-tests-failed'
$failed = @()
if (Test-Path $unitTestsFailed) {
    $failed += 'the unit tests'
}

# The tests that need one of these keys or data files are skipped where it is
# missing, as in a fresh clone. CI has all of them, so here a missing one fails
# the run. The stand-in in the example configuration files is not a key.
foreach ($name in '_51DEGREES_RESOURCE_KEY_BESPOKE', '_51DEGREES_RESOURCE_KEY_51DID') {
    $value = "$([Environment]::GetEnvironmentVariable($name))".Trim()
    if ($value -in '', '!!YOUR_RESOURCE_KEY!!') {
        Write-Host "::error title=Missing key::$name is not set, so the tests that need it were skipped."
        $failed += "the check that $name is set"
    }
}
foreach ($file in 'cxx/data/device-detection/TAC-HashV41.hash',
    'cxx/data/device-detection/20000 Evidence Records.yml',
    'cxx/data/ip-intelligence/51Degrees-EnterpriseIpiV41.ipi',
    'cxx/data/ip-intelligence/51Degrees-IPIV4AsnIpiV41.ipi',
    'device-detection/fiftyone.devicedetection.cloud/tests/51Degrees.csv') {
    # Opened, because Test-Path is true for a link to a file that is gone.
    try {
        [System.IO.File]::OpenRead((Join-Path $PWD $RepoName $file)).Dispose()
    } catch {
        Write-Host "::error title=Missing data file::$file is missing, so the tests that need it were skipped."
        $failed += "the check that $file is there"
    }
}

Push-Location $RepoName
try {
    Write-Host 'Running integration tests'
    $env:JEST_JUNIT_OUTPUT_DIR = 'test-results/integration'
    npm run integration-test
} catch {
    Write-Host "::error title=Integration tests failed::$_"
    $failed += 'the integration tests'
} finally { Pop-Location }

try {
    & $PSScriptRoot/run-contract-tests.ps1 -SeleniumContract $SeleniumContract
} catch {
    Write-Host "::error title=Selenium contract tests failed::$_"
    $failed += 'the Selenium contract tests'
}

if ($failed) {
    throw "These failed, as the output above shows: $($failed -join ', ')."
}
