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
 * @example onpremise/mixed/gettingstarted-api/gettingStarted.js
 *
 * This example runs a local version of the 51Degrees cloud API using
 * both the device detection and IP intelligence on-premise engines. See
 * the [cloud API documentation](https://cloud.51degrees.com/api-docs/index.html)
 * for details of the endpoints provided.
 *
 * The cloud examples can be run against this local API by setting the
 * '_51DEGREES_CLOUD_ENDPOINT' environment variable to 'http://localhost:5225/'.
 * Any value can be used for the resource key when using the local API.
 *
 * This example is available in full on [GitHub](https://github.com/51Degrees/51degrees-node/blob/main/ip-intelligence/fiftyone.ipintelligence.onpremise/examples/onpremise/mixed/gettingstarted-api/gettingStarted.js).
 *
 * By default the example uses the free Lite device detection and IP
 * intelligence data files, which it downloads when they are missing. Paid
 * data files can be given as 2 consecutive command line parameters, or in
 * the '_51DEGREES_DD_PATH' and '_51DEGREES_IPI_PATH' environment variables.
 *
 * Required npm Dependencies:
 * - [fiftyone.pipeline.core](https://www.npmjs.com/package/fiftyone.pipeline.core)
 * - [fiftyone.pipeline.engines](https://www.npmjs.com/package/fiftyone.pipeline.engines)
 * - [fiftyone.pipeline.engines.fiftyone](https://www.npmjs.com/package/fiftyone.pipeline.engines.fiftyone)
 * - [fiftyone.devicedetection.onpremise](https://www.npmjs.com/package/fiftyone.devicedetection.onpremise)
 * - [fiftyone.ipintelligence.onpremise](https://www.npmjs.com/package/fiftyone.ipintelligence.onpremise)
 */

const path = require('path');
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../../../../node_modules/', requestedPackage));
  } catch (e) {
    try {
      return require(requestedPackage);
    } catch (e2) {
      return require(requestedPackage);
    }
  }
};

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const zlib = require('zlib');

const core = require51('fiftyone.pipeline.core');

const DeviceDetectionOnPremise =
  require51('fiftyone.devicedetection.onpremise').DeviceDetectionOnPremise;

const IpIntelligenceOnPremise =
  require51('fiftyone.ipintelligence.onpremise').IpIntelligenceOnPremise;

const { ExampleUtils, NEEDS_ENTERPRISE } =
  require(path.join(__dirname, '/../../exampleUtils'));

// Where to go next, printed once the local API is listening, or when it
// cannot start for want of a data file.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThis API: https://github.com/51Degrees/51degrees-node/tree/main/ip-intelligence',
  '\tDevice detection for Node.js: https://github.com/51Degrees/51degrees-node/tree/main/device-detection',
  '\tThe IP Intelligence and device detection engines: https://github.com/51Degrees/51degrees-cxx',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tIP Intelligence documentation: https://51degrees.com/documentation/_ip_intelligence__overview.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.onpremise-examples-onpremise-mixed-gettingstarted-api-gettingstarted.js&utm_term=find-out-more-documentation',
  '\tDevice detection documentation: https://51degrees.com/documentation/_device_detection__overview.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.onpremise-examples-onpremise-mixed-gettingstarted-api-gettingstarted.js&utm_term=find-out-more-device-detection-documentation',
  '\tData files and pricing: https://51degrees.com/pricing?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.onpremise-examples-onpremise-mixed-gettingstarted-api-gettingstarted.js&utm_term=find-out-more-pricing',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.onpremise-examples-onpremise-mixed-gettingstarted-api-gettingstarted.js&utm_term=find-out-more-contact'
].join('\n');

// The free data files the data repository links, which are downloaded
// when they are missing.
const LITE_V_4_1_HASH = '51Degrees-LiteV4.1.hash';
const LITE_V_4_1_IPI = '51Degrees-LiteV41.ipi';

// Properties the API serves only from the Enterprise data files. Each one
// the data file in use does not have is named when the API starts.
const ENTERPRISE_PROPERTIES = {
  device: ['HardwareVendor', 'HardwareName', 'DeviceType'],
  ip: ['Country', 'Latitude', 'Longitude', 'Areas']
};

// Where to ask for a copy of the Enterprise data files.
const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.onpremise-examples-onpremise-mixed-gettingstarted-api-gettingstarted.js&utm_term=enterprise-data-files';

// The port that the local API listens on. The same port is used by the
// cloud examples in the .NET version of this example.
const PORT = 5225;

// The longest body the API reads, in characters.
const MAX_BODY_LENGTH = 100000;

// Pipeline and data file path to be used.
let pipeline;
let ipDataFilePath;

const setPipeline = (deviceDataFile, ipDataFile) => {
  ipDataFilePath = ipDataFile;

  // Create the device detection engine from scratch.
  const deviceEngine = new DeviceDetectionOnPremise({
    dataFilePath: deviceDataFile,
    performanceProfile: 'MaxPerformance',
    // inhibit auto-update of the data file for this example. An empty
    // license key disables automatic updates.
    licenceKeys: '',
    autoUpdate: false,
    updateOnStart: false,
    fileSystemWatcher: false
  });

  // Create the IP intelligence engine from scratch.
  const ipEngine = new IpIntelligenceOnPremise({
    dataFilePath: ipDataFile,
    // A paid data file given to this example can be the Enterprise IP
    // intelligence data file, which is about 6 GB, so the low memory
    // profile reads the file as it goes rather than holding all of it in
    // memory.
    performanceProfile: 'LowMemory',
    // inhibit auto-update of the data file for this example. An empty
    // license key disables automatic updates.
    licenceKeys: '',
    autoUpdate: false,
    updateOnStart: false,
    fileSystemWatcher: false
  });

  // Create a pipeline with both engines. The JSON bundler element added
  // by the pipeline builder produces the JSON response returned by the
  // /json endpoint.
  pipeline = new core.PipelineBuilder()
    .add(deviceEngine)
    .add(ipEngine)
    .build();

  pipeline.on('error', console.error);
};

// Returns the engine flow elements within the pipeline.
const getEngines = function () {
  return Object.values(pipeline.flowElements).filter(function (element) {
    return element.dataKey === 'device' || element.dataKey === 'ip';
  });
};

// Returns the accessible properties of all the engines in the format
// used by the cloud service.
const accessibleProperties = function (res) {
  const products = {};
  for (const engine of getEngines()) {
    const properties = [];
    Object.values(engine.properties).forEach(function (property) {
      properties.push({
        Name: property.name,
        Type: property.type,
        Category: property.category,
        DelayExecution: false
      });
    });
    products[engine.dataKey] = { Properties: properties };
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ Products: products }));
};

// Returns the distinct evidence keys accepted by the engines in the
// pipeline.
const evidenceKeys = function (res) {
  const keys = new Set();
  for (const engine of getEngines()) {
    for (const key of engine.evidenceKeyFilter.list) {
      keys.add(key);
    }
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(Array.from(keys)));
};

// Processes the evidence provided in the request and returns the JSON
// response produced by the JSON bundler element.
const processEvidence = function (req, res, query, body) {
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

  // Add the query string parameters and any form body values as query
  // evidence, and the headers and cookies from the request.
  flowData.evidence.addFromRequest(req);
  for (const [key, value] of Object.entries(query)) {
    flowData.evidence.add('query.' + key, value);
  }
  for (const [key, value] of Object.entries(body)) {
    flowData.evidence.add('query.' + key, value);
  }

  flowData.process().then(function () {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(flowData.jsonbundler.json));
  }).catch(function (error) {
    // Processing failed, or the answer couldn't be built.
    console.error(error);
    if (!res.headersSent) {
      res.statusCode = 500;
    }
    res.end();
  });
};

// Returns the IP intelligence data file compressed with gzip. Used by
// the data file update examples as a local distributor.
const downloadIpiGz = function (res) {
  try {
    const compressed = zlib.gzipSync(fs.readFileSync(ipDataFilePath));
    const md5 = crypto.createHash('md5').update(compressed).digest('hex');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${path.basename(ipDataFilePath)}.gz"`);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-MD5', md5);
    res.end(compressed);
  } catch (error) {
    // The file couldn't be read or compressed, or its name can't be sent.
    console.error(error);
    res.statusCode = 500;
    res.end();
  }
};

const server = http.createServer((req, res) => {
  let parsed;
  try {
    parsed = new URL(req.url, `http://localhost:${PORT}`);
  } catch (e) {
    res.statusCode = 400;
    res.end();
    return;
  }
  const pathName = parsed.pathname.toLowerCase();
  const query = {};
  for (const [key, value] of parsed.searchParams) {
    query[key] = value;
  }

  // Read any form body before routing the request.
  let bodyText = '';
  let tooLong = false;
  req.setEncoding('utf8');
  req.on('data', function (chunk) {
    if (tooLong) {
      return;
    }
    if (bodyText.length + chunk.length > MAX_BODY_LENGTH) {
      // The body is too long, so it isn't kept or used.
      tooLong = true;
      bodyText = '';
      res.writeHead(413, { Connection: 'close' });
      res.end();
      return;
    }
    bodyText += chunk;
  });
  req.on('end', function () {
    if (tooLong) {
      return;
    }
    const body = {};
    if (bodyText.length > 0 &&
      (req.headers['content-type'] || '')
        .indexOf('application/x-www-form-urlencoded') !== -1) {
      for (const [key, value] of new URLSearchParams(bodyText)) {
        body[key] = value;
      }
    }

    if (pathName === '/accessibleproperties' ||
      pathName.startsWith('/accessibleproperties/')) {
      accessibleProperties(res);
    } else if (pathName === '/evidencekeys' ||
      pathName.startsWith('/evidencekeys/')) {
      evidenceKeys(res);
    } else if (pathName === '/json' || pathName.endsWith('.json')) {
      processEvidence(req, res, query, body);
    } else if (pathName === '/download-ipi-gz') {
      downloadIpiGz(res);
    } else {
      res.statusCode = 404;
      res.end('Not found');
    }
  });
});

// Names each of ENTERPRISE_PROPERTIES the data files in use do not have,
// and where to ask for the Enterprise data files when any is missing.
const reportEnterpriseProperties = function () {
  let missing = false;
  for (const [key, names] of Object.entries(ENTERPRISE_PROPERTIES)) {
    const engine = pipeline.getElement(key);
    for (const name of names) {
      if (!ExampleUtils.hasProperty(engine, name)) {
        console.log(`${name}: ${NEEDS_ENTERPRISE}`);
        missing = true;
      }
    }
  }
  if (missing) {
    console.log('Contact us for a copy of the Enterprise data files at ' +
      CONTACT_US);
  }
};

// Don't run the server if under TEST
if (process.env.JEST_WORKER_ID === undefined) {
  const args = process.argv.slice(2);

  // Use the supplied path for the device detection data file, the path in
  // the _51DEGREES_DD_PATH environment variable, or the free Lite data
  // file.
  const deviceDataFile = args.length > 0
    ? args[0]
    : ExampleUtils.findDeviceDataFile(LITE_V_4_1_HASH);

  // Use the supplied path for the IP intelligence data file, the path in
  // the _51DEGREES_IPI_PATH environment variable, or the free Lite data
  // file.
  const ipDataFile = args.length > 1
    ? args[1]
    : ExampleUtils.findDataFile(LITE_V_4_1_IPI);

  if (deviceDataFile !== undefined && ipDataFile !== undefined) {
    console.log(`Device detection data file: ${deviceDataFile}`);
    console.log(`IP intelligence data file: ${ipDataFile}`);
    setPipeline(deviceDataFile, ipDataFile);
    // Only the machine the example runs on, because the example serves
    // the data file in use, at 127.0.0.1 rather than localhost, which
    // can resolve to the IPv6 loopback alone.
    server.listen(PORT, '127.0.0.1');
    console.log(`Local cloud API listening on: http://localhost:${PORT}`);
    reportEnterpriseProperties();
  } else {
    if (deviceDataFile === undefined) {
      console.error('Failed to find a device detection data file. ' +
        'Make sure the cxx/data submodule has been fetched by running ' +
        '`git submodule update --init --recursive`. The full path to a ' +
        'data file can be specified as the first command line argument');
    }
    if (ipDataFile === undefined) {
      console.error('Failed to find an IP intelligence data file. ' +
        'Make sure the cxx/data submodule has been fetched by running ' +
        '`git submodule update --init --recursive`. The full path ' +
        'to a data file can be specified as the second command line ' +
        'argument');
    }
  }

  console.log(FIND_OUT_MORE);
};

// Export server object and set pipeline.
module.exports = {
  server,
  setPipeline
};
