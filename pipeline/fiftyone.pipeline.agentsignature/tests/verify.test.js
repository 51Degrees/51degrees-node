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

const crypto = require('crypto');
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
    componentResolver((key) => PARITY_EVIDENCE[key], HEADER_SOURCE, 'https')
  ).text);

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

  test('an EC key has a thumbprint over crv, kty, x and y', () => {
    const jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
      .publicKey.export({ format: 'jwk' });
    expect(typeof jwkThumbprint(jwk)).toBe('string');
    expect(jwkThumbprint(jwk).length).toBeGreaterThan(0);
  });

  test('an RSA key has a thumbprint over e, kty and n', () => {
    expect(typeof jwkThumbprint({ kty: 'RSA', n: 'x', e: 'AQAB' })).toBe('string');
  });

  test('a key of an unknown type has no thumbprint', () => {
    expect(jwkThumbprint({ kty: 'oct', k: 'x' })).toBeNull();
  });
});

describe('Algorithm resolution', () => {
  test('an Ed25519 key resolves to ed25519, supported', () => {
    expect(resolveAlgorithm(TEST_KEY, null))
      .toEqual({ name: 'ed25519', supported: true });
  });

  test('an Ed25519 key with a matching signature algorithm resolves', () => {
    expect(resolveAlgorithm(TEST_KEY, 'ed25519'))
      .toEqual({ name: 'ed25519', supported: true });
  });

  test('a key and a signature that disagree are unsupported', () => {
    // The resolved name is still reported, so a reader sees what the signature
    // asked for.
    expect(resolveAlgorithm(TEST_KEY, 'rsa-pss-sha512'))
      .toEqual({ name: 'rsa-pss-sha512', supported: false });
  });

  test('an EC P-256 key resolves to ecdsa-p256-sha256', () => {
    expect(resolveAlgorithm({ kty: 'EC', crv: 'P-256' }, null))
      .toEqual({ name: 'ecdsa-p256-sha256', supported: true });
  });

  test('an RSA key needs the signature to name the algorithm', () => {
    expect(resolveAlgorithm({ kty: 'RSA', n: 'x', e: 'AQAB' }, null))
      .toEqual({ name: 'RSA', supported: false });
    expect(resolveAlgorithm({ kty: 'RSA', n: 'x', e: 'AQAB' }, 'rsa-pss-sha512'))
      .toEqual({ name: 'rsa-pss-sha512', supported: true });
  });

  test('a JOSE algorithm name maps to the registry name', () => {
    expect(resolveAlgorithm({ kty: 'OKP', crv: 'Ed25519', alg: 'EdDSA' }, null).name)
      .toBe('ed25519');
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
        HEADER_SOURCE,
        'https'
      )
    ).text);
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

describe('ECDSA P-256 verification', () => {
  const base = Buffer.from('the bytes that were signed');

  test('verifies a P-256 signature made over the raw r and s values', () => {
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const signature = crypto.sign('sha256', base,
      { key: privateKey, dsaEncoding: 'ieee-p1363' });
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('ecdsa-p256-sha256', base, signature, jwk)).toBe(true);
    expect(verify('ecdsa-p256-sha256', Buffer.from('other'), signature, jwk))
      .toBe(false);
  });

  test('rejects a DER encoded signature, which RFC 9421 does not use', () => {
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const der = crypto.sign('sha256', base, { key: privateKey });
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('ecdsa-p256-sha256', base, der, jwk)).toBe(false);
  });
});

describe('The length of a P-256 coordinate', () => {
  test.each(['x', 'y'])('refuses a key whose %s is not 32 bytes', (name) => {
    const base = Buffer.from('the bytes that were signed');
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const signature = crypto.sign('sha256', base,
      { key: privateKey, dsaEncoding: 'ieee-p1363' });
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('ecdsa-p256-sha256', base, signature, jwk)).toBe(true);
    // A zero byte in front leaves the number the same, and not its length.
    const longer = Buffer.concat(
      [Buffer.alloc(1), Buffer.from(jwk[name], 'base64url')]);
    expect(verify('ecdsa-p256-sha256', base, signature,
      { ...jwk, [name]: longer.toString('base64url') })).toBe(false);
  });
});

