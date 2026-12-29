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

// The Cloud Request Engine redeems a sealed Human Confidence result in its
// JSON call, as human-confidence.md sets out. Each test drives a stand-in
// for the cloud service, so no network is touched.

const { spawnSync } = require('child_process');
const path = require('path');
const util = require('util');
const {
  PipelineBuilder,
  FlowElement,
  BasicListEvidenceKeyFilter
} = require('fiftyone.pipeline.core');
const { LruCache } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');
const DerivedCloudEngine = require('../derivedCloudEngine');
const errorMessages = require('../errorMessages');
const hiding = require('../hiding');
const humanConfidence = require('../humanConfidence');

const RESOURCE = 'AQTestResourceKey';
const LICENSE = 'TESTLICENSEKEYNOTREAL1234';
const SEALED = 'sealedResultNotReal_0123456789-abcdef';

// The keys the stand-in accepts. It lists query.humanconfidence, as the
// cloud service does, so the engine's own filter accepts the sealed result
// and the request can carry it.
const KEYS = ['header.user-agent', 'query.humanconfidence'];

const PROPERTIES = {
  Products: {
    derived: {
      DataTier: 'CloudV5Bespoke',
      Properties: [
        { Name: 'HumanConfidence', Type: 'String', Category: 'Bot' },
        { Name: 'HumanConfidenceSource', Type: 'String', Category: 'Bot' }
      ]
    }
  }
};

// A response that redeemed a sealed result to High, with the browser tests.
const REDEEMED = {
  derived: { humanconfidence: 'High', humanconfidencesource: 'Active' }
};

// A response that redeemed a sealed result to Low, from the request alone.
const REDEEMED_PASSIVE = {
  derived: { humanconfidence: 'Low', humanconfidencesource: 'Passive' }
};

// The remote server's answer where a sealed result was not redeemed, as
// recorded from it. The package passes the null reason on unchanged.
const EXPIRED_REASON = 'No value: the sealed result expired. Redeem it ' +
  'within 10 seconds of it being made.';
const NOT_REDEEMED = {
  derived: {
    humanconfidence: 'Medium',
    humanconfidencesource: null,
    humanconfidencesourcenullreason: EXPIRED_REASON
  }
};

// The package's own messages for a sealed result that was not redeemed,
// written out so a change to any of them fails here.
const REASONS = {
  nothingRedeems: 'No value: nothing in the Pipeline redeems the sealed ' +
    'result. Add a Cloud Request Engine with a License Key valid for Human ' +
    'Confidence, as the package documentation shows.',
  noLicenseKey: 'No value: the Cloud Request Engine has no License Key. ' +
    'Give it a License Key valid for Human Confidence.',
  noTransaction: 'No value: no transaction is kept for this page. Send the ' +
    'sealed result once, with its page id, to the server that served the ' +
    'page.',
  noRequest: 'No value: the Cloud Request Engine made no request, because ' +
    'it is in a recovery period. Try again later.',
  requestFailed: 'No value: the request to the remote server failed or ' +
    'timed out. Check the connection to the remote server and try again.',
  notCovered: 'No value: the License Key does not cover HumanConfidence. ' +
    'Use a License Key valid for Human Confidence.',
  noValue: 'No value: the remote server returned no HumanConfidence. Check ' +
    'that the cloud endpoint supports Human Confidence.',
  valueNotKnown: 'No value: the remote server returned a HumanConfidence ' +
    'this package does not know. Update the package.',
  noSource: 'No value: the remote server returned a HumanConfidenceSource ' +
    'this package does not know. Update the package.'
};

/**
 * A stand-in for the cloud service that keeps each request it is sent.
 */
class Cloud {
  /**
   * Makes the stand-in.
   *
   * @param {object} [options] options
   * @param {Function|object|string} [options.answer] the response to a JSON
   * call, or a function of the call's content that gives it
   * @param {*} [options.postFailure] what a JSON call rejects with
   * @param {*} [options.getFailure] what a discovery request rejects with
   * @param {Array<string>} [options.keys] the evidencekeys answer
   */
  constructor ({
    answer = REDEEMED,
    postFailure,
    getFailure,
    keys = KEYS
  } = {}) {
    this.answer = answer;
    this.keys = keys;
    this.postFailure = postFailure;
    this.getFailure = getFailure;
    this.posts = [];
    this.gets = [];
  }

  post (url, content) {
    if (url.includes('accessibleproperties')) {
      return Promise.resolve(JSON.stringify(PROPERTIES));
    }
    this.posts.push({ url, content: Object.assign({}, content) });
    if (this.postFailure !== undefined) {
      return Promise.reject(this.postFailure);
    }
    const answer = typeof this.answer === 'function'
      ? this.answer(content)
      : this.answer;
    return Promise.resolve(
      typeof answer === 'string' ? answer : JSON.stringify(answer));
  }

  get (url) {
    this.gets.push(url);
    if (this.getFailure !== undefined) {
      return Promise.reject(this.getFailure);
    }
    return Promise.resolve(JSON.stringify(
      url.includes('evidencekeys') ? this.keys : PROPERTIES));
  }
}

/**
 * A Pipeline with a Cloud Request Engine and the derived cloud engine.
 *
 * @param {object} [options] options
 * @param {Cloud} [options.cloud] the stand-in for the cloud service
 * @param {string} [options.licenseKey] the License Key to configure
 * @param {object} [options.cache] the Cloud Request Engine's cache
 * @param {Array<string>} [options.requestedProperties] the configured list
 * @param {number} [options.recoverySeconds] the recovery period
 * @param {number} [options.failuresToEnterRecovery] the failed requests
 * that start the recovery period
 * @returns {object} the engine, the pipeline, the stand-in and the logs
 */
function build ({
  cloud = new Cloud(),
  licenseKey = LICENSE,
  cache,
  requestedProperties,
  recoverySeconds,
  failuresToEnterRecovery
} = {}) {
  const engine = new CloudRequestEngine({
    resourceKey: RESOURCE,
    licenseKey,
    requestedProperties,
    requestClient: cloud,
    cache,
    recoverySeconds,
    failuresToEnterRecovery
  });
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  }).add(engine).add(new DerivedCloudEngine()).build();
  const logs = [];
  for (const level of ['error', 'warn', 'info', 'debug']) {
    pipeline.on(level, (message) => logs.push(message));
  }
  return { engine, pipeline, cloud, logs };
}

/**
 * Starts the recovery period of a Pipeline whose stand-in cloud fails
 * discovery. The first request waits for the build's attempt, which does
 * not count, and the second's own failed attempt starts it.
 *
 * @param {object} pipeline the pipeline
 * @returns {Promise<void>} once the period has started
 */
async function startRecovery (pipeline) {
  for (let i = 0; i < 2; i++) {
    await run(pipeline, { 'header.user-agent': 'Mozilla/5.0 (test)' });
  }
}

/**
 * Processes a Flow Data with the evidence given.
 *
 * @param {object} pipeline the pipeline
 * @param {object} evidence the evidence
 * @returns {Promise<object>} the Flow Data and what processing rejected
 * with, if anything
 */
async function run (pipeline, evidence) {
  const flowData = pipeline.createFlowData();
  for (const [key, value] of Object.entries(evidence)) {
    flowData.evidence.add(key, value);
  }
  const rejection = await flowData.process().then(
    () => undefined, (error) => error);
  return { flowData, rejection };
}

/**
 * A Pipeline of the derived cloud engine alone, with no Cloud Request
 * Engine. Process exceptions are not suppressed, so any error rejects.
 *
 * @returns {object} the pipeline
 */
function withoutRequestEngine () {
  return new PipelineBuilder({
    addJavaScriptBuilder: false,
    suppressProcessExceptions: false
  }).add(new DerivedCloudEngine()).build();
}

/**
 * Counts the HTTP and HTTPS requests made until restore is called.
 *
 * @returns {Function} gives the count, with restore to stop counting
 */
function watchRequests () {
  const spies = [require('http'), require('https')].flatMap((module) =>
    ['request', 'get'].map((name) => jest.spyOn(module, name)));
  const count = () => spies.reduce((all, spy) => all + spy.mock.calls.length, 0);
  count.restore = () => spies.forEach((spy) => spy.mockRestore());
  return count;
}

/**
 * The evidence of a request that carries a sealed result for a page the
 * engine started.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {object} [more] more evidence
 * @returns {{evidence: object, transaction: string}} the evidence, and the
 * transaction the engine kept for the page
 */
function sealedRequest (engine, more = {}) {
  const { page, script } = engine.newHumanConfidencePage();
  return {
    evidence: Object.assign({
      'header.user-agent': 'Mozilla/5.0 (test)',
      'query.humanconfidence': SEALED,
      'query.humanconfidencepage': page
    }, more),
    transaction: new URL(script).searchParams.get('transaction')
  };
}

/**
 * The two Properties as a read gives them.
 *
 * @param {object} flowData the processed Flow Data
 * @returns {object} each Property's value, or its message where it has none
 */
function read (flowData) {
  const shown = (name) => {
    const property = flowData.derived[name];
    return property.hasValue ? property.value : { none: property.noValueMessage };
  };
  return {
    HumanConfidence: shown('humanconfidence'),
    HumanConfidenceSource: shown('humanconfidencesource')
  };
}

/**
 * The two Properties as a read gives them for a sealed result that was not
 * redeemed.
 *
 * @param {string} reason the message HumanConfidenceSource gives
 * @returns {object} the Properties
 */
const notRedeemed = (reason) => ({
  HumanConfidence: 'Medium',
  HumanConfidenceSource: { none: reason }
});

