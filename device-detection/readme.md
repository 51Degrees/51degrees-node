![51Degrees](https://raw.githubusercontent.com/51Degrees/51degrees-node/main/.github/images/logo-160.png "Data rewards the curious") **Node Device Detection**

[Developer Documentation](https://51degrees.com/documentation/_device_detection__quickstart.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=top "developer documentation")

## Introduction
This project contains 51Degrees Device Detection engines that can be used with the [Pipeline API](https://github.com/51Degrees/51degrees-node/tree/main/pipeline).

The Pipeline is a generic web request intelligence and data processing solution with the ability to add a range of 51Degrees and/or custom plug ins (Engines)

## Device detection

Device detection can be performed 'on-premise' using a local data file or via the 51Degrees cloud service.
On-premise provides better performance, while cloud is easier to deploy.

Both options use the same evidence values and expose (almost all) the same properties, so can be swapped out if needed at a later date.

### Packages

- [**fiftyone.devicedetection.cloud**](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud) - A Node.js engine which retrieves engine results by consuming data from the 51Degrees cloud service. A cloud builder is also included to build a pipeline for device detection cloud engine.
- [**fiftyone.devicedetection.onpremise**](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise) - A Node.js engine which retrieves engine results by consuming data from the 51Degrees data file. A on-premise builder is also included to build a pipeline for device detection on-premise engine.
- [**fiftyone.devicedetection.shared**](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.shared) - Helpers the examples and tests in this repository share. It is not published to npm.
- [**fiftyone.devicedetection**](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection) - A Node.js pipeline builder which build pipeline for either cloud or on-premise engine based on the input.

### Dependencies

For the Node.js versions we test against, see the [tested versions](https://51degrees.com/documentation/_product_summaries__tested_versions.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=dependencies) page.
Testing targets the current Node.js LTS versions. There is no concept of 'supported' versions.
The software may well run on other versions, but they are not tested. The
[tested versions](https://51degrees.com/documentation/_product_summaries__tested_versions.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=dependencies) page lists
the versions that we currently test against.

### Data

The API can either use our cloud service to get its data or it can use a local (on-premise) copy of the data.

#### Cloud

You will require a [resource key](https://51degrees.com/documentation/_services__cloud__resource_keys.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=cloud)
to use the Cloud API. You can create resource keys using our
[configuration page](https://51degrees.com/configure/?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=cloud), see our
[documentation](https://51degrees.com/documentation/_services__configurator.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=cloud) on how to use this.

The cloud property tiers changed in May 2026. The examples and this documentation
now reflect what is free and what needs a paid subscription. The free tier includes
the following device properties used by the examples: IsMobile, DeviceType,
ScreenPixelsWidth, ScreenPixelsHeight, ScreenPixelsHeightJavaScript, the three
`SetHeader*Accept-CH` properties, JavascriptGetHighEntropyValues, IsCrawler,
DeviceId and UserAgents. A resource key that selects these free properties can be
created [here](https://51degrees.com/configure/Wkqxf3Bs?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=cloud).

The paid device properties used by the examples are: HardwareVendor, HardwareName,
HardwareModel, PlatformVendor, PlatformName, PlatformVersion, BrowserVendor,
BrowserName, BrowserVersion, ScreenPixelsWidthJavaScript and
JavascriptHardwareProfile, plus the TAC and native model hardware profiles. A
resource key that selects the free properties plus these paid properties can be
created [here](https://51degrees.com/configure/hYzn3TV3?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=cloud).
See [pricing](https://51degrees.com/pricing?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=cloud) to get a paid subscription with more properties.

#### On-Premise

In order to perform device detection on-premise, you will need to use a 51Degrees data file.
The 'cxx/data' sub-module of this repository links to a free, 'lite' file that has a
significantly reduced set of properties, and its scripts download it. To obtain a file with a
more complete set of device properties see the [51Degrees website](https://51degrees.com/pricing?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=on-premise).

The on-premise examples locate the data file in the following order:

1. The `_51DEGREES_DD_PATH` environment variable, which can be set to an explicit path to the
   data file.
2. For a file the 'cxx/data' sub-module links to, such as the free 'Lite' data file, the
   'cxx/data/device-detection' folder of this repository. When the file is missing there, the
   example downloads it with the sub-module's `get-data-files.sh` script, or
   `get-data-files.ps1` on Windows.
3. For any other file, a search of the folder hierarchy, walking up from the working directory,
   for the expected file name.

To download the free files before running the examples, run this from the root of the
repository

```
sh cxx/data/get-data-files.sh
```

or, in PowerShell,

```
./cxx/data/get-data-files.ps1
```

### Installation

Using NPM call:

```
npm install fiftyone.devicedetection

npm install fiftyone.devicedetection.cloud

npm install fiftyone.devicedetection.onpremise
```

### Build from Source On-Premise

Device detection on-premise uses a native binary. (i.e. compiled from C code to target a specific
platform/architecture) The NPM package contains several binaries for common platforms. However,
in some cases, you'll need to build the native binaries yourself for your target platform. This
section explains how to do this.

#### Pre-requisites

- Install Node.js.
- Install node-gyp by running.
  - `npm install node-gyp --global`
- Install C build tools:
  - Windows:
    - You will need either Visual Studio 2019 or the [C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) installed.
      - Minimum platform toolset version is `v142`
      - Minimum Windows SDK version is `10.0.18362.0`
  - Linux/MacOS:
    - `sudo apt-get install g++ make libatomic1`
- Pull git submodules:
  - `git submodule update --init --recursive`

#### Build Steps

- Navigate to fiftyone.devicedetection.onpremise
- Rename the `binding.51d` to `binding.gyp`
- Run `npm install`
  - Alternatively this step can be replaced by the followings:
    - Create a folder named `build`.
    - Run `node-gyp configure`
    - Run `node-gyp build`
  - Compiler warnings are shown and do not stop the build. To make them errors, as the 51Degrees CI builds do, set the environment variable `_51DEGREES_WARNINGS_AS_ERRORS` to `true` before configuring.
  - Platform specific:
    - Windows
      - By default this will look for Visual Studio 2019 and a minimum Windows SDK version `10.0.18362.0`.
      - This can be overwritten by include `--msvs_version=[VS version]` and `--msvs_target_platform_version=[Windows SDK Version]` as part of the `npm install` command.
        - **NOTE**: This is not recommended. Also, some time the latest SDK version is selected instead, as observed in environment with multiple SDK versions installed. Thus, only install the correct Visual Studio version and the minimum required Windows SDK version as recommended.
- This will build the `FiftyOneDeviceDetectionHashV4.node` under `build/Release` folder.
- Copy the `FiftyOneDeviceDetectionHashV4.node` to `build` directory (which is one level up) and rename it using the following convention.
  - Windows:
    - FiftyOneDeviceDetectionHashV4-win32-[ arch ]-[ Node major version ].node
  - Linux:
    - FiftyOneDeviceDetectionHashV4-linux-[ arch ]-[ Node major version ].node
  - MacOS:
    - FiftyOneDeviceDetectionHashV4-darwin-[ arch ]-[ Node major version ].node
  - [ arch ] is the value of `process.arch` (for example x64 or arm64) and [ Node major version ] is the major version of the Node.js runtime the module was built with.
  - Testing targets the current Node.js LTS versions. There is no concept of 'supported' versions. The software may well run on other versions, but they are not tested. See the [tested versions page](https://51degrees.com/documentation/_product_summaries__tested_versions.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=build-steps) for the versions that we currently test against.
  - You can optionally clear up by removing all the build files and folders except for the *.node file that's been created.
  - `WARNING`: `npm install` removes this copied file, so you will need to do the above steps again after running `npm install`

### Examples

For details of how to run the examples, please refer to [run examples](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/run_examples.md).
The tables below describe the examples that are available.

#### Cloud

| Example                                | Description |
|----------------------------------------|-------------|
| [configurator-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/configurator-console)                   | Shows how to call the cloud with the created key and how to access the values of the selected properties.|
| [gettingstarted-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/gettingstarted-console)                 | How to use the 51Degrees Cloud service to determine details about a device based on its User-Agent and User-Agent Client Hints HTTP header values. |
| [gettingstarted-web](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/gettingstarted-web)                     | How to use the 51Degrees Cloud service to determine details about a device as part of a simple web server. |
| [metadata-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/metadata-console)                       | How to access the meta-data that relates to the device detection algorithm. |
| [nativemodellookup-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/nativemodellookup-console)              | How to get device details based on a given 'native model name' using the 51Degrees cloud service. |
| [taclookup-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/taclookup-console)                      | How to get device details based on a given TAC (Type Allocation Code) using the 51Degrees cloud service. |
| [useragentclienthints-web](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.cloud/examples/cloud/useragentclienthints-web)               | This is now deprecated. Kept for testing purposes. Please see **gettingstarted-web** instead.

#### On-Premise

| Example                                | Description |
|----------------------------------------|-------------|
| [automaticupdates/dataFileSystemWatcher.js](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/automaticupdates/dataFileSystemWatcher.js) | How to configure automatic updates using the file system watcher to monitor for changes to the data file. |
| [automaticupdates/updateOnStartUp.js](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/automaticupdates/updateOnStartUp.js)    | How to configure the Pipeline to automatically update the device detection data file on startup. |
| [automaticupdates/updatePollingInterval.js](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/automaticupdates/updatePollingInterval.js) | Ho to configure and verify the various automatic data file update settings. |
| [gettingstarted-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/gettingstarted-console)                | How to use the 51Degrees on-premise device detection API to determine details about a device based on its User-Agent and User-Agent Client Hints HTTP header values. |
| [gettingstarted-web](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/gettingstarted-web)                     | How to use the 51Degrees Cloud service to determine details about a device as part of a simple web server. |
| [matchmetrics-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/matchmetrics-console)                   | How to view metrics associated with the results of processing with a Device Detection engine. |
| [metadata-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/metadata-console)                       | How to access the meta-data that relates to the device detection algorithm. |
| [offlineprocessing-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/offlineprocessing-console)              | How to process data for later viewing using a Device Detection Hash data file. |
| [performance-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/performance-console)                    | How to configure the various performance options and run a simple performance test. |
| [updatedatafile-console](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/updatedatafile-console)                 | This example illustrates various parameters that can be adjusted when using the on-premise device detection engine, and controls when a new data file is sought and when it is loaded by the device detection software. |
| [useragentclienthints-web](https://github.com/51Degrees/51degrees-node/tree/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/useragentclienthints-web)               | This is now deprecated. Kept for testing purposes. Please see **gettingstarted-web** instead. |


#### Device Detection

| Example                                | Description |
|----------------------------------------|-------------|
| [gettingStarted.js](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/fiftyone.devicedetection/examples/gettingStarted.js)                   |  Getting started example of using the 51Degrees device detection 'Hash' algorithm to determine whether a given User-Agent corresponds to a mobile device or not.|

## Tests

In this repository, there are tests for the examples.
You will need to install jest to run them:

```
npm install jest --global
```

You will also need to install any required packages for the examples in the **Examples** section.

The cloud tests need a 51Degrees cloud resource key that carries every property they ask for, including the `SetHeader*` properties. You can obtain a resource key from the [51Degrees configuration page](https://51degrees.com/configure/?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=tests) and assign it to the environment variable `_51DEGREES_RESOURCE_KEY_BESPOKE` in your test environment.

There is one other environment variable that you will also need to set in your test environment before running all tests:
- `_51DEGREES_LICENSE_KEY_BESPOKE`: A cloud license key. The Accept-CH tests use it with `values=` naming the one property each needs, such as `device.SetHeaderBrowserAccept-CH`, or `device.IsMobile` for the case that sets no header. When it is not set, those tests are skipped, and their names say which variable to set.

To run the tests, execute the following command in the root directory or a sub-module directory:

```
npm test
```

## Native code updates

Process for rebuilding SWIG interfaces following an update to the device detection cxx code
(This is only intended to be run by 51Degrees developers internally):

1. Ensure Swig is installed.
   1. Use SWIG 4.5.0 from https://www.swig.org.
   2. SWIG 4.5.0 supports the V8 versions of Node 22, 24 and 26. The generated code must compile against the Node.js LTS versions targeted for testing, see the [tested versions page](https://51degrees.com/documentation/_product_summaries__tested_versions.html?utm_source=github&utm_medium=readme&utm_campaign=51degrees-node&utm_content=readme.md&utm_term=native-code-updates).
   3. All native modules loaded into one Node process must be generated by the same Swig version. Mixing modules generated by different Swig versions (for example this package and fiftyone.ipintelligence.onpremise) can crash the process, so regenerate and release them together.
2. Update the `cxx` submodule at the root of the repository to reference the relevant commit.
3. From terminal, navigate to fiftyone.pipeline.devicedetection and run:
    a) swig -Werror -c++ -javascript -node -I../../swig hash_node.i
4. Commit changes to repository.
5. Run the 'Build Device Detection Binaries for Node.js' Azure CI Pipeline.
6. Copy the produced artifacts into the fiftyone.pipeline.devicedetection/build directory.
7. Commit changes to repository.

## TypeScript

Types are generated and exported automatically from JSDoc comments using [this script](https://github.com/51Degrees/51degrees-node/blob/main/ci/generate-types.ps1). Upon generation types are committed into the repository into the package's `types` directory. Calling the generation step is manual for now, but later will be added as part of CI/CD pipeline.

The TypeScript example with typechecking enabled is available under `onpremise/gettingstarted-console/gettingStarted.ts`.

In a clone of this repository, npm runs `npx` from the package folder, `device-detection/fiftyone.devicedetection.onpremise`, so the example is named from there. Build the native module first, as [AGENTS.md](https://github.com/51Degrees/51degrees-node/blob/main/AGENTS.md) describes, then from the repository root run:

```
cd device-detection/fiftyone.devicedetection.onpremise
npx ts-node examples/onpremise/gettingstarted-console/gettingStarted.ts
```
