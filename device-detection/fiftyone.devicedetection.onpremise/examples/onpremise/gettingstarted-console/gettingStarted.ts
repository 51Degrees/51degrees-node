/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2023 51 Degrees Mobile Experts Limited, Davidson House,
 * Forbury Square, Reading, Berkshire, United Kingdom RG1 3EU.
 *
 * This Original Work is licensed under the European Union Public Licence
 * (EUPL) v.1.2 and is subject to its terms as set out below.
 *
 * If a copy of the EUPL was not distributed with this file, You can obtain
 * one at https://opensource.org/licenses/EUPL-1.2.
 *
 * The 'Compatible Licences' set out in the Appendix to the EUPL (as may be
 * amended by the European Commission) shall be deemed incompatible for
 * the purposes of the Work and the provisions of the compatibility
 * clause in Article 5 of the EUPL shall not apply.
 *
 * If using the Work as, or as part of, a network application, by
 * including the attribution notice(s) required under Article 5 of the EUPL
 * in the end user terms of the application under an appropriate heading,
 * such notice(s) shall fulfill the requirements of that article.
 * ********************************************************************* */

/**
 * @example onpremise/gettingstarted-console/gettingStarted.ts
 *
 * This example is available in full on [GitHub](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/fiftyone.devicedetection.onpremise/examples/onpremise/gettingstarted-console/gettingStarted.ts).
 *
 * Required npm Dependencies:
 * - [fiftyone.pipeline.core](https://www.npmjs.com/package/fiftyone.pipeline.core)
 * - [fiftyone.pipeline.engines](https://www.npmjs.com/package/fiftyone.pipeline.engines)
 * - [fiftyone.pipeline.engines.fiftyone](https://www.npmjs.com/package/fiftyone.pipeline.engines.fiftyone)
 * - [fiftyone.devicedetection.onpremise](https://www.npmjs.com/package/fiftyone.devicedetection.onpremise)
 */

import { DeviceDetectionOnPremisePipelineBuilder } from 'fiftyone.devicedetection.onpremise';
import { dataExtension, exampleConstants } from '../../../../fiftyone.devicedetection.shared';
import * as fiftyone from 'fiftyone.pipeline.core';
import { ExampleUtils as _eu, NEEDS_ENTERPRISE } from '../exampleUtils';

type Pipeline = InstanceType<typeof fiftyone.Pipeline>;

const ExampleUtils: {
  findFile: (fileName: string) => string | undefined;
  findDataFile: (fileName: string) => string | undefined;
  checkDataFile: (pipeline: any, dataFile: string) => void;
  getEnterpriseValue: (engine: any, elementData: any, name: string) => string;
  getEnterpriseNote: (contactUs: string) => string;
} = _eu;


// In this example, by default, the 51degrees "Lite" file needs to be in the
// cxx/data/device-detection folder, where it is downloaded if missing,
// or you may specify another file as a command line parameter.
//
// Note that the Lite data file is only used for illustration, and has
// a small number of Properties. Each property the example asks for
// that only the Enterprise data file has is shown as needing it, with a
// link to ask for a copy.
// Find out about the Enterprise data file on our pricing page:
// https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=lite_v_4_1_hash
const LITE_V_4_1_HASH = '51Degrees-LiteV4.1.hash';

// Where to ask for a copy of the Enterprise data file, tagged with this
// example.
const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=enterprise-data-file';

// Where to go next, printed at every end of the example.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThis API: https://github.com/51Degrees/51degrees-node/tree/main/device-detection',
  '\tThe device detection engine: https://github.com/51Degrees/51degrees-cxx',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tDevice detection documentation: https://51degrees.com/documentation/_device_detection__overview.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=find-out-more-documentation',
  '\tData files and pricing: https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=find-out-more-pricing',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=find-out-more-contact'
].join('\n');

const outputValue = function (name: any, value: any) {
  // Individual result values have a wrapper called
  // `AspectPropertyValue`. This functions similarly to
  // a null-able type.
  // If the value has not been set then trying to access the
  // `value` property will throw an exception.
  // `AspectPropertyValue` also includes the `noValueMessage`
  // property, which describes why the value has not been set.
  return `\n\t${name}: ${value}`;
};

