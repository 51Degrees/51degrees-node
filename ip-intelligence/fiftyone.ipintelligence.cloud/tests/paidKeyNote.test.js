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

// Runs the cloud examples that show paid properties against a stand-in for
// the cloud service on this machine. For a free key, whose list of
// accessible properties has Country alone, with IsMobile for the examples
// that also detect the device, each example must end normally and name the
// paid properties the key does not include, with a link to contact us
// tagged with the example's own file. For a key with them, and when the
// list could not be read, it must say nothing about paid properties. No
// real key and no network are used.

const path = require('path');
const request = require('supertest');

// The stand-in and the way to run an example against it belong to the
// Device Detection cloud tests, and are shared with these.
const {
  JEST_MARGIN_MS,
  TIMEOUT_MS,
  fixture,
  printed,
  runAgainstStandIn,
  startStandIn
} = require(path.join(__dirname, '..', '..', '..', 'device-detection',
  'fiftyone.devicedetection.cloud', 'tests', 'hardwareLookupStandIn.js'));

// The stand-in runs an example from a folder given relative to the Device
// Detection cloud examples.
const STAND_IN_EXAMPLES = path.join(__dirname, '..', '..', '..',
  'device-detection', 'fiftyone.devicedetection.cloud', 'examples', 'cloud');
const EXAMPLES = path.join(__dirname, '..', 'examples', 'cloud');
const UMBRELLA_EXAMPLES = path.join(__dirname, '..', '..',
  'fiftyone.ipintelligence', 'examples');
const folderOf = (full) => path.relative(STAND_IN_EXAMPLES, full);
const ExampleUtils = require(path.join(EXAMPLES, 'exampleUtils.js'));

// The properties of a free key.
const FREE_IP = ['Country'];
const FREE_DEVICE = ['IsMobile'];

// The properties of a key with every one the examples show.
const PAID_IP = FREE_IP.concat(['CountryCode', 'Region', 'State', 'Town',
  'Latitude', 'Longitude', 'RegisteredName', 'RegisteredOwner',
  'RegisteredCountry', 'IpRangeStart', 'IpRangeEnd', 'AccuracyRadiusMin',
  'TimeZoneOffset']);
const PAID_DEVICE = FREE_DEVICE.concat(['PlatformName', 'PlatformVersion',
  'BrowserName', 'BrowserVersion', 'HardwareName', 'HardwareVendor']);

// A product of the list of accessible properties.
const product = (names, Category) => ({
  DataTier: 'CloudV5Basic',
  Properties: names.map((Name) =>
    ({ Name, Type: 'String', Category, DelayExecution: false }))
});

// The list of accessible properties with the properties given, and the
// device properties when the examples detect the device too.
const accessibleProperties = (ip, device) => {
  const products = { ip: product(ip, 'Location') };
  if (device) {
    products.device = product(device, 'Device');
  }
  return JSON.stringify({ Products: products });
};

// The answers of the cloud service for the list of accessible properties
// given. The country is a weighted value, as the service sends it.
const answers = (properties, withDevice) => {
  const ip = { country: [{ rawweighting: 65535, value: 'United Kingdom' }] };
  return {
    accessibleProperties: properties,
    evidenceKeys: fixture('evidencekeys.json'),
    lookup: JSON.stringify(withDevice
      ? { device: { ismobile: true }, ip }
      : { ip })
  };
};
const freeKey = (withDevice) => answers(
  accessibleProperties(FREE_IP, withDevice && FREE_DEVICE), withDevice);
const paidKey = (withDevice) => answers(
  accessibleProperties(PAID_IP, withDevice && PAID_DEVICE), withDevice);
// A list with no products, which says nothing about the key.
const unknownList = (withDevice) => answers('{"Products":{}}', withDevice);

// The link to contact us for a paid Resource Key, tagged with the file
// given, as each example prints it.
const contactUs = (content) =>
  'https://51degrees.com/contact-us?utm_source=code&utm_medium=example' +
  `&utm_campaign=51degrees-node&utm_content=${content}` +
  '&utm_term=paid-properties';

// The content slug of a file in this package's cloud examples folder.
const cloudContent = (file) =>
  `fiftyone.ipintelligence.cloud-examples-cloud-${file}`.toLowerCase();

// The text every note starts with.
const NOTE_START = 'The Resource Key in use does not include ';

