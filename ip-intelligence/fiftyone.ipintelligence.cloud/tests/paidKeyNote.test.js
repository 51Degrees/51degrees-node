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
// that also detect the device, each example must end normally and print the
// paid key note: that a Resource Key's properties cannot be changed after it
// is created, so a new Resource Key must be created, with a link to the
// configuration page and, because several of the properties are only in the
// Pro and Bespoke Resource Keys, a link to contact us, both tagged with the
// example's own file. For a key with the paid properties, and when the list
// could not be read, it must say nothing about paid properties. No real key
// and no network are used.

const path = require('path');
const vm = require('vm');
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

// A product of the list of accessible properties, at the tier given: a free
// key is Cloud V5 Basic, a key with the paid properties Cloud V5 Bespoke.
const product = (names, Category, tier) => ({
  DataTier: tier,
  Properties: names.map((Name) =>
    ({ Name, Type: 'String', Category, DelayExecution: false }))
});

// The list of accessible properties with the properties given, at the tier
// given, and the device properties when the examples detect the device too.
const accessibleProperties = (ip, device, tier) => {
  const products = { ip: product(ip, 'Location', tier) };
  if (device) {
    products.device = product(device, 'Device', tier);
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
  accessibleProperties(FREE_IP, withDevice && FREE_DEVICE, 'CloudV5Basic'),
  withDevice);
const paidKey = (withDevice) => answers(
  accessibleProperties(PAID_IP, withDevice && PAID_DEVICE, 'CloudV5Bespoke'),
  withDevice);
// A key with every IP Intelligence property but only the free device
// properties. The device properties it lacks are in every paid Resource Key.
const ipPaidKey = (withDevice) => answers(
  accessibleProperties(PAID_IP, withDevice && FREE_DEVICE, 'CloudV5Pro'),
  withDevice);
// A key with every property the examples show except Town, which is in every
// paid Resource Key, so a missing Town needs no Pro or Bespoke Resource Key.
const townMissingKey = (withDevice) => answers(
  accessibleProperties(PAID_IP.filter((name) => name !== 'Town'),
    withDevice && PAID_DEVICE, 'CloudV5Pro'),
  withDevice);
// A list with no products, which says nothing about the key.
const unknownList = (withDevice) => answers('{"Products":{}}', withDevice);

// The link to contact us for a paid Resource Key, tagged with the file
// given, as each example prints it.
const contactUs = (content) =>
  'https://51degrees.com/contact-us?utm_source=code&utm_medium=example' +
  `&utm_campaign=51degrees-node&utm_content=${content}` +
  '&utm_term=paid-properties';

// The link to the configuration page, where a new Resource Key is created,
// tagged with the file given, as each example prints it.
const configureUs = (content) =>
  'https://51degrees.com/configure/?utm_source=code&utm_medium=example' +
  `&utm_campaign=51degrees-node&utm_content=${content}` +
  '&utm_term=paid-resource-key';

// The content slug of a file in this package's cloud examples folder.
const cloudContent = (file) =>
  `fiftyone.ipintelligence.cloud-examples-cloud-${file}`.toLowerCase();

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

// The create line the example printed, with its link. proOnly is whether
// the note names the Pro and Bespoke Resource Keys.
const createLine = (content, proOnly = true) =>
  `${proOnly ? CREATE_NOTE : CREATE_NOTE_ANY} ${configureUs(content)}`;
// The contact line the example printed, with its link.
const contactLine = (content, proOnly = true) =>
  `${proOnly ? CONTACT_NOTE : CONTACT_NOTE_ANY} ${contactUs(content)}`;

// Each console example, its folder, whether it detects the device too, the
// content slug its links are tagged with, and whether a free key's note names
// the Pro and Bespoke Resource Keys. The umbrella example checks only Town,
// which is in every paid Resource Key.
const CONSOLE_EXAMPLES = [
  [folderOf(path.join(EXAMPLES, 'gettingstarted-console')),
    'gettingStarted.js', false,
    cloudContent('gettingstarted-console-gettingstarted.js'), true],
  [folderOf(path.join(EXAMPLES, 'getallproperties-console')),
    'getAllProperties.js', false,
    cloudContent('getallproperties-console-getallproperties.js'), true],
  [folderOf(path.join(EXAMPLES, 'mixed', 'gettingstarted-console')),
    'gettingStarted.js', true,
    cloudContent('mixed-gettingstarted-console-gettingstarted.js'), true],
  [folderOf(UMBRELLA_EXAMPLES), 'gettingStarted.js', false,
    'fiftyone.ipintelligence-examples-gettingstarted.js', false]
];

describe('the paid key note', () => {
  // A pipeline as the helper reads it, with the list given.
  const pipelineWith = (products) =>
    ({ flowElements: { cloud: { flowElementProperties: products } } });

  test('gives the create line with the configuration page and the contact ' +
    'line with contact us', () => {
    expect(ExampleUtils.getPaidKeyNote(['RegisteredName'], 'CFG', 'LINK'))
      .toBe(`${CREATE_NOTE} CFG\n${CONTACT_NOTE} LINK`);
  });

  test('names no Pro or Bespoke Resource Key when every property missing ' +
    'is in every paid one', () => {
    expect(ExampleUtils.getPaidKeyNote(['Town'], 'CFG', 'LINK', false))
      .toBe(`${CREATE_NOTE_ANY} CFG\n${CONTACT_NOTE_ANY} LINK`);
    expect(ExampleUtils.getPaidKeyNoteText(false))
      .toEqual({ create: CREATE_NOTE_ANY, contact: CONTACT_NOTE_ANY });
    expect(ExampleUtils.getPaidKeyNoteText())
      .toEqual({ create: CREATE_NOTE, contact: CONTACT_NOTE });
  });

  test('names the Pro and Bespoke Resource Keys only when a property only ' +
    'they have is missing', () => {
    // Town is in every paid Resource Key, so it alone needs no Pro or Bespoke
    // one. RegisteredName and CountryCode are only in those keys.
    expect(ExampleUtils.needsProKey(['Town'])).toBe(false);
    expect(ExampleUtils.needsProKey(['Town', 'Latitude'])).toBe(false);
    expect(ExampleUtils.needsProKey(['Town', 'RegisteredName'])).toBe(true);
    expect(ExampleUtils.needsProKey(['countrycode'])).toBe(true);
    expect(ExampleUtils.needsProKey([])).toBe(false);
  });

  test('is empty when nothing is missing', () => {
    expect(ExampleUtils.getPaidKeyNote([], 'CFG', 'LINK')).toBe('');
  });

  test('finds the paid properties the key leaves out', () => {
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({ ip: { country: {}, town: {} } }), 'ip',
      ['Town', 'Latitude'])).toEqual(['Latitude']);
  });

  test('notes a paid property a shorter fixed list would have left out, and ' +
    'holds back the free Country', () => {
    // The key includes nothing for the product, so Country (free) and
    // RegisteredName, which is only in the Pro and Bespoke Resource Keys, are
    // both missing. Only the paid RegisteredName is noted. A fixed list that
    // counted Country as paid would have noted it too, so this guards that
    // mistake.
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({ ip: {} }), 'ip', ['Country', 'RegisteredName']))
      .toEqual(['RegisteredName']);
  });

  test('does not note a missing free property', () => {
    // Country is free, so a key that leaves it out needs no paid Resource Key
    // and the note stays empty.
    const missing = ExampleUtils.getMissingPaidProperties(
      pipelineWith({ ip: {} }), 'ip', ['Country']);
    expect(missing).toEqual([]);
    expect(ExampleUtils.getPaidKeyNote(missing, 'CFG', 'LINK')).toBe('');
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
    '%s %s prints the paid key note for a free key',
    async (folder, file, withDevice, content, proOnly) => {
      const result = await runAgainstStandIn(folder, file,
        freeKey(withDevice));
      expectEndedNormally(result);
      const output = result.stdout;
      expect(output.split(createLine(content, proOnly)).length - 1).toBe(1);
      expect(output).toContain(createLine(content, proOnly));
      expect(output).toContain(contactLine(content, proOnly));
      // The note never tells the reader to add properties to the key in use.
      expect(output).not.toContain('If yours is paid');
    }, TIMEOUT_MS + JEST_MARGIN_MS);

  test.each(CONSOLE_EXAMPLES)(
    '%s %s says nothing about paid properties for a key with them',
    async (folder, file, withDevice) => {
      const result = await runAgainstStandIn(folder, file,
        paidKey(withDevice));
      expectEndedNormally(result);
      expect(result.stdout).not.toContain(CREATE_NOTE);
      expect(result.stdout).not.toContain(CREATE_NOTE_ANY);
    }, TIMEOUT_MS + JEST_MARGIN_MS);

  test.each(CONSOLE_EXAMPLES)(
    '%s %s says nothing about paid properties when the list is not known',
    async (folder, file, withDevice) => {
      const result = await runAgainstStandIn(folder, file,
        unknownList(withDevice));
      expect(result.signal).toBeNull();
      expect(printed(result)).not.toContain(CREATE_NOTE);
      expect(printed(result)).not.toContain('utm_term=paid-properties');
    }, TIMEOUT_MS + JEST_MARGIN_MS);
});

