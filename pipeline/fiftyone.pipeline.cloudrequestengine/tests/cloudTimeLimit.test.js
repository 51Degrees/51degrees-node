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

// Every request the Cloud Request Engine makes has a time limit, which is
// TimeoutSeconds in cloud-request-engine.md, 2 by default. Requests that
// arrive during a discovery attempt wait for that attempt, and a cloud
// engine takes the Cloud Request Engine's failure rather than asking
// again. The first use after the build's attempt has failed tries again.
// Once FailuresToEnterRecovery requests (10) have failed discovery within
// FailuresWindowSeconds (100), discovery waits for the recovery period,
// RecoverySeconds (60), so requests fail at once rather than queue. The
// servers here are local, one that accepts each connection and never
// answers, and one that answers after a delay.

const path = require('path');
const http = require('http');
const net = require('net');

// CloudEngine requires its dependencies by package name, so add the folder
// holding the packages to the module lookup paths.
const parentDir = path.resolve(__dirname, '../..');
process.env.NODE_PATH = parentDir + path.delimiter + process.env.NODE_PATH;
require('module').Module._initPaths();

const CloudRequestEngine = require('../cloudRequestEngine');
const CloudEngine = require('../cloudEngine');
const RequestClient = require('../requestClient');
const PipelineBuilder = require(
  path.resolve(__dirname, '../../fiftyone.pipeline.core/pipelineBuilder'));

const RESOURCE_KEY = 'AAAAAAAAAAAA';

// The engine's time limit when none is given.
const DEFAULT_LIMIT_MILLISECONDS = 2000;

// How long after its time limit a request may finish, to cover the timer,
// closing the socket and the Pipeline recording the error. The slowest of
// 50 requests finished under 140 ms after the limit on a Windows x64
// desktop. Each test logs what it measured, so each CI runner's figures are
// in its log.
const MARGIN_MILLISECONDS = 1000;

// How long a request held back by the recovery period may take, which
// sends nothing, and half the default time limit, so a request that waited
// for the limit fails the test. The slowest of 50 took under 30 ms on the
// same desktop.
const HELD_BACK_MILLISECONDS = DEFAULT_LIMIT_MILLISECONDS / 2;

// How many requests are processed at once.
const CONCURRENT_REQUESTS = 50;

// How long a test waits for every request before it reports them as stuck.
const STUCK_MILLISECONDS = 10000;

// Each test's own limit, above any wait inside it.
const TEST_MILLISECONDS = 30000;

// What within() gives when the promise has not settled in time.
const STUCK = Symbol('stuck');

// A cloud engine that only sets its data key, so processing is the base
// class's, which waits for the Cloud Request Engine to be ready.
class TestCloudEngine extends CloudEngine {
  constructor () {
    super(...arguments);
    this.dataKey = 'device';
  }
}

// What the answering server gives for each route.
const ANSWERS = {
  evidencekeys: ['header.user-agent'],
  accessibleproperties: {
    Products: {
      device: {
        DataTier: 'CloudV4Free',
        Properties: [{ Name: 'IsMobile', Type: 'Boolean', Category: 'Device' }]
      }
    }
  },
  json: { device: { ismobile: false } }
};

/**
 * The route a request went to, being the last part of its path, with a
 * resource key's data route as json.
 *
 * @param {string} url the path and query of the request
 * @returns {string} evidencekeys, accessibleproperties or json
 */
const routeOf = (url) => {
  const last = url.split('?')[0].split('/').pop().toLowerCase();
  return last.endsWith('.json') ? 'json' : last;
};

/**
 * Starts a server on a free local port, counting the connections it has
 * accepted and has open, and closing every one when it is closed.
 *
 * @param {net.Server} server the server
 * @returns {Promise<object>} baseURL, accepted(), open() and close()
 */
