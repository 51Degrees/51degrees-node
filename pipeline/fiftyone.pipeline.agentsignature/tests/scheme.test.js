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

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { PipelineBuilder, Helpers, BasicListEvidenceKeyFilter } = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const { parseDirectory } = require('../keyDirectory');
const { succeeded } = require('../fetcher');

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const { x } = publicKey.export({ format: 'jwk' });
const KEY_ID = crypto.createHash('sha256')
  .update(JSON.stringify({ crv: 'Ed25519', kty: 'OKP', x })).digest('base64url');
const DIRECTORY = JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', x }] });

// The cases of the specification's agent-signature-element.md page, which
// every language is tested with. One value holds an open quote on purpose.
const CASES = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'scheme-cases.tsv'), 'utf8')
  .split(/\r?\n/).filter((line) => line !== '').map((line) => line.split('\t'));
const NAMES = CASES.shift();
const rows = (kind) => CASES
  .map((values) => Object.fromEntries(NAMES.map((name, i) => [name, values[i]])))
  .filter((row) => row.kind === kind);
const KEYS = ['header.forwarded', 'header.x-origin-proto',
  'header.x-forwarded-proto', 'server.request-scheme', 'header.protocol',
  'query.protocol'];

// The evidence one case gives.
const evidenceOf = (row) => Object.fromEntries(KEYS
  .filter((key) => row[key] !== '<none>' && row[key] !== '-')
  .map((key) => [key, row[key] === '<empty>' ? '' : row[key]]));

// The signature headers of a request signed over each component given.
const sign = (components) => {
  const values = Object.entries(components)
    .map(([name, value]) => [`"${name}"`, value])
    .concat([['"signature-agent";key="s"', '"https://agent.example"']]);
  const params = `(${values.map(([name]) => name).join(' ')});created=1735689600;expires=4889289600;` +
    `keyid="${KEY_ID}";alg="ed25519";tag="web-bot-auth"`;
  const base = [
    ...values.map(([name, value]) => `${name}: ${value}`),
    `"@signature-params": ${params}`
  ].join('\n');
  return {
    signature: `s=:${crypto.sign(null, Buffer.from(base), privateKey).toString('base64')}:`,
    'signature-input': `s=${params}`,
    'signature-agent': 's="https://agent.example"'
  };
};
const under = (prefix, values) => Object.fromEntries(
  Object.entries(values).map(([name, value]) => [`${prefix}.${name}`, value]));

const elementWith = (options) => new AgentSignatureElement({
  cache: {
    lookup: async () =>
      ({ resolved: succeeded(parseDirectory(DIRECTORY), 0, null) })
  },
  clock: () => 1735689601000,
  ...options
});
const flowDataOf = (element) => new PipelineBuilder({
  addJavaScriptBuilder: false, useSetHeaderProperties: false
}).add(element).build().createFlowData();

// The reason reported for the evidence, or for what `add` reads.
const reasonOf = async (element, add) => {
  const flowData = flowDataOf(element);
  add(flowData.evidence);
  await flowData.process();
  expect(flowData.errors).toEqual({});
  return flowData.get('agent-signature').get('agentsignaturereason').value;
};

// The scheme a request is checked with, being the one whose signature is
// verified, or null where the signature's components are not available.
const schemeUsed = async (options, evidence, prefix = 'header') => {
  const reasons = {};
  for (const scheme of ['http', 'https']) {
    const signed = { '@authority': 'example.com', '@scheme': scheme };
    reasons[scheme] = await reasonOf(elementWith(options), (target) =>
      target.addObject({
        [`${prefix}.host`]: 'example.com',
        ...under(prefix, sign(signed)),
        ...evidence
      }));
  }
  if (reasons.http === 'ComponentUnavailable') {
    expect(reasons.https).toBe('ComponentUnavailable');
    return null;
  }
  const verified = Object.keys(reasons)
    .filter((scheme) => reasons[scheme] === 'Verified');
  expect([reasons, verified.length]).toEqual([reasons, 1]);
  return verified[0];
};
const expected = (row) => row.scheme === '<unknown>' ? null : row.scheme;
const optionsOf = (row) => ({
  trustForwardedEvidence: row.trusted === 'yes',
  ...(['<none>', '-'].includes(row['fixed-scheme'])
    ? {}
    : { fixedScheme: row['fixed-scheme'] })
});
const named = (list) => list.map((row) =>
  [Object.values(row).join(' | '), row]);

