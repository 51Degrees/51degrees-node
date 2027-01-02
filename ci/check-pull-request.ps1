# The checks that .github/workflows/check-pull-request.yml runs on every pull
# request, whichever files it changes.
#
# ESLint allows no warning. It reads the source alone, so no native engine is
# built.

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

Push-Location (Join-Path $PSScriptRoot '..')
try {
    npm install --ignore-scripts --no-audit --no-fund
    npm run lint
} finally {
    Pop-Location
}
