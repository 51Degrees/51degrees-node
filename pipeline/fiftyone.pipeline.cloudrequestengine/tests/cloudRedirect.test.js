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

// No call the Cloud Request Engine makes follows a redirect, whatever
// credential it carries, as cloud-request-engine.md sets out in "HTTP
// requests". Each test answers from a stand-in HTTP server on a local port,
// with the Location pointing to a second stand-in, which must get nothing.

const http = require('http');
const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../cloudRequestEngine');
const CloudDiscoveryState = require('../cloudDiscoveryState');
const RequestClient = require('../requestClient');
const RequestClientError = require('../requestClientError');

// Made-up keys, with no run of four characters that a message also holds.
const RESOURCE = 'AQZx7Wq2Kp9Vm4NOTREAL';
const LICENSE = 'LKJ8Rt3Yb6Hn1Qz5NOTREAL';

const KEYS = ['header.user-agent'];
const PROPERTIES = {
  Products: {
    device: {
      DataTier: 'CloudV4Free',
      Properties: [{ Name: 'IsMobile', Type: 'Bool', Category: 'Device' }]
    }
  }
};
const ANSWER = { device: { ismobile: true } };

/**
 * Starts a stand-in server on a local port that counts its requests and
 * answers each from the function given.
 *
 * @param {Function} answer given the path, gives the status, body and
 * headers
 * @returns {Promise<object>} the stand-in, with its base URL, its requests
 * and a close function
 */
function standIn (answer) {
  const requests = [];
  const server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      requests.push(request.url);
      const { status, body = '', headers = {} } = answer(request.url);
      response.writeHead(status, headers);
      response.end(body);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        base: `http://127.0.0.1:${server.address().port}/api/v4/`,
        requests,
        close: () => new Promise((resolve) => server.close(resolve))
      });
    });
  });
}

const servers = [];
afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop().close();
  }
});

/**
 * Starts the two stand-ins: the second answers everything, and the first
 * answers a redirect to the second for the path named, and everything
 * else as the cloud service would.
 *
 * @param {number} status the redirect status code
 * @param {string} redirected the start of the path that is redirected,
 * below the API base
 * @returns {Promise<{first: object, second: object}>} the stand-ins
 */
