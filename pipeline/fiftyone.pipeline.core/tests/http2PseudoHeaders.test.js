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

// The names of an HTTP/2 request that start with a colon, such as :path, are
// pseudo-headers and not headers (RFC 9113 section 8.3).

const http = require('http');
const http2 = require('http2');
const PipelineBuilder = require('../pipelineBuilder');
const Constants = require('../constants');

const TARGET = '/page?a=1';
const HEADERS = { 'user-agent': 'a browser', cookie: 'b=2' };

// Starts a real server, sends it a request, and gives the names of the
// request's headers and the evidence the request adds.
const evidenceOf = async (create, send) => {
  // The Set Headers Element accepts every key.
  const pipeline = new PipelineBuilder().build();
  let result;
  const server = create((request, response) => {
    const { evidence } = pipeline.createFlowData();
    evidence.addFromRequest(request);
    result = {
      names: Object.keys(request.headers),
      accepted: evidence.getAll(),
      unaccepted: evidence.getUnaccepted(),
      view: evidence.get(Constants.evidenceHttpRequest)
    };
    response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  await send(server.address().port);
  await new Promise((resolve) => server.close(resolve));
  return result;
};

const overHttp2 = () => evidenceOf(http2.createServer, async (port) => {
  const client = http2.connect(`http://127.0.0.1:${port}`);
  await new Promise((resolve, reject) => {
    const request = client.request({ ':path': TARGET, ...HEADERS });
    request.on('error', reject);
    request.on('end', resolve);
    request.resume();
    request.end();
  });
  await new Promise((resolve) => client.close(resolve));
});

const overHttp1 = () => evidenceOf(http.createServer, (port) =>
  new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1', port, path: TARGET, headers: HEADERS, agent: false
    }, (response) => {
      response.on('end', resolve);
      response.resume();
    }).on('error', reject);
  }));

test('HTTP/2 pseudo-headers are not added as headers', async () => {
  const { names, accepted, unaccepted, view } = await overHttp2();
  expect(names).toEqual(expect.arrayContaining(
    [':authority', ':method', ':path', ':scheme']));
  for (const evidence of [accepted, unaccepted, view]) {
    expect(Object.keys(evidence).filter((key) => key.includes(':'))).toEqual([]);
  }
  expect(view).toMatchObject({
    'header.user-agent': 'a browser',
    'cookie.b': '2',
    'query.a': '1',
    'server.request-method': 'GET',
    'server.request-path': '/page',
    'server.request-query': 'a=1'
  });
});

test('an HTTP/2 request has the evidence keys of the same HTTP/1.1 request', async () => {
  // HTTP/2 has no Connection header (RFC 9113 section 8.2.2), and it names the
  // host in :authority where HTTP/1.1 has the Host header.
  const keysOf = (evidence) => Object.keys(evidence)
    .filter((key) => !['header.connection', 'header.host'].includes(key)).sort();
  const second = await overHttp2();
  const first = await overHttp1();
  for (const store of ['accepted', 'unaccepted', 'view']) {
    expect(keysOf(second[store])).toEqual(keysOf(first[store]));
  }
  expect(keysOf(second.view)).toContain('header.user-agent');
});
