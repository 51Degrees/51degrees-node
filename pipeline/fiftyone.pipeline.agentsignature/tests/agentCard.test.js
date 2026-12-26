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

const { parseAgentCard } = require('../agentCard');

describe('Reading an agent card', () => {
  test('reads the name, product token and purpose, keyed by its address', () => {
    const json = JSON.stringify({
      client_id: 'https://agent.example/card',
      client_name: 'Agent',
      jwks_uri: 'https://agent.example/keys',
      web_bot_auth: { 'rfc9309-product-token': 'AgentBot', purpose: 'search' }
    });
    const card = parseAgentCard(json, 'https://agent.example/card');
    expect(card.clientId).toBe('https://agent.example/card');
    expect(card.clientName).toBe('Agent');
    expect(card.jwksUri).toBe('https://agent.example/keys');
    expect(card.jwks).toBeNull();
    expect(card.productToken).toBe('AgentBot');
    expect(card.purpose).toBe('search');
  });

  test('reads an inline key set as a directory', () => {
    const json = JSON.stringify({
      client_id: 'https://a.example/c',
      jwks: { keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'AA' }] }
    });
    const card = parseAgentCard(json, 'https://a.example/c');
    expect(card.jwks).not.toBeNull();
    expect(card.jwks.keys).toHaveLength(1);
    expect(card.jwksUri).toBeNull();
  });

  test('a card that does not name the address it was fetched from is refused', () => {
    const json = JSON.stringify({
      client_id: 'https://agent.example/card',
      client_name: 'Agent'
    });
    expect(parseAgentCard(json, 'https://agent.example/other')).toBeNull();
  });

  test('a card carrying both an inline and an addressed key set is refused', () => {
    const json = JSON.stringify({
      client_id: 'https://a.example/c',
      jwks_uri: 'https://a.example/k',
      jwks: { keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'AA' }] }
    });
    expect(parseAgentCard(json, 'https://a.example/c')).toBeNull();
  });

  test('a card with no client_id, or that is not JSON, is refused', () => {
    expect(parseAgentCard('{"client_name":"Agent"}', 'https://a.example/c')).toBeNull();
    expect(parseAgentCard('{"client_id":""}', '')).toBeNull();
    expect(parseAgentCard('not json', 'https://a.example/c')).toBeNull();
  });

  test('a card whose inline key set is unreadable is refused', () => {
    const json = JSON.stringify({
      client_id: 'https://a.example/c',
      jwks: { keys: [] }
    });
    expect(parseAgentCard(json, 'https://a.example/c')).toBeNull();
  });
});

describe('How deep an agent card may be nested', () => {
  // The document with an array nested so that it has `levels` levels in all,
  // the object that holds everything being the first.
  const nested = (levels) => '{"client_id":"https://a.example/c","x":' +
    '['.repeat(levels - 1) + ']'.repeat(levels - 1) + '}';
  const read = (json) => parseAgentCard(json, 'https://a.example/c');

  test('64 levels are read, and 65 are not', () => {
    expect(read(nested(64))).not.toBeNull();
    expect(read(nested(65))).toBeNull();
  });

  test('any depth past that is unreadable and throws nothing', () => {
    expect(read(nested(100000))).toBeNull();
  });

  test('an inline key set nested deep is unreadable and throws nothing', () => {
    const depth = 100000;
    expect(read('{"client_id":"https://a.example/c","jwks":{"keys":' +
      '[{"kty":"OKP"}],"x":' + '['.repeat(depth) + ']'.repeat(depth) + '}}'))
      .toBeNull();
  });
});
