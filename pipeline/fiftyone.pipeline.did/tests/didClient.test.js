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

const http = require('http');
const {
  FodId,
  DidClient,
  HumanConfidenceClient,
  RedeemResult,
  RedeemStatus,
  HumanConfidence,
  ContextResult,
  SignatureResult,
  FactorResult,
  Factor,
  SignatureReason,
  DidClientError,
  DidArgumentError,
  DidNotSupportedError
} = require('../index');
const {
  canonicalPayload,
  canonicalRandomPayload,
  envelopeBase64,
  generateKeyPair,
  publicPemOf,
  signedWith,
  minutesOf
} = require('./envelope');
const layout = require('../internal/layout');

const RESOURCE = 'AQTestResourceKey';
const LICENCE = 'TEST-LICENCE-KEY';
const ENDPOINT = 'https://cloud.example/api/v4/';
const USER_AGENT = 'fiftyone.pipeline.did/' +
  require('../package.json').version;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// Far longer than any identifier the cloud issues, so the client's guard
// against obviously malformed input turns it away before it does any work.
const OVER_LONG = 'A'.repeat(8192);

// Values the reader refuses, with the status the client names for each, so
// the tests can show that nothing leaves the process for any of them.
const MALFORMED = [
  ['This is not valid Base64!@#', FodId.ParseStatus.INVALID_BASE64],
  // Version 2 and a domain that never terminates, so the envelope ends
  // part way through a field.
  [Buffer.from([2, 0x61]).toString('base64'), FodId.ParseStatus.UNEXPECTED_END],
  [envelopeBase64(new Uint8Array(2)), FodId.ParseStatus.PAYLOAD_TOO_SHORT],
  [envelopeBase64(canonicalRandomPayload().slice(0, 20)),
    FodId.ParseStatus.INVALID_TYPE_PAYLOAD_LENGTH]
];

// Three weekly periods, Monday to Monday, as the cloud's generator writes.
const START_1 = new Date('2026-08-03T00:00:00Z');
const START_2 = new Date('2026-08-10T00:00:00Z');
const START_3 = new Date('2026-08-17T00:00:00Z');
const START_4 = new Date('2026-08-24T00:00:00Z');

/**
 * A fetch stand-in recording every call and answering from a handler.
 *
 * @param {function(string, object, number): object} handler given the URL,
 * the init and the call number, returns a response
 * @returns {Function} the fetch function, with a `calls` array
 */
function fakeFetch (handler) {
  const calls = [];
  const fetch = async (url, init) => {
    const call = { url: String(url), init: init || {} };
    calls.push(call);
    return handler(call.url, call.init, calls.length);
  };
  fetch.calls = calls;
  return fetch;
}

/**
 * A response as the fake fetch answers, with the body as text.
 *
 * @param {number} status the HTTP status
 * @param {string|object} body the body, written as JSON where not a string
 * @returns {object} the response
 */
function response (status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, text: async () => text };
}

/**
 * A schedule of three real key pairs and the JSON the key endpoint
 * would answer with.
 */
async function schedule () {
  const pairs = [
    await generateKeyPair(), await generateKeyPair(), await generateKeyPair()
  ];
  const pems = [
    await publicPemOf(pairs[0]),
    await publicPemOf(pairs[1]),
    await publicPemOf(pairs[2])
  ];
  const json = [
    { startsAt: START_1.toISOString(), weekStart: 'x', publicKey: pems[0] },
    { startsAt: START_2.toISOString(), weekStart: 'x', publicKey: pems[1] },
    { startsAt: START_3.toISOString(), weekStart: 'x', publicKey: pems[2] }
  ];
  return { pairs, pems, json };
}

/**
 * A client whose fetch answers the key route with the given list.
 *
 * @param {object[]|Function} json the key list, or a function that returns it
 * @param {object} [extra] more client options
 * @returns {object} the client and its fake fetch
 */
function keyClient (json, extra = {}) {
  const fetch = fakeFetch((url) => {
    if (url.indexOf('id/key/') >= 0) {
      return response(200, typeof json === 'function' ? json() : json);
    }
    throw new Error('unexpected request ' + url);
  });
  const client = new DidClient(Object.assign({
    resourceKey: RESOURCE, endpoint: ENDPOINT, fetch
  }, extra));
  return { client, fetch };
}

/**
 * A 51Did signed with the key pair and dated at the given time.
 *
 * @param {CryptoKeyPair} pair the key pair to sign with
 * @param {Date} at the time the 51Did is dated
 * @param {object} [options] the payload, version and domain to use
 * @returns {Promise<FodId>} the signed 51Did
 */
async function signedAt (pair, at, options = {}) {
  return FodId.fromBase64(await signedWith(
    pair, options.payload || canonicalPayload(),
    {
      date: minutesOf(at),
      version: options.version,
      domain: options.domain
    }));
}

/**
 * One entry as the cloud's key route publishes it, with the dates in the
 * form the cloud writes them and endsAt where one is given.
 *
 * @param {Date} startsAt when the key starts
 * @param {Date | null} endsAt when the key ends, or null for none
 * @param {string} publicKey the key as PEM
 * @returns {object} the published entry
 */
function published (startsAt, endsAt, publicKey) {
  const cloudDate = (date) => date.toISOString().replace(/Z$/, '0000Z');
  const entry = { startsAt: cloudDate(startsAt), publicKey };
  if (endsAt !== null) {
    entry.endsAt = cloudDate(endsAt);
  }
  return entry;
}

/**
 * A client on a clock the test moves, whose key requests are answered with
 * the entries the test has published, filtered on the datetime parameter as
 * the cloud's key route filters them, once `cloud.answering` resolves.
 *
 * @param {number} now the clock's first reading
 * @returns {{client: DidClient, fetch: Function, cloud: object}} the
 * client, the fetch stand-in, and the published entries with the clock
 */
function publishingClient (now) {
  const cloud = { entries: [], now, answering: Promise.resolve() };
  const fetch = fakeFetch(async (url) => {
    if (url.indexOf('id/key/') < 0) {
      throw new Error('unexpected request ' + url);
    }
    await cloud.answering;
    const datetime = new URL(url).searchParams.get('datetime');
    return response(200, cloud.entries.filter((entry) => datetime === null ||
      new Date(entry.startsAt) >= new Date(datetime)));
  });
  const client = new DidClient({
    resourceKey: RESOURCE, endpoint: ENDPOINT, fetch, now: () => cloud.now
  });
  return { client, fetch, cloud };
}

/**
 * The datetime parameter a recorded key request carried.
 *
 * @param {object} call the recorded request
 * @returns {Date | null} the moment, or null when the request had none
 */
function datetimeOf (call) {
  const value = new URL(call.url).searchParams.get('datetime');
  return value === null ? null : new Date(value);
}

/**
 * Runs the function with no `process` global, as a page has none, and puts
 * the global back once the function returns. A request the function starts
 * is made before the function returns, so its headers are chosen without
 * the global.
 *
 * @param {function(): any} fn the function to run
 * @returns {any} what the function returned
 */
function withoutProcess (fn) {
  const saved = globalThis.process;
  globalThis.process = undefined;
  try {
    return fn();
  } finally {
    globalThis.process = saved;
  }
}

/**
 * A fetch stand-in that refuses to run as a method of anything but the
 * window, as a browser's fetch does, and otherwise answers from a handler.
 *
 * @param {function(string, object, number): object} handler given the URL,
 * the init and the call number, returns a response
 * @returns {Function} the fetch function, with a `calls` array
 */
function windowFetch (handler) {
  const calls = [];
  const fetch = async function (url, init) {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError('Illegal invocation');
    }
    const call = { url: String(url), init: init || {} };
    calls.push(call);
    return handler(call.url, call.init, calls.length);
  };
  fetch.calls = calls;
  return fetch;
}

// Sealed results that have much in common with the text beside them.
const SIMILAR_TEXTS = [
  ['one other letter in the middle',
    'a'.repeat(100) + 'b' + 'a'.repeat(100), 'a'.repeat(800)],
  ['one other letter second', 'ab' + 'a'.repeat(200), 'a'.repeat(800)],
  ['one other letter last', 'a'.repeat(200) + 'b', 'a'.repeat(800)],
  ['one that repeats, but not a whole number of times',
    'ab'.repeat(100) + 'a', 'ab'.repeat(100)]
];

describe('DidClient construction', () => {
  const saved = process.env._51DEGREES_CLOUD_ENDPOINT;
  afterEach(() => {
    if (saved === undefined) {
      delete process.env._51DEGREES_CLOUD_ENDPOINT;
    } else {
      process.env._51DEGREES_CLOUD_ENDPOINT = saved;
    }
  });

  test('resourceKey is required', () => {
    // The public cloud requires the key, so the endpoint the environment
    // names is cleared for this test.
    delete process.env._51DEGREES_CLOUD_ENDPOINT;
    expect(() => new DidClient({})).toThrow(TypeError);
    expect(() => new DidClient({ resourceKey: '' })).toThrow(TypeError);
    expect(() => new DidClient(null)).toThrow(TypeError);
  });

  test('endpoint defaults to the public cloud', () => {
    delete process.env._51DEGREES_CLOUD_ENDPOINT;
    const client = new DidClient({ resourceKey: RESOURCE, fetch: fakeFetch(() => null) });
    expect(client.endpoint).toBe('https://cloud.51degrees.com/api/v4/');
    expect(client.resourceKey).toBe(RESOURCE);
  });

  test('endpoint reads _51DEGREES_CLOUD_ENDPOINT and normalises the slash', () => {
    process.env._51DEGREES_CLOUD_ENDPOINT = 'https://other.example/api/v4';
    const client = new DidClient({ resourceKey: RESOURCE, fetch: fakeFetch(() => null) });
    expect(client.endpoint).toBe('https://other.example/api/v4/');
  });

  test('endpoint reads the deprecated FOD_CLOUD_API_URL when ' +
    '_51DEGREES_CLOUD_ENDPOINT is unset, with one DeprecationWarning', () => {
    delete process.env._51DEGREES_CLOUD_ENDPOINT;
    const savedOld = process.env.FOD_CLOUD_API_URL;
    const warn = jest.spyOn(process, 'emitWarning').mockImplementation(() => {});
    process.env.FOD_CLOUD_API_URL = 'https://old.example/api/v4';
    try {
      const first = new DidClient({ resourceKey: RESOURCE, fetch: fakeFetch(() => null) });
      const second = new DidClient({ resourceKey: RESOURCE, fetch: fakeFetch(() => null) });
      expect(first.endpoint).toBe('https://old.example/api/v4/');
      expect(second.endpoint).toBe('https://old.example/api/v4/');
      const deprecations = warn.mock.calls.filter((call) =>
        call[1] === 'DeprecationWarning' &&
        String(call[0]).includes('FOD_CLOUD_API_URL'));
      expect(deprecations).toHaveLength(1);
      process.env._51DEGREES_CLOUD_ENDPOINT = 'https://new.example/api/v4/';
      const third = new DidClient({ resourceKey: RESOURCE, fetch: fakeFetch(() => null) });
      expect(third.endpoint).toBe('https://new.example/api/v4/');
    } finally {
      warn.mockRestore();
      if (savedOld === undefined) {
        delete process.env.FOD_CLOUD_API_URL;
      } else {
        process.env.FOD_CLOUD_API_URL = savedOld;
      }
    }
  });

  test('endpoint option wins over the environment', () => {
    process.env._51DEGREES_CLOUD_ENDPOINT = 'https://other.example/api/v4';
    const client = new DidClient({
      resourceKey: RESOURCE, endpoint: 'https://mine.example/api/v4//', fetch: fakeFetch(() => null)
    });
    expect(client.endpoint).toBe('https://mine.example/api/v4/');
  });

  test('a missing fetch is refused', () => {
    expect(() => new DidClient({ resourceKey: RESOURCE, fetch: 'no' }))
      .toThrow(TypeError);
  });
});

// A page builds a client with only the resource key. A browser has no
// process global to read an endpoint from, runs its fetch only as a
// function of the window, and sends its own User-Agent, where one set by
// the client would make every request need a preflight.
describe('DidClient in a browser', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const saved = process.env._51DEGREES_CLOUD_ENDPOINT;
  afterEach(() => {
    if (saved === undefined) {
      delete process.env._51DEGREES_CLOUD_ENDPOINT;
    } else {
      process.env._51DEGREES_CLOUD_ENDPOINT = saved;
    }
  });

  /**
   * A fetch stand-in answering the key, verify and redeem routes.
   *
   * @param {object[]} json the published key list
   * @returns {Function} the fetch function, with a `calls` array
   */
  function cloudFetch (json) {
    return fakeFetch((url) => {
      if (url.indexOf('id/key/') >= 0) {
        return response(200, json);
      }
      if (url.indexOf('id/verify/') >= 0) {
        return response(200, { valid: true });
      }
      return response(200, { signature: 'verified', context: 'verified' });
    });
  }

  test('the endpoint defaults to the public cloud where there is no process global', () => {
    process.env._51DEGREES_CLOUD_ENDPOINT = 'https://other.example/api/v4';
    const client = withoutProcess(() =>
      new DidClient({ resourceKey: RESOURCE, fetch: fakeFetch(() => null) }));
    expect(client.endpoint).toBe('https://cloud.51degrees.com/api/v4/');
  });

  test('the global fetch is called as a function of the window, never as a method of the client', async () => {
    const { json } = await schedule();
    const fetch = windowFetch(() => response(200, json));
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
    globalThis.fetch = fetch;
    try {
      const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT });
      await expect(client.publicKeys()).resolves.toHaveLength(3);
      // A fetch passed in is called the same way.
      const passed = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
      await expect(passed.publicKeys()).resolves.toHaveLength(3);
      expect(fetch.calls).toHaveLength(2);
    } finally {
      if (descriptor === undefined) {
        delete globalThis.fetch;
      } else {
        Object.defineProperty(globalThis, 'fetch', descriptor);
      }
    }
  });

  test('no User-Agent header is sent, so every request is a simple one', async () => {
    const { json } = await schedule();
    const fetch = cloudFetch(json);
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await withoutProcess(() => Promise.all([
      client.publicKeys(),
      client.verify(fod),
      client.redeem(fod, 'sealed', 'transaction')
    ]));
    expect(fetch.calls.map((call) => call.init.headers)).toEqual([
      {},
      {},
      { 'Content-Type': 'application/x-www-form-urlencoded' }
    ]);
  });

  test('on Node every request names the package in User-Agent', async () => {
    const { json } = await schedule();
    const fetch = cloudFetch(json);
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await Promise.all([
      client.publicKeys(),
      client.verify(fod),
      client.redeem(fod, 'sealed', 'transaction')
    ]);
    expect(fetch.calls.map((call) => call.init.headers)).toEqual([
      { 'User-Agent': USER_AGENT },
      { 'User-Agent': USER_AGENT },
      {
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    ]);
  });
});

