/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2026 51 Degrees Mobile Experts Limited, Davidson House,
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
 * @example gettingStarted.js
 *
 * This shows how to use DeviceDetectionPipelineBuilder instead of specific
 * DeviceDetectionCloudPipelineBuilder.
 *
 * This example is available in full on [GitHub](https://github.com/51Degrees/51degrees-node/blob/main/device-detection/fiftyone.devicedetection/examples/gettingStarted.js).
 *
 * Expected output:
 *
 * ```
 * Is user agent 'Mozilla/5.0 (iPhone; CPU iPhone OS 11_2 like Mac OS X) AppleWebKit/604.4.7 (KHTML, like Gecko) Mobile/15C114' a mobile?
 * true
 * Hardware vendor:
 * Apple
 *
 * Is user agent 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/78.0.3904.97 Safari/537.36' a mobile?
 * false
 * Hardware vendor:
 * Unknown
 * ```
 *
 */
const path = require('path');
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const DeviceDetectionPipelineBuilder = require51('fiftyone.devicedetection').DeviceDetectionPipelineBuilder;

// The helpers the Device Detection cloud examples share.
const ExampleUtils = require(path.join(__dirname, 'exampleUtils'));

// Where to ask for a paid Resource Key, tagged with this example.
const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=paid-properties';

// Where to create a new Resource Key that includes the paid properties,
// because a Resource Key's properties cannot be changed after it is created.
const CONFIGURE_US = 'https://51degrees.com/configure/?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=paid-resource-key';

// Where to go next, printed at every end of the example.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThis API: https://github.com/51Degrees/51degrees-node/tree/main/device-detection',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tDevice detection documentation: https://51degrees.com/documentation/_device_detection__overview.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=find-out-more-documentation',
  '\tResource keys: https://51degrees.com/documentation/_services__cloud__resource_keys.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=find-out-more-resource-keys',
  '\tPricing: https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=find-out-more-pricing',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=find-out-more-contact'
].join('\n');

// Create the device detection pipeline with the desired settings.

// You need to create a resource key at
// https://51degrees.com/configure/Wkqxf3Bs?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=top
// and paste it into the code, replacing !!YOUR_RESOURCE_KEY!! below. The link
// selects the free properties, which include the ismobile property used by
// this example. The example also asks for hardwarevendor, which only a paid
// Resource Key returns.

// The resource key is read from the '_51DEGREES_RESOURCE_KEY'
// environment variable.
const myResourceKey = process.env._51DEGREES_RESOURCE_KEY ||
  '!!YOUR_RESOURCE_KEY!!';

if (myResourceKey === '!!YOUR_RESOURCE_KEY!!') {
  console.log('You need to create a resource key at ' +
        'https://51degrees.com/configure/Wkqxf3Bs?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=resource-key-required and set the ' +
        'environment variable _51DEGREES_RESOURCE_KEY to it, or paste it ' +
        'into the code, replacing !!YOUR_RESOURCE_KEY!!.');
  console.log('Make sure to include the ismobile property ' +
        'as it is used by this example.');
  console.log('The example also shows hardwarevendor, which needs a paid ' +
        'Resource Key. Contact us for one at ' +
        'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection-examples-gettingstarted.js&utm_term=paid-resource-key');
  console.log(FIND_OUT_MORE);
} else {
  // Construct the device detection pipeline using the
  // DeviceDetectionCloudPipelineBuilder, passing in your resourceKey.
  // The build method completes the pipeline
  const pipeline = new DeviceDetectionPipelineBuilder({
    resourceKey: myResourceKey
  }).build();

  // To monitor the pipeline we can put in listeners for various log events.
  // Valid types are info, debug, warn, error
  pipeline.on('error', console.error);

  // Here we make a function that gets a userAgent as evidence and uses the
  // Device Detection Engine to detect if it is a mobile or not
  const checkIfMobile = async function (userAgent) {
    // Create a FlowData element
    // This is used to add evidence and process it through the
    // FlowElements in the Pipeline.
    const flowData = pipeline.createFlowData();

    // Add the User-Agent as evidence
    flowData.evidence.add('header.user-agent', userAgent);

    // Run process on the flowData (this returns a promise)
    await flowData.process();

    // Check the ismobile property
    // this returns an AspectPropertyValue wrapper
    // letting you check if a value is set and if not why not
    const ismobile = flowData.device.ismobile;

    console.log(`Is user agent '${userAgent}' a mobile?`);

    // Check if the result has a meaningful value and output it
    if (ismobile.hasValue) {
      console.log(ismobile.value);
    } else {
      // Output why the value isn't meaningful
      console.log(ismobile.noValueMessage);
    }

    // Check the hardwarevendor property, which only a paid Resource Key
    // returns. A key without it may leave it out of the results, and
    // reading it then throws, so that is treated as no value.
    let hardwarevendor;
    try {
      hardwarevendor = flowData.device.hardwarevendor;
    } catch (e) {
      hardwarevendor = undefined;
    }

    console.log('Hardware vendor:');

    if (hardwarevendor && hardwarevendor.hasValue) {
      console.log(hardwarevendor.value);
    } else {
      // Output why there is no value.
      console.log(hardwarevendor ? hardwarevendor.noValueMessage : 'Unknown');
    }

    console.log(' ');
  };

  const desktopUA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/78.0.3904.97 Safari/537.36';

  const iPhoneUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 11_2 like Mac OS X) AppleWebKit/604.4.7 (KHTML, like Gecko) Mobile/15C114';

  Promise.all([
    checkIfMobile(desktopUA),
    checkIfMobile(iPhoneUA)
  ]).then(() => {
    // Say whether the Resource Key in use leaves out hardwarevendor, and
    // how to get it.
    const missing = ExampleUtils.getMissingPaidProperties(
      pipeline, 'device', ['HardwareVendor']);
    if (missing.length > 0) {
      console.log(
        ExampleUtils.getPaidKeyNote(missing, CONFIGURE_US, CONTACT_US));
    }
    console.log(FIND_OUT_MORE);
  });
}
