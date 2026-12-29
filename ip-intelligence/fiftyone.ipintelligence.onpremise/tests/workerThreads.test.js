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

// An application can use the engine in its main thread and in worker threads
// at once, and in any order. Each case runs in a process of its own, so a
// crash fails the test and not the test run.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_FILE = path.join(__dirname, '..', '..', '..', 'cxx', 'data',
  'ip-intelligence', '51Degrees-IPIV4AsnIpiV41.ipi');
const TIMEOUT_MS = 120000;

// Processes requests in the thread that runs it, and reads a value from
// each. A worker runs the same file, and reports the values it read.
const SCRIPT = `
const { Worker, isMainThread, parentPort } = require('worker_threads');

const processRequests = async () => {
  const core = require(${JSON.stringify(path.dirname(
    require.resolve('fiftyone.pipeline.core/package.json')))});
  const { IpIntelligenceOnPremise } = require(${JSON.stringify(
    path.join(__dirname, '..'))});
  const pipeline = new core.PipelineBuilder().add(new IpIntelligenceOnPremise({
    dataFilePath: ${JSON.stringify(DATA_FILE)},
    autoUpdate: false,
    fileSystemWatcher: false,
    licenceKeys: ''
  })).build();
  const values = new Set();
  for (let i = 0; i < 200; i++) {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('query.client-ip', '8.8.8.8');
    await flowData.process();
    values.add(JSON.stringify(flowData.ip.asnname.value));
  }
  return [...values].join();
};

const inWorker = () => new Promise((resolve, reject) => {
  let values;
  const worker = new Worker(__filename);
  worker.on('message', (message) => { values = message; });
  worker.on('error', reject);
  worker.on('exit', () => resolve(values));
});

const cases = {
  together: () => Promise.all(
    [processRequests(), inWorker(), inWorker(), inWorker()]),
  mainFirst: async () =>
    [await processRequests(), await inWorker(), await processRequests()],
  workersFirst: async () =>
    [await inWorker(), await inWorker(), await processRequests()]
};

if (isMainThread) {
  cases[process.argv[2]]().then((values) => {
    console.log('values ' + JSON.stringify(values));
    process.exit(0);
  });
} else {
  processRequests().then((values) => parentPort.postMessage(values));
}
`;

describe('the engine in the main thread and in worker threads', () => {
  let folder;

  beforeAll(() => {
    if (!fs.existsSync(DATA_FILE)) {
      throw new Error(`No data file at '${DATA_FILE}'.`);
    }
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-threads-'));
    fs.writeFileSync(path.join(folder, 'script.js'), SCRIPT);
  });

  afterAll(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test.each([
    ['at the same time', 'together', 4],
    ['with the main thread first', 'mainFirst', 3],
    ['with the main thread after the workers have ended', 'workersFirst', 3]
  ])('answers %s', (name, order, answers) => {
    const { status, signal, stdout, stderr } = spawnSync(process.execPath,
      [path.join(folder, 'script.js'), order],
      { encoding: 'utf8', timeout: TIMEOUT_MS });
    // The end of the error output says why, when the process ended early.
    expect({ status, signal, stderr: stderr.slice(-2000) })
      .toEqual({ status: 0, signal: null, stderr: '' });
    const values = JSON.parse(/^values (.*)$/m.exec(stdout)[1]);
    // Every request of every thread read the same name.
    expect(values).toEqual(Array(answers).fill(values[0]));
    expect(values[0]).toMatch(/GOOGLE/i);
  }, TIMEOUT_MS);
});
