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

// Refreshing an engine's data, as the data update service does once it has a
// new file. A refresh from a file that cannot be used fails with an error,
// and the engine goes on answering from the data it had (data-updates.md
// line 39). A refresh made while requests are being processed leaves each of
// them answered (line 38). The refresh the data update service makes leaves
// the Pipeline processing while the new data loads (lines 43 to 45).

const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { performance } = require('perf_hooks');
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const core = require51('fiftyone.pipeline.core');
const Engine = require51('fiftyone.ipintelligence.onpremise')
  .IpIntelligenceOnPremise;

// The small ASN data file, which the other tests here use.
const ASN = path.join(__dirname, '..', '..', '..', 'cxx', 'data',
  'ip-intelligence', '51Degrees-IPIV4AsnIpiV41.ipi');
const IP_ADDRESS = '8.8.8.8';
// Requests started in one batch, half before the refresh and half after.
const REQUESTS = 100;
const TIMEOUT_MS = 300000;
// These helpers are in the repository and not in the published packages.
const ENGINES_TESTS = path.join(__dirname, '..', '..', '..', 'pipeline',
  'fiftyone.pipeline.engines', 'tests');
const DataUpdateStandIn = require(path.join(ENGINES_TESTS,
  'dataUpdateStandIn'));
const HOLD_POOL = path.join(ENGINES_TESTS, 'holdPool');
const holdPool = require(HOLD_POOL);

/**
 * An engine on a copy of the ASN data file in the folder given, the data
 * file it registers with the update service, and a Pipeline holding it.
 *
 * @param {string} folder the folder for the copy
 * @returns {object} the file, the engine, the data file and the Pipeline
 */
const build = (folder) => {
  if (!fs.existsSync(ASN)) {
    throw new Error(`No data file at '${ASN}'.`);
  }
  const file = path.join(folder, path.basename(ASN));
  fs.copyFileSync(ASN, file);
  const engine = new Engine({
    dataFilePath: file,
    // The whole file is read into memory, so the file can be replaced while
    // the engine is open.
    performanceProfile: 'MaxPerformance',
    autoUpdate: false,
    // The test refreshes the data itself, so no watcher is left on the file
    // once the test has removed it.
    fileSystemWatcher: false,
    licenceKeys: ''
  });
  let dataFile;
  engine.registrationCallbacks[0]({
    dataFileUpdateService: {
      registerDataFile: (registered) => { dataFile = registered; }
    }
  });
  const pipeline = new core.PipelineBuilder().add(engine).build();
  return { file, engine, dataFile, pipeline };
};

// Starts processing a request, and resolves with its Flow Data once done.
const processed = (pipeline) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('query.client-ip', IP_ADDRESS);
  return flowData.process().then(() => flowData);
};

// Every Property of the engine that a processed request gives, each as its
// value in JSON, or that it has none.
const valuesOf = (flowData) => {
  const ip = flowData.get('ip');
  return Object.keys(ip.flowElement.properties).sort().map((name) => {
    const value = ip.get(name);
    return [name, value.hasValue ? JSON.stringify(value.value) : 'no value'];
  });
};

// Whether any Property has a value, so that comparing the values shows
// something.
const anyValue = (values) => values.some(([, value]) => value !== 'no value');

