<#
.SYNOPSIS
    Runs the examples' own tests against the packages published on npm.

.DESCRIPTION
    The packages listed in ci/packages.json are installed from npm, each at
    the version npm gives as latest, into a folder that holds nothing else
    from this repository but the examples, the helpers their tests read and
    the data folder. A step fails if any 51Degrees package comes from
    anywhere but the npm registry, or at any other version.

    Each package's examples come from the tag of its latest release, so the
    examples match the code they run against. With -FromCheckout they come
    from the checkout instead, which shows what an example not yet released
    needs.

    Some examples load a file of their own package by a relative path, as
    they sit inside the package folder. That folder holds links to the
    installed package's files, so those paths reach the published code too.

    The examples' shared helpers (fiftyone.devicedetection.shared and
    fiftyone.ipintelligence.shared) come from the release tag too. npm has
    only an older release of each, which the published packages depend on,
    without the helpers the examples load by a relative path. That is the
    one thing the examples load from this repository rather than npm.

    The data files come from the assets folder common-ci's fetch-assets
    fills, so no example downloads one. They are the free files and two
    Enterprise files. The update examples refuse a Lite file, and the IP
    Intelligence examples' tests use the Enterprise file when it is there.
    A data file that is missing is an error.

    A package that has never been released, so that npm does not have it and
    it has no release tag, is left out, and the run says so.

    The run fails when a test fails, when a suite cannot load, or when no
    test passed. It prints how many tests passed and which were skipped.

.PARAMETER Assets
    The folder holding the fetched data files.

.PARAMETER Destination
    The folder the examples are copied to. Anything in it is removed first.

.PARAMETER FromCheckout
    Take the examples from the checkout rather than the release tags.
