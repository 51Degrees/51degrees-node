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

// Runs the examples as a fresh clone runs them, with no data file or
// licence key settings, on the free data files. Each example must finish,
// show what needs the Enterprise data file, and give the link to ask for a
// copy. The examples are given no arguments, as a person runs them from a
// fresh clone, so each finds its own data files.

const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

const {
  DATA_FILE_AGE_WARNING,
  NEEDS_ENTERPRISE
} = require(path.join(__dirname, 'exampleUtils'));

const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code';
const NEEDS_LICENCE_KEY = 'which needs a licence key';
const TIMEOUT_MS = 300000;

// Where the offline processing example writes, from its own folder.
const OFFLINE_OUTPUT = path.resolve(__dirname, '..', '..', '..', '..', 'cxx',
  'data', 'ip-intelligence', 'offline-processing-output.yml');

// Every example ends with a Find out more section, which gives this API's
// folder and links to 51degrees.com tagged with the example.
const FIND_OUT_MORE = 'Find out more';
const REPOSITORY =
  'https://github.com/51Degrees/51degrees-node/tree/main/ip-intelligence';
const FIND_OUT_MORE_LINK = 'utm_term=find-out-more';

// The settings that name a data file or a licence key. A fresh clone has
// none of them.
const SETTINGS = [
  '_51DEGREES_IPI_PATH',
  '_51DEGREES_DD_PATH',
  '_51DEGREES_LICENSE_KEY'
];

// Runs an example in its own process, from its own folder, as a person
// runs it. The examples skip their main block under jest, so the jest
// variable is removed too. Names are matched without regard to case, as
// Windows matches them.
const runExample = (file) => {
  const remove = new Set(SETTINGS.concat(['JEST_WORKER_ID'])
    .map((name) => name.toUpperCase()));
  const env = Object.assign({}, process.env);
  for (const name of Object.keys(env)) {
    if (remove.has(name.toUpperCase())) {
      delete env[name];
    }
  }
  return childProcess.spawnSync(
    process.execPath, [path.basename(file)], {
      cwd: path.join(__dirname, path.dirname(file)),
      env,
      encoding: 'utf8',
      timeout: TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024
    });
};

// Checks the output ends with the Find out more section, which is a rule
// of 79 equals signs, the heading, then one line per link, each a tab, a
// label and an address, with this API's folder and a tagged 51degrees.com
// link among them.
const expectEndsWithFindOutMore = (stdout) => {
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim() !== '');
  const heading = lines.lastIndexOf(`${FIND_OUT_MORE}:`);
  expect(heading).toBeGreaterThan(0);
  expect(lines[heading - 1]).toBe('='.repeat(79));
  const links = lines.slice(heading + 1);
  for (const line of links) {
    expect(line).toMatch(/^\t[A-Z][^:]*: https:\/\/\S+$/);
  }
  expect(links).toContain(`\tThis API: ${REPOSITORY}`);
  expect(links.some((line) => line.includes(FIND_OUT_MORE_LINK))).toBe(true);
};

// The opening of the warning an example gives when its data file is
// more than DATA_FILE_AGE_WARNING days old. The free Lite data file is
// not published that often, so on some days the warning is expected.
const AGE_WARNING = 'This example is using a data file that is more ' +
  `than ${DATA_FILE_AGE_WARNING} days old.`;

// The error output without the data file age warning.
const withoutAgeWarning = (stderr) => stderr
  .split(/\r?\n/)
  .filter((line) => !line.startsWith(AGE_WARNING))
  .join('\n');

// Checks the example finished and wrote nothing to its error output
// other than the data file age warning, wrote each of the texts, and
// ended with the Find out more section.
const expectOutput = (result, ...texts) => {
  expect({
    status: result.status,
    stderr: withoutAgeWarning(result.stderr)
  }).toEqual({ status: 0, stderr: '' });
  for (const text of texts) {
    expect(result.stdout).toContain(text);
  }
  expectEndsWithFindOutMore(result.stdout);
};

// Checks a page has the Find out more section after its results, with
// this API's folder and a tagged 51degrees.com link.
const expectPageEndsWithFindOutMore = (text) => {
  const section = text.lastIndexOf(FIND_OUT_MORE);
  expect(section).toBeGreaterThan(text.lastIndexOf(NEEDS_ENTERPRISE));
  expect(text.slice(section)).toContain(REPOSITORY);
  expect(text.slice(section)).toContain(FIND_OUT_MORE_LINK);
};

