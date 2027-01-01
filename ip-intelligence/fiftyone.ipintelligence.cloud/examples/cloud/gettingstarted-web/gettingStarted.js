/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2027 51 Degrees Mobile Experts Limited, Davidson House,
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
 * @example cloud/gettingstarted-web/gettingStarted.js
 *
 * This example demonstrates how to use the 51Degrees cloud IP intelligence
 * service as part of a simple web server. The IP address of the requesting
 * client is used as evidence and details about the associated network, and
 * location are displayed.
 *
 * This example is available in full on [GitHub](https://github.com/51Degrees/51degrees-node/blob/main/ip-intelligence/fiftyone.ipintelligence.cloud/examples/cloud/gettingstarted-web/gettingStarted.js).
 *
 * Required npm Dependencies:
 * - [fiftyone.pipeline.cloudrequestengine](https://www.npmjs.com/package/fiftyone.pipeline.cloudrequestengine)
 * - [fiftyone.pipeline.core](https://www.npmjs.com/package/fiftyone.pipeline.core)
 * - [fiftyone.pipeline.engines](https://www.npmjs.com/package/fiftyone.pipeline.engines)
 * - [fiftyone.pipeline.engines.fiftyone](https://www.npmjs.com/package/fiftyone.pipeline.engines.fiftyone)
 * - [fiftyone.ipintelligence.cloud](https://www.npmjs.com/package/fiftyone.ipintelligence.cloud)
 * - [pug](https://www.npmjs.com/package/pug)
 *
 */

const path = require('path');
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../../../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const fs = require('fs');
const http = require('http');
const pug = require('pug');

const compiledFunction =
  pug.compileFile(path.join(__dirname, '/index.pug'));

const core = require51('fiftyone.pipeline.core');

const optionsExtension =
  require(path.join(__dirname, '../../../../fiftyone.ipintelligence.shared')).optionsExtension;

const dataExtension =
  require(path.join(__dirname, '../../../../fiftyone.ipintelligence.shared')).dataExtension;

const ExampleUtils = require(path.join(__dirname, '/../exampleUtils'));

// The properties shown that only a paid Resource Key returns.
const PAID_IP_PROPERTIES = [
  'RegisteredName', 'RegisteredOwner', 'RegisteredCountry', 'IpRangeStart',
  'IpRangeEnd', 'CountryCode', 'Town', 'Latitude', 'Longitude'];

// Where to ask for a paid Resource Key, tagged with this example.
const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=paid-properties';

// Where to create a new Resource Key that includes the paid properties,
// because a Resource Key's properties cannot be changed after it is created.
const CONFIGURE_US = 'https://51degrees.com/configure/?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=paid-resource-key';

// Where to go next, printed when the example ends with no resource key. The
// page holds the same section when the server runs.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThis API: https://github.com/51Degrees/51degrees-node/tree/main/ip-intelligence',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tIP Intelligence documentation: https://51degrees.com/documentation/_ip_intelligence__overview.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=find-out-more-documentation',
  '\tResource keys: https://51degrees.com/documentation/_services__cloud__resource_keys.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=find-out-more-resource-keys',
  '\tPricing: https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=find-out-more-pricing',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=find-out-more-contact'
].join('\n');

// Pipeline variable to be used
let pipeline;

// What the example says when it has no resource key, which it needs to use
// the 51Degrees cloud service.
const NO_RESOURCE_KEY_MESSAGE =
  'No resource key specified in the configuration file ' +
  '\'51d.json\' or the environment variable ' +
  `'${ExampleUtils.RESOURCE_KEY_VARIABLE}'. The 51Degrees cloud ` +
  'service is accessed using a \'ResourceKey\'. For more information ' +
  'see ' +
  'https://51degrees.com/documentation/_services__cloud__resource_keys.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=resource-key-required. ' +
  'A resource key with everything this example displays can be ' +
  'created at https://51degrees.com/configure/hYzn3TV3?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=resource-key-required with a paid ' +
  'subscription. A free key created at ' +
  'https://51degrees.com/configure/Wkqxf3Bs?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=resource-key-required populates only the ' +
  'Country, LocationConfidence, Ip, and IpV6 properties. Contact us for a paid ' +
  'Resource Key at ' +
  'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.cloud-examples-cloud-gettingstarted-web-gettingstarted.js&utm_term=paid-resource-key. ' +
  'Once complete, populate the config file or ' +
  'environment variable mentioned at the start of this message ' +
  'with the key.';

const setPipeline = (options) => {
  const resourceKey = optionsExtension.getResourceKey(options);

  if (!resourceKey || resourceKey.startsWith('!!')) {
    throw new Error(NO_RESOURCE_KEY_MESSAGE);
  }

  // Usage sharing is on, as this example's 51d.json names the usage sharing
  // element and as it should be in production, because the usage data shared
  // improves the data and the service for everyone. The console examples
  // turn it off, as they run sample evidence only.
  pipeline = new core.PipelineBuilder().buildFromConfiguration(options);

  // Logging of errors and other messages.
  // Valid logs types are info, debug, warn, error
  pipeline.on('error', console.error);

  return pipeline;
};

// Directory holding the shared pattern-library assets (CSS and JS) that
// are served at '/css/...' and '/js/...'.
const publicDir = path.join(__dirname, '/public');

const server = http.createServer((req, res) => {
  // Serve the shared example assets before running the pipeline. When the
  // request is for one of those files the response is sent here and we
  // return early.
  if (ExampleUtils.serveStaticAsset(req, res, publicDir)) {
    return;
  }

  // FlowData is a data structure that is used to convey
  // information required for detection and the results of the
  // detection through the pipeline.
  // Information required for detection is called "evidence".
  // For IP intelligence the IP address of the requesting client
  // is used. This is added automatically from the request.
  // A Flow Data holds the evidence and results of this one request. It
  // must not be used by two threads at once, so each request creates its
  // own, and any value handed to other work is read from it first.
  // Code that shares one Flow Data between tasks is responsible for any
  // locking.
  const flowData = pipeline.createFlowData();
  // Gives the Flow Data's Element Data back to the pools once the
  // response has been sent, after every value it needs has been read.
  // A request whose client goes away first is left to the garbage
  // collector, as its Flow Data may still be processing.
  res.on('finish', () => flowData.dispose());

  // Extract required evidence from the Http request.
  flowData.evidence.addFromRequest(req);

  flowData.process().then(function () {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html');

    // Obtain all used evidence
    const allEvidence = flowData.evidence.getAll();
    const evidences =
      pipeline.getElement('cloud').evidenceKeyFilter.filterEvidence(
        allEvidence);

    // The IP address supplied through the lookup form, used to
    // pre-populate the input on the rendered page.
    const inputIpAddress =
      (allEvidence['query.client-ip'] ||
        allEvidence['header.x-forwarded-for'] || '');

    // The paid properties shown that the Resource Key in use does not
    // include. The page says so, and how to get them.
    const missing = ExampleUtils.getMissingPaidProperties(
      pipeline, 'ip', PAID_IP_PROPERTIES);

    // Compile a response
    res.end(compiledFunction(
      {
        evidenceUsed: evidences,
        allEvidence,
        inputIpAddress,
        paidKeyNote: missing.length > 0
          ? ExampleUtils.getPaidKeyNoteText(
            ExampleUtils.needsProKey(missing))
          : null,
        configureUs: CONFIGURE_US,
        contactUs: CONTACT_US,
        areas: dataExtension.getValueHelper(flowData.ip, 'areas'),
        registeredName: dataExtension.getValueHelper(flowData.ip, 'registeredname'),
        registeredOwner: dataExtension.getValueHelper(flowData.ip, 'registeredowner'),
        registeredCountry: dataExtension.getValueHelper(flowData.ip, 'registeredcountry'),
        ipRangeStart: dataExtension.getValueHelper(flowData.ip, 'iprangestart'),
        ipRangeEnd: dataExtension.getValueHelper(flowData.ip, 'iprangeend'),
        country: dataExtension.getValueHelper(flowData.ip, 'country'),
        countryCode: dataExtension.getValueHelper(flowData.ip, 'countrycode'),
        town: dataExtension.getValueHelper(flowData.ip, 'town'),
        latitude: dataExtension.getValueHelper(flowData.ip, 'latitude'),
        longitude: dataExtension.getValueHelper(flowData.ip, 'longitude'),
        mapAreas: ExampleUtils.getMapValue(flowData.ip, 'areas'),
        mapLatitude: ExampleUtils.getMapValue(flowData.ip, 'latitude'),
        mapLongitude: ExampleUtils.getMapValue(flowData.ip, 'longitude')
      })
    );
  }).catch(function (error) {
    // Processing failed, or the answer couldn't be built.
    console.error(error);
    if (!res.headersSent) {
      res.statusCode = 500;
    }
    res.end();
  });
});

// Don't run the server if under TEST
if (process.env.JEST_WORKER_ID === undefined) {
  // Load the configuration options from config file.
  const options = JSON.parse(fs.readFileSync(path.join(__dirname, '/51d.json')));

  // Use the resource key from the environment variables if one
  // is not present in the configuration.
  const resourceKeyFromConfig = optionsExtension.getResourceKey(options);
  if (!resourceKeyFromConfig || resourceKeyFromConfig.startsWith('!!')) {
    optionsExtension.setResourceKey(
      options, ExampleUtils.getResourceKeyFromEnv());
  }

  const resourceKey = optionsExtension.getResourceKey(options);
  if (!resourceKey || resourceKey.startsWith('!!')) {
    // With no resource key there is nothing to serve, so the example says
    // how to get one and ends.
    console.log(NO_RESOURCE_KEY_MESSAGE);
    console.log(FIND_OUT_MORE);
  } else {
    setPipeline(options);
    const port = 5151;
    const hostname = 'localhost';
    server.listen(port, hostname);
    console.log(`Server listening on: http://${hostname}:${port}`);
  }
};

// Export server object and set pipeline.
module.exports = {
  server,
  setPipeline
};