describe('a sealed Human Confidence result', () => {
  test.each([
    ['High and Active', REDEEMED],
    ['Low and Passive', REDEEMED_PASSIVE]
  ])('that redeems gives the Value and source in the response, %s',
    async (name, answer) => {
      const { engine, pipeline, cloud } = build({
        cloud: new Cloud({ answer })
      });
      const { evidence, transaction } = sealedRequest(engine);
      const { flowData, rejection } = await run(pipeline, evidence);

      expect(rejection).toBeUndefined();
      expect(read(flowData)).toEqual({
        HumanConfidence: answer.derived.humanconfidence,
        HumanConfidenceSource: answer.derived.humanconfidencesource
      });
      // Redeemed through the JSON call, and through nothing else.
      expect(cloud.posts).toHaveLength(1);
      expect(cloud.posts[0].url).toBe(
        'https://cloud.51degrees.com/api/v4/' + RESOURCE + '.json');
      expect(cloud.gets.some((url) => /redeem/i.test(url))).toBe(false);
      expect(cloud.posts[0].content).toMatchObject({
        humanconfidence: SEALED,
        transaction,
        license: LICENSE,
        values: 'derived.HumanConfidence,derived.HumanConfidenceSource'
      });
    });

  test('adds only the name the configured list lacks', async () => {
    const { engine, pipeline, cloud } = build({
      requestedProperties: ['Derived.HumanConfidenceSource']
    });
    await run(pipeline, sealedRequest(engine).evidence);

    expect(cloud.posts[0].content.values).toBe(
      'Derived.HumanConfidenceSource,derived.HumanConfidence');
  });

  test('names both Properties beside the configured list, and reports ' +
    'only the configured names the answer left out', async () => {
    // An answer that holds neither name, so a report made for the list the
    // call sent would name both.
    const cloud = new Cloud({ answer: { derived: {} } });
    const { engine, pipeline, logs } = build({
      cloud, requestedProperties: ['device.ismobile']
    });
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);
    await run(pipeline, { 'header.user-agent': 'Mozilla/5.0 (test)' });

    expect(cloud.posts.map((post) => post.content.values)).toEqual([
      'device.ismobile,derived.HumanConfidence,derived.HumanConfidenceSource',
      'device.ismobile'
    ]);
    expect(read(flowData)).toEqual(notRedeemed(REASONS.noValue));
    const reports = logs.filter((log) => /did not return/.test(String(log)));
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('device.ismobile');
    expect(reports[0]).not.toContain('HumanConfidence');
  });

  test('is sent to the cloud with one transaction, the one the engine ' +
    'kept, when the Evidence holds a transaction and a challenge',
  async () => {
    const { engine, pipeline, cloud } = build();
    const { evidence, transaction } = sealedRequest(engine, {
      'query.transaction': 'fromTheRequest',
      'header.Transaction': 'fromAHeader',
      'cookie.CHALLENGE': 'fromACookie',
      'query.challenge': 'olderName'
    });
    await run(pipeline, evidence);

    const names = Object.keys(cloud.posts[0].content);
    expect(names.filter((name) => /^(transaction|challenge)$/i.test(name)))
      .toEqual(['transaction']);
    expect(cloud.posts[0].content.transaction).toBe(transaction);
  });

  test('is redeemed with the configured License Key and never one from ' +
    'Evidence', async () => {
    const { engine, pipeline, cloud } = build();
    const { evidence } = sealedRequest(engine, {
      'query.license': 'EVIDENCELICENSEKEY',
      'header.licence': 'EVIDENCELICENCEKEY'
    });
    await run(pipeline, evidence);

    const content = cloud.posts[0].content;
    expect(Object.keys(content).filter((name) => /^licen[cs]e$/i.test(name)))
      .toEqual(['license']);
    expect(content.license).toBe(LICENSE);
  });

  test('read twice makes one request to the cloud service', async () => {
    const { engine, pipeline, cloud } = build();
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    const first = flowData.derived.humanconfidence.value;
    const second = flowData.derived.humanconfidence.value;
    expect([first, second]).toEqual(['High', 'High']);
    expect(cloud.posts).toHaveLength(1);
  });

  test('is neither served from nor stored in a cache', async () => {
    const cloud = new Cloud({
      answer: (content) => content.humanconfidence === undefined
        ? { derived: { humanconfidence: 'Low', humanconfidencesource: 'Passive' } }
        : REDEEMED
    });
    const { engine, pipeline } = build({
      cloud, cache: new LruCache({ size: 10 })
    });
    await engine.ready();
    const plain = { 'header.user-agent': 'Mozilla/5.0 (test)' };

    // Stored: a request with no sealed result.
    await run(pipeline, plain);
    expect(cloud.posts).toHaveLength(1);

    // Not served: the same evidence with a sealed result goes to the cloud.
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);
    expect(cloud.posts).toHaveLength(2);
    expect(read(flowData).HumanConfidence).toBe('High');

    // Not stored: the next plain request is served the first answer.
    const { flowData: after } = await run(pipeline, plain);
    expect(cloud.posts).toHaveLength(2);
    expect(read(after)).toEqual(
      { HumanConfidence: 'Low', HumanConfidenceSource: 'Passive' });
  });

  test('gives a new transaction to each page', () => {
    const { engine } = build();
    const pages = [];
    for (let i = 0; i < 50; i++) {
      pages.push(engine.newHumanConfidencePage());
    }
    const transactions = pages.map(
      ({ script }) => new URL(script).searchParams.get('transaction'));
    expect(new Set(transactions).size).toBe(50);
    expect(new Set(pages.map(({ page }) => page)).size).toBe(50);
    for (const { page, script } of pages) {
      expect(script).not.toContain(page);
      expect(script.startsWith(
        'https://cloud.51degrees.com/api/v4/' + RESOURCE + '.js?')).toBe(true);
    }
  });

  test('gives the consumer no accessor for the transaction', async () => {
    const { engine, pipeline } = build();
    const { evidence, transaction } = sealedRequest(engine);
    const { flowData } = await run(pipeline, evidence);

    // Everything reachable from the engine and the Flow Data, but not the
    // stand-in, which keeps what it was sent.
    engine.requestClient = undefined;
    const everything = util.inspect(
      [engine, flowData.derived, flowData.cloud, flowData.errors],
      { depth: 6, showHidden: true });
    expect(everything).not.toContain(transaction);
    expect(everything).not.toContain(SEALED);
  });
});

// Only a query.humanconfidence that is not blank is a sealed result. A value
// anywhere else is neither sent nor redeemed, and the request's own
// transaction and challenge stay out of the call.
describe('a sealed result under another key', () => {
  test.each([
    ['a header', { 'header.humanconfidence': SEALED }],
    ['a cookie', { 'cookie.HumanConfidence': SEALED }],
    ['server.', { 'server.humanconfidence': SEALED }],
    ['no prefix', { humanconfidence: SEALED }],
    ['a header, beside an empty query value', {
      'query.humanconfidence': '',
      'header.humanconfidence': SEALED
    }]
  ])('in %s is not sent, redeemed or cached', async (name, more) => {
    // The stand-in redeems whatever it is sent as humanconfidence.
    const cloud = new Cloud({
      answer: (content) => content.humanconfidence === undefined
        ? { derived: { humanconfidence: 'Low', humanconfidencesource: 'Passive' } }
        : REDEEMED
    });
    const { engine, pipeline } = build({
      cloud, cache: new LruCache({ size: 10 })
    });
    const { page } = engine.newHumanConfidencePage();
    const plain = { 'header.user-agent': 'Mozilla/5.0 (test)' };
    const { flowData } = await run(pipeline, Object.assign({
      'query.humanconfidencepage': page,
      'query.transaction': 'fromThePage',
      'header.transaction': 'fromAHeader',
      'cookie.challenge': 'fromACookie'
    }, plain, more));

    expect(cloud.posts).toHaveLength(1);
    const sent = Object.keys(cloud.posts[0].content).filter((key) =>
      /^(humanconfidence|transaction|challenge)$/i.test(key));
    expect(sent).toEqual([]);
    expect(read(flowData)).toEqual(
      { HumanConfidence: 'Low', HumanConfidenceSource: 'Passive' });

    // The value sends a request around the cache, and others still use it.
    for (const [evidence, posts] of [[more, 2], [{}, 3], [{}, 3], [more, 4]]) {
      const { flowData: after } = await run(pipeline,
        Object.assign({}, plain, evidence));
      expect(cloud.posts).toHaveLength(posts);
      expect(read(after)).toEqual(
        { HumanConfidence: 'Low', HumanConfidenceSource: 'Passive' });
    }
  });
});

// A query.humanconfidence that is empty or only white space, as .NET's
// String.IsNullOrWhiteSpace has it, is not a sealed result, as for the
// cloud service.
describe('a blank query.humanconfidence', () => {
  // The stand-in redeems whatever it is sent as humanconfidence, and gives
  // the Passive value otherwise.
  const passiveOrRedeemed = () => new Cloud({
    answer: (content) => content.humanconfidence === undefined
      ? { derived: { humanconfidence: 'Low', humanconfidencesource: 'Passive' } }
      : REDEEMED
  });
  const plain = { 'header.user-agent': 'Mozilla/5.0 (test)' };

  test.each([
    ['one space', ' '],
    ['a tab and a space', '\t ']
  ])('of %s is not sent, uses no transaction, and reads as a request with ' +
    'no sealed result', async (name, blank) => {
    const cloud = passiveOrRedeemed();
    const { engine, pipeline } = build({ cloud });
    const { page, script } = engine.newHumanConfidencePage();
    const transaction = new URL(script).searchParams.get('transaction');

    const { flowData: none } = await run(pipeline, plain);
    const { flowData, rejection } = await run(pipeline, Object.assign({
      'query.humanconfidence': blank,
      'query.humanconfidencepage': page
    }, plain));

    expect(rejection).toBeUndefined();
    expect(cloud.posts).toHaveLength(2);
    const sent = Object.keys(cloud.posts[1].content).filter((key) =>
      /^(humanconfidence|transaction|challenge)$/i.test(key));
    expect(sent).toEqual([]);
    expect(cloud.posts[1].content).toEqual(cloud.posts[0].content);
    expect(read(flowData)).toEqual(read(none));
    expect(read(flowData)).toEqual(
      { HumanConfidence: 'Low', HumanConfidenceSource: 'Passive' });

    // The page's transaction is still there for its sealed result.
    const { flowData: sealed } = await run(pipeline, Object.assign({
      'query.humanconfidence': SEALED,
      'query.humanconfidencepage': page
    }, plain));
    expect(cloud.posts).toHaveLength(3);
    expect(cloud.posts[2].content).toMatchObject(
      { humanconfidence: SEALED, transaction });
    expect(read(sealed)).toEqual(
      { HumanConfidence: 'High', HumanConfidenceSource: 'Active' });
  });

  test.each([
    ['query.humanconfidence', ''],
    ['query.humanconfidence', ' '],
    ['header.humanconfidence', '\t '],
    ['query.transaction', ''],
    ['cookie.challenge', ' ']
  ])('in %s, being %j, leaves a request to use the cache', async (key, value) => {
    const cloud = passiveOrRedeemed();
    const { pipeline } = build({ cloud, cache: new LruCache({ size: 10 }) });
    for (let i = 0; i < 2; i++) {
      await run(pipeline, Object.assign({ [key]: value }, plain));
    }
    expect(cloud.posts).toHaveLength(1);
  });

  test('is not a real-looking sealed value, which is sent and redeemed',
    async () => {
      const cloud = passiveOrRedeemed();
      const { engine, pipeline } = build({ cloud });
      const { evidence, transaction } = sealedRequest(engine);
      const { flowData } = await run(pipeline, evidence);

      expect(cloud.posts).toHaveLength(1);
      expect(cloud.posts[0].content).toMatchObject(
        { humanconfidence: SEALED, transaction, license: LICENSE });
      expect(read(flowData)).toEqual(
        { HumanConfidence: 'High', HumanConfidenceSource: 'Active' });
    });

  test.each([
    ['one space', ' '],
    ['a tab and a space', '\t ']
  ])('of %s, with no Cloud Request Engine, gives no value and the reason',
    async (name, blank) => {
      const { flowData, rejection } = await run(withoutRequestEngine(),
        Object.assign({ 'query.humanconfidence': blank }, plain));

      expect(rejection).toBeUndefined();
      for (const wanted of ['HumanConfidence', 'HumanConfidenceSource']) {
        const property = flowData.derived[wanted.toLowerCase()];
        expect(property.hasValue).toBe(false);
        expect(property.noValueMessage).toBe(util.format(
          errorMessages.missingPropertyNoCloudRequestEngine, wanted, 'derived'));
      }
    });

  // Every character .NET's Char.IsWhiteSpace counts, and some it doesn't.
  const evidenceOf = (value) => ({
    getAll: () => ({ 'query.humanconfidence': value })
  });
  const dotNetWhiteSpace = [
    0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x20, 0x85, 0xA0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    0x2007, 0x2008, 0x2009, 0x200A, 0x2028, 0x2029, 0x202F,
    0x205F, 0x3000
  ].map((code) => String.fromCharCode(code));

  test('is any run of the characters .NET counts as white space', () => {
    expect(dotNetWhiteSpace.filter((space) =>
      humanConfidence.sealedResult(evidenceOf(space + space)) !== undefined))
      .toEqual([]);
    expect(humanConfidence.sealedResult(evidenceOf(dotNetWhiteSpace.join(''))))
      .toBeUndefined();
  });

  test.each([
    ['a zero width no-break space', String.fromCharCode(0xFEFF)],
    ['a zero width space', String.fromCharCode(0x200B)],
    ['a sealed value with spaces round it', ' ' + SEALED + ' ']
  ])('is not %s, which is sent as it arrived', (name, value) => {
    expect(humanConfidence.sealedResult(evidenceOf(value))).toBe(value);
  });
});