describe('The key type must match the algorithm', () => {
  const base = Buffer.from('the bytes that were signed');

  test('refuses an RSA key named by the Ed25519 algorithm', () => {
    // crypto.verify(null, ...) checks an RSA key as PKCS#1, so an RSA key
    // whose signature claims ed25519 must be refused by the key type, or it
    // would be reported Verified under the wrong algorithm.
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const signature = crypto.sign('sha256', base, privateKey);
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('ed25519', base, signature, jwk)).toBe(false);
  });

  test('refuses an EC key named by the RSA-PSS algorithm', () => {
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const signature = crypto.sign('sha512', base,
      { key: privateKey, dsaEncoding: 'ieee-p1363' });
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('rsa-pss-sha512', base, signature, jwk)).toBe(false);
  });

  test('refuses an RSA key named by the ECDSA algorithm', () => {
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const signature = crypto.sign('sha256', base, privateKey);
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('ecdsa-p256-sha256', base, signature, jwk)).toBe(false);
  });

  test('checks nothing with an RSA key above 8192 bits', () => {
    // A modulus of any value will do, because no signature is checked.
    const jwkOf = (bits) => ({
      kty: 'RSA', e: 'AQAB', n: Buffer.alloc(bits / 8, 0xff).toString('base64url')
    });
    const check = jest.spyOn(crypto, 'verify');
    try {
      verify('rsa-pss-sha512', base, Buffer.alloc(1032), jwkOf(8256));
      expect(check).not.toHaveBeenCalled();
      verify('rsa-pss-sha512', base, Buffer.alloc(1024), jwkOf(8192));
      expect(check).toHaveBeenCalledTimes(1);
    } finally {
      check.mockRestore();
    }
  });

  test('refuses an RSA key below 2048 bits', () => {
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('rsa', { modulusLength: 1536 });
    const signature = crypto.sign('sha512', base, {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('rsa-pss-sha512', base, signature, jwk)).toBe(false);
  });
});

describe('The public exponent of an RSA key', () => {
  const base = Buffer.from('the bytes that were signed');
  // The exponent in the fewest bytes that hold it.
  const exponentText = (value) => {
    const hex = value.toString(16);
    return Buffer.from(hex.padStart(hex.length + hex.length % 2, '0'), 'hex')
      .toString('base64url');
  };
  const signedWith = (publicExponent) => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa',
      { modulusLength: 2048, publicExponent });
    const signature = crypto.sign('sha512', base, {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });
    return { signature, jwk: publicKey.export({ format: 'jwk' }) };
  };

  test.each([3, 17, 65537, 2147483647])('accepts a key with %d', (exponent) => {
    const { signature, jwk } = signedWith(exponent);
    expect(jwk.e).toBe(exponentText(exponent));
    expect(verify('rsa-pss-sha512', base, signature, jwk)).toBe(true);
  });

  test.each([2147483649, 4294967295])('does not accept a key with %d', (exponent) => {
    const { signature, jwk } = signedWith(exponent);
    expect(verify('rsa-pss-sha512', base, signature, jwk)).toBe(false);
  });

  test('accepts 65537 with a zero byte in front, in four bytes', () => {
    const { signature, jwk } = signedWith(65537);
    const e = Buffer.from([0, 1, 0, 1]).toString('base64url');
    expect(verify('rsa-pss-sha512', base, signature, { ...jwk, e })).toBe(true);
  });

  test.each([
    ['no value', ''],
    ['0', exponentText(0)],
    ['1', exponentText(1)],
    ['an even value', exponentText(65536)],
    ['2^31 + 1', exponentText(2147483649)],
    ['2^32 + 1', exponentText(4294967297)],
    ['65537 in five bytes', Buffer.from([0, 0, 1, 0, 1]).toString('base64url')],
    ['a value of 256 bytes', Buffer.alloc(256, 0x7f).toString('base64url')]
  ])('checks nothing with a key with %s', (name, e) => {
    const { signature, jwk } = signedWith(65537);
    const check = jest.spyOn(crypto, 'verify');
    try {
      expect(verify('rsa-pss-sha512', base, signature, { ...jwk, e })).toBe(false);
      expect(check).not.toHaveBeenCalled();
    } finally {
      check.mockRestore();
    }
  });
});

describe('RSA-PSS SHA-512 verification', () => {
  const base = Buffer.from('the bytes that were signed');

  test('verifies an RSA-PSS SHA-512 signature', () => {
    const { publicKey, privateKey } =
      crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const signature = crypto.sign('sha512', base, {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });
    const jwk = publicKey.export({ format: 'jwk' });
    expect(verify('rsa-pss-sha512', base, signature, jwk)).toBe(true);
    expect(verify('rsa-pss-sha512', Buffer.from('other'), signature, jwk))
      .toBe(false);
    // A zero byte in front leaves the number the same, and is not allowed.
    const longer = Buffer.concat([Buffer.alloc(1), Buffer.from(jwk.n, 'base64url')]);
    expect(verify('rsa-pss-sha512', base, signature,
      { ...jwk, n: longer.toString('base64url') })).toBe(false);
  });
});