// The note for the properties given, up to the link.
const noteText = (names) => NOTE_START + names + ', which need a paid ' +
  'Resource Key. If yours is paid, add them on the configuration page. If ' +
  'it is free, contact us about a paid one at';

const IP_NAMES = 'RegisteredName, RegisteredOwner, RegisteredCountry, ' +
  'IpRangeStart, IpRangeEnd, CountryCode, Town, Latitude, and Longitude';

// Checks the example ended normally and logged no error.
const expectEndedNormally = (result) => {
  // What the example printed is shown when it did not end normally.
  expect({
    status: result.status,
    signal: result.signal,
    printed: result.status === 0 ? '' : printed(result)
  }).toEqual({ status: 0, signal: null, printed: '' });
  expect(result.stderr.split(/\r?\n/)
    .filter((text) => /error|^\s+at\s/i.test(text))).toEqual([]);
  expect(result.stdout.split(/\r?\n/)).toContain('Find out more:');
};

// The lines of the note the example printed.
const noteLines = (result) => result.stdout.split(/\r?\n/)
  .filter((line) => line.startsWith(NOTE_START));

// Each console example, its folder, whether it detects the device too, and
// the note it prints for a free key.
const CONSOLE_EXAMPLES = [
  [folderOf(path.join(EXAMPLES, 'gettingstarted-console')),
    'gettingStarted.js', false,
    `${noteText(IP_NAMES)} ` +
    contactUs(cloudContent('gettingstarted-console-gettingstarted.js'))],
  [folderOf(path.join(EXAMPLES, 'getallproperties-console')),
    'getAllProperties.js', false,
    `${noteText('RegisteredName, Town, Latitude, and Longitude')} ` +
    contactUs(cloudContent('getallproperties-console-getallproperties.js'))],
  [folderOf(path.join(EXAMPLES, 'mixed', 'gettingstarted-console')),
    'gettingStarted.js', true,
    noteText('PlatformName, PlatformVersion, BrowserName, BrowserVersion, ' +
      'HardwareName, HardwareVendor, CountryCode, Region, State, Town, ' +
      'Latitude, Longitude, RegisteredName, RegisteredOwner, ' +
      'RegisteredCountry, IpRangeStart, IpRangeEnd, AccuracyRadiusMin, and ' +
      'TimeZoneOffset') + ' ' +
    contactUs(cloudContent('mixed-gettingstarted-console-gettingstarted.js'))],
  [folderOf(UMBRELLA_EXAMPLES), 'gettingStarted.js', false,
    'The Resource Key in use does not include Town, which needs a paid ' +
    'Resource Key. If yours is paid, add it on the configuration page. If ' +
    'it is free, contact us about a paid one at ' +
    contactUs('fiftyone.ipintelligence-examples-gettingstarted.js')]
];

describe('the paid key note', () => {
  // A pipeline as the helper reads it, with the list given.
  const pipelineWith = (products) =>
    ({ flowElements: { cloud: { flowElementProperties: products } } });

  test('names three or more properties with a comma before and', () => {
    expect(ExampleUtils.getPaidKeyNote(['A', 'B', 'C'], 'LINK')).toBe(
      'The Resource Key in use does not include A, B, and C, which need a ' +
      'paid Resource Key. If yours is paid, add them on the configuration ' +
      'page. If it is free, contact us about a paid one at LINK');
  });

  test('names one property as it', () => {
    expect(ExampleUtils.getPaidKeyNote(['Town'], 'LINK')).toBe(
      'The Resource Key in use does not include Town, which needs a paid ' +
      'Resource Key. If yours is paid, add it on the configuration page. If ' +
      'it is free, contact us about a paid one at LINK');
  });

  test('finds the paid properties the list leaves out', () => {
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({ ip: { country: {}, town: {} } }), 'ip',
      ['Town', 'Latitude'])).toEqual(['Latitude']);
  });

  test('finds nothing when the list could not be read', () => {
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({}), 'ip', ['Town'])).toEqual([]);
    expect(ExampleUtils.getMissingPaidProperties(
      { flowElements: {} }, 'ip', ['Town'])).toEqual([]);
  });
});

