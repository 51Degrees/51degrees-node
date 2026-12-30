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

// The three request line values reach the Evidence exactly as the request
// line carried them, byte for byte, with no decoding and no normalisation,
// and all three are there on every request with the query empty where the
// request line had none (web-integration.md, Populating Evidence).

const PipelineBuilder = require('../pipelineBuilder');
const FlowElement = require('../flowElement');
const BasicListEvidenceKeyFilter = require('../basicListEvidenceKeyFilter');
const Constants = require('../constants');

// What the server.http-request view holds after reading a request whose
// request line carried the method and target given.
const read = (method, target, headers = {}, others = {}) => {
  const flowData = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  }).build().createFlowData();
  flowData.evidence.addFromRequest({
    method,
    url: target,
    headers,
    connection: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' },
    ...others
  });
  return flowData.evidence.get(Constants.evidenceHttpRequest);
};

// Each target, with the path and the query the request line carried. None
// of them is decoded or tidied on the way through.
const TARGETS = [
  ['a percent-encoded slash in the path', '/a%2Fb/c?x=1', '/a%2Fb/c', 'x=1'],
  ['a percent-encoded slash in the query', '/p?x=%2F', '/p', 'x=%2F'],
  ['a plus in the query', '/p?y=a+b', '/p', 'y=a+b'],
  ['a space encoded in the path', '/p%20q?r=1', '/p%20q', 'r=1'],
  ['escapes in the case they were written', '/%c3%a9?q=%C3%A9', '/%c3%a9',
    'q=%C3%A9'],
  ['a doubled slash and dot segments', '//a/./b/../c', '//a/./b/../c', ''],
  ['a question mark with nothing after it', '/p?', '/p', ''],
  ['no query string at all', '/p', '/p', ''],
  ['the root on its own', '/', '/', ''],
  ['two question marks', '/p?a=1?2', '/p', 'a=1?2'],
  ['a full URL, whose host is not part of the path', 'http://h.example/p%20q?r=1',
    '/p%20q', 'r=1'],
  ['a full URL with a port', 'http://h.example:8080/a%2Fb?r=%20', '/a%2Fb',
    'r=%20'],
  ['a full URL with no path', 'http://h.example', '', ''],
  ['a full URL with a query and no path', 'http://h.example?r=1', '', 'r=1'],
  ['an http URL with a path and no host', 'http:/page?r=1', '/page', 'r=1'],
  ['an https URL with a path and no host', 'https:/a%2Fb', '/a%2Fb', ''],
  ['an http URL whose path has no slash first', 'http:a', 'a', ''],
  ['an https URL in capitals', 'HTTPS://h.example/b?r=1', '/b', 'r=1'],
  ['a file URL that names no host', 'file:///p', '/p', ''],
  ['a semicolon and an equals sign in the query', '/p?a=1;b==2', '/p',
    'a=1;b==2']
];

describe.each(TARGETS)('with %s', (name, target, path, query) => {
  test('the path is the bytes the request line carried', () => {
    expect(read('GET', target)['server.request-path']).toBe(path);
  });

  test('the query is the bytes the request line carried', () => {
    expect(read('GET', target)['server.request-query']).toBe(query);
  });

  test('all three request line values and the scheme are there', () => {
    const view = read('GET', target);
    expect(Object.keys(view).filter((key) => key.startsWith('server.request-'))
      .sort())
      .toEqual([
        'server.request-method', 'server.request-path', 'server.request-query',
        'server.request-scheme'
      ]);
  });
});