describe('a key that only lacks Town', () => {
  test.each(CONSOLE_EXAMPLES.slice(0, 3))(
    '%s %s names no Pro or Bespoke Resource Key',
    async (folder, file, withDevice, content) => {
      const result = await runAgainstStandIn(folder, file,
        townMissingKey(withDevice));
      expectEndedNormally(result);
      expect(result.stdout).toContain(createLine(content, false));
      expect(result.stdout).toContain(contactLine(content, false));
      expect(result.stdout).not.toContain(CONTACT_NOTE);
    }, TIMEOUT_MS + JEST_MARGIN_MS);
});

describe('the mixed console example', () => {
  const [folder, file, , content] = CONSOLE_EXAMPLES[2];

  test('names no Pro or Bespoke Resource Key when only device properties ' +
    'are missing', async () => {
    const result = await runAgainstStandIn(folder, file, ipPaidKey(true));
    expectEndedNormally(result);
    expect(result.stdout).toContain(createLine(content, false));
    expect(result.stdout).toContain(contactLine(content, false));
    expect(result.stdout).not.toContain(CONTACT_NOTE);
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

  // Each page and whether it detects the device too.
  const PAGES = [
    ['gettingstarted-web', false],
    ['mixed/gettingstarted-web', true]
  ];

  // Pug escapes an ampersand to &amp;, and leaves an apostrophe as it is.
  const escaped = (text) => text.replace(/&/g, '&amp;');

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

  test.each(PAGES)('%s prints the paid key note for a free key',
    async (folder, withDevice) => {
      const page = await fetchPage(folder, withDevice, freeKey(withDevice));
      const content = cloudContent(
        `${folder.replace('/', '-')}-gettingstarted.js`);
      const configure = escaped(configureUs(content));
      const contact = escaped(contactUs(content));
      expect(page).toContain(escaped(CREATE_NOTE));
      expect(page).toContain(`<a href="${configure}">${configure}</a>`);
      expect(page).toContain(escaped(CONTACT_NOTE));
      expect(page).toContain(`<a href="${contact}">${contact}</a>`);
      expect(page).not.toContain('If yours is paid');
    }, TIMEOUT_MS);

  // The code the page gives the browser to start its map.
  const mapScript = (page) => {
    const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((match) => match[1])
      .filter((script) => script.includes('initLocationMap'));
    expect(scripts.length).toBe(1);
    return scripts[0];
  };

  // What the page's code gives its map.
  const mapOf = (page) => {
    const given = [];
    const window = {};
    vm.runInNewContext(mapScript(page), {
      window,
      fodExamples: {
        bindDeviceCallback: () => {},
        initLocationMap: (map) => given.push({ ...map })
      }
    });
    window.onload();
    expect(given.length).toBe(1);
    return given[0];
  };

  test.each(PAGES)('%s gives its map no location for a free key',
    async (folder, withDevice) => {
      const page = await fetchPage(folder, withDevice, freeKey(withDevice));
      expect(mapOf(page)).toEqual(
        { areasWkt: '', latitude: '', longitude: '' });
    }, TIMEOUT_MS);

  test.each(PAGES)('%s gives its map the location for a key with it',
    async (folder, withDevice) => {
      const key = paidKey(withDevice);
      const lookup = JSON.parse(key.lookup);
      lookup.ip.latitude = [{ rawweighting: 65535, value: 51.45 }];
      lookup.ip.longitude = [{ rawweighting: 65535, value: -0.97 }];
      const map = mapOf(await fetchPage(folder, withDevice,
        { ...key, lookup: JSON.stringify(lookup) }));
      expect(map.latitude).toContain('51.45');
      expect(map.longitude).toContain('-0.97');
    }, TIMEOUT_MS);

  test.each(PAGES)('%s says nothing about paid properties for a key with ' +
    'them', async (folder, withDevice) => {
    const page = await fetchPage(folder, withDevice, paidKey(withDevice));
    expect(page).not.toContain(escaped(CREATE_NOTE));
    expect(page).not.toContain(escaped(CREATE_NOTE_ANY));
  }, TIMEOUT_MS);

  test('mixed/gettingstarted-web names no Pro or Bespoke Resource Key when ' +
    'only device properties are missing', async () => {
    const page = await fetchPage('mixed/gettingstarted-web', true,
      ipPaidKey(true));
    expect(page).toContain(escaped(CREATE_NOTE_ANY));
    expect(page).toContain(escaped(CONTACT_NOTE_ANY));
    expect(page).not.toContain(escaped(CONTACT_NOTE));
  }, TIMEOUT_MS);

  test.each(PAGES)('%s names no Pro or Bespoke Resource Key when only Town ' +
    'is missing', async (folder, withDevice) => {
    const page = await fetchPage(folder, withDevice,
      townMissingKey(withDevice));
    expect(page).toContain(escaped(CREATE_NOTE_ANY));
    expect(page).toContain(escaped(CONTACT_NOTE_ANY));
    expect(page).not.toContain(escaped(CONTACT_NOTE));
  }, TIMEOUT_MS);

  test.each(PAGES)('%s says nothing about paid properties when the list is ' +
    'not known', async (folder, withDevice) => {
    const page = await fetchPage(folder, withDevice, unknownList(withDevice));
    expect(page).not.toContain(escaped(CREATE_NOTE));
  }, TIMEOUT_MS);
});
