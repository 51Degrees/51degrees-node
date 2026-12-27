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

// The client tries each address of a host within the one timeout. A resolver
// stand-in gives the addresses and a connection stand-in says what each does,
// so none of them is contacted. The one that answers is a server on this
// machine, reached with real TCP and TLS.

const crypto = require('crypto');
const { EventEmitter } = require('events');
const https = require('https');
const net = require('net');
const { performance } = require('perf_hooks');
const { createHttpsClient, connectToAddresses } = require('../httpsClient');

const HOST = 'agent.example';

// A timer can fire a little before its time by another clock.
const EARLY_MS = 20;

// How long a test waits for sockets to close, which takes a few milliseconds.
const CLOSED_LIMIT_MS = 10000;

jest.setTimeout(30000);

// The DER encoding of one value, as X.690 sets out.
const der = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  if (body.length < 128) {
    return Buffer.concat([Buffer.from([tag, body.length]), body]);
  }
  const length = Buffer.from([body.length >> 8, body.length & 255]);
  return Buffer.concat([Buffer.from([tag, 0x82]), length, body]);
};
const sequence = (...parts) => der(0x30, ...parts);
const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));

/**
 * A key and a certificate signed with it, for one host name.
 *
 * @param {string} host the host name
 * @returns {{key: string, cert: string}} both as PEM
 */
const certificateFor = (host) => {
  const { publicKey, privateKey } =
    crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = sequence(oid('2a8648ce3d040302'));
  const name = sequence(der(0x31, sequence(
    oid('550403'), der(0x0c, Buffer.from(host)))));
  const names = sequence(der(0x82, Buffer.from(host)));
  const signed = sequence(
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1])),
    ecdsaWithSha256,
    name,
    sequence(der(0x17, Buffer.from('200101000000Z')),
      der(0x18, Buffer.from('21250101000000Z'))),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, sequence(sequence(oid('551d11'), der(0x04, names)))));
  const signature = crypto.sign('sha256', signed, privateKey);
  const certificate = sequence(signed, ecdsaWithSha256,
    der(0x03, Buffer.from([0]), signature));
  const lines = certificate.toString('base64').match(/.{1,64}/g).join('\n');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----\n`
  };
};

const { key, cert } = certificateFor(HOST);

// What an address does when it is connected to. Each gives a socket.
const answers = (port) => net.connect({ host: '127.0.0.1', port });
const isSilent = () => new net.Socket();
const answersAfter = (delay) => (port) => {
  const socket = new net.Socket();
  setTimeout(() => {
    if (!socket.destroyed) {
      socket.connect({ host: '127.0.0.1', port });
    }
  }, delay);
  return socket;
};
const refuses = () => {
  const socket = new net.Socket();
  setImmediate(() => socket.destroy(
    Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' })));
  return socket;
};

let server;
let requests;
let attempts;

beforeEach((done) => {
  requests = [];
  attempts = [];
  server = https.createServer({ key, cert }, (request, response) => {
    requests.push({
      host: request.headers.host,
      servername: request.socket.servername
    });
    if (request.url === '/cut') {
      response.writeHead(200, { 'Content-Length': '100' });
      response.write('x', () => request.socket.destroy());
      return;
    }
    response.end(request.url === '/long' ? 'x'.repeat(100000) : '{}');
  });
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1', done);
});

// Waits for a condition, and fails where it never comes.
const until = async (condition, what) => {
  const end = performance.now() + CLOSED_LIMIT_MS;
  while (!condition()) {
    if (performance.now() > end) {
      throw new Error(`${what} after ${CLOSED_LIMIT_MS} ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

// However a fetch ends, it leaves no socket open at either end.
afterEach(async () => {
  await until(() => attempts.every(({ socket }) => socket.destroyed),
    'a socket was open');
  // The server closes once its last connection has.
  await Promise.race([
    new Promise((resolve) => server.close(resolve)),
    new Promise((resolve, reject) => setTimeout(() =>
      reject(new Error('the server had a connection')), CLOSED_LIMIT_MS)
      .unref())
  ]);
});