// Builds the Pipeline of a web example from its own 51d.json, in its own
// folder, as a person runs it, so the data files are the ones the file
// names. Usage sharing is removed, so that the test sends nothing to
// 51Degrees.
const setPipeline = (example, dir) => {
  const options = JSON.parse(fs.readFileSync(path.join(dir, '51d.json')));
  options.PipelineOptions.Elements = options.PipelineOptions.Elements.filter(
    (element) => !element.elementName.includes('shareUsage'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    example.setPipeline(options);
  } finally {
    process.chdir(cwd);
  }
};

// Runs an example that writes a file, and gives its result and what it
// wrote once the file is as it was, because the repository holds one of
// them. The file is found from the example's own folder.
const runExampleThatWrites = (file, output, run = runExample) => {
  const written = path.resolve(__dirname, path.dirname(file), output);
  const before = fs.existsSync(written) ? fs.readFileSync(written) : undefined;
  try {
    const result = run(file);
    return {
      ...result,
      written,
      content: fs.existsSync(written) ? fs.readFileSync(written, 'utf8') : ''
    };
  } finally {
    if (before === undefined) {
      fs.rmSync(written, { force: true });
    } else {
      fs.writeFileSync(written, before);
    }
  }
};

// The web examples run in this process, so the settings are removed from
// its environment while they do.
const saved = {};
beforeAll(() => {
  for (const name of SETTINGS) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
});
afterAll(() => {
  for (const name of SETTINGS) {
    if (saved[name] !== undefined) {
      process.env[name] = saved[name];
    }
  }
});

describe('A file an example writes', () => {
  // Stands in for an example that stops part way through the file.
  const stops = (file) => {
    fs.writeFileSync(path.join(__dirname, file), 'part of the results');
    throw new Error('stopped');
  };
  const output = `put-back-${process.pid}.txt`;
  const written = path.join(__dirname, output);
  const run = () => runExampleThatWrites(output, output, stops);
  afterEach(() => fs.rmSync(written, { force: true }));

  test('is removed where there was none', () => {
    expect(run).toThrow('stopped');
    expect(fs.existsSync(written)).toBe(false);
  });

  test('is as it was where there was one', () => {
    fs.writeFileSync(written, 'before');
    expect(run).toThrow('stopped');
    expect(fs.readFileSync(written, 'utf8')).toBe('before');
  });
});

describe('Examples without settings', () => {
  test('getting started marks the Enterprise properties', () => {
    const result = runExample('gettingstarted-console/gettingStarted.js');
    expectOutput(result, `Country: ${NEEDS_ENTERPRISE}`, CONTACT_US);
    // The Lite data file has the registration properties.
    expect(result.stdout).not.toContain(`Registered Name: ${NEEDS_ENTERPRISE}`);
  }, TIMEOUT_MS);

  test('metadata says what the Enterprise data file adds', () => {
    expectOutput(runExample('metadata-console/metaData.js'),
      'The Enterprise data file adds', CONTACT_US);
  }, TIMEOUT_MS);

  test('offline processing marks the Enterprise properties', () => {
    // The output is written beside the evidence file.
    const result = runExampleThatWrites(
      'offlineprocessing-console/offlineProcessing.js', OFFLINE_OUTPUT);
    expectOutput(result, `See results in: '${result.written}'`, CONTACT_US);
    expect(result.content)
      .toContain('# Some of these properties need the Enterprise data file.');
    expect(result.content).toContain(`ip.country: ${NEEDS_ENTERPRISE}`);
  }, TIMEOUT_MS);

  test('performance runs on the ASN data file', () => {
    expectOutput(runExample('performance-console/performance.js'),
      'asnname = known', 'The Enterprise data file adds', CONTACT_US);
  }, TIMEOUT_MS);

  test('compare says what it needs and stops', () => {
    expectOutput(
      runExampleThatWrites('compare-console/compare.js', 'compare-output.csv'),
      'Comparing locations needs the Latitude, Longitude and Areas properties',
      CONTACT_US);
  }, TIMEOUT_MS);

  test('country translation says what it needs and stops', () => {
    expectOutput(runExample('country-translation-console/gettingStarted.js'),
      'Ordering the countries needs the', CONTACT_US);
  }, TIMEOUT_MS);

  test('metrics says what it needs and stops', () => {
    expectOutput(
      runExampleThatWrites('metrics-console/metrics.js', 'metrics-output.csv'),
      'Measuring the areas needs the Areas property', CONTACT_US);
  }, TIMEOUT_MS);

  test('suspicious says what it needs and stops', () => {
    expectOutput(runExample('suspicious-console/suspicious.js'),
      'Telling whether an IP address is suspicious needs the', CONTACT_US);
  }, TIMEOUT_MS);

  test('updating the data file says it needs a licence key', () => {
    expectOutput(runExample('updatedatafile-console/updatedatafile.js'),
      NEEDS_LICENCE_KEY, CONTACT_US);
  }, TIMEOUT_MS);

  test.each([
    'automaticupdates/dataFileSystemWatcher.js',
    'automaticupdates/updateOnStartUp.js',
    'automaticupdates/updatePollingInterval.js'
  ])('%s says it needs a licence key', (file) => {
    expectOutput(runExample(file), NEEDS_LICENCE_KEY, CONTACT_US);
  }, TIMEOUT_MS);

  test('mixed getting started marks the Enterprise properties', () => {
    const result = runExample('mixed/gettingstarted-console/gettingStarted.js');
    expectOutput(result, `Device Type: ${NEEDS_ENTERPRISE}`,
      `Country: ${NEEDS_ENTERPRISE}`, CONTACT_US);
    // The Lite data files have these properties.
    expect(result.stdout).not.toContain(`Platform Name: ${NEEDS_ENTERPRISE}`);
    expect(result.stdout).not.toContain(`Registered Name: ${NEEDS_ENTERPRISE}`);
  }, TIMEOUT_MS);

  test('the web page marks the Enterprise properties', async () => {
    const dir = path.join(__dirname, 'gettingstarted-web');
    const example = require(path.join(dir, 'gettingStarted.js'));
    setPipeline(example, dir);
    const response = await request(example.server).get('/?client-ip=8.8.8.8');
    expect(response.statusCode).toBe(200);
    expect(response.text).toContain(NEEDS_ENTERPRISE);
    expect(response.text).toContain(CONTACT_US);
    expectPageEndsWithFindOutMore(response.text);
  }, TIMEOUT_MS);

  test('the mixed web page marks the Enterprise properties', async () => {
    const dir = path.join(__dirname, 'mixed', 'gettingstarted-web');
    const example = require(path.join(dir, 'gettingStarted.js'));
    setPipeline(example, dir);
    const response = await request(example.server).get('/?client-ip=8.8.8.8');
    expect(response.statusCode).toBe(200);
    expect(response.text).toContain(NEEDS_ENTERPRISE);
    expect(response.text).toContain(CONTACT_US);
    expectPageEndsWithFindOutMore(response.text);
  }, TIMEOUT_MS);

  test('the mixed API names what needs the Enterprise data files', async () => {
    // Names are matched without regard to case, as Windows matches them.
    const remove = new Set(SETTINGS.concat(['JEST_WORKER_ID'])
      .map((name) => name.toUpperCase()));
    const env = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (!remove.has(name.toUpperCase())) {
        env[name] = value;
      }
    }
    const child = childProcess.spawn(process.execPath, ['gettingStarted.js'], {
      cwd: path.join(__dirname, 'mixed', 'gettingstarted-api'),
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    try {
      const end = Date.now() + TIMEOUT_MS / 2;
      while (!output.includes(FIND_OUT_MORE) && child.exitCode === null &&
        Date.now() < end) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      // The local API answers with the properties of both engines. It may
      // still be starting to listen, so a refused connection is tried
      // again.
      let response;
      for (let attempt = 0; response === undefined && attempt < 20;
        attempt++) {
        try {
          response = await request('http://127.0.0.1:5225')
            .get('/accessibleproperties');
        } catch (e) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      expect(response.statusCode).toBe(200);
      expect(Object.keys(response.body.Products).sort())
        .toEqual(['device', 'ip']);
    } finally {
      child.kill();
    }
    for (const name of ['HardwareVendor', 'Country', 'Latitude']) {
      expect(output).toContain(`${name}: ${NEEDS_ENTERPRISE}`);
    }
    expect(output).toContain(CONTACT_US);
    expectEndsWithFindOutMore(output);
  }, TIMEOUT_MS);
});