// A private cloud serves the key, verify and redeem routes with no resource
// key, so a client for one is built with the endpoint alone and sends no
// resource segment and no resource form field. The public cloud takes the
// key on every route, so a client for it still needs one.
describe('DidClient without a resource key', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const saved = process.env._51DEGREES_CLOUD_ENDPOINT;
  afterEach(() => {
    if (saved === undefined) {
      delete process.env._51DEGREES_CLOUD_ENDPOINT;
    } else {
      process.env._51DEGREES_CLOUD_ENDPOINT = saved;
    }
  });

  test('is built with the endpoint alone', () => {
    const client = new DidClient({ endpoint: ENDPOINT, fetch: fakeFetch(() => null) });
    expect(client.resourceKey).toBeNull();
    expect(client.endpoint).toBe(ENDPOINT);
    // An endpoint from the environment serves as well.
    process.env._51DEGREES_CLOUD_ENDPOINT = ENDPOINT;
    expect(new DidClient({ fetch: fakeFetch(() => null) }).resourceKey)
      .toBeNull();
  });

  test('the public cloud still needs one', () => {
    delete process.env._51DEGREES_CLOUD_ENDPOINT;
    const fetch = fakeFetch(() => null);
    expect(() => new DidClient({ fetch })).toThrow(TypeError);
    expect(() => new DidClient({
      endpoint: 'https://cloud.51degrees.com/api/v4', fetch
    })).toThrow(TypeError);
    // An empty key is a missing one, never a private cloud.
    expect(() => new DidClient({ endpoint: ENDPOINT, resourceKey: '', fetch }))
      .toThrow(TypeError);
  });

  test('fetches the keys from id/key with no resource segment', async () => {
    const { pairs, json } = await schedule();
    const fetch = fakeFetch(() => response(200, json));
    const client = new DidClient({ endpoint: ENDPOINT, fetch });
    await expect(client.publicKeys()).resolves.toHaveLength(3);
    expect(fetch.calls[0].url).toBe(ENDPOINT + 'id/key');
    // Dated after the newest start held, so the keys from that start
    // onwards are asked for.
    await client.publicKeyFor(
      await signedAt(pairs[2], new Date(START_3.getTime() + DAY)));
    expect(fetch.calls[1].url).toBe(ENDPOINT + 'id/key?datetime=' +
      encodeURIComponent(START_3.toISOString().replace(/\.\d+Z$/, 'Z')));
  });

  test('verifies through id/verify with no resource segment', async () => {
    const fetch = fakeFetch(() => response(200, { valid: true }));
    const client = new DidClient({ endpoint: ENDPOINT, fetch });
    await expect(client.verify(fod)).resolves.toBe(true);
    const id = encodeURIComponent(fod.asBase64Url());
    expect(fetch.calls[0].url)
      .toBe(ENDPOINT + 'id/verify?51did=' + id + '&owid=' + id);
  });

  test('redeems through id/redeem with no resource field', async () => {
    const fetch = fakeFetch(() =>
      response(200, { signature: 'verified', context: 'verified' }));
    const client = new DidClient({
      endpoint: ENDPOINT, licenseKey: LICENCE, fetch
    });
    const redeemed = await client.redeem(fod, 'sealed', 'transaction');
    expect(redeemed.context).toBe('verified');
    expect(fetch.calls[0].url).toBe(ENDPOINT + 'id/redeem');
    const form = new URLSearchParams(fetch.calls[0].init.body);
    expect(form.has('resource')).toBe(false);
    expect(Array.from(form.keys()).sort())
      .toEqual(['51did', 'challenge', 'license', 'result', 'sealedResult',
        'transaction']);
  });
});

describe('DidClient public keys', () => {
  test('reads startsAt and publicKey, oldest first, ignoring weekStart', async () => {
    const { pems, json } = await schedule();
    const { client, fetch } = keyClient([json[2], json[0], json[1]]);
    const keys = await client.publicKeys();
    expect(keys.map((k) => k.startsAt)).toEqual([START_1, START_2, START_3]);
    expect(keys.map((k) => k.publicKey)).toEqual(pems);
    expect(keys[0].weekStart).toBeUndefined();
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url).toBe(ENDPOINT + 'id/key/' + RESOURCE);
    expect(fetch.calls[0].init.method).toBe('GET');
    expect(fetch.calls[0].init.headers['User-Agent']).toBe(USER_AGENT);
  });

  test('reads created where startsAt is absent', async () => {
    const { pems, json } = await schedule();
    const older = json.map((entry) => ({
      created: entry.startsAt, publicKey: entry.publicKey
    }));
    const { client } = keyClient(older);
    const keys = await client.publicKeys();
    expect(keys.map((k) => k.startsAt)).toEqual([START_1, START_2, START_3]);
    expect(keys[1].publicKey).toBe(pems[1]);
  });

  test('keeps endsAt, read from the form the cloud writes', async () => {
    const { pems } = await schedule();
    const { client } = keyClient([
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ]);
    const keys = await client.publicKeys();
    expect(keys.map((k) => k.endsAt)).toEqual([START_2, START_3]);
  });

  test('second call is a cache hit', async () => {
    const { json } = await schedule();
    const { client, fetch } = keyClient(json);
    const first = await client.publicKeys();
    const second = await client.publicKeys();
    expect(second).toBe(first);
    expect(fetch.calls).toHaveLength(1);
  });

  test('concurrent first calls share one request', async () => {
    const { json } = await schedule();
    const { client, fetch } = keyClient(json);
    const [a, b] = await Promise.all([client.publicKeys(), client.publicKeys()]);
    expect(a).toBe(b);
    expect(fetch.calls).toHaveLength(1);
  });

  test('a non-200 answer is a DidClientError with the status', async () => {
    const fetch = fakeFetch(() => response(401, { errors: ['bad key'] }));
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await expect(client.publicKeys()).rejects.toMatchObject({
      name: 'DidClientError', statusCode: 401
    });
  });

  test('a body that is not an array is refused', async () => {
    const fetch = fakeFetch(() => response(200, { publicKey: 'x' }));
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await expect(client.publicKeys()).rejects.toBeInstanceOf(DidClientError);
  });

  test('an entry without a start or key is refused', async () => {
    const fetch = fakeFetch(() => response(200, [{ publicKey: 'x' }]));
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await expect(client.publicKeys()).rejects.toBeInstanceOf(DidClientError);
  });
});

describe('DidClient publicKeyFor', () => {
  test('answers the key in force at the identifier date', async () => {
    const { pairs, pems, json } = await schedule();
    const { client, fetch } = keyClient(json);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + 3 * DAY));
    const key = await client.publicKeyFor(fod);
    expect(key.publicKey).toBe(pems[1]);
    expect(key.startsAt).toEqual(START_2);
    expect(fetch.calls).toHaveLength(1);
  });

  test('accepts the base64 string too', async () => {
    const { pairs, pems, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[0], new Date(START_1.getTime() + DAY));
    const key = await client.publicKeyFor(fod.asBase64Url());
    expect(key.publicKey).toBe(pems[0]);
  });

  test('refuses an over-long encoded value before a key fetch', async () => {
    const { client, fetch } = keyClient([]);
    await expect(client.publicKeyFor(OVER_LONG))
      .rejects.toBeInstanceOf(DidArgumentError);
    expect(fetch.calls).toHaveLength(0);
  });

  test('no refetch when the list held covers the date', async () => {
    const { pairs, json } = await schedule();
    let now = START_2.getTime() + DAY;
    const { client, fetch } = keyClient(json, { now: () => now });
    await client.publicKeyFor(await signedAt(pairs[0], new Date(START_1.getTime() + DAY)));
    now += 5 * MINUTE;
    await client.publicKeyFor(await signedAt(pairs[1], new Date(START_2.getTime() + DAY)));
    now += 5 * MINUTE;
    await client.publicKeyFor(await signedAt(pairs[1], new Date(START_3.getTime() - HOUR)));
    expect(fetch.calls).toHaveLength(1);
  });

  test('refetches when the date is later than the newest start, at most once a minute', async () => {
    const { pairs, json } = await schedule();
    let now = START_2.getTime() + DAY;
    const { client, fetch } = keyClient(json, { now: () => now });
    await client.publicKeyFor(await signedAt(pairs[1], new Date(START_2.getTime() + DAY)));
    expect(fetch.calls).toHaveLength(1);
    now += MINUTE;
    const later = await signedAt(pairs[2], new Date(START_3.getTime() + DAY));
    const key = await client.publicKeyFor(later);
    expect(key.startsAt).toEqual(START_3);
    expect(fetch.calls).toHaveLength(2);
    // Without endsAt the newest key still answers. A later date asks again
    // once a minute, never on every lookup.
    await client.publicKeyFor(later);
    expect(fetch.calls).toHaveLength(2);
    now += MINUTE;
    await client.publicKeyFor(later);
    expect(fetch.calls).toHaveLength(3);
  });

  test('no refetch for a date before every entry, which no later answer adds', async () => {
    const { pairs, json } = await schedule();
    let now = START_2.getTime() + DAY;
    const { client, fetch } = keyClient(json, { now: () => now });
    await client.publicKeyFor(await signedAt(pairs[1], new Date(START_2.getTime() + DAY)));
    now += 5 * MINUTE;
    const early = await signedAt(pairs[0], new Date(START_1.getTime() - DAY));
    expect(await client.publicKeyFor(early)).toBeNull();
    expect(fetch.calls).toHaveLength(1);
  });

  test('refetches when the list is more than a day old', async () => {
    const { pairs, json } = await schedule();
    let now = START_2.getTime() + DAY;
    const { client, fetch } = keyClient(json, { now: () => now });
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY));
    await client.publicKeyFor(fod);
    now += 23 * HOUR;
    await client.publicKeyFor(fod);
    expect(fetch.calls).toHaveLength(1);
    now += 2 * HOUR;
    await client.publicKeyFor(fod);
    expect(fetch.calls).toHaveLength(2);
    // The daily fetch is of the whole list.
    expect(datetimeOf(fetch.calls[0])).toBeNull();
    expect(datetimeOf(fetch.calls[1])).toBeNull();
    await client.publicKeyFor(fod);
    expect(fetch.calls).toHaveLength(2);
  });

  test('a fresh list on first use is not fetched twice', async () => {
    const { pairs, json } = await schedule();
    const { client, fetch } = keyClient(json);
    const early = await signedAt(pairs[0], new Date(START_1.getTime() - DAY));
    expect(await client.publicKeyFor(early)).toBeNull();
    expect(fetch.calls).toHaveLength(1);
  });
});

