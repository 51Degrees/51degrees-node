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

// The Human Confidence class library redeems a sealed result with one POST
// to hc/redeem, as human-confidence.md sets out in "The Human Confidence
// class library". Each test answers from a stand-in HTTP server on a local
// port, so no cloud service is called.

const http = require('http');
const util = require('util');
const {
  HumanConfidenceClient,
  HumanConfidenceRedeemResult,
  RedeemStatus,
  DidClientError
} = require('../index');

// Made-up values, with no run of four characters that a field name or a
// message also holds.
const LICENCE = 'QQLK7Z2W9V4XNOTREAL';
const SEALED = 'Zq7Kw2Vp9Mt4Bb8Nn3Yy6Hh0Jj5Gg';
const TRANSACTION = 'Tx9Qp4Lm2Rz7Vc1';

/**
 * Starts a stand-in server on a local port that keeps each request and
 * answers it with the function given.
 *
 * @param {Function} answer gives the status, body and headers to answer a
 * request with
 * @returns {Promise<object>} the server, with its base URL, the requests it
 * got and a close function
 */
function standIn (answer) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => {
      const kept = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        form: new URLSearchParams(body)
      };
      requests.push(kept);
      const { status, body: text = '', headers = {} } = answer(kept);
      response.writeHead(status, headers);
      response.end(text);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        base: `http://127.0.0.1:${server.address().port}/api/v4/`,
        requests,
        close: () => new Promise((resolve) => {
          if (typeof server.closeAllConnections === 'function') {
            server.closeAllConnections();
          }
          server.close(() => resolve());
        })
      });
    });
  });
}

/**
 * A stand-in that answers every request with the same status and body.
 *
 * @param {number} status the status code
 * @param {*} body the body, as text or as an object to send as JSON
 * @param {object} [headers] the headers
 * @returns {Promise<object>} the stand-in
 */
const answering = (status, body, headers) => standIn(() => ({
  status,
  body: typeof body === 'string' ? body : JSON.stringify(body),
  headers
}));

const servers = [];
afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop().close();
  }
});

/**
 * Starts a stand-in and closes it after the test.
 *
 * @param {Promise<object>} starting the stand-in being started
 * @returns {Promise<object>} the stand-in
 */
async function started (starting) {
  const server = await starting;
  servers.push(server);
  return server;
}

/**
 * Redeems the test values with a client for the stand-in.
 *
 * @param {object} server the stand-in
 * @returns {Promise<HumanConfidenceRedeemResult>} the result
 */
const redeemAt = (server) =>
  new HumanConfidenceClient({ licenseKey: LICENCE, endpoint: server.base })
    .redeem(SEALED, TRANSACTION);

/**
 * What a redemption rejects with, or undefined where it resolves.
 *
 * @param {object} server the stand-in
 * @returns {Promise<*>} the rejection
 */
const failureAt = (server) => redeemAt(server).then(() => undefined,
  (error) => error);

/**
 * Checks a text holds no part of the sealed result, the transaction or the
 * License Key, four characters at a time.
 *
 * @param {string} text the text
 */
const expectNoSecret = (text) => {
  for (const secret of [SEALED, TRANSACTION, LICENCE]) {
    const parts = Array.from({ length: secret.length - 3 },
      (unused, i) => secret.slice(i, i + 4));
    expect(parts.filter((part) => text.includes(part))).toEqual([]);
  }
};