describe('refreshing the data', () => {
  let folder;

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-data-'));
  });

  afterEach(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test('from a file that cannot be used fails and keeps the data it had',
    async () => {
      const { file, engine, dataFile, pipeline } = build(folder);
      const before = valuesOf(await processed(pipeline));
      expect(anyValue(before)).toBe(true);
      const product = engine.engine.getProduct();

      fs.writeFileSync(file, 'This is not a data file.');
      expect(() => dataFile.refresh()).toThrow();

      expect(engine.engine.getProduct()).toBe(product);
      expect(valuesOf(await processed(pipeline))).toEqual(before);
    }, TIMEOUT_MS);

  test('while requests are processed leaves each one answered',
    async () => {
      const { dataFile, pipeline } = build(folder);
      const expected = valuesOf(await processed(pipeline));
      expect(anyValue(expected)).toBe(true);

      // One request processed before the refresh and read after it, a batch
      // started either side of the refresh, and one processed after the
      // batch, all read once the last is done.
      const early = await processed(pipeline);
      const batch = [];
      for (let i = 0; i < REQUESTS; i++) {
        if (i === REQUESTS / 2) {
          dataFile.refresh();
        }
        batch.push(processed(pipeline));
      }
      const done = await Promise.all(batch);
      const late = await processed(pipeline);

      for (const flowData of [early, ...done, late]) {
        expect(flowData.errors).toEqual({});
        expect(valuesOf(flowData)).toEqual(expected);
      }
    }, TIMEOUT_MS);

  test('for an update answers requests until the new data is loaded',
    async () => {
      const { engine, dataFile, pipeline } = build(folder);
      const expected = valuesOf(await processed(pipeline));
      expect(anyValue(expected)).toBe(true);
      const filter = engine.evidenceKeyFilter;

      const progress = { ended: false };
      const refresh = dataFile.refreshAsync()
        .then(() => { progress.ended = true; });
      let answered = 0;
      while (!progress.ended) {
        const flowData = await processed(pipeline);
        // The end of the refresh is told from the event loop, which a request
        // doesn't go back to, so the first is always answered before it.
        answered += progress.ended ? 0 : 1;
        expect(flowData.errors).toEqual({});
        expect(valuesOf(flowData)).toEqual(expected);
        await new Promise((resolve) => setImmediate(resolve));
      }
      await refresh;

      expect(answered).toBeGreaterThan(0);
      // The keys are read again from the new data.
      expect(engine.evidenceKeyFilter).not.toBe(filter);
      expect(valuesOf(await processed(pipeline))).toEqual(expected);
    }, TIMEOUT_MS);

  // Each step of the test leaves one place the load can be. Where it was on
  // the JavaScript thread within the call, the data would be new as the call
  // returns, and where it was there later, never while that thread is busy.
  test('for an update loads the new data on another thread', async () => {
    const { file, engine, dataFile, pipeline } = build(folder);
    const expected = valuesOf(await processed(pipeline));
    const old = dataFile.getDatePublished();
    const newer = new Date(old.getTime() + 24 * 60 * 60 * 1000);
    DataUpdateStandIn.writePublished(file, newer);

    const pool = holdPool(folder);
    let refresh;
    try {
      refresh = dataFile.refreshAsync();
      // The pool has no thread for the load yet, so requests are answered
      // from the old data however often the event loop goes round.
      for (let i = 0; pool.held && i < REQUESTS; i++) {
        expect(dataFile.getDatePublished()).toEqual(old);
        expect(valuesOf(await processed(pipeline))).toEqual(expected);
        await new Promise((resolve) => setImmediate(resolve));
      }
    } finally {
      pool.release();
    }

    // Nothing here goes back to the event loop until the data is new.
    const end = performance.now() + TIMEOUT_MS / 5;
    while (dataFile.getDatePublished().getTime() !== newer.getTime() &&
      performance.now() < end) {
      engine.engine.getProduct();
    }
    expect(dataFile.getDatePublished()).toEqual(newer);
    await refresh;
    expect(valuesOf(await processed(pipeline))).toEqual(expected);
  }, TIMEOUT_MS);

  // The worker is ended with its refresh started and not done, so the load has
  // to end before the engine it uses is freed.
  test('for an update can go on as the worker thread that asked ends', () => {
    const { file } = build(folder);
    const worker = path.join(folder, 'worker.js');
    fs.writeFileSync(worker, `
      const { parentPort } = require('worker_threads');
      const { IpIntelligenceOnPremise } = require(${JSON.stringify(path.join(__dirname, '..'))});
      const engine = new IpIntelligenceOnPremise({
        dataFilePath: ${JSON.stringify(file)},
        performanceProfile: 'MaxPerformance',
        autoUpdate: false,
        fileSystemWatcher: false,
        licenceKeys: ''
      });
      let dataFile;
      engine.registrationCallbacks[0]({
        dataFileUpdateService: {
          registerDataFile: (registered) => { dataFile = registered; }
        }
      });
      parentPort.once('message', () => {
        dataFile.refreshAsync().then(() => parentPort.postMessage('refreshed'));
        parentPort.postMessage('started');
      });
      parentPort.postMessage('ready');`);
    const script = `
      const { Worker } = require('worker_threads');
      const holdPool = require(${JSON.stringify(HOLD_POOL)});
      const worker = new Worker(${JSON.stringify(worker)});
      let pool;
      worker.on('message', (message) => {
        console.log(message);
        if (message === 'ready') {
          pool = holdPool(${JSON.stringify(folder)});
          worker.postMessage('refresh');
        } else if (message === 'started') {
          let ended = false;
          worker.terminate().then(() => {
            ended = true;
            console.log('ended');
          });
          // The worker can't end while its refresh waits for the pool.
          setTimeout(() => {
            console.log(pool.held && ended ? 'too soon' : 'waited');
            pool.release();
          }, 100);
        }
      });`;
    const { status, signal, stdout, stderr } = spawnSync(process.execPath,
      ['-e', script],
      { encoding: 'utf8', timeout: TIMEOUT_MS / 5, killSignal: 'SIGKILL' });
    expect({ status, signal, stderr }).toEqual(
      { status: 0, signal: null, stderr: '' });
    // Where the pool isn't held, the refresh can end before the worker does.
    const lines = stdout.trim().split(/\s+/).filter((line) =>
      process.platform !== 'win32' || line !== 'refreshed');
    expect(lines.sort()).toEqual(['ended', 'ready', 'started', 'waited']);
  }, TIMEOUT_MS);

  test('for an update from a file that cannot be used keeps the data it had',
    async () => {
      const { file, engine, dataFile, pipeline } = build(folder);
      const before = valuesOf(await processed(pipeline));
      const filter = engine.evidenceKeyFilter;

      fs.writeFileSync(file, 'This is not a data file.');
      await expect(dataFile.refreshAsync()).rejects.toThrow(file);

      expect(engine.evidenceKeyFilter).toBe(filter);
      expect(valuesOf(await processed(pipeline))).toEqual(before);
    }, TIMEOUT_MS);

  test('for an update lets the process end once it is done', () => {
    const { file } = build(folder);
    const script = `
      const { IpIntelligenceOnPremise } = require(${JSON.stringify(path.join(__dirname, '..'))});
      const engine = new IpIntelligenceOnPremise({
        dataFilePath: ${JSON.stringify(file)},
        autoUpdate: false,
        fileSystemWatcher: false,
        licenceKeys: ''
      });
      engine.registrationCallbacks[0]({
        dataFileUpdateService: {
          registerDataFile: (dataFile) => dataFile.refreshAsync()
            .then(() => console.log('refreshed'))
        }
      });`;
    const output = execFileSync(process.execPath, ['-e', script],
      { encoding: 'utf8', timeout: TIMEOUT_MS / 5, killSignal: 'SIGKILL' });
    expect(output).toContain('refreshed');
  }, TIMEOUT_MS);
});
