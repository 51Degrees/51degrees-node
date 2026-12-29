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

// The cache key is made from the Evidence the engine sends. Two requests that
// differ only in a value it never sends share an answer, and two that differ
// in a listed value it sends have one each.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { LruCache } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');

const KEYS = [
  'header.user-agent', 'header.host', 'header.cookie', 'header.signature',
  'header.request-method', 'header.x-forwarded-proto', 'cookie.51d_a',
  'server.request-method', 'server.request-path', 'server.request-query',
  'query.signature', 'query.signature-input', 'query.signature-agent',
  'query.host', 'query.protocol', 'query.request-method',
  'query.request-path', 'query.request-query', 'query.kept',
  'query.dotted.name', 'query.humanconfidence', 'query.humanconfidencepage'
];

class CountingClient extends MockRequestClient {
  constructor () {
    super({ keys: KEYS, json: { device: { ismobile: false } } });
    this.sent = [];
  }

  post (url, content, origin) {
    this.sent.push(content);
    return super.post(url, content, origin);
  }
}

/**
 * Processes requests one after the other in a Pipeline with a cache.
 *
 * @param {Array<object|Function>} requests what differs from a GET of /, with
 * any other evidence in 'evidence', or a function to call with the engine
 * @returns {Promise<Array<object>>} what was sent to the service
 */
const sentFor = async (requests) => {
  const client = new CountingClient();
  const engine = new CloudRequestEngine({
    resourceKey: 'AAAAAAAAAAAA',
    requestClient: client,
    cache: new LruCache({ size: 10 })
  });
  const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(engine).build();
  await engine.ready();
  for (const request of requests) {
    if (typeof request === 'function') {
      request(engine);
      continue;
    }
    const flowData = pipeline.createFlowData();
    flowData.evidence.addFromRequest({
      method: 'GET',
      url: '/',
      connection: {},
      ...request,
      headers: { host: 'site.example', 'user-agent': 'one', ...request.headers }
    });
    flowData.evidence.addObject(request.evidence ?? {});
    await flowData.process();
    expect(flowData.errors).toEqual({});
  }
  return client.sent;
};

test.each([
  ['the path', { url: '/another' }],
  ['a parameter no element accepts', { url: '/?a=1' }],
  ...['signature', 'signature-input', 'signature-agent', 'host', 'protocol',
    'request-method', 'request-path', 'request-query']
    .map((name) => ['the parameter ' + name, { url: '/?' + name + '=x' }]),
  ['a parameter HOST', { url: '/?HOST=x' }],
  ['a Request-Method header', { headers: { 'request-method': 'POST' } }],
  ['a header the service does not list', { headers: { 'x-other': '1' } }],
  ['a cookie that is not shared', { headers: { cookie: 'a=1' } }],
  ['the Human Confidence page', { url: '/?humanconfidencepage=x' }]
])('requests that differ in %s share an answer', async (name, request) => {
  expect(await sentFor([{}, request])).toHaveLength(1);
});

test.each([
  ['the method', 'request-method', { method: 'POST' }],
  ['the Host header', 'host', { headers: { host: 'other.example' } }],
  ['the User-Agent header', 'user-agent', { headers: { 'user-agent': 'two' } }],
  ['a signature header', 'signature', { headers: { signature: 's=:AAAA:' } }],
  ['a header the service lists', 'x-forwarded-proto',
    { headers: { 'x-forwarded-proto': 'https' } }],
  ['a 51D_ cookie', '51d_a', { headers: { cookie: '51d_a=1' } }],
  ['a parameter the service lists', 'kept', { url: '/?kept=1' }],
  ['a 51D_ parameter', '51D_b', { url: '/?51D_b=1' }],
  ['the header kept', 'kept', { headers: { kept: '1' } }],
  ['the value server.KEPT', 'KEPT', { evidence: { 'server.KEPT': '1' } }],
  ['the value own.kept', 'kept', { evidence: { 'own.kept': '1' } }],
  ['the header dotted.name', 'dotted.name', { headers: { 'dotted.name': '1' } }]
])('requests that differ in %s have an answer each', async (name, field, request) => {
  const sent = await sentFor([{}, request, {}, request]);
  expect(sent).toHaveLength(2);
  expect(sent[0][field]).not.toBe(sent[1][field]);
});

const loop = {};
loop.self = loop;

test.each([
  ['a BigInt', 'header.kept', 1n],
  ['an object that holds itself', 'header.kept', loop],
  ['a BigInt', 'query.kept', 1n]
])('a request with %s under %s is answered each time', async (name, key, value) => {
  const request = { evidence: { [key]: value } };
  expect(await sentFor([request, request, {}, {}])).toHaveLength(3);
});

test('a request with a number or a list is answered from the cache', async () => {
  const request = { evidence: { 'header.kept': 1, 'own.kept': ['a', 'b'] } };
  expect(await sentFor([request, request])).toHaveLength(1);
});

test('the evidence keys can be added to', async () => {
  const later = { headers: { later: '1' } };
  expect(await sentFor([{}, later])).toHaveLength(1);
  expect(await sentFor([{}, later,
    (engine) => engine.evidenceKeyFilter.list.push('query.later'), later
  ])).toHaveLength(2);
});

test('a request with a sealed result never shares an answer', async () => {
  const sealed = { url: '/?humanconfidence=sealed&humanconfidencepage=x' };
  expect(await sentFor([{}, sealed, sealed, {}])).toHaveLength(3);
});
