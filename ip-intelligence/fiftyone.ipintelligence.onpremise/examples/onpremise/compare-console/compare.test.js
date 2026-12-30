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

const { execFile } = require('child_process');
const { once } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  getTestDataFile, dataFileDirectories
} = require(path.join(__dirname, '/../../../tests/testHelper'));

const GEOIP_COMPARISON_EVIDENCE_FILE = 'geoip_comparison_evidence.csv';

const LIMIT_MILLISECONDS = 120000;

// What the example adds to each record.
const RESULT_FIELDS = ['LatitudeResult', 'LongitudeResult', 'Confidence',
  'DistanceKms', 'SquareKms', 'Geometries', 'Contains'];

// Runs the example as a customer does, in a Node.js of its own. Inside Jest it
// takes more than twice as long, because a test reads Math and parseFloat
// through Jest's sandbox, and the example does so for every point of an area.
let example;
const runExample = (...args) => new Promise((resolve, reject) => {
  const env = { ...process.env };
  // The example does nothing on its own where this says it's in a test.
  delete env.JEST_WORKER_ID;
  example = execFile(process.execPath, [path.join(__dirname, 'compare.js'), ...args],
    { env }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`${error.message}\n${stdout}\n${stderr}`));
      } else {
        resolve(stdout);
      }
    });
});

const getEvidenceFilePath = function () {
  for (const fileDir of dataFileDirectories) {
    const fullPath = path.join(fileDir, GEOIP_COMPARISON_EVIDENCE_FILE);
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }
  throw new Error(`No evidence file '${GEOIP_COMPARISON_EVIDENCE_FILE}' found at
    '${dataFileDirectories.join(', ')}'!`);
};

describe('Examples', () => {
  let folder;

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'compare-'));
  });

  // Ends an example that is still running when the test has reached its limit,
  // and waits for it to let go of its files before the folder is removed.
  afterEach(async () => {
    if (example && example.exitCode === null && example.signalCode === null) {
      const ended = once(example, 'exit');
      example.kill();
      await ended;
    }
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test('onpremise compare', async () => {
    const outputFile = path.join(folder, 'compare-output.csv');
    // CI holds the whole file in memory, and LowMemory is about 3x slower.
    const stdout = await runExample(getTestDataFile(), getEvidenceFilePath(),
      outputFile, 'MaxPerformance');
    const lines = fs.readFileSync(outputFile, 'utf8').trim().split('\n');
    // The free data file has no locations to compare.
    if (stdout.includes('Output written to')) {
      expect(lines[0].split(',').slice(-RESULT_FIELDS.length))
        .toEqual(RESULT_FIELDS);
      expect(lines.length).toBeGreaterThan(1);
      const first = lines[1].split(',');
      expect(first).toHaveLength(lines[0].split(',').length);
      expect(first.slice(-RESULT_FIELDS.length).filter((value) => value === ''))
        .toEqual([]);
    } else {
      expect(stdout).toContain('Comparing locations');
      expect(lines).toEqual(['']);
    }
  }, LIMIT_MILLISECONDS);
});
