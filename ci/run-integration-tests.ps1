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
