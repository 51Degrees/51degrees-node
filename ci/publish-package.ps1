param (
    [Parameter(Mandatory)][string]$RepoName,
    [Parameter(Mandatory)][boolean]$DryRun
)
# common-ci's script reads the npm token from the environment of the job that
# publishes.
./node/publish-package-npm.ps1 -RepoName:$RepoName -DryRun:$DryRun