test('the specification gives 73 cases', () => {
  expect(['direct', 'forwarded', 'authority'].map((kind) => rows(kind).length))
    .toEqual([52, 6, 15]);
  // The file is a copy of the specification's, so a changed row fails here.
  const text = fs.readFileSync(
    path.join(__dirname, 'fixtures', 'scheme-cases.tsv'), 'utf8').replace(/\r\n/g, '\n');
  expect(crypto.createHash('sha256').update(text).digest('hex'))
    .toBe('e8b20d9f1039ead58831e8dc283361ab73fb1be814869251acdbdbda49617ee0');
});

describe('The scheme a signature is checked with', () => {
  test.each(named(rows('direct')))('%s', async (name, row) => {
    expect(await schemeUsed(optionsOf(row), evidenceOf(row)))
      .toBe(expected(row));
  });

  test.each(named(rows('forwarded')))(
    'where it was forwarded: %s', async (name, row) => {
      // Nothing about this server's own request changes it.
      for (const [options, own] of [
        [{}, {}],
        [{ fixedScheme: 'http' }, {}],
        [{ fixedScheme: 'https' }, {}],
        [{}, { 'server.request-scheme': 'http', 'header.protocol': 'https' }],
        [{}, { 'header.x-forwarded-proto': 'http', 'query.request-scheme': 'http' }]
      ]) {
        expect(await schemeUsed({ ...optionsOf(row), ...options },
          { ...own, ...evidenceOf(row) }, 'query')).toBe(expected(row));
      }
    });
});

describe('The authority and the scheme', () => {
  const evidenceFor = (row, signed) => ({
    ...under('header', sign(signed)),
    'header.host': row.host,
    'server.request-scheme': row.scheme === '<unknown>' ? 'ftp' : row.scheme,
    'server.request-path': '/a',
    'server.request-query': 'b=c'
  });

  test.each(named(rows('authority')))('%s', async (name, row) => {
    const unavailable = row.authority === '<unavailable>';
    const authority = unavailable ? row.host : row.authority;
    expect(await reasonOf(elementWith({}), (evidence) =>
      evidence.addObject(evidenceFor(row, { '@authority': authority }))))
      .toBe(unavailable ? 'ComponentUnavailable' : 'Verified');
    const scheme = expected(row);
    const uri = `${scheme || 'https'}://${authority}/a?b=c`;
    expect(await reasonOf(elementWith({}), (evidence) =>
      evidence.addObject(evidenceFor(row, { '@target-uri': uri }))))
      .toBe(scheme === null ? 'ComponentUnavailable' : 'Verified');
  });
});