// Each target, with the Host header and the host the evidence gives.
test.each([
  ['a full URL', 'http://h.example/p', undefined, 'h.example'],
  ['a full URL with a Host header', 'http://h.example/p', 'h.example', 'h.example'],
  ['a full URL with a port', 'http://h.example:8080/p', 'h.example', 'h.example:8080'],
  ['a full URL of a.example', 'http://a.example/p', 'b.example', 'a.example'],
  ['a full URL with no path', 'http://h.example?r=1', undefined, 'h.example'],
  ['a full URL with an IPv6 address', 'http://[2001:db8::1]:81/p', undefined, '[2001:db8::1]:81'],
  ['a full URL with a user name', 'http://a:b@h.example/p', undefined, 'h.example'],
  ['a full URL in capitals', 'HTTP://H.example/p', undefined, 'H.example'],
  ['a full URL of another scheme', 'ws://h.example/p', undefined, 'h.example'],
  ['an http URL that names no host', 'http:///p', 'h.example', undefined],
  ['an http URL with a user name and no host', 'http://user@/p', 'h.example', undefined],
  ['an https URL with a path and no host', 'HTTPS:/p', 'h.example', undefined],
  ['an http URL whose path has no slash first', 'http:a', 'h.example', undefined],
  ['a file URL that names no host', 'file:///p', 'h.example', 'h.example'],
  ['a path', '/p', 'h.example:8080', 'h.example:8080'],
  ['a path and no Host header', '/p', undefined, undefined],
  ['a path that starts with two slashes', '//a/p', 'h.example', 'h.example'],
  ['a path whose query holds a full URL', '/p?u=http://a.example/', 'h.example', 'h.example'],
  ['a path that starts as a scheme does', '/http:a', 'h.example', 'h.example'],
  ['an asterisk', '*', 'h.example', 'h.example']
])('gives the host with %s', (name, target, header, host) => {
  for (const key of ['host', 'Host']) {
    const view = read('GET', target, header === undefined ? {} : { [key]: header });
    const hosts = Object.keys(view).filter((k) => k.toLowerCase() === 'header.host');
    expect(hosts.map((k) => view[k])).toEqual(host === undefined ? [] : [host]);
  }
});

test.each([
  ['a name', { ':authority': 'h.example' }, 'h.example'],
  ['a port', { ':authority': 'h.example:8080' }, 'h.example:8080'],
  ['a user name', { ':authority': 'user@h.example' }, 'h.example'],
  ['the name a.example', { ':authority': 'a.example', host: 'b.example' }, 'a.example'],
  ['no text, and a Host header', { ':authority': '', host: 'h.example' }, 'h.example']
])('gives the host of an HTTP/2 request whose :authority has %s', (name, headers, host) => {
  expect(read('GET', '/p', headers)['header.host']).toBe(host);
});

// The request.url and the request.originalUrl, then the path and query they
// give.
test.each([
  ['a router', '/a%2Fb?x=%20', '/app/a%2Fb?x=%20', '/app/a%2Fb', 'x=%20'],
  ['the root of a router', '/?x=1', '/app?x=1', '/app', 'x=1'],
  ['a full URL', 'http://h.example/a?x=1', 'http://h.example/app/a?x=1', '/app/a', 'x=1'],
  ['no originalUrl', '/a?x=1', undefined, '/a', 'x=1'],
  ['an originalUrl that is null', '/a?x=1', null, '/a', 'x=1'],
  ['an originalUrl that is empty', '/a?x=1', '', '/a', 'x=1'],
  ['an originalUrl that is not text', '/a?x=1', { path: '/b' }, '/a', 'x=1']
])('the path is the one sent with %s', (name, url, originalUrl, path, query) => {
  const view = read('GET', url, { host: 'h.example' }, { originalUrl });
  expect(view['server.request-path']).toBe(path);
  expect(view['server.request-query']).toBe(query);
  expect(view['header.host']).toBe('h.example');
  expect(view['query.x']).toBe(new URLSearchParams(query).get('x'));
});

test('the query parameters are those of request.url', () => {
  const view = read('GET', '/s/shoes?size=9', {}, { originalUrl: '/search?q=shoes' });
  expect(view['server.request-path']).toBe('/search');
  expect(view['server.request-query']).toBe('q=shoes');
  expect(view['query.size']).toBe('9');
  expect(view['query.q']).toBeUndefined();
});

test('the method is the bytes the request line carried', () => {
  expect(read('get', '/p')['server.request-method']).toBe('get');
  expect(read('POST', '/p')['server.request-method']).toBe('POST');
  expect(read('PATCH', '/p')['server.request-method']).toBe('PATCH');
});

test('a request with no method gives the method as empty, not as absent',
  () => {
    const view = read(undefined, '/p');
    expect(view['server.request-method']).toBe('');
    expect('server.request-method' in view).toBe(true);
  });

