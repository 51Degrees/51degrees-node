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

// Runs the location examples against a stand-in for the cloud service on
// this machine. For a key whose list of accessible properties has the free
// location properties but not Road, each example must name Road, with a
// link to contact us tagged with the example's own file. For a key with
// Road, and when the list could not be read, it must say nothing about
// paid properties. No real key and no network are used.

const childProcess = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');

// The stand-in and the way to run an example against it belong to the
// Device Detection cloud tests, and are shared with these.
const {
  JEST_MARGIN_MS,
  TIMEOUT_MS,
  fixture,
  printed,
  runAgainstStandIn,
  startStandIn
} = require(path.join(__dirname, '..', '..', 'device-detection',
  'fiftyone.devicedetection.cloud', 'tests', 'hardwareLookupStandIn.js'));

const EXAMPLES_DIR = path.join(__dirname, '..', 'examples');
const ExampleUtils = require(path.join(EXAMPLES_DIR, 'exampleUtils.js'));

// The stand-in runs an example from a folder given relative to the Device
// Detection cloud examples.
const EXAMPLES = path.relative(
  path.join(__dirname, '..', '..', 'device-detection',
    'fiftyone.devicedetection.cloud', 'examples', 'cloud'),
  EXAMPLES_DIR);

// A property of the list of accessible properties.
const property = (Name, Type, Category) =>
  ({ Name, Type, Category, DelayExecution: false });

// Location properties a free Resource Key includes, per common-metadata's
// Cloud V5 Basic product. State, County and Town need a paid key.
const FREE_LOCATION = ['Country', 'JavaScript'];

// The answers of the cloud service for a key with the location properties
// given, with the device's IsMobile for the example that detects the
// device too.
const answers = (location) => ({
  accessibleProperties: location === undefined
    ? '{"Products":{}}'
    : JSON.stringify({
      Products: {
        location: {
          DataTier: 'CloudV5Basic',
          Properties: location.map((name) =>
            property(name, 'String', 'Location'))
        },
        device: {
          DataTier: 'CloudV5Basic',
          Properties: [property('IsMobile', 'Boolean', 'Device')]
        }
      }
    }),
  evidenceKeys: fixture('evidencekeys.json'),
  lookup: JSON.stringify({
    location: Object.assign({
      country: 'United Kingdom',
      state: 'England',
      county: 'Berkshire',
      town: 'Reading',
      javascript: ''
    }, location !== undefined && location.includes('Road')
      ? { road: 'Forbury Road' }
      : {}),
    device: { ismobile: true }
  })
});
const FREE_KEY = answers(FREE_LOCATION);
const PAID_KEY = answers(FREE_LOCATION.concat(['State', 'County', 'Town', 'Road']));
// A list with no products, which says nothing about the key.
const UNKNOWN_LIST = answers(undefined);

// The link to contact us, tagged with the example's file.
const contactUs = (file) => 'https://51degrees.com/contact-us' +
  '?utm_source=code&utm_medium=example&utm_campaign=51degrees-node' +
  `&utm_content=examples-${file.toLowerCase()}&utm_term=paid-properties`;

// The text every note starts with.
const NOTE_START = 'The Resource Key in use does not include ';

// The note about Road, up to the link, for the console examples that show
// only Road from a paid key.
const ROAD_NOTE = 'The Resource Key in use does not include Road, which ' +
  'needs a paid Resource Key. If yours is paid, add it on the ' +
  'configuration page. If it is free, contact us about a paid one at';

// The note for the web example, which shows State, County, Town and Road.
const WEB_PAID_NOTE = 'The Resource Key in use does not include State, ' +
  'County, Town, and Road, which need a paid Resource Key. If yours is ' +
  'paid, add them on the configuration page. If it is free, contact us ' +
  'about a paid one at';

const CONSOLE_EXAMPLES = [
  'gettingStarted.js',
  'combiningServices.js',
  'configureFromFile.js'
];

// Checks the example ended normally and logged no error.
const expectEndedNormally = (result) => {
  // What the example printed is shown when it did not end normally.
  expect({
    status: result.status,
    signal: result.signal,
    printed: result.status === 0 ? '' : printed(result)
  }).toEqual({ status: 0, signal: null, printed: '' });
  expect(result.stderr.split(/\r?\n/)
    .filter((line) => /error|^\s+at\s/i.test(line))).toEqual([]);
  expect(result.stdout.split(/\r?\n/)).toContain('Find out more:');
};

// The lines of the note the example printed.
const noteLines = (result) => result.stdout.split(/\r?\n/)
  .filter((line) => line.startsWith(NOTE_START));

// A pipeline as the helper reads it, with the list given.
const pipelineWith = (products) =>
  ({ flowElements: { cloud: { flowElementProperties: products } } });

test('note: names Road when the list leaves it out', () => {
  const missing = ExampleUtils.getMissingPaidProperties(
    pipelineWith({ location: { country: {}, town: {} } }), 'location',
    ['Road']);
  expect(ExampleUtils.getPaidKeyNote(missing, 'LINK'))
    .toBe(`${ROAD_NOTE} LINK`);
});

