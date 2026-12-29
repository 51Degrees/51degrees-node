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

// The cases of agent-signature-element.md for a front Pipeline, which passes
// its Evidence on to a service that reads the eight signature names. For each
// request, what the Cloud Request Engine, usage sharing and the JavaScript
// Builder pass on is read. The names are matched as whole keys in any letter
// case (advertize-accepted-evidence.md, Passing Evidence on).

const {
  PipelineBuilder, FlowElement, ElementDataDictionary,
  BasicListEvidenceKeyFilter, Constants, passedOnValue
} = require('fiftyone.pipeline.core');
const { AgentSignatureElement } =
  require('../../fiftyone.pipeline.agentsignature');
const { ShareUsage } = require('../../fiftyone.pipeline.engines.fiftyone');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');

const NAMES = ['signature', 'signature-input', 'signature-agent', 'host',
  'protocol', 'request-method', 'request-path', 'request-query'];

class RecordingClient extends MockRequestClient {
  post (url, content, origin) {
    this.sent = content;
    return super.post(url, content, origin);
  }
}

/**
 * An element of the operator's own, which accepts and publishes the keys.
 *
 * @param {Array<string>} keys the keys
 * @returns {FlowElement} the element, whose seen holds the values it was given
 */
const elementAccepting = (keys) => {
  const element = new FlowElement({
    dataKey: 'own',
    evidenceKeyFilter: new BasicListEvidenceKeyFilter(keys),
    processInternal: function (flowData) {
      element.seen = keys.map((key) => flowData.evidence.get(key));
      flowData.setElementData(new ElementDataDictionary({
        flowElement: this, contents: {}
      }));
    }
  });
  return element;
};

/**
 * Processes a request in a front Pipeline.
 *
 * @param {object} request what differs from a GET of / with a Host header
 * @param {object} options the settings of the front Pipeline
 * @param {boolean} options.trusted whether the Agent Signature Element trusts
 * forwarded evidence
 * @param {Array<string>} [options.keys] the keys the service lists
 * @param {FlowElement} [options.own] an element of the operator's own
 * @param {object} [options.added] Evidence the application adds
 * @param {object} [options.usage] settings of usage sharing
 * @returns {Promise<object>} what was sent to the service and its cache key,
 * what usage sharing shares of the request and compares to find a repeat, and
 * the parameters written to the script
 */
const pass = async (request, { trusted, keys, own, added = {}, usage = {} }) => {
  const client = new RecordingClient({
    keys: ['header.user-agent', 'query.kept'].concat(keys || [])
  });
  const engine = new CloudRequestEngine({
    resourceKey: 'AAAAAAAAAAAA', requestClient: client
  });
  const share = new ShareUsage({ requestedPackageSize: 100, ...usage });
  const track = jest.spyOn(share.tracker, 'track');
  const pipeline = new PipelineBuilder({
    javascriptBuilderSettings: { minify: false }
  })
    .add(new AgentSignatureElement({ trustForwardedEvidence: trusted }))
    .add(own || elementAccepting(['header.user-agent']))
    .add(engine).add(share).build();
  await engine.ready();
  const flowData = pipeline.createFlowData();
  flowData.evidence.addFromRequest({
    method: 'GET',
    url: '/',
    connection: { encrypted: true },
    ...request,
    headers: { host: 'site.example', ...request.headers }
  });
  flowData.evidence.addObject(added);
  await flowData.process();
  expect(flowData.errors).toEqual({});
  const shared = {};
  const { evidenceData } = share.getDataFromEvidence(flowData);
  for (const [category, fields] of Object.entries(evidenceData)) {
    for (const [field, value] of Object.entries(fields)) {
      shared[(category + '.' + field).toLowerCase()] = value;
    }
  }
  const script = flowData.get('javascriptbuilder').javascript;
  const written = JSON.parse(
    /renderedParameters = function\(\) \{ return (\{.*\}); \}/.exec(script)[1]);
  return {
    sent: client.sent,
    cacheKey: engine.cacheKey(flowData),
    shared,
    compared: track.mock.calls[0][0],
    written
  };
};

const form = (body) => ({
  method: 'POST',
  body,
  headers: { 'content-type': 'application/x-www-form-urlencoded' }
});
const SIGNED = {
  signature: 'from the header', 'signature-input': 'from the header'
};

// The request, what the service gets for the eight names, where that isn't
// what the Host header, the connection, and the request line give, and the
// rest of the front Pipeline.
const CASES = [
  ['host in the address', { url: '/?host=other.example' }],
  ['signature in the address', { url: '/?signature=x' }],
  ['signature-input in the address', { url: '/?signature-input=x' }],
  ['all three in the address, and signature headers',
    { url: '/?host=other.example&signature=x&signature-input=x', headers: SIGNED },
    SIGNED],
  ['all three as form fields', form({
    host: 'other.example', signature: 'x', 'signature-input': 'x'
  })],
  ['host in the address, which the service lists',
    { url: '/?host=other.example' }, {}, { keys: ['query.host'] }],
  ['HOST in the address', { url: '/?HOST=other.example' }],
  ['protocol in the address', { url: '/?protocol=other' }],
  ['request-method in the address of a POST',
    { ...form({}), url: '/?request-method=GET' }],
  ['signature-agent in the address', { url: '/?signature-agent=x' }],
  ['host that the application added', {}, {},
    { added: { 'query.host': 'other.example' } }],
  ['request-path and request-query in the address',
    { url: '/?request-path=x&request-query=x' }]
];