#>
param (
    [string]$Assets = 'assets',
    [string]$Destination = (Join-Path ([IO.Path]::GetTempPath()) 'examples-published'),
    [switch]$FromCheckout
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true

$repo = (Resolve-Path "$PSScriptRoot/..").Path
$Assets = (Resolve-Path $Assets).Path

# The packages npm has, by name, with their folders here.
$packages = @(Get-Content -Raw "$repo/ci/packages.json" | ConvertFrom-Json |
    Where-Object Publish)

# The latest version of each, as npm gives it. A package with no release tag
# that npm does not have is waiting for its first release, so it is left out.
# Any other package npm does not have stops the run.
$versions = [ordered]@{}
$packages = @(foreach ($package in $packages) {
    $PSNativeCommandUseErrorActionPreference = $false
    $answer = @(npm view $package.Name dist-tags.latest 2>&1)
    $code = $LASTEXITCODE
    $PSNativeCommandUseErrorActionPreference = $true
    $version = "$($answer | Where-Object { $_ -isnot [Management.Automation.ErrorRecord] })".Trim()
    if ($code -ne 0 -or -not $version) {
        if ("$answer" -match '\bE404\b' -and
            -not (git -C $repo tag --list "$($package.Name)/*")) {
            Write-Host "$($package.Name) has never been released, so it is left out."
            continue
        }
        throw "npm has no latest version of $($package.Name). $answer"
    }
    $versions[$package.Name] = $version
    $package
})
if (-not $packages) {
    throw 'None of the packages has been released.'
}

if (Test-Path $Destination) {
    Remove-Item -Recurse -Force $Destination
}
New-Item -ItemType Directory -Path $Destination | Out-Null
$Destination = (Resolve-Path $Destination).Path

# Copies one file or folder from a source tree to the same place under the
# destination.
function Copy-ToDestination ([string]$Source, [string]$Relative) {
    $target = Join-Path $Destination $Relative
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    Copy-Item -Recurse -Force (Join-Path $Source $Relative) $target
}

# Each package's examples, and the helpers its tests folder holds for them.
# The tests themselves stay behind, as they test the package's own code.
$staging = Join-Path ([IO.Path]::GetTempPath()) "examples-published-$PID"
Write-Host 'Packages from npm, and where their examples come from'
foreach ($package in $packages) {
    $source = $repo
    $from = 'the checkout'
    if (-not $FromCheckout) {
        $tag = "$($package.Name)/$($versions[$package.Name])"
        if (-not (git -C $repo tag --list $tag)) {
            throw "There is no tag $tag. Fetch the tags first."
        }
        $source = Join-Path $staging $package.Name
        New-Item -ItemType Directory -Force -Path $source | Out-Null
        git -C $repo archive --format=tar -o "$source.tar" $tag -- $package.Path
        tar -xf "$source.tar" -C $source
        $from = "tag $tag"
    }
    Write-Host "  $($package.Name) $($versions[$package.Name]), examples from $from"
    if (Test-Path "$source/$($package.Path)/examples") {
        Copy-ToDestination $source "$($package.Path)/examples"
    }
    if (Test-Path "$source/$($package.Path)/tests") {
        Get-ChildItem "$source/$($package.Path)/tests" -File -Filter *.js |
            Where-Object Name -NotLike '*.test.js' |
            ForEach-Object { Copy-ToDestination $source "$($package.Path)/tests/$($_.Name)" }
    }
}

# The shared folders hold the examples' own helpers, which the examples
# load by a relative path. npm's copies are an older release without them.
# Each folder comes from the release tags of the published packages beside
# it, which must all hold the same folder, so it matches their examples.
foreach ($package in @(Get-Content -Raw "$repo/ci/packages.json" | ConvertFrom-Json |
        Where-Object { -not $_.Publish })) {
    $source = $repo
    $from = 'the checkout'
    if (-not $FromCheckout) {
        $area = ($package.Path -split '/')[0]
        $tags = @($packages | Where-Object { ($_.Path -split '/')[0] -eq $area } |
            ForEach-Object { "$($_.Name)/$($versions[$_.Name])" })
        $trees = @($tags | ForEach-Object { git -C $repo rev-parse "${_}:$($package.Path)" } |
            Sort-Object -Unique)
        if ($trees.Count -ne 1) {
            throw "The releases beside $($package.Name) hold different copies of it: $($tags -join ', ')."
        }
        $tag = $tags[0]
        $source = Join-Path $staging $package.Name
        New-Item -ItemType Directory -Force -Path $source | Out-Null
        git -C $repo archive --format=tar -o "$source.tar" $tag -- $package.Path
        tar -xf "$source.tar" -C $source
        $from = "tag $tag"
    }
    Write-Host "  $($package.Name), the examples' helpers, from $from"
    Copy-ToDestination $source $package.Path
    Remove-Item -Recurse -Force "$Destination/$($package.Path)/__tests__" -ErrorAction SilentlyContinue
}
if (Test-Path $staging) {
    Remove-Item -Recurse -Force $staging
}

# The Jest settings for each area the examples are in, and the setup the
# whole run uses.
$rootManifest = Get-Content -Raw "$repo/package.json" | ConvertFrom-Json
$projects = @($rootManifest.jest.projects |
    Where-Object { $_.rootDir -ne 'ci' -and (Test-Path "$Destination/$($_.rootDir)") })
foreach ($project in $projects) {
    foreach ($file in $project.setupFilesAfterEnv) {
        if ($file.StartsWith('<rootDir>/')) {
            Copy-ToDestination $repo "$($project.rootDir)/$($file.Substring(10))"
        }
    }
}
Copy-ToDestination $repo 'ci/jestGlobalSetup.js'

# The data folder holds a link for each data file, which the examples look
# for. The download scripts are left out, so an example that misses a file
# fails rather than downloading it.
$data = 'cxx/data'
if (-not (Test-Path "$repo/$data/device-detection")) {
    throw "$data is empty. Check out the submodules first."
}
Copy-ToDestination $repo $data
Remove-Item -Force "$Destination/$data/get-data-files.*", "$Destination/$data/.git" -ErrorAction SilentlyContinue

# Each fetched data file, and the names the tests read it under.
$files = [ordered]@{
    '51Degrees-LiteV4.1.hash' = @(
        'device-detection/51Degrees-LiteV4.1.hash'
        # The 4.6.2 tests' helper reads this name. Remove it with the next
        # release.
        'device-detection/51Degrees.hash')
    '20000 Evidence Records.yml' = @(
        'device-detection/20000 Evidence Records.yml')
    '51Degrees-LiteIpiV41.ipi' = @(
        'ip-intelligence/51Degrees-LiteV41.ipi'
        'ip-intelligence/51Degrees-LiteIpiV41.ipi')
    '51Degrees-IPIV4AsnIpiV41.ipi' = @(
        'ip-intelligence/51Degrees-IPIV4AsnIpiV41.ipi')
    'TAC-HashV41.hash' = @(
        'device-detection/TAC-HashV41.hash')
    '51Degrees-EnterpriseIpiV41.ipi' = @(
        'ip-intelligence/51Degrees-EnterpriseIpiV41.ipi')
}
# The example tests of release 4.6.2 read the TAC file as
# Enterprise-HashV41.hash, so a release whose tests read that name gets it
# too. Remove this with the next release.
$readsOldTacName = @(Get-ChildItem -Recurse -File -Filter *.test.js `
        "$Destination/device-detection" -ErrorAction SilentlyContinue |
    Select-String -SimpleMatch "'Enterprise-HashV41.hash'" -List).Count -gt 0
if ($readsOldTacName) {
    $files['TAC-HashV41.hash'] += 'device-detection/Enterprise-HashV41.hash'
}
$missing = @($files.Keys | Where-Object { -not (Test-Path -PathType Leaf (Join-Path $Assets $_)) })
if ($missing) {
    throw "These data files are not in ${Assets}: $($missing -join ', ')"
}
foreach ($asset in $files.Keys) {
    foreach ($name in $files[$asset]) {
        New-Item -ItemType SymbolicLink -Force -Path "$Destination/$data/$name" `
            -Target (Join-Path $Assets $asset) | Out-Null
    }
}

