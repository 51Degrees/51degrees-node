#Requires -Modules Pester
# Tests that ci/test-examples-against-published.ps1 stops when the run would
# not prove the published packages work. That is a package that is not from
# the npm registry or not the latest, a data file or release tag that is
# missing, and a run where no test passed. Also that the TAC file gets the
# name Enterprise-HashV41.hash only when a test reads that name.
#
# The script runs from a copy in a temporary folder, with npm and node
# replaced by functions that give what each test needs.

BeforeAll {
    $script:Ci = $PSScriptRoot
    $script:Latest = '4.5.102'

    # A repository holding the script and the files it reads, with one
    # package that has an example.
    function New-Work {
        $work = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
        $repo = "$work/repo"
        New-Item -ItemType Directory -Path "$repo/ci", "$repo/pipeline/fiftyone.pipeline.core/examples",
            "$repo/cxx/data/device-detection", "$work/assets", "$work/out" | Out-Null
        Copy-Item "$script:Ci/test-examples-against-published.ps1" "$repo/ci/"
        Set-Content "$repo/ci/jestGlobalSetup.js" ''
        Set-Content "$repo/pipeline/setup.js" ''
        Set-Content "$repo/pipeline/fiftyone.pipeline.core/examples/example.js" ''
        ConvertTo-Json -Depth 5 @(@{
            Name = 'fiftyone.pipeline.core'
            Path = 'pipeline/fiftyone.pipeline.core'
            Publish = $true
        }) | Set-Content "$repo/ci/packages.json"
        @{
            dependencies = @{ jest = '^29.7.0' }
            jest = @{ projects = @(@{
                displayName = 'pipeline'
                rootDir = 'pipeline'
                setupFilesAfterEnv = @('<rootDir>/setup.js')
            }) }
        } | ConvertTo-Json -Depth 5 | Set-Content "$repo/package.json"
        return $work
    }

    # Puts every data file the script reads in the assets folder.
    function Add-Assets ([string]$Work) {
        foreach ($asset in '51Degrees-LiteV4.1.hash', '20000 Evidence Records.yml',
            '51Degrees-LiteIpiV41.ipi', '51Degrees-IPIV4AsnIpiV41.ipi',
            'TAC-HashV41.hash', '51Degrees-EnterpriseIpiV41.ipi') {
            Set-Content -LiteralPath "$Work/assets/$asset" $asset
        }
    }

    # Runs the script in the work folder, from the checkout unless told
    # otherwise.
    function Invoke-Script ([string]$Work, [switch]$FromTags) {
        & "$Work/repo/ci/test-examples-against-published.ps1" -Assets "$Work/assets" `
            -Destination "$Work/out/run" -FromCheckout:(-not $FromTags)
    }
}

Describe 'ci/test-examples-against-published.ps1' {
    BeforeEach {
        $script:Work = New-Work
        # What npm install writes for the package, and what Jest reports.
        $global:Package = @{
            version = $script:Latest
            resolved = "https://registry.npmjs.org/fiftyone.pipeline.core/-/fiftyone.pipeline.core-$script:Latest.tgz"
        }
        $global:Passed = 3
        $global:Latest = $script:Latest
        $global:NpmError = 'npm error code E404'

        function global:npm {
            if ($args[0] -eq 'view') {
                if ($args[1] -ne 'fiftyone.pipeline.new') {
                    $global:LASTEXITCODE = 0
                    return $global:Latest
                }
                Write-Error $global:NpmError -ErrorAction Continue
                $global:LASTEXITCODE = 1
                return
            }
            New-Item -ItemType Directory -Force -Path 'node_modules/fiftyone.pipeline.core' | Out-Null
            Set-Content 'node_modules/fiftyone.pipeline.core/index.js' ''
            @{ packages = @{
                '' = @{ name = 'examples' }
                'node_modules/fiftyone.pipeline.core' = $global:Package
            } } | ConvertTo-Json -Depth 5 | Set-Content 'package-lock.json'
        }
        function global:node {
            if ($args[0] -eq '-p') {
                return (Join-Path $PWD 'node_modules/fiftyone.pipeline.core/package.json')
            }
            $out = $args[[array]::IndexOf($args, '--outputFile') + 1]
            @{
                numPassedTests = $global:Passed
                numFailedTests = 0
                numPendingTests = 0
                numTodoTests = 0
                numRuntimeErrorTestSuites = 0
                success = $true
                testResults = @()
            } | ConvertTo-Json | Set-Content $out
            $global:LASTEXITCODE = 0
        }
        # A link needs a privilege Windows gives only some accounts, and the
        # links are not what these tests are about.
        $global:NewItem = Get-Command New-Item -CommandType Cmdlet
        Mock New-Item { & $global:NewItem @PesterBoundParameters }
        Mock New-Item -ParameterFilter { $ItemType -eq 'SymbolicLink' } {}
    }
    AfterEach {
        Remove-Item -Recurse -Force $script:Work
        Remove-Item Function:\npm, Function:\node
        Remove-Variable -Scope Global -Name Package, Passed, Latest, NewItem, NpmError
        Remove-Variable -Scope Global -Name TacLinks -ErrorAction SilentlyContinue
    }

    It 'passes when the latest package from npm passes the tests' {
        Add-Assets $script:Work
        { Invoke-Script $script:Work } | Should -Not -Throw
        Test-Path "$script:Work/out/run/pipeline/fiftyone.pipeline.core/examples/example.js" |
            Should -BeTrue
    }

    BeforeAll {
        # Adds a package npm does not have, in a repository with a release
        # tag for each name given.
        function Add-NewPackage ([string[]]$Tagged) {
            $repo = "$script:Work/repo"
            $new = 'pipeline/fiftyone.pipeline.new'
            New-Item -ItemType Directory -Path "$repo/$new/examples" | Out-Null
            Set-Content "$repo/$new/examples/example.js" ''
            ConvertTo-Json -Depth 5 @(
                @{ Name = 'fiftyone.pipeline.core'; Path = 'pipeline/fiftyone.pipeline.core'; Publish = $true },
                @{ Name = 'fiftyone.pipeline.new'; Path = $new; Publish = $true }
            ) | Set-Content "$repo/ci/packages.json"
            git init --quiet $repo
            git -C $repo add --all
            git -C $repo -c user.name=test -c user.email=test@example.com commit --quiet -m release
            foreach ($name in $Tagged) {
                git -C $repo tag "$name/$script:Latest"
            }
        }
    }

    It 'leaves out a package that has never been released' {
        Add-Assets $script:Work
        Add-NewPackage 'fiftyone.pipeline.core'
        { Invoke-Script $script:Work -FromTags } | Should -Not -Throw
        Test-Path "$script:Work/out/run/pipeline/fiftyone.pipeline.core/examples" | Should -BeTrue
        Test-Path "$script:Work/out/run/pipeline/fiftyone.pipeline.new" | Should -BeFalse
        Get-Content -Raw "$script:Work/out/run/package.json" | Should -Not -Match 'fiftyone.pipeline.new'
    }

    It 'fails when npm does not have a package that has a release tag' {
        Add-Assets $script:Work
        Add-NewPackage 'fiftyone.pipeline.core', 'fiftyone.pipeline.new'
        { Invoke-Script $script:Work -FromTags } | Should -Throw '*no latest version of fiftyone.pipeline.new*'
    }

    It 'fails when npm gives another error for a new package' {
        Add-Assets $script:Work
        Add-NewPackage 'fiftyone.pipeline.core'
        $global:NpmError = 'npm error code ETIMEDOUT'
        { Invoke-Script $script:Work -FromTags } | Should -Throw '*ETIMEDOUT*'
    }

    It 'names the data file that is missing' {
        { Invoke-Script $script:Work } | Should -Throw '*51Degrees-LiteV4.1.hash*'
    }

    It 'fails when a package is a link to a folder' {
        Add-Assets $script:Work
        $global:Package = @{ version = $script:Latest; link = $true; resolved = '../pipeline/fiftyone.pipeline.core' }
        { Invoke-Script $script:Work } | Should -Throw '*does not come from the npm registry*'
    }

    It 'fails when a package is not the latest' {
        Add-Assets $script:Work
        $global:Package.version = '4.5.101'
        { Invoke-Script $script:Work } | Should -Throw '*not the latest*'
    }

    It 'fails when no test passed' {
        Add-Assets $script:Work
        $global:Passed = 0
        { Invoke-Script $script:Work } | Should -Throw '*No test passed*'
    }

    BeforeAll {
        # Puts device detection example tests in the checkout, in a folder the
        # script copies whole, each holding the text given.
        function Add-DeviceDetectionTests ([string[]]$Contents) {
            $repo = "$script:Work/repo"
            $shared = 'device-detection/fiftyone.devicedetection.shared'
            New-Item -ItemType Directory -Path "$repo/$shared/examples" | Out-Null
            for ($i = 0; $i -lt $Contents.Count; $i++) {
                Set-Content "$repo/$shared/examples/example$i.test.js" $Contents[$i]
            }
            ConvertTo-Json -Depth 5 @(
                @{ Name = 'fiftyone.pipeline.core'; Path = 'pipeline/fiftyone.pipeline.core'; Publish = $true },
                @{ Name = 'fiftyone.devicedetection.shared'; Path = $shared; Publish = $false }
            ) | Set-Content "$repo/ci/packages.json"
        }

        # How many times the TAC file was linked under the name given.
        function Get-TacLinks ([string]$Name) {
            $count = 0
            foreach ($call in @($global:TacLinks)) {
                if ($call.Path -like "*/cxx/data/device-detection/$Name") { $count++ }
            }
            return $count
        }
    }

    It 'links the TAC file as Enterprise-HashV41.hash too when a test reads that name' {
        Add-Assets $script:Work
        Add-DeviceDetectionTests "const a = 'TAC-HashV41.hash';",
            "const b = path.join(DATA, 'Enterprise-HashV41.hash');", "const c = 1;"
        $global:TacLinks = [System.Collections.Generic.List[object]]::new()
        Mock New-Item -ParameterFilter { $ItemType -eq 'SymbolicLink' } {
            $global:TacLinks.Add(@{ Path = "$Path"; Target = "$Target" })
        }
        { Invoke-Script $script:Work } | Should -Not -Throw
        Get-TacLinks 'TAC-HashV41.hash' | Should -Be 1
        Get-TacLinks 'Enterprise-HashV41.hash' | Should -Be 1
    }

    It 'links the TAC file under its own name only when no test reads Enterprise-HashV41.hash' {
        Add-Assets $script:Work
        Add-DeviceDetectionTests "const a = 'TAC-HashV41.hash';", "const b = 2;", "const c = 1;"
        $global:TacLinks = [System.Collections.Generic.List[object]]::new()
        Mock New-Item -ParameterFilter { $ItemType -eq 'SymbolicLink' } {
            $global:TacLinks.Add(@{ Path = "$Path"; Target = "$Target" })
        }
        { Invoke-Script $script:Work } | Should -Not -Throw
        Get-TacLinks 'TAC-HashV41.hash' | Should -Be 1
        Get-TacLinks 'Enterprise-HashV41.hash' | Should -Be 0
    }

    It 'links the TAC file under its own name only when there are no device detection tests' {
        Add-Assets $script:Work
        $global:TacLinks = [System.Collections.Generic.List[object]]::new()
        Mock New-Item -ParameterFilter { $ItemType -eq 'SymbolicLink' } {
            $global:TacLinks.Add(@{ Path = "$Path"; Target = "$Target" })
        }
        { Invoke-Script $script:Work } | Should -Not -Throw
        Get-TacLinks 'TAC-HashV41.hash' | Should -Be 1
        Get-TacLinks 'Enterprise-HashV41.hash' | Should -Be 0
    }

    It 'copies the examples'' shared helpers from the release tag beside them' {
        Add-Assets $script:Work
        $repo = "$script:Work/repo"
        $shared = 'pipeline/fiftyone.pipeline.shared'
        New-Item -ItemType Directory -Path "$repo/$shared/lib", "$repo/$shared/__tests__" | Out-Null
        Set-Content "$repo/$shared/lib/helper.js" 'released'
        Set-Content "$repo/$shared/__tests__/helper.test.js" ''
        ConvertTo-Json -Depth 5 @(
            @{ Name = 'fiftyone.pipeline.core'; Path = 'pipeline/fiftyone.pipeline.core'; Publish = $true },
            @{ Name = 'fiftyone.pipeline.shared'; Path = $shared; Publish = $false }
        ) | Set-Content "$repo/ci/packages.json"
        git init --quiet $repo
        git -C $repo add --all
        git -C $repo -c user.name=test -c user.email=test@example.com commit --quiet -m release
        git -C $repo tag "fiftyone.pipeline.core/$script:Latest"
        Set-Content "$repo/$shared/lib/helper.js" 'unreleased'

        { Invoke-Script $script:Work -FromTags } | Should -Not -Throw
        Get-Content "$script:Work/out/run/$shared/lib/helper.js" | Should -Be 'released'
        Test-Path "$script:Work/out/run/$shared/__tests__" | Should -BeFalse
    }

    It 'fails when the release tags hold different shared helpers' {
        Add-Assets $script:Work
        $repo = "$script:Work/repo"
        $shared = 'pipeline/fiftyone.pipeline.shared'
        New-Item -ItemType Directory -Path "$repo/$shared", "$repo/pipeline/fiftyone.pipeline.other" | Out-Null
        Set-Content "$repo/$shared/helper.js" 'first'
        ConvertTo-Json -Depth 5 @(
            @{ Name = 'fiftyone.pipeline.core'; Path = 'pipeline/fiftyone.pipeline.core'; Publish = $true },
            @{ Name = 'fiftyone.pipeline.other'; Path = 'pipeline/fiftyone.pipeline.other'; Publish = $true },
            @{ Name = 'fiftyone.pipeline.shared'; Path = $shared; Publish = $false }
        ) | Set-Content "$repo/ci/packages.json"
        Set-Content "$repo/pipeline/fiftyone.pipeline.other/index.js" ''
        git init --quiet $repo
        git -C $repo add --all
        git -C $repo -c user.name=test -c user.email=test@example.com commit --quiet -m first
        git -C $repo tag "fiftyone.pipeline.core/$script:Latest"
        Set-Content "$repo/$shared/helper.js" 'second'
        git -C $repo -c user.name=test -c user.email=test@example.com commit --quiet -am second
        git -C $repo tag "fiftyone.pipeline.other/$script:Latest"

        { Invoke-Script $script:Work -FromTags } | Should -Throw '*hold different copies*'
    }

    It 'fails when the latest release has no tag' {
        Add-Assets $script:Work
        git init --quiet "$script:Work/repo"
        { Invoke-Script $script:Work -FromTags } | Should -Throw '*no tag fiftyone.pipeline.core/4.5.102*'
    }
}
