param (
    [Parameter(Mandatory=$true)]
    [string]$RepoName
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

# A failure leaves test-results/unit-tests-failed rather than stopping here,
# so run-integration-tests.ps1, which runs next, still runs its tests and
# then fails the run, naming the unit tests.
Push-Location $RepoName
try {
    Write-Host 'Running unit tests'
    $env:JEST_JUNIT_OUTPUT_DIR = 'test-results/unit'
    $unitTestsFailed = 'test-results/unit-tests-failed'
    Remove-Item $unitTestsFailed -ErrorAction SilentlyContinue
    try {
        npm run unit-test
    } catch {
        Write-Host "::error title=Unit tests failed::$_"
        New-Item -ItemType Directory -Force 'test-results' | Out-Null
        Set-Content -Path $unitTestsFailed -Value "$_"
        # The failure is recorded, so the exit code npm left must not stop
        # the run before the integration tests.
        $global:LASTEXITCODE = 0
    }
} finally { Pop-Location }
