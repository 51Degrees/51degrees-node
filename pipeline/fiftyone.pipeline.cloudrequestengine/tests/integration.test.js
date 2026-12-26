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

const path = require('path');
const CloudRequestEngine = require('../cloudRequestEngine');
const RequestClient = require('../requestClient');
const keys = require('./liveCloudKeys');

// CloudEngine does not use relative path to import module so update the module
// lookups path here via setting of NODE_PATH environment variable.
const parentDir = path.resolve(__dirname, '../..');
process.env.NODE_PATH = parentDir + path.delimiter + process.env.NODE_PATH;
require('module').Module._initPaths();

const cloudEnginePath = path.resolve(__dirname, '..', 'cloudEngine');

const CloudEngine = require(cloudEnginePath);
// The Pipeline comes from the same copy of fiftyone.pipeline.core that the
// engine is built on. Where Publish installs the packages, the repository's
// own copy is a different one, and its Flow Data does not wait for an
// engine built on the installed copy.
const { PipelineBuilder } = require('fiftyone.pipeline.core');

// These tests call the live cloud service, so each fails rather than
// skips when no resource key is set.
const myResourceKey = keys.findKey(keys.RESOURCE_KEY_NAME);

// These tests check what the service answers, not how fast, so they wait
// longer than the Cloud Request Engine's 2 second default, which is the one
// customers get and is left as it is. On 26 December 2026 the slowest of
// 2,880 answers, 240 on each entry of ci/options.json, took 0.47 seconds, with
// this file running alone. The limit is about 20 times that, because one answer
// on 23 December took more than 2 seconds, and how much more isn't known.
const cloudTimeoutSeconds = 10;

// A call waits for the two discovery requests, made together, and then for
// its own. The longest test makes two calls, so it can wait for four time
// limits in turn. The time limit of a test has to be longer than that, or it
// would stop a slow request before the engine does.
jest.setTimeout((4 * cloudTimeoutSeconds + 5) * 1000);

// What each request of this file asked for, how it ended, and how long it took.
// A line reads "started" until the request ends, so one that never does shows.
const requestTimes = [];

/**
 * Notes how long a request takes to be answered in full or to fail.
 *
 * @param {string} method the HTTP method
 * @param {string} url the URL, whose query and resource key are left out
 * @param {Function} send sends the request and returns its promise
 * @returns {Promise<string>} the promise of the request
 */
const timed = function (method, url, send) {
  const started = performance.now();
  // The key goes before the query does, as a key could hold a question mark.
  const asked = url.split(myResourceKey).join('<key>').split('?')[0];
  const line = requestTimes.push(`${method} ${asked} started`) - 1;
  const note = (outcome) => {
    const seconds = ((performance.now() - started) / 1000).toFixed(3);
    requestTimes[line] = `${method} ${asked} ${outcome} in ${seconds} seconds`;
  };
  // Only a code is noted of a failure, as its text could hold a key.
  const reason = (error) => (error && (error.statusCode ||
    (error.cause && error.cause.code) || error.name)) || 'no reason given';
  const request = send();
  request.then(() => note('answered'),
    (error) => note(`failed (${reason(error)})`));
  return request;
};

/**
 * The client the engine uses, which also notes the time of each request, so
 * the time limit can be compared with what the service does on each system.
 */
class TimedRequestClient extends RequestClient {
  get (url, ...rest) {
    return timed('GET', url, () => super.get(url, ...rest));
  }

  post (url, ...rest) {
    return timed('POST', url, () => super.post(url, ...rest));
  }
}

afterAll(() => {
  if (requestTimes.length > 0) {
    console.log(requestTimes.join('\n'));
  }
});

/**
 * Fails with the message for a missing key when no key is set.
 *
 * @param {string} product the product the key has to carry
 * @param {string} asksFor what the test asks the cloud service for
 */
const requireKey = function (product, asksFor) {
  if (!myResourceKey) {
    throw new Error(keys.noKeyMessage(keys.RESOURCE_KEY_NAME, product,
      asksFor));
  }
};

/**
 * Verify that cloud engine returns isMobile property in response.
 * This is an integration test that uses the live cloud service
 * so any problems with that service could affect the result
 * of this test.
 */
test('valid response', async () => {
  requireKey('device', 'the IsMobile property of a User-Agent');
  const cloud = new CloudRequestEngine({
    resourceKey: myResourceKey,
    timeoutSeconds: cloudTimeoutSeconds,
    requestClient: new TimedRequestClient()
  });
  const engine = new CloudEngine();
  engine.dataKey = 'device';
  const pipeline = new PipelineBuilder()
    .add(cloud)
    .add(engine)
    .build();

  const data = pipeline.createFlowData();
  data.evidence.add('header.user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:78.0) Gecko/20100101 Firefox/78.0');
  await data.process();
  expect(data.device.ismobile.hasValue).toBe(true);
});