// Each case in "Where the sealed result is not redeemed" gives Medium and
// no source, with the message for that case, and the read adds no error of
// its own.
describe('a sealed Human Confidence result not redeemed', () => {
  /**
   * Checks the two Properties are Medium and no source with the message,
   * that reading them does not throw, that no error is the derived
   * engine's, and that no status Property is added.
   *
   * @param {object} flowData the processed Flow Data
   * @param {string} reason the message HumanConfidenceSource gives
   */
  const expectNotRedeemed = (flowData, reason) => {
    expect(() => flowData.derived.humanconfidence).not.toThrow();
    expect(() => flowData.derived.humanconfidencesource).not.toThrow();
    expect(read(flowData)).toEqual(notRedeemed(reason));
    expect(Object.keys(flowData.errors || {})).not.toContain('derived');
    expect(Object.keys(flowData.derived.contents)
      .filter((key) => /status|redeem/i.test(key))).toEqual([]);
  };

  test('where the engine has no License Key, and the sealed result is not ' +
    'sent', async () => {
    const { engine, pipeline, cloud } = build({ licenseKey: '' });
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expectNotRedeemed(flowData, REASONS.noLicenseKey);
    expect(cloud.posts).toHaveLength(1);
    expect(cloud.posts[0].content.humanconfidence).toBeUndefined();
    expect(cloud.posts[0].content.transaction).toBeUndefined();
  });

  test('where the request names no page', async () => {
    const { engine, pipeline, cloud } = build();
    const { evidence } = sealedRequest(engine);
    delete evidence['query.humanconfidencepage'];
    const { flowData } = await run(pipeline, evidence);

    expectNotRedeemed(flowData, REASONS.noTransaction);
    expect(cloud.posts[0].content.humanconfidence).toBeUndefined();
  });

  test('where the request names a page the engine did not start',
    async () => {
      const { engine, pipeline, cloud } = build();
      const { evidence } = sealedRequest(engine, {
        'query.humanconfidencepage': 'notAPageTheEngineStarted'
      });
      const { flowData } = await run(pipeline, evidence);

      expectNotRedeemed(flowData, REASONS.noTransaction);
      expect(cloud.posts[0].content.humanconfidence).toBeUndefined();
    });

  test('where the page\'s transaction was used before', async () => {
    const { engine, pipeline, cloud } = build();
    const { evidence } = sealedRequest(engine);
    const first = await run(pipeline, evidence);
    const second = await run(pipeline, evidence);

    expect(read(first.flowData).HumanConfidence).toBe('High');
    expectNotRedeemed(second.flowData, REASONS.noTransaction);
    expect(cloud.posts[1].content.humanconfidence).toBeUndefined();
    expect(cloud.posts[1].content.transaction).toBeUndefined();
  });

  test('where the page\'s transaction has been kept longer than ten minutes',
    async () => {
      const { engine, pipeline, cloud } = build();
      await engine.ready();
      const start = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
      try {
        const { evidence } = sealedRequest(engine);
        clock.mockReturnValue(start + 10 * 60 * 1000 + 1);
        const { flowData } = await run(pipeline, evidence);

        expectNotRedeemed(flowData, REASONS.noTransaction);
        expect(cloud.posts[0].content.humanconfidence).toBeUndefined();
        expect(cloud.posts[0].content.transaction).toBeUndefined();
      } finally {
        clock.mockRestore();
      }
    });

  test('where the Pipeline has no Cloud Request Engine, and no request is ' +
    'made', async () => {
    const pipeline = withoutRequestEngine();
    const requests = watchRequests();
    try {
      const { flowData, rejection } = await run(pipeline, {
        'header.user-agent': 'Mozilla/5.0 (test)',
        'query.humanconfidence': SEALED,
        'query.humanconfidencepage': 'anyPage'
      });

      expect(rejection).toBeUndefined();
      expectNotRedeemed(flowData, REASONS.nothingRedeems);
      expect(flowData.errors || {}).toEqual({});
      expect(flowData.tryGet('cloud')).toBeUndefined();
      expect(requests()).toBe(0);
    } finally {
      requests.restore();
    }
  });

  // A Flow Data for which nothing noted a reason is one nothing in the
  // Pipeline redeemed.
  test('where nothing noted a reason, as nothing in the Pipeline redeems',
    () => {
      expect(humanConfidence.notRedeemedReason({}))
        .toBe(REASONS.nothingRedeems);
    });

  test('in a recovery period, as one, and the page keeps its transaction',
    async () => {
      const cloud = new Cloud({ getFailure: new Error('unreachable') });
      const { engine, pipeline } = build({
        cloud,
        recoverySeconds: 0.3,
        failuresToEnterRecovery: 1
      });
      await startRecovery(pipeline);
      const { evidence, transaction } = sealedRequest(engine);

      const { flowData } = await run(pipeline, evidence);
      expectNotRedeemed(flowData, REASONS.noRequest);
      expect(cloud.posts).toHaveLength(0);

      cloud.getFailure = undefined;
      await new Promise((resolve) => setTimeout(resolve, 400));
      const later = await run(pipeline, evidence);
      expect(read(later.flowData)).toEqual({
        HumanConfidence: REDEEMED.derived.humanconfidence,
        HumanConfidenceSource: REDEEMED.derived.humanconfidencesource
      });
      expect(cloud.posts[0].content).toMatchObject({ transaction });
    });

  test.each([
    ['no License Key', '', REASONS.noLicenseKey],
    ['no transaction kept', LICENSE, REASONS.noTransaction]
  ])('in a recovery period with %s, as that', async (name, licenseKey, reason) => {
    const cloud = new Cloud({ getFailure: new Error('unreachable') });
    const { engine, pipeline } = build({
      cloud,
      licenseKey,
      recoverySeconds: 30,
      failuresToEnterRecovery: 1
    });
    await startRecovery(pipeline);
    const { evidence } = sealedRequest(engine);
    if (licenseKey !== '') {
      evidence['query.humanconfidencepage'] = 'not-a-page-this-engine-issued';
    }

    const { flowData } = await run(pipeline, evidence);
    expectNotRedeemed(flowData, reason);
  });

  test('where discovery failed before the call, as a failed request',
    async () => {
      const cloud = new Cloud({ getFailure: new Error('unreachable') });
      const { engine, pipeline } = build({ cloud });
      const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

      expectNotRedeemed(flowData, REASONS.requestFailed);
      expect(cloud.posts).toHaveLength(0);
      // Any other Property is missing because the request failed.
      expect(() => flowData.derived.get('another')).toThrow(
        'This is because an upstream cloud request failed');
    });

  test('where discovery failed and the engine has no License Key',
    async () => {
      const cloud = new Cloud({ getFailure: new Error('unreachable') });
      const { engine, pipeline } = build({ cloud, licenseKey: '' });
      const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

      expectNotRedeemed(flowData, REASONS.noLicenseKey);
      expect(cloud.posts).toHaveLength(0);
    });

  test('where discovery failed and the request names no page', async () => {
    const cloud = new Cloud({ getFailure: new Error('unreachable') });
    const { engine, pipeline } = build({ cloud });
    const { evidence } = sealedRequest(engine);
    delete evidence['query.humanconfidencepage'];
    const { flowData } = await run(pipeline, evidence);

    expectNotRedeemed(flowData, REASONS.noTransaction);
    expect(cloud.posts).toHaveLength(0);
  });

  test.each([
    ['the request failed', { statusCode: 500, headers: {}, content: 'Server error' }],
    ['the request did not complete in time', new Error('ETIMEDOUT')],
    ['the errors list names another Property', {
      statusCode: 400,
      headers: {},
      content: JSON.stringify({ errors: ['The resource key is not valid.'] })
    }]
  ])('where %s, which is recorded once as the engine\'s error',
    async (name, failure) => {
      const cloud = new Cloud({ postFailure: failure });
      const { engine, pipeline } = build({ cloud });
      const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

      expectNotRedeemed(flowData, REASONS.requestFailed);
      expect(Object.keys(flowData.errors)).toEqual(['cloud']);
      expect(flowData.errors.cloud).toHaveLength(1);
    });

  test.each([
    ['answer', (errors) => ({ answer: { errors } })],
    ['failure', (errors) => ({
      postFailure: {
        statusCode: 400, headers: {}, content: JSON.stringify({ errors })
      }
    })]
  ])('where the errors list of the %s says HumanConfidence is not covered',
    async (name, cloudOf) => {
      const cloud = new Cloud(cloudOf(['The license key does not cover the ' +
        'property derived.HumanConfidence.']));
      const { engine, pipeline } = build({ cloud });
      const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

      expectNotRedeemed(flowData, REASONS.notCovered);
    });

  test('where the response holds humanconfidencesource as null, the ' +
    'remote server\'s null reason unchanged', async () => {
    const cloud = new Cloud({ answer: NOT_REDEEMED });
    const { engine, pipeline } = build({ cloud });
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expectNotRedeemed(flowData, EXPIRED_REASON);
  });

  test('where the response gives High beside a null source, as Medium',
    async () => {
      const cloud = new Cloud({
        answer: {
          derived: Object.assign({}, NOT_REDEEMED.derived,
            { humanconfidence: 'High' })
        }
      });
      const { engine, pipeline } = build({ cloud });
      const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

      expectNotRedeemed(flowData, EXPIRED_REASON);
    });

  test.each([
    ['humanconfidencesource is another word', {
      derived: { humanconfidence: 'High', humanconfidencesource: 'passive' }
    }],
    ['humanconfidencesource is not a string', {
      derived: { humanconfidence: 'High', humanconfidencesource: 1 }
    }],
    ['humanconfidencesource is absent', {
      derived: { humanconfidence: 'High' }
    }],
    ['humanconfidencesource is null with no null reason', {
      derived: { humanconfidence: 'High', humanconfidencesource: null }
    }]
  ])('where %s', async (name, answer) => {
    const cloud = new Cloud({ answer });
    const { engine, pipeline } = build({ cloud });
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expectNotRedeemed(flowData, REASONS.noSource);
  });

  test.each([
    ['the derived member is absent', { device: { ismobile: false } }],
    ['the derived member is null', { derived: null, derivednullreason: 'No.' }],
    ['the derived member holds no humanconfidence', { derived: { other: 1 } }],
    ['the response is not JSON', 'not json'],
    ['the response is JSON null', 'null'],
    ['the response is a JSON list', '[{"derived":{"humanconfidence":"High"}}]'],
    ['the response is a JSON number', '5'],
    ['the response is a JSON string', '"High"']
  ])('where %s', async (name, answer) => {
    const cloud = new Cloud({ answer });
    const { engine, pipeline } = build({ cloud });
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expectNotRedeemed(flowData, REASONS.noValue);
  });

  test.each([
    ['humanconfidence is null', {
      derived: { humanconfidence: null, humanconfidencenullreason: 'No.' }
    }],
    ['humanconfidence is null with no null reason', {
      derived: { humanconfidence: null, humanconfidencesource: 'Passive' }
    }],
    ['humanconfidence is Unknown', { derived: { humanconfidence: 'Unknown' } }],
    ['humanconfidence is another word', { derived: { humanconfidence: 'high' } }]
  ])('where %s', async (name, answer) => {
    const cloud = new Cloud({ answer });
    const { engine, pipeline } = build({ cloud });
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expectNotRedeemed(flowData, REASONS.valueNotKnown);
  });
});