// The cloud publishes each key only from shortly before its period starts,
// with endsAt, and may replace a key before its endsAt. The client verifies
// offline until the newest key it holds ends.
describe('DidClient key list end dates', () => {
  test('no request inside the period of a newest key that ends later', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } =
      publishingClient(START_3.getTime() - 30 * MINUTE);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    for (const at of [
      new Date(START_2.getTime() + MINUTE),
      new Date(START_2.getTime() + DAY),
      new Date(START_2.getTime() + 3 * DAY),
      new Date(START_2.getTime() + 6 * DAY),
      new Date(START_3.getTime() - HOUR)
    ]) {
      await expect(client.verifySignatureDetailed(await signedAt(pairs[1], at)))
        .resolves.toEqual({ valid: true, reason: SignatureReason.VERIFIED });
      // Past the minute between requests, so only the end of the list
      // held keeps them from being made.
      cloud.now += 5 * MINUTE;
    }
    expect(fetch.calls).toHaveLength(1);
    expect(datetimeOf(fetch.calls[0])).toBeNull();
  });

  test('a 51Did dated close to the end of the list held fetches from the newest start and verifies with the new key', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } =
      publishingClient(START_3.getTime() - 20 * MINUTE);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    // The next key is published shortly before it starts, and a creator
    // may sign with it in the minutes before.
    cloud.entries.push(published(START_3, START_4, pems[2]));
    cloud.now += 10 * MINUTE;
    const early = await signedAt(pairs[2], new Date(START_3.getTime() - MINUTE));
    // Too close to the end of the list held for it to answer, so the list
    // is fetched before any key is chosen or signature checked.
    await expect(client.publicKeyFor(early)).resolves.toMatchObject({
      startsAt: START_2
    });
    expect(fetch.calls).toHaveLength(2);
    expect(datetimeOf(fetch.calls[1])).toEqual(START_2);
    await expect(client.verifySignatureDetailed(early)).resolves.toEqual({
      valid: true, reason: SignatureReason.VERIFIED
    });
    expect(fetch.calls).toHaveLength(2);
    const keys = await client.publicKeys();
    expect(keys.map((k) => k.startsAt)).toEqual([START_1, START_2, START_3]);
    expect(keys.map((k) => k.endsAt)).toEqual([START_2, START_3, START_4]);
    // The merged list reaches through the next period.
    cloud.now += 5 * MINUTE;
    const next = await signedAt(pairs[2], new Date(START_3.getTime() + DAY));
    await expect(client.verifySignature(next)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(2);
  });

  test('a 51Did dated after the end of the list held verifies once the next key is fetched', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_3.getTime() - HOUR);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    cloud.entries.push(published(START_3, START_4, pems[2]));
    cloud.now = START_3.getTime() + 2 * HOUR;
    const after = await signedAt(pairs[2], new Date(START_3.getTime() + HOUR));
    await expect(client.verifySignature(after)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(2);
    expect(datetimeOf(fetch.calls[1])).toEqual(START_2);
  });

  test('no request for a current 51Did against a list without endsAt that holds later keys', async () => {
    const { pairs, json } = await schedule();
    let now = START_2.getTime() + DAY;
    const { client, fetch } = keyClient(json, { now: () => now });
    for (let i = 0; i < 3; i++) {
      const current = await signedAt(pairs[1], new Date(now));
      await expect(client.verifySignature(current)).resolves.toBe(true);
      now += 5 * MINUTE;
    }
    expect(fetch.calls).toHaveLength(1);
  });

  test('51Dids dated past the end where nothing newer is published make one request a minute and answer nokey', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_2.getTime() + DAY);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    cloud.now += 2 * MINUTE;
    const unpublished = await generateKeyPair();
    const first = await signedAt(unpublished, new Date(START_3.getTime() + HOUR));
    const second = await signedAt(unpublished, new Date(START_3.getTime() + 2 * HOUR));
    // Signed with the newest key held, but dated where it has ended.
    const forged = await signedAt(pairs[1], new Date(START_3.getTime() + DAY));
    const noKey = { valid: false, reason: SignatureReason.NO_KEY };
    await expect(client.verifySignatureDetailed(first)).resolves.toEqual(noKey);
    await expect(client.verifySignatureDetailed(second)).resolves.toEqual(noKey);
    await expect(client.verifySignatureDetailed(forged)).resolves.toEqual(noKey);
    await expect(client.publicKeyFor(second)).resolves.toBeNull();
    expect(fetch.calls).toHaveLength(2);
    expect(datetimeOf(fetch.calls[1])).toEqual(START_2);
    cloud.now += MINUTE;
    await expect(client.verifySignatureDetailed(second)).resolves.toEqual(noKey);
    expect(fetch.calls).toHaveLength(3);
  });

  test('a later answer with endsAt replaces a held entry without it', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_2.getTime() + DAY);
    cloud.entries = [
      published(START_1, null, pems[0]),
      published(START_2, null, pems[1])
    ];
    const current = await signedAt(pairs[1], new Date(START_2.getTime() + DAY));
    await expect(client.verifySignature(current)).resolves.toBe(true);
    // Without endsAt the list held ends at its newest start, so the next
    // check asks from there.
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await expect(client.verifySignature(current)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(2);
    expect(datetimeOf(fetch.calls[1])).toEqual(START_2);
    const keys = await client.publicKeys();
    expect(keys.map((k) => k.startsAt)).toEqual([START_1, START_2]);
    // The first entry was not in the answer, so it is kept as it was held.
    expect(keys[0].endsAt).toBeUndefined();
    expect(keys[1].endsAt).toEqual(START_3);
    cloud.now += 5 * MINUTE;
    const later = await signedAt(pairs[1], new Date(START_3.getTime() - HOUR));
    await expect(client.verifySignature(later)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(2);
  });

  test('a key replaced part way through its period is picked up on the first signature that fails', async () => {
    const { pairs, pems } = await schedule();
    const replacement = await generateKeyPair();
    const replacedAt = new Date(START_2.getTime() + 3 * DAY);
    const { client, fetch, cloud } =
      publishingClient(replacedAt.getTime() - HOUR);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    // The cloud ends the key early and publishes the replacement from then.
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, replacedAt, pems[1]),
      published(replacedAt, START_3, await publicPemOf(replacement))
    ];
    cloud.now = replacedAt.getTime() + HOUR;
    const after = new Date(replacedAt.getTime() + 30 * MINUTE);
    const genuine = await signedAt(replacement, after);
    await expect(client.verifySignatureDetailed(genuine)).resolves.toEqual({
      valid: true, reason: SignatureReason.VERIFIED
    });
    expect(fetch.calls).toHaveLength(2);
    expect(datetimeOf(fetch.calls[1])).toEqual(START_2);
    // The replaced key no longer answers after the replacement.
    const oldKey = await signedAt(pairs[1], after);
    await expect(client.verifySignatureDetailed(oldKey)).resolves.toEqual({
      valid: false, reason: SignatureReason.SIGNATURE
    });
    // It still answers for its own, now shorter, period, and as the
    // neighbouring key in the minutes after the replacement starts.
    const before = await signedAt(pairs[1], new Date(START_2.getTime() + DAY));
    await expect(client.verifySignature(before)).resolves.toBe(true);
    const justAfter =
      await signedAt(pairs[1], new Date(replacedAt.getTime() + MINUTE));
    await expect(client.verifySignature(justAfter)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(2);
  });

  test('after a failed signature the keys are fetched from the start of the one in force at its date', async () => {
    const { pems } = await schedule();
    const replacement = await generateKeyPair();
    const replacedAt = new Date(START_2.getTime() + 3 * DAY);
    const { client, fetch, cloud } =
      publishingClient(replacedAt.getTime() - HOUR);
    // A list from a cloud that sends no endsAt and publishes keys before
    // they start, so a later key than the one in force is held.
    cloud.entries = [
      published(START_1, null, pems[0]),
      published(START_2, null, pems[1]),
      published(START_3, null, pems[2])
    ];
    await client.publicKeys();
    // The cloud now publishes only keys that have started, and has
    // replaced the one in force.
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, replacedAt, pems[1]),
      published(replacedAt, START_3, await publicPemOf(replacement))
    ];
    cloud.now = replacedAt.getTime() + HOUR;
    const genuine = await signedAt(
      replacement, new Date(replacedAt.getTime() + 30 * MINUTE));
    await expect(client.verifySignature(genuine)).resolves.toBe(true);
    expect(fetch.calls.map(datetimeOf)).toEqual([null, START_2]);
  });

  test('fetches of the whole list neither count toward the minute nor are held back by it', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_2.getTime() + DAY);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    const pastTheEnd =
      await signedAt(pairs[1], new Date(START_3.getTime() + HOUR));
    await client.publicKeyFor(pastTheEnd);
    await client.publicKeyFor(pastTheEnd);
    expect(fetch.calls.map(datetimeOf)).toEqual([null, START_2]);
    cloud.now += DAY + MINUTE;
    await client.publicKeyFor(pastTheEnd);
    await client.publicKeyFor(pastTheEnd);
    expect(fetch.calls.map(datetimeOf))
      .toEqual([null, START_2, null, START_2]);
  });

  test('only a fetch of the whole list resets its age', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_2.getTime() + DAY);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    const current = await signedAt(pairs[1], new Date(START_2.getTime() + DAY));
    const pastTheEnd =
      await signedAt(pairs[1], new Date(START_3.getTime() + HOUR));
    await client.verifySignature(current);
    cloud.now += 12 * HOUR;
    await client.publicKeyFor(pastTheEnd);
    cloud.now += 13 * HOUR;
    await client.verifySignature(current);
    expect(fetch.calls.map(datetimeOf)).toEqual([null, START_2, null]);
  });

  test('an answer with an entry that does not end after it starts is refused, and none of it is merged', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } =
      publishingClient(START_3.getTime() - 20 * MINUTE);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    cloud.entries = [
      published(START_2, START_2, pems[1]),
      published(START_3, START_4, pems[2])
    ];
    cloud.now += 10 * MINUTE;
    const early = await signedAt(pairs[2], new Date(START_3.getTime() - MINUTE));
    await expect(client.verifySignatureDetailed(early))
      .rejects.toBeInstanceOf(DidClientError);
    expect(fetch.calls).toHaveLength(2);
    const keys = await client.publicKeys();
    expect(keys.map((k) => k.startsAt)).toEqual([START_1, START_2]);
    expect(keys[1].endsAt).toEqual(START_3);
  });

  test('a signature that fails against a list fetched for the same check is not checked again', async () => {
    const { pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_2.getTime() + DAY);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    const forged = await signedAt(
      await generateKeyPair(), new Date(START_2.getTime() + DAY));
    await expect(client.verifySignatureDetailed(forged)).resolves.toEqual({
      valid: false, reason: SignatureReason.SIGNATURE
    });
    expect(fetch.calls).toHaveLength(1);
  });

  test('failed signatures inside the period make at most one request a minute', async () => {
    const { pems } = await schedule();
    const { client, fetch, cloud } = publishingClient(START_2.getTime() + DAY);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    cloud.now += 2 * MINUTE;
    const forger = await generateKeyPair();
    const failed = { valid: false, reason: SignatureReason.SIGNATURE };
    for (let i = 0; i < 3; i++) {
      const forged = await signedAt(
        forger, new Date(START_2.getTime() + DAY + i * MINUTE));
      await expect(client.verifySignatureDetailed(forged))
        .resolves.toEqual(failed);
    }
    expect(fetch.calls).toHaveLength(2);
    cloud.now += MINUTE;
    const forged = await signedAt(forger, new Date(START_2.getTime() + DAY));
    await expect(client.verifySignatureDetailed(forged)).resolves.toEqual(failed);
    expect(fetch.calls).toHaveLength(3);
  });

  test('callers at the same moment share one request', async () => {
    const { pairs, pems } = await schedule();
    const { client, fetch, cloud } =
      publishingClient(START_3.getTime() - 20 * MINUTE);
    cloud.entries = [
      published(START_1, START_2, pems[0]),
      published(START_2, START_3, pems[1])
    ];
    await client.publicKeys();
    cloud.entries.push(published(START_3, START_4, pems[2]));
    cloud.now = START_3.getTime() + 10 * MINUTE;
    const first = await signedAt(pairs[2], new Date(START_3.getTime() + MINUTE));
    const second = await signedAt(pairs[2], new Date(START_3.getTime() + 2 * MINUTE));
    // The answer is held back until both callers are seen waiting on it.
    let release;
    cloud.answering = new Promise((resolve) => { release = resolve; });
    const settled = [];
    const checks = [first, second].map((fodId, i) =>
      client.verifySignature(fodId).then((valid) => {
        settled.push(i);
        return valid;
      }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetch.calls).toHaveLength(2);
    expect(settled).toEqual([]);
    release();
    await expect(Promise.all(checks)).resolves.toEqual([true, true]);
    expect(fetch.calls).toHaveLength(2);
  });
});

describe('DidClient verifySignature', () => {
  test('true with the key in force', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + 2 * DAY));
    await expect(client.verifySignature(fod)).resolves.toBe(true);
    await expect(client.verifySignatureDetailed(fod)).resolves.toEqual({
      valid: true, reason: SignatureReason.VERIFIED
    });
  });

  test('accepts the base64 string in the URL-safe alphabet', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + 2 * DAY));
    await expect(client.verifySignature(fod.asBase64Url())).resolves.toBe(true);
  });

  // The dates either side of a boundary sit well clear of the allowance the
  // client applies, a minute out where the neighbouring key must still be
  // tried and an hour out where it must not, so these tests show the rule
  // holds without recording how wide the allowance is.
  test('true with the earlier neighbour just after a boundary', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[0], new Date(START_2.getTime() + MINUTE));
    await expect(client.verifySignature(fod)).resolves.toBe(true);
  });

  test('false with the earlier key beyond the tolerance', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[0], new Date(START_2.getTime() + HOUR));
    await expect(client.verifySignatureDetailed(fod)).resolves.toEqual({
      valid: false, reason: SignatureReason.SIGNATURE
    });
  });

  test('true with the later neighbour just before a boundary', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[2], new Date(START_3.getTime() - MINUTE));
    await expect(client.verifySignature(fod)).resolves.toBe(true);
  });

  test('false with the later key beyond the tolerance', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[2], new Date(START_3.getTime() - HOUR));
    await expect(client.verifySignature(fod)).resolves.toBe(false);
  });

  test('never tries an earlier key for a later period', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    // Signed with the first key but dated in the third period.
    const fod = await signedAt(pairs[0], new Date(START_3.getTime() + DAY));
    await expect(client.verifySignature(fod)).resolves.toBe(false);
  });

  test('no candidate before the schedule', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[0], new Date(START_1.getTime() - HOUR));
    await expect(client.verifySignatureDetailed(fod)).resolves.toEqual({
      valid: false, reason: SignatureReason.NO_KEY
    });
    await expect(client.verifySignature(fod)).resolves.toBe(false);
  });

  test('the later neighbour covers a date just before the schedule', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[0], new Date(START_1.getTime() - MINUTE));
    await expect(client.verifySignature(fod)).resolves.toBe(true);
  });

  test('false with the wrong key', async () => {
    const { json } = await schedule();
    const { client } = keyClient(json);
    const other = await generateKeyPair();
    const fod = await signedAt(other, new Date(START_2.getTime() + DAY));
    await expect(client.verifySignature(fod)).resolves.toBe(false);
  });

  test('false for version 2', async () => {
    const { pairs, json } = await schedule();
    const { client, fetch } = keyClient(json);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY), { version: 2 });
    await expect(client.verifySignatureDetailed(fod)).resolves.toEqual({
      valid: false, reason: SignatureReason.VERSION
    });
    // Refused before any key is needed.
    expect(fetch.calls).toHaveLength(0);
  });

  test('false for a payload shorter than the base', async () => {
    const { pairs, json } = await schedule();
    const { client, fetch } = keyClient(json);
    // A Reserved type parses at any length from the header up, so it is
    // the way to present a payload the cloud's length rule refuses.
    const short = new Uint8Array(20);
    short[layout.FLAGS_OFFSET] = 0b11000001;
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY), { payload: short });
    await expect(client.verifySignatureDetailed(fod)).resolves.toEqual({
      valid: false, reason: SignatureReason.LENGTH
    });
    expect(fetch.calls).toHaveLength(0);
  });

  test('a Random payload has the shorter base', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY), {
      payload: canonicalRandomPayload()
    });
    await expect(client.verifySignature(fod)).resolves.toBe(true);
  });

  test('true for a payload longer than the base (a context section)', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const withContext = new Uint8Array(layout.PAYLOAD_LENGTH + 40);
    withContext.set(canonicalPayload());
    withContext.fill(0x5A, layout.PAYLOAD_LENGTH);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY), {
      payload: withContext
    });
    await expect(client.verifySignature(fod)).resolves.toBe(true);
  });

  test('true for a long context section and a long creator domain', async () => {
    const { pairs, json } = await schedule();
    const { client } = keyClient(json);
    const withContext = new Uint8Array(layout.PAYLOAD_LENGTH + 200);
    withContext.set(canonicalPayload());
    withContext.fill(0x5A, layout.PAYLOAD_LENGTH);
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY), {
      payload: withContext,
      domain: 'a-self-hosted-container.example.internal.51degrees.com'
    });
    await expect(client.verifySignature(fod)).resolves.toBe(true);
  });

  test('an over-long encoded value is refused before parsing or a key fetch', async () => {
    const { client, fetch } = keyClient([]);
    await expect(client.verifySignatureDetailed(OVER_LONG))
      .rejects.toBeInstanceOf(DidArgumentError);
    await expect(client.verifySignature(OVER_LONG))
      .rejects.toBeInstanceOf(DidArgumentError);
    expect(fetch.calls).toHaveLength(0);
  });

  test('a string that is not a 51Did is refused as an argument', async () => {
    const { client, fetch } = keyClient([]);
    await expect(client.verifySignature('This is not valid Base64!@#'))
      .rejects.toBeInstanceOf(DidArgumentError);
    expect(fetch.calls).toHaveLength(0);
  });

  test('a malformed identifier is refused with the reader status before any key fetch', async () => {
    const { client, fetch } = keyClient([]);
    for (const [input, status] of MALFORMED) {
      for (const call of [
        () => client.verifySignature(input),
        () => client.verifySignatureDetailed(input),
        () => client.publicKeyFor(input)
      ]) {
        await expect(call()).rejects.toMatchObject({
          name: 'DidArgumentError',
          message: expect.stringContaining('(' + status + ')')
        });
      }
    }
    expect(fetch.calls).toHaveLength(0);
  });

  test('the length guard and the reader are separate checks', async () => {
    // The guard is client policy on the encoded length, applied before the
    // reader sees the value. A value under the guard that is not a 51Did
    // is refused by the reader with its status, and a value over the guard
    // is refused by the guard with its own message. Whitespace at either
    // end is ignored by the guard as the reader ignores it, so a genuine
    // identifier padded out with whitespace still passes both.
    const { pairs, json } = await schedule();
    const { client, fetch } = keyClient(json);
    await expect(client.verifySignature('*'.repeat(4000)))
      .rejects.toMatchObject({
        message: expect.stringContaining(FodId.ParseStatus.INVALID_BASE64)
      });
    await expect(client.verifySignature(OVER_LONG))
      .rejects.toMatchObject({
        message: 'The value is longer than this client will read as a 51Did.'
      });
    const genuine = await signedAt(pairs[1], new Date(START_2.getTime() + DAY));
    const spaced = genuine.asBase64() + ' '.repeat(8192);
    await expect(client.verifySignature(spaced)).resolves.toBe(true);
    const inner = genuine.asBase64() + '\n';
    await expect(client.verifySignature(inner)).resolves.toBe(true);
    const padded = ' '.repeat(4096) + genuine.asBase64Url();
    await expect(client.verifySignature(padded)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(1);
  });

  test('a key list that cannot be fetched is an error, never an invalid signature', async () => {
    const { pairs } = await schedule();
    const fod = await signedAt(pairs[1], new Date(START_2.getTime() + DAY));
    const fetch = fakeFetch(() => response(503, 'unavailable'));
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await expect(client.verifySignatureDetailed(fod)).rejects.toMatchObject({
      name: 'DidClientError', statusCode: 503
    });
    await expect(client.verifySignature(fod))
      .rejects.toBeInstanceOf(DidClientError);
    const unreachable = fakeFetch(() => { throw new TypeError('fetch failed'); });
    const offline = new DidClient({
      resourceKey: RESOURCE, endpoint: ENDPOINT, fetch: unreachable
    });
    await expect(offline.verifySignature(fod)).rejects.toThrow('fetch failed');
  });

  test('a value that is neither FodId nor string is refused', async () => {
    const { json } = await schedule();
    const { client } = keyClient(json);
    await expect(client.verifySignature(42)).rejects.toThrow(TypeError);
  });
});