const start = (server) => new Promise((resolve) => {
  const sockets = new Set();
  let accepted = 0;
  server.on('connection', (socket) => {
    accepted++;
    sockets.add(socket);
    // Reads what arrives, so that the client closing is seen.
    socket.resume();
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  server.listen(0, '127.0.0.1', () => {
    resolve({
      baseURL: `http://127.0.0.1:${server.address().port}/api/v4/`,
      accepted: () => accepted,
      open: () => sockets.size,
      close: () => new Promise((resolve) => {
        for (const socket of sockets) {
          socket.destroy();
        }
        server.close(() => resolve());
      })
    });
  });
});

/**
 * A server that accepts every connection and never answers.
 *
 * @returns {Promise<object>} the server, as start() gives it
 */
const silentServer = () => start(net.createServer());

/**
 * A server that answers each route after the delay given for it.
 *
 * @param {Function} delayFor gives the delay in milliseconds for a route
 * @returns {Promise<object>} the server, as start() gives it
 */
const answeringServer = (delayFor) => start(http.createServer((req, res) => {
  const route = routeOf(req.url);
  req.resume();
  setTimeout(() => {
    if (req.socket.destroyed) {
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ANSWERS[route]));
  }, delayFor(route));
}));

/**
 * An engine for the server, in a Pipeline with a cloud engine after it,
 * that records errors rather than throwing them.
 *
 * @param {object} options the engine's options besides its resource key
 * @returns {object} the engine and the Pipeline
 */
const pipelineFor = (options) => {
  const engine = new CloudRequestEngine(
    Object.assign({ resourceKey: RESOURCE_KEY }, options));
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false,
    suppressProcessExceptions: true
  }).add(engine).add(new TestCloudEngine()).build();
  pipeline.on('error', () => {});
  pipeline.on('warn', () => {});
  return { engine, pipeline };
};

/**
 * Processes one request, timing it.
 *
 * @param {object} pipeline the Pipeline
 * @returns {Promise<object>} the flow data and the milliseconds it took
 */
const processTimed = async (pipeline) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.user-agent', 'agent');
  const started = performance.now();
  await flowData.process();
  return { flowData, milliseconds: performance.now() - started };
};

/**
 * Processes several requests at once.
 *
 * @param {object} pipeline the Pipeline
 * @param {number} count how many
 * @returns {Promise<Array<object>|symbol>} each request's processTimed
 * result, or STUCK when they have not all finished in STUCK_MILLISECONDS
 */
const processMany = (pipeline, count) => within(
  Promise.all(Array.from({ length: count }, () => processTimed(pipeline))),
  STUCK_MILLISECONDS);

/**
 * The promise's value, or STUCK when it has not settled in time.
 *
 * @param {Promise} promise the promise
 * @param {number} milliseconds how long to wait
 * @returns {Promise<*>} the value or STUCK
 */
const within = (promise, milliseconds) => {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve(STUCK), milliseconds);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
};

const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Waits until the condition holds, or the time given has passed.
 *
 * @param {Function} condition what to wait for
 * @param {number} milliseconds the longest to wait
 * @returns {Promise<boolean>} whether the condition held
 */
const waitFor = async (condition, milliseconds) => {
  const until = performance.now() + milliseconds;
  while (condition() === false && performance.now() < until) {
    await sleep(10);
  }
  return condition();
};

const slowest = (runs) => Math.max(...runs.map((run) => run.milliseconds));

const cloudError = (run) => String(run.flowData.errors.cloud &&
  run.flowData.errors.cloud[0] && run.flowData.errors.cloud[0].errorMessage);

