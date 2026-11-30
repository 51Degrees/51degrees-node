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
const { DidClient, DidClientError } = require('../index');
const { canonicalPayload, envelopeBase64 } = require('./envelope');

// Made-up values, so the tests can show neither reaches an error.
const RESOURCE = 'AQRedirectTestResource';
const LICENCE = 'REDIRECT-TEST-LICENCE';
const FOD = envelopeBase64(canonicalPayload());

/**
 * Starts an HTTP server on a free local port.
 *
 * @param {function(http.IncomingMessage, http.ServerResponse): void} handler
 * answers each request
 * @returns {Promise<{server: http.Server, port: number}>} the server
 */
function listen (handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

/**
 * Closes a server, dropping any connection still open.
 *
 * @param {http.Server} server the server
 * @returns {Promise<void>} resolves once closed
 */
function close (server) {
  return new Promise((resolve) => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(() => resolve());
  });
}

// Each call the client makes, with the route its error names.
const CALLS = [
  ['keys', 'id/key', (client) => client.publicKeys()],
  ['verify GET', 'id/verify', (client) => client.verify(FOD)],
  ['verify POST', 'id/verify', (client) => client.verifyDetailed(FOD)],
  ['redeem', 'id/redeem',
    (client) => client.redeem(FOD, 'sealed-value', 'transaction-value')]
];

describe('a redirect from the remote server', () => {
  let target;
  let targetRequests;
  let origin;
  let redirectStatus;

  beforeAll(async () => {
    // The second server answers as the cloud would, so a call that reached
    // it would succeed.
    target = await listen((request, response) => {
      targetRequests++;
      request.resume();
      response.setHeader('Content-Type', 'application/json');
      response.end(request.url.startsWith('/api/v4/id/key')
        ? '[]'
        : request.url.startsWith('/api/v4/id/redeem')
          ? '{"status":"success","context":"verified"}'
          : '{"valid":true,"humanConfidence":"High"}');
    });
    origin = await listen((request, response) => {
      request.resume();
      response.statusCode = redirectStatus;
      response.setHeader('Location',
        `http://127.0.0.1:${target.port}${request.url}`);
      response.end();
    });
  });

  afterAll(async () => {
    await close(origin.server);
    await close(target.server);
  });

  beforeEach(() => {
    targetRequests = 0;
  });

  for (const status of [302, 307]) {
    for (const [name, route, call] of CALLS) {
      test(`${status} for ${name} is a failure and is not followed`,
        async () => {
          redirectStatus = status;
          const endpoint = `http://127.0.0.1:${origin.port}/api/v4/`;
          const client = new DidClient({
            resourceKey: RESOURCE,
            licenseKey: name === 'verify GET' ? undefined : LICENCE,
            endpoint,
            fetch: globalThis.fetch
          });
          let error = null;
          try {
            await call(client);
          } catch (caught) {
            error = caught;
          }
          expect(error).toBeInstanceOf(DidClientError);
          expect(error.statusCode).toBe(status);
          expect(error.message).toContain(endpoint + route);
          expect(error.message).toContain(`HTTP ${status}`);
          const shown = error.message + ' ' + String(error.body);
          expect(shown).not.toContain(RESOURCE);
          expect(shown).not.toContain(LICENCE);
          expect(targetRequests).toBe(0);
        });
    }
  }
});

describe('a redirect a browser does not follow', () => {
  for (const [name, route, call] of CALLS) {
    test(`an opaqueredirect answer to ${name} is a failure`, async () => {
      const inits = [];
      const fetch = async (url, init) => {
        inits.push(init);
        return { type: 'opaqueredirect', status: 0, text: async () => '' };
      };
      const endpoint = 'https://cloud.example/api/v4/';
      const client = new DidClient({
        resourceKey: RESOURCE,
        licenseKey: name === 'verify GET' ? undefined : LICENCE,
        endpoint,
        fetch
      });
      let error = null;
      try {
        await call(client);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(DidClientError);
      expect(error.statusCode).toBe(0);
      expect(error.message).toContain(endpoint + route);
      expect(error.message).toContain('redirect');
      expect(error.message).not.toContain(RESOURCE);
      expect(error.message).not.toContain(LICENCE);
      expect(inits).toHaveLength(1);
      expect(inits[0].redirect).toBe('manual');
    });
  }
});