describe('the sealed result, the transaction and the License Key', () => {
  /**
   * Everything a value shows when it is logged or printed.
   *
   * @param {*} value the value
   * @returns {string} its text
   */
  const shown = (value) =>
    util.inspect(value, { depth: null, showHidden: true }) + '\n' +
    String(value);

  /**
   * Every run of four characters of a value, each of which counts as a
   * part of it.
   *
   * @param {string} value the value
   * @returns {Array<string>} the parts
   */
  const partsOf = (value) => Array.from({ length: value.length - 3 },
    (unused, i) => value.slice(i, i + 4));

  /**
   * Checks the text holds neither the sealed result nor the transaction,
   * and no part of the License Key, its last four characters included.
   *
   * @param {string} text the text
   * @param {string} [transaction] the transaction
   */
  const expectNone = (text, transaction) => {
    for (const secret of [SEALED, transaction, encodeURIComponent(SEALED)]) {
      if (secret !== undefined) {
        expect([secret, text.includes(secret)]).toEqual([secret, false]);
      }
    }
    expect(partsOf(LICENSE).filter((part) => text.includes(part)))
      .toEqual([]);
  };

  test.each([
    ['an errors list', {
      statusCode: 400,
      headers: {},
      content: JSON.stringify({ errors: [] })
    }],
    ['a body that is not JSON', { statusCode: 500, headers: {}, content: '' }]
  ])('are in no log entry or error message when the cloud echoes them ' +
    'in %s', async (name, failure) => {
    const { engine, pipeline, logs } = build({
      cloud: new Cloud({ postFailure: failure })
    });
    const { evidence, transaction } = sealedRequest(engine);
    const echo = `license=${LICENSE} humanconfidence=${SEALED} ` +
      `transaction=${transaction} ${encodeURIComponent(SEALED)}`;
    failure.content = name === 'an errors list'
      ? JSON.stringify({ errors: [echo] })
      : echo;
    const { flowData, rejection } = await run(pipeline, evidence);

    const { HumanConfidence, HumanConfidenceSource } = read(flowData);
    expect(HumanConfidence).toBe('Medium');
    expect(Object.values(REASONS)).toContain(HumanConfidenceSource.none);
    expect(flowData.errors.cloud).toHaveLength(1);
    expectNone(shown(logs), transaction);
    expectNone(shown(flowData.errors), transaction);
    expectNone(shown(rejection), transaction);
  });

  test('are in no log entry of a failed call, and the License Key is left ' +
    'out of the headers of its error', async () => {
    const failure = { statusCode: 500, headers: {}, content: 'Refused' };
    const { engine, pipeline, logs } = build({
      cloud: new Cloud({ postFailure: failure })
    });
    const { evidence, transaction } = sealedRequest(engine);
    failure.headers = {
      'x-echo': `${LICENSE} ${SEALED} ${transaction}`,
      ['x-' + SEALED]: [transaction]
    };
    const { flowData } = await run(pipeline, evidence);

    expect(flowData.errors.cloud[0].responseHeaders).toEqual({
      'x-echo': `[hidden] ${SEALED} ${transaction}`,
      ['x-' + SEALED]: [transaction]
    });
    expectNone(shown(logs), transaction);
  });

  test('are in no log entry when the cloud echoes them in its answer\'s ' +
    'errors or warnings', async () => {
    const echo = { text: '' };
    const cloud = new Cloud({
      answer: () => ({ warnings: [echo.text], errors: [echo.text] })
    });
    const { engine, pipeline, logs } = build({ cloud });
    const { evidence, transaction } = sealedRequest(engine);
    echo.text = `${LICENSE} ${SEALED} ${transaction}`;
    const { flowData, rejection } = await run(pipeline, evidence);

    expect(logs.some((log) => String(log).includes('[hidden]'))).toBe(true);
    expectNone(shown(logs), transaction);
    expectNone(shown(flowData.errors), transaction);
    expectNone(shown(rejection), transaction);
  });

  test.each([
    ['an error', (text) => new TypeError(text), true],
    ['a string', (text) => text, true],
    ['a frozen error', (text) => Object.freeze(new TypeError(text)), false],
    ['a DOMException', (text) => new DOMException(text, 'AbortError'), false]
  ])('are in no log entry about %s the request client throws, nor in an ' +
    'error with a message that can be set',
  async (_, make, changes) => {
    const cloud = new Cloud();
    const { engine, pipeline, logs } = build({ cloud });
    const { evidence, transaction } = sealedRequest(engine);
    await engine.ready();
    let thrown;
    cloud.post = (url, content) => {
      thrown = make(`Refused ${content.license} license=${LICENSE} ` +
        `${SEALED} ${transaction}`);
      throw thrown;
    };
    const { flowData } = await run(pipeline, evidence);

    const entries = logs.filter((log) => String(log).includes('Refused'));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toContain('Refused [hidden] ');
    expectNone(shown(logs), transaction);
    const recorded = flowData.errors.cloud;
    if (changes) {
      expectNone(shown(recorded), transaction);
      expect(String(recorded)).toMatch(
        /Refused \[hidden\] license=\[hidden\] \[hidden\] \[hidden\]$/);
    } else {
      expect(String(thrown)).toContain(SEALED);
    }
  });

  test('are left out of the message and the stack of what the request ' +
    'client throws, and nothing else in it changes', async () => {
    const cloud = new Cloud();
    const { engine, pipeline } = build({ cloud });
    const { evidence, transaction } = sealedRequest(engine);
    await engine.ready();
    const cause = new Error(SEALED);
    const config = { data: SEALED };
    const thrown = Object.assign(
      new TypeError(`Refused ${transaction}, ${SEALED}`),
      { cause, config, status: 502 });
    cloud.post = () => { throw thrown; };
    const { flowData } = await run(pipeline, evidence);

    expect(flowData.errors.cloud).toBe(thrown);
    expect(thrown).toBeInstanceOf(TypeError);
    expect(thrown.message).toBe('Refused [hidden], [hidden]');
    expect(thrown.stack).toContain('TypeError: Refused [hidden], [hidden]\n');
    expect(thrown.cause).toBe(cause);
    expect(cause.message).toBe(SEALED);
    expect(thrown.config).toBe(config);
    expect(config).toEqual({ data: SEALED });
    expect(thrown.status).toBe(502);
  });

  /**
   * Processes a request that carries a sealed result, with an element after
   * the engine that throws, and gives what is logged about that.
   *
   * @param {object} options options
   * @param {string} [options.licenseKey] the License Key
   * @param {string} options.sealed the sealed result
   * @param {Function} options.failure gives what the element throws, from the
   * flow data and what the request client threw
   * @returns {Promise<object>} the entry and the transaction
   */
  async function entryOfAnother ({ licenseKey, sealed, failure }) {
    const cloud = new Cloud();
    const engine = new CloudRequestEngine({
      resourceKey: RESOURCE, licenseKey, requestClient: cloud
    });
    let thrown;
    const { evidence, transaction } = sealedRequest(engine,
      { 'query.humanconfidence': sealed });
    const pipeline = new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    }).add(engine).add(new FlowElement({
      dataKey: 'another',
      processInternal: async (flowData) => {
        await flowData.get('cloud').getAsync('cloud').catch(() => {});
        throw failure(flowData, thrown);
      }
    })).build();
    await engine.ready();
    cloud.post = () => {
      thrown = Object.freeze(new TypeError(
        `Refused license=${LICENSE} ${sealed} ${transaction}`));
      throw thrown;
    };
    const logs = [];
    pipeline.on('error', (entry) => logs.push(entry));
    await run(pipeline, evidence);
    const entries = logs.filter((log) => / of another\./.test(log));
    expect(entries).toHaveLength(1);
    return { entry: entries[0], transaction };
  }

  test.each([
    ['before it is recorded', (flowData, thrown) => thrown],
    ['from where it is recorded', (flowData) => {
      flowData.get('cloud').recordLazyFailures(flowData);
      return flowData.errors.cloud;
    }]
  ])('are in no log entry of an element that throws the engine\'s error, %s',
    async (_, failure) => {
      const { entry, transaction } = await entryOfAnother(
        { licenseKey: LICENSE, sealed: SEALED, failure });
      expect(entry).toContain('Refused');
      expectNone(entry, transaction);
    });

  test.each([
    [LICENSE, '[hidden]'], [undefined, LICENSE]
  ])('are in no log entry about another element\'s own error (%#)',
    async (licenseKey, shownKey) => {
      const { entry } = await entryOfAnother({
        licenseKey,
        sealed: SEALED,
        failure: () => new TypeError(`no route ${LICENSE} ${SEALED}`)
      });
      expect(entry).toBe('Error occurred during processing of another. ' +
        `'TypeError: no route ${shownKey} [hidden]'`);
    });

  test('are left out around the License Key, which is found first, in the ' +
    'log entry about another element\'s own error', async () => {
    const { entry } = await entryOfAnother({
      licenseKey: LICENSE,
      sealed: LICENSE.slice(-4) + ' then',
      failure: () => new TypeError(`no route ${LICENSE} then`)
    });
    expect(entry).toBe('Error occurred during processing of another. ' +
      '\'TypeError: no route [hidden] then\'');
  });

  test('are in no log entry about an element that fails before the engine',
    async () => {
      const cloud = new Cloud();
      const engine = new CloudRequestEngine({
        resourceKey: RESOURCE, licenseKey: LICENSE, requestClient: cloud
      });
      const { evidence, transaction } = sealedRequest(engine);
      const pipeline = new PipelineBuilder({
        addJavaScriptBuilder: false, useSetHeaderProperties: false
      }).add(new FlowElement({
        dataKey: 'another',
        processInternal: () => {
          throw new TypeError(`no ${LICENSE} ${SEALED} ${transaction}`);
        }
      })).add(engine).build();
      await engine.ready();
      const logs = [];
      pipeline.on('error', (entry) => logs.push(entry));
      await run(pipeline, evidence);

      expect(logs.filter((log) => / of another\./.test(log))).toEqual([
        'Error occurred during processing of another. ' +
        '\'TypeError: no [hidden] [hidden] [hidden]\'']);
      // The transaction is still there for the engine's own call.
      expect(cloud.posts[0].content.transaction).toBe(transaction);
    });

  test('are in no copy recorded of an error that can\'t be changed, whether ' +
    'an element before or after the engine or the request client throws it',
  () => {
    const { status, stdout } = spawnSync(process.execPath,
      [path.join(__dirname, 'unchangeableErrors.js'), LICENSE, SEALED],
      { encoding: 'utf8' });
    expect(status).toBe(0);
    const results = JSON.parse(stdout);
    expect(results).toHaveLength(12);
    for (const {
      kind, where, parameter, transaction, logs, ...rest
    } of results) {
      const text = `Refused [hidden] ${parameter}[hidden] [hidden] [hidden]`;
      expect([kind, where, parameter, rest]).toEqual([kind, where, parameter, {
        message: text,
        stack: expect.stringContaining(`: ${text}\n`),
        printed: expect.stringContaining(text),
        ...(kind === 'a frozen error'
          ? { status: 502, name: 'TypeError', text: `TypeError: ${text}` }
          : { name: 'AbortError', code: 20, text: `AbortError: ${text}` }),
        isCopy: true,
        isRejected: true,
        sameType: true,
        keptMessage: true
      }]);
      expectNone(rest.stack, transaction);
      expectNone(rest.printed, transaction);
      expect(logs).toHaveLength(1);
      expect(logs[0]).toContain(text);
      expectNone(logs[0], transaction);
    }
  });

  /**
   * Processes a request with an element that throws an error whose text has
   * the values given, and gives the text of its log entry.
   *
   * @param {object} options options
   * @param {CloudRequestEngine[]} options.engines the engines
   * @param {boolean} [options.before] whether the element is before them
   * @param {object} options.evidence the evidence
   * @param {string} options.text the text of the error
   * @param {boolean} [options.accepts] whether an element accepts the sealed
   * result
   * @param {number} [options.times] how many requests are made first
   * @returns {Promise<string>} the text in the entry
   */
  async function entryWith ({
    engines, before = false, evidence, text, accepts = true, times = 0
  }) {
    let fails = false;
    const another = new FlowElement({
      dataKey: 'another',
      processInternal: () => {
        if (fails) {
          throw new TypeError(text);
        }
      }
    });
    const builder = new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    });
    (before ? [another, ...engines] : [...engines, another])
      .forEach((element) => builder.add(element));
    if (accepts) {
      builder.add(new DerivedCloudEngine());
    }
    const pipeline = builder.build();
    const logs = [];
    pipeline.on('error', (entry) => logs.push(String(entry)));
    // Once the keys are known, Evidence no element accepts is set aside.
    for (const engine of engines) {
      await engine.ready().catch(() => {});
    }
    for (let i = 0; i < times; i++) {
      await run(pipeline, { 'header.user-agent': 'Mozilla/5.0 (test)' });
    }
    fails = true;
    await run(pipeline, evidence);
    const entries = logs.map((log) => / of another\. 'TypeError: (.*)'$/
      .exec(log)).filter((match) => match !== null);
    expect(entries).toHaveLength(1);
    return entries[0][1];
  }

  const engineWith = (options) => new CloudRequestEngine(Object.assign({
    resourceKey: RESOURCE, licenseKey: LICENSE, requestClient: new Cloud()
  }, options));

  test.each([true, false])('are in no log entry where the request came with ' +
    'the transaction, under any name and prefix (before the engine: %p)',
  async (before) => {
    for (const key of ['query.transaction', 'query.Challenge',
      'HEADER.TRANSACTION', 'cookie.challenge', 'other.transaction',
      'challenge']) {
      for (const sealed of [{}, { 'query.humanconfidence': SEALED }]) {
        const shownText = await entryWith({
          engines: [engineWith()],
          before,
          evidence: { [key]: 'theirOwnTransaction', ...sealed },
          text: 'no theirOwnTransaction there'
        });
        expect([key, shownText]).toEqual([key, 'no [hidden] there']);
      }
    }
  });

  test.each([
    ['no License Key is set', { licenseKey: '' }, {}],
    ['nothing accepts the sealed result', {
      requestClient: new Cloud({ keys: ['header.user-agent'] })
    }, { accepts: false }],
    ['discovery fails', {
      requestClient: new Cloud({ getFailure: new Error('unreachable') })
    }, {}],
    ['the engine is in a recovery period', {
      requestClient: new Cloud({ getFailure: new Error('unreachable') }),
      recoverySeconds: 30,
      failuresToEnterRecovery: 1
    }, { times: 2 }]
  ])('are in no log entry where %s, before and after the engine',
    async (_, options, more) => {
      for (const before of [true, false]) {
        const engine = engineWith(options);
        const { evidence, transaction } = sealedRequest(engine);
        expect(await entryWith({
          engines: [engine],
          before,
          evidence,
          text: `no ${SEALED} ${transaction} there`,
          ...more
        })).toBe('no [hidden] [hidden] there');
      }
    });

  test('are in no log entry where two engines are in the Pipeline',
    async () => {
      const first = engineWith();
      const second = engineWith();
      second.dataKey = 'second';
      const { evidence, transaction } = sealedRequest(first);
      expect(await entryWith({
        engines: [first, second],
        evidence,
        text: `no ${SEALED} ${transaction} there`
      })).toBe('no [hidden] [hidden] there');
    });

  test('are left out of the log entry and the copy recorded where the ' +
    'Pipeline has no Cloud Request Engine, as is a license= value',
  async () => {
    for (const before of [true, false]) {
      const text = `no license=${LICENSE} ${SEALED} aTransaction1 ` +
        'aChallenge1 cookieSealed1 there';
      const another = new FlowElement({
        dataKey: 'another',
        processInternal: () => { throw new TypeError(text); }
      });
      const derived = new DerivedCloudEngine();
      const builder = new PipelineBuilder({
        addJavaScriptBuilder: false, useSetHeaderProperties: false
      });
      (before ? [another, derived] : [derived, another])
        .forEach((element) => builder.add(element));
      const pipeline = builder.build();
      const logs = [];
      pipeline.on('error', (entry) => logs.push(entry));
      const { flowData } = await run(pipeline, {
        'query.humanconfidence': SEALED,
        'query.Transaction': 'aTransaction1',
        'header.challenge': 'aChallenge1',
        'cookie.HumanConfidence': 'cookieSealed1'
      });

      const clean = 'no license=[hidden] [hidden] [hidden] [hidden] [hidden] ' +
        'there';
      expect(logs).toEqual(['Error occurred during processing of another. ' +
        `'TypeError: ${clean}'`]);
      expect(flowData.errors.another.message).toBe(clean);
      expect(flowData.errors.another.stack).not.toContain(SEALED);
      expect(read(flowData).HumanConfidenceSource)
        .toEqual({ none: REASONS.nothingRedeems });
    }
  });

  // The transaction is one character of the second engine's License Key. Every
  // key is looked for first.
  test.each([
    ['the engine with the key last', (first, second) => [first, second]],
    ['the engine with the key first', (first, second) => [second, first]],
    ['the engines in a parallel group', (first, second) => [[first, second]]]
  ])('are left out after the License Key of every engine, with %s',
    async (_, order) => {
      const key = 'SECQNDKEY9QZ5678';
      for (const before of [true, false]) {
        for (const parameter of ['license=', '']) {
          const second = engineWith({ licenseKey: key });
          second.dataKey = 'second';
          const failure = Object.freeze(new TypeError(
            `no ${parameter}${key} ${LICENSE} Q there`));
          const another = new FlowElement({
            dataKey: 'another', processInternal: () => { throw failure; }
          });
          const engines = order(engineWith(), second);
          const builder = new PipelineBuilder({
            addJavaScriptBuilder: false, useSetHeaderProperties: false
          });
          (before ? [another, ...engines] : [...engines, another])
            .forEach((slot) => Array.isArray(slot)
              ? builder.addParallel(slot)
              : builder.add(slot));
          const pipeline = builder.build();
          const logs = [];
          pipeline.on('error', (entry) => logs.push(entry));
          const { flowData } = await run(pipeline, {
            'header.user-agent': 'Mozilla/5.0 (test)', 'query.transaction': 'Q'
          });

          const clean = `no ${parameter}[hidden] [hidden] [hidden] there`;
          expect(logs).toEqual(['Error occurred during processing of ' +
            `another. 'TypeError: ${clean}'`]);
          const recorded = flowData.errors.another;
          expect(recorded).not.toBe(failure);
          expect(recorded.message).toBe(clean);
          expect(recorded.stack).toContain(`TypeError: ${clean}\n`);
        }
      }
    });

  // The parameter's value is no engine's License Key, and the transaction is
  // part of the parameter or of its value.
  describe.each(['e', 'license', '=', 'V', 'license=V'])(
    'and the value of a License Key parameter, with a transaction of "%s",',
    (transaction) => {
      const value = 'VISITORKEYNOTREAL9876';
      const parts = Array.from({ length: value.length - 2 },
        (unused, i) => value.slice(i, i + 3));
      const evidence = {
        'header.user-agent': 'Mozilla/5.0 (test)',
        'query.transaction': transaction
      };
      const expectNoPart = (text) => {
        expect(text).toContain('[hidden]');
        expect(parts.filter((part) => text.includes(part))).toEqual([]);
      };

      test.each([
        ['the derived engine alone', false, 'license='],
        ['the derived engine alone', false, 'LicenceKeys='],
        ['a Cloud Request Engine', true, 'license='],
        ['a Cloud Request Engine', true, 'LicenceKeys=']
      ])('are in no log entry or copy recorded with %s (%p, %s)',
        async (_, withEngine, parameter) => {
          const text = `no ${parameter}${value}, there`;
          for (const make of [(error) => error, Object.freeze]) {
            for (const before of [true, false]) {
              const failure = make(new TypeError(text));
              const another = new FlowElement({
                dataKey: 'another', processInternal: () => { throw failure; }
              });
              const engines = [
                ...(withEngine ? [engineWith()] : []), new DerivedCloudEngine()
              ];
              const builder = new PipelineBuilder({
                addJavaScriptBuilder: false, useSetHeaderProperties: false
              });
              (before ? [another, ...engines] : [...engines, another])
                .forEach((element) => builder.add(element));
              const pipeline = builder.build();
              const logs = [];
              pipeline.on('error', (entry) => logs.push(entry));
              const { flowData } = await run(pipeline, evidence);

              expect(logs).toHaveLength(1);
              expectNoPart(logs[0]);
              const recorded = flowData.errors.another;
              expect(recorded).not.toBe(failure);
              expectNoPart(recorded.message);
              expectNoPart(recorded.stack);
              expectNoPart(flowData.textToLog(text, failure, another));
              expect(failure.message).toBe(text);
            }
          }
        });

      test('are in no error the request client throws', async () => {
        const { engine, pipeline, cloud, logs } = build();
        await engine.ready();
        const thrown = new TypeError(`no license=${value}, there`);
        cloud.post = () => { throw thrown; };
        const { flowData } = await run(pipeline, evidence);
        expect(flowData.errors.cloud).toBe(thrown);
        expectNoPart(thrown.message);
        expectNoPart(thrown.stack);
        expect(parts.filter((part) => shown(logs).includes(part))).toEqual([]);
      });
    });

  test('are left out for every engine, and each engine\'s ' +
    'License Key is left out of a client\'s error', async () => {
    const key = 'SECQNDKEY9QZ5678';
    const windows = (text) => Array.from({ length: text.length - 3 },
      (unused, i) => text.slice(i, i + 4));
    const clouds = [new Cloud(), new Cloud()];
    const first = engineWith({ requestClient: clouds[0] });
    const second = engineWith({ requestClient: clouds[1], licenseKey: key });
    second.dataKey = 'second';
    const pipeline = new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    }).add(first).add(second).add(new DerivedCloudEngine()).build();
    await Promise.all([first.ready(), second.ready()]);
    const logs = [];
    pipeline.on('error', (entry) => logs.push(entry));
    const { evidence, transaction } = sealedRequest(second, {
      'query.challenge': 'Q'
    });
    // One character of the transaction the second engine keeps.
    evidence['query.transaction'] = transaction[10];
    const thrown = new TypeError(`no ${key} there`);
    clouds[0].post = () => { throw thrown; };
    clouds[1].post = () => {
      throw Object.freeze(new TypeError(`<< ${transaction} >>`));
    };
    const { flowData } = await run(pipeline, evidence);

    expect(flowData.errors.cloud).toBe(thrown);
    const texts = [thrown.message, thrown.stack,
      flowData.errors.second.message, flowData.errors.second.stack, ...logs];
    expect(logs.length).toBeGreaterThan(1);
    for (const part of windows(key)) {
      expect(texts.filter((text) => String(text).includes(part))).toEqual([]);
    }
    const { message, stack } = flowData.errors.second;
    expect(message).toBe('<< [hidden] >>');
    expect(stack).toContain('<< [hidden] >>');
    expect(shown(texts)).not.toContain(transaction);
  });

  // Two engines, each with transactions of its own. No character around the
  // transaction in the text can be part of one.
  describe.each([[false], [true]])('with two engines, the second added ' +
    'first: %p,', (swapped) => {
    const twoEngines = async (failing, at) => {
      const clouds = [new Cloud(), new Cloud()];
      const engines = clouds.map((requestClient, i) => engineWith({
        requestClient, licenseKey: ['FIRSTKEY9QZ1234', 'OTHERKEY7XW5678'][i]
      }));
      engines[1].dataKey = 'second';
      const elements = swapped ? [engines[1], engines[0]] : engines.slice();
      elements.push(new DerivedCloudEngine());
      if (failing !== undefined) {
        elements.splice(at, 0, failing);
      }
      const builder = new PipelineBuilder({
        addJavaScriptBuilder: false, useSetHeaderProperties: false
      });
      elements.forEach((element) => builder.add(element));
      const pipeline = builder.build();
      await Promise.all(engines.map((engine) => engine.ready()));
      const logs = [];
      for (const level of ['error', 'warn']) {
        pipeline.on(level, (entry) => logs.push(entry));
      }
      return { pipeline, engines, clouds, logs };
    };
    // Two characters of the transaction, and two parts of two characters.
    const pieces = [
      (text) => [text[5], text[12]],
      (text) => [text.slice(3, 5), text.slice(10, 12)]
    ];

    test.each([
      [0, 0, true], [0, 1, true], [0, 2, true],
      [1, 0, true], [1, 1, true], [1, 2, true],
      [0, 0, false], [0, 1, false], [0, 2, false],
      [1, 0, false], [1, 1, false], [1, 2, false]
    ])('the page of engine %p\'s transaction is left out of an entry and a ' +
      'copy, for an element at %p, with a sealed result: %p',
    async (from, at, sealed) => {
      for (const piecesOf of pieces) {
        let text;
        const another = new FlowElement({
          dataKey: 'another',
          processInternal: () => {
            if (text !== undefined) {
              throw Object.freeze(new TypeError(text));
            }
          }
        });
        const { pipeline, engines, clouds, logs } =
          await twoEngines(another, at);
        const { evidence, transaction } = sealedRequest(engines[from]);
        const [one, two] = piecesOf(transaction);
        const request = {
          ...evidence, 'query.transaction': one, 'cookie.challenge': two
        };
        if (sealed === false) {
          delete request['query.humanconfidence'];
        }
        text = `<< ${transaction} >>`;
        const { flowData } = await run(pipeline, request);
        const entries = logs.filter((entry) => String(entry).includes('<<'));
        expect(entries).toHaveLength(1);
        expect(entries[0]).toContain('<< [hidden] >>');
        expect(flowData.errors.another.message).toBe('<< [hidden] >>');
        expect(flowData.errors.another.stack).toContain('<< [hidden] >>');

        // Only a call that carries the sealed result takes the transaction.
        const sentOnes = () => clouds[from].posts
          .map(({ content }) => content.transaction)
          .filter((value) => value === transaction);
        expect(sentOnes()).toHaveLength(sealed ? 1 : 0);
        text = undefined;
        await run(pipeline, evidence);
        expect(sentOnes()).toHaveLength(1);
      }
    });

    test.each([[0], [1]])('the key and the page\'s transaction of engine %p ' +
      'are left out of what the other engine writes about its call',
    async (from) => {
      const other = 1 - from;
      const { pipeline, engines, clouds, logs } = await twoEngines();
      const { evidence, transaction } = sealedRequest(engines[from]);
      const text = `<< ${transaction} >> << ${engines[from].licenseKey} >>`;
      const clean = '<< [hidden] >> << [hidden] >>';
      const [one, two] = pieces[0](transaction);
      clouds[other].post = async () => JSON.stringify(
        { errors: [text], warnings: [text] });
      const { flowData } = await run(pipeline, {
        ...evidence, 'query.transaction': one, 'cookie.challenge': two
      });
      const recorded = flowData.errors[engines[other].dataKey];
      expect([].concat(recorded).map(({ message }) => message))
        .toEqual([clean]);
      const entries = logs.filter((entry) => String(entry).includes('<<'));
      expect(entries.length).toBeGreaterThan(1);
      for (const entry of entries) {
        expect(String(entry)).toContain(clean);
      }

      const next = sealedRequest(engines[from]);
      const failed = `<< ${next.transaction} >> << ` +
        `${engines[from].licenseKey} >>`;
      clouds[other].post = () => Promise.reject(Object.assign(
        new Error('failed'), { statusCode: 500, headers: {}, content: failed }));
      const second = await run(pipeline, {
        ...next.evidence, 'query.transaction': next.transaction[5]
      });
      expect([].concat(second.flowData.errors[engines[other].dataKey])[0]
        .message).toContain(clean);
    });
  });

  test('are in no error for an answer that is not JSON, with no License Key',
    async () => {
      const { pipeline, logs } = build({
        licenseKey: '', cloud: new Cloud({ answer: 'aTransaction1 is not known' })
      });
      const { flowData } = await run(pipeline, {
        'header.user-agent': 'Mozilla/5.0 (test)',
        'header.transaction': 'aTransaction1'
      });
      expect(flowData.errors.derived.message)
        .toBe('The cloud service gave an answer that is not JSON.');
      expect(shown(logs) + shown(flowData.errors)).not.toContain('aTrans');
    });

  test('a null reason has no value of a License Key parameter, and a ' +
    'Property is as the cloud gave it', async () => {
    const address = 'https://e.example/?license=abc&y=1';
    const script = 'a.license=b;';
    const { engine, pipeline } = build({
      cloud: new Cloud({
        answer: {
          derived: {
            humanconfidence: address,
            humanconfidencesource: null,
            humanconfidencesourcenullreason: `No ${address} there`,
            errors: [script],
            other: `${script} ${LICENSE}`
          },
          warnings: [address]
        }
      })
    });
    await engine.ready();
    const { flowData } = await run(pipeline,
      { 'header.user-agent': 'Mozilla/5.0 (test)' });
    const answer = engine.hideInAnswer(
      engine.parseAnswer(flowData.get('cloud').get('cloud')));
    expect(answer).toEqual({
      derived: {
        humanconfidence: address,
        humanconfidencesource: null,
        humanconfidencesourcenullreason:
          'No https://e.example/?license=[hidden]&y=1 there',
        errors: [script],
        other: `${script} [hidden]`
      },
      warnings: ['https://e.example/?license=[hidden]&y=1']
    });
    expect(flowData.derived.get('humanconfidence').value).toBe(address);
  });

  test.each([
    ['matches that touch', 'a', new Array(9).fill('a'), '%'],
    ['an escape to decode', 'a', new Array(9).fill('a'), '%21'],
    ['matches that overlap', 'abcdefghij', Array.from({ length: 9 },
      (unused, i) => 'abcdefghij'.slice(i, 2 * i + 1) || 'j'), '%']
  ])('are hidden as one part where nothing is between them, ' +
    'with %s', (_, unit, values, percent) => {
    const letters = unit.repeat(2000 / unit.length);
    const flowData = withoutRequestEngine().createFlowData();
    ['query', 'header', 'cookie'].forEach((source, i) => {
      ['humanconfidence', 'transaction', 'challenge'].forEach((name, k) => {
        flowData.evidence.add(`${source}.${name}`, values[3 * i + k]);
      });
    });
    const text = `${letters}\\${letters}${percent}${letters}+${letters}`;
    expect(flowData.textToLog(text))
      .toBe(`[hidden]\\[hidden]${percent}[hidden]+[hidden]`);
  });

  test('are found before and after a License Key, and the key is hidden as ' +
    'a part of its own', () => {
    const run = '('.repeat(1000);
    const values = Array.from({ length: 8 }, (unused, i) =>
      '('.repeat(i + 1));
    const text = `${run}${LICENSE}${run}hidden)`;
    expect(hiding.hideInText(text, [LICENSE], values, '[hidden]'))
      .toBe('[hidden][hidden][hidden]hidden)');
  });

  test('are found where the text has an escape, whichever characters are ' +
    'around it', () => {
    const filler = 'x'.repeat(200);
    const value = 'ab c\u00e9';
    const written = ['ab c\u00e9', 'a%62 c\u00e9', 'ab+c%c3%a9', 'ab c\\u00e9',
      'a\\\\u0062 c\u00e9', 'ab\\\\u0025\\\\u0032\\\\u0030c\u00e9'];
    for (const around of [
      filler, `${filler}\u20ac`, `${filler}\ud83d\ude00`
    ]) {
      expect(hiding.hideInText(
        around + written.join(around) + around, [], [value], '[hidden]'))
        .toBe(around + written.map(() => '[hidden]').join(around) + around);
    }
  });

  test('are left out of a text worked out after another request of the page ' +
    'took the transaction', async () => {
    const { engine, pipeline } = build();
    await engine.ready();
    const { evidence, transaction } = sealedRequest(engine);
    const waiting = pipeline.createFlowData();
    for (const [key, value] of Object.entries(evidence)) {
      waiting.evidence.add(key, value);
    }
    const text = `<< ${transaction} >>`;
    expect(waiting.textToLog(text)).toBe('<< [hidden] >>');
    await run(pipeline, evidence);
    expect(waiting.textToLog(text)).toBe('<< [hidden] >>');
  });

  test('are left out after the License Key of every engine in an evidence ' +
    'conflict warning', async () => {
    const key = 'SECQNDKEY9QZ5678';
    const second = engineWith({ licenseKey: key });
    second.dataKey = 'second';
    const pipeline = new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    }).add(engineWith()).add(second).build();
    const logs = [];
    pipeline.on('warn', (entry) => logs.push(entry));
    await run(pipeline, {
      'header.k': key, 'server.k': key, 'query.transaction': 'Q'
    });
    const warnings = logs.filter((log) => /conflicts with/.test(String(log)));
    expect(warnings).toHaveLength(2);
    for (const warning of warnings) {
      expect(warning).toContain('[hidden]');
      expect(warning).not.toMatch(/NDKEY|5678/);
    }
  });

  test('are left to the Cloud Request Engine by the derived engine where the ' +
    'Pipeline has one', async () => {
    const text = `no ${LICENSE} Q there`;
    const evidence = { 'query.transaction': 'Q' };
    const engine = engineWith();
    engine.dataKey = 'second';
    for (const [elements, expected] of [
      [[engine], text], [[], `no ${LICENSE} [hidden] there`]
    ]) {
      const derived = new DerivedCloudEngine();
      const builder = new PipelineBuilder({
        addJavaScriptBuilder: false, useSetHeaderProperties: false
      });
      elements.forEach((element) => builder.add(element));
      const { flowData } = await run(builder.add(derived).build(), evidence);
      expect(derived.errorLogText(text, flowData)).toBe(expected);
    }
  });

  test('are in no log entry of any level that writes Evidence, whichever ' +
    'names and prefixes hold them', async () => {
    const values = {
      transaction: 'aTransaction1',
      Challenge: 'aChallenge1',
      humanconfidence: 'aSealedResult1'
    };
    const evidence = { 'header.user-agent': 'Mozilla/5.0 (test)' };
    for (const [name, value] of Object.entries(values)) {
      for (const prefix of ['query', 'header', 'cookie', 'server', 'other']) {
        evidence[`${prefix}.${name}`] = value;
        evidence[`${prefix}.copy-of-${name}`] = value;
      }
    }
    // With a sealed result, and without one, where a transaction is sent.
    for (const names of [['transaction', 'Challenge', 'humanconfidence'],
      ['transaction', 'Challenge']]) {
      const { pipeline, logs } = build();
      const { flowData } = await run(pipeline, Object.fromEntries(
        Object.entries(evidence).filter(([key]) => names.length === 3 ||
          !key.endsWith('humanconfidence'))));
      expect(flowData.errors).toEqual({});
      expect(logs.filter((log) => /conflicts with/.test(String(log))).length)
        .toBeGreaterThan(1);
      expect(shown(logs)).toContain('query.transaction added to evidence');
      for (const value of Object.values(values)) {
        expect(shown(logs)).not.toContain(value);
      }
    }
  });

  test('are in no null reason, in the Property or in the log', async () => {
    const reason = { text: '' };
    const { engine, pipeline, logs } = build({
      cloud: new Cloud({
        answer: () => ({
          derived: {
            humanconfidence: 'Medium',
            humanconfidencesource: null,
            humanconfidencesourcenullreason: reason.text
          },
          device: null,
          deviceNullReason: reason.text
        })
      })
    });
    const { evidence, transaction } = sealedRequest(engine);
    reason.text = `Not ${LICENSE} ${SEALED} ${transaction}.`;
    const { flowData } = await run(pipeline, evidence);

    expect(read(flowData).HumanConfidenceSource)
      .toEqual({ none: 'Not [hidden] [hidden] [hidden].' });
    const body = flowData.get('cloud').get('cloud');
    expect(JSON.parse(body).deviceNullReason)
      .toBe('Not [hidden] [hidden] [hidden].');
    expectNone(body, transaction);
    expectNone(shown(logs), transaction);
  });

  // An answer in the cloud's own layout, with a number longer than a
  // JavaScript number holds.
  const REASON = 'The key does not cover \\u0065xtras.';
  const ANSWER = '{ "derived": null,\n "derivedNullReason" : "' + REASON +
    '", "n": 12345678901234567890, "note": "e" }';
  const READ_REASON = JSON.parse(`"${REASON}"`);
  const answered = { 'header.user-agent': 'Mozilla/5.0 (test)' };

  test('are left out of a null reason alone where the call sent the ' +
    'transaction, and the answer is not stored', async () => {
    const cloud = new Cloud({ answer: ANSWER });
    const { engine, pipeline, logs } = build(
      { cloud, cache: new LruCache({ size: 10 }) });
    await engine.ready();
    const first = await run(pipeline, { ...answered, 'header.challenge': 'e' });
    expect(cloud.posts[0].content.challenge).toBe('e');
    const hidden = READ_REASON.replace(/e/gi, '[hidden]');
    expect(first.flowData.get('cloud').get('cloud')).toBe(
      ANSWER.replace(REASON, hidden));
    expect(logs).toContain('derived not populated. ' + hidden);

    logs.length = 0;
    const next = await run(pipeline, answered);
    expect(cloud.posts).toHaveLength(2);
    expect(next.flowData.get('cloud').get('cloud')).toBe(ANSWER);
    expect(logs).toContain('derived not populated. ' + READ_REASON);
  });

  test('are left out of a null reason with the value of a License Key ' +
    'parameter, where the call sent the transaction', async () => {
    const reason = 'No license=VISITORKEY9876, there.';
    const { engine, pipeline, logs } = build({
      cloud: new Cloud({
        answer: JSON.stringify({ derived: null, derivedNullReason: reason })
      })
    });
    await engine.ready();
    const { flowData } = await run(pipeline,
      { ...answered, 'header.challenge': 'e' });
    const answer = flowData.get('cloud').get('cloud');
    expect(JSON.parse(answer).derivedNullReason)
      .toBe('No lic[hidden]ns[hidden]=[hidden], th[hidden]r[hidden].');
    expect(shown(logs) + answer).not.toMatch(/VISI|KEY|987/);
  });

  test.each(['query.transaction', 'query.challenge'])(
    'are left out of a null reason alone where the request came with only %s',
    async (name) => {
      const cloud = new Cloud({ answer: ANSWER });
      const { engine, pipeline, logs } = build(
        { cloud, cache: new LruCache({ size: 10 }) });
      await engine.ready();
      const hidden = READ_REASON.replace(/e/gi, '[hidden]');
      for (const [evidence, body, reason] of [
        [{ [name]: 'e' }, ANSWER.replace(REASON, hidden), hidden],
        [{}, ANSWER, READ_REASON]
      ]) {
        logs.length = 0;
        const { flowData } = await run(pipeline, { ...answered, ...evidence });
        expect(flowData.get('cloud').get('cloud')).toBe(body);
        expect(logs).toContain('derived not populated. ' + reason);
      }
      expect(cloud.posts).toHaveLength(2);
      for (const { content } of cloud.posts) {
        expect(content).not.toHaveProperty('transaction');
        expect(content).not.toHaveProperty('challenge');
      }
    });

  test('leave an answer with nothing to hide as it is, and go around ' +
    'the cache', async () => {
    const cloud = new Cloud({ answer: ANSWER });
    const { engine, pipeline } = build(
      { cloud, cache: new LruCache({ size: 10 }) });
    await engine.ready();
    for (const [evidence, posts] of [
      [{ 'query.transaction': 'another' }, 1], [{}, 2],
      [{ 'query.transaction': 'other' }, 3], [{ 'cookie.challenge': 'other' }, 4],
      [{}, 4]]) {
      const { flowData } = await run(pipeline, { ...answered, ...evidence });
      expect(flowData.get('cloud').get('cloud')).toBe(ANSWER);
      expect(cloud.posts).toHaveLength(posts);
    }
  });

  test.each([
    ['a sealed result', () => ({
      evidence: { 'query.humanconfidence': SEALED }, value: SEALED
    })],
    ['a sealed result under another key', () => ({
      evidence: { 'header.humanconfidence': SEALED }, value: SEALED
    })],
    ['a transaction', () => ({
      evidence: { 'query.transaction': 'theirOwn' }, value: 'theirOwn'
    })],
    ['a challenge', () => ({
      evidence: { 'header.Challenge': 'theirOwn' }, value: 'theirOwn'
    })],
    ['a page with a transaction kept', (engine) => {
      const { evidence, transaction } = sealedRequest(engine);
      delete evidence['query.humanconfidence'];
      return { evidence, value: transaction };
    }]
  ])('are left out of the null reason of a request with %s, which is not ' +
    'cached',
  async (_, make) => {
    // Whether each request in turn carries the value.
    for (const [turns, posts] of [
      [[true, false, false, true], 3], [[false, true, false], 2]
    ]) {
      const reason = { text: '' };
      const { engine, pipeline, cloud, logs } = build({
        cloud: new Cloud({
          answer: () => ({ derived: null, derivedNullReason: reason.text })
        }),
        cache: new LruCache({ size: 10 })
      });
      await engine.ready();
      const { evidence, value } = make(engine);
      reason.text = `Not ${value}.`;
      for (const carries of turns) {
        logs.length = 0;
        const { flowData } = await run(pipeline,
          { ...answered, ...(carries ? evidence : {}) });
        const expected = carries ? 'Not [hidden].' : reason.text;
        const body = JSON.parse(flowData.get('cloud').get('cloud'));
        expect(body.derivedNullReason).toBe(expected);
        // A sealed result's Values are set in the derived element.
        expect(logs.includes('derived not populated. ' + expected))
          .toBe(body.derived === null);
      }
      expect(cloud.posts).toHaveLength(posts);
    }
  });

  test('are found whatever text is written in place of each', () => {
    for (const marker of ['', '#'.repeat(40)]) {
      expect(hiding.hideInText('one VALUE two', [], ['value'], marker))
        .toBe(`one ${marker} two`);
    }
  });

  test('are out of the entry about a null element as each element changes it',
    async () => {
      const cloud = new Cloud({
        answer: { derived: null, derivedNullReason: 'No plain word.' }
      });
      const engine = engineWith({ requestClient: cloud });
      const changes = new FlowElement({
        dataKey: 'changes', processInternal: () => {}
      });
      changes.errorLogText = (text) => text.replace('plain', 'changed');
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine).add(new DerivedCloudEngine()).add(changes).build();
      const logs = [];
      pipeline.on('error', (entry) => logs.push(entry));
      await engine.ready();
      await run(pipeline, answered);
      expect(logs).toContain('derived not populated. No changed word.');
    });

  test('are in no log entry, the old and the new, where an element after the ' +
    'engine replaces the transaction in the Evidence', async () => {
    const engine = engineWith();
    const replaces = new FlowElement({
      dataKey: 'replaces',
      processInternal: (flowData) => {
        flowData.evidence.add('query.transaction', 'another');
      }
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine).add(replaces).build();
    await engine.ready();
    const { flowData, rejection } = await run(pipeline,
      { ...answered, 'query.transaction': 'theirOwnTransaction' });
    expect(rejection).toBeUndefined();
    expect(flowData.evidence.getUnaccepted()['query.transaction'])
      .toBe('another');
    expect(flowData.textToLog('no theirOwnTransaction or another there'))
      .toBe('no [hidden] or [hidden] there');
  });

  test('are left out of the source\'s message where the request came with a ' +
    'challenge the call did not send', async () => {
    const text = 'No value: the sealed result was replayed.';
    const { engine, pipeline, cloud } = build({
      cloud: new Cloud({
        answer: {
          derived: {
            humanconfidence: 'Medium',
            humanconfidencesource: null,
            humanconfidencesourcenullreason: text
          }
        }
      })
    });
    const { evidence } = sealedRequest(engine,
      { 'query.challenge': 'replayed' });
    const { flowData } = await run(pipeline, evidence);
    expect(cloud.posts[0].content.challenge).toBeUndefined();
    expect(read(flowData).HumanConfidenceSource)
      .toEqual({ none: text.replace('replayed', '[hidden]') });
  });

  test('are left out of a log entry and of the request client\'s error ' +
    'where each is one letter', async () => {
    for (const key of ['query.humanconfidence', 'query.transaction']) {
      const evidence = { ...answered, [key]: 'u' };
      expect(await entryWith({
        engines: [engineWith()], evidence, text: 'no route'
      })).toBe('no ro[hidden]te');

      const { engine, pipeline, cloud } = build();
      await engine.ready();
      const thrown = new TypeError('no route');
      cloud.post = () => { throw thrown; };
      const { flowData } = await run(pipeline, evidence);
      expect(flowData.errors.cloud).toBe(thrown);
      expect(thrown.message).toBe('no ro[hidden]te');
    }
  });

  test('are in no log entry where the Evidence also holds values that can\'t ' +
    'be made text', async () => {
    const shownText = await entryWith({
      engines: [engineWith()],
      evidence: {
        'query.transaction': Object.create(null),
        'query.humanconfidencepage': Object.create(null),
        'query.challenge': 'theirOwnTransaction'
      },
      text: `no ${LICENSE} theirOwnTransaction there`
    });
    expect(shownText).toBe('no [hidden] [hidden] there');
  });

  test('are in no log entry when the evidence holds the sealed result ' +
    'under more than one prefix', async () => {
    const { engine, pipeline, logs } = build();
    const { evidence, transaction } = sealedRequest(engine, {
      'cookie.humanconfidence': SEALED + 'cookie',
      'header.humanconfidence': SEALED + 'header'
    });
    await run(pipeline, evidence);

    expectNone(shown(logs), transaction);
  });

  test('are in no evidence conflict warning when the evidence holds them ' +
    'under other names', async () => {
    const { engine, pipeline, logs } = build();
    const { page, script } = engine.newHumanConfidencePage();
    const transaction = new URL(script).searchParams.get('transaction');
    // The page sends each value back under a name of its own, as a header
    // and as a server value, so each name conflicts with itself.
    const { flowData } = await run(pipeline, {
      'header.user-agent': 'Mozilla/5.0 (test)',
      'query.humanconfidence': SEALED,
      'query.humanconfidencepage': page,
      'header.t': transaction,
      'server.t': transaction,
      'header.copy': SEALED,
      'server.copy': SEALED,
      'header.k': LICENSE,
      'server.k': LICENSE
    });

    expect(read(flowData).HumanConfidence).toBe('High');
    const warnings = logs.filter((log) => /conflicts with/.test(String(log)));
    expect(warnings).toHaveLength(3);
    expectNone(shown(logs), transaction);
  });
});

