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
// location properties but not the paid ones, each example must print the
// paid key note: that a Resource Key's properties cannot be changed after it
// is created, so a new Resource Key must be created, with a link to the
// configuration page and, because several of the properties are only in the
// Pro and Bespoke Resource Keys, a link to contact us, both tagged with the
// example's own file. For a key with the paid properties, and when the list
// could not be read, it must say nothing about paid properties. No real key
// and no network are used.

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

// Location properties a free Resource Key includes, per the property
// metadata's Cloud V5 Basic product. State, County, Town and Road need a
// paid key.
const FREE_LOCATION = ['Country', 'JavaScript'];

// The answers of the cloud service for a key with the location properties
// given, with the device's IsMobile for the example that detects the
// device too.
const answers = (location, tier) => ({
  accessibleProperties: location === undefined
    ? '{"Products":{}}'
    : JSON.stringify({
      Products: {
        location: {
          DataTier: tier,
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
const FREE_KEY = answers(FREE_LOCATION, 'CloudV5Basic');
const PAID_KEY = answers(
  FREE_LOCATION.concat(['State', 'County', 'Town', 'Road']), 'CloudV5Bespoke');
// A key with the free properties and Town, which is in every paid Resource
// Key. It lacks State, County and Road, which are only in the Pro and Bespoke
// Resource Keys.
const TOWN_ONLY_KEY = answers(
  FREE_LOCATION.concat(['Town']), 'CloudV5Essentials');
// A key with every property the web example shows except Town, so a missing
// Town needs no Pro or Bespoke Resource Key.
const TOWN_MISSING_KEY = answers(
  FREE_LOCATION.concat(['State', 'County', 'Road']), 'CloudV5Pro');
// A list with no products, which says nothing about the key.
const UNKNOWN_LIST = answers(undefined);

// The link to contact us, tagged with the example's file.
const contactUs = (file) => 'https://51degrees.com/contact-us' +
  '?utm_source=code&utm_medium=example&utm_campaign=51degrees-node' +
  `&utm_content=examples-${file.toLowerCase()}&utm_term=paid-properties`;

// The link to the configuration page, where a new Resource Key is created,
// tagged with the example's file.
const configureUs = (file) => 'https://51degrees.com/configure/' +
  '?utm_source=code&utm_medium=example&utm_campaign=51degrees-node' +
  `&utm_content=examples-${file.toLowerCase()}&utm_term=paid-resource-key`;

// The two lines of the note. The create line says a Resource Key's
// properties cannot be changed after it is created, so a new one must be
// created; the contact line says several of the properties are only in the
// Pro and Bespoke Resource Keys. Each line ends with the link that follows
// it.
const CREATE_NOTE = 'Some of these properties are not in your Resource Key, ' +
  'and a Resource Key\'s properties cannot be changed after it is created. ' +
  'Create a new Resource Key that includes the ones you need at';
const CONTACT_NOTE = 'Several of them are only in the Pro and Bespoke ' +
  'Resource Keys, so contact us about one at';

// The two lines when every property missing is in every paid Resource Key,
// so no Pro or Bespoke Resource Key is named.
const CREATE_NOTE_ANY = 'Some of these properties need a paid Resource Key. ' +
  'A Resource Key\'s properties are chosen when it is created and cannot be ' +
  'changed, so create a new Resource Key that includes them at';
const CONTACT_NOTE_ANY = 'A paid Resource Key needs a paid License Key. If ' +
  'you do not have one, contact us at';

// The create line the example printed, with its link.
const createLine = (file) => `${CREATE_NOTE} ${configureUs(file)}`;
// The contact line the example printed, with its link.
const contactLine = (file) => `${CONTACT_NOTE} ${contactUs(file)}`;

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

// A pipeline as the helper reads it, with the list given.
const pipelineWith = (products) =>
  ({ flowElements: { cloud: { flowElementProperties: products } } });

test('note: gives the create line with the configuration page and the ' +
  'contact line with contact us', () => {
  const missing = ExampleUtils.getMissingPaidProperties(
    pipelineWith({ location: { country: {}, town: {} } }), 'location',
    ['Road']);
  expect(ExampleUtils.getPaidKeyNote(missing, 'CFG', 'LINK'))
    .toBe(`${CREATE_NOTE} CFG\n${CONTACT_NOTE} LINK`);
});

test('note: notes a paid property a shorter fixed list would have left out, ' +
  'and holds back the free Country', () => {
  // The key includes nothing for the product, so Country (free) and Road,
  // which needs a paid key, are both missing. Only the paid Road is noted. A
  // fixed list that counted Country as paid would have noted it too, so this
  // guards that mistake.
  expect(ExampleUtils.getMissingPaidProperties(
    pipelineWith({ location: {} }), 'location', ['Country', 'Road']))
    .toEqual(['Road']);
});

test('note: does not note a missing free property', () => {
  // Country is free, so a key that leaves it out needs no paid Resource Key
  // and the note stays empty.
  const missing = ExampleUtils.getMissingPaidProperties(
    pipelineWith({ location: {} }), 'location', ['Country']);
  expect(missing).toEqual([]);
  expect(ExampleUtils.getPaidKeyNote(missing, 'CFG', 'LINK')).toBe('');
});

test('note: names no Pro or Bespoke Resource Key when every property ' +
  'missing is in every paid one', () => {
  expect(ExampleUtils.getPaidKeyNote(['Town'], 'CFG', 'LINK', false))
    .toBe(`${CREATE_NOTE_ANY} CFG\n${CONTACT_NOTE_ANY} LINK`);
  expect(ExampleUtils.getPaidKeyNoteText(false))
    .toEqual({ create: CREATE_NOTE_ANY, contact: CONTACT_NOTE_ANY });
  expect(ExampleUtils.getPaidKeyNoteText())
    .toEqual({ create: CREATE_NOTE, contact: CONTACT_NOTE });
});

test('note: names the Pro and Bespoke Resource Keys only when a property ' +
  'only they have is missing', () => {
  // Town is in every paid Resource Key. Road, State and County are only in
  // the Pro and Bespoke ones.
  expect(ExampleUtils.needsProKey(['Town'])).toBe(false);
  expect(ExampleUtils.needsProKey(['Town', 'Road'])).toBe(true);
  expect(ExampleUtils.needsProKey(['county'])).toBe(true);
  expect(ExampleUtils.needsProKey(['State'])).toBe(true);
  expect(ExampleUtils.needsProKey([])).toBe(false);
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

test.each(CONSOLE_EXAMPLES)('console: %s prints the paid key note for a key ' +
  'without the paid properties', async (file) => {
  const result = await runAgainstStandIn(EXAMPLES, file, FREE_KEY);
  expectEndedNormally(result);
  const output = result.stdout;
  expect(output.split(createLine(file)).length - 1).toBe(1);
  expect(output).toContain(createLine(file));
  expect(output).toContain(contactLine(file));
  // The note never tells the reader to add properties to the key in use.
  expect(output).not.toContain('If yours is paid');
}, TIMEOUT_MS + JEST_MARGIN_MS);

test.each(CONSOLE_EXAMPLES)('console: %s says nothing about paid properties ' +
  'for a key with them', async (file) => {
  const result = await runAgainstStandIn(EXAMPLES, file, PAID_KEY);
  expectEndedNormally(result);
  expect(result.stdout).not.toContain(CREATE_NOTE);
}, TIMEOUT_MS + JEST_MARGIN_MS);

test.each(CONSOLE_EXAMPLES)('console: %s says nothing about paid properties ' +
  'when the list is not known', async (file) => {
  const result = await runAgainstStandIn(EXAMPLES, file, UNKNOWN_LIST);
  expect(result.signal).toBeNull();
  expect(printed(result)).not.toContain(CREATE_NOTE);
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

test('web: prints the paid key note for a key without the paid properties',
  async () => {
    const page = await fetchPage(FREE_KEY);
    expect(page.status).toBe(200);
    const configure = configureUs('webIntegration.js');
    const contact = contactUs('webIntegration.js');
    expect(page.body).toContain(CREATE_NOTE);
    expect(page.body).toContain(`<a href="${configure}">${configure}</a>`);
    expect(page.body).toContain(CONTACT_NOTE);
    expect(page.body).toContain(`<a href="${contact}">${contact}</a>`);
    expect(page.body).not.toContain('If yours is paid');
  }, TIMEOUT_MS);

test('web: says nothing about paid properties for a key with them', async () => {
  const page = await fetchPage(PAID_KEY);
  expect(page.status).toBe(200);
  expect(page.body).not.toContain(CREATE_NOTE);
}, TIMEOUT_MS);

test('web: says nothing about paid properties when the list is not known',
  async () => {
    const page = await fetchPage(UNKNOWN_LIST);
    expect(page.body).not.toContain(CREATE_NOTE);
  }, TIMEOUT_MS);

test('web: names no Pro or Bespoke Resource Key when only Town is missing',
  async () => {
    const page = await fetchPage(TOWN_MISSING_KEY);
    expect(page.status).toBe(200);
    expect(page.body).toContain(CREATE_NOTE_ANY);
    expect(page.body).toContain(CONTACT_NOTE_ANY);
    expect(page.body).not.toContain(CONTACT_NOTE);
  }, TIMEOUT_MS);

test('web: still names the Pro and Bespoke Resource Keys when Town is the ' +
  'only property the key has', async () => {
  const page = await fetchPage(TOWN_ONLY_KEY);
  expect(page.status).toBe(200);
  expect(page.body).toContain(CREATE_NOTE);
  expect(page.body).toContain(CONTACT_NOTE);
}, TIMEOUT_MS);
