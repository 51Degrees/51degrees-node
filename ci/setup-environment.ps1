param (
    [Parameter(Mandatory=$true)]
    [string]$RepoName
)

# The enterprise IP Intelligence data file used in CI is 5.7GB and the update
# tests make a temporary copy of it, which does not fit in the space left on
# the hosted Linux runners. Remove preinstalled toolchains this build never
# uses to make room.
if ($IsLinux -and $env:GITHUB_ACTIONS -eq "true") {
    Write-Output "Freeing runner disk space"
    sudo rm -rf /usr/local/lib/android /usr/share/dotnet /usr/local/.ghcup /usr/share/swift
    df -h /
}

# Resource key environment variables follow the 51Degrees convention, which
# is that every one of them starts with '_51DEGREES_RESOURCE_KEY'. These names
# are read by the examples and the tests across every product in this
# repository. The shared workflow exports each secret under its own name
# before this runs: every _51DEGREES_ secret, and the Accept-CH keys that
# ci/ci-secrets.psd1 lists.
$env:_51DEGREES_RESOURCE_KEY = $env:_51DEGREES_RESOURCE_KEY_BESPOKE
$env:_51DEGREES_RESOURCE_KEY_SUPER = $env:_51DEGREES_RESOURCE_KEY_BESPOKE
$env:_51DEGREES_RESOURCE_KEY_PLATFORM = $env:ACCEPTCH_PLATFORM_KEY
$env:_51DEGREES_RESOURCE_KEY_HARDWARE = $env:ACCEPTCH_HARDWARE_KEY
$env:_51DEGREES_RESOURCE_KEY_BROWSER = $env:ACCEPTCH_BROWSER_KEY
$env:_51DEGREES_RESOURCE_KEY_NO_SETHEADER = $env:ACCEPTCH_NONE_KEY

./node/setup-environment.ps1 -RepoName $RepoName

if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
