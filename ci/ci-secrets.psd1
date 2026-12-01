# The organization secrets this repository's own test scripts read, which
# common-ci exports under their own names to the jobs that run those scripts.
# ci/setup-environment.ps1 gives each Accept-CH key to the tests under the
# _51DEGREES_RESOURCE_KEY_ name they read.
@{
    Scripts = @(
        'ACCEPTCH_BROWSER_KEY'
        'ACCEPTCH_HARDWARE_KEY'
        'ACCEPTCH_NONE_KEY'
        'ACCEPTCH_PLATFORM_KEY'
    )
}