# The manifest names each package at its exact latest version, and the
# packages the examples and their tests use from outside 51Degrees at the
# versions this repository asks for.
$dependencies = [ordered]@{}
foreach ($name in $versions.Keys) {
    $dependencies[$name] = $versions[$name]
}
foreach ($list in $rootManifest.dependencies, $rootManifest.devDependencies) {
    foreach ($property in $list.PSObject.Properties) {
        if (-not $property.Name.StartsWith('fiftyone.')) {
            $dependencies[$property.Name] = $property.Value
        }
    }
}
$manifest = [ordered]@{
    name = 'examples-against-published-packages'
    private = $true
    dependencies = $dependencies
    jest = [ordered]@{
        globalSetup = '<rootDir>/ci/jestGlobalSetup.js'
        projects = $projects
    }
}
$manifest | ConvertTo-Json -Depth 10 | Set-Content "$Destination/package.json"

$results = Join-Path $Destination 'examples-test-results.json'
Push-Location $Destination
try {
    npm install --no-audit --no-fund

    # Every 51Degrees package in the tree, at any depth, must come from the
    # npm registry at the latest version. A link or a folder would be this
    # repository's code.
    $lock = Get-Content -Raw package-lock.json | ConvertFrom-Json -AsHashtable
    $found = 0
    foreach ($entry in $lock.packages.GetEnumerator()) {
        $name = ($entry.Key -split 'node_modules/')[-1]
        if (-not $name.StartsWith('fiftyone.')) { continue }
        $found++
        $resolved = "$($entry.Value.resolved)"
        if ($entry.Value.link -or
            -not $resolved.StartsWith('https://registry.npmjs.org/')) {
            throw "$($entry.Key) does not come from the npm registry ($resolved)."
        }
        if ($versions.Contains($name) -and $entry.Value.version -ne $versions[$name]) {
            throw "$($entry.Key) is $($entry.Value.version), not the latest $($versions[$name])."
        }
    }
    if ($found -lt $versions.Count) {
        throw "Only $found of the $($versions.Count) packages were installed."
    }

    # The package folder of each example gets a link to each file of the
    # installed package, apart from its own examples and tests, so that an
    # example that loads a file of its package by a relative path loads the
    # published one. Node follows a link to the real file, so the package is
    # loaded once.
    foreach ($package in $packages) {
        $folder = Join-Path $Destination $package.Path
        if (-not (Test-Path "$folder/examples")) { continue }
        $installed = Join-Path $Destination "node_modules/$($package.Name)"
        Get-ChildItem -Force $installed |
            Where-Object Name -NotIn 'examples', 'tests', 'node_modules', 'package.json' |
            Where-Object { -not (Test-Path (Join-Path $folder $_.Name)) } |
            ForEach-Object {
                New-Item -ItemType SymbolicLink -Path (Join-Path $folder $_.Name) `
                    -Target $_.FullName | Out-Null
            }
    }

    # Each package must load from this folder's node_modules.
    foreach ($name in $versions.Keys) {
        $path = node -p "require.resolve('$name/package.json')"
        if (-not $path.StartsWith((Join-Path $Destination 'node_modules'))) {
            throw "$name resolves to $path, outside the installed packages."
        }
    }

    # The examples' tests, as the integration tests run them, apart from the
    # performance tests, which run on their own. Jest's exit code is read
    # after the results.
    $PSNativeCommandUseErrorActionPreference = $false
    node --expose-gc node_modules/jest/bin/jest.js --ci --runInBand `
        --forceExit --testPathPattern 'examples/' `
        --testPathIgnorePatterns 'performance\.test\.js' `
        --json --outputFile $results
    $code = $LASTEXITCODE
} finally {
    Pop-Location
}

if (-not (Test-Path $results)) {
    throw 'Jest wrote no results, so no test ran.'
}
$run = Get-Content -Raw $results | ConvertFrom-Json
$skipped = $run.numPendingTests + $run.numTodoTests
Write-Host ("Tests passed $($run.numPassedTests), failed $($run.numFailedTests), " +
    "skipped $skipped, suites that did not load $($run.numRuntimeErrorTestSuites)")
foreach ($suite in $run.testResults) {
    foreach ($test in $suite.assertionResults) {
        if ($test.status -in 'pending', 'todo', 'skipped') {
            Write-Host "Skipped: $($suite.name.Substring($Destination.Length + 1)) $($test.fullName)"
        }
    }
}
if ($run.numPassedTests -eq 0) {
    throw 'No test passed, so the run proved nothing.'
}
if ($code -ne 0 -or -not $run.success) {
    throw 'The examples failed against the published packages.'
}
