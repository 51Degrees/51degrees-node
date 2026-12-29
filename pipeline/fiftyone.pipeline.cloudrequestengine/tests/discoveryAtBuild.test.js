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

// The Cloud Request Engine makes both discovery requests when it is built,
// so that a built engine is ready to process (cloud-request-engine.md line
// 241). A transient failure then, being no answer, a 5xx or a 429 (rate
// limiting, RFC 6585 section 4), does not fail the build. The engine logs a warning and tries discovery again on first
// use (lines 259 to 264).

const path = require('path');
const MockRequestClient = require('./classes/mockRequestClient');
const CloudRequestEngine = require('../cloudRequestEngine');
const PipelineBuilder = require(
  path.resolve(__dirname, '../../fiftyone.pipeline.core/pipelineBuilder'));

const RESOURCE_KEY = 'AAAAAAAAAAAA';
const BASE_URL = 'https://cloud.example/api/v4/';

// Both discovery requests, by the last part of their address.
const DISCOVERY = ['accessibleproperties', 'evidencekeys'];

// What the request client gives for a request that got no answer, and for
// a 5xx, a 429 and a 4xx answer.
const NO_ANSWER = { content: 'connect ECONNREFUSED 192.0.2.1:443' };
const UNAVAILABLE = { statusCode: 503, headers: {}, content: 'Unavailable' };
const RATE_LIMITED = {
  statusCode: 429,
  headers: { 'retry-after': '30' },
  content: 'Too Many Requests'
};
const REFUSED = {
  statusCode: 403,
  headers: {},
  content: JSON.stringify({ errors: ['The resource key is not valid.'] })
};

// A stand-in cloud service that records each discovery request and fails
// the first ones, as many as it is told, with the failure given.
class CountingClient extends MockRequestClient {
  constructor (failures = 0, failure = undefined) {
    super();
    this.requests = [];
    this.failures = failures;
    this.failure = failure;
  }

  get (url, origin) {
    this.requests.push(url.replace(BASE_URL, '').split('?')[0]);
    if (this.failures > 0) {
      this.failures -= 1;
      return Promise.reject(this.failure);
    }
    return super.get(url, origin);
  }
}

const engineFor = (requestClient) => new CloudRequestEngine({
  resourceKey: RESOURCE_KEY,
  baseURL: BASE_URL,
  requestClient
});

/**
 * A Pipeline holding the engine, which records what it logs rather than
 * throwing a processing error.
 *
 * @param {CloudRequestEngine} engine the engine
 * @returns {object} the Pipeline and the warnings and errors it logs
 */
const pipelineFor = (engine) => {
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false,
    suppressProcessExceptions: true
  }).add(engine).build();
  const logged = { warn: [], error: [] };
  const text = (message) => typeof message === 'string'
    ? message
    : JSON.stringify(message);
  pipeline.on('warn', (message) => logged.warn.push(text(message)));
  pipeline.on('error', (message) => logged.error.push(text(message)));
  return { pipeline, logged };
};

// Lets the stand-in's answers, and all that follows from them, finish.
const settle = () => new Promise((resolve) => setImmediate(resolve));

const processOne = async (pipeline) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.user-agent', 'agent');
  await flowData.process();
  return flowData;
};

test('both discovery requests are made when the engine is built', () => {
  const client = new CountingClient();
  engineFor(client);
  expect(client.requests.sort()).toEqual(DISCOVERY);
});

test('a built engine is ready before it first processes', async () => {
  const engine = engineFor(new CountingClient());
  pipelineFor(engine);
  await settle();
  expect(engine.keysAndPropertiesFetched).toBe(true);
  expect(Object.keys(engine.flowElementProperties)).toEqual(['device']);
  expect(engine.evidenceKeyFilter.filterEvidenceKey('header.user-agent'))
    .toBeTruthy();
  expect(engine.evidenceKeyFilter.filterEvidenceKey('header.anything'))
    .toBeFalsy();
});

test('a process that starts while discovery is under way waits for it ' +
  'rather than asking again', async () => {
  const client = new CountingClient();
  const { pipeline, logged } = pipelineFor(engineFor(client));
  const first = await processOne(pipeline);
  const second = await processOne(pipeline);
  expect(Object.keys(first.errors)).toEqual([]);
  expect(Object.keys(second.errors)).toEqual([]);
  expect(client.requests.sort()).toEqual(DISCOVERY);
  expect(logged).toEqual({ warn: [], error: [] });
});

