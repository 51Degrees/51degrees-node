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
// accessible properties has IsMobile alone, each example must end normally
// and print the paid key note: that a Resource Key's properties cannot be
// changed after it is created, so a new Resource Key must be created, with a
// link to the configuration page and a link to contact us about a paid
// Resource Key, both tagged with the example's own file. For a key with the
// paid properties, and when the list could not be read, it must say nothing
// about paid properties. No real key and no network are used.

const path = require('path');
const request = require('supertest');

const {
  JEST_MARGIN_MS,
  TIMEOUT_MS,
  fixture,
  printed,
  runAgainstStandIn,
  startStandIn
} = require(path.join(__dirname, 'hardwareLookupStandIn.js'));

const EXAMPLES = path.join(__dirname, '..', 'examples', 'cloud');
const ExampleUtils = require(path.join(EXAMPLES, 'exampleUtils.js'));

// Every device property the examples show, as a paid key returns them.
const PAID_KEY_PROPERTIES = ['IsMobile', 'HardwareVendor', 'HardwareName',
  'PlatformVendor', 'PlatformName', 'PlatformVersion', 'BrowserVendor',
  'BrowserName', 'BrowserVersion'];

// A list of accessible properties with the device properties given.
const accessibleProperties = (names) => JSON.stringify({
  Products: {
    device: {
      DataTier: 'CloudV5Bespoke',
      Properties: names.map((Name) => ({
        Name, Type: 'String', Category: 'Device', DelayExecution: false
      }))
    }
  }
});

// The answers of the cloud service for the list of accessible properties
// given.
const answers = (properties) => ({
  accessibleProperties: properties,
  evidenceKeys: fixture('evidencekeys.json'),
  lookup: '{"device":{"ismobile":true}}'
});
const FREE_KEY = answers(fixture('accessibleproperties-no-hardware.json'));
const PAID_KEY = answers(accessibleProperties(PAID_KEY_PROPERTIES));
// A list with no products, which says nothing about the key.
const UNKNOWN_LIST = answers('{"Products":{}}');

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
  `fiftyone.devicedetection.cloud-examples-cloud-${file}`.toLowerCase();

// The two lines of the note. The create line says a Resource Key's
// properties cannot be changed after it is created, so a new one must be
// created; the contact line says a paid Resource Key needs a paid License
// Key. Each line ends with the link that follows it.
const CREATE_NOTE = 'Some of these properties need a paid Resource Key. A ' +
  'Resource Key\'s properties are chosen when it is created and cannot be ' +
  'changed, so create a new Resource Key that includes them at';
const CONTACT_NOTE = 'A paid Resource Key needs a paid License Key. If you ' +
  'do not have one, contact us at';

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

// The create line the example printed, with its link.
const createLine = (content) => `${CREATE_NOTE} ${configureUs(content)}`;
// The contact line the example printed, with its link.
const contactLine = (content) => `${CONTACT_NOTE} ${contactUs(content)}`;

// Each console example, the folder relative to the cloud examples, and the
// content slug its links are tagged with.
const CONSOLE_EXAMPLES = [
  ['gettingstarted-console', 'gettingStarted.js',
    cloudContent('gettingstarted-console-gettingstarted.js')],
  ['configurator-console', 'configurator.js',
    cloudContent('configurator-console-configurator.js')],
  [path.join('..', '..', '..', 'fiftyone.devicedetection', 'examples'),
    'gettingStarted.js', 'fiftyone.devicedetection-examples-gettingstarted.js']
];

describe('the paid key note', () => {
  // A pipeline as the helper reads it, with the list given.
  const pipelineWith = (products) =>
    ({ flowElements: { cloud: { flowElementProperties: products } } });

  test('gives the create line with the configuration page and the contact ' +
    'line with contact us', () => {
    expect(ExampleUtils.getPaidKeyNote(['HardwareVendor'], 'CFG', 'LINK'))
      .toBe(`${CREATE_NOTE} CFG\n${CONTACT_NOTE} LINK`);
  });

  test('is empty when nothing is missing', () => {
    expect(ExampleUtils.getPaidKeyNote([], 'CFG', 'LINK')).toBe('');
  });

  test('finds the paid properties the key leaves out', () => {
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({ device: { ismobile: {}, hardwarename: {} } }),
      'device', ['HardwareVendor', 'HardwareName']))
      .toEqual(['HardwareVendor']);
  });

  test('finds every paid property when the key has none of the product',
    () => {
      expect(ExampleUtils.getMissingPaidProperties(
        pipelineWith({ ip: { country: {} } }), 'device', ['HardwareVendor']))
        .toEqual(['HardwareVendor']);
    });

  test('notes a paid property a shorter fixed list would have left out, and ' +
    'holds back the free DeviceType', () => {
    // The key includes only IsMobile, so DeviceType (free) and HardwareVendor
    // (paid) are both missing. Only the paid HardwareVendor is noted. A fixed
    // list that counted DeviceType as paid would have noted it too, so this
    // guards that mistake.
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({ device: { ismobile: {} } }), 'device',
      ['IsMobile', 'DeviceType', 'HardwareVendor']))
      .toEqual(['HardwareVendor']);
  });

  test('does not note a missing free property', () => {
    // DeviceType is free, so a key that leaves it out needs no paid Resource
    // Key and the note stays empty.
    const missing = ExampleUtils.getMissingPaidProperties(
      pipelineWith({ device: { ismobile: {} } }), 'device', ['DeviceType']);
    expect(missing).toEqual([]);
    expect(ExampleUtils.getPaidKeyNote(missing, 'CFG', 'LINK')).toBe('');
  });

  test('finds nothing when the list could not be read', () => {
    expect(ExampleUtils.getMissingPaidProperties(
      pipelineWith({}), 'device', ['HardwareVendor'])).toEqual([]);
    expect(ExampleUtils.getMissingPaidProperties(
      { flowElements: {} }, 'device', ['HardwareVendor'])).toEqual([]);
  });
});