describe('the License Key on a request with no sealed result', () => {
  const shown = (value) =>
    util.inspect(value, { depth: null, showHidden: true }) + '\n' +
    String(value);
  const parts = Array.from({ length: LICENSE.length - 3 },
    (unused, i) => LICENSE.slice(i, i + 4));
  const partsIn = (text) => parts.filter((part) => text.includes(part));

  test.each([
    ['a failed call', (echo) => ({
      postFailure: { statusCode: 403, headers: {}, content: echo }
    })],
    ['an errors list', (echo) => ({
      answer: { errors: [echo] }
    })],
    ['a warning', (echo) => ({
      answer: { warnings: [echo], derived: REDEEMED.derived }
    })]
  ])('is in no part in any message when the cloud echoes it in %s',
    async (name, answerOf) => {
      const echo = `license=${LICENSE} key ${LICENSE}.`;
      const { pipeline, logs } = build({ cloud: new Cloud(answerOf(echo)) });
      const { flowData, rejection } = await run(pipeline,
        { 'header.user-agent': 'Mozilla/5.0 (test)' });

      expect(logs.length + Object.keys(flowData.errors).length)
        .toBeGreaterThan(0);
      expect(partsIn(shown(logs))).toEqual([]);
      expect(partsIn(shown(flowData.errors))).toEqual([]);
      expect(partsIn(shown(rejection))).toEqual([]);
    });

  test('is in no part in any message where the setting holds two keys',
    async () => {
      const other = 'SECONDKEYNOTREAL9876';
      const { pipeline, logs } = build({
        licenseKey: LICENSE + '|' + other,
        cloud: new Cloud({
          answer: { errors: [`Not valid: ${LICENSE}, and ${other}.`] }
        })
      });
      const { flowData } = await run(pipeline,
        { 'header.user-agent': 'Mozilla/5.0 (test)' });

      const text = shown(logs) + shown(flowData.errors);
      expect(text).toContain('[hidden]');
      expect(partsIn(text)).toEqual([]);
      expect(text).not.toContain(other.slice(-4));
    });
});