describe.each([
  ['no answer', NO_ANSWER, 'ECONNREFUSED'],
  ['a 5xx answer', UNAVAILABLE, '503'],
  ['a 429 answer', RATE_LIMITED, '429']
])('after %s to discovery when the engine is built', (name, failure, says) => {
  test('the build completes and the engine logs one warning', async () => {
    const { logged } = pipelineFor(engineFor(new CountingClient(2, failure)));
    await settle();
    expect(logged.error).toEqual([]);
    expect(logged.warn).toHaveLength(1);
    expect(logged.warn[0]).toContain('tried again');
    expect(logged.warn[0]).toContain(says);
  });

  test('the first process tries discovery again', async () => {
    const client = new CountingClient(2, failure);
    const { pipeline, logged } = pipelineFor(engineFor(client));
    await settle();
    const flowData = await processOne(pipeline);
    expect(Object.keys(flowData.errors)).toEqual([]);
    expect(client.requests.sort()).toEqual(
      ['accessibleproperties', 'accessibleproperties', 'evidencekeys',
        'evidencekeys']);
    expect(logged.error).toEqual([]);
  });
});

test('a process that starts while a failing attempt is under way gives its ' +
  'failure rather than asking again', async () => {
  const client = new CountingClient(2, REFUSED);
  const { pipeline } = pipelineFor(engineFor(client));
  const flowData = await processOne(pipeline);
  expect(Object.keys(flowData.errors)).toEqual(['cloud']);
  expect(String(flowData.errors.cloud[0].errorMessage))
    .toContain('The resource key is not valid.');
  expect(client.requests.sort()).toEqual(DISCOVERY);
});

test('a failure that arrives before the engine is in a Pipeline is logged ' +
  'by its first process', async () => {
  const engine = engineFor(new CountingClient(2, UNAVAILABLE));
  await settle();
  const { pipeline, logged } = pipelineFor(engine);
  expect(logged.warn).toEqual([]);
  const flowData = await processOne(pipeline);
  expect(Object.keys(flowData.errors)).toEqual([]);
  expect(logged.warn).toHaveLength(1);
  expect(logged.warn[0]).toContain('503');
  await processOne(pipeline);
  expect(logged.warn).toHaveLength(1);
});

test('a 4xx answer to discovery when the engine is built is logged as an ' +
  'error, not a warning', async () => {
  const { logged } = pipelineFor(engineFor(new CountingClient(2, REFUSED)));
  await settle();
  expect(logged.warn).toEqual([]);
  expect(logged.error).toHaveLength(1);
  expect(logged.error[0]).toContain('The resource key is not valid.');
});

describe('buildAsync', () => {
  // A builder for the engine, whose Pipeline's log is written to the console
  // where nothing listens to it.
  const builderFor = (engine) => new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  }).add(engine);

  let consoleError;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  test('gives a Pipeline whose engine is ready', async () => {
    const engine = engineFor(new CountingClient());
    const pipeline = await builderFor(engine).buildAsync();
    expect(pipeline.flowElements.cloud).toBe(engine);
    expect(engine.keysAndPropertiesFetched).toBe(true);
  });

  test('fails on a 4xx answer to discovery, which is not logged',
    async () => {
      const error = await builderFor(
        engineFor(new CountingClient(2, REFUSED))).buildAsync()
        .then(() => undefined, (e) => e);
      await settle();
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toContain('The resource key is not valid.');
      expect(error.errors[0].httpStatusCode).toBe(403);
      expect(consoleError).not.toHaveBeenCalled();
    });

  test('fails with the text of an error the request client throws itself',
    async () => {
      const client = new CountingClient();
      client.get = () => { throw new Error('No client.'); };
      const error = await builderFor(engineFor(client)).buildAsync()
        .then(() => undefined, (e) => e);
      expect(error.message).toContain('No client.');
      error.errors.forEach((one) => expect(one).toBeInstanceOf(Error));
    });

  test('fails on a 4xx answer that arrived before the build', async () => {
    const engine = engineFor(new CountingClient(2, REFUSED));
    await settle();
    await expect(builderFor(engine).buildAsync())
      .rejects.toThrow('The resource key is not valid.');
  });

  test.each([
    ['no answer', NO_ANSWER], ['a 503', UNAVAILABLE], ['a 429', RATE_LIMITED]
  ])('does not fail on %s, and the first process tries again',
    async (name, failure) => {
      const engine = engineFor(new CountingClient(2, failure));
      const pipeline = await builderFor(engine).buildAsync();
      expect(engine.keysAndPropertiesFetched).toBe(false);
      await processOne(pipeline);
      expect(engine.keysAndPropertiesFetched).toBe(true);
    });
});