describe('cloud console examples', () => {
  test.each(CONSOLE_EXAMPLES)(
    '%s %s prints the paid key note for a free key',
    async (folder, file, content) => {
      const result = await runAgainstStandIn(folder, file, FREE_KEY);
      expectEndedNormally(result);
      const output = result.stdout;
      expect(output.split(createLine(content)).length - 1).toBe(1);
      expect(output).toContain(createLine(content));
      expect(output).toContain(contactLine(content));
      // The note never tells the reader to add properties to the key in use.
      expect(output).not.toContain('If yours is paid');
    }, TIMEOUT_MS + JEST_MARGIN_MS);

  test.each(CONSOLE_EXAMPLES)(
    '%s %s says nothing about paid properties for a key with them',
    async (folder, file, content) => {
      const result = await runAgainstStandIn(folder, file, PAID_KEY);
      expectEndedNormally(result);
      expect(result.stdout).not.toContain(CREATE_NOTE);
    }, TIMEOUT_MS + JEST_MARGIN_MS);

  test.each(CONSOLE_EXAMPLES)(
    '%s %s says nothing about paid properties when the list is not known',
    async (folder, file) => {
      const result = await runAgainstStandIn(folder, file, UNKNOWN_LIST);
      expect(result.signal).toBeNull();
      expect(printed(result)).not.toContain(CREATE_NOTE);
      expect(printed(result)).not.toContain('utm_term=paid-properties');
    }, TIMEOUT_MS + JEST_MARGIN_MS);
});

describe('cloud web examples', () => {
  // The pipeline options of the getting started page, with the stand-in key.
  const options = {
    PipelineOptions: {
      Elements: [
        {
          elementName:
            'fiftyone.pipeline.cloudrequestengine/cloudRequestEngine',
          elementParameters: { resourceKey: 'stand-in-key' }
        },
        {
          elementName: 'fiftyone.devicedetection.cloud/deviceDetectionCloud'
        }
      ]
    }
  };

  // Each page, with how to give it a pipeline for the stand-in.
  const PAGES = [
    ['gettingstarted-web', 'gettingStarted.js',
      (example) => example.setPipeline(options)],
    ['useragentclienthints-web', 'userAgentClientHintsWeb.js',
      (example) => example.setPipeline('stand-in-key')]
  ];

  // Pug escapes an ampersand to &amp;, and leaves an apostrophe as it is.
  const escaped = (text) => text.replace(/&/g, '&amp;');

  // The note as pug writes it: each line, then its link as a link.
  const pageNote = (folder, file) => {
    const content = cloudContent(`${folder}-${file}`);
    const configure = escaped(configureUs(content));
    const contact = escaped(contactUs(content));
    return {
      create: escaped(CREATE_NOTE),
      createLink: `<a href="${configure}">${configure}</a>`,
      contact: escaped(CONTACT_NOTE),
      contactLink: `<a href="${contact}">${contact}</a>`
    };
  };

  // Starts the stand-in, gives the page a pipeline for it and fetches the
  // page. The pipeline reads the cloud service's address when it is built.
  const fetchPage = async (folder, file, setPipeline, keyAnswers) => {
    const standIn = await startStandIn(keyAnswers);
    const saved = process.env._51DEGREES_CLOUD_ENDPOINT;
    process.env._51DEGREES_CLOUD_ENDPOINT = standIn.endpoint;
    try {
      const example = require(path.join(EXAMPLES, folder, file));
      setPipeline(example);
      const response = await request(example.server)
        .get('/')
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
    async (folder, file, setPipeline) => {
      const page = await fetchPage(folder, file, setPipeline, FREE_KEY);
      const note = pageNote(folder, file);
      expect(page).toContain(note.create);
      expect(page).toContain(note.createLink);
      expect(page).toContain(note.contact);
      expect(page).toContain(note.contactLink);
      expect(page).not.toContain('If yours is paid');
    }, TIMEOUT_MS);

  test.each(PAGES)('%s says nothing about paid properties for a key with ' +
    'them', async (folder, file, setPipeline) => {
    const page = await fetchPage(folder, file, setPipeline, PAID_KEY);
    expect(page).not.toContain(escaped(CREATE_NOTE));
  }, TIMEOUT_MS);

  test.each(PAGES)('%s says nothing about paid properties when the list is ' +
    'not known', async (folder, file, setPipeline) => {
    const page = await fetchPage(folder, file, setPipeline, UNKNOWN_LIST);
    expect(page).not.toContain(escaped(CREATE_NOTE));
  }, TIMEOUT_MS);
});