describe.each([[false], [true]])('With forwarded evidence trusted %p', (trusted) => {
  const sentFor = (content) => {
    const sent = {};
    for (const [name, value] of Object.entries(content)) {
      if (NAMES.includes(name.toLowerCase())) {
        sent[name.toLowerCase()] = value;
      }
    }
    return sent;
  };
  const expectNotPassedOn = ({ shared, written }) => {
    for (const name of NAMES) {
      expect(Object.keys(shared)).not.toContain('query.' + name);
      expect(Object.keys(written).map((key) => key.toLowerCase()))
        .not.toContain(name);
    }
    expect(shared['header.host']).toBe('site.example');
  };

  test.each(CASES)('%s', async (name, request, differs = {}, settings = {}) => {
    const passed = await pass(request, { trusted, ...settings });
    expect(sentFor(passed.sent)).toEqual({
      host: 'site.example',
      protocol: 'https',
      'request-method': request.method || 'GET',
      ...differs
    });
    expectNotPassedOn(passed);
  });

  test("an element of the operator's own still gets query.host", async () => {
    const own = elementAccepting(['query.host']);
    const passed = await pass({ url: '/?host=other.example' }, { trusted, own });
    expect(own.seen).toEqual(['other.example']);
    expect(sentFor(passed.sent).host).toBe('site.example');
    expectNotPassedOn(passed);
  });

  test('a Request-Method header does not replace the method', async () => {
    const own = elementAccepting(['header.request-method']);
    const passed = await pass(
      { method: 'POST', headers: { 'Request-Method': 'GET' } }, { trusted, own });
    expect(own.seen).toEqual(['GET']);
    expect(sentFor(passed.sent)['request-method']).toBe('POST');
  });

  test('any other accepted parameter is passed on', async () => {
    const { sent, shared, written } =
      await pass({ url: '/?kept=yes&my.host=yes' }, { trusted, keys: ['query.my.host'] });
    expect([sent.kept, sent['my.host']]).toEqual(['yes', 'yes']);
    expect([shared['query.kept'], shared['query.my.host']]).toEqual(['yes', 'yes']);
    expect(written).toMatchObject({ kept: 'yes', 'my.host': 'yes' });
  });
});

describe.each([
  ['nothing listed', {}, undefined],
  ['the headers listed',
    {}, ['header.authorization', 'header.Proxy-Authorization', 'header.referer']],
  ['all evidence shared', { shareAll: true }, undefined]
])('Headers for this server only, with %s', (name, usage, keys) => {
  const HEADERS = {
    Authorization: 'for this server',
    'Proxy-Authorization': 'for this proxy',
    Referer: 'https://site.example/a?b=c?d',
    'X-Other': 'a?b'
  };
  const passHeaders = (headers, own) =>
    pass({ headers }, { trusted: false, keys, usage, own });

  test('the credentials are left out and Referer has no query string', async () => {
    const { sent, shared } = await passHeaders(HEADERS);
    const fields = {};
    for (const [field, value] of Object.entries(sent)) {
      fields[field.toLowerCase()] = value;
    }
    expect(Object.keys(fields)).not.toContain('authorization');
    expect(Object.keys(fields)).not.toContain('proxy-authorization');
    expect(Object.keys(shared)).not.toContain('header.authorization');
    expect(Object.keys(shared)).not.toContain('header.proxy-authorization');
    expect([fields.referer, shared['header.referer']])
      .toEqual(['https://site.example/a', 'https://site.example/a']);
    expect([fields['x-other'], shared['header.x-other']]).toEqual(['a?b', 'a?b']);
  });

  test("an element of the operator's own still gets the whole values", async () => {
    const own = elementAccepting(['header.authorization', 'header.referer']);
    await passHeaders(HEADERS, own);
    expect(own.seen).toEqual([HEADERS.Authorization, HEADERS.Referer]);
  });

  test('requests that differ only there have one cache key and one record', async () => {
    const passed = [
      await passHeaders(HEADERS),
      await passHeaders({
        ...HEADERS, Authorization: 'another', Referer: 'https://site.example/a?e'
      }),
      await passHeaders({ ...HEADERS, Referer: 'https://site.example/other' }),
      await passHeaders({ Referer: HEADERS.Referer, 'X-Other': HEADERS['X-Other'] })
    ];
    const [first, same, other, without] = passed;
    expect(same.compared).toStrictEqual(first.compared);
    expect(without.compared).toStrictEqual(first.compared);
    expect(without.cacheKey).toBe(first.cacheKey);
    expect(other.compared).not.toEqual(first.compared);
    expect(same.cacheKey).toBe(first.cacheKey);
    if (keys !== undefined) {
      expect(other.cacheKey).not.toBe(first.cacheKey);
    }
  });
});

test.each([
  ['header.authorization', 'x', undefined],
  ['Header.Authorization', 'x', undefined],
  ['HEADER.PROXY-AUTHORIZATION', 'x', undefined],
  ['query.header.authorization', 'x', undefined],
  ['a.b.Header.Proxy-Authorization', 'x', undefined],
  ['query.x-header.authorization', 'x', 'x'],
  ['query.authorization', 'x', 'x'],
  ['header.x-authorization', 'x', 'x'],
  ['header.Referer', 'https://a.example/b', 'https://a.example/b'],
  ['header.referer', 'https://a.example/b?', 'https://a.example/b'],
  ['header.referer', '?a', ''],
  ['query.referer', 'https://a.example/b?c', 'https://a.example/b?c'],
  ['header.accept', 1, 1]
])('what is passed on of %s with the value %p', (key, value, expected) => {
  expect(passedOnValue(key, value)).toBe(expected);
});

test('the names are the same in the core package', () => {
  expect(Constants.evidenceNeverPassedOn)
    .toEqual(NAMES.map((name) => 'query.' + name));
});
