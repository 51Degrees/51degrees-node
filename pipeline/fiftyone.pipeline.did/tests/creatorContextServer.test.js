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

// The creator context example's /redeem route, driven with a stand-in
// client so no network is touched. The route must answer in the cloud's
// own shape with serverSignature added, and keep the error paths the page
// relies on.
//
// The example's endpoint is tested last. Those tests start the example as
// its own process and ask it for its page over the loopback address, and
// they call no cloud service.

const { spawn } = require('child_process');
const http = require('http');
const net = require('net');
const { join } = require('path');
const { redeemRoute } = require('../examples/creator-context-web/server');
const {
  FodId, RedeemResult, DidNotSupportedError, DidArgumentError, DidClientError
} = require('../index');
const { canonicalPayload, envelopeBase64 } = require('./envelope');

const fod = FodId.fromBase64(envelopeBase64(canonicalPayload()));

/**
 * A stand-in for an HTTP response that records the status, headers and body
 * written to it.
 *
 * @returns {object} the response stand-in
 */
function fakeResponse () {
  return {
    status: null,
    headers: null,
    body: '',
    writeHead (status, headers) {
      this.status = status;
      this.headers = headers || {};
    },
    end (body) {
      this.body = body === undefined ? '' : String(body);
    }
  };
}

/**
 * The URL of a request to the example's /redeem route.
 *
 * @param {string} fiftyOneDid the 51Did query value
 * @param {string} [result] the sealed result query value
 * @param {string} [challenge] the challenge query value
 * @returns {URL} the request URL
 */
function request (fiftyOneDid, result = 'sealed', challenge = 'chal') {
  return new URL('http://localhost/redeem?51did=' + fiftyOneDid +
    '&result=' + encodeURIComponent(result) + '&challenge=' + challenge);
}

/**
 * A stand-in for DidClient that records its calls and answers with the
 * given signature check and redeem function.
 *
 * @param {object} root0 the answers to give
 * @param {boolean} [root0.signature] what verifySignature answers
 * @param {Function} root0.redeem the function redeem calls
 * @returns {object} the client stand-in
 */
function clientAnswering ({ signature = true, redeem }) {
  return {
    calls: [],
    async verifySignature (fodId) {
      this.calls.push(['verifySignature', fodId]);
      return signature;
    },
    async redeem (fodId, result, challenge) {
      this.calls.push(['redeem', fodId, result, challenge]);
      return redeem(fodId, result, challenge);
    }
  };
}

describe('creator context example /redeem route', () => {
  test('answers in the cloud shape with serverSignature added', async () => {
    const cloudBody = {
      signature: 'verified',
      context: 'mismatch',
      factors: { transport: 'verified', device: 'mismatch' },
      verifiedAt: '2026-08-07T09:15:32Z',
      secondsSinceVerified: 2
    };
    const client = clientAnswering({
      redeem: () => RedeemResult.fromResponse(200, JSON.stringify(cloudBody))
    });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);

    expect(response.status).toBe(200);
    expect(response.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(response.body)).toEqual(
      Object.assign({ serverSignature: 'verified' }, cloudBody));

    // Parsed from the URL-safe form, verified, then redeemed with what the
    // page sent.
    expect(client.calls[0][0]).toBe('verifySignature');
    expect(client.calls[0][1]).toBeInstanceOf(FodId);
    expect(client.calls[0][1].asBase64()).toBe(fod.asBase64());
    expect(client.calls[1]).toEqual(['redeem', client.calls[0][1], 'sealed', 'chal']);
  });

  test('reports an invalid offline signature as serverSignature invalid', async () => {
    const client = clientAnswering({
      signature: false,
      redeem: () => RedeemResult.fromResponse(200, JSON.stringify({
        signature: 'verified',
        context: 'verified',
        verifiedAt: '2026-08-07T09:15:32Z',
        secondsSinceVerified: 1
      }))
    });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    const body = JSON.parse(response.body);
    expect(body.serverSignature).toBe('invalid');
    expect(body.signature).toBe('verified');
  });

  test('relays a 503 unconfirmed result with its status', async () => {
    const client = clientAnswering({
      redeem: () => RedeemResult.fromResponse(503, '{"context":"unconfirmed"}')
    });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    expect(response.status).toBe(503);
    expect(JSON.parse(response.body)).toEqual({
      context: 'unconfirmed', serverSignature: 'verified'
    });
  });

  test('a 51did that does not parse answers 400 with errors', async () => {
    const client = clientAnswering({ redeem: () => { throw new Error('unreached'); } });
    const response = fakeResponse();
    await redeemRoute(client)(request('not-a-51did'), response);
    expect(response.status).toBe(400);
    expect(response.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(response.body).errors).toHaveLength(1);
    expect(client.calls).toHaveLength(0);
  });

  test('a host without the creator context answers 404 with a text body', async () => {
    const client = clientAnswering({
      redeem: () => { throw new DidNotSupportedError('no', 404, 'Not found'); }
    });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    expect(response.status).toBe(404);
    expect(response.headers['Content-Type']).toBe('text/plain');
    expect(response.body).toBe('Not found');
  });

  test('a cloud 400 is relayed with its JSON body', async () => {
    const body = '{"errors":["bad"]}';
    const client = clientAnswering({
      redeem: () => { throw new DidArgumentError('bad', 400, body); }
    });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    expect(response.status).toBe(400);
    expect(response.headers['Content-Type']).toBe('application/json');
    expect(response.body).toBe(body);
  });

  test('another cloud status is relayed as text', async () => {
    const client = clientAnswering({
      redeem: () => { throw new DidClientError('boom', 500, 'Server Error'); }
    });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    expect(response.status).toBe(500);
    expect(response.headers['Content-Type']).toBe('text/plain');
    expect(response.body).toBe('Server Error');
  });

  test('an unreachable cloud answers 502 with the cause', async () => {
    const failure = new TypeError('fetch failed');
    failure.cause = new Error('ECONNREFUSED');
    const client = clientAnswering({ redeem: () => { throw failure; } });
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    expect(response.status).toBe(502);
    expect(JSON.parse(response.body)).toEqual({ error: 'ECONNREFUSED' });
  });

  test('a failure in the offline check is answered, not thrown', async () => {
    const client = {
      async verifySignature () { throw new Error('keys unavailable'); },
      async redeem () { throw new Error('unreached'); }
    };
    const response = fakeResponse();
    await redeemRoute(client)(request(fod.asBase64Url()), response);
    expect(response.status).toBe(502);
    expect(JSON.parse(response.body)).toEqual({ error: 'keys unavailable' });
  });
});

