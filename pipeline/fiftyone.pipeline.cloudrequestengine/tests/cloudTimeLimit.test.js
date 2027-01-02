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

// Every request the Cloud Request Engine makes has a time limit, which is
// TimeoutSeconds in cloud-request-engine.md, 2 by default. Requests that
// arrive during a discovery attempt wait for that attempt, and a cloud
// engine takes the Cloud Request Engine's failure rather than asking
// again. The first use after the build's attempt has failed tries again.
// Once FailuresToEnterRecovery requests (10) have failed discovery within
// FailuresWindowSeconds (100), discovery waits for the recovery period,
// RecoverySeconds (60), so requests fail at once rather than queue. The
// servers here are local, one that accepts each connection and never
// answers, and one that answers after a delay. The tests hold the clock and
// the timers, and move them on, so no result depends on how fast the host is.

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

// How many requests are processed at once.
const CONCURRENT_REQUESTS = 50;

// How long a test holds the process, so that an answer already sent reaches
// the client's socket before anything reads it.
const HOLD_MILLISECONDS = 100;

// How long a test may take before Jest reports it as stuck.
const TEST_MILLISECONDS = 30000;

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
 * Holds performance.now() and setTimeout, which the engine takes its time
 * limit and recovery period from, until the test moves the time on.
 *
 * @returns {object} advance(), which moves the time on by the milliseconds
 * given, runs the timers that are then due, and gives how many it ran
 */
const holdClock = () => {
  let now = 0;
  const timers = new Set();
  jest.spyOn(performance, 'now').mockImplementation(() => now);
  jest.spyOn(global, 'setTimeout').mockImplementation((callback, delay) => {
    const timer = { callback, due: now + delay };
    timers.add(timer);
    return timer;
  });
  jest.spyOn(global, 'clearTimeout')
    .mockImplementation((timer) => timers.delete(timer));
  return {
    advance: (milliseconds) => {
      now += milliseconds;
      const due = [...timers].filter((each) => each.due <= now);
      for (const timer of due) {
        timers.delete(timer);
        timer.callback();
      }
      return due.length;
    }
  };
};

/**
 * Starts a server on a free local port, counting the connections it has
 * accepted and has open and the requests it has read, and closing every
 * connection when it is closed.
 *
 * @param {net.Server} server the server
 * @returns {Promise<object>} baseURL, accepted(), open(), received(),
 * and close()
 */
