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

// Runs each example in its own process, from its own folder, as a person
// runs it, and checks every line it printed. An example that stops with an
// error, or prints anything else, such as an error it caught, fails its
// test. With a resource key the examples call the cloud service, and
// without one they say where to create one. Either way each ends with the
// Find out more section.

const childProcess = require('child_process');
const { limitChild } =
  require('../../pipeline/fiftyone.pipeline.cloudrequestengine/tests/liveCloud');

const TIMEOUT_MS = 60000;
// The name the examples read their resource key from, and the name the
// tests take the key to run them with from.
const RESOURCE_KEY = '_51DEGREES_RESOURCE_KEY';
const TEST_RESOURCE_KEY = '_51DEGREES_RESOURCE_KEY_BESPOKE';

const COUNTRY = 'Which country is the location ' +
  '[51.458048,-0.9822207999999999] in? United Kingdom';
const MOBILE = 'Does the User-Agent \'Mozilla/5.0 (iPhone; CPU iPhone OS ' +
  '11_2 like Mac OS X) AppleWebKit/604.4.7 (KHTML, like Gecko) ' +
  'Mobile/15C114\' represent a mobile device? true';
const ROAD = expect.stringMatching(
  /^Which road is the location \[51\.458048,-0\.9822207999999999\] on\? ./);
// The two lines of the note an example prints when the Resource Key in use
// does not include a paid property such as Road. A Resource Key's properties
// cannot be changed after it is created, so the note says to create a new
// Resource Key, not to change the one in use.
const createLine = (file) => 'Some of these properties are not in your ' +
  'Resource Key, and a Resource Key\'s properties cannot be changed after ' +
  'it is created. Create a new Resource Key that includes the ones you need ' +
  'at https://51degrees.com/configure/?utm_source=code&utm_medium=example' +
  '&utm_campaign=51degrees-node' +
  `&utm_content=examples-${file.toLowerCase()}&utm_term=paid-resource-key`;
const contactLine = (file) => 'Several of them are only in the Pro and ' +
  'Bespoke Resource Keys, so contact us about one at ' +
  'https://51degrees.com/contact-us?utm_source=code&utm_medium=example' +
  '&utm_campaign=51degrees-node' +
  `&utm_content=examples-${file.toLowerCase()}&utm_term=paid-properties`;
const NEEDS_KEY = expect.stringMatching(
  /^You need to create a resource key at https:\/\/51degrees\.com\/configure/);
const NEEDS_ISMOBILE = 'Make sure to include the ismobile property as it ' +
  'is used by this example.';

const testKey = process.env[TEST_RESOURCE_KEY];
const hasKey = Boolean(testKey);

// Every example ends with the Find out more section, which is a rule of 79
// equals signs, the heading, then one line per link, each a tab, a label
// and an address. It gives this API's folder, and its links to
// 51degrees.com are tagged with the example's file.
const RULE = '='.repeat(79);
const REPOSITORY =
  'https://github.com/51Degrees/51degrees-node/tree/main/location';

const expectFindOutMore = (file, lines) => {
  expect(lines.slice(0, 2)).toEqual([RULE, 'Find out more:']);
  const links = lines.slice(2);
  for (const line of links) {
    expect(line).toMatch(/^\t[A-Z][^:]*: https:\/\/\S+$/);
  }
  expect(links).toContain(`\tThis API: ${REPOSITORY}`);
  const tagged = links.filter((line) => line.includes('51degrees.com/'));
  expect(tagged.length).toBeGreaterThan(0);
  const content = `&utm_content=examples-${file.toLowerCase()}&`;
  expect(tagged.filter((line) => !line.includes(content))).toEqual([]);
};

// What an example wrote, with the test's resource key as <key>.
const withoutKey = (text) => hasKey
  ? text.split(testKey).join('<key>')
    .split(encodeURIComponent(testKey)).join('<key>')
  : text;

// Runs an example and returns its exit status, the signal that ended it, any
// error in running it, its error output, and the lines of its output.
const runExample = (file) => {
  const env = limitChild(Object.assign({}, process.env));
  delete env[RESOURCE_KEY];
  if (hasKey) {
    env[RESOURCE_KEY] = testKey;
  }
  const result = childProcess.spawnSync(process.execPath, [file], {
    cwd: __dirname,
    env,
    encoding: 'utf8',
    timeout: TIMEOUT_MS
  });
  return {
    error: result.error,
    status: result.status,
    signal: result.signal,
    stderr: withoutKey(result.stderr || ''),
    lines: withoutKey(result.stdout || '').split(/\r?\n/).filter((line) => line !== '')
  };
};

// Checks the example printed the lines, then the Find out more section.
// The note about Road shows only when the key does not include it, which
// depends on the key, so it is checked apart from the other lines.
const expectLines = (file, lines) => {
  const result = runExample(file);
  const rule = result.lines.lastIndexOf(RULE);
  if (rule === -1) {
    // An example that stops with an error prints no rule, and what it wrote
    // is the only sign of why.
    const end = result.signal
      ? `signal ${result.signal}`
      : `status ${result.status}`;
    throw new Error(`${file} ended with ${end} and no Find out more ` +
      'section. It wrote:\n' +
      [result.error, ...result.lines, result.stderr].filter(Boolean).join('\n'));
  }
  const printed = result.lines.slice(0, rule);
  const note = [createLine(file), contactLine(file)];
  // Any note line that appears is one of the two expected lines, and the
  // note never tells the reader to change the key in use.
  expect(printed.filter((line) =>
    line.startsWith('Some of these properties') ||
    line.startsWith('Several of them'))
    .filter((line) => !note.includes(line))).toEqual([]);
  expect(printed.some((line) => line.includes('If yours is paid')))
    .toBe(false);
  expect(Object.assign({}, result, {
    lines: printed.filter((line) => !note.includes(line))
  }))
    .toEqual({
      error: undefined,
      status: 0,
      signal: null,
      stderr: '',
      lines
    });
  expectFindOutMore(file, result.lines.slice(rule));
};

test('getting started', () => {
  expectLines('gettingStarted.js', hasKey ? [COUNTRY, ROAD] : [NEEDS_KEY]);
}, TIMEOUT_MS * 2);

test('combining services', () => {
  expectLines('combiningServices.js',
    hasKey ? [COUNTRY, ROAD, MOBILE] : [NEEDS_KEY, NEEDS_ISMOBILE]);
}, TIMEOUT_MS * 2);

test('configure from file', () => {
  expectLines('configureFromFile.js', hasKey ? [COUNTRY, ROAD] : [NEEDS_KEY]);
}, TIMEOUT_MS * 2);