describe('HumanConfidence with a credential that does not carry it', () => {
  test('gives no value and the cloud service\'s reason, on a request with ' +
    'no sealed result', async () => {
    const cloud = new Cloud({
      answer: {
        derived: {
          humanconfidence: null,
          humanconfidencenullreason: 'HumanConfidence is a paid property.',
          humanconfidencesource: null,
          humanconfidencesourcenullreason:
            'HumanConfidenceSource is a paid property.'
        }
      }
    });
    const { pipeline } = build({ cloud });
    const { flowData } = await run(pipeline,
      { 'header.user-agent': 'Mozilla/5.0 (test)' });

    expect(read(flowData)).toEqual({
      HumanConfidence: { none: 'HumanConfidence is a paid property.' },
      HumanConfidenceSource: { none: 'HumanConfidenceSource is a paid property.' }
    });
  });

  test('gives no value and says why where the response leaves it out',
    async () => {
      const cloud = new Cloud({ answer: { derived: { humanconfidence: 'High' } } });
      const { pipeline } = build({ cloud });
      const { flowData } = await run(pipeline,
        { 'header.user-agent': 'Mozilla/5.0 (test)' });

      expect(flowData.derived.humanconfidence.value).toBe('High');
      expect(() => flowData.derived.humanconfidencesource)
        .toThrow(/humanconfidencesource/i);
    });
});

