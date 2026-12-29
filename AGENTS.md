# Working in this repository

If you have been asked to get an example running, follow
[Run the examples](#run-the-examples). It gives every step in order, from a
fresh clone to the output. The sections after it are notes on what is not
obvious from the code, for changing it. Keep them short and current. The
[README](README.md) describes the build, the tests and the layout.

## Run the examples

Run each command from the repository root unless the step says otherwise.
Device Detection's on-premise `gettingstarted-console` is the quickest example
to show, because its data file is about 35 MB. IP Intelligence's on-premise
`gettingstarted-console` needs a download of about 230 MB that unpacks to
about 460 MB, so run it second.

The examples use the packages in this repository, which `npm install` links
together through npm workspaces, not the packages published to npm. So each
on-premise package needs its native module built from the C code in `cxx`
before its examples can run. The cloud examples need no native module.

### Prerequisites

- Git.
- Node.js 22, 24 or 26, with npm. CI tests these three (`ci/options.json`), and
  `ip-intelligence/ensure-native-module.js` refuses to build for any other.
  The build uses node-gyp 12, which needs Node.js 22.9 or later on the 22 line.
- A C and C++ toolchain for [node-gyp](https://github.com/nodejs/node-gyp).
  On Windows, Visual Studio 2019 or later, or the
  [C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/),
  with Platform Toolset `v142` and Windows SDK `10.0.18362.0` or later. On
  Linux, `sudo apt-get install g++ make libatomic1`, which CI also runs. On
  macOS, the compilers that come with Xcode. node-gyp also needs Python 3, as
  its README says.
- For the data files, `curl`, `gzip` and `md5sum` (`md5` on macOS) on Linux
  and macOS, where the examples download with the shell script, and Windows
  PowerShell 5.1 or PowerShell 7 on Windows, where they use the PowerShell
  script. The downloads come from `distributor.51degrees.com`.

Clone the repository with its submodules.

```
git clone --recurse-submodules https://github.com/51Degrees/51degrees-node.git
cd 51degrees-node
```

In a clone made without `--recurse-submodules`, fetch the submodules.

```
git submodule update --init --recursive
```

### Data files

The examples use the free Lite data files, which need no licence key. They are
not stored in this repository. The `cxx` submodule holds the
[data](https://github.com/51Degrees/data) repository as `cxx/data`, which has a
link to each file, and a script downloads them into `cxx/data/device-detection`
and `cxx/data/ip-intelligence`.

On Linux and macOS, run the shell script.

```
sh cxx/data/get-data-files.sh
```

On Windows, run the PowerShell script. Windows PowerShell can refuse to run a
script file under the policy Windows sets by default, so run it the way the
examples do.

```
powershell -NoProfile -ExecutionPolicy Bypass -File cxx/data/get-data-files.ps1
```

Where PowerShell 7 is installed, `pwsh cxx/data/get-data-files.ps1` does the
same on any system. Either script downloads every free file, and keeps a file
that is already there. To download one file, give its name, as in
`sh cxx/data/get-data-files.sh 51Degrees-LiteV4.1.hash`. An example whose free
file is missing runs the script for that file itself.

#### Check the files

- `cxx/data/device-detection/51Degrees-LiteV4.1.hash` is more than 10 MB.
- `cxx/data/ip-intelligence/51Degrees-LiteV41.ipi` is more than 100 MB.

### Build

Install the packages first, from the repository root.

```
npm install
```

Then build the Device Detection native module, as `ci/build-extension.ps1`
does.

```
cd device-detection/fiftyone.devicedetection.onpremise
cp binding.51d binding.gyp
npx --yes node-gyp@12 configure
npx --yes node-gyp@12 build
```

node-gyp writes `build/Release/FiftyOneDeviceDetectionHashV4.node`, but the
engine loads `build/FiftyOneDeviceDetectionHashV4-<platform>-<arch>-<major>.node`,
named for the system and the major version of Node.js. This command prints
that middle part, for example `linux-x64-24`, `win32-x64-24` or
`darwin-arm64-22`.

```
node -p "process.platform + '-' + process.arch + '-' + process.versions.node.split('.')[0]"
```

Copy the module to that name, then go back to the root. For Node.js 24 on
Linux x64 these are the commands.

```
cp build/Release/FiftyOneDeviceDetectionHashV4.node build/FiftyOneDeviceDetectionHashV4-linux-x64-24.node
cd ../..
```

For IP Intelligence, one script in the repository does the same steps,
including the copy.

```
node ip-intelligence/ensure-native-module.js
```

It prints `Native module built:` and the path when it is done.

### Run

An on-premise example reads its free data file from `cxx/data`, by a path
relative to the examples' `exampleUtils.js` (`findFile` in that file), so the
folder it runs in does not matter for that file. When the file is not there,
the example runs the download script for it, with Windows PowerShell on
Windows and `sh` on Linux and macOS. The commands below run each example from
its own folder, as CI runs the web examples.

```
cd device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/gettingstarted-console
node gettingStarted.js
cd ../../../../..
```

```
cd ip-intelligence/fiftyone.ipintelligence.onpremise/examples/onpremise/gettingstarted-console
node gettingStarted.js
cd ../../../../..
```

To use another data file, give its path as the first argument, or set
`_51DEGREES_DD_PATH` for Device Detection or `_51DEGREES_IPI_PATH` for IP
Intelligence, for example
`export _51DEGREES_IPI_PATH=/path/to/file.ipi` before running the example.

### Correct output

When an example downloads its data file, it first prints
`<file> is missing, so it is being downloaded by running` and the command,
then the script's `Downloading` and `Saved` lines.

The Device Detection example processes five sets of evidence. For each it
prints `Input values:` and the evidence, then `Results:` with `Mobile Device`,
`Platform Name`, `Platform Version`, `Browser Name` and `Browser Version`.
After the last set it names the data file, and warns that the Lite file is for
illustration.

```
Using a Lite data file created <date> from location <path>
This example is using the 'Lite' data file. This is used for illustration, ...
```

The IP Intelligence example looks up five addresses, being `194.209.0.1`,
`91.183.0.1`, `77.119.0.1`, `5.1.0.1` and
`2001:0db8:085a:0000:0000:8a2e:0370:7334`. For each it prints `Input values:`
with the address, then `Results:` with `Registered Name`, `Registered Owner`,
`Registered Country`, `IP Range Start`, `IP Range End`, `Country`,
`Country Code`, `Town`, `Latitude` and `Longitude`. The Lite file has only
RegisteredCountry, RegisteredName and RegisteredOwner. The example reads each
value through `getValueHelper` in
`ip-intelligence/fiftyone.ipintelligence.shared/lib/dataExtension.js`,
which catches the error a missing property raises, so the lines for the other
properties read `Unknown (...)` and the example carries on. It then gives each
value of Registered Country again with its weighting, which is 1 for a single
answer, as `Registered Country: CH, weighting 1`. It ends with the same two
lines about the data file.

The paid data files have many more properties, as the
[pricing page](https://51degrees.com/pricing?utm_source=github&utm_medium=docs&utm_campaign=51degrees-node&utm_content=agents.md&utm_term=correct-output)
describes.

### Cloud examples

The cloud examples need a resource key, which a person creates in the
configurator, so ask for one if none is set. A key with the free properties
the examples use can be created
[here](https://51degrees.com/configure/Wkqxf3Bs?utm_source=github&utm_medium=docs&utm_campaign=51degrees-node&utm_content=agents.md&utm_term=cloud-examples),
and one that adds the paid properties they show
[here](https://51degrees.com/configure/hYzn3TV3?utm_source=github&utm_medium=docs&utm_campaign=51degrees-node&utm_content=agents.md&utm_term=cloud-examples),
as `device-detection/readme.md` and `ip-intelligence/readme.md` say.

The Device Detection cloud example reads `51d.json` from its own folder, so it
runs from any folder. It takes the key as its first argument, or from
`_51DEGREES_RESOURCE_KEY`.

```
cd device-detection/fiftyone.devicedetection.cloud/examples/cloud/gettingstarted-console
node gettingStarted.js <resource key>
cd ../../../../..
```

The output has the same `Input values:` and `Results:` blocks. With a key that
has only the free properties, the platform and browser lines read
`Unknown (...)`, and the example ends with a note naming the paid properties
the key leaves out, how to create a new Resource Key that includes them, and
the link to contact us about a paid one. The IP Intelligence cloud example, in
`ip-intelligence/fiftyone.ipintelligence.cloud/examples/cloud/gettingstarted-console`,
reads its key from `_51DEGREES_RESOURCE_KEY` instead.

### Pitfalls

- **No native module.** Without the build step the engine stops with
  `There is no directory at '...'` or `Failed to load native module '...'`.
  Build the module with the same Node.js version that runs the example,
  because its name holds the major version.
- **`npm install` after the build.** The product readmes warn that
  `npm install` removes the copied module, so build again after it.
- **A data file that is not there.** `cxx/data` holds a `.link` for each file
  rather than the file. An example whose file is missing runs the download
  script for it, so it needs the network and the tools under "Prerequisites".
  Check the file sizes as above.
- **Missing submodules.** The example then says it failed to find a data file
  and asks for `git submodule update --init --recursive`, which fetches them.
  A zip download of the repository has no submodules, so clone with Git.
- **Warnings are errors in CI.** Both `binding.51d` files build at MSVC `/W4`,
  and with `-Wall -Wextra` on Linux and macOS, and turn no warning off. They
  make warnings errors (`-Werror`, and MSVC's `WarnAsError` and the
  librarian's and linker's settings) only when
  `_51DEGREES_WARNINGS_AS_ERRORS` is `true`, in any letter case, when gyp
  configures. `ci/build-extension.ps1` sets it, so a compiler newer than the
  one CI uses can stop a CI build on a new warning, while a build on a
  customer's machine only shows it. Set it to build as CI does, and fix the
  code that gives a warning rather than turning it off.
  Only Node's own headers are quiet, as they are compiled as system headers
  (`-isystem`, and MSVC's `/external:I`, whose warning level
  `external-headers.props` turns off).
- **An older node-gyp.** Use node-gyp 12 through `npx`, as above. The comment
  in `ci/build-extension.ps1` says older versions do not recognise Visual
  Studio 2026.
- **WSL on a Windows drive.** `ip-intelligence/readme.md` says reading the
  data file from a drive such as `/mnt/d` is much slower than from the Linux
  file system.
- **What CI does not test.** CI runs the console examples through their jest
  tests, which call each example's `run` with a path from the test helpers,
  so the lookup above never runs there. `ci/fetch-assets.ps1` links each paid
  data file in under its own name, `TAC-HashV41.hash` and
  `51Degrees-EnterpriseIpiV41.ipi`, and each Lite name holds the free Lite
  file. A test that needs a paid file reads it by its own name.

## Environment variable names

[common-ci's list of environment variable names](https://github.com/51Degrees/common-ci/blob/18f9a570ed862a0b7e1ecb1c55a8319f35f02491/environment-variables.md)
holds every environment variable name that the packages, tests, examples and
CI scripts of every language read, with what each name holds and the
deprecated names each replaced. The list decides. Use the names it gives, and
when a change needs a new name, or reads an old name again, change
[`environment-variables.json`](https://github.com/51Degrees/common-ci/blob/18f9a570ed862a0b7e1ecb1c55a8319f35f02491/environment-variables.json)
in common-ci in the same piece of work. This repository's own name
check, [`ci/tests/environmentVariableNames.test.js`](ci/tests/environmentVariableNames.test.js), still keeps a
list of its own. Where the two differ, common-ci's list is the one to
follow.

The staging tests read two CI-only names, which have no `_51DEGREES_` prefix
because no customer sets them. `CLOUD_STAGING_ENDPOINT` is an organization
variable holding the staging cloud's API base, ending `/api/v4/`, and
`RESOURCE_KEY_BESPOKE_STAGING` is an organization secret holding a Bespoke
resource key the staging cloud resolves. Only the Human Confidence tests that
call the staging cloud read them, and only
[`cloud-human-confidence.yml`](.github/workflows/cloud-human-confidence.yml)
sets them. Never write the staging cloud's address into a file.

## Package references

`package.json` refers to the other packages here by path, so the workspace links
them. `remote_package.json` is the same manifest as published, and
`ci/build-package.ps1` swaps it in before packing. The build then writes the
package's version, and requires each package here at the version that package
has once the release is out. Change both files when a dependency or a field
changes, and `DependsOn` in `ci/packages.json` when a dependency changes, as the
build stops when they disagree. A package with no in-repository dependency has
no `remote_package.json`.

## Everything hoists to the root

npm installs into the root `node_modules`, which has two effects:

- Do not write a path into a package's own `node_modules`. Use the package
  name: the `require51` helpers fall back to a plain `require`, and `elementName`
  in `51d.json` is a package path.
- A rule in the root `.gitignore` also applies to what `npm pack` puts in a
  workspace package. Anchoring it with `/` does not stop that.

## OWID

`fiftyone.pipeline.did` takes [owid-js](https://github.com/SWAN-community/owid-js)
as the submodule `pipeline/fiftyone.pipeline.did/owid-js`, with the absolute
URL every language uses, and requires `./owid-js/v1.js`. The package's `files`
carry `owid-js/v1.js` and the Apache 2.0 `owid-js/LICENSE` beside it and
nothing else from the submodule, so installing the package fetches nothing
from GitHub. `files` names the top level JavaScript as `/*.js`, because npm
reads `*.js` without the slash at every depth and would pack the submodule's
tests too. `tests/packaging.test.js` checks what `npm pack` really packs, and
is itself left out with `!tests/packaging.test.js`, as it reads
`remote_package.json`, which only the repository has. The nightly submodule
update moves `owid-js` to the newest commit on its `main`, as it moves every
submodule, through a pull request into `rc`.
Jest and ESLint leave the submodule's own tests and code alone
(`--testPathIgnorePatterns` in the root `package.json` and `.eslintignore`).

Every sibling now resolves, so a JSDoc type import between packages is a real
reference. `fiftyone.pipeline.core` must not import types from a package which
depends on it, or `tsc` reports TS5055 for overwriting its own output.

## Native modules

Each module compiles its own copy of common from `cxx`, as the two products
need it built differently. IP Intelligence's definitions are in its
`binding.51d`, so keep them out of Device Detection's. The wrappers include
through `cxx/`, so `binding.51d` adds the repository root as an include
directory.

All native modules loaded into one Node process must be generated by the same
SWIG version, so regenerate both wrappers together. Generate them with
`-I../../swig`, as the readme says. The `swig` folder holds changed copies
of SWIG 4.5.0's runtime files and fragments, which SWIG reads ahead of its
own. With them the wrappers build with no compiler warning, a module keeps
its types to itself, and more than one thread can load a module. The tests
in `ci/tests/swigWrappers.test.js` and each engine's `workerThreads.test.js`
fail if a wrapper is generated without them.

## Derived properties

`pipeline/fiftyone.pipeline.derivedproperty` runs the scripts of the
[derived-properties](https://github.com/51Degrees/derived-properties)
repository, which is its submodule `derived-properties`. The package reads
the built in scripts from the submodule's `scripts` folder and packs that
folder alone (`files` in its `package.json`), so there is no copy to keep in
step. Its tests run every case file in the submodule's `tests` folder, so
moving the submodule moves the cases the tests run. `lib` is the reference
parser, validator, evaluator and canonical printer from the submodule's
`tools` folder, rewritten as CommonJS in this repository's style with the same
logic and messages, so a change there is made here the same way. The package
is not in `ci/packages.ps1`, so it is tested in every build and not published.

## Data files

Tests and examples read data from `cxx/data/device-detection` and
`cxx/data/ip-intelligence`, the folders of the data submodule in `cxx`, by
paths relative to the file. Each free data file there is a `<file>.link` rather
than the file. `cxx/data/get-data-files.sh` and `.ps1` download them, and the
examples run the script for a linked file that is missing.
`ci/fetch-assets.ps1` links the paid files in under their own names, never
under a Lite name, and copies or links every other file in from common-ci's
assets, which each run caches once, so no test job downloads a data file. A
file added to the data repository needs an entry in common-ci's
`steps/fetch-assets.ps1` before CI can use it.
Nothing reads the older `cxx/device-detection-data` and
`cxx/ip-intelligence-data` submodules.

## CI

The workflows in `.github/workflows` call the shared workflows in
[common-ci](https://github.com/51Degrees/common-ci), which run the scripts in
`ci/`. `ci/packages.ps1` lists the native modules, and `ci/packages.json` the
packages published to npm.

`ci/select-options.ps1` chooses the entries a pull request runs. The standard
set is Node 24 and Node 22 on Linux, with the Selenium contract on Node 24
alone. Node 26 runs on a pull request only when a change outside the package
folders adds every entry but macOS. A native change adds Node 24 on Windows and on Linux ARM, and a
change outside the package folders adds every entry but macOS. macOS and performance run only
when `rc` itself or the release pull request is built, which
`.github/workflows/release-pull-request.yml` does on every entry.

The Selenium contract tests run on .NET, so `ci/setup-environment.ps1` leaves
it installed when it frees disk space, and `ci/run-contract-tests.ps1`
fails unless `dotnet test` reports a test that passed.

The Human Confidence web example's live tests call the staging cloud, because
the production cloud does not serve HumanConfidenceSource yet. Their files end
`.staging.integration.test.js`, and `npm run integration-test` leaves them
out. common-ci's export step passes on only `_51DEGREES_` names and the CI
secrets on its own list, so the staging names never reach the shared flow.
The Cloud Human Confidence workflow
(`.github/workflows/cloud-human-confidence.yml`) runs them nightly and on a
pull request that changes the example or those tests, and fails when a name
is empty or no test ran. Once production serves HumanConfidenceSource, the
tests move back to `_51DEGREES_CLOUD_ENDPOINT` and the integration tests.

## Releases

Pull requests go to `rc`, not `main`, and stay drafts until they have been
reviewed, because the nightly merges any pull request into `rc` that is not a
draft and has no review requested. When a release is wanted, one pull request
merges `rc` into `main`, and the "Only rc into main" check fails a pull request
into `main` from any other branch.

## Versions

Each package has its own version, tagged `<package>/<version>`, such as
`fiftyone.pipeline.core/4.5.103`. A publish releases a package when a file
under its `Path` or `ExtraPaths` in `ci/packages.json` changed since its last
tag, and releases every package that depends on it with it.
`ci/release-plan.ps1` works this out with common-ci's `steps/release-plan.ps1`,
and only the patch number moves.

Some changes do not count. common-ci leaves out every `*.md` and `LICENSE`
file and every `docs`, `tests`, `test` and `examples` folder, each package's
`Ignore` adds `__tests__`, and its `ExcludePaths` leave out its `examples`
folder. `ci/release-plan-filter.ps1` leaves out a `package.json` or
`remote_package.json` whose only changes are to `description`, `keywords`,
`homepage`, `repository`, `bugs`, `author`, `license` or `readme`.
So a change only to documentation, tests, examples or that text releases
nothing. The two `shared` packages keep the code their `index.js`
exports in `lib`. Their `examples` and `tests` folders hold only files that
re-export the module of the same name in `lib`, so a `require` of an old path
still works. Those files never change, and a change to `lib` releases the
package.

`ci/check-version-bump.ps1` refuses a major or minor move for any package,
against its own tags and against the version npm installs by default.
`ci/check-release-interval.ps1` holds each package to one release a week. A
package with no tag of its own stops the publish, unless `ci/packages.json`
gives it a `FirstVersion`. The plain tags such as `4.5.102` are the releases
from when every package had one version.

`ci/publish-package.ps1` publishes, tags and releases each planned package in
turn, after the packages it requires, so a publish that stops part way leaves
the packages before the failure complete. A version npm already has is tagged
and released without publishing it again, so running Publish again finishes
the release. `ci/publish-package.Tests.ps1` tests this with Pester, with
`_51DEGREES_COMMON_CI_DIR` set to a checkout of common-ci. The CI script
tests workflow (`.github/workflows/ci-script-tests.yml`) runs every
`ci/*.Tests.ps1` on
Ubuntu and Windows for a pull request or a push to `main` or `rc` that
changes `ci/`.

## Tests that fail on timing

A test that fails on a time limit, a performance threshold or a timeout is
fixed, not run again until it passes. Either the limit is set to fit the
slowest runner the test runs on, with each runner's measurement behind it, or
the reason it takes too long is found and fixed. A failure that comes and goes
costs everyone who meets it the time to look into it.