describe('HumanConfidenceClient.redeem', () => {
  test('makes one POST to hc/redeem with every input in the form body',
    async () => {
      const server = await started(answering(200, {
        status: 'success', humanConfidence: 'High', humanConfidenceSource: 'Active'
      }));
      await redeemAt(server);

      expect(server.requests).toHaveLength(1);
      const [request] = server.requests;
      expect(request.method).toBe('POST');
      expect(request.url).toBe('/api/v4/hc/redeem');
      expect(request.headers['content-type'])
        .toBe('application/x-www-form-urlencoded');
      expect(Object.fromEntries(request.form)).toEqual({
        sealedResult: SEALED, transaction: TRANSACTION, license: LICENCE
      });
    });

  test('takes the License Key as licenseKey, and no other spelling',
    async () => {
      const server = await started(answering(200, { status: 'expired' }));
      await new HumanConfidenceClient({ licenceKey: LICENCE, endpoint: server.base })
        .redeem(SEALED, TRANSACTION);
      expect(server.requests[0].form.has('license')).toBe(false);
    });

  test('sends an empty transaction where it was given none', async () => {
    const server = await started(answering(200, { status: 'unreadable' }));
    await new HumanConfidenceClient({ licenseKey: LICENCE, endpoint: server.base })
      .redeem(SEALED);
    expect(server.requests[0].form.get('transaction')).toBe('');
  });

  test.each([
    ['High', 'Active'],
    ['Low', 'Passive'],
    ['Medium', 'Passive']
  ])('gives %s and %s where the outcome is Success', async (value, source) => {
    const server = await started(answering(200, {
      status: 'success',
      humanConfidence: value,
      humanConfidenceSource: source,
      verifiedAt: '2026-11-29T10:00:00Z',
      secondsSinceVerified: 2
    }));
    const result = await redeemAt(server);

    expect(result).toBeInstanceOf(HumanConfidenceRedeemResult);
    expect(result.statusCode).toBe(200);
    expect(result.status).toBe(RedeemStatus.SUCCESS);
    expect(result.humanConfidence).toBe(value);
    expect(result.humanConfidenceSource).toBe(source);
    expect(result.verifiedAt.toISOString()).toBe('2026-11-29T10:00:00.000Z');
    expect(result.secondsSinceVerified).toBe(2);
  });

  test.each([
    ['expired', RedeemStatus.EXPIRED],
    ['replayed', RedeemStatus.REPLAYED],
    ['unreadable', RedeemStatus.UNREADABLE],
    ['unconfirmed', RedeemStatus.UNCONFIRMED]
  ])('reports %s, with Medium and no source', async (word, status) => {
    // A Value and source the answer should not hold are not given.
    const server = await started(answering(200, {
      status: word, humanConfidence: 'High', humanConfidenceSource: 'Active'
    }));
    const result = await redeemAt(server);

    expect(result.status).toBe(status);
    expect(result.statusRaw).toBe(word);
    expect(result.humanConfidence).toBe('Medium');
    expect(result.humanConfidenceSource).toBeUndefined();
  });

  test('reports a status it does not know as Unreadable, keeping the word',
    async () => {
      const server = await started(answering(200, {
        status: 'verified', humanConfidence: 'High', humanConfidenceSource: 'Active'
      }));
      const result = await redeemAt(server);

      expect(result.status).toBe(RedeemStatus.UNREADABLE);
      expect(result.statusRaw).toBe('verified');
      expect(result.humanConfidence).toBe('Medium');
      expect(result.humanConfidenceSource).toBeUndefined();
    });

  test.each([
    ['success, whatever the body says',
      { status: 'success', humanConfidence: 'High', humanConfidenceSource: 'Active' }],
    ['a body that is not JSON', 'Service Unavailable'],
    ['an empty body', '']
  ])('reports a 503 as Unconfirmed, for %s', async (name, body) => {
    const server = await started(answering(503, body));
    const result = await redeemAt(server);

    expect(result.statusCode).toBe(503);
    expect(result.status).toBe(RedeemStatus.UNCONFIRMED);
    expect(result.humanConfidence).toBe('Medium');
    expect(result.humanConfidenceSource).toBeUndefined();
    // One request, and no retry.
    expect(server.requests).toHaveLength(1);
  });

  test.each([
    ['text', 'not json'],
    ['empty', ''],
    ['JSON null', 'null'],
    ['a JSON list', '[{"status":"success"}]'],
    ['a JSON string', '"success"'],
    ['an object with no status', { humanConfidence: 'High' }],
    ['an object whose status is not text', { status: 1 }]
  ])('reports a 200 whose body is %s as Unreadable', async (name, body) => {
    const server = await started(answering(200, body));
    const result = await redeemAt(server);

    expect(result.status).toBe(RedeemStatus.UNREADABLE);
    expect(result.humanConfidence).toBe('Medium');
    expect(result.humanConfidenceSource).toBeUndefined();
  });

  test.each([
    ['a Value it does not know', { humanConfidence: 'high', humanConfidenceSource: 'Active' }],
    ['Unknown', { humanConfidence: 'Unknown', humanConfidenceSource: 'Active' }],
    ['no Value', { humanConfidenceSource: 'Active' }],
    ['a source it does not know', { humanConfidence: 'High', humanConfidenceSource: 'active' }],
    ['a null source', { humanConfidence: 'High', humanConfidenceSource: null }],
    ['no source', { humanConfidence: 'High' }]
  ])('reports success with %s as Unreadable with Medium, never as a pass',
    async (name, fields) => {
      const server = await started(answering(200,
        Object.assign({ status: 'success' }, fields)));
      const result = await redeemAt(server);

      expect(result.status).toBe(RedeemStatus.UNREADABLE);
      expect(result.statusRaw).toBe('success');
      expect(result.humanConfidence).toBe('Medium');
      expect(result.humanConfidenceSource).toBeUndefined();
    });

  test.each([400, 401, 404, 429, 500, 204])(
    'raises an error for status code %d, naming the endpoint and the status, ' +
    'with no secret', async (status) => {
      // The stand-in repeats every input in its answer.
      const server = await started(standIn((request) => ({
        status,
        body: JSON.stringify({ errors: [request.form.toString(), LICENCE] })
      })));
      const error = await failureAt(server);

      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBe(status);
      expect(error.message).toContain(server.base + 'hc/redeem');
      expect(error.message).toContain(`HTTP ${status}`);
      expectNoSecret(error.message);
      expectNoSecret(String(error.body));
      expect(server.requests).toHaveLength(1);
    });

  test('hides each license key of several in any letter case', async () => {
    const server = await started(answering(400,
      { errors: ['Refused secondkey2'] }));
    const error = await new HumanConfidenceClient({
      licenseKey: 'FIRSTKEY1|SECONDKEY2', endpoint: server.base
    }).redeem(SEALED, TRANSACTION).then(() => undefined, (e) => e);

    expect(error).toBeInstanceOf(DidClientError);
    expect(error.message).toContain('Refused (hidden)');
  });

  // The key with a letter escaped, with both kinds of escape, and in JSON
  // quoted in a JSON string.
  test.each([
    '\\u0053x+9/Kq=Tz7Wm4Rb', 'Sx\\u002B9\\/Kq=Tz7Wm4Rb',
    'Sx+9%2fKq\\u003dTz7Wm4Rb', 'Sx\\\\u002B9/Kq=Tz7Wm4Rb'
  ])('hides a License Key written as %s in an error and a result',
    async (sent) => {
      const licenseKey = 'Sx+9/Kq=Tz7Wm4Rb';
      const redeemWith = async (status, body) => new HumanConfidenceClient({
        licenseKey, endpoint: (await started(answering(status, body))).base
      }).redeem(SEALED, TRANSACTION);
      for (const body of [`{"message":"Not ${sent}."}`, `Not ${sent}.`]) {
        const error = await redeemWith(500, body)
          .then(() => undefined, (e) => e);
        expect(error.body).toBe(body.replace(sent, '(hidden)'));
        expect(error.message).toContain('Not (hidden).');
      }
      const result = await redeemWith(200,
        `{"status":"${sent}", "${sent}":1.0,"a":"\\u0041"}`);
      expect(result.raw).toBe('{"status":"(hidden)", "(hidden)":1.0,"a":"\\u0041"}');
      expect(result.statusRaw).toBe('(hidden)');
      expect(util.inspect(result) + JSON.stringify(result))
        .not.toContain('Tz7W');
    });

  test('hides a License Key of digits written as a number', async () => {
    const licenseKey = '90071992547409931234';
    const server = await started(answering(200, `{"code":${licenseKey}}`));
    const result = await new HumanConfidenceClient({
      licenseKey, endpoint: server.base
    }).redeem(SEALED, TRANSACTION);
    expect(result.raw).toBe('{"code":"(hidden)"}');
  });

  test('gives the same text for every sealed result that overlaps the ' +
    'License Key',
  async () => {
    const server = await started(answering(500,
        `The key is ${LICENCE} for this account`));
    const shown = new Set();
    for (let n = 1; n <= LICENCE.length; n++) {
      for (const sealed of [
        'The key is ' + LICENCE.slice(0, n),
        'The key is ' + LICENCE.slice(0, n - 1) + '~',
        LICENCE.slice(-n) + ' for this account',
        '~' + LICENCE.slice(LICENCE.length - n + 1) + ' for this account'
      ]) {
        const error = await new HumanConfidenceClient({
          licenseKey: LICENCE, endpoint: server.base
        }).redeem(sealed, '').then(() => undefined, (e) => e);
        shown.add(error.body);
      }
    }
    expect([...shown]).toEqual(['The key is (hidden) for this account']);
  });

  test.each([
    ['its message', () => new TypeError(`failed for ${LICENCE} ${SEALED}`)],
    ['its cause', () => Object.assign(new TypeError('failed'),
      { cause: new Error(`failed for ${LICENCE} ${SEALED}`) })]
  ])('leaves the values out of its error for %s of what the transport throws',
    async (_, make) => {
      const redeemWith = (fetch) => new HumanConfidenceClient({
        licenseKey: LICENCE, endpoint: 'https://cloud.example/', fetch
      }).redeem(SEALED, TRANSACTION).then(() => undefined, (e) => e);
      for (const fetch of [
        () => { throw make(); }, () => Promise.reject(make())
      ]) {
        const error = await redeemWith(fetch);
        expect(error).toBeInstanceOf(DidClientError);
        expect(error.message).toContain('failed for (hidden) (hidden)');
        expectNoSecret(util.inspect(error, { depth: null, showHidden: true }));
      }
    });

  test('gives an error thrown while the body is read as the same object, ' +
    'with the values left out of its message and its stack', async () => {
    const thrown = new TypeError(
      `failed for ${LICENCE} ${SEALED} ${TRANSACTION}`);
    const error = await new HumanConfidenceClient({
      licenseKey: LICENCE,
      endpoint: 'https://cloud.example/',
      fetch: async () => ({ status: 200, text: () => Promise.reject(thrown) })
    }).redeem(SEALED, TRANSACTION).then(() => undefined, (e) => e);
    expect(error).toBe(thrown);
    expect(error.message).toBe('failed for (hidden) (hidden) (hidden)');
    expectNoSecret(error.stack);
  });

  test('raises an error where the request does not complete, with no secret',
    async () => {
      const server = await started(answering(200, {}));
      await servers.pop().close();
      const error = await failureAt(server);

      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBeUndefined();
      expect(error.message).toContain(server.base + 'hc/redeem');
      expectNoSecret(error.message);
    });

  test.each([301, 302, 303, 307, 308])(
    'treats a %d redirect as a failure and never follows it',
    async (status) => {
      const second = await started(answering(200, {
        status: 'success', humanConfidence: 'High', humanConfidenceSource: 'Active'
      }));
      const first = await started(answering(status, '',
        { Location: second.base + 'hc/redeem' }));
      const error = await failureAt(first);

      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBe(status);
      expect(error.message).toContain(first.base + 'hc/redeem');
      expect(error.message).toContain(`HTTP ${status}`);
      expect(error.message).toContain('redirect');
      expectNoSecret(error.message);
      expect(first.requests).toHaveLength(1);
      expect(second.requests).toHaveLength(0);
    });

  test('treats an opaqueredirect answer in a browser as a failure', async () => {
    const inits = [];
    const fetch = async (url, init) => {
      inits.push(init);
      return { type: 'opaqueredirect', status: 0, text: async () => '' };
    };
    const client = new HumanConfidenceClient({
      licenseKey: LICENCE, endpoint: 'https://cloud.example/api/v4/', fetch
    });
    const error = await client.redeem(SEALED, TRANSACTION).then(
      () => undefined, (caught) => caught);

    expect(error).toBeInstanceOf(DidClientError);
    expect(error.statusCode).toBe(0);
    expect(error.message).toContain('https://cloud.example/api/v4/hc/redeem');
    expectNoSecret(error.message);
    expect(inits).toHaveLength(1);
    expect(inits[0].redirect).toBe('manual');
  });
});