describe('newHumanConfidencePage', () => {
  test('needs a resource key, as the page loads the client script with it',
    () => {
      const engine = new CloudRequestEngine({
        licenseKey: LICENSE,
        requestedProperties: ['derived.HumanConfidence'],
        requestClient: new Cloud()
      });
      expect(() => engine.newHumanConfidencePage()).toThrow(/resourceKey/);
    });
});

describe('DerivedCloudEngine', () => {
  test.each([
    ['carries no sealed result', {}],
    ['carries an empty one', { 'query.humanconfidence': '' }],
    ['carries one outside the query', { 'header.humanconfidence': SEALED }]
  ])('with no Cloud Request Engine, on a request that %s, gives no value ' +
    'and the reason', async (name, more) => {
    const { flowData, rejection } = await run(withoutRequestEngine(),
      Object.assign({ 'header.user-agent': 'Mozilla/5.0 (test)' }, more));

    expect(rejection).toBeUndefined();
    expect(flowData.errors || {}).toEqual({});
    for (const wanted of ['HumanConfidence', 'HumanConfidenceSource']) {
      const property = flowData.derived[wanted.toLowerCase()];
      expect(property.hasValue).toBe(false);
      expect(property.noValueMessage).toBe(util.format(
        errorMessages.missingPropertyNoCloudRequestEngine, wanted, 'derived'));
      expect(property.noValueMessage).toMatch(/no Cloud Request Engine/);
    }
  });

  test('with no Cloud Request Engine, lists the two Properties', () => {
    const engine = new DerivedCloudEngine();
    new PipelineBuilder({ addJavaScriptBuilder: false }).add(engine).build();
    expect(Object.keys(engine.properties))
      .toEqual(['humanconfidence', 'humanconfidencesource']);
  });

  test('refuses a Pipeline with the Cloud Request Engine after it', () => {
    const engine = new CloudRequestEngine({
      resourceKey: RESOURCE, requestClient: new Cloud()
    });
    expect(() => new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(new DerivedCloudEngine()).add(engine).build())
      .toThrow(/No CloudRequestEngine/);
  });

  // The DerivedPropertyElement also gives its Element Data under 'derived'.
  // A Pipeline keeps one element for each data key, so the two would
  // replace each other's data without a word.
  test('refuses a Pipeline that already has an element under derived',
    () => {
      const engine = new CloudRequestEngine({
        resourceKey: RESOURCE, requestClient: new Cloud()
      });
      const other = new FlowElement({ dataKey: 'Derived' });
      expect(() => new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine).add(other).add(new DerivedCloudEngine()).build())
        .toThrow(/'derived'/);
    });
});