const start = (server) => new Promise((resolve) => {
  const sockets = new Set();
  let accepted = 0;
  let received = 0;
  server.on('request', () => received++);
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
      received: () => received,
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
 * A server that answers each route after the delay given for it, at once
 * where that is zero.
 *
 * @param {Function} delayFor gives the delay in milliseconds for a route
 * @returns {Promise<object>} the server, as start() gives it
 */
const answeringServer = (delayFor) => start(http.createServer((req, res) => {
  const route = routeOf(req.url);
  req.resume();
  const answer = () => {
    if (req.socket.destroyed) {
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(ANSWERS[route]));
  };
  const delay = delayFor(route);
  if (delay === 0) {
    answer();
  } else {
    setTimeout(answer, delay);
  }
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
 * Starts several requests at once.
 *
 * @param {object} pipeline the Pipeline
 * @param {number} count how many
 * @returns {object} finished(), how many have finished, and all, a promise
 * of each request's flow data
 */
const processMany = (pipeline, count) => {
  let finished = 0;
  const processOne = async () => {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'agent');
    await flowData.process();
    finished++;
    return { flowData };
  };
  return {
    finished: () => finished,
    all: Promise.all(Array.from({ length: count }, processOne))
  };
};

/**
 * Lets everything that is ready to run do so, and what that makes ready.
 */
const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

// How many tests have ended.
let ended = 0;

/**
 * Waits until the condition holds, with only the test's own limit over it.
 * The wait stops with the test, so a test that has run out of time does
 * nothing more.
 *
 * @param {Function} condition what to wait for
 */
const until = async (condition) => {
  const endedBefore = ended;
  while (condition() === false) {
    await new Promise((resolve) => setImmediate(resolve));
    if (ended !== endedBefore) {
      throw new Error('The test ended before what it waited for.');
    }
  }
};

/**
 * Moves the clock to one millisecond before the time limit, checks that no
 * request has finished, then moves it to the limit, where the engine's own
 * timer must run.
 *
 * @param {object} clock the clock, as holdClock() gives it
 * @param {number} limit the time limit in milliseconds
 * @param {object} batch the requests, as processMany() gives them
 * @returns {Promise<Array<object>>} each request's flow data
 */
const finishAtLimit = async (clock, limit, batch) => {
  clock.advance(limit - 1);
  await settle();
  expect(batch.finished()).toBe(0);
  expect(clock.advance(1)).toBeGreaterThan(0);
  return batch.all;
};

const cloudError = (run) => String(run.flowData.errors.cloud &&
  run.flowData.errors.cloud[0] && run.flowData.errors.cloud[0].errorMessage);

let clock;

beforeEach(() => {
  clock = holdClock();
});

afterEach(() => {
  ended++;
  jest.restoreAllMocks();
});

describe('a server that never answers', () => {
  let server;

  beforeEach(async () => {
    server = await silentServer();
  });

  afterEach(async () => {
    await server.close();
  });

  /**
   * Waits for the requests of the attempt made when the engine was built to
   * reach the server, moves the clock to the time limit, and waits for them
   * to be stopped, with nothing waiting for the attempt.
   *
   * @param {number} limit the engine's time limit in milliseconds
   */
  const failBuildAttempt = async (limit) => {
    await until(() => server.accepted() === 2);
    clock.advance(limit);
    await until(() => server.open() === 0);
  };

  /**
   * Processes requests that make one more attempt between them, which fails
   * at the time limit and not before.
   *
   * @param {object} pipeline the Pipeline
   * @param {number} count how many requests
   * @param {number} limit the engine's time limit in milliseconds
   * @returns {Promise<Array<object>>} each request's flow data
   */
  const failOneAttempt = async (pipeline, count, limit) => {
    const accepted = server.accepted();
    const batch = processMany(pipeline, count);
    await until(() => server.accepted() === accepted + 2);
    const runs = await finishAtLimit(clock, limit, batch);
    // One attempt, shared by every request, so two more requests.
    expect(server.accepted()).toBe(accepted + 2);
    return runs;
  };

  test("after the build's attempt has failed, requests waiting for " +
    'discovery finish at the time limit, and the requests in flight ' +
    'are stopped', async () => {
    const { pipeline } = pipelineFor({ baseURL: server.baseURL });
    await failBuildAttempt(DEFAULT_LIMIT_MILLISECONDS);
    const runs = await failOneAttempt(
      pipeline, CONCURRENT_REQUESTS, DEFAULT_LIMIT_MILLISECONDS);
    for (const run of runs) {
      expect(cloudError(run))
        .toContain('did not complete its answer within 2 seconds');
      // The cloud engine gives the same failure, without asking again.
      expect(run.flowData.errors.device)
        .toBe(run.flowData.errors.cloud);
    }
    // Both of the attempt's requests are closed.
    await until(() => server.open() === 0);
  }, TEST_MILLISECONDS);

  test("requests that arrive during the build's attempt wait for it and " +
    'no more', async () => {
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.5
    });
    await until(() => server.accepted() === 2);
    clock.advance(200);
    const batch = processMany(pipeline, CONCURRENT_REQUESTS);
    await finishAtLimit(clock, 300, batch);
    expect(server.accepted()).toBe(2);
  }, TEST_MILLISECONDS);

  test('once enough requests have failed discovery, requests fail at once ' +
    'until the recovery period has passed, then one attempt is made',
  async () => {
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      recoverySeconds: 1.5
    });
    await failBuildAttempt(DEFAULT_LIMIT_MILLISECONDS);
    // 50 requests fail one attempt, more than the 10 that start the
    // recovery period.
    await failOneAttempt(
      pipeline, CONCURRENT_REQUESTS, DEFAULT_LIMIT_MILLISECONDS);

    // These finish with the clock held, so they wait for nothing.
    for (const [passed, left] of [[0, '1.5'], [1499, '0.0']]) {
      clock.advance(passed);
      const heldBack = await processMany(pipeline, CONCURRENT_REQUESTS).all;
      for (const run of heldBack) {
        expect(cloudError(run)).toContain(`tries them again in ${left} seconds`);
        expect(cloudError(run))
          .toContain('did not complete its answer within 2 seconds');
      }
    }
    expect(server.accepted()).toBe(4);

    clock.advance(1);
    await failOneAttempt(
      pipeline, CONCURRENT_REQUESTS, DEFAULT_LIMIT_MILLISECONDS);
  }, TEST_MILLISECONDS);

  test('a quiet engine tries discovery again after a failure, until ' +
    'failuresToEnterRecovery requests have failed', async () => {
    const { pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.3,
      failuresToEnterRecovery: 2
    });
    await failBuildAttempt(300);
    await failOneAttempt(pipeline, 1, 300);
    await failOneAttempt(pipeline, 1, 300);
    const heldBack = await processMany(pipeline, 1).all;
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
      await failBuildAttempt(300);
      for (let i = 0; i < 3; i++) {
        await failOneAttempt(pipeline, 1, 300);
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
    const runs = await finishAtLimit(
      clock, 300, processMany(pipeline, CONCURRENT_REQUESTS));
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
      await settle();
      const first = await processMany(pipeline, 1).all;
      expect(cloudError(first[0])).toContain('No data in response');
      const second = await processMany(pipeline, 1).all;
      expect(cloudError(second[0])).toContain('tries them again in');
    }, TEST_MILLISECONDS);

  test('a request client that rejects with no value fails the request',
    async () => {
      const nothing = () => Promise.reject(undefined); // eslint-disable-line prefer-promise-reject-errors
      const { pipeline } = pipelineFor({
        baseURL: server.baseURL,
        requestClient: { get: nothing, post: nothing }
      });
      const runs = await processMany(pipeline, 1).all;
      expect(runs[0].flowData.errors.cloud).toBeDefined();
    }, TEST_MILLISECONDS);

  test('the request client stops a request when its signal is aborted',
    async () => {
      const client = new RequestClient();
      const controller = new AbortController();
      const request = client.get(server.baseURL + 'evidencekeys', null,
        { signal: controller.signal });
      await until(() => server.open() === 1);
      controller.abort();
      await expect(request).rejects.toBeInstanceOf(Error);
      await until(() => server.open() === 0);
    }, TEST_MILLISECONDS);
});

