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

const dns = require('dns');
const { EventEmitter } = require('events');
const https = require('https');
const {
  createHttpsClient, checkedLookup, resolveHost
} = require('../httpsClient');
const TimedOut = require('../timedOut');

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

// The resolver is asked for every address, so it answers with a list of
// address and family pairs, as dns.lookup does with the all option.
const resolvesTo = (...addresses) => (hostname, callback) =>
  callback(null, addresses.map((address) => ({ address, family: 4 })));

describe('The checked DNS lookup', () => {
  test('refuses when every resolved address is not globally reachable',
    (done) => {
      const lookup = checkedLookup(resolvesTo('10.0.0.1'));
      lookup('agent.example', { all: true }, (error, addresses) => {
        expect(error).toBeInstanceOf(Error);
        expect(addresses).toBeUndefined();
        done();
      });
    });

  test('returns every globally reachable address when all are wanted',
    (done) => {
      // The client's agent asks for every address, and expects a list of
      // address and family pairs in return.
      const lookup = checkedLookup(resolvesTo('10.0.0.1', '8.8.8.8', '1.1.1.1'));
      lookup('agent.example', { all: true }, (error, addresses) => {
        expect(error).toBeNull();
        expect(addresses).toEqual([
          { address: '8.8.8.8', family: 4 },
          { address: '1.1.1.1', family: 4 }
        ]);
        done();
      });
    });

  test('returns only entries that are IP addresses', (done) => {
    const lookup = checkedLookup(resolvesTo('1.2.3.4::5', '8.8.8.8::1',
      '8.8.8.8'));
    lookup('agent.example', { all: true }, (error, addresses) => {
      expect(error).toBeNull();
      expect(addresses).toEqual([{ address: '8.8.8.8', family: 4 }]);
      done();
    });
  });

  test('returns one address where one is wanted', (done) => {
    const lookup = checkedLookup(resolvesTo('8.8.8.8'));
    lookup('agent.example', { all: false }, (error, address, family) => {
      expect(error).toBeNull();
      expect(address).toBe('8.8.8.8');
      expect(family).toBe(4);
      done();
    });
  });

  test('passes a resolver failure through', (done) => {
    const lookup = checkedLookup((hostname, callback) =>
      callback(new Error('no such host')));
    lookup('agent.example', { all: true }, (error, addresses) => {
      expect(error).toBeInstanceOf(Error);
      expect(addresses).toBeUndefined();
      done();
    });
  });
});

describe('The addresses of a host', () => {
  const V4 = ['8.8.8.8', '8.8.4.4', '1.1.1.1'];
  const V6 = ['2001:4860:4860::8888', '2001:4860:4860::8844'];
  const NOT_FOUND = Object.assign(new Error('queryA ENOTFOUND'),
    { code: 'ENOTFOUND' });
  const NO_DATA = Object.assign(new Error('queryAaaa ENODATA'),
    { code: 'ENODATA' });

  // What resolveHost gives where the name servers answer with these, each an
  // error or a list, in the order IPv4 and IPv6 or the other way about.
  const resolved = (four, six, sixFirst) => {
    const answers = [];
    const answerWith = (value) => (hostname, callback) => answers.push(() =>
      value instanceof Error ? callback(value) : callback(null, value));
    jest.spyOn(dns.Resolver.prototype, 'resolve4')
      .mockImplementation(answerWith(four));
    jest.spyOn(dns.Resolver.prototype, 'resolve6')
      .mockImplementation(answerWith(six));
    const calls = [];
    resolveHost('agent.example', (error, list) => calls.push({ error, list }));
    (sixFirst ? answers.reverse() : answers).forEach((answer) => answer());
    expect(calls).toHaveLength(1);
    return calls[0];
  };

  afterEach(() => jest.restoreAllMocks());

  test.each([false, true])('are IPv4 and IPv6 in turn (case %#)',
    (sixFirst) => {
      const { error, list } = resolved(V4, V6, sixFirst);
      expect(error).toBeNull();
      expect(list).toEqual([
        { address: V4[0], family: 4 }, { address: V6[0], family: 6 },
        { address: V4[1], family: 4 }, { address: V6[1], family: 6 },
        { address: V4[2], family: 4 }]);
    });

  test.each([false, true])('are those of one kind where it is all there is ' +
    '(case %#)', (sixFirst) => {
    expect(resolved(V4, NO_DATA, sixFirst)).toEqual({
      error: null, list: V4.map((address) => ({ address, family: 4 }))
    });
    expect(resolved(NO_DATA, V6, sixFirst)).toEqual({
      error: null, list: V6.map((address) => ({ address, family: 6 }))
    });
  });

  test.each([false, true])('are the IPv4 error where there are none (case %#)',
    (sixFirst) => {
      expect(resolved(NOT_FOUND, NO_DATA, sixFirst).error).toBe(NOT_FOUND);
    });

  test.each(['localhost', 'LOCALHOST.', 'keys.localhost'])(
    'are the loopback address for %s', (hostname) => {
      const resolve = jest.spyOn(dns.Resolver.prototype, 'resolve4');
      const callback = jest.fn();
      resolveHost(hostname, callback);
      expect(callback.mock.calls)
        .toEqual([[null, [{ address: '127.0.0.1', family: 4 }]]]);
      expect(resolve).not.toHaveBeenCalled();
    });
});

