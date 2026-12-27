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
// line carried them, byte for byte, with no decoding and no normalization,
// except that the path of a full URL that has none is /,
// and all three are there on every request with the query empty where the
// request line had none (web-integration.md lines 100 to 114).

const PipelineBuilder = require('../pipelineBuilder');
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

// Each target, with the path and the query it gives. None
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
  ['a full URL with no path', 'http://h.example', '/', ''],
  ['a full URL with a query and no path', 'http://h.example?r=1', '/', 'r=1'],
  ['a semicolon and an equals sign in the query', '/p?a=1;b==2', '/p',
    'a=1;b==2']
];

describe.each(TARGETS)('with %s', (name, target, path, query) => {
  test('the path is undecoded, and / for a full URL that has none', () => {
    expect(read('GET', target)['server.request-path']).toBe(path);
  });

  test('the query is the bytes the request line carried', () => {
    expect(read('GET', target)['server.request-query']).toBe(query);
  });

  test('all three request line values are there', () => {
    const view = read('GET', target);
    expect(Object.keys(view).filter((key) => key.startsWith('server.request-'))
      .sort())
      .toEqual([
        'server.request-method', 'server.request-path', 'server.request-query'
      ]);
  });
});

// Each target, with the Host header and the host the evidence gives. The host
// of a full URL is used rather than the Host header (RFC 9112 sections 3.2.2
// and 3.3).
test.each([
  ['a full URL with the same host', 'http://h.example/p', 'h.example', 'h.example'],
  ['a full URL with a different host', 'http://h.example/p', 'other.example', 'h.example'],
  ['a full URL with a port', 'http://h.example:8080/p', 'h.example', 'h.example:8080'],
  ['a full URL with no path', 'http://h.example?r=1', 'other.example', 'h.example'],
  ['a full URL with an IPv6 address', 'http://[2001:db8::1]:81/p', 'other.example', '[2001:db8::1]:81'],
  ['a full URL with a user name', 'http://a:b@h.example/p', 'other.example', 'h.example'],
  ['a full URL in capitals', 'HTTP://H.example/p', 'other.example', 'H.example'],
  ['a full URL and no Host header', 'http://h.example/p', undefined, 'h.example'],
  ['a file URL that names no host', 'file:///p', 'other.example', 'other.example'],
  ['an http URL that names no host', 'http:///p', 'other.example', ''],
  ['an https URL in capitals that names no host', 'HTTPS:///p', 'other.example', ''],
  ['an http URL with a user name and no host', 'http://user@/p', 'other.example', ''],
  ['a path', '/p', 'other.example:8080', 'other.example:8080'],
  ['a path that starts with two slashes', '//h.example/p', 'other.example', 'other.example'],
  ['a path whose query holds a full URL', '/p?u=http://h.example/', 'other.example', 'other.example'],
  ['an asterisk', '*', 'other.example', 'other.example']
])('the host is right with %s', (name, target, header, host) => {
  const view = read('GET', target, header === undefined ? {} : { host: header });
  expect(view['header.host']).toBe(host);
});

// Express takes the path a router is mounted at off request.url, and keeps the
// whole target in request.originalUrl. Each has the request.url and the
// request.originalUrl, then the path, query, and host they give.
test.each([
  ['the router', '/a%2Fb?x=%20', '/app/a%2Fb?x=%20', '/app/a%2Fb', 'x=%20', 'h.example'],
  ['the root of the router', '/?x=1', '/app?x=1', '/app', 'x=1', 'h.example'],
  ['a router in a router', '/c?x=1', '/app/b/c?x=1', '/app/b/c', 'x=1', 'h.example'],
  ['a full URL', 'http://t.example/a?x=1', 'http://t.example/app/a?x=1', '/app/a', 'x=1', 't.example'],
  ['no originalUrl', '/a?x=1', undefined, '/a', 'x=1', 'h.example'],
  ['an originalUrl that is null', '/a?x=1', null, '/a', 'x=1', 'h.example'],
  ['an originalUrl that is empty', '/a?x=1', '', '/a', 'x=1', 'h.example'],
  ['an originalUrl that is no text', '/a?x=1', { path: '/b' }, '/a', 'x=1', 'h.example']
])('the path is the one sent with %s', (name, url, originalUrl, path, query, host) => {
  const view = read('GET', url, { host: 'h.example' }, { originalUrl });
  expect(view['server.request-path']).toBe(path);
  expect(view['server.request-query']).toBe(query);
  expect(view['header.host']).toBe(host);
  expect(view['query.x']).toBe(new URLSearchParams(query).get('x'));
});

test('the evidence of a request with a path is the headers and what else it carried', () => {
  expect(read('GET', '/p?a=1', { host: 'h.example', accept: '*/*' })).toEqual({
    'header.host': 'h.example',
    'header.accept': '*/*',
    'header.protocol': 'http',
    'server.client-ip': '127.0.0.1',
    'server.host-ip': '127.0.0.1',
    'query.a': '1',
    'server.request-method': 'GET',
    'server.request-path': '/p',
    'server.request-query': 'a=1'
  });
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