describe('a server that never answers', () => {
  let server;

  beforeEach(async () => {
    server = await silentServer();
  });

  afterEach(async () => {
    await server.close();
  });

  /**
   * Waits for the attempt made when the engine was built to have failed,
   * with nothing waiting for it.
   *
   * @param {number} limit the engine's time limit in milliseconds
   * @returns {Promise<boolean>} whether it failed in time
   */
  const buildAttemptFailed = (limit) => waitFor(
    () => server.accepted() === 2 && server.open() === 0,
    limit + MARGIN_MILLISECONDS);

  test("after the build's attempt has failed, requests waiting for " +
    'discovery finish within the time limit, and the requests in flight ' +
    'are stopped', async () => {
    const { pipeline } = pipelineFor({ baseURL: server.baseURL });
    expect(await buildAttemptFailed(DEFAULT_LIMIT_MILLISECONDS)).toBe(true);
    const runs = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(runs).not.toBe(STUCK);
    console.log(`${CONCURRENT_REQUESTS} requests waiting for discovery: ` +
      `slowest ${slowest(runs).toFixed(0)} ms, limit ` +
      `${DEFAULT_LIMIT_MILLISECONDS} ms`);
    expect(slowest(runs))
      .toBeLessThan(DEFAULT_LIMIT_MILLISECONDS + MARGIN_MILLISECONDS);
    for (const run of runs) {
      expect(cloudError(run))
        .toContain('did not complete its answer within 2 seconds');
      // The cloud engine gives the same failure, without asking again.
      expect(run.flowData.errors.device)
        .toBe(run.flowData.errors.cloud);
    }
    // One attempt, shared by every request, so two more requests, and all
    // are closed.
    expect(server.accepted()).toBe(4);
    expect(await waitFor(() => server.open() === 0, MARGIN_MILLISECONDS))
      .toBe(true);
  }, TEST_MILLISECONDS);

  test("requests that arrive during the build's attempt wait for it and " +
    'no more', async () => {
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.5
    });
    const runs = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(runs).not.toBe(STUCK);
    console.log(`${CONCURRENT_REQUESTS} requests during the build's ` +
      `attempt: slowest ${slowest(runs).toFixed(0)} ms, limit 500 ms`);
    expect(slowest(runs)).toBeLessThan(500 + MARGIN_MILLISECONDS);
    expect(server.accepted()).toBe(2);
  }, TEST_MILLISECONDS);

  test('once enough requests have failed discovery, requests fail at once ' +
    'until the recovery period has passed, then one attempt is made',
  async () => {
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      recoverySeconds: 1.5
    });
    expect(await buildAttemptFailed(DEFAULT_LIMIT_MILLISECONDS)).toBe(true);
    // 50 requests fail one attempt, more than the 10 that start the
    // recovery period.
    const first = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(first).not.toBe(STUCK);
    const failedAt = performance.now();
    expect(server.accepted()).toBe(4);

    const heldBack = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(heldBack).not.toBe(STUCK);
    console.log(`${CONCURRENT_REQUESTS} requests in the recovery period: ` +
      `slowest ${slowest(heldBack).toFixed(0)} ms`);
    expect(slowest(heldBack)).toBeLessThan(HELD_BACK_MILLISECONDS);
    for (const run of heldBack) {
      expect(cloudError(run)).toContain('tries them again in');
      expect(cloudError(run))
        .toContain('did not complete its answer within 2 seconds');
    }
    expect(server.accepted()).toBe(4);

    await sleep(1500 - (performance.now() - failedAt) + 100);
    const after = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(after).not.toBe(STUCK);
    console.log(`${CONCURRENT_REQUESTS} requests after the recovery ` +
      `period: slowest ${slowest(after).toFixed(0)} ms, limit ` +
      `${DEFAULT_LIMIT_MILLISECONDS} ms`);
    expect(slowest(after))
      .toBeLessThan(DEFAULT_LIMIT_MILLISECONDS + MARGIN_MILLISECONDS);
    // One more attempt, shared by every request, so two more requests.
    expect(server.accepted()).toBe(6);
  }, TEST_MILLISECONDS);

  test('a quiet engine tries discovery again after a failure, until ' +
    'failuresToEnterRecovery requests have failed', async () => {
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.3,
      failuresToEnterRecovery: 2
    });
    expect(await buildAttemptFailed(300)).toBe(true);
    expect(await processMany(pipeline, 1)).not.toBe(STUCK);
    expect(server.accepted()).toBe(4);
    expect(await processMany(pipeline, 1)).not.toBe(STUCK);
    expect(server.accepted()).toBe(6);
    const heldBack = await processMany(pipeline, 1);
    expect(heldBack).not.toBe(STUCK);
    expect(cloudError(heldBack[0])).toContain('tries them again in');
    expect(server.accepted()).toBe(6);
  }, TEST_MILLISECONDS);

  test('a recovery period of zero tries discovery again for each request',
    async () => {
      const { pipeline } = pipelineFor({
        baseURL: server.baseURL,
        timeoutSeconds: 0.3,
        recoverySeconds: 0,
        failuresToEnterRecovery: 1
      });
      expect(await buildAttemptFailed(300)).toBe(true);
      for (let i = 0; i < 3; i++) {
        expect(await processMany(pipeline, 1)).not.toBe(STUCK);
      }
      expect(server.accepted()).toBe(8);
    }, TEST_MILLISECONDS);

  test('a request client that ignores the signal is still stopped at the ' +
    'time limit', async () => {
    const never = () => new Promise(() => {});
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.3,
      requestClient: { get: never, post: never }
    });
    const runs = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(runs).not.toBe(STUCK);
    expect(slowest(runs)).toBeLessThan(300 + MARGIN_MILLISECONDS);
    for (const run of runs) {
      expect(cloudError(run))
        .toContain('did not complete its answer within 0.3 seconds');
    }
  }, TEST_MILLISECONDS);

  test('an empty discovery answer counts towards the recovery period',
    async () => {
      const empty = () => Promise.resolve('');
      const { pipeline } = pipelineFor({
        baseURL: server.baseURL,
        requestClient: { get: empty, post: empty },
        failuresToEnterRecovery: 1
      });
      // The build's attempt fails and is not counted, the first request's
      // retry is, and the next request is held back.
      await sleep(50);
      const first = await processMany(pipeline, 1);
      expect(first).not.toBe(STUCK);
      expect(cloudError(first[0])).toContain('No data in response');
      const second = await processMany(pipeline, 1);
      expect(second).not.toBe(STUCK);
      expect(cloudError(second[0])).toContain('tries them again in');
    }, TEST_MILLISECONDS);

  test('a request client that rejects with no value fails the request',
    async () => {
      const nothing = () => Promise.reject(undefined); // eslint-disable-line prefer-promise-reject-errors
      const { pipeline } = pipelineFor({
        baseURL: server.baseURL,
        requestClient: { get: nothing, post: nothing }
      });
      const runs = await processMany(pipeline, 1);
      expect(runs).not.toBe(STUCK);
      expect(runs[0].flowData.errors.cloud).toBeDefined();
    }, TEST_MILLISECONDS);

  test('the request client stops a request when its signal is aborted',
    async () => {
      const client = new RequestClient();
      const controller = new AbortController();
      const request = client.get(server.baseURL + 'evidencekeys', null,
        { signal: controller.signal });
      expect(await waitFor(() => server.open() === 1, MARGIN_MILLISECONDS))
        .toBe(true);
      controller.abort();
      await expect(within(request, MARGIN_MILLISECONDS)).rejects
        .toBeInstanceOf(Error);
      expect(await waitFor(() => server.open() === 0, MARGIN_MILLISECONDS))
        .toBe(true);
    }, TEST_MILLISECONDS);
});