describe('DidClient verify (cloud)', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));

  /**
   * A client whose fetch answers every request with the given response.
   *
   * @param {number} status the HTTP status
   * @param {string|object} body the response body
   * @returns {object} the client and its fake fetch
   */
  function verifyClient (status, body) {
    const fetch = fakeFetch(() => response(status, body));
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    return { client, fetch };
  }

  test('200 valid answers true and sends the URL-safe form under both names', async () => {
    const { client, fetch } = verifyClient(200, { valid: true });
    await expect(client.verify(fod)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url).toBe(
      ENDPOINT + 'id/verify/' + RESOURCE + '?51did=' + fod.asBase64Url() +
      '&owid=' + fod.asBase64Url());
    expect(fetch.calls[0].init.method).toBe('GET');
    expect(fetch.calls[0].init.headers['User-Agent']).toBe(USER_AGENT);
  });

  test('a string is sent URL-encoded as given', async () => {
    const { client, fetch } = verifyClient(200, { valid: true });
    await client.verify(fod.asBase64());
    expect(fetch.calls[0].url).toBe(
      ENDPOINT + 'id/verify/' + RESOURCE + '?51did=' +
      encodeURIComponent(fod.asBase64()) + '&owid=' +
      encodeURIComponent(fod.asBase64()));
  });

  test('padded, unpadded and object forms are all accepted', async () => {
    const { client, fetch } = verifyClient(200, { valid: true });
    await expect(client.verify(fod.asBase64())).resolves.toBe(true);
    await expect(client.verify(fod.asBase64Url())).resolves.toBe(true);
    await expect(client.verify(fod)).resolves.toBe(true);
    expect(fetch.calls).toHaveLength(3);
  });

  test('an over-long encoded value is refused before transport', async () => {
    const { client, fetch } = verifyClient(200, { valid: true });
    await expect(client.verify(OVER_LONG))
      .rejects.toBeInstanceOf(DidArgumentError);
    expect(fetch.calls).toHaveLength(0);
  });

  test('400 invalid answers false', async () => {
    const { client } = verifyClient(400, { valid: false });
    await expect(client.verify(fod)).resolves.toBe(false);
  });

  test('400 errors raises DidArgumentError with the cloud message', async () => {
    // A value that reads as a 51Did here can still be refused by the cloud,
    // which then answers with its own message and is relayed as given.
    const { client } = verifyClient(400, {
      errors: ['Value for 51did is not a valid Base64-encoded 51Did: \'x\'.']
    });
    await expect(client.verify(fod)).rejects.toMatchObject({
      name: 'DidArgumentError',
      statusCode: 400,
      message: 'Value for 51did is not a valid Base64-encoded 51Did: \'x\'.'
    });
    await expect(client.verify(fod)).rejects.toBeInstanceOf(DidArgumentError);
    await expect(client.verify(fod)).rejects.toBeInstanceOf(DidClientError);
  });

  test('a malformed identifier is refused with the reader status before any request', async () => {
    const { client, fetch } = verifyClient(200, { valid: true });
    for (const [input, status] of MALFORMED) {
      await expect(client.verify(input)).rejects.toMatchObject({
        name: 'DidArgumentError',
        statusCode: undefined,
        message: expect.stringContaining('(' + status + ')')
      });
    }
    expect(fetch.calls).toHaveLength(0);
  });

  test('another status raises DidClientError', async () => {
    const { client } = verifyClient(500, 'boom');
    await expect(client.verify(fod)).rejects.toMatchObject({
      name: 'DidClientError', statusCode: 500, body: 'boom'
    });
  });

  test('200 invalid answers false', async () => {
    const { client } = verifyClient(200, { valid: false });
    await expect(client.verify(fod)).resolves.toBe(false);
  });

  test('valid true on any status but 200 or 400 raises DidClientError', async () => {
    for (const status of [201, 401, 403, 404, 500, 503]) {
      const { client } = verifyClient(status, { valid: true });
      await expect(client.verify(fod)).rejects.toMatchObject({
        name: 'DidClientError', statusCode: status
      });
    }
  });

  test('400 is invalid whatever valid says', async () => {
    for (const valid of [true, false, 'true', null]) {
      const { client } = verifyClient(400, { valid });
      await expect(client.verify(fod)).resolves.toBe(false);
    }
  });

  test('valid false on any status but 200 or 400 raises DidClientError', async () => {
    for (const status of [401, 403, 500, 503]) {
      const { client } = verifyClient(status, { valid: false });
      await expect(client.verify(fod)).rejects.toMatchObject({
        name: 'DidClientError', statusCode: status
      });
    }
  });

  test('an empty string is refused before any request', async () => {
    const { client, fetch } = verifyClient(200, { valid: true });
    await expect(client.verify('')).rejects.toThrow(TypeError);
    expect(fetch.calls).toHaveLength(0);
  });
});

// The verify endpoint adds the Human Confidence Value a 51Did carries to the
// answer for a valid signature, for a call that presents a License Key valid
// for Human Confidence, and the reason it is not there to any other call.
describe('DidClient verifyDetailed', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const NULL_REASON = 'humanConfidence is a paid feature. You need a ' +
    'License Key valid for Human Confidence, presented on this call, to ' +
    'retrieve it. Visit https://51degrees.com/pricing for details';
  const NOT_RETURNED = 'No value: the remote server returned no Human ' +
    'Confidence Value. Check that the cloud endpoint supports Human ' +
    'Confidence.';

  /**
   *
   * @param status
   * @param body
   * @param extra
   */
  /**
   * A client whose verify request is answered with the given status and
   * body.
   *
   * @param {number} status the HTTP status to answer with
   * @param {string} body the body to answer with
   * @param {object} [extra] more client options
   * @returns {DidClient} the client
   */
  function verifyClient (status, body, extra = {}) {
    const fetch = fakeFetch(() => response(status, body));
    const client = new DidClient(Object.assign({
      resourceKey: RESOURCE, endpoint: ENDPOINT, fetch
    }, extra));
    return { client, fetch };
  }

  test('without a licence key sends the same GET as verify and reads the reason', async () => {
    const { client, fetch } = verifyClient(200, {
      valid: true, humanConfidenceNullReason: NULL_REASON
    });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({
      valid: true, humanConfidenceNullReason: NULL_REASON
    });
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url).toBe(
      ENDPOINT + 'id/verify/' + RESOURCE + '?51did=' + fod.asBase64Url() +
      '&owid=' + fod.asBase64Url());
    expect(fetch.calls[0].init.method).toBe('GET');
  });

  test('with a licence key sends a POST form and no key in the URL', async () => {
    const { client, fetch } = verifyClient(200, {
      valid: true, humanConfidence: 'High'
    }, { licenseKey: LICENCE });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({
      valid: true, humanConfidence: HumanConfidence.HIGH, humanConfidenceRaw: 'High'
    });
    expect(fetch.calls).toHaveLength(1);
    const call = fetch.calls[0];
    expect(call.url).toBe(ENDPOINT + 'id/verify');
    expect(call.url).not.toContain(LICENCE);
    expect(call.url).not.toContain(RESOURCE);
    expect(call.init.method).toBe('POST');
    expect(call.init.headers['User-Agent']).toBe(USER_AGENT);
    expect(call.init.headers['Content-Type'])
      .toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(call.init.body);
    expect(form.get('resource')).toBe(RESOURCE);
    expect(form.get('51did')).toBe(fod.asBase64Url());
    expect(form.get('owid')).toBe(fod.asBase64Url());
    expect(form.get('license')).toBe(LICENCE);
    expect(Array.from(form.keys()).sort())
      .toEqual(['51did', 'license', 'owid', 'resource']);
  });

  test('a private cloud gets no resource field', async () => {
    const fetch = fakeFetch(() => response(200, {
      valid: true, humanConfidence: 'Absent'
    }));
    const client = new DidClient({ endpoint: ENDPOINT, licenseKey: LICENCE, fetch });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({
      valid: true, humanConfidence: HumanConfidence.ABSENT, humanConfidenceRaw: 'Absent'
    });
    const form = new URLSearchParams(fetch.calls[0].init.body);
    expect(form.has('resource')).toBe(false);
  });

  test('verify itself is unchanged by a licence key', async () => {
    const { client, fetch } = verifyClient(200, {
      valid: true, humanConfidence: 'Low'
    }, { licenseKey: LICENCE });
    await expect(client.verify(fod)).resolves.toBe(true);
    expect(fetch.calls[0].init.method).toBe('GET');
    expect(fetch.calls[0].url).not.toContain(LICENCE);
  });

  test('every Value is read, ignoring case', async () => {
    for (const [word, value] of [
      ['High', HumanConfidence.HIGH],
      ['Medium', HumanConfidence.MEDIUM],
      ['Low', HumanConfidence.LOW],
      ['Absent', HumanConfidence.ABSENT],
      ['medium', HumanConfidence.MEDIUM],
      ['ABSENT', HumanConfidence.ABSENT]
    ]) {
      const { client } = verifyClient(200, {
        valid: true, humanConfidence: word
      }, { licenseKey: LICENCE });
      expect((await client.verifyDetailed(fod)).humanConfidence).toBe(value);
    }
  });

  test('a Value this package does not know reads as Absent and keeps the word', async () => {
    for (const [word, raw] of [
      ['Splendid', 'Splendid'],
      ['', ''],
      [7, undefined],
      [true, undefined],
      [{}, undefined]
    ]) {
      const { client } = verifyClient(200, {
        valid: true, humanConfidence: word
      }, { licenseKey: LICENCE });
      const answer = await client.verifyDetailed(fod);
      expect(answer.humanConfidence).toBe(HumanConfidence.ABSENT);
      expect(answer.humanConfidenceRaw).toBe(raw);
      expect(Object.prototype.hasOwnProperty.call(answer, 'humanConfidenceRaw'))
        .toBe(raw !== undefined);
    }
  });

  test('verify and redeem read the Human Confidence fields the same way', async () => {
    for (const fields of [
      { humanConfidence: 'High' },
      { humanConfidence: 'low' },
      { humanConfidence: 'Splendid' },
      { humanConfidence: 7 },
      { humanConfidence: null },
      { humanConfidenceNullReason: NULL_REASON },
      { humanConfidenceNullReason: '' },
      {}
    ]) {
      const { client } = verifyClient(200, Object.assign({ valid: true }, fields));
      const verified = await client.verifyDetailed(fod);
      const redeemed = RedeemResult.fromResponse(200, JSON.stringify(
        Object.assign({
          signature: 'verified', context: 'verified', status: 'success'
        }, fields)));
      for (const name of [
        'humanConfidence', 'humanConfidenceRaw', 'humanConfidenceNullReason'
      ]) {
        expect([name, verified[name]]).toEqual([name, redeemed[name]]);
      }
    }
  });

  test('an answer without humanConfidence, or with it null, leaves it out', async () => {
    for (const body of [
      { valid: true },
      { valid: true, humanConfidence: null },
      { valid: true, humanConfidenceNullReason: NULL_REASON }
    ]) {
      const { client } = verifyClient(200, body, { licenseKey: LICENCE });
      const answer = await client.verifyDetailed(fod);
      expect(answer).not.toHaveProperty('humanConfidence');
      expect(answer.valid).toBe(true);
    }
  });

  test('a valid answer with neither field gives no Value and says so', async () => {
    for (const body of [
      { valid: true },
      { valid: true, humanConfidence: null },
      { valid: true, humanConfidenceNullReason: '' }
    ]) {
      const { client } = verifyClient(200, body, { licenseKey: LICENCE });
      await expect(client.verifyDetailed(fod)).resolves.toEqual({
        valid: true, humanConfidenceNullReason: NOT_RETURNED
      });
    }
  });

  test('an invalid answer with neither field gives no message', async () => {
    const { client } = verifyClient(200, { valid: false });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({ valid: false });
  });

  test('400 invalid answers false with no Value', async () => {
    const { client } = verifyClient(400, { valid: false }, { licenseKey: LICENCE });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({ valid: false });
  });

  test('400 invalid reads nothing else from the body', async () => {
    const { client } = verifyClient(400, {
      valid: false, humanConfidence: 'High'
    }, { licenseKey: LICENCE });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({ valid: false });
  });

  test('400 holding valid true reads as invalid with nothing else read', async () => {
    const { client } = verifyClient(400, {
      valid: true,
      humanConfidence: 'High',
      humanConfidenceNullReason: NULL_REASON
    }, { licenseKey: LICENCE });
    await expect(client.verifyDetailed(fod)).resolves.toEqual({ valid: false });
  });

  test('valid true on any status but 200 or 400 raises DidClientError', async () => {
    for (const status of [201, 403, 500, 503]) {
      const { client } = verifyClient(status, {
        valid: true, humanConfidence: 'High'
      }, { licenseKey: LICENCE });
      const error = await client.verifyDetailed(fod)
        .then(() => undefined, (e) => e);
      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBe(status);
    }
  });

  test('400 errors raises DidArgumentError with the licence key hidden', async () => {
    const masked = '(hidden)';
    const { client } = verifyClient(400, {
      errors: ['Invalid license key(s) supplied: \'' + LICENCE + '\'']
    }, { licenseKey: LICENCE });
    const error = await client.verifyDetailed(fod)
      .then(() => undefined, (e) => e);
    expect(error).toBeInstanceOf(DidArgumentError);
    expect(error.statusCode).toBe(400);
    expect(error.message).toContain(masked);
    expect(error.body).toContain(masked);
    expect(require('util').inspect(error, { showHidden: true }))
      .not.toContain(LICENCE);
  });

  test.each([400, 401, 500])('hides each license key of several in any letter ' +
    'case, for a %d', async (status) => {
    for (const sent of ['FIRSTKEY1', 'secondkey2', 'firstkey1%2csecondkey2']) {
      for (const body of [{ errors: ['Refused ' + sent] }, 'Refused ' + sent]) {
        const { client } = verifyClient(status, body, {
          licenseKey: 'FIRSTKEY1,SECONDKEY2'
        });
        for (const call of [
          () => client.verifyDetailed(fod), () => client.redeem(fod, 'sealed')
        ]) {
          const error = await call().then(() => undefined, (e) => e);
          expect(error).toBeInstanceOf(DidClientError);
          expect(error.message).toContain('Refused (hidden)');
          expect(error.message + error.body).not.toMatch(/key[12]/i);
        }
      }
    }
  });

  test.each([
    ['letters', 'Ab1.'.repeat(250)],
    ['characters an expression escapes', '+'.repeat(1000)]
  ])('hides the license key beside a sealed result ' +
    'of %s', async (_, sealed) => {
    const { client } = verifyClient(400,
      { errors: [`Refused ${LICENCE} and ${sealed} end`] },
      { licenseKey: LICENCE });
    const error = await client.redeem(fod, sealed)
      .then(() => undefined, (e) => e);
    expect(error).toBeInstanceOf(DidArgumentError);
    expect(error.message).toBe('Refused (hidden) and (hidden) end');
  });

  test.each(SIMILAR_TEXTS)('hides both beside a similar text, with %s',
    async (_, sealed, almost) => {
      const { client } = verifyClient(400,
        { errors: [`Refused ${LICENCE} and ${sealed} ${almost}`] },
        { licenseKey: LICENCE });
      const error = await client.redeem(fod, sealed)
        .then(() => undefined, (e) => e);
      expect(error.message).toBe(`Refused (hidden) and (hidden) ${almost}`);
    });

  test('hides a sealed result in a list of other strings', async () => {
    const sealed = 'b'.repeat(1000);
    const errors = Array.from({ length: 20 }, (unused, i) => `entry ${i}`);
    const { client } = verifyClient(400,
      { errors: [...errors, LICENCE, sealed] }, { licenseKey: LICENCE });

    const error = await client.redeem(fod, sealed)
      .then(() => undefined, (e) => e);

    expect(error.message)
      .toBe([...errors, '(hidden)', '(hidden)'].join(' '));
  });

  test('what is written in place of the license key stays as it is with a ' +
    'sealed result of the word hidden', async () => {
    const { client } = verifyClient(400, { errors: [`Refused ${LICENCE}.`] },
      { licenseKey: LICENCE });
    const error = await client.redeem(fod, 'hidden')
      .then(() => undefined, (e) => e);
    expect(error.message).toBe('Refused (hidden).');
    expect(JSON.parse(error.body).errors).toEqual(['Refused (hidden).']);
  });

  // The license key's places are found first. A match of another value that
  // overlaps one is left out.
  test('gives the same text for every sealed result that overlaps the key',
    async () => {
      const before = 'Sorry, but this call was refused. The key is ';
      const after = ' for this account, sorry';
      const { client } = verifyClient(400,
        { errors: [before + LICENCE + after] }, { licenseKey: LICENCE });
      const shown = new Set();
      for (const value of overlappingValues(before, LICENCE, after)) {
        const error = await client.redeem(fod, value)
          .then(() => undefined, (e) => e);
        expect(error.message + error.body).not.toMatch(
          new RegExp(LICENCE.slice(1, 5) + '|' + LICENCE.slice(-5, -1), 'i'));
        shown.add(error.message).add(JSON.parse(error.body).errors[0]);
      }
      expect([...shown]).toEqual([before + '(hidden)' + after]);
    });

  test('hides the matches clear of the license key where the sealed result ' +
    'overlaps itself', async () => {
    for (const licenseKey of ['aBcDeFgH12a', 'zBcDeFgH12z']) {
      const { client } = verifyClient(400,
        { errors: [`x aaaa${licenseKey}aaa y`] }, { licenseKey });
      const error = await client.redeem(fod, 'aa')
        .then(() => undefined, (e) => e);
      expect(error.message).toBe('x (hidden)(hidden)(hidden) y');
    }
  });

  test('another status raises DidClientError with the licence key hidden', async () => {
    const masked = '(hidden)';
    const { client } = verifyClient(401, 'Refused ' + LICENCE, {
      licenseKey: LICENCE
    });
    const error = await client.verifyDetailed(fod)
      .then(() => undefined, (e) => e);
    expect(error).toHaveProperty('name', 'DidClientError');
    expect(error.statusCode).toBe(401);
    expect(error.body).toBe('Refused ' + masked);
    expect(error.message).not.toContain(LICENCE);
  });

  test('a malformed identifier is refused before any request', async () => {
    const { client, fetch } = verifyClient(200, { valid: true }, { licenseKey: LICENCE });
    for (const [input, status] of MALFORMED) {
      await expect(client.verifyDetailed(input)).rejects.toMatchObject({
        name: 'DidArgumentError',
        message: expect.stringContaining('(' + status + ')')
      });
    }
    expect(fetch.calls).toHaveLength(0);
  });
});