test('note: finds nothing when the list could not be read', () => {
  expect(ExampleUtils.getMissingPaidProperties(
    pipelineWith({}), 'location', ['Road'])).toEqual([]);
});

test('note: describes a value, the reason for none, or a missing property',
  () => {
    expect(ExampleUtils.describeValue(
      { road: { hasValue: true, value: 'High Street' } }, 'road'))
      .toBe('High Street');
    expect(ExampleUtils.describeValue(
      { road: { hasValue: false, noValueMessage: 'No match' } }, 'road'))
      .toBe('No match');
    expect(ExampleUtils.describeValue({}, 'road')).toBe('Unknown');
    expect(ExampleUtils.describeValue(undefined, 'road')).toBe('Unknown');
  });

test.each(CONSOLE_EXAMPLES)('console: %s names Road for a key without it',
  async (file) => {
    const result = await runAgainstStandIn(EXAMPLES, file, FREE_KEY);
    expectEndedNormally(result);
    expect(noteLines(result)).toEqual([`${ROAD_NOTE} ${contactUs(file)}`]);
  }, TIMEOUT_MS + JEST_MARGIN_MS);

test.each(CONSOLE_EXAMPLES)('console: %s says nothing about paid properties for a ' +
  'key with Road', async (file) => {
  const result = await runAgainstStandIn(EXAMPLES, file, PAID_KEY);
  expectEndedNormally(result);
  expect(noteLines(result)).toEqual([]);
}, TIMEOUT_MS + JEST_MARGIN_MS);

test.each(CONSOLE_EXAMPLES)('console: %s says nothing about paid properties when ' +
  'the list is not known', async (file) => {
  const result = await runAgainstStandIn(EXAMPLES, file, UNKNOWN_LIST);
  expect(result.signal).toBeNull();
  expect(printed(result)).not.toContain(NOTE_START);
  expect(printed(result)).not.toContain('utm_term=paid-properties');
}, TIMEOUT_MS + JEST_MARGIN_MS);

// A port no other process is listening on.
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

// How long to wait between tries while the example starts listening.
const RETRY_MS = 100;

// Fetches the page from the address given, trying again while the
// example has not started listening, which it does after saying so.
const get = (url, triesLeft = 50) => new Promise((resolve, reject) => {
  http.get(url, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, body }));
  }).on('error', (error) => {
    if (error.code === 'ECONNREFUSED' && triesLeft > 1) {
      setTimeout(() => get(url, triesLeft - 1).then(resolve, reject),
        RETRY_MS);
    } else {
      reject(error);
    }
  });
});

// Starts the example against the stand-in, fetches its page and stops
// both.
const fetchPage = async (keyAnswers) => {
  const standIn = await startStandIn(keyAnswers);
  const port = await freePort();
  const env = {};
  for (const [name, value] of Object.entries(process.env)) {
    const upper = name.toUpperCase();
    if (!upper.includes('RESOURCE_KEY') && !upper.includes('LICENSE_KEY') &&
      upper !== 'JEST_WORKER_ID') {
      env[name] = value;
    }
  }
  env._51DEGREES_RESOURCE_KEY = 'stand-in-key';
  env._51DEGREES_CLOUD_ENDPOINT = standIn.endpoint;
  env._51DEGREES_EXAMPLE_HTTP_PORTS = String(port);
  const child = childProcess.spawn(process.execPath, ['webIntegration.js'],
    { cwd: EXAMPLES_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  try {
    await new Promise((resolve, reject) => {
      let output = '';
      child.stdout.on('data', (chunk) => {
        output += chunk;
        if (output.includes('Server listening on port')) {
          resolve();
        }
      });
      child.once('error', reject);
      child.once('exit', (code) =>
        reject(new Error('the example stopped with code ' + code)));
    });
    return await get(`http://127.0.0.1:${port}/`);
  } catch (error) {
    // What the example printed explains why the page did not come back.
    error.message += `\n${stderr}`;
    throw error;
  } finally {
    child.kill();
    await new Promise((resolve) => standIn.server.close(resolve));
  }
};

const link = contactUs('webIntegration.js');

test('web: names the paid properties for a key without them', async () => {
  const page = await fetchPage(FREE_KEY);
  expect(page.status).toBe(200);
  expect(page.body).toContain(WEB_PAID_NOTE);
  expect(page.body).toContain(`<a href="${link}">${link}</a>`);
}, TIMEOUT_MS);

test('web: says nothing about paid properties for a key with them', async () => {
  const page = await fetchPage(PAID_KEY);
  expect(page.status).toBe(200);
  expect(page.body).not.toContain(NOTE_START);
}, TIMEOUT_MS);

test('web: says nothing about paid properties when the list is not known',
  async () => {
    const page = await fetchPage(UNKNOWN_LIST);
    expect(page.body).not.toContain(NOTE_START);
  }, TIMEOUT_MS);