/**
 * Verify that making POST request with SequenceElement evidence
 * will not return any errors from cloud.
 * This is an integration test that uses the live cloud service
 * so any problems with that service could affect the result
 * of this test.
 */
test('post with sequence evidence', async () => {
  requireKey('device', 'device detection with sequence evidence');

  const cloud = new CloudRequestEngine({
    resourceKey: myResourceKey,
    timeoutSeconds: cloudTimeoutSeconds,
    requestClient: new TimedRequestClient()
  });
  const engine = new CloudEngine();
  engine.dataKey = 'device';
  const pipeline = new PipelineBuilder()
    .add(cloud)
    .add(engine)
    .build();

  const data = pipeline.createFlowData();
  data.evidence.add('query.session-id', '8b5461ac-68fc-4b18-a660-7bd463b2537a');
  data.evidence.add('query.sequence', 1);
  const result = await data.process();
  expect(Object.entries(result.errors).length).toBe(0);
});

/**
 * Makes a server's call through the engine, with the given requested
 * Properties. The engine sends the end user's User-Agent as evidence and
 * never as its own HTTP User-Agent header. The usage is sent as
 * query.id.usage, whose name contains a dot and must reach the service
 * whole. The standard usage is a marketing one, so the key needs the
 * CloudV5FODiD product as well as FODid.
 *
 * @param {Array<string>} requestedProperties the Properties to request
 * @param {object} pageValues further query evidence, such as the browser
 * test answers
 * @returns {Promise<object>} the answer from the cloud service
 */
const serverCall = async (requestedProperties, pageValues) => {
  const cloud = new CloudRequestEngine({
    resourceKey: myResourceKey,
    requestedProperties,
    timeoutSeconds: cloudTimeoutSeconds,
    requestClient: new TimedRequestClient()
  });
  const pipeline = new PipelineBuilder()
    .add(cloud)
    .build();
  await cloud.ready();
  // The product name keeps the case the service gives it, such as FODid.
  const fodidProduct = Object.entries(cloud.flowElementProperties)
    .find(([name]) => name.toLowerCase() === 'fodid');
  if (!fodidProduct || !fodidProduct[1].idprobglobal) {
    throw new Error(keys.missingMessage(
      'fodid.idprobglobal in the accessible properties', undefined,
      'FODid'));
  }

  const data = pipeline.createFlowData();
  data.evidence.add('header.user-agent', 'Mozilla/5.0 (Windows NT 10.0; ' +
    'Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/120.0.0.0 Safari/537.36');
  data.evidence.add('server.client-ip', '81.2.69.142');
  data.evidence.add('query.id.usage', 'standard');
  for (const [name, value] of Object.entries(pageValues || {})) {
    data.evidence.add('query.' + name, value);
  }
  await data.process();
  return JSON.parse(data.cloud.cloud);
};

/**
 * Verify that a server whose call requests the 51Did gets one on the call
 * that carries the browser test answers. Where the key lists
 * HumanConfidence, the first call is given the browser tests and no 51Did,
 * so the 51Did can carry the result of those tests. The tests' answer, once
 * they have run, is the sealed HumanConfidence from the first call, sent
 * as 51D_BTDone. This is an integration test that uses the live cloud
 * service.
 */
test('51Did on the call that carries the browser test answers', async () => {
  requireKey('FODid', 'FODiD.IdProbGlobal for the standard usage, which ' +
    'also needs the CloudV5FODiD product');
  const first = await serverCall(['FODiD.IdProbGlobal']);
  const sealed = first.derived && first.derived.humanconfidence;
  if (typeof sealed !== 'string' || !/^[A-Za-z0-9_-]{40,}$/.test(sealed)) {
    throw new Error(keys.missingMessage(
      'a sealed derived.humanconfidence on the first call', undefined,
      'HumanConfidence'));
  }
  expect(first.fodid.idprobglobal).toBeNull();
  expect(first.fodid.idprobglobalnullreason).toMatch(new RegExp(
    '^Can not form IdProbGlobal\\. The browser test answers have not ' +
    'come back yet'));

  const fodid = (await serverCall(['FODiD.IdProbGlobal'],
    { '51D_BTDone': sealed })).fodid;
  if (!fodid || typeof fodid.idprobglobal !== 'string' ||
    fodid.idprobglobal.length === 0) {
    throw new Error(keys.missingMessage('a 51Did for id.usage=standard',
      fodid && fodid.idprobglobalnullreason,
      fodid ? 'CloudV5FODiD' : 'FODid'));
  }
  expect(fodid.idprobglobalnullreason).toBeUndefined();
});
