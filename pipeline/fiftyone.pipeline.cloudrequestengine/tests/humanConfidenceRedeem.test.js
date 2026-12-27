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

    // The answer cached for the same Evidence is the one with no Value.
    const { flowData: after } = await run(pipeline,
      Object.assign({}, plain, more));
    expect(cloud.posts).toHaveLength(1);
    expect(read(after)).toEqual(
      { HumanConfidence: 'Low', HumanConfidenceSource: 'Passive' });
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

// The value comes from the browser, so it can be anything, and an error for
// one that is too long must not quote it with the License Key beside it.
describe('a sealed result of a million characters', () => {
  test.each([
    ['letters', 'Ab1.'.repeat(250000)],
    ['characters an expression escapes', '+'.repeat(1000000)]
  ])('leaves neither itself nor the License Key in an error: %s',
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
      const started = Date.now();

      const { flowData, rejection } = await run(pipeline, evidence);

      expect(Date.now() - started).toBeLessThan(5000);
      expect(cloud.posts[0].content.humanconfidence === sealed).toBe(true);
      const error = flowData.errors.cloud[0].errorMessage;
      expect(error.slice(-200)).toContain('Refused [hidden] and [hidden]');
      const shown = util.inspect([logs, flowData.errors, rejection],
        { depth: null, maxStringLength: null }).toLowerCase();
      expect(shown.includes(LICENSE.toLowerCase())).toBe(false);
      expect(shown.includes(sealed.slice(0, 1000).toLowerCase())).toBe(false);
    }, 30000);
});
