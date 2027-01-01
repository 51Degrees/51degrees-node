/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2027 51 Degrees Mobile Experts Limited, Davidson House,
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

const { spawn } = require('child_process');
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

// The timeout of a fetch whose timers a test moves on itself. It is longer than
// a test can take, so no fetch runs into it by the real clock.
const LONG_MS = 3600000;

// More than a test can take. The client works a share out from the real time
// left, so the share ends sooner than the full one by what the test took.
const MARGIN_MS = 60000;

// Waits by the real clock, also where a test moves the client's timers.
const realTimeout = setTimeout;

// The DER encoding of one value, as X.690 sets out.
const der = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  if (body.length < 128) {
    return Buffer.concat([Buffer.from([tag, body.length]), body]);
  }
  // The length takes as few bytes as hold it, after a count of them.
  const length = body.length < 256
    ? [0x81, body.length]
    : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};
const sequence = (...parts) => der(0x30, ...parts);
const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));

/**
 * A key and a certificate signed with it, for one host name or IPv4 address.
 *
 * @param {string} host the host name or the address
 * @returns {{key: string, cert: string}} both as PEM
 */
const certificateFor = (host) => {
  const { publicKey, privateKey } =
    crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const ecdsaWithSha256 = sequence(oid('2a8648ce3d040302'));
  const name = sequence(der(0x31, sequence(
    oid('550403'), der(0x0c, Buffer.from(host)))));
  const names = sequence(net.isIP(host) === 0
    ? der(0x82, Buffer.from(host))
    : der(0x87, Buffer.from(host.split('.').map(Number))));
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

const forHost = certificateFor(HOST);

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
  server = https.createServer(forHost, (request, response) => {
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
    await new Promise((resolve) => realTimeout(resolve, 5));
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
 * @param {object} [options] the path, the host name, the resolver, or the
 * certificate to trust
 * @returns {Promise<object>} the response
 */
const fetchFrom = (addresses, timeout, options = {}) => {
  const client = createHttpsClient({
    // Trusts the test's certificate, and changes nothing else.
    request: (requestOptions, callback) => https.request(
      { ...requestOptions, ca: options.trusts || forHost.cert }, callback),
    resolve: options.resolve || ((hostname, callback) => callback(null,
      Object.keys(addresses).map((address) => ({ address, family: 4 })))),
    connect: ({ host }) => {
      const socket = addresses[host](server.address().port);
      attempts.push({ host, socket });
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
  test('ends at the timeout when every address is silent', async () => {
    const started = performance.now();
    await expect(fetchFrom(
      { '8.8.8.8': isSilent, '8.8.4.4': isSilent }, 600))
      .rejects.toThrow(/^the request timed out$/);
    expect(performance.now() - started).toBeGreaterThanOrEqual(600 - EARLY_MS);
    expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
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

describe('A host with no address to fetch', () => {
  test('is refused when none may be fetched', async () => {
    await expect(fetchFrom({ '10.0.0.1': answers, '127.0.0.1': answers }, 10000))
      .rejects.toMatchObject({ code: 'ADDRESS_REFUSED' });
    expect(tried()).toEqual([]);
  });

  test('fails with the error of the resolver', async () => {
    const failure = new Error('no such host');
    await expect(fetchFrom({}, 10000, {
      resolve: (hostname, callback) => callback(failure)
    })).rejects.toBe(failure);
    expect(tried()).toEqual([]);
  });
});

describe('An address written in the URL', () => {
  test('is fetched with no lookup and no server name', async () => {
    const forAddress = certificateFor('8.8.8.8');
    server.setSecureContext(forAddress);
    const response = await fetchFrom({ '8.8.8.8': answers }, 10000, {
      host: '8.8.8.8',
      trusts: forAddress.cert,
      resolve: () => { throw new Error('nothing should be looked up'); }
    });
    expect(response.status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8']);
    expect(requests).toEqual([{ host: '8.8.8.8', servername: false }]);
  });

  test('is not trusted with a certificate for a name', async () => {
    await expect(fetchFrom({ '8.8.8.8': answers }, 10000, { host: '8.8.8.8' }))
      .rejects.toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    expect(requests).toEqual([]);
  });
});

describe('A fetch leaves no socket open', () => {
  test('when the body runs over the limit', async () => {
    const response = await fetchFrom(
      { '8.8.8.8': refuses, '8.8.4.4': answers }, 10000, { path: '/long' });
    expect(response.body.length).toBeGreaterThan(1000);
  });

  test('when TLS cannot start', async () => {
    const reason = new Error('no TLS');
    const start = jest.spyOn(https.Agent.prototype, 'createConnection')
      .mockImplementation(() => {
        throw reason;
      });
    try {
      await expect(fetchFrom({ '8.8.8.8': answers }, LONG_MS))
        .rejects.toBe(reason);
    } finally {
      start.mockRestore();
    }
    expect(attempts[0].socket.destroyed).toBe(true);
  });

  test('when the one address is silent until the timeout', async () => {
    await expect(fetchFrom({ '8.8.8.8': isSilent }, 100))
      .rejects.toThrow(/^the request timed out$/);
    expect(tried()).toEqual(['8.8.8.8']);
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

// Only the client's timers are moved. The connections and TLS are real, and take
// as long as they need.
describe('A fetch whose timers the test moves', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test.each([
    ['the first is silent', { '8.8.8.8': isSilent, '8.8.4.4': answers }],
    // Half and not a third, as only two are tried.
    ['another may not be fetched',
      { '10.0.0.1': answers, '8.8.8.8': isSilent, '8.8.4.4': answers }]
  ])('gives up a silent address after half of its time when %s',
    async (name, addresses) => {
      const fetched = fetchFrom(addresses, LONG_MS);
      await until(() => attempts.length === 1, 'no address was tried');
      jest.advanceTimersByTime(LONG_MS / 2 - MARGIN_MS);
      expect(tried()).toEqual(['8.8.8.8']);
      jest.advanceTimersByTime(MARGIN_MS);
      expect(tried()).toEqual(['8.8.8.8', '8.8.4.4']);
      expect(attempts[0].socket.destroyed).toBe(true);
      expect((await fetched).status).toBe(200);
    });

  test('waits for a first address that takes 600 ms to connect', async () => {
    const fetched = fetchFrom(
      { '8.8.8.8': answersAfter(600), '8.8.4.4': isSilent }, LONG_MS);
    await until(() => attempts.length === 1, 'no address was tried');
    jest.advanceTimersByTime(600);
    expect((await fetched).status).toBe(200);
    expect(tried()).toEqual(['8.8.8.8']);
  });

  test('has all of its time for TLS once an address has connected', async () => {
    // Takes the connection and never writes.
    let greeted = false;
    const quiet = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.on('data', () => { greeted = true; });
    });
    await new Promise((resolve) => quiet.listen(0, '127.0.0.1', resolve));
    const ended = jest.fn();
    const fetched = fetchFrom({
      '8.8.8.8': () => answers(quiet.address().port), '8.8.4.4': isSilent
    }, LONG_MS).catch(ended);
    await until(() => greeted, 'TLS did not start');
    jest.advanceTimersByTime(LONG_MS - 1);
    await new Promise((resolve) => realTimeout(resolve, 0));
    expect(ended).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    await fetched;
    expect(ended).toHaveBeenCalledWith(new Error('the request timed out'));
    expect(tried()).toEqual(['8.8.8.8']);
    await new Promise((resolve) => quiet.close(resolve));
  });
});

describe('The time each address has', () => {
  beforeEach(() => jest.useFakeTimers());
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

  test('is none where the time is up, so no address is tried', () => {
    const connect = jest.fn();
    const done = jest.fn();
    connectToAddresses({
      addresses: ['8.8.8.1', '8.8.8.2'],
      port: 443,
      deadline: Date.now()
    }, connect, done, () => Date.now());
    expect(connect).not.toHaveBeenCalled();
    expect(done.mock.calls).toEqual([[new Error('the request timed out')]]);
  });

  test('is up before the next address where the first used all of it', () => {
    const connect = jest.fn(() => failsAfter(600));
    const done = jest.fn();
    let now = 0;
    connectToAddresses({
      addresses: ['8.8.8.1', '8.8.8.2'],
      port: 443,
      deadline: 1000
    }, connect, done, () => now);
    now = 1000;
    jest.advanceTimersByTime(500);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(done.mock.calls).toEqual([[new Error('the request timed out')]]);
  });

  test('is at least a millisecond', () => {
    const waits = jest.spyOn(global, 'setTimeout');
    const stop = connectToAddresses({
      addresses: ['8.8.8.1', '8.8.8.2'],
      port: 443,
      deadline: 0.5
    }, () => failsAfter(null), jest.fn(), () => 0);
    const given = waits.mock.calls.map((call) => call[1]);
    waits.mockRestore();
    stop();
    expect(given).toEqual([1]);
  });

  test('is an eighth of it where a host has more than eight', () => {
    const connect = jest.fn(() => failsAfter(null));
    const began = Date.now();
    const stop = connectToAddresses({
      addresses: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((last) => `8.8.8.${last}`),
      port: 443,
      deadline: began + 800
    }, connect, jest.fn(), () => Date.now());
    jest.advanceTimersByTime(99);
    expect(connect).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(700);
    expect(connect.mock.calls.map(([options]) => options.host)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((last) => `8.8.8.${last}`));
    stop();
  });
});

// A process that starts a fetch in the background from a host with two silent
// addresses, and has nothing else to do. A timer stands in for each
// connection, and holds the process until unref is called.
const BACKGROUND = `
const net = require('net');
const { createHttpsClient } = require(process.argv[1]);
let tried = 0;
createHttpsClient({
  background: true,
  resolve: (hostname, callback) => callback(null, ['8.8.8.8', '8.8.4.4']
    .map((address) => ({ address, family: 4 }))),
  connect: () => {
    tried++;
    const socket = new net.Socket();
    const waiting = setInterval(() => {}, 1000);
    socket.unref = () => waiting.unref();
    return socket;
  }
}).get({
  url: 'https://${HOST}/keys',
  accept: '*/*',
  userAgent: 'test',
  timeout: ${LONG_MS},
  maxResponseBytes: 1000
});
process.on('exit', () => process.stdout.write(String(tried)));
`;

test('A fetch in the background calls unref on its connection and timers', async () => {
  // With unref called on all of them, nothing is left to hold the process. The
  // timeout stops one that is still held, which then has no exit code.
  const fetching = spawn(process.execPath,
    ['-e', BACKGROUND, require.resolve('../httpsClient')],
    { timeout: CLOSED_LIMIT_MS });
  let tried = '';
  fetching.stdout.on('data', (chunk) => { tried += chunk; });
  const code = await new Promise((resolve) => fetching.on('close', resolve));

  expect(code).toBe(0);
  expect(tried).toBe('1');
});

describe('An address where connect throws', () => {
  const throwing = new Error('connect threw');
  const target = (...addresses) =>
    ({ addresses, port: 443, deadline: performance.now() + 60000 });

  test('is followed by the next address', () => {
    const socket = new EventEmitter();
    const done = jest.fn();
    connectToAddresses(target('8.8.8.1', '8.8.8.2'), ({ host }) => {
      if (host === '8.8.8.1') {
        throw throwing;
      }
      return socket;
    }, done);
    socket.emit('connect');
    expect(done.mock.calls).toEqual([[null, socket]]);
  });

  test('gives its error where it is the last', () => {
    const done = jest.fn();
    const stop = connectToAddresses(target('8.8.8.1', '8.8.8.2'), () => {
      throw throwing;
    }, done);
    stop();
    expect(done.mock.calls).toEqual([[throwing]]);
  });
});