const analyse = async function (evidence: Map<string, string>, pipeline: Pipeline) {
  // FlowData is a data structure that is used to convey
  // information required for detection and the results of the
  // detection through the pipeline.
  // Information required for detection is called "evidence"
  // and usually consists of a number of HTTP Header field
  // values, in this case represented by an
  // Object of header name/value entries.

  // list the evidence
  let message = 'Input values:';

  evidence.forEach((value, key) => {
    message += `\n\t${key}: ${value}`;
  });
  process.stdout.write(message + '\n');
  const data = pipeline.createFlowData();

  // Add the evidence values to the flow data
  evidence.forEach((value, key) => {
    data.evidence.add(key, value);
  });

  await data.process();

  message = 'Results:';
  // Now that it's been processed, the flow data will have
  // been populated with the result. In this case, we want
  // information about the device, which we can get by
  // asking for the 'device' data.
  const device = data.get('device');

  // Display the results of the detection, which are called
  // device properties. See the property dictionary at
  // https://51degrees.com/developers/property-dictionary?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=analyse
  // for details of all available properties.
  message += outputValue('Mobile Device', dataExtension.getValueHelper(device, 'ismobile'));
  message += outputValue('Platform Name', dataExtension.getValueHelper(device, 'platformname'));
  message += outputValue('Platform Version', dataExtension.getValueHelper(device, 'platformversion'));
  message += outputValue('Browser Name', dataExtension.getValueHelper(device, 'browsername'));
  message += outputValue('Browser Version', dataExtension.getValueHelper(device, 'browserversion'));
  // These properties are only in the Enterprise data file, so with the free
  // Lite data file each is shown as needing it.
  const engine = pipeline.getElement('device');
  message += outputValue('Hardware Vendor', ExampleUtils.getEnterpriseValue(engine, device, 'HardwareVendor'));
  message += outputValue('Hardware Name', ExampleUtils.getEnterpriseValue(engine, device, 'HardwareName'));
  message += outputValue('Device Type', ExampleUtils.getEnterpriseValue(engine, device, 'DeviceType'));
  message += '\n\n';
  process.stdout.write(message);
  return message.includes(NEEDS_ENTERPRISE);
};

const run = async function (dataFile: string) {
  // In this example, we use the DeviceDetectionOnPremisePipelineBuilder
  // and configure it in code. For more information about
  // pipelines in general see the documentation at
  // https://51degrees.com/documentation/_pipeline_api__concepts__configuration__builders__index.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=pipeline
  const pipeline = new DeviceDetectionOnPremisePipelineBuilder({
    dataFile,
    // We use the low memory profile as its performance is
    // sufficient for this example. See the documentation for
    // more detail on this and other configuration options:
    // https://51degrees.com/documentation/_device_detection__features__performance_options.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=performanceprofile
    // https://51degrees.com/documentation/_pipeline_api__features__automatic_datafile_updates.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=performanceprofile
    // https://51degrees.com/documentation/_pipeline_api__features__usage_sharing.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-examples-onpremise-gettingstarted-console-gettingstarted.ts&utm_term=performanceprofile
    performanceProfile: 'LowMemory',
    // inhibit sharing usage for this test, usually this
    // should be set 'true'
    shareUsage: false,
    // inhibit auto-update of the data file for this test
    autoUpdate: false,
    updateOnStart: false,
    fileSystemWatcher: false
  }).build();

  // carry out some sample detections
  let needsEnterprise = false;
  for (const values of exampleConstants.defaultEvidenceValues) {
    needsEnterprise = await analyse(values, pipeline) || needsEnterprise;
  }
  if (needsEnterprise) {
    console.log(ExampleUtils.getEnterpriseNote(CONTACT_US));
  }

  ExampleUtils.checkDataFile(pipeline, dataFile);
};


const args = process.argv.slice(2);
// Use the supplied path for the data file, the '_51DEGREES_DD_PATH'
// environment variable, or find the lite file that is included
// in the repository.
const dataFile = args.length > 0 ? args[0] : ExampleUtils.findDataFile(LITE_V_4_1_HASH);

if (dataFile !== undefined) {
  // Every end of the example prints where to go next, a failure included.
  run(dataFile)
    .catch((e: unknown) => {
      // Printed and the process still fails, so a broken example is not
      // hidden by the section below.
      console.error(String(e));
      process.exitCode = 1;
    })
    .then(() => console.log(FIND_OUT_MORE));
} else {
  console.error('Failed to find a device detection ' +
    'data file. Make sure the cxx/data submodule ' +
    'has been fetched by running ' +
    '`git submodule update --init --recursive`.');
  console.log(FIND_OUT_MORE);
}
