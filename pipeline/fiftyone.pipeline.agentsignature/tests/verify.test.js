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

const { tryParseDictionary } = require('../structuredFieldParser');
const { tryBuildCandidates } = require('../signatureInput');
const {
  buildSignatureBase,
  componentResolver,
  HEADER_SOURCE,
  asciiBytes
} = require('../signatureBase');
const { jwkThumbprint, resolveAlgorithm, verify } = require('../verify');

// The RFC 9421 appendix B.1.4 Ed25519 test key, its known thumbprint, and a
// signature over the parity request it signs.
const TEST_KEY = {
  kty: 'OKP',
  crv: 'Ed25519',
  kid: 'test-key-ed25519',
  x: 'JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs'
};
const TEST_KEY_THUMBPRINT = 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U';

const INPUT =
  'sig1=("@authority" "@method" "@path" "signature-agent";key="agent1");' +
  'created=1735689600;expires=4889289600;' +
  'keyid="poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U";' +
  'alg="ed25519";nonce="parity-nonce";tag="web-bot-auth"';
const SIGNATURE =
  'sig1=:6WV6JpQFIPB6zZW6i2Yoy5NZINQhNgpuFOa2Idlj9BRtGEMQtHVizYFwFAajsevaparNygnl5XVQ8KxOQjkjAA==:';
const PARITY_EVIDENCE = {
  'header.host': 'example.com',
  'header.protocol': 'https',
  'server.request-method': 'GET',
  'server.request-path': '/articles/rust',
  'server.request-query': '',
  'header.signature-agent': 'agent1="https://agent.parity.test"'
};

const parityCandidate = () =>
  tryBuildCandidates(
    tryParseDictionary(INPUT).value,
    tryParseDictionary(SIGNATURE).value
  ).value[0];

const parityBase = () =>
  asciiBytes(buildSignatureBase(
    parityCandidate(),
    componentResolver((key) => PARITY_EVIDENCE[key], HEADER_SOURCE)
  ));

describe('JWK thumbprint', () => {
  test('matches the known thumbprint of the Ed25519 test key', () => {
    expect(jwkThumbprint(TEST_KEY)).toBe(TEST_KEY_THUMBPRINT);
  });

  test('ignores members other than crv, kty and x for an OKP key', () => {
    expect(jwkThumbprint({
      kty: 'OKP',
      crv: 'Ed25519',
      x: 'JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs',
      kid: 'anything',
      use: 'sig'
    })).toBe(TEST_KEY_THUMBPRINT);
  });

  test('a key that is not an OKP key has no thumbprint', () => {
    expect(jwkThumbprint({ kty: 'RSA', n: 'x', e: 'AQAB' })).toBeNull();
  });
});

describe('Algorithm resolution', () => {
  test('an Ed25519 key resolves to ed25519', () => {
    expect(resolveAlgorithm(TEST_KEY, null)).toBe('ed25519');
  });

  test('an Ed25519 key with a matching signature algorithm resolves', () => {
    expect(resolveAlgorithm(TEST_KEY, 'ed25519')).toBe('ed25519');
  });

  test('an Ed25519 key with a conflicting signature algorithm is unsupported', () => {
    expect(resolveAlgorithm(TEST_KEY, 'rsa-pss-sha512')).toBeNull();
  });
});

describe('Ed25519 verification', () => {
  test('verifies the parity signature against its key', () => {
    const candidate = parityCandidate();
    expect(verify('ed25519', parityBase(), candidate.signature, TEST_KEY)).toBe(true);
  });

  test('rejects the signature when the base is changed', () => {
    const candidate = parityCandidate();
    const tampered = asciiBytes(buildSignatureBase(
      candidate,
      componentResolver(
        (key) => ({ ...PARITY_EVIDENCE, 'server.request-path': '/articles/other' })[key],
        HEADER_SOURCE
      )
    ));
    expect(verify('ed25519', tampered, candidate.signature, TEST_KEY)).toBe(false);
  });

  test('rejects the signature against a different key', () => {
    const candidate = parityCandidate();
    const other = {
      kty: 'OKP',
      crv: 'Ed25519',
      x: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE'
    };
    expect(verify('ed25519', parityBase(), candidate.signature, other)).toBe(false);
  });
});