describe('The HTTPS client against the real request', () => {
  test('refuses a host that resolves to a loopback address', async () => {
    // This goes through the real https.request and the client's own lookup, so
    // it catches a lookup that does not answer in the form Node expects. A
    // localhost name is the loopback address, which is not globally reachable,
    // so the fetch is refused rather than made.
    const client = createHttpsClient();
    await expect(client.get({
      url: 'https://localhost/keys',
      accept: 'application/json',
      userAgent: 'test',
      timeout: 2000,
      maxResponseBytes: 1000
    })).rejects.toThrow(/may not be fetched/);
  });
});

// The pieces of a body, each of `size` bytes but the last, which has the rest.
const inPieces = (body, size) => {
  const pieces = [];
  for (let start = 0; start < body.length; start += size) {
    pieces.push(body.subarray(start, start + size));
  }
  return pieces;
};

// The body the client reads where a response comes in these pieces.
const bodyOf = async (chunks, maxResponseBytes) =>
  (await createHttpsClient({ request: fakeRequest({ chunks }) })
    .get({ ...GET, maxResponseBytes })).body;

describe('The body of a response', () => {
  // Characters of one, two, three and four bytes in UTF-8.
  const text = 'a\u00e9\u20ac\u{1f511}'.repeat(500);
  const body = Buffer.from(text);

  test.each([7, 16, 256, 4999, 5000, 16384])(
    'is the same in equal pieces (case %#)', async (size) => {
      const read = await bodyOf(inPieces(body, size), 8192);
      expect(read.equals(body)).toBe(true);
      expect(read.toString('utf8')).toBe(text);
    });

  test('is the same in pieces of mixed sizes, some of them empty', async () => {
    const chunks = [
      body.subarray(0, 1), Buffer.alloc(0), body.subarray(1, 3000),
      body.subarray(3000, 3001), body.subarray(3001), Buffer.alloc(0)
    ];
    expect((await bodyOf(chunks, 8192)).equals(body)).toBe(true);
  });

  test.each([999, 5000])(
    'is read whole at exactly the limit (case %#)',
    async (size) => {
      const read = await bodyOf(inPieces(body, size), body.length);
      expect(read.equals(body)).toBe(true);
    });

  test.each([999, 5000])(
    'is given with the piece that takes it over the limit (case %#)',
    async (size) => {
      const read = await bodyOf(inPieces(body, size), body.length - 1);
      expect(read.equals(body)).toBe(true);
    });

  test('is given up to the piece that takes it over the limit', async () => {
    const read = await bodyOf(inPieces(body, 60), 100);
    expect(read.equals(body.subarray(0, 120))).toBe(true);
  });

  test.each([[[]], [[Buffer.alloc(0)]]])(
    'is empty where nothing was sent', async (chunks) => {
      const read = await bodyOf(chunks, 100);
      expect(Buffer.isBuffer(read)).toBe(true);
      expect(read.length).toBe(0);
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
    await expect(client.get(GET)).rejects.toBeInstanceOf(TimedOut);
  });

  test('abandons a response that never finishes, after the total deadline',
    async () => {
      // A response that keeps the socket busy without ever ending would hold
      // it past the timeout, since the socket timeout only measures idleness.
      const dripRequest = (options, responseCallback) => {
        const request = new EventEmitter();
        request.end = () => {
          process.nextTick(() => {
            const response = new EventEmitter();
            response.statusCode = 200;
            response.headers = {};
            responseCallback(response);
            response.emit('data', Buffer.from('x'));
            // The response never emits 'end'.
          });
        };
        request.destroy = (error) => {
          if (error) {
            request.emit('error', error);
          }
        };
        return request;
      };
      const client = createHttpsClient({ request: dripRequest });
      await expect(client.get({ ...GET, timeout: 40 }))
        .rejects.toBeInstanceOf(TimedOut);
    });

  test('ends the request when its signal is aborted', async () => {
    const destroyed = [];
    const silentRequest = () => {
      const request = new EventEmitter();
      request.end = () => {};
      request.destroy = (error) => destroyed.push(error);
      return request;
    };
    const controller = new AbortController();
    const got = createHttpsClient({ request: silentRequest })
      .get({ ...GET, signal: controller.signal });
    controller.abort();
    await expect(got).rejects.toThrow('the fetch was ended');
    expect(destroyed).toHaveLength(1);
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
    // An agent of its own, so no fetch reuses a connection of another.
    expect(captured.agent).toBeInstanceOf(https.Agent);
    expect(captured.agent).not.toBe(https.globalAgent);
  });

  test('connects to an IPv6 literal without its brackets', async () => {
    let captured;
    const client = createHttpsClient({
      request: fakeRequest({
        chunks: [Buffer.from('x')],
        capture: (options) => { captured = options; }
      })
    });
    await client.get({
      url: 'https://[2606:4700::1111]/keys',
      accept: 'application/json',
      userAgent: 'test',
      timeout: 1000,
      maxResponseBytes: 100
    });
    // The connection address drops the brackets, which otherwise fail to
    // resolve, while the Host header keeps them as HTTP requires.
    expect(captured.hostname).toBe('2606:4700::1111');
    expect(captured.headers.Host).toBe('[2606:4700::1111]');
    // An IP address is not a server name.
    expect(captured.servername).toBeUndefined();
  });

  test.each(['10.0.0.1', '[::1]'])(
    'refuses %s written in the address, and makes no request', async (host) => {
      const request = jest.fn();
      await expect(createHttpsClient({ request })
        .get({ ...GET, url: `https://${host}/keys` }))
        .rejects.toThrow(/may not be fetched/);
      expect(request).not.toHaveBeenCalled();
    });
});