describe('cloud console examples', () => {
  test.each(CONSOLE_EXAMPLES)(
    '%s %s names the paid properties a free key does not include',
    async (folder, file, withDevice, note) => {
      const result = await runAgainstStandIn(folder, file,
        freeKey(withDevice));
      expectEndedNormally(result);
      expect(noteLines(result)).toEqual([note]);
    }, TIMEOUT_MS + JEST_MARGIN_MS);

  test.each(CONSOLE_EXAMPLES)(
    '%s %s says nothing about paid properties for a key with them',
    async (folder, file, withDevice) => {
      const result = await runAgainstStandIn(folder, file,
        paidKey(withDevice));
      expectEndedNormally(result);
      expect(noteLines(result)).toEqual([]);
    }, TIMEOUT_MS + JEST_MARGIN_MS);

  test.each(CONSOLE_EXAMPLES)(
    '%s %s says nothing about paid properties when the list is not known',
    async (folder, file, withDevice) => {
      const result = await runAgainstStandIn(folder, file,
        unknownList(withDevice));
      expect(result.signal).toBeNull();
      expect(printed(result)).not.toContain(NOTE_START);
      expect(printed(result)).not.toContain('utm_term=paid-properties');
    }, TIMEOUT_MS + JEST_MARGIN_MS);
});

describe('cloud web examples', () => {
  // The pipeline options of the example's own 51d.json, with the stand-in
  // key and without sharing usage, which would leave this machine.
  const options = (withDevice) => {
    const elements = [{
      elementName: 'fiftyone.pipeline.cloudrequestengine/cloudRequestEngine',
      elementParameters: { resourceKey: 'stand-in-key' }
    }];
    if (withDevice) {
      elements.push({
        elementName: 'fiftyone.devicedetection.cloud/deviceDetectionCloud'
      });
    }
    elements.push({
      elementName: 'fiftyone.ipintelligence.cloud/ipIntelligenceCloud'
    });
    return { PipelineOptions: { Elements: elements } };
  };

  // Each page, whether it detects the device too, and the properties its
  // note names for a free key.
  const PAGES = [
    ['gettingstarted-web', false, IP_NAMES],
    ['mixed/gettingstarted-web', true,
      'PlatformName, PlatformVersion, BrowserName, BrowserVersion, ' +
      IP_NAMES]
  ];

  // Starts the stand-in, gives the page a pipeline for it and fetches the
  // page. The pipeline reads the cloud service's address when it is built.
  const fetchPage = async (folder, withDevice, keyAnswers) => {
    const standIn = await startStandIn(keyAnswers);
    const saved = process.env._51DEGREES_CLOUD_ENDPOINT;
    process.env._51DEGREES_CLOUD_ENDPOINT = standIn.endpoint;
    try {
      const example = require(path.join(
        EXAMPLES, folder, 'gettingStarted.js'));
      example.setPipeline(options(withDevice));
      const response = await request(example.server)
        .get('/?client-ip=8.8.8.8')
        .set('User-Agent', 'abc');
      expect(response.statusCode).toBe(200);
      return response.text;
    } finally {
      if (saved === undefined) {
        delete process.env._51DEGREES_CLOUD_ENDPOINT;
      } else {
        process.env._51DEGREES_CLOUD_ENDPOINT = saved;
      }
      await new Promise((resolve) => standIn.server.close(resolve));
    }
  };

  test.each(PAGES)('%s names the paid properties a free key does not ' +
    'include', async (folder, withDevice, names) => {
    const page = await fetchPage(folder, withDevice, freeKey(withDevice));
    const link = contactUs(cloudContent(
      `${folder.replace('/', '-')}-gettingstarted.js`)).replace(/&/g, '&amp;');
    expect(page).toContain(noteText(names));
    expect(page).toContain(`<a href="${link}">${link}</a>`);
  }, TIMEOUT_MS);

  test.each(PAGES)('%s says nothing about paid properties for a key with ' +
    'them', async (folder, withDevice) => {
    const page = await fetchPage(folder, withDevice, paidKey(withDevice));
    expect(page).not.toContain(NOTE_START);
  }, TIMEOUT_MS);

  test.each(PAGES)('%s says nothing about paid properties when the list is ' +
    'not known', async (folder, withDevice) => {
    const page = await fetchPage(folder, withDevice, unknownList(withDevice));
    expect(page).not.toContain(NOTE_START);
  }, TIMEOUT_MS);
});
