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

const { Fetcher } = require('../fetcher');

const CARD_URL = 'https://agent.example/card';
const JWKS_URL = 'https://agent.example/keys';
const DIRECTORY_MEDIA_TYPE =
  'application/http-message-signatures-directory+json';
const DIRECTORY_JSON =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"k",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}';
const INLINE_JWKS = { keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'AA' }] };

const ok = (url, body, contentType) => ({
  status: 200,
  url,
  headers: contentType ? [['Content-Type', contentType]] : [],
  body: Buffer.from(body)
});

// A client that answers each address from a map of url -> response, or 404.
const clientFor = (routes) => ({
  async get (request) {
    return routes[request.url] ||
      { status: 404, url: request.url, headers: [], body: Buffer.alloc(0) };
  }
});

const fetchCimd = (routes) => {
  const fetcher = new Fetcher({
    client: clientFor(routes),
    clock: () => 1000,
    monotonicClock: () => 1000,
    maxResponseBytes: 262144
  });
  return fetcher.fetch(CARD_URL, 'cimd', 9999);
};

describe('Fetching a cimd agent card', () => {
  test('gives the signal of the fetch to the client', async () => {
    const signals = [];
    const client = clientFor({});
    const fetcher = new Fetcher({
      client: {
        get (request) {
          signals.push(request.signal);
          return client.get(request);
        }
      },
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144
    });
    const { signal } = new AbortController();
    await fetcher.fetch(CARD_URL, 'cimd', 9999, { signal });
    expect(signals).toEqual([signal]);
  });

  test('reads a card that names its keys by address, then fetches them', async () => {
    const card = JSON.stringify({
      client_id: CARD_URL,
      client_name: 'Agent',
      jwks_uri: JWKS_URL,
      web_bot_auth: { 'rfc9309-product-token': 'AgentBot', purpose: 'search' }
    });
    const entry = await fetchCimd({
      [CARD_URL]: ok(CARD_URL, card),
      [JWKS_URL]: ok(JWKS_URL, DIRECTORY_JSON, DIRECTORY_MEDIA_TYPE)
    });
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
    expect(entry.card.clientName).toBe('Agent');
    expect(entry.card.productToken).toBe('AgentBot');
  });

  test('reads a card that carries its keys inline', async () => {
    const card = JSON.stringify({ client_id: CARD_URL, jwks: INLINE_JWKS });
    const entry = await fetchCimd({ [CARD_URL]: ok(CARD_URL, card) });
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
    expect(entry.card.clientId).toBe(CARD_URL);
  });

  test('a card that cannot be read fails', async () => {
    const entry = await fetchCimd({});
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/agent card could not be read/);
  });

  test('a card naming no keys fails', async () => {
    const card = JSON.stringify({ client_id: CARD_URL, client_name: 'Agent' });
    const entry = await fetchCimd({ [CARD_URL]: ok(CARD_URL, card) });
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/names no keys/);
  });

  test('a card naming an unsafe key address fails', async () => {
    const card = JSON.stringify({
      client_id: CARD_URL,
      jwks_uri: 'https://127.0.0.1/keys'
    });
    const entry = await fetchCimd({ [CARD_URL]: ok(CARD_URL, card) });
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/may not be fetched/);
  });
});