// The example reads the cloud endpoint as the client does, so the page it
// serves builds its own two cloud calls from the same base. Each case
// starts the example as its own process, because the endpoint is read from
// the environment when the example starts.
describe('creator context example endpoint', () => {
  const serverPath = join(
    __dirname, '..', 'examples', 'creator-context-web', 'server.js');

  /**
   * A port nothing is listening on.
   *
   * @returns {Promise<number>} the port
   */
  const freePort = () => new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });

  /**
   * The body of one GET request.
   *
   * @param {string} url the URL to get
   * @returns {Promise<string>} the body
   */
  const get = (url) => new Promise((resolve, reject) => {
    http.get(url, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve(body));
    }).once('error', reject);
  });

  /**
   * Starts the example with the endpoint variables given and no others,
   * and returns the page it serves.
   *
   * @param {object} endpointVariables the endpoint variables to set
   * @returns {Promise<string>} the page
   */
  const pageServedWith = async (endpointVariables) => {
    const environment = Object.assign({}, process.env);
    delete environment._51DEGREES_CLOUD_ENDPOINT;
    const port = await freePort();
    const child = spawn(process.execPath, [serverPath], {
      env: Object.assign(environment, endpointVariables, {
        _51DEGREES_RESOURCE_KEY: 'AQTestResourceKey',
        _51DEGREES_EXAMPLE_HTTP_PORTS: String(port)
      }),
      stdio: ['ignore', 'pipe', 'ignore']
    });
    try {
      await new Promise((resolve, reject) => {
        let output = '';
        child.stdout.on('data', (chunk) => {
          output += chunk;
          if (output.includes('51Did demo on')) {
            resolve();
          }
        });
        child.once('error', reject);
        child.once('exit', (code) =>
          reject(new Error('the example stopped with code ' + code)));
      });
      return await get('http://127.0.0.1:' + port + '/');
    } finally {
      child.kill();
    }
  };

  test('with no License Key it says where to ask for one', async () => {
    const environment = Object.assign({}, process.env);
    delete environment._51DEGREES_CLOUD_ENDPOINT;
    delete environment._51DEGREES_LICENSE_KEY;
    const port = await freePort();
    const child = spawn(process.execPath, [serverPath], {
      env: Object.assign(environment, {
        _51DEGREES_RESOURCE_KEY: 'AQTestResourceKey',
        _51DEGREES_EXAMPLE_HTTP_PORTS: String(port)
      }),
      stdio: ['ignore', 'pipe', 'ignore']
    });
    let output = '';
    try {
      await new Promise((resolve, reject) => {
        child.stdout.on('data', (chunk) => {
          output += chunk;
          if (output.includes('51Did demo on')) {
            resolve();
          }
        });
        child.once('error', reject);
        child.once('exit', (code) =>
          reject(new Error('the example stopped with code ' + code)));
      });
    } finally {
      child.kill();
    }
    const line = output.split(/\r?\n/)
      .find((text) => text.startsWith('No _51DEGREES_LICENSE_KEY set.'));
    expect(line).toMatch(new RegExp(
      'Contact us for a License Key at https://51degrees\\.com/contact-us' +
      '\\?utm_source=code&utm_medium=example&utm_campaign=51degrees-node' +
      '&utm_content=fiftyone\\.pipeline\\.did-examples-creator-context-' +
      'web-server\\.js&utm_term=license-key-required$'));
  }, 30000);

  // The line of the page that carries the API base.
  const apiLine = (base) => 'var API = "' + base + '";';

  test('the variable set gives its endpoint', async () => {
    const page = await pageServedWith({
      _51DEGREES_CLOUD_ENDPOINT: 'https://new.example/api/v4'
    });
    expect(page).toContain(apiLine('https://new.example/api/v4/'));
  }, 30000);

  test('the variable not set gives the public cloud', async () => {
    const page = await pageServedWith({});
    expect(page).toContain(apiLine('https://cloud.51degrees.com/api/v4/'));
  }, 30000);
});