describe('The scheme of the request', () => {
  const schemeOf = (encrypted, headers, url = '/p') => {
    const flowData = new PipelineBuilder({
      addJavaScriptBuilder: false,
      useSetHeaderProperties: false
    }).build().createFlowData();
    flowData.evidence.addFromRequest(
      { method: 'GET', url, headers, connection: { encrypted } });
    return flowData.evidence.get(
      Constants.evidenceHttpRequest)['server.request-scheme'];
  };

  test.each([
    ['no other header', {}],
    ['an https Referer', { referer: 'https://h.example/' }],
    ['an http Referer', { referer: 'http://h.example/' }],
    ['X-Forwarded-Proto', { 'x-forwarded-proto': 'https' }],
    ['X-Origin-Proto', { 'x-origin-proto': 'http' }],
    ['Forwarded', { forwarded: 'proto=https' }],
    ['the HTTP/2 scheme field', { ':scheme': 'https' }]
  ])('is that of the connection, with %s', (name, headers) => {
    expect(schemeOf(true, headers)).toBe('https');
    expect(schemeOf(undefined, headers)).toBe('http');
    expect(schemeOf(false, headers)).toBe('http');
  });

  test('is evidence where an element accepts it', () => {
    for (const accepts of [true, false]) {
      const flowData = new PipelineBuilder({
        addJavaScriptBuilder: false,
        useSetHeaderProperties: false
      }).add(new FlowElement({
        dataKey: 'one',
        evidenceKeyFilter: new BasicListEvidenceKeyFilter(
          accepts ? ['server.request-scheme'] : [])
      })).build().createFlowData();
      flowData.evidence.addFromRequest(
        { method: 'GET', url: '/p', headers: {}, connection: { encrypted: true } });
      expect(flowData.evidence.get('server.request-scheme'))
        .toBe(accepts ? 'https' : undefined);
      expect(flowData.evidence.getUnaccepted())
        .not.toHaveProperty(['server.request-scheme']);
    }
  });

  test('is not made up for a request with no connection', () => {
    const flowData = new PipelineBuilder().build().createFlowData();
    expect(() => flowData.evidence.addFromRequest(
      { method: 'GET', url: '/p', headers: { referer: 'https://h.example/' } }))
      .toThrow(TypeError);
    expect(flowData.evidence.get(Constants.evidenceHttpRequest)).toBeUndefined();
    expect(flowData.evidence.getAll()).toEqual({});
  });

  test('leaves the HTTP/2 fields out of the request', () => {
    const flowData = new PipelineBuilder({
      addJavaScriptBuilder: false,
      useSetHeaderProperties: false
    }).build().createFlowData();
    flowData.evidence.addFromRequest({
      method: 'GET',
      url: '/p',
      headers: { ':scheme': 'https', 'user-agent': 'agent' },
      connection: { encrypted: false }
    });
    const view = flowData.evidence.get(Constants.evidenceHttpRequest);
    expect(view['header.user-agent']).toBe('agent');
    expect(Object.keys(view).filter((key) => key.includes(':'))).toEqual([]);
  });

  test('is that of the connection where the target is a full URL', () => {
    expect(schemeOf(true, {}, 'http://h.example/p')).toBe('https');
    expect(schemeOf(false, {}, 'https://h.example/p')).toBe('http');
  });
});

describe('The request line as evidence', () => {
  const KEYS = ['server.request-method', 'server.request-path', 'server.request-query'];
  const evidenceOf = (accepted) => {
    const flowData = new PipelineBuilder({
      addJavaScriptBuilder: false,
      useSetHeaderProperties: false
    }).add(new FlowElement({
      dataKey: 'one',
      evidenceKeyFilter: new BasicListEvidenceKeyFilter(accepted)
    })).build().createFlowData();
    flowData.evidence.addFromRequest(
      { method: 'POST', url: '/a%2Fb?c=%2F', headers: {}, connection: {} });
    return flowData.evidence;
  };

  test('each value is evidence, the same as in the view, where it is accepted', () => {
    const evidence = evidenceOf(KEYS);
    const view = evidence.get(Constants.evidenceHttpRequest);
    expect(KEYS.map((key) => evidence.get(key))).toEqual(['POST', '/a%2Fb', 'c=%2F']);
    expect(KEYS.map((key) => view[key])).toEqual(['POST', '/a%2Fb', 'c=%2F']);
  });

  test.each(KEYS)('only %s is evidence where it alone is accepted', (accepted) => {
    const evidence = evidenceOf([accepted]);
    expect(KEYS.filter((key) => evidence.get(key) !== undefined)).toEqual([accepted]);
  });

  test('a value that is not accepted is not set aside', () => {
    const evidence = evidenceOf([]);
    for (const key of KEYS) {
      expect(evidence.get(key)).toBeUndefined();
      expect(evidence.getUnaccepted()).not.toHaveProperty([key]);
    }
  });
});