describe('A Forwarded header', () => {
  const schemeOf = (forwarded) => schemeUsed({ trustForwardedEvidence: true },
    { 'header.forwarded': forwarded, 'server.request-scheme': 'http' });

  test.each([
    ['proto="https"'],
    ['Proto=https;By=203.0.113.43'],
    ['for="[2001:db8::1]:4711";proto=https'],
    ['for="a,b;proto=http";proto="ht\\tps"'],
    ['proto=http,\tproto=https'],
    [';proto=https;']
  ])('is read where it is %j', async (forwarded) => {
    expect(await schemeOf(forwarded)).toBe('https');
  });

  test.each([
    ['proto=https;proto=https'],
    ['proto = https'],
    ['proto=https; for=192.0.2.1'],
    ['proto'],
    ['proto='],
    ['proto=""'],
    ['for=[2001:db8::1];proto=https'],
    ['for="a, proto=https'],
    ['for=192.0.2.1 proto=https'],
    ['for=192.0.2.1"x";proto=https'],
    ['a b, proto=https']
  ])('settles nothing where it is %j', async (forwarded) => {
    expect(await schemeOf(forwarded)).toBeNull();
  });

  test('is matched against its pattern no more often than its length', () => {
    const { requestScheme } = require('../scheme');
    let reads = 0;
    // The parser moves on with every look, so its work can be counted.
    const exec = RegExp.prototype.exec;
    const spy = jest.spyOn(RegExp.prototype, 'exec').mockImplementation(
      function (text) { reads++; return exec.call(this, text); });
    try {
      for (const text of ['a=b,', 'a="\\"",', ';', ' ,', 'a="b']) {
        reads = 0;
        const header = text.repeat(5000);
        requestScheme((key) => key === 'header.forwarded' ? header : undefined,
          { fixedScheme: null, trustForwardedEvidence: true }, false);
        expect(reads).toBeLessThanOrEqual(header.length + 10);
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe('The white space around a scheme', () => {
  test.each([
    ['server.request-scheme', 'header'],
    ['header.protocol', 'header'],
    ['query.protocol', 'query']
  ])('is spaces and tabs, in %s', async (key, prefix) => {
    const options = { trustForwardedEvidence: prefix === 'query' };
    expect(await schemeUsed(options, { [key]: ' \thttps\t ' }, prefix)).toBe('https');
    for (const value of ['https\v', '\u00a0https', 'https\u00a0']) {
      expect(await schemeUsed(options, { [key]: value }, prefix)).toBeNull();
    }
  });
});

describe('A value that is not text', () => {
  test.each(['header.forwarded', 'header.x-origin-proto',
    'header.x-forwarded-proto', 'server.request-scheme'])(
    'does not settle the scheme as %s', async (key) => {
      for (const value of [null, 1, ['https']]) {
        expect(await schemeUsed({ trustForwardedEvidence: true },
          { 'header.protocol': 'https', [key]: value })).toBeNull();
      }
    });
});

describe('A request read by the web integration', () => {
  const requestWith = (headers, encrypted, scheme) => ({
    method: 'GET',
    url: '/a',
    headers: {
      host: 'example.com',
      ...sign({ '@authority': 'example.com', '@scheme': scheme }),
      ...headers
    },
    connection: { encrypted }
  });
  const reasonFor = (options, headers, encrypted, scheme) => reasonOf(
    elementWith(options), (evidence) =>
      evidence.addFromRequest(requestWith(headers, encrypted, scheme)));

  test.each([
    ['no other header', {}],
    ['an https Referer', { referer: 'https://example.com/' }],
    ['an http Referer', { referer: 'http://example.com/' }],
    ['X-Forwarded-Proto', { 'x-forwarded-proto': 'https' }],
    ['Forwarded', { forwarded: 'proto=http' }]
  ])('is checked with the scheme of its connection, with %s', async (name, headers) => {
    for (const [encrypted, scheme, other] of [
      [true, 'https', 'http'], [undefined, 'http', 'https']]) {
      expect(await reasonFor({}, headers, encrypted, scheme))
        .toBe('Verified');
      expect(await reasonFor({}, headers, encrypted, other))
        .toBe('SignatureMismatch');
    }
  });

  test('is checked with what the nearest gateway wrote, where it is trusted', async () => {
    const options = { trustForwardedEvidence: true };
    for (const headers of [{ 'x-forwarded-proto': 'https, http' },
      { forwarded: 'proto=https, for=192.0.2.1;proto=http' }]) {
      expect(await reasonFor(options, headers, true, 'http')).toBe('Verified');
      expect(await reasonFor(options, headers, true, 'https'))
        .toBe('SignatureMismatch');
    }
  });

  test('is checked with the scheme a trusted gateway gives', async () => {
    expect(await reasonFor({ trustForwardedEvidence: true },
      { 'x-forwarded-proto': 'https' }, undefined, 'https'))
      .toBe('Verified');
  });

  test('is checked with the fixed scheme', async () => {
    expect(await reasonFor({ fixedScheme: 'https' },
      { 'x-forwarded-proto': 'http' }, undefined, 'https'))
      .toBe('Verified');
  });
});

describe('The evidence that settles the scheme', () => {
  const SCHEME_KEYS = ['server.request-scheme', 'header.forwarded',
    'header.x-origin-proto', 'header.x-forwarded-proto'];

  test.each([
    ['nothing set', {}, true],
    ['forwarded evidence trusted', { trustForwardedEvidence: true }, true],
    ['a fixed scheme', { fixedScheme: 'https' }, false]
  ])('is accepted but not published, with %s', (name, options, accepted) => {
    const element = elementWith(options);
    const pipeline = flowDataOf(element).pipeline;
    for (const key of SCHEME_KEYS) {
      for (const filter of [element.evidenceKeyFilter, pipeline.evidenceKeyFilter]) {
        expect(Boolean(filter.filterEvidenceKey(key))).toBe(accepted);
        expect(Boolean(filter.filterEvidenceKey(key.toUpperCase()))).toBe(accepted);
      }
      expect(element.evidenceKeyFilter.list).not.toContain(key);
    }
  });

  // The caching headers of a response to a request on a connection.
  const cachingHeaders = (options, headers, encrypted) => {
    const flowData = flowDataOf(elementWith(options));
    flowData.evidence.addFromRequest({
      headers: { host: 'site.example', referer: 'https://site.example/', ...headers },
      connection: { encrypted },
      method: 'GET',
      url: '/'
    });
    const sent = {};
    const response = {
      setHeader: (name, value) => { sent[name] = value; },
      end: () => {}
    };
    expect(Helpers.writeClientSideNotModified(
      { method: 'GET', headers: { 'if-none-match': '*' } }, response, flowData))
      .toBe(true);
    return { etag: sent.ETag, vary: sent.Vary.split(', ') };
  };
  const GATEWAY_HEADERS = ['forwarded', 'x-origin-proto', 'x-forwarded-proto'];

  test.each([
    ['nothing set', {}, true],
    ['forwarded evidence trusted', { trustForwardedEvidence: true }, true],
    ['a fixed scheme', { fixedScheme: 'https' }, false]
  ])('each changes the ETag only where it is read, with %s', (name, options, read) => {
    const etag = (headers, encrypted = false) =>
      cachingHeaders(options, headers, encrypted).etag;
    expect(etag({})).toBe(etag({}));
    expect(etag({}) !== etag({}, true)).toBe(read);
    for (const header of GATEWAY_HEADERS) {
      const prefix = header === 'forwarded' ? 'proto=' : '';
      expect(etag({ [header]: prefix + 'http' }) !== etag({ [header]: prefix + 'https' }))
        .toBe(read);
      expect(etag({ [header]: prefix + 'http' }) !== etag({})).toBe(read);
    }
  });

  test.each([
    ['nothing set', {}, false],
    ['forwarded evidence trusted', { trustForwardedEvidence: true }, true],
    ['a fixed scheme', { fixedScheme: 'https', trustForwardedEvidence: true }, false]
  ])('is in Vary only where the headers count, with %s', (name, options, named) => {
    const { vary } = cachingHeaders(options, {}, false);
    expect(vary).toContain('signature');
    expect(vary).not.toContain('request-scheme');
    for (const header of GATEWAY_HEADERS) {
      expect(vary.includes(header)).toBe(named);
    }
  });
});

describe('A core that does not know unlisted keys', () => {
  test('is refused, unless the scheme is fixed', () => {
    const spy = jest.spyOn(BasicListEvidenceKeyFilter.prototype, 'filterEvidenceKey')
      .mockReturnValue(undefined);
    try {
      expect(() => new AgentSignatureElement()).toThrow('same release');
      expect(() => new AgentSignatureElement({ fixedScheme: 'https' })).not.toThrow();
      expect(() => new AgentSignatureElement({
        fixedScheme: 'https', trustForwardedEvidence: true
      })).toThrow('same release');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('The fixed scheme', () => {
  test.each([undefined, null])('is not set by %p', (fixedScheme) => {
    expect(elementWith({ fixedScheme }).fixedScheme).toBeNull();
  });

  test.each(['', 'HTTPS', ' https', 'https:', 'ftp', 443, true])(
    'refuses %p', (fixedScheme) => {
      expect(() => elementWith({ fixedScheme })).toThrow(RangeError);
    });
});