describe('HumanConfidence the cloud engine copies from a response', () => {
  // Text the cloud service could give that is not a Value, such as a new
  // sealed result.
  const FRESH_SEALED = 'freshSealedNotReal_fedcba9876543210-xyz';

  test.each([
    ['a new sealed result', FRESH_SEALED],
    ['a word in the wrong case', 'high'],
    ['Unknown', 'Unknown'],
    ['empty', ''],
    ['not a string', 5]
  ])('on a request that carries a sealed result, gives Medium and no ' +
    'source where the response the engine reads holds %s', async (name, value) => {
    const { engine, pipeline } = build();
    // The response as the cloud engine reads it, whatever the Cloud Request
    // Engine did with it.
    jest.spyOn(engine, 'getData').mockImplementation(() => Promise.resolve(
      JSON.stringify({
        derived: { humanconfidence: value, humanconfidencesource: 'Passive' }
      })));
    const { flowData, rejection } = await run(pipeline,
      sealedRequest(engine).evidence);

    expect(rejection).toBeUndefined();
    expect(read(flowData)).toEqual(notRedeemed(REASONS.valueNotKnown));
  });

  test('on a request that carries a sealed result, gives Medium and no ' +
    'source where the response the engine reads holds no humanconfidence',
  async () => {
    const { engine, pipeline } = build();
    jest.spyOn(engine, 'getData').mockImplementation(() => Promise.resolve(
      JSON.stringify({ derived: { humanconfidencesource: 'Passive' } })));
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expect(read(flowData)).toEqual(notRedeemed(REASONS.noValue));
  });

  test.each([
    ['another word', 'active'],
    ['empty', ''],
    ['not a string', 5]
  ])('on a request that carries a sealed result, gives Medium and no ' +
    'source where the source the engine reads is %s', async (name, value) => {
    const { engine, pipeline } = build();
    jest.spyOn(engine, 'getData').mockImplementation(() => Promise.resolve(
      JSON.stringify({
        derived: { humanconfidence: 'High', humanconfidencesource: value }
      })));
    const { flowData } = await run(pipeline, sealedRequest(engine).evidence);

    expect(read(flowData)).toEqual(notRedeemed(REASONS.noSource));
  });

  test.each([
    ['High', 'High'],
    ['Medium', 'Medium'],
    ['Low', 'Low'],
    ['a sealed result for the page', FRESH_SEALED]
  ])('on a request with no sealed result, gives %s as the response gives it',
    async (name, value) => {
      const cloud = new Cloud({
        answer: {
          derived: { humanconfidence: value, humanconfidencesource: 'Passive' }
        }
      });
      const { pipeline } = build({ cloud });
      const { flowData, rejection } = await run(pipeline,
        { 'header.user-agent': 'Mozilla/5.0 (test)' });

      expect(rejection).toBeUndefined();
      expect(read(flowData)).toEqual(
        { HumanConfidence: value, HumanConfidenceSource: 'Passive' });
    });

  test.each(['Unknown', 'unknown', ' UNKNOWN '])(
    'on a request with no sealed result, gives no value for %s, which is ' +
    'never a value', async (value) => {
      const cloud = new Cloud({
        answer: {
          derived: { humanconfidence: value, humanconfidencesource: 'Passive' }
        }
      });
      const { pipeline } = build({ cloud });
      const { flowData, rejection } = await run(pipeline,
        { 'header.user-agent': 'Mozilla/5.0 (test)' });

      expect(rejection).toBeUndefined();
      const property = flowData.derived.humanconfidence;
      expect(property.hasValue).toBe(false);
      expect(property.noValueMessage).toMatch(
        /^Property 'humanconfidence' not found in data for element 'derived'\./);
      expect(flowData.derived.humanconfidencesource.value).toBe('Passive');
    });
});

// The request carries the sealed result only where a Flow Element in the
// Pipeline accepts query.humanconfidence, as with any other query value,
// and the engine takes the page's transaction only for a call that carries
// the sealed result.
describe('a sealed result that no Flow Element accepts', () => {
  test('is left out with the transaction, and the page keeps its ' +
    'transaction', async () => {
    const cloud = new Cloud({ keys: ['header.user-agent'] });
    const engine = new CloudRequestEngine({
      resourceKey: RESOURCE,
      licenseKey: LICENSE,
      requestClient: cloud
    });
    const accepting = new FlowElement({
      dataKey: 'accepting',
      evidenceKeyFilter: new BasicListEvidenceKeyFilter([]),
      processInternal: () => {}
    });
    const pipeline = new PipelineBuilder({
      addJavaScriptBuilder: false,
      useSetHeaderProperties: false
    }).add(accepting).add(engine).add(new DerivedCloudEngine()).build();
    const { evidence, transaction } = sealedRequest(engine);

    const first = await run(pipeline, evidence);
    expect(cloud.posts).toHaveLength(1);
    expect(cloud.posts[0].content.humanconfidence).toBeUndefined();
    expect(cloud.posts[0].content.transaction).toBeUndefined();
    expect(read(first.flowData)).toEqual(notRedeemed(REASONS.nothingRedeems));

    // Once an element accepts the sealed result, the same page's
    // transaction is still there to take.
    accepting.evidenceKeyFilter.list.push('query.humanconfidence');
    const second = await run(pipeline, evidence);
    expect(cloud.posts[1].content).toMatchObject({
      humanconfidence: SEALED,
      transaction
    });
    expect(read(second.flowData)).toEqual({
      HumanConfidence: REDEEMED.derived.humanconfidence,
      HumanConfidenceSource: REDEEMED.derived.humanconfidencesource
    });
  });
});

describe('a sealed result beside the License Key', () => {
  test.each([
    ['letters', 'Ab1.'.repeat(250)],
    ['characters an expression escapes', '+'.repeat(1000)]
  ])('is left out of an error, as the License Key is: %s',
    async (_, sealed) => {
      const cloud = new Cloud({
        postFailure: {
          statusCode: 500,
          headers: {},
          content: `Refused ${LICENSE.toLowerCase()} and ${sealed}`
        }
      });
      const { engine, pipeline, logs } = build({ cloud });
      const { evidence } = sealedRequest(engine,
        { 'query.humanconfidence': sealed });

      const { flowData, rejection } = await run(pipeline, evidence);

      expect(cloud.posts[0].content.humanconfidence).toBe(sealed);
      const error = flowData.errors.cloud[0].errorMessage;
      expect(error).toContain('Refused [hidden] and [hidden]');
      const shown = util.inspect([logs, flowData.errors, rejection],
        { depth: null, maxStringLength: null }).toLowerCase();
      expect(shown.includes(LICENSE.toLowerCase())).toBe(false);
      expect(shown.includes(sealed.slice(0, 100).toLowerCase())).toBe(false);
    });
});

test('what is written in place of the License Key stays as it is with a ' +
  'sealed result of the word hidden', async () => {
  const cloud = new Cloud({
    postFailure: {
      statusCode: 400,
      headers: {},
      content: JSON.stringify({ errors: [`Refused ${LICENSE}.`] })
    }
  });
  const { engine, pipeline, logs } = build({ cloud });
  const { evidence } = sealedRequest(engine,
    { 'query.humanconfidence': 'hidden' });

  const { flowData } = await run(pipeline, evidence);

  expect(cloud.posts[0].content.humanconfidence).toBe('hidden');
  const error = flowData.errors.cloud[0].errorMessage;
  expect(error).toContain('Refused [hidden].');
  expect(util.inspect([logs, flowData.errors], { depth: null }))
    .not.toContain('[[hidden]]');
});

test('an error keeps the Retry-After header as it came, whatever the sealed ' +
  'result is', async () => {
  const cloud = new Cloud({
    postFailure: {
      statusCode: 429, headers: { 'retry-after': '60' }, content: 'Busy'
    }
  });
  const { engine, pipeline } = build({ cloud });
  const { evidence } = sealedRequest(engine, { 'query.humanconfidence': '60' });
  const { flowData } = await run(pipeline, evidence);
  expect(cloud.posts[0].content.humanconfidence).toBe('60');
  expect(flowData.errors.cloud[0].responseHeaders)
    .toEqual({ 'retry-after': '60' });
});