describe('a server that answers after a delay', () => {
  let server;

  afterEach(async () => {
    await server.close();
  });

  test('an answer within the time limit is used', async () => {
    const delay = DEFAULT_LIMIT_MILLISECONDS - 1;
    server = await answeringServer(() => delay);
    const { pipeline } = pipelineFor({ baseURL: server.baseURL });
    const batch = processMany(pipeline, CONCURRENT_REQUESTS);
    // The two discovery requests are answered, then each data request.
    await until(() => server.received() === 2);
    clock.advance(delay);
    await until(() => server.received() === 2 + CONCURRENT_REQUESTS);
    clock.advance(delay);
    for (const run of await batch.all) {
      expect(run.flowData.errors).toEqual({});
      expect(run.flowData.device.ismobile.value).toBe(false);
    }
  }, TEST_MILLISECONDS);

  test('an answer that has arrived when a busy process reaches the limit is ' +
    'used', async () => {
    server = await answeringServer(() => 0);
    const { engine, pipeline } = pipelineFor({ baseURL: server.baseURL });
    await engine.ready();
    const batch = processMany(pipeline, 1);
    // The server has sent its answer to the third request, and the client has
    // yet to read it, when the limit passes. Holding the process gives the
    // answer time to reach the client's socket.
    await until(() => server.received() === 3);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0,
      HOLD_MILLISECONDS);
    expect(clock.advance(DEFAULT_LIMIT_MILLISECONDS)).toBeGreaterThan(0);
    const [run] = await batch.all;
    expect(run.flowData.errors).toEqual({});
    expect(run.flowData.device.ismobile.value).toBe(false);
  }, TEST_MILLISECONDS);

  test('a data request answered after the time limit fails at the limit, ' +
    'and is stopped', async () => {
    server = await answeringServer((route) => route === 'json' ? 501 : 0);
    const { engine, pipeline } = pipelineFor({
      baseURL: server.baseURL,
      timeoutSeconds: 0.5
    });
    await engine.ready();
    const batch = processMany(pipeline, CONCURRENT_REQUESTS);
    await until(() => server.received() === 2 + CONCURRENT_REQUESTS);
    const runs = await finishAtLimit(clock, 500, batch);
    for (const run of runs) {
      expect(cloudError(run))
        .toContain('did not complete its answer within 0.5 seconds');
    }
    await until(() => server.open() === 0);
  }, TEST_MILLISECONDS);

  test('a data request whose connection closes part way through the ' +
    'answer fails', async () => {
    server = await start(http.createServer((req, res) => {
      const route = routeOf(req.url);
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (route === 'json') {
        res.write('{"device": ', () => req.socket.end());
        return;
      }
      res.end(JSON.stringify(ANSWERS[route]));
    }));
    const { engine, pipeline } = pipelineFor({ baseURL: server.baseURL });
    await engine.ready();
    // It finishes with the clock held, so it doesn't wait for the limit.
    const runs = await processMany(pipeline, 1).all;
    expect(runs[0].flowData.errors.cloud).toBeDefined();
    expect(cloudError(runs[0])).not.toContain('did not complete its answer');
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
