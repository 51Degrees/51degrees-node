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

const { EventEmitter } = require('events');
const { createHttpsClient, checkedLookup } = require('../httpsClient');

// A stand-in for https.request that plays a scripted response, so the client's
// own logic is tested with no network.
const fakeRequest = (script) => (options, responseCallback) => {
  const request = new EventEmitter();
  request.end = () => {
    process.nextTick(() => {
      if (script.capture) {
        script.capture(options);
      }
      if (script.errorOnRequest) {
        request.emit('error', new Error(script.errorOnRequest));
        return;
      }
      if (script.emitTimeout) {
        request.emit('timeout');
        return;
      }
      const response = new EventEmitter();
      response.statusCode = script.status === undefined ? 200 : script.status;
      response.headers = script.headers || {};
      responseCallback(response);
      for (const chunk of script.chunks || []) {
        response.emit('data', chunk);
      }
      response.emit('end');
    });
  };
  request.destroy = (error) => {
    if (error) {
      request.emit('error', error);
    }
  };
  return request;
};

const GET = {
  url: 'https://agent.example/keys',
  accept: 'application/json',
  userAgent: 'test',
  timeout: 1000,
  maxResponseBytes: 100
};

describe('The checked DNS lookup', () => {
  test('refuses an address that is not globally reachable', (done) => {
    const lookup = checkedLookup((hostname, callback) =>
      callback(null, '10.0.0.1', 4));
    lookup('agent.example', {}, (error, address) => {
      expect(error).toBeInstanceOf(Error);
      expect(address).toBeUndefined();
      done();
    });
  });

  test('passes a globally reachable address through', (done) => {
    const lookup = checkedLookup((hostname, callback) =>
      callback(null, '8.8.8.8', 4));
    lookup('agent.example', {}, (error, address, family) => {
      expect(error).toBeNull();
      expect(address).toBe('8.8.8.8');
      expect(family).toBe(4);
      done();
    });
  });

  test('passes a resolver failure through', (done) => {
    const lookup = checkedLookup((hostname, callback) =>
      callback(new Error('no such host')));
    lookup('agent.example', {}, (error, address) => {
      expect(error).toBeInstanceOf(Error);
      expect(address).toBeUndefined();
      done();
    });
  });
});

describe('The HTTPS client', () => {
  test('reads a normal response', async () => {
    const client = createHttpsClient({
      request: fakeRequest({
        status: 200,
        headers: { 'content-type': 'application/json' },
        chunks: [Buffer.from('he'), Buffer.from('llo')]
      })
    });
    const response = await client.get(GET);
    expect(response.status).toBe(200);
    expect(response.url).toBe(GET.url);
    expect(response.headers['content-type']).toBe('application/json');
    expect(response.body.toString()).toBe('hello');
  });

  test('stops reading a body that runs over the limit', async () => {
    const client = createHttpsClient({
      request: fakeRequest({ chunks: [Buffer.alloc(60), Buffer.alloc(60)] })
    });
    const response = await client.get(GET);
    // The body is over the limit, which the fetcher reads as too long.
    expect(response.body.length).toBeGreaterThan(GET.maxResponseBytes);
  });

  test('rejects when the request times out', async () => {
    const client = createHttpsClient({
      request: fakeRequest({ emitTimeout: true })
    });
    await expect(client.get(GET)).rejects.toThrow();
  });

  test('rejects a connection failure', async () => {
    const client = createHttpsClient({
      request: fakeRequest({ errorOnRequest: 'ECONNREFUSED' })
    });
    await expect(client.get(GET)).rejects.toThrow();
  });

  test('does not follow a redirect', async () => {
    const client = createHttpsClient({
      request: fakeRequest({
        status: 302,
        headers: { location: 'https://evil.example/' },
        chunks: []
      })
    });
    const response = await client.get(GET);
    // The redirect status is returned as it is, and the reported address is
    // still the one asked for, so the fetcher sees it was not followed.
    expect(response.status).toBe(302);
    expect(response.url).toBe(GET.url);
  });

  test('connects by the host name with the checked lookup', async () => {
    let captured;
    const client = createHttpsClient({
      request: fakeRequest({
        chunks: [Buffer.from('x')],
        capture: (options) => { captured = options; }
      })
    });
    await client.get({
      url: 'https://agent.example:8443/keys?q=1',
      accept: 'application/json',
      userAgent: 'test',
      timeout: 1000,
      maxResponseBytes: 100
    });
    expect(captured.hostname).toBe('agent.example');
    expect(String(captured.port)).toBe('8443');
    expect(captured.path).toBe('/keys?q=1');
    expect(captured.servername).toBe('agent.example');
    expect(captured.headers.Host).toBe('agent.example:8443');
    expect(typeof captured.lookup).toBe('function');
  });
});