describe('HumanConfidenceClient', () => {
  test('shares the Redemption outcome values of the 51Did client', () => {
    expect(RedeemStatus).toEqual({
      SUCCESS: 'success',
      EXPIRED: 'expired',
      REPLAYED: 'replayed',
      UNCONFIRMED: 'unconfirmed',
      UNREADABLE: 'unreadable'
    });
  });

  test('keeps the License Key out of what it shows', () => {
    const client = new HumanConfidenceClient({ licenseKey: LICENCE });
    expectNoSecret(JSON.stringify(client));
    expectNoSecret(util.inspect(client, { showHidden: true, depth: 5 }));
  });
});

describe('HumanConfidenceClient endpoint', () => {
  const saved = process.env._51DEGREES_CLOUD_ENDPOINT;
  afterEach(() => {
    if (saved === undefined) {
      delete process.env._51DEGREES_CLOUD_ENDPOINT;
    } else {
      process.env._51DEGREES_CLOUD_ENDPOINT = saved;
    }
  });

  test('is the one given, with a trailing slash', () => {
    process.env._51DEGREES_CLOUD_ENDPOINT = 'https://variable.example/api/v4/';
    expect(new HumanConfidenceClient({ endpoint: 'https://given.example/api/v4' })
      .endpoint).toBe('https://given.example/api/v4/');
  });

  test('is the environment variable where none is given', async () => {
    const server = await started(answering(200, { status: 'expired' }));
    process.env._51DEGREES_CLOUD_ENDPOINT = server.base;
    const client = new HumanConfidenceClient({ licenseKey: LICENCE });
    expect(client.endpoint).toBe(server.base);
    await client.redeem(SEALED, TRANSACTION);
    expect(server.requests).toHaveLength(1);
  });

  test('is the public cloud where neither is set', () => {
    delete process.env._51DEGREES_CLOUD_ENDPOINT;
    expect(new HumanConfidenceClient().endpoint)
      .toBe('https://cloud.51degrees.com/api/v4/');
  });
});