/**
 * Fetches from a host whose addresses are the ones given.
 *
 * @param {object} addresses what each address does, in the resolver's order
 * @param {number} timeout the timeout of the fetch
 * @param {object} [options] the path, the host name, or the resolver
 * @returns {Promise<object>} the response
 */
const fetchFrom = (addresses, timeout, options = {}) => {
  const started = performance.now();
  const client = createHttpsClient({
    // Trusts the certificate made above, and changes nothing else.
    request: (requestOptions, callback) =>
      https.request({ ...requestOptions, ca: cert }, callback),
    resolve: options.resolve || ((hostname, callback) => callback(null,
      Object.keys(addresses).map((address) => ({ address, family: 4 })))),
    connect: ({ host }) => {
      const socket = addresses[host](server.address().port);
      attempts.push({ host, socket, after: performance.now() - started });
      return socket;
    }
  });
  return client.get({
    url: `https://${options.host || HOST}${options.path || '/keys'}`,
    accept: '*/*',
    userAgent: 'test',
    timeout,
    maxResponseBytes: 1000
  });
};

const tried = () => attempts.map(({ host }) => host);

describe('A host with more than one address', () => {
  test('is reached at its second address when the first is silent', async () => {
    const response = await fetchFrom(
      { '8.8.8.8': isSilent, '8.8.4.4': answers }, 4000);
    expect(response.status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
    // Half of the time went to the first.
    expect(attempts[1].after).toBeGreaterThanOrEqual(2000 - EARLY_MS);
  });

  test('is reached at a first address that takes 600 ms to connect', async () => {
    const response = await fetchFrom(
      { '8.8.8.8': answersAfter(600), '8.8.4.4': isSilent }, 6000);
    expect(response.status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8']);
  });

  test('is reached at its third address when two are silent', async () => {
    const response = await fetchFrom({
      '8.8.8.8': isSilent, '8.8.4.4': isSilent, '1.1.1.1': answers
    }, 4500);
    expect(response.status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4', '1.1.1.1']);
    expect(attempts[1].after).toBeGreaterThanOrEqual(1500 - EARLY_MS);
    expect(attempts[2].after).toBeGreaterThanOrEqual(3000 - EARLY_MS);
  });

  test('ends at the timeout when every address is silent', async () => {
    const started = performance.now();
    await expect(fetchFrom(
      { '8.8.8.8': isSilent, '8.8.4.4': isSilent }, 600))
      .rejects.toThrow(/^the request timed out$/);
    expect(performance.now() - started).toBeGreaterThanOrEqual(600 - EARLY_MS);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
  });

  test('has no share for an address that may not be fetched', async () => {
    const response = await fetchFrom({
      '10.0.0.1': answers, '8.8.8.8': isSilent, '8.8.4.4': answers
    }, 4000);
    expect(response.status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
    // Half and not a third, as only two are tried.
    expect(attempts[1].after).toBeGreaterThanOrEqual(2000 - EARLY_MS);
  });

  test('is reached at its second address when the first refuses', async () => {
    const response = await fetchFrom(
      { '8.8.8.8': refuses, '8.8.4.4': answers }, 10000);
    expect(response.status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
  });

  test('fails with the last error when every address refuses', async () => {
    await expect(fetchFrom(
      { '8.8.8.8': refuses, '8.8.4.4': refuses }, 10000))
      .rejects.toThrow(/^connection refused$/);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
  });

  test('is given the name in the URL, whichever address answers', async () => {
    await fetchFrom({ '8.8.8.8': refuses, '8.8.4.4': answers }, 10000);
    expect(requests).toEqual([{ host: HOST, servername: HOST }]);
  });

  test('is not trusted with a certificate for another name', async () => {
    await expect(fetchFrom({ '8.8.8.8': answers, '8.8.4.4': answers }, 10000,
      { host: 'other.example' }))
      .rejects.toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    // The first took the connection, so no other is tried.
    expect(tried()).toEqual(['8.8.8.8']);
    expect(requests).toEqual([]);
  });
});

describe('A fetch leaves no socket open', () => {
  test('when the body runs over the limit', async () => {
    const response = await fetchFrom(
      { '8.8.8.8': refuses, '8.8.4.4': answers }, 10000, { path: '/long' });
    expect(response.body.length).toBeGreaterThan(1000);
  });

  test('when the one address is silent until the timeout', async () => {
    await expect(fetchFrom({ '8.8.8.8': isSilent }, 100))
      .rejects.toThrow(/^the request timed out$/);
    expect(tried()).toEqual(['8.8.8.8']);
  });

  test('when TLS does not finish before the timeout', async () => {
    // Takes the connection and never writes.
    const quiet = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.resume();
    });
    await new Promise((resolve) => quiet.listen(0, '127.0.0.1', resolve));
    await expect(fetchFrom({
      '8.8.8.8': () => answers(quiet.address().port), '8.8.4.4': isSilent
    }, 500)).rejects.toThrow(/^the request timed out$/);
    expect(tried()).toEqual(['8.8.8.8']);
    await new Promise((resolve) => quiet.close(resolve));
  });

  test('when the connection is reset before TLS finishes', async () => {
    const resets = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.once('data', () => socket.resetAndDestroy());
    });
    await new Promise((resolve) => resets.listen(0, '127.0.0.1', resolve));
    await expect(fetchFrom({
      '8.8.8.8': () => answers(resets.address().port), '8.8.4.4': answers
    }, 10000)).rejects.toMatchObject({ code: 'ECONNRESET' });
    // The first took the connection, so no other is tried.
    expect(tried()).toEqual(['8.8.8.8']);
    await new Promise((resolve) => resets.close(resolve));
  });

  test('when the connection ends in the middle of the body', async () => {
    await expect(fetchFrom({ '8.8.8.8': answers }, 10000, { path: '/cut' }))
      .rejects.toMatchObject({ code: 'ECONNRESET' });
  });

  test('when the host resolves after the timeout', async () => {
    let answer;
    await expect(fetchFrom({ '8.8.8.8': answers }, 50, {
      resolve: (hostname, callback) => { answer = callback; }
    })).rejects.toThrow(/^the request timed out$/);
    answer(null, [{ address: '8.8.8.8', family: 4 }]);
    expect(tried()).toEqual([]);
  });
});

describe('The time each address has', () => {
  beforeEach(() => jest.useFakeTimers('modern'));
  afterEach(() => jest.useRealTimers());

  // A socket that fails after a time, or does nothing at all.
  const failsAfter = (delay) => {
    const socket = new EventEmitter();
    socket.destroy = jest.fn();
    if (delay !== null) {
      setTimeout(() => socket.emit('error', new Error('failed')), delay);
    }
    return socket;
  };

  test.each([
    ['three silent', [null, null, null], [0, 200, 400]],
    ['one that fails at once, then two silent', [0, null, null], [0, 0, 300]],
    ['one that fails after 100 ms, then two silent', [100, null, null],
      [0, 100, 350]],
    ['a silent one, one that fails after 100 ms, then a silent one',
      [null, 100, null], [0, 200, 300]]
  ])('is an equal share of what is left, for %s', (name, delays, starts) => {
    const began = Date.now();
    const started = [];
    const sockets = [];
    const done = jest.fn();
    const stop = connectToAddresses({
      addresses: delays.map((delay, index) => `8.8.8.${index}`),
      port: 443,
      deadline: began + 600
    }, () => {
      started.push(Date.now() - began);
      sockets.push(failsAfter(delays[sockets.length]));
      return sockets[sockets.length - 1];
    }, done, () => Date.now());

    jest.advanceTimersByTime(5000);
    expect(started).toEqual(starts);
    // The last has all the time left, which the caller ends.
    expect(sockets[2].destroy).not.toHaveBeenCalled();
    stop();
    for (const socket of sockets) {
      expect(socket.destroy).toHaveBeenCalledTimes(1);
    }
    expect(done).not.toHaveBeenCalled();
  });
});