async function standIns (status, redirected) {
  const second = await standIn(() => ({
    status: 200, body: JSON.stringify(ANSWER)
  }));
  servers.push(second);
  const first = await standIn((url) => {
    const path = url.replace(/^\/api\/v4\//, '');
    if (path.startsWith(redirected)) {
      return {
        status,
        body: 'Moved',
        headers: { Location: second.base + redirected }
      };
    }
    if (path.startsWith('evidencekeys')) {
      return { status: 200, body: JSON.stringify(KEYS) };
    }
    if (path.startsWith('accessibleproperties')) {
      return { status: 200, body: JSON.stringify(PROPERTIES) };
    }
    return { status: 200, body: JSON.stringify(ANSWER) };
  });
  servers.push(first);
  return { first, second };
}

/**
 * Every message in a failure.
 *
 * @param {*} failure what a call rejected with
 * @returns {string} the messages
 */
const messagesOf = (failure) => (Array.isArray(failure) ? failure : [failure])
  .map((error) => error && error.message)
  .join('\n');

/**
 * Checks a text holds no part of either key, four characters at a time.
 *
 * @param {string} text the text
 */
const expectNoKey = (text) => {
  for (const key of [RESOURCE, LICENSE]) {
    const parts = Array.from({ length: key.length - 3 },
      (unused, i) => key.slice(i, i + 4));
    expect(parts.filter((part) => text.includes(part))).toEqual([]);
  }
};

describe.each([302, 307])('a %d answer', (status) => {
  test.each([
    ['evidencekeys', 'a Resource Key', { resourceKey: RESOURCE }],
    ['accessibleproperties', 'a Resource Key', { resourceKey: RESOURCE }],
    ['accessibleproperties', 'a Resource Key and a License Key', {
      resourceKey: RESOURCE, licenseKey: LICENSE
    }]
  ])('to the %s call with %s is a failure, and is not followed',
    async (call, credential, keys) => {
      const { first, second } = await standIns(status, call);
      const engine = new CloudRequestEngine(Object.assign(
        { baseURL: first.base }, keys));
      const failure = await engine.ready().then(() => undefined,
        (errors) => errors);

      const text = messagesOf(failure);
      expect(text).toContain(`${first.base}${call}`);
      expect(text).toContain(`'${status}'`);
      expect(text).toMatch(/redirect/);
      expectNoKey(text);
      expect(first.requests.length).toBeGreaterThan(0);
      expect(second.requests).toHaveLength(0);
    });

  test.each([
    ['a Resource Key', { resourceKey: RESOURCE }],
    ['a Resource Key and a License Key', {
      resourceKey: RESOURCE, licenseKey: LICENSE
    }],
    ['a License Key', {
      licenseKey: LICENSE, requestedProperties: ['device.ismobile']
    }]
  ])('to the json call with %s is a failure, and is not followed',
    async (credential, keys) => {
      const path = keys.resourceKey === undefined ? 'json' : RESOURCE;
      const { first, second } = await standIns(status, path);
      const engine = new CloudRequestEngine(Object.assign({
        baseURL: first.base,
        discoveryState: new CloudDiscoveryState(KEYS, PROPERTIES)
      }, keys));
      const pipeline = new PipelineBuilder({
        addJavaScriptBuilder: false,
        useSetHeaderProperties: false,
        suppressProcessExceptions: true
      }).add(engine).build();
      pipeline.on('error', () => {});
      const flowData = pipeline.createFlowData();
      flowData.evidence.add('header.user-agent', 'Mozilla/5.0 (test)');
      await flowData.process();
      const failure = await flowData.cloud.getAsync('cloud').then(
        () => undefined, (errors) => errors);

      const text = messagesOf(failure);
      expect(text).toContain(first.base);
      expect(text).toContain('json');
      expect(text).toContain(`'${status}'`);
      expect(text).toMatch(/redirect/);
      expectNoKey(text);
      // The error recorded in the Flow Data has the same message.
      const recorded = Object.values(flowData.errors).flat();
      expect(recorded.length).toBeGreaterThan(0);
      expectNoKey(messagesOf(recorded));
      expect(first.requests).toHaveLength(1);
      expect(second.requests).toHaveLength(0);
    });
});

describe('RequestClient', () => {
  test.each([
    ['get', 301], ['get', 302], ['get', 303], ['get', 307], ['get', 308],
    ['post', 301], ['post', 302], ['post', 303], ['post', 307], ['post', 308]
  ])('%s rejects a %d answer with its status and does not follow it',
    async (method, status) => {
      const { first, second } = await standIns(status, 'anything');
      const client = new RequestClient();
      const url = first.base + 'anything';
      const failure = await (method === 'get'
        ? client.get(url)
        : client.post(url, { license: LICENSE })
      ).then(() => undefined, (error) => error);

      expect(failure).toBeInstanceOf(RequestClientError);
      expect(failure.statusCode).toBe(status);
      expect(Object.keys(failure.headers || {})
        .map((name) => name.toLowerCase())).not.toContain('location');
      expect(second.requests).toHaveLength(0);
    });

  // Only a redirect changes. Every other status code is handled as before:
  // below 400 the content is the answer, and from 400 the call rejects.
  test.each([
    ['get', 200], ['get', 300], ['get', 304], ['get', 399],
    ['post', 200], ['post', 300], ['post', 304], ['post', 399]
  ])('%s gives the content of a %d answer, as before', async (method, status) => {
    const body = status === 304 ? '' : JSON.stringify(ANSWER);
    const server = await standIn(() => ({ status, body }));
    servers.push(server);
    const client = new RequestClient();
    const url = server.base + 'anything';
    const content = await (method === 'get'
      ? client.get(url)
      : client.post(url, { license: LICENSE }));

    expect(content).toBe(body);
  });

  test.each([
    ['get', 400], ['get', 404], ['get', 500], ['get', 503],
    ['post', 400], ['post', 404], ['post', 500], ['post', 503]
  ])('%s rejects a %d answer with its status, headers and content, as before',
    async (method, status) => {
      const server = await standIn(() => ({
        status, body: 'Failed', headers: { 'X-Test': 'kept' }
      }));
      servers.push(server);
      const client = new RequestClient();
      const url = server.base + 'anything';
      const failure = await (method === 'get'
        ? client.get(url)
        : client.post(url, { license: LICENSE })
      ).then(() => undefined, (error) => error);

      expect(failure).toBeInstanceOf(RequestClientError);
      expect(failure.message).toBe(`The request failed with status ${status}`);
      expect(failure.statusCode).toBe(status);
      expect(failure.headers['x-test']).toBe('kept');
      expect(failure.content).toBe('Failed');
    });
});

describe('the error for a redirect', () => {
  test('holds the response headers without the Location', async () => {
    const { first, second } = await standIns(302, 'evidencekeys');
    const engine = new CloudRequestEngine({
      baseURL: first.base, resourceKey: RESOURCE
    });
    const failure = await engine.ready().then(() => undefined,
      (errors) => errors);

    const errors = Array.isArray(failure) ? failure : [failure];
    const redirect = errors.find((error) => error && error.httpStatusCode === 302);
    expect(redirect).toBeDefined();
    const names = Object.keys(redirect.responseHeaders || {})
      .map((name) => name.toLowerCase());
    expect(names.length).toBeGreaterThan(0);
    expect(names).not.toContain('location');
    expect(JSON.stringify(redirect)).not.toContain(second.base);
    expect(second.requests).toHaveLength(0);
  });
});
