# Tests for ci/update-packages.ps1, run with Pester 5 or later.
#
# Each test runs the script as common-ci does, from the folder above a git
# repository holding a package.json and a remote_package.json. npm is a
# function here that answers from the versions each test sets, so nothing is
# asked of the registry.

BeforeAll {
    $script:Script = Join-Path $PSScriptRoot 'update-packages.ps1'

    # Global, because the script calls npm from its own scope.
    $global:UpdatePackagesTest = @{}

    # npm view <name>@<range> version --json, answered from Versions, in the
    # order given, which need not be ascending.
    function global:npm {
        $name = $args[1] -replace '@[^@]*$'
        $global:UpdatePackagesTest.Asked += $args[1]
        # npm ends with an error when no release satisfies the range.
        if (-not $global:UpdatePackagesTest.Versions.ContainsKey($name)) {
            $global:LASTEXITCODE = 1
            return
        }
        $global:LASTEXITCODE = 0
        return (@($global:UpdatePackagesTest.Versions[$name]) | ConvertTo-Json -AsArray)
    }

    $script:Manifest = @'
{
  "name": "fiftyone.example",
  "version": "4.6.2",
  "dependencies": {
    "fiftyone.pipeline.core": "^4.5.0",
    "mustache": "^4.0.1",
    "n-readlines": "~1.0.1"
  },
  "devDependencies": {
    "eslint": "8.57.0",
    "jest": ">=27.0.0",
    "uglify-js": "^3.8.1"
  },
  "jest": {
    "globalSetup": "<rootDir>/ci/jestGlobalSetup.js"
  }
}
'@

    function New-Repository {
        $repo = Join-Path $TestDrive 'repository'
        Remove-Item -Recurse -Force $repo -ErrorAction SilentlyContinue
        New-Item -ItemType Directory (Join-Path $repo 'pkg') | Out-Null
        foreach ($file in 'package.json', 'remote_package.json') {
            [IO.File]::WriteAllText((Join-Path $repo "pkg/$file"), $Manifest)
        }
        git -C $repo init -q
        git -C $repo add -A
        git -C $repo -c user.name=test -c user.email=test@example.com commit -q -m start
        return $repo
    }

    function Invoke-Script {
        Push-Location $TestDrive
        try {
            & $Script -RepoName 'repository' -OrgName '51degrees' -DryRun $true
        } finally {
            Pop-Location
        }
    }
}

AfterAll {
    Remove-Item Function:\npm -ErrorAction SilentlyContinue
    Remove-Variable -Name UpdatePackagesTest -Scope Global -ErrorAction SilentlyContinue
}

Describe 'update-packages.ps1' {

    BeforeEach {
        $global:UpdatePackagesTest.Asked = @()
        $global:UpdatePackagesTest.Versions = @{
            'mustache' = @('4.0.1', '4.2.0', '4.1.0')
            'n-readlines' = @('1.0.3', '1.0.1', '1.0.4-beta.1')
            'uglify-js' = @('3.19.3', '3.8.1')
        }
        $script:Repo = New-Repository
    }

    It 'moves each ^ and ~ range to the highest release within it, in both manifests' {
        Invoke-Script | Out-Null
        foreach ($file in 'package.json', 'remote_package.json') {
            $json = Get-Content -Raw (Join-Path $Repo "pkg/$file") | ConvertFrom-Json -AsHashtable
            $json.dependencies['mustache'] | Should -Be '^4.2.0' -Because $file
            $json.dependencies['n-readlines'] | Should -Be '~1.0.3' -Because $file
            $json.devDependencies['uglify-js'] | Should -Be '^3.19.3' -Because $file
        }
    }

    It 'leaves its own packages, exact versions, other ranges and other settings alone' {
        Invoke-Script | Out-Null
        $json = Get-Content -Raw (Join-Path $Repo 'pkg/package.json') | ConvertFrom-Json -AsHashtable
        $json.dependencies['fiftyone.pipeline.core'] | Should -Be '^4.5.0'
        $json.devDependencies['eslint'] | Should -Be '8.57.0'
        $json.devDependencies['jest'] | Should -Be '>=27.0.0'
        $json.jest.globalSetup | Should -Be '<rootDir>/ci/jestGlobalSetup.js'
        $global:UpdatePackagesTest.Asked | Should -Not -Contain 'fiftyone.pipeline.core@^4.5.0'
        $global:UpdatePackagesTest.Asked | Should -Not -Contain 'eslint@8.57.0'
    }

    It 'changes only the range text, so each file keeps its layout' {
        Invoke-Script | Out-Null
        $diff = @(git -C $Repo diff -U0 -- pkg/package.json | Where-Object { $_ -match '^[-+]\s' })
        $diff | Should -Be @(
            '-    "mustache": "^4.0.1",'
            '-    "n-readlines": "~1.0.1"'
            '+    "mustache": "^4.2.0",'
            '+    "n-readlines": "~1.0.3"'
            '-    "uglify-js": "^3.8.1"'
            '+    "uglify-js": "^3.19.3"'
        )
    }

    It 'asks npm once for a range both manifests hold' {
        Invoke-Script | Out-Null
        @($global:UpdatePackagesTest.Asked | Where-Object { $_ -eq 'mustache@^4.0.1' }).Count | Should -Be 1
    }

    It 'changes nothing when every range starts at the latest release within it' {
        $global:UpdatePackagesTest.Versions = @{
            'mustache' = @('4.0.1')
            'n-readlines' = @('1.0.1')
            'uglify-js' = @('3.8.1')
        }
        $output = Invoke-Script
        $output | Should -Match 'already starts at the latest release'
        git -C $Repo status --porcelain | Should -BeNullOrEmpty
    }

    It 'leaves a range npm has no release within, with a warning, and moves the others' {
        $global:UpdatePackagesTest.Versions.Remove('uglify-js')
        $output = Invoke-Script 6>&1 | ForEach-Object { "$_" }
        ($output -join "`n") | Should -Match '::warning::npm has no release of uglify-js within \^3\.8\.1'
        $json = Get-Content -Raw (Join-Path $Repo 'pkg/package.json') | ConvertFrom-Json -AsHashtable
        $json.devDependencies['uglify-js'] | Should -Be '^3.8.1'
        $json.dependencies['mustache'] | Should -Be '^4.2.0'
    }

    It 'moves a range written with other spacing' {
        $path = Join-Path $Repo 'pkg/package.json'
        [IO.File]::WriteAllText($path, ([IO.File]::ReadAllText($path) -replace '"mustache": "', '"mustache":"'))
        Invoke-Script | Out-Null
        [IO.File]::ReadAllText($path) | Should -Match '"mustache":"\^4\.2\.0"'
    }
}