describe('DidClient redeem', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const RESULT = 'sealed-result-value';
  const TRANSACTION = 'transaction-123';

  /**
   * A client with a licence key whose fetch answers every request with the
   * given response.
   *
   * @param {number} status the HTTP status
   * @param {string|object} body the response body
   * @param {object} [extra] more client options
   * @returns {object} the client and its fake fetch
   */
  function redeemClient (status, body, extra = {}) {
    const fetch = fakeFetch(() => response(status, body));
    const client = new DidClient(Object.assign({
      resourceKey: RESOURCE, licenseKey: LICENCE, endpoint: ENDPOINT, fetch
    }, extra));
    return { client, fetch };
  }

  test('sends a POST form with the current and obsolete names and no key in the URL', async () => {
    const { client, fetch } = redeemClient(200, {
      signature: 'verified',
      context: 'verified',
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 2
    });
    await client.redeem(fod, RESULT, TRANSACTION);
    expect(fetch.calls).toHaveLength(1);
    const call = fetch.calls[0];
    expect(call.url).toBe(ENDPOINT + 'id/redeem');
    expect(call.url).not.toContain(LICENCE);
    expect(call.url).not.toContain(RESOURCE);
    expect(call.url).not.toContain('?');
    expect(call.init.method).toBe('POST');
    expect(call.init.headers['User-Agent']).toBe(USER_AGENT);
    expect(call.init.headers['Content-Type'])
      .toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(call.init.body);
    expect(form.get('51did')).toBe(fod.asBase64Url());
    expect(form.get('sealedResult')).toBe(RESULT);
    expect(form.get('transaction')).toBe(TRANSACTION);
    // The same values under the obsolete names, for a cloud that reads only
    // those.
    expect(form.get('result')).toBe(RESULT);
    expect(form.get('challenge')).toBe(TRANSACTION);
    expect(form.get('license')).toBe(LICENCE);
    expect(form.get('resource')).toBe(RESOURCE);
    expect(Array.from(form.keys()).sort())
      .toEqual(['51did', 'challenge', 'license', 'resource', 'result',
        'sealedResult', 'transaction']);
  });

  test('omits license when no licence key was given', async () => {
    const { client, fetch } = redeemClient(200, { context: 'unreadable' }, {
      licenseKey: undefined
    });
    await client.redeem(fod, RESULT, TRANSACTION);
    const form = new URLSearchParams(fetch.calls[0].init.body);
    expect(form.has('license')).toBe(false);
    expect(Array.from(form.keys()).sort())
      .toEqual(['51did', 'challenge', 'resource', 'result', 'sealedResult',
        'transaction']);
  });

  /**
   * The license field of the form a client built with the options sends.
   *
   * @param {object} options the key options
   * @returns {Promise<string|null>} the field, or null where none is sent
   */
  async function sentLicense (options) {
    const fetch = fakeFetch(() => response(200, { context: 'unreadable' }));
    const client = new DidClient(Object.assign({
      resourceKey: RESOURCE, endpoint: ENDPOINT, fetch
    }, options));
    await client.redeem(fod, RESULT, TRANSACTION);
    return new URLSearchParams(fetch.calls[0].init.body).get('license');
  }

  test('takes the License Key as licenseKey', async () => {
    expect(await sentLicense({ licenseKey: LICENCE })).toBe(LICENCE);
  });

  /**
   * The DeprecationWarnings raised while the function runs, with the module
   * loaded afresh, as the warning is given once in a process.
   *
   * @param {function(object): Promise<void>} run called with a fresh
   * DidClient class
   * @returns {Promise<string[]>} the messages of the warnings
   */
  async function oldNameWarnings (run) {
    let FreshDidClient;
    jest.isolateModules(() => {
      FreshDidClient = require('../index').DidClient;
    });
    const spy = jest.spyOn(process, 'emitWarning').mockImplementation(() => {});
    try {
      await run(FreshDidClient);
      return spy.mock.calls
        .filter((call) => call[1] === 'DeprecationWarning')
        .map((call) => String(call[0]));
    } finally {
      spy.mockRestore();
    }
  }

  test('gives no warning where only licenseKey is given', async () => {
    const warnings = await oldNameWarnings(async (FreshDidClient) => {
      const client = new FreshDidClient({
        resourceKey: RESOURCE, licenseKey: LICENCE
      });
      expect(client.endpoint).toBeDefined();
    });
    expect(warnings).toEqual([]);
  });

  test('still takes the obsolete licenceKey, with one warning naming ' +
    'licenseKey', async () => {
    const warnings = await oldNameWarnings(async (FreshDidClient) => {
      for (let i = 0; i < 2; i++) {
        const fetch = fakeFetch(() => response(200, { context: 'unreadable' }));
        const client = new FreshDidClient({
          resourceKey: RESOURCE, endpoint: ENDPOINT, fetch, licenceKey: LICENCE
        });
        await client.redeem(fod.asBase64(), RESULT, TRANSACTION);
        expect(new URLSearchParams(fetch.calls[0].init.body).get('license'))
          .toBe(LICENCE);
      }
    });
    expect(warnings).toEqual([
      'The licenceKey option of DidClient is obsolete. Use licenseKey.'
    ]);
  });

  test('uses licenseKey where both names are given, with the warning',
    async () => {
      const warnings = await oldNameWarnings(async (FreshDidClient) => {
        const fetch = fakeFetch(() => response(200, { context: 'unreadable' }));
        const client = new FreshDidClient({
          resourceKey: RESOURCE,
          endpoint: ENDPOINT,
          fetch,
          licenseKey: LICENCE,
          licenceKey: 'OTHER'
        });
        await client.redeem(fod.asBase64(), RESULT, TRANSACTION);
        expect(new URLSearchParams(fetch.calls[0].init.body).get('license'))
          .toBe(LICENCE);
      });
      expect(warnings).toHaveLength(1);
    });

  test('the type definitions mark licenceKey deprecated in favor of ' +
    'licenseKey', () => {
    const types = require('fs').readFileSync(
      require('path').join(__dirname, '..', 'types', 'didClient.d.ts'),
      'utf8');
    const options = types.slice(types.indexOf('export type DidClientOptions'));
    const block = options.slice(0, options.indexOf('\n};'));
    expect(block).toMatch(/\n\s*licenseKey\?: string;/);
    const alias = block.match(
      /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*licenceKey\?: string;/);
    expect(alias).not.toBeNull();
    expect(alias[1]).toMatch(/@deprecated[\s\S]*licenseKey/);
  });

  test('a missing transaction is sent empty', async () => {
    const { client, fetch } = redeemClient(200, { context: 'unreadable' });
    await client.redeem(fod.asBase64(), RESULT);
    const form = new URLSearchParams(fetch.calls[0].init.body);
    expect(form.get('transaction')).toBe('');
    expect(form.get('challenge')).toBe('');
    expect(form.get('51did')).toBe(fod.asBase64());
  });

  test('an over-long encoded value is refused before transport', async () => {
    const { client, fetch } = redeemClient(200, { context: 'unreadable' });
    await expect(client.redeem(OVER_LONG, RESULT, TRANSACTION))
      .rejects.toBeInstanceOf(DidArgumentError);
    expect(fetch.calls).toHaveLength(0);
  });

  test('redeemed with factors (mismatch)', async () => {
    const body = {
      signature: 'verified',
      context: 'mismatch',
      factors: {
        transport: 'verified',
        device: 'mismatch',
        browserip: 'verified',
        connectionip: 'mismatch',
        asn: 'verified',
        platformname: 'verified',
        platformversion: 'mismatch',
        browsername: 'verified',
        browserversion: 'notrecorded'
      },
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 2
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result).toBeInstanceOf(RedeemResult);
    expect(result.statusCode).toBe(200);
    expect(result.context).toBe(ContextResult.MISMATCH);
    expect(result.contextRaw).toBe('mismatch');
    expect(result.signature).toBe(SignatureResult.VERIFIED);
    expect(result.factors).toEqual(body.factors);
    expect(Object.isFrozen(result.factors)).toBe(true);
    expect(result.verifiedAt).toEqual(new Date('2026-08-07T09:15:32Z'));
    expect(result.secondsSinceVerified).toBe(2);
    expect(result.raw).toBe(JSON.stringify(body));
    expect(result.toJSON()).toEqual(body);
  });

  test('the four platform and browser factors are read into their names',
    async () => {
      const body = {
        signature: 'verified',
        context: 'mismatch',
        factors: {
          transport: 'verified',
          device: 'verified',
          browserip: 'verified',
          connectionip: 'verified',
          asn: 'verified',
          platformname: 'verified',
          platformversion: 'mismatch',
          browsername: 'mismatch',
          browserversion: 'misconfigured'
        }
      };
      const { client } = redeemClient(200, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.factors).toEqual(body.factors);
      expect(result.factors[Factor.PLATFORM_NAME])
        .toBe(FactorResult.VERIFIED);
      expect(result.factors[Factor.PLATFORM_VERSION])
        .toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.BROWSER_NAME])
        .toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.BROWSER_VERSION])
        .toBe(FactorResult.MISCONFIGURED);
    });

  test('a factor the creator did not record is its own outcome',
    async () => {
      const body = {
        signature: 'verified',
        context: 'mismatch',
        factors: {
          transport: 'notrecorded',
          device: 'verified',
          browserip: 'mismatch',
          connectionip: 'verified',
          asn: 'misconfigured',
          platformname: 'verified',
          platformversion: 'notrecorded',
          browsername: 'verified',
          browserversion: 'verified'
        }
      };
      const { client } = redeemClient(200, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.factors[Factor.TRANSPORT])
        .toBe(FactorResult.NOT_RECORDED);
      expect(result.factors[Factor.PLATFORM_VERSION])
        .toBe(FactorResult.NOT_RECORDED);
      expect(result.factors[Factor.BROWSER_IP]).toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.ASN]).toBe(FactorResult.MISCONFIGURED);
      expect(result.factors[Factor.DEVICE]).toBe(FactorResult.VERIFIED);
      expect(result.factors[Factor.TRANSPORT])
        .not.toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.TRANSPORT])
        .not.toBe(FactorResult.MISCONFIGURED);
      expect(result.toJSON().factors).toEqual(body.factors);
    });

  test('a factor word the package does not know is a mismatch',
    async () => {
      const body = {
        signature: 'verified',
        context: 'mismatch',
        factors: {
          transport: 'verified',
          device: 'somethingnew',
          browserip: 'VERIFIED',
          connectionip: '',
          asn: 7,
          platformname: { value: 'verified' },
          platformversion: 'notrecorded',
          browsername: 'misconfigured',
          browserversion: 'futureword'
        }
      };
      const { client } = redeemClient(200, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.factors[Factor.TRANSPORT]).toBe(FactorResult.VERIFIED);
      expect(result.factors[Factor.DEVICE]).toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.BROWSER_IP]).toBe(FactorResult.VERIFIED);
      expect(result.factors[Factor.CONNECTION_IP])
        .toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.ASN]).toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.PLATFORM_NAME])
        .toBe(FactorResult.MISMATCH);
      expect(result.factors[Factor.PLATFORM_VERSION])
        .toBe(FactorResult.NOT_RECORDED);
      expect(result.factors[Factor.BROWSER_NAME])
        .toBe(FactorResult.MISCONFIGURED);
      expect(result.factors[Factor.BROWSER_VERSION])
        .toBe(FactorResult.MISMATCH);
      expect(Object.isFrozen(result.factors)).toBe(true);
    });

  test('a factor name the package does not list is kept, and an unknown ' +
    'word for it is a mismatch', async () => {
    const body = {
      signature: 'verified',
      context: 'mismatch',
      factors: { newfactor: 'newword', device: 'verified' }
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.factors.newfactor).toBe(FactorResult.MISMATCH);
    expect(result.factors.device).toBe(FactorResult.VERIFIED);
  });

  // The specification says the comparison ignores case, as .NET does.
  test('a factor word in another case is read as that word', async () => {
    const body = {
      signature: 'verified',
      context: 'mismatch',
      factors: {
        transport: 'Verified',
        device: 'MISMATCH',
        browserip: 'MisConfigured',
        connectionip: 'NotRecorded'
      }
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.factors).toEqual({
      transport: FactorResult.VERIFIED,
      device: FactorResult.MISMATCH,
      browserip: FactorResult.MISCONFIGURED,
      connectionip: FactorResult.NOT_RECORDED
    });
  });

  // An unexpected value must never read as one that could not be compared,
  // so null is a mismatch, as in .NET and Java.
  test('a null factor is a mismatch', async () => {
    const body = {
      signature: 'verified',
      context: 'mismatch',
      factors: { device: null, transport: 'verified' }
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.factors.device).toBe(FactorResult.MISMATCH);
    expect(result.factors.transport).toBe(FactorResult.VERIFIED);
  });

  test('the factor words as sent are in the raw body', async () => {
    const body = {
      signature: 'verified',
      context: 'mismatch',
      factors: { device: 'somethingnew', transport: 'verified' }
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(JSON.parse(result.raw).factors).toEqual(body.factors);
    expect(result).not.toHaveProperty('factorsRaw');
  });

  test('the factor outcomes are the words the cloud writes', () => {
    expect(Object.isFrozen(FactorResult)).toBe(true);
    expect(Object.keys(FactorResult)).toEqual([
      'VERIFIED', 'MISMATCH', 'MISCONFIGURED', 'NOT_RECORDED'
    ]);
    expect(Object.values(FactorResult)).toEqual([
      'verified', 'mismatch', 'misconfigured', 'notrecorded'
    ]);
  });

  test('a factor value this package does not list is a mismatch',
    async () => {
      const body = {
        context: 'mismatch',
        factors: { transport: 'somethingnewer' }
      };
      const { client } = redeemClient(200, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.factors.transport).toBe(FactorResult.MISMATCH);
      expect(result.toJSON().factors).toEqual({ transport: 'mismatch' });
    });

  test('the factor names are the nine the cloud lists, in its order', () => {
    expect(Object.isFrozen(Factor)).toBe(true);
    expect(Object.keys(Factor)).toEqual([
      'TRANSPORT', 'DEVICE', 'BROWSER_IP', 'CONNECTION_IP', 'ASN',
      'PLATFORM_NAME', 'PLATFORM_VERSION', 'BROWSER_NAME', 'BROWSER_VERSION'
    ]);
    expect(Object.values(Factor)).toEqual([
      'transport', 'device', 'browserip', 'connectionip', 'asn',
      'platformname', 'platformversion', 'browsername', 'browserversion'
    ]);
  });

  test('an old browser factor populates none of the four, and is kept',
    async () => {
      const body = {
        signature: 'verified',
        context: 'mismatch',
        factors: {
          transport: 'verified',
          device: 'verified',
          browserip: 'verified',
          connectionip: 'verified',
          asn: 'verified',
          browser: 'mismatch'
        }
      };
      const { client } = redeemClient(200, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.factors).toBeDefined();
      for (const name of [Factor.PLATFORM_NAME, Factor.PLATFORM_VERSION,
        Factor.BROWSER_NAME, Factor.BROWSER_VERSION]) {
        expect(name in result.factors).toBe(false);
      }
      // Every name passes through as the cloud sent it, as in every other
      // 51Did package.
      expect(result.factors.browser).toBe('mismatch');
      expect(result.factors).toEqual(body.factors);
      expect(result.toJSON().factors).toEqual(body.factors);
    });

  test('a factor name this package does not list is passed through',
    async () => {
      const body = {
        context: 'mismatch',
        factors: { transport: 'verified', laterfactor: 'mismatch' }
      };
      const { client } = redeemClient(200, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.factors).toEqual(body.factors);
      expect(Object.isFrozen(result.factors)).toBe(true);
    });

  test('redeemed without factors (verified)', async () => {
    const body = {
      signature: 'verified',
      context: 'verified',
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 0
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.context).toBe(ContextResult.VERIFIED);
    expect(result.signature).toBe(SignatureResult.VERIFIED);
    expect(result.factors).toBeUndefined();
    expect(result.secondsSinceVerified).toBe(0);
    expect(result.toJSON()).toEqual(body);
  });

  test('redeemed with an invalid signature', async () => {
    const { client } = redeemClient(200, {
      signature: 'invalid',
      context: 'verified',
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 1
    });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.signature).toBe(SignatureResult.INVALID);
  });

  test('expired', async () => {
    const body = {
      context: 'expired',
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 14
    };
    const { client } = redeemClient(200, body);
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.context).toBe(ContextResult.EXPIRED);
    expect(result.signature).toBe(SignatureResult.UNKNOWN);
    expect(result.verifiedAt).toEqual(new Date('2026-08-07T09:15:32Z'));
    expect(result.secondsSinceVerified).toBe(14);
    expect(result.toJSON()).toEqual(body);
  });

  test('replayed', async () => {
    const { client } = redeemClient(200, { context: 'replayed' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.context).toBe(ContextResult.REPLAYED);
    expect(result.verifiedAt).toBeUndefined();
    expect(result.secondsSinceVerified).toBeUndefined();
    expect(result.toJSON()).toEqual({ context: 'replayed' });
  });

  test('unreadable', async () => {
    const { client } = redeemClient(200, { context: 'unreadable' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.context).toBe(ContextResult.UNREADABLE);
    expect(result.signature).toBe(SignatureResult.UNKNOWN);
  });

  test('nocontext and notcheckable', async () => {
    for (const context of ['nocontext', 'notcheckable']) {
      const { client } = redeemClient(200, {
        signature: 'verified',
        context,
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 1
      });
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.context).toBe(context);
    }
  });

  test('503 unconfirmed is a result the caller may retry', async () => {
    const { client } = redeemClient(503, { context: 'unconfirmed' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.statusCode).toBe(503);
    expect(result.context).toBe(ContextResult.UNCONFIRMED);
  });

  test('503 is unconfirmed whatever its body says', async () => {
    for (const body of [
      {
        signature: 'verified',
        context: 'verified',
        status: 'success',
        humanConfidence: 'High',
        humanConfidenceNullReason: 'not licensed',
        factors: { transport: 'verified' },
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 2
      },
      { context: 'verified' },
      { status: 'replayed', context: 'replayed' },
      {},
      '',
      'Service Unavailable',
      '[]'
    ]) {
      const { client } = redeemClient(503, body);
      const result = await client.redeem(fod, RESULT, TRANSACTION);
      expect(result.statusCode).toBe(503);
      expect(result.status).toBe(RedeemStatus.UNCONFIRMED);
      expect(result.context).toBe(ContextResult.UNCONFIRMED);
      expect(result.contextRaw).toBe('unconfirmed');
      expect(result.signature).toBe(SignatureResult.UNKNOWN);
      expect(result.humanConfidence).toBeUndefined();
      expect(result.humanConfidenceRaw).toBeUndefined();
      expect(result.humanConfidenceNullReason).toBeUndefined();
      expect(result.factors).toBeUndefined();
      expect(result.verifiedAt).toBeUndefined();
      expect(result.secondsSinceVerified).toBeUndefined();
      expect(result.raw).toBe(
        typeof body === 'string' ? body : JSON.stringify(body));
    }
  });

  test('503 reads no context from its body', async () => {
    const { client } = redeemClient(503, { context: 'verified' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.contextRaw).toBe('unconfirmed');
    expect(result.raw).toBe('{"context":"verified"}');
    expect(result.toJSON()).toEqual({ context: 'unconfirmed' });
  });

  test('an unknown context string fails closed and keeps the raw value', async () => {
    const { client } = redeemClient(200, { context: 'splendid', signature: 'verified' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.context).toBe(ContextResult.UNREADABLE);
    expect(result.contextRaw).toBe('splendid');
    expect(result.toJSON().context).toBe('unreadable');
  });

  test('an unknown status word fails closed and keeps the word as sent', async () => {
    const { client } = redeemClient(200, { status: 'splendid', context: 'verified' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.status).toBe(RedeemStatus.UNREADABLE);
    expect(result.statusRaw).toBe('splendid');
  });

  test('a 503 is unconfirmed and keeps the status word as sent', async () => {
    const { client } = redeemClient(503, { status: 'busy' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.status).toBe(RedeemStatus.UNCONFIRMED);
    expect(result.statusRaw).toBe('busy');
  });

  test('an answer with no status has no status word', async () => {
    const { client } = redeemClient(200, { context: 'verified' });
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.statusRaw).toBeUndefined();
  });

  test('a missing context fails closed', async () => {
    const { client } = redeemClient(200, {});
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.context).toBe(ContextResult.UNREADABLE);
    expect(result.contextRaw).toBe('');
  });

  test('400 errors raises DidArgumentError with the cloud message', async () => {
    // A value that reads as a 51Did here can still be refused by the cloud,
    // which then answers with its own message and is relayed as given.
    const { client } = redeemClient(400, {
      errors: ['Value for 51did is not a valid Base64-encoded 51Did: \'x\'.']
    });
    await expect(client.redeem(fod, RESULT, TRANSACTION)).rejects.toMatchObject({
      name: 'DidArgumentError',
      statusCode: 400,
      message: 'Value for 51did is not a valid Base64-encoded 51Did: \'x\'.'
    });
  });

  test('a malformed identifier is refused with the reader status before any request', async () => {
    const { client, fetch } = redeemClient(200, { context: 'verified' });
    for (const [input, status] of MALFORMED) {
      await expect(client.redeem(input, RESULT, TRANSACTION))
        .rejects.toMatchObject({
          name: 'DidArgumentError',
          statusCode: undefined,
          message: expect.stringContaining('(' + status + ')')
        });
    }
    expect(fetch.calls).toHaveLength(0);
  });

  test('404 raises DidNotSupportedError', async () => {
    const { client } = redeemClient(404, 'Not found');
    const rejection = expect(client.redeem(fod, RESULT, TRANSACTION)).rejects;
    await rejection.toBeInstanceOf(DidNotSupportedError);
    await expect(client.redeem(fod, RESULT, TRANSACTION)).rejects.toMatchObject({
      statusCode: 404, body: 'Not found'
    });
  });

  test('another status raises DidClientError', async () => {
    const { client } = redeemClient(500, 'boom');
    await expect(client.redeem(fod, RESULT, TRANSACTION)).rejects.toMatchObject({
      name: 'DidClientError', statusCode: 500, body: 'boom'
    });
  });

  test('a 200 that is not a JSON object is unreadable, not an error', async () => {
    const { client } = redeemClient(200, 'not json');
    const result = await client.redeem(fod, RESULT, TRANSACTION);
    expect(result.statusCode).toBe(200);
    expect(result.raw).toBe('not json');
    expect(result.status).toBe(RedeemStatus.UNREADABLE);
    expect(result.context).toBe(ContextResult.UNREADABLE);
    expect(result.signature).toBe(SignatureResult.UNKNOWN);
  });

  test('a transport failure propagates', async () => {
    const fetch = fakeFetch(() => { throw new TypeError('fetch failed'); });
    const client = new DidClient({ resourceKey: RESOURCE, endpoint: ENDPOINT, fetch });
    await expect(client.redeem(fod, RESULT, TRANSACTION)).rejects.toThrow('fetch failed');
  });

  // The cloud refuses a licence key with an error that names it. No part of
  // the key may reach an error's message or body.
  test.each([
    [401, '{ "status":"401", "errors": ["Invalid license key(s) supplied: ' +
      '\\u0027' + LICENCE + '\\u0027"] }', 'DidClientError'],
    [400, { errors: ['Invalid license key(s) supplied: \'' + LICENCE + '\''] },
      'DidArgumentError'],
    [404, 'Nothing here for ' + LICENCE, 'DidNotSupportedError']
  ])('a licence key named in a %s answer is hidden', async (status, body, name) => {
    const masked = '(hidden)';
    const { client } = redeemClient(status, body);
    const error = await client.redeem(fod, RESULT, TRANSACTION)
      .then(() => undefined, (e) => e);
    expect(error).toHaveProperty('name', name);
    expect(error.message).toContain(masked);
    expect(error.body).toContain(masked);
    expect(require('util').inspect(error, { showHidden: true }))
      .not.toContain(LICENCE);
  });
});

// The redeem endpoint now adds `status` to every answer, the Human
// Confidence Value (or the reason it is not there) on success, and
// `obsolete` where a call used an old name. These are recorded answers in
// the cloud's field order, beside today's answer for the same outcome.
describe('DidClient redeem with the status and Human Confidence fields', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const NULL_REASON = 'humanConfidence is a paid feature. You need a ' +
    'License Key valid for Human Confidence, presented on this call, to ' +
    'retrieve it. Visit https://51degrees.com/pricing for details';
  const NOT_RETURNED = 'No value: the remote server returned no Human ' +
    'Confidence Value. Check that the cloud endpoint supports Human ' +
    'Confidence.';
  const OBSOLETE = [
    'result is obsolete. Use sealedResult.',
    'challenge is obsolete. Use transaction.'
  ];
  const FACTORS = {
    transport: 'verified',
    device: 'mismatch',
    browserip: 'verified',
    connectionip: 'verified',
    asn: 'verified',
    platformname: 'verified',
    platformversion: 'notrecorded',
    browsername: 'verified',
    browserversion: 'verified'
  };

  // Each outcome as today's cloud answers it, the same answer from the
  // updated cloud, and the status it carries.
  const OUTCOMES = [
    {
      name: 'verified',
      httpStatus: 200,
      today: {
        signature: 'verified',
        context: 'verified',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 2
      },
      updated: {
        signature: 'verified',
        context: 'verified',
        humanConfidence: 'High',
        status: 'success',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 2
      },
      status: 'success'
    },
    {
      name: 'mismatch',
      httpStatus: 200,
      today: {
        signature: 'verified',
        context: 'mismatch',
        factors: FACTORS,
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 3
      },
      updated: {
        signature: 'verified',
        context: 'mismatch',
        factors: FACTORS,
        humanConfidenceNullReason: NULL_REASON,
        status: 'success',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 3
      },
      status: 'success'
    },
    {
      name: 'nocontext',
      httpStatus: 200,
      today: {
        signature: 'invalid',
        context: 'nocontext',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 1
      },
      updated: {
        signature: 'invalid',
        context: 'nocontext',
        humanConfidence: 'Absent',
        status: 'success',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 1
      },
      status: 'success'
    },
    {
      name: 'expired',
      httpStatus: 200,
      today: {
        context: 'expired',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 14
      },
      updated: {
        context: 'expired',
        status: 'expired',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 14
      },
      status: 'expired'
    },
    {
      name: 'replayed',
      httpStatus: 200,
      today: { context: 'replayed' },
      updated: { context: 'replayed', status: 'replayed' },
      status: 'replayed'
    },
    {
      name: 'unreadable',
      httpStatus: 200,
      today: { context: 'unreadable' },
      updated: { context: 'unreadable', status: 'unreadable' },
      status: 'unreadable'
    },
    {
      name: 'unconfirmed',
      httpStatus: 503,
      today: { context: 'unconfirmed' },
      updated: { context: 'unconfirmed', status: 'unconfirmed' },
      status: 'unconfirmed'
    }
  ];

  /**
   * The members a caller read before `status` and the Human Confidence
   * fields were added.
   *
   * @param {RedeemResult} result the result
   * @returns {object} those members
   */
  function todaysMembers (result) {
    return {
      statusCode: result.statusCode,
      context: result.context,
      contextRaw: result.contextRaw,
      signature: result.signature,
      factors: result.factors,
      verifiedAt: result.verifiedAt,
      secondsSinceVerified: result.secondsSinceVerified,
      json: result.toJSON()
    };
  }

  test.each(OUTCOMES.map((outcome) => [outcome.name, outcome]))(
    'the %s answer with the new fields reads as today\'s does',
    async (name, outcome) => {
      for (const body of [
        outcome.updated,
        Object.assign({}, outcome.updated, { sealedResult: 'x' }),
        Object.assign({}, outcome.updated, { obsolete: OBSOLETE })
      ]) {
        const before = RedeemResult.fromResponse(
          outcome.httpStatus, JSON.stringify(outcome.today));
        const after = RedeemResult.fromResponse(
          outcome.httpStatus, JSON.stringify(body));
        expect(todaysMembers(after)).toEqual(todaysMembers(before));
        expect(after.status).toBe(outcome.status);
      }
    });

  test.each(OUTCOMES.map((outcome) => [outcome.name, outcome]))(
    'today\'s %s answer, with no status, has the status read from context',
    async (name, outcome) => {
      const result = RedeemResult.fromResponse(
        outcome.httpStatus, JSON.stringify(outcome.today));
      expect(result.status).toBe(outcome.status);
      expect(result.humanConfidence).toBeUndefined();
      // A success is where a Value is expected, so its absence is said.
      expect(result.humanConfidenceNullReason).toBe(
        outcome.status === RedeemStatus.SUCCESS ? NOT_RETURNED : undefined);
    });

  test('a success with neither field gives no Value and says so', () => {
    const result = RedeemResult.fromResponse(200, JSON.stringify({
      status: 'success', signature: 'verified', context: 'verified'
    }));
    expect(result.humanConfidence).toBeUndefined();
    expect(result.humanConfidenceRaw).toBeUndefined();
    expect(result.humanConfidenceNullReason).toBe(NOT_RETURNED);
    expect(result.toJSON()).toEqual({ signature: 'verified', context: 'verified' });
  });

  test('a status other than success with neither field gives no message', () => {
    for (const status of ['expired', 'replayed', 'unreadable']) {
      const result = RedeemResult.fromResponse(200,
        JSON.stringify({ status, context: status }));
      expect(result.humanConfidenceNullReason).toBeUndefined();
    }
  });

  test('the status words are the cloud\'s five', () => {
    expect(Object.isFrozen(RedeemStatus)).toBe(true);
    expect(Object.keys(RedeemStatus)).toEqual([
      'SUCCESS', 'EXPIRED', 'REPLAYED', 'UNCONFIRMED', 'UNREADABLE'
    ]);
    expect(Object.values(RedeemStatus)).toEqual([
      'success', 'expired', 'replayed', 'unconfirmed', 'unreadable'
    ]);
  });

  test('the Human Confidence Values are the cloud\'s four', () => {
    expect(Object.isFrozen(HumanConfidence)).toBe(true);
    expect(Object.keys(HumanConfidence)).toEqual([
      'HIGH', 'MEDIUM', 'LOW', 'ABSENT'
    ]);
    expect(Object.values(HumanConfidence)).toEqual([
      'High', 'Medium', 'Low', 'Absent'
    ]);
  });

  test('a redeemed answer gives the Value', async () => {
    const fetch = fakeFetch(() => response(200, OUTCOMES[0].updated));
    const client = new DidClient({
      resourceKey: RESOURCE, licenseKey: LICENCE, endpoint: ENDPOINT, fetch
    });
    const result = await client.redeem(fod, 'sealed', 'transaction');
    expect(result.status).toBe(RedeemStatus.SUCCESS);
    expect(result.context).toBe('verified');
    expect(result.humanConfidence).toBe(HumanConfidence.HIGH);
    expect(result.humanConfidenceNullReason).toBeUndefined();
  });

  test('every Value is read, ignoring case, and an unknown one is Absent', () => {
    for (const [word, value, raw] of [
      ['High', HumanConfidence.HIGH, 'High'],
      ['Medium', HumanConfidence.MEDIUM, 'Medium'],
      ['Low', HumanConfidence.LOW, 'Low'],
      ['Absent', HumanConfidence.ABSENT, 'Absent'],
      ['low', HumanConfidence.LOW, 'low'],
      ['HIGH', HumanConfidence.HIGH, 'HIGH'],
      ['Splendid', HumanConfidence.ABSENT, 'Splendid'],
      ['', HumanConfidence.ABSENT, ''],
      [7, HumanConfidence.ABSENT, undefined],
      [{}, HumanConfidence.ABSENT, undefined],
      [null, undefined, undefined]
    ]) {
      const result = RedeemResult.fromResponse(200, JSON.stringify({
        signature: 'verified',
        context: 'verified',
        humanConfidence: word,
        status: 'success'
      }));
      expect(result.humanConfidence).toBe(value);
      expect(result.humanConfidenceRaw).toBe(raw);
    }
  });

  test('an answer without humanConfidence leaves the Value out', () => {
    for (const body of [
      { signature: 'verified', context: 'verified', status: 'success' },
      OUTCOMES[0].today
    ]) {
      const result = RedeemResult.fromResponse(200, JSON.stringify(body));
      expect(result.humanConfidence).toBeUndefined();
      expect(result.humanConfidenceRaw).toBeUndefined();
    }
    const withReason = RedeemResult.fromResponse(
      200, JSON.stringify(OUTCOMES[1].updated));
    expect(withReason.humanConfidence).toBeUndefined();
    expect(withReason.humanConfidenceRaw).toBeUndefined();
    expect(withReason.humanConfidenceNullReason).toBe(NULL_REASON);
  });

  test('redeem reads an unknown Value as Absent and keeps the word', async () => {
    const fetch = fakeFetch(() => response(200, {
      signature: 'verified',
      context: 'verified',
      status: 'success',
      humanConfidence: 'Splendid'
    }));
    const client = new DidClient({
      resourceKey: RESOURCE, licenseKey: LICENCE, endpoint: ENDPOINT, fetch
    });
    const result = await client.redeem(fod, 'sealed', 'transaction');
    expect(result.humanConfidence).toBe(HumanConfidence.ABSENT);
    expect(result.humanConfidenceRaw).toBe('Splendid');
  });

  test('the reason the Value is not present is read as sent', () => {
    const result = RedeemResult.fromResponse(
      200, JSON.stringify(OUTCOMES[1].updated));
    expect(result.humanConfidence).toBeUndefined();
    expect(result.humanConfidenceNullReason).toBe(NULL_REASON);
  });

  test('a status this package does not know fails closed', () => {
    for (const word of ['splendid', 'SUCCESS', '', 7, true, {}]) {
      const result = RedeemResult.fromResponse(200, JSON.stringify({
        signature: 'verified', context: 'verified', status: word
      }));
      expect(result.status).toBe(RedeemStatus.UNREADABLE);
      expect(result.context).toBe('verified');
    }
  });

  test('with no status, an unknown or missing context is unreadable', () => {
    expect(RedeemResult.fromResponse(200, '{"context":"splendid"}').status)
      .toBe(RedeemStatus.UNREADABLE);
    expect(RedeemResult.fromResponse(200, '{}').status)
      .toBe(RedeemStatus.UNREADABLE);
  });

  test('every verdict the check reaches is success when no status is sent', () => {
    for (const context of ['verified', 'mismatch', 'nocontext',
      'misconfigured', 'invaliddate']) {
      expect(RedeemResult.fromResponse(200, JSON.stringify({ context })).status)
        .toBe(RedeemStatus.SUCCESS);
    }
  });

  test('with no status, notcheckable is unreadable and stays the context', () => {
    const result = RedeemResult.fromResponse(200,
      JSON.stringify({ signature: 'verified', context: 'notcheckable' }));
    expect(result.status).toBe(RedeemStatus.UNREADABLE);
    expect(result.context).toBe(ContextResult.NOT_CHECKABLE);
  });

  test('with no status, each reason is its own status', () => {
    for (const context of ['expired', 'replayed', 'unreadable', 'unconfirmed']) {
      expect(RedeemResult.fromResponse(200, JSON.stringify({ context })).status)
        .toBe(context);
    }
  });
});

// The four reasons a sealed result was not redeemed are obsolete members of
// ContextResult. They keep their values, because the cloud still writes them
// to context. Their docs mark them deprecated, and reading them gives no
// warning, so a test run that throws on a deprecation still passes.
describe('ContextResult obsolete members', () => {
  const OBSOLETE = [
    ['EXPIRED', 'expired'],
    ['REPLAYED', 'replayed'],
    ['UNREADABLE', 'unreadable'],
    ['UNCONFIRMED', 'unconfirmed']
  ];

  /**
   * Loads a fresh copy of the package, so no warning has been given yet,
   * and runs the function with process.emitWarning recorded.
   *
   * @param {function(object, jest.SpyInstance): void} fn given the package
   * and the spy
   */
  function freshPackage (fn) {
    const spy = jest.spyOn(process, 'emitWarning').mockImplementation(() => {});
    try {
      jest.isolateModules(() => {
        fn(require('../index'), spy);
      });
    } finally {
      spy.mockRestore();
    }
  }

  test.each(OBSOLETE)('%s keeps its value as a plain member and gives no warning', (name, word) => {
    freshPackage((did, spy) => {
      const member = Object.getOwnPropertyDescriptor(did.ContextResult, name);
      expect(member.value).toBe(word);
      expect(member.get).toBeUndefined();
      expect(did.ContextResult[name]).toBe(did.RedeemStatus[name]);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  test('the other members and reading an answer give no warning', () => {
    freshPackage((did, spy) => {
      expect(did.ContextResult.VERIFIED).toBe('verified');
      expect(did.ContextResult.MISMATCH).toBe('mismatch');
      expect(did.ContextResult.NO_CONTEXT).toBe('nocontext');
      expect(did.ContextResult.NOT_CHECKABLE).toBe('notcheckable');
      expect(did.ContextResult.MISCONFIGURED).toBe('misconfigured');
      expect(did.ContextResult.INVALID_DATE).toBe('invaliddate');
      for (const [, word] of OBSOLETE) {
        const result = did.RedeemResult.fromResponse(
          200, JSON.stringify({ context: word, status: word }));
        expect(result.context).toBe(word);
        expect(result.status).toBe(word);
      }
      expect(did.RedeemResult.fromResponse(200, '{"context":"x"}').context)
        .toBe('unreadable');
      expect(spy).not.toHaveBeenCalled();
    });
  });

  test('the object is still frozen and lists every member', () => {
    freshPackage((did) => {
      expect(Object.isFrozen(did.ContextResult)).toBe(true);
      expect(Object.keys(did.ContextResult)).toEqual([
        'VERIFIED', 'MISMATCH', 'NO_CONTEXT', 'NOT_CHECKABLE',
        'MISCONFIGURED', 'INVALID_DATE', 'EXPIRED', 'REPLAYED', 'UNREADABLE',
        'UNCONFIRMED'
      ]);
    });
  });
});

describe('RedeemResult.fromResponse', () => {
  test('builds from a body', () => {
    const result = RedeemResult.fromResponse(200, '{"context":"verified"}');
    expect(result.context).toBe(ContextResult.VERIFIED);
  });

  // A 200 whose body is not a JSON object, or holds neither status nor
  // context, gives Unreadable for the Redemption and Context outcomes and
  // Unknown for the Signature outcome, and throws nothing.
  test.each([
    ['not JSON', 'x'],
    ['empty', ''],
    ['a JSON array', '[]'],
    ['a JSON string', '"verified"'],
    ['JSON null', 'null'],
    ['an object with neither member', '{}'],
    ['a signature with neither member', '{"signature":"verified"}'],
    ['an invalid signature with neither member',
      '{"signature":"invalid","humanConfidence":"High"}'],
    ['both members null', '{"status":null,"context":null,"signature":"verified"}']
  ])('a 200 that is %s is unreadable', (name, body) => {
    const result = RedeemResult.fromResponse(200, body);
    expect(result.status).toBe(RedeemStatus.UNREADABLE);
    expect(result.context).toBe(ContextResult.UNREADABLE);
    expect(result.signature).toBe(SignatureResult.UNKNOWN);
    expect(result.raw).toBe(body);
    expect(result.statusCode).toBe(200);
  });

  test('toJSON writes verifiedAt to the second', () => {
    const result = RedeemResult.fromResponse(200, JSON.stringify({
      context: 'verified',
      signature: 'verified',
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 3
    }));
    expect(result.toJSON().verifiedAt).toBe('2026-08-07T09:15:32Z');
    expect(JSON.parse(JSON.stringify(result))).toEqual(result.toJSON());
  });
});

// A stand-in cloud that repeats the licence key, the sealed result and the
// transaction it was sent back in an error answer. No part of any of them
// is in the error the client raises, its body included, or in anything
// written to the console or given as a warning, as the specification asks
// of every message:
// https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#what-a-package-never-exposes
describe('DidClient errors hold no licence key, sealed result or transaction', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const LICENCE_KEY = 'LK7q9ZxW2mVb4Rt8';
  // With the two characters a .NET JSON writer escapes by default, so a
  // body can hold the value in a form other than its own.
  const SEALED = 'Sx3+Jd/Wq8Np5Lk=';
  const TRANSACTION_VALUE = 'Tz6Hc1Ye0Gu9Fo2P';
  const STATUSES = [400, 401, 404, 500];
  const SHAPES = ['errors', 'escaped', 'other json', 'text'];

  /**
   * The licence key, sealed result and transaction a request carried, in
   * that order, leaving out any it did not carry.
   *
   * @param {object} init the request options
   * @returns {string[]} the values sent
   */
  function sent (init) {
    const form = new URLSearchParams(init.body || '');
    return [form.get('license'), form.get('sealedResult'),
      form.get('transaction')].filter((value) => value);
  }

  /**
   * A client whose fetch answers with the status and a body of the given
   * shape that repeats every value the request sent.
   *
   * @param {number} status the HTTP status
   * @param {string} shape one of SHAPES
   * @returns {object} the client and its fake fetch
   */
  function echoClient (status, shape) {
    const fetch = fakeFetch((url, init) => {
      const values = sent(init);
      let body;
      if (shape === 'errors') {
        body = JSON.stringify({
          errors: values.map((value) =>
            'Invalid license key(s) supplied: \'' + value + '\'')
        });
      } else if (shape === 'escaped') {
        body = JSON.stringify({ errors: values })
          .split('+').join('\\u002B').split('/').join('\\u002F');
      } else if (shape === 'other json') {
        body = JSON.stringify({ message: values.join(' '), values });
      } else {
        body = 'Refused ' + values.join(' ');
      }
      return response(status, body);
    });
    const client = new DidClient({
      resourceKey: RESOURCE, licenseKey: LICENCE_KEY, endpoint: ENDPOINT, fetch
    });
    return { client, fetch };
  }

  /**
   * Runs the call, which must fail, and gathers every text a caller or a
   * log could see: the error in each form it prints in, its body, and
   * anything written to the console or given as a warning meanwhile.
   *
   * @param {function(): Promise} call the call to make
   * @returns {Promise<object>} the error and the texts
   */
  async function raised (call) {
    const written = [];
    const spies = ['log', 'info', 'warn', 'error', 'debug', 'trace']
      .map((name) => jest.spyOn(console, name)
        .mockImplementation((...args) => written.push(args.join(' '))));
    spies.push(jest.spyOn(process, 'emitWarning')
      .mockImplementation((...args) => written.push(args.join(' '))));
    let error;
    try {
      error = await call().then(() => undefined, (e) => e);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    const util = require('util');
    const texts = [
      String(error), error.message, error.stack, String(error.body),
      util.inspect(error, { showHidden: true, depth: null }),
      ...written
    ];
    return { error, texts };
  }

  /**
   * Fails where any run of four characters of a value, the last four
   * included, is in any of the texts.
   *
   * @param {string[]} texts the texts to search
   * @param {string[]} values the values that must not appear
   */
  function expectNoPart (texts, values) {
    for (const value of values) {
      for (let start = 0; start + 4 <= value.length; start++) {
        const part = value.slice(start, start + 4);
        for (const text of texts) {
          expect(text).not.toContain(part);
        }
      }
    }
  }

  test.each(STATUSES.flatMap((status) =>
    SHAPES.map((shape) => [status, shape])))(
    'redeem answered %s with a %s body', async (status, shape) => {
      const { client, fetch } = echoClient(status, shape);
      const { error, texts } = await raised(
        () => client.redeem(fod, SEALED, TRANSACTION_VALUE));
      expect(sent(fetch.calls[0].init))
        .toEqual([LICENCE_KEY, SEALED, TRANSACTION_VALUE]);
      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBe(status);
      expectNoPart(texts, [LICENCE_KEY, SEALED, TRANSACTION_VALUE]);
    });

  test.each(STATUSES.flatMap((status) =>
    SHAPES.map((shape) => [status, shape])))(
    'verifyDetailed answered %s with a %s body', async (status, shape) => {
      const { client, fetch } = echoClient(status, shape);
      const { error, texts } = await raised(() => client.verifyDetailed(fod));
      expect(sent(fetch.calls[0].init)).toEqual([LICENCE_KEY]);
      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBe(status);
      expectNoPart(texts, [LICENCE_KEY]);
    });

  test('a message without the values is kept as the cloud wrote it', async () => {
    const body = '{"errors":["\'zzz\' is not a valid Base64-encoded 51Did."]}';
    const fetch = fakeFetch(() => response(400, body));
    const client = new DidClient({
      resourceKey: RESOURCE, licenseKey: LICENCE_KEY, endpoint: ENDPOINT, fetch
    });
    await expect(client.redeem(fod, SEALED, TRANSACTION_VALUE))
      .rejects.toMatchObject({
        name: 'DidArgumentError',
        message: '\'zzz\' is not a valid Base64-encoded 51Did.',
        body
      });
  });
});

/**
 * Values that share characters with a key, or with the words beside it in a
 * text, as written, escaped, and percent-encoded.
 *
 * @param {string} before the words before the key
 * @param {string} key the key
 * @param {string} after the words after it
 * @returns {string[]} the values
 */
function overlappingValues (before, key, after) {
  const values = [];
  for (let n = 1; n <= key.length; n++) {
    values.push(before + key.slice(0, n), before + key.slice(0, n - 1) + '~',
      key.slice(-n) + after, '~' + key.slice(key.length - n + 1) + after);
  }
  return values.flatMap((value) => [value, encodeURIComponent(value),
    Array.from(value, (character) => '\\u' +
      character.charCodeAt(0).toString(16).padStart(4, '0')).join('')]);
}

// A made-up key with the characters JSON and a URL escape, and the key written
// with escapes.
const ESCAPED_KEY = 'Sx+9/Kq=Tz7Wm4Rb';
const ESCAPED_FORMS = [
  ['with \\u002B', 'Sx\\u002B9/Kq=Tz7Wm4Rb'],
  ['with a letter escaped', '\\u0053x+9/Kq=Tz7Wm4Rb'],
  ['with \\/ and \\u002B', 'Sx\\u002B9\\/Kq=Tz7Wm4Rb'],
  ['with %2f and \\u003d', 'Sx+9%2fKq\\u003dTz7Wm4Rb'],
  ['with its percent sign escaped', 'Sx\\u00252B9/Kq=Tz7Wm4Rb'],
  ['in JSON quoted in a string', 'Sx\\\\u002B9/Kq=Tz7Wm4Rb'],
  ['with every character escaped', Array.from(ESCAPED_KEY, (character) =>
    '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0')).join('')]
];

describe('DidClient given a license key', () => {
  const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));
  const util = require('util');
  const PART = /Tz7W|m4Rb/;
  const clientWith = (fetch, licenseKey = ESCAPED_KEY) => new DidClient({
    resourceKey: RESOURCE, licenseKey, endpoint: ENDPOINT, fetch
  });
  const calls = (client) => [
    () => client.redeem(fod, 'sealed-result', 'transaction-1'),
    () => client.verifyDetailed(fod)
  ];
  const failureOf = (call) => call().then(() => undefined, (e) => e);
  const shown = (value) =>
    util.inspect(value, { depth: null, showHidden: true }) + String(value);

  test.each(ESCAPED_FORMS)('hides it in every error, %s', async (_, sent) => {
    for (const status of [400, 401, 500]) {
      for (const body of [`{"errors":["Not ${sent}."]}`,
        `{"message":"Not ${sent}."}`, `Not ${sent}.`]) {
        const client = clientWith(fakeFetch(() => response(status, body)));
        for (const call of calls(client)) {
          const error = await failureOf(call);
          expect(error).toBeInstanceOf(DidClientError);
          expect(error.message).toContain('Not (hidden).');
          expect(error.body).toContain('Not (hidden).');
          expect(shown(error)).not.toMatch(PART);
        }
      }
    }
  });

  test.each(ESCAPED_FORMS)('hides it in every field of a result, %s',
    async (_, sent) => {
      const redeemed = await clientWith(fakeFetch(() => response(200,
        `{"context":"${sent}", "status":"${sent}","factors":{"${sent}":"x"},` +
        `"humanConfidence":"${sent}","humanConfidenceNullReason":"${sent}"}`)))
        .redeem(fod, 'sealed-result', 'transaction-1');
      expect(redeemed.raw).toBe('{"context":"(hidden)", "status":"(hidden)",' +
        '"factors":{"(hidden)":"x"},"humanConfidence":"(hidden)",' +
        '"humanConfidenceNullReason":"(hidden)"}');
      expect(redeemed.contextRaw).toBe('(hidden)');
      expect(redeemed.statusRaw).toBe('(hidden)');
      expect(redeemed.factors).toEqual({ '(hidden)': 'mismatch' });
      expect(shown(redeemed)).not.toMatch(PART);
      const verified = await clientWith(fakeFetch(() => response(200,
        `{"valid":true,"humanConfidenceNullReason":"Not ${sent}."}`)))
        .verifyDetailed(fod);
      expect(verified.humanConfidenceNullReason).toBe('Not (hidden).');
    });

  test('leaves the sealed result, the transaction, and the key out of the null ' +
    'reason of a redeem result, and only the key out of the rest', async () => {
    const reason = `No ${ESCAPED_KEY} sealed-result transaction-1.`;
    const answer = { context: 'sealed-result', status: 'transaction-1' };
    const body = JSON.stringify({ ...answer, humanConfidenceNullReason: reason });
    const expected = JSON.stringify({
      ...answer, humanConfidenceNullReason: 'No (hidden) (hidden) (hidden).'
    });
    const fetch = fakeFetch(() => response(200, body));
    const redeemed = await clientWith(fetch)
      .redeem(fod, 'sealed-result', 'transaction-1');
    expect(redeemed.humanConfidenceNullReason)
      .toBe('No (hidden) (hidden) (hidden).');
    expect(redeemed.contextRaw).toBe('sealed-result');
    expect(redeemed.statusRaw).toBe('transaction-1');
    expect(redeemed.raw).toBe(expected);
    const outside = await new HumanConfidenceClient({
      licenseKey: ESCAPED_KEY, endpoint: ENDPOINT, fetch
    }).redeem('sealed-result', 'transaction-1');
    expect(outside.raw).toBe(expected);
  });

  test('hides a key of digits written as a number, and keeps the digits of ' +
    'another number', async () => {
    const digits = '90071992547409931234';
    const other = '12345678901234567890123';
    const failing = clientWith(fakeFetch(() => response(400,
      `{"errors":[${digits},${other}]}`)), digits);
    for (const call of calls(failing)) {
      const error = await failureOf(call);
      expect(error.message).toBe('(hidden) ' + other);
      expect(shown(error)).not.toContain('9007');
    }
    const result = await clientWith(fakeFetch(() => response(200,
      `{"context":"verified","code":${digits}}`)), digits)
      .redeem(fod, 'sealed-result');
    expect(result.raw).toBe('{"context":"verified","code":"(hidden)"}');
  });

  test('hides it in member names', async () => {
    const names = (key) => '{"context":"verified",' + Array.from(
      { length: 20 }, (_, i) => `"${key} ${i}":${i}`).join() + '}';
    const result = await clientWith(fakeFetch(
      () => response(200, names(ESCAPED_FORMS[1][1]))))
      .redeem(fod, 'sealed-result');
    expect(result.raw).toBe(names('(hidden)'));
  });

  test('keeps every byte of an answer with nothing to hide', async () => {
    const body = '{ "context":"verified","a":"x\\u002By\\/z",\n"b":1.50e3,' +
      '"n":12345678901234567890,"c":"transaction-1 %41+ é"}';
    const result = await clientWith(fakeFetch(() => response(200, body)))
      .redeem(fod, 'sealed-result', 'transaction-1');
    expect(result.raw).toBe(body);
  });

  // Each way a transport can fail: before it gives a promise, after, and
  // while the body is read.
  const WAYS = [
    ['at once', (error) => () => { throw error; }],
    ['later', (error) => () => Promise.reject(error)],
    ['while the body is read', (error) => async () =>
      ({ status: 200, text: () => Promise.reject(error) })]
  ];
  const thrownBy = (fail, at = 0, sealed = 'sealed-result') => {
    const client = clientWith(fail);
    return failureOf([() => client.redeem(fod, sealed, 'transaction-1'),
      () => client.verifyDetailed(fod)][at]);
  };

  test.each(WAYS.flatMap(([way, fail]) => [
    ['TypeError', (message) => new TypeError(message)],
    ['AbortError', (message) => Object.assign(new Error(message),
      { name: 'AbortError' })]
  ].map(([name, make]) => [name, way, fail, make])))(
    'gives a %s thrown %s as the same object, with the key left out of its ' +
    'message and its stack', async (name, way, fail, make) => {
      for (const at of [0, 1]) {
        const thrown = make(`fetch failed for ${ESCAPED_KEY}`);
        expect(await thrownBy(fail(thrown), at)).toBe(thrown);
        expect(thrown.name).toBe(name);
        expect(thrown.message).toBe('fetch failed for (hidden)');
        expect(thrown.stack).toContain(': fetch failed for (hidden)\n');
        expect(thrown.stack).not.toMatch(PART);
      }
    });

  test('leaves everything else an error has as it was', async () => {
    const server = http.createServer((request, response) => {
      request.resume().on('end', () => {
        response.writeHead(502);
        response.end('bad '.repeat(1000));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const agent = new http.Agent({ keepAlive: true });
    try {
      let thrown, before;
      const error = await thrownBy((url, init) =>
        new Promise((resolve, reject) => {
          const request = http.request({
            port: server.address().port, host: '127.0.0.1', method: 'POST', agent
          }, (res) => {
            thrown = Object.assign(new Error(`status 502 ${ESCAPED_KEY}`), {
              config: { data: String(init.body), signal: init.signal },
              request,
              response: { status: 502, res },
              sent: Buffer.from(String(init.body)),
              cause: new Error(`for ${ESCAPED_KEY}`)
            });
            before = Object.getOwnPropertyDescriptors(thrown);
            reject(thrown);
          });
          request.on('error', reject);
          request.end(String(init.body));
        }));
      expect(error).toBe(thrown);
      expect(error.message).toBe('status 502 (hidden)');
      const after = Object.getOwnPropertyDescriptors(error);
      expect(Object.keys(after)).toEqual(Object.keys(before));
      for (const name of ['config', 'request', 'response', 'sent', 'cause']) {
        expect(after[name].value).toBe(before[name].value);
        expect(after[name].enumerable).toBe(true);
      }
      expect(error.config.data).toContain(encodeURIComponent(ESCAPED_KEY));
      expect(error.cause.message).toBe(`for ${ESCAPED_KEY}`);
      let body = '';
      for await (const chunk of error.response.res) {
        body += chunk;
      }
      expect(body).toBe('bad '.repeat(1000));
    } finally {
      agent.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('gives one error thrown by many calls the same text each time',
    async () => {
      const plain = new TypeError('fetch failed');
      const named = new TypeError(
        `fetch failed for ${ESCAPED_KEY} sealed-result`);
      const { stack } = plain;
      for (const sealed of ['sealed-result', 'sealed-result', 'hidden']) {
        expect(await thrownBy(() => Promise.reject(plain), 0, sealed))
          .toBe(plain);
        expect([plain.message, plain.stack]).toEqual(['fetch failed', stack]);
        await thrownBy(() => Promise.reject(named), 0, sealed);
        expect(named.message).toBe('fetch failed for (hidden) (hidden)');
      }
    });

  test.each(WAYS)('leaves the sealed result and the transaction out of what ' +
    'the transport throws %s', async (_, fail) => {
    const message = `no ${ESCAPED_KEY} sealed-result transaction-1`;
    const thrown = Object.assign(new TypeError(message),
      { cause: new Error('sealed-result'), status: 502 });
    expect(await thrownBy(fail(thrown))).toBe(thrown);
    expect(thrown.message).toBe('no (hidden) (hidden) (hidden)');
    expect(thrown.stack)
      .toContain('TypeError: no (hidden) (hidden) (hidden)\n');
    expect(thrown.cause.message).toBe('sealed-result');
    expect(thrown.status).toBe(502);
    const frozen = Object.freeze(new TypeError(message));
    expect(await thrownBy(fail(frozen))).toBe(frozen);
    expect(frozen.message).toBe(message);
    expect(await thrownBy(fail(message))).toBe('no (hidden) (hidden) (hidden)');
  });

  test('leaves the value of a License Key parameter out of what the ' +
    'transport throws, whatever the sealed result is', async () => {
    for (const sealed of ['e', 'license', '=', 'V', 'unrelated']) {
      const thrown = new TypeError('no license=VISITORKEY9876, there');
      expect(await thrownBy(() => Promise.reject(thrown), 0, sealed))
        .toBe(thrown);
      expect(thrown.message).toContain('(hidden), ');
      expect(thrown.message + thrown.stack).not.toMatch(/ISI|KEY|987/);
    }
  });

  test('leaves out the rest of a License Key parameter\'s value after a part ' +
    'that is hidden already', async () => {
    for (const marker of ['(hidden)', '[hidden]']) {
      const thrown = new TypeError(`no license=${marker},VISITORKEY9876 there`);
      expect(await thrownBy(() => Promise.reject(thrown), 0, 'unrelated'))
        .toBe(thrown);
      expect(thrown.message).toBe('no license=(hidden) there');
    }
  });

  test('leaves out a sealed result of one letter', async () => {
    const thrown = new TypeError('no route');
    expect(await thrownBy(() => Promise.reject(thrown), 0, 'e')).toBe(thrown);
    expect(thrown.message).toBe('no rout(hidden)');
  });

  test('finds the key first where the sealed result overlaps it', async () => {
    const sealed = ESCAPED_KEY.slice(-3) + ' then';
    const thrown = new TypeError(`no ${ESCAPED_KEY} then`);
    await thrownBy(() => Promise.reject(thrown), 0, sealed);
    expect(thrown.message).toBe('no (hidden) then');
  });

  test('gives a frozen error as the same object', async () => {
    const message = `fetch failed ${ESCAPED_KEY}`;
    const frozen = Object.freeze(new TypeError(message));
    expect(await thrownBy(() => { throw frozen; })).toBe(frozen);
    expect(frozen.message).toBe(message);
    const refusing = Object.defineProperties(new TypeError('x'), {
      message: { get () { throw new Error('no message'); } },
      stack: { value: `at ${ESCAPED_KEY}`, writable: true }
    });
    expect(await thrownBy(() => { throw refusing; })).toBe(refusing);
    expect(refusing.stack).toBe('at (hidden)');
  });

  test('gives what is not an error in the same way', async () => {
    const thrown = (value) => thrownBy(() => Promise.reject(value));
    const plain = { message: `no ${ESCAPED_KEY}`, status: 502 };
    expect(await thrown(plain)).toBe(plain);
    expect(plain).toEqual({ message: 'no (hidden)', status: 502 });
    expect(await thrown(`no ${ESCAPED_KEY}`)).toBe('no (hidden)');
    expect(await thrown(null)).toBe(null);
    expect(await thrown(502)).toBe(502);
  });

  test('leaves the key out of util.inspect and JSON.stringify', () => {
    const client = clientWith(fakeFetch(() => response(200, '{}')));
    expect(util.inspect(client, { depth: null })).not.toMatch(PART);
    expect(JSON.stringify(client)).not.toMatch(PART);
  });
});