describe('a server that answers after a delay', () => {
  let server;

  afterEach(async () => {
    await server.close();
  });

  test('an answer within the time limit is used', async () => {
    server = await answeringServer(() => 200);
    const { pipeline } = pipelineFor({ baseURL: server.baseURL });
    const runs = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(runs).not.toBe(STUCK);
    for (const run of runs) {
      expect(run.flowData.errors).toEqual({});
      expect(run.flowData.device.ismobile.value).toBe(false);
    }
  }, TEST_MILLISECONDS);

  test('a data request answered after the time limit fails at the limit, ' +
    'and is stopped', async () => {
    server = await answeringServer((route) => route === 'json' ? 3000 : 0);
    const { engine, pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.5
    });
    await engine.ready();
    const runs = await processMany(pipeline, CONCURRENT_REQUESTS);
    expect(runs).not.toBe(STUCK);
    console.log(`${CONCURRENT_REQUESTS} data requests answered late: ` +
      `slowest ${slowest(runs).toFixed(0)} ms, limit 500 ms`);
    expect(slowest(runs)).toBeLessThan(500 + MARGIN_MILLISECONDS);
    for (const run of runs) {
      expect(cloudError(run))
        .toContain('did not complete its answer within 0.5 seconds');
    }
    expect(await waitFor(() => server.open() === 0, MARGIN_MILLISECONDS))
      .toBe(true);
  }, TEST_MILLISECONDS);

  test('a data request whose connection closes part way through the ' +
    'answer fails', async () => {
    server = await start(http.createServer((req, res) => {
      const route = routeOf(req.url);
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (route === 'json') {
        res.write('{"device": ');
        setTimeout(() => req.socket.destroy(), 50);
        return;
      }
      res.end(JSON.stringify(ANSWERS[route]));
    }));
    const { engine, pipeline } = pipelineFor({ baseURL: server.baseURL });
    await engine.ready();
    const runs = await processMany(pipeline, 1);
    expect(runs).not.toBe(STUCK);
    expect(slowest(runs)).toBeLessThan(DEFAULT_LIMIT_MILLISECONDS);
    expect(runs[0].flowData.errors.cloud).toBeDefined();
  }, TEST_MILLISECONDS);
});

describe('options', () => {
  test.each([
    ['timeoutSeconds'],
    ['recoverySeconds'],
    ['failuresToEnterRecovery'],
    ['failuresWindowSeconds']
  ])('%s that is not a number is refused when the engine is built',
    (name) => {
      expect(() => new CloudRequestEngine({
        resourceKey: RESOURCE_KEY,
        baseURL: 'http://127.0.0.1:9/api/v4/',
        [name]: 'soon'
      })).toThrow(name);
    });
});
