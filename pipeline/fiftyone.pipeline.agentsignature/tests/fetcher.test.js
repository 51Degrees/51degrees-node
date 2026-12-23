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

const { Fetcher } = require('../fetcher');

const DIRECTORY_MEDIA_TYPE =
  'application/http-message-signatures-directory+json';
const URL_DIRECTORY =
  'https://agent.example/.well-known/http-message-signatures-directory';
const DIRECTORY_JSON =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"k",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}';

// A client that answers one canned response, or rejects with one reason, and
// records the request it was given.
const clientReturning = (response) => {
  const calls = [];
  return {
    calls,
    get (request) {
      calls.push(request);
      return Promise.resolve(response);
    }
  };
};

const clientRejecting = (reason) => {
  return { get () { return Promise.reject(reason); } };
};

const directoryResponse = (overrides) => {
  return {
    status: 200,
    url: URL_DIRECTORY,
    headers: [['Content-Type', DIRECTORY_MEDIA_TYPE]],
    body: Buffer.from(DIRECTORY_JSON),
    ...overrides
  };
};

const newFetcher = (client, maxResponseBytes = 262144) => {
  return new Fetcher({ client, clock: () => 1000, maxResponseBytes });
};

describe('Fetching a key directory', () => {
  test('reads a directory from a 200 with the directory media type', async () => {
    const client = clientReturning(directoryResponse());
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
    expect(entry.failureReason).toBeNull();
    expect(client.calls[0].accept).toBe(DIRECTORY_MEDIA_TYPE);
  });

  test('reads the shorter max-age from the response', async () => {
    const client = clientReturning(directoryResponse({
      headers: [
        ['Content-Type', DIRECTORY_MEDIA_TYPE],
        ['Cache-Control', 'public, max-age=600']
      ]
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.maxAge).toBe(600 * 1000);
  });

  test('a jwks_uri member accepts a plain JSON media type', async () => {
    const client = clientReturning(directoryResponse({
      headers: [['Content-Type', 'application/json']]
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'jwks_uri', 9999);
    expect(entry.isSuccess).toBe(true);
  });

  test('a directory member refuses a plain JSON media type', async () => {
    const client = clientReturning(directoryResponse({
      headers: [['Content-Type', 'application/json']]
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/media type/);
  });
});

describe('Responses that are refused', () => {
  test('a status other than 200 is refused', async () => {
    const client = clientReturning(directoryResponse({ status: 404 }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/status was 404/);
  });

  test('a response from another address is a refused redirect', async () => {
    const client = clientReturning(directoryResponse({
      url: 'https://elsewhere.example/.well-known/http-message-signatures-directory'
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/redirected/);
  });

  test('a body over the limit is refused, by declared length or by size', async () => {
    const byLength = clientReturning(directoryResponse({
      headers: [
        ['Content-Type', DIRECTORY_MEDIA_TYPE],
        ['Content-Length', '999999']
      ]
    }));
    expect((await newFetcher(byLength, 10).fetch(URL_DIRECTORY, 'directory', 9999))
      .isSuccess).toBe(false);

    const bySize = clientReturning(directoryResponse());
    expect((await newFetcher(bySize, 10).fetch(URL_DIRECTORY, 'directory', 9999))
      .isSuccess).toBe(false);
  });

  test('a directory that cannot be read is refused', async () => {
    const client = clientReturning(directoryResponse({
      body: Buffer.from('{"keys":[]}')
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/could not be read/);
  });

  test('an unsafe address is refused before any fetch', async () => {
    const client = clientReturning(directoryResponse());
    const entry = await newFetcher(client).fetch(
      'https://127.0.0.1/.well-known/http-message-signatures-directory',
      'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/may not be fetched/);
    expect(client.calls).toHaveLength(0);
  });

  test('a fetch past its deadline fails without calling the client', async () => {
    const client = clientReturning(directoryResponse());
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 500);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/timed out/);
    expect(client.calls).toHaveLength(0);
  });

  test('a client that rejects gives a failed entry with the reason', async () => {
    const client = clientRejecting(new Error('the connection was refused'));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toBe('the connection was refused');
  });
});

describe('Reading an inline directory', () => {
  test('reads a directory carried in the header', () => {
    const entry = newFetcher(clientReturning(null))
      .readInline('data:...', Buffer.from(DIRECTORY_JSON));
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
  });

  test('a malformed inline directory fails', () => {
    const entry = newFetcher(clientReturning(null))
      .readInline('data:...', Buffer.from('{}'));
    expect(entry.isSuccess).toBe(false);
  });
});
