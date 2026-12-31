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

const { Fetcher } = require('../fetcher');

// The published Web Bot Auth directory response test vector: a key directory
// signed under the directory tag, covering the request authority with ;req and
// the content digest of the body.
const URL_DIRECTORY =
  'https://signature-agent.test/.well-known/http-message-signatures-directory';
const BODY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519",' +
  '"kid":"poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs","use":"sig"}]}';
const CONTENT_DIGEST = 'sha-256=:CADMT2aBdV/rqQr/NIru64ERQkCobVvllA4V0fLFDu0=:';
const SIGNATURE =
  'binding0=:yiHq0TXrbpzbmlttAQMpYoAufitFJUWuNsakB7QQMoN0EHbo5o51bZRVR8az/ptTWCwllix9clrKXfGKwdPzBg==:';
const SIGNATURE_INPUT =
  'binding0=("@authority";req "content-digest");created=1735689600;' +
  'keyid="poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U";alg="ed25519";' +
  'expires=4889289600;tag="http-message-signatures-directory"';

const DIRECTORY_MEDIA_TYPE =
  'application/http-message-signatures-directory+json';

// Build the test vector's response, with the given header overrides and body.
const response = (headers = {}, body = BODY) => ({
  status: 200,
  url: URL_DIRECTORY,
  headers: [
    ['content-type', DIRECTORY_MEDIA_TYPE],
    ['content-digest', headers['content-digest'] || CONTENT_DIGEST],
    ...(headers.signature === null ? [] : [['Signature', headers.signature || SIGNATURE]]),
    ...(headers.input === null ? [] : [['Signature-Input', headers.input || SIGNATURE_INPUT]])
  ],
  body: Buffer.from(body)
});

const fetchWith = (resp) => {
  const fetcher = new Fetcher({
    client: { get: () => Promise.resolve(resp) },
    clock: () => 1000,
    monotonicClock: () => 1000,
    maxResponseBytes: 262144
  });
  return fetcher.fetch(URL_DIRECTORY, 'directory', 9999);
};

describe('A signed key directory response', () => {
  test('verifies against the key in its own body', async () => {
    const entry = await fetchWith(response());
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
  });

  test('is refused when the body does not match the content digest', async () => {
    const entry = await fetchWith(response({}, BODY.replace('OKP', 'oKp')));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/content digest/);
  });

  test('is refused when the signature does not check out', async () => {
    // A single changed byte of the signature leaves it a valid byte sequence
    // that no longer verifies.
    const entry = await fetchWith(response({ signature: SIGNATURE.replace('yiHq', 'ziHq') }));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/did not check out/);
  });

  test('is refused when the content digest does not match the body', async () => {
    // A readable sha-256 member is checked over the body of a signed response.
    const entry = await fetchWith(response(
      { 'content-digest': 'sha-256=:' + 'A'.repeat(43) + '=:' }));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/content digest/);
  });
});

describe('A key directory response signature over the size checked', () => {
  test('makes the directory unavailable', async () => {
    const large = response({
      input: SIGNATURE_INPUT.replace('"content-digest"', '"x-large"')
    });
    large.headers.push(['x-large', 'a'.repeat(64 * 1024)]);
    const entry = await fetchWith(large);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toBe(
      'the signature base of the response would be longer than the limit');
  });

  test('gives the same reason where the signature covers no component', async () => {
    const entry = await fetchWith(response({
      input: 'binding0=();tag="http-message-signatures-directory";nonce="' +
        'a'.repeat(64 * 1024) + '"'
    }));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toBe(
      'the signature base of the response would be longer than the limit');
  });
});

describe('An unsigned or otherwise tagged directory response', () => {
  test('a response with no signature headers is accepted', async () => {
    const entry = await fetchWith(response({ signature: null, input: null }));
    expect(entry.isSuccess).toBe(true);
  });

  test('a signature under another tag is not checked', async () => {
    const entry = await fetchWith(response({
      input: SIGNATURE_INPUT.replace('http-message-signatures-directory', 'something-else')
    }));
    expect(entry.isSuccess).toBe(true);
  });

  test('the directory tag written as a Token is another tag', async () => {
    // The tag is a String, so a response whose tag is the same text written as
    // a Token is signed under another tag, and its signature is not checked.
    const entry = await fetchWith(response({
      input: SIGNATURE_INPUT.replace(
        'tag="http-message-signatures-directory"',
        'tag=http-message-signatures-directory'),
      signature: SIGNATURE.replace('yiHq', 'ziHq')
    }));
    expect(entry.isSuccess).toBe(true);
  });

  // RFC 9421 and the key directory draft, read across the languages: the
  // signature headers only recommend a directory signature, so what cannot be
  // read, or is tagged for something else, says nothing about the directory.
  test('a Signature with no Signature-Input is accepted', async () => {
    // A Signature alone carries no Signature-Input, so there are no readable
    // signature headers, and the response is accepted.
    const entry = await fetchWith(response({ input: null }));
    expect(entry.isSuccess).toBe(true);
  });

  test('an unreadable Signature-Input is accepted', async () => {
    const entry = await fetchWith(response({ input: ')not a dictionary(' }));
    expect(entry.isSuccess).toBe(true);
  });

  test('an unreadable Signature under another tag is accepted', async () => {
    const entry = await fetchWith(response({
      input: SIGNATURE_INPUT.replace('http-message-signatures-directory', 'something-else'),
      signature: 'binding0=)not a byte sequence('
    }));
    expect(entry.isSuccess).toBe(true);
  });

  test('a directory signature is checked even beside an unreadable other label', async () => {
    // A second label under another tag, missing from the Signature header, does
    // not stop the directory-tagged label being checked.
    const entry = await fetchWith(response({
      input: SIGNATURE_INPUT + ', other=("@authority");tag="something-else"'
    }));
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
  });

  test('a readable content digest is checked on an unsigned response', async () => {
    // The sha-256 member is checked over the body whenever the header is there,
    // whether or not the response is signed; a mismatch makes it unavailable.
    const entry = await fetchWith(response(
      { signature: null, input: null }, BODY.replace('OKP', 'oKp')));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/content digest/);
  });

  test('an unreadable content digest is not evidence against the response', async () => {
    const entry = await fetchWith(response(
      { signature: null, input: null, 'content-digest': ')not a dictionary(' }));
    expect(entry.isSuccess).toBe(true);
  });

  test('a directory signature whose member cannot be read is unavailable', async () => {
    const entry = await fetchWith(response({ signature: 'binding0=)not a byte sequence(' }));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/could not be read/);
  });
});

describe('The member a directory response is checked under', () => {
  const TAGGED = ';tag="http-message-signatures-directory"';

  test('a directory-tagged Signature-Input with no Signature is unavailable',
    async () => {
      const entry = await fetchWith(response({ signature: null }));
      expect(entry.isSuccess).toBe(false);
      expect(entry.failureReason).toMatch(/could not be read/);
    });

  test('a directory-tagged member that is not an Inner List is skipped',
    async () => {
      // It is not a signature, so on its own the response is accepted, and the
      // tagged member after it is the one checked.
      const notAList = 'other="x"' + TAGGED;
      const alone = await fetchWith(response({ input: notAList }));
      expect(alone.isSuccess).toBe(true);
      const beside = await fetchWith(response({
        input: notAList + ', ' + SIGNATURE_INPUT,
        signature: SIGNATURE.replace('yiHq', 'ziHq')
      }));
      expect(beside.isSuccess).toBe(false);
      expect(beside.failureReason).toMatch(/did not check out/);
    });

  test('the first of two directory-tagged members is the one checked', async () => {
    const bad = SIGNATURE.replace('binding0', 'other').replace('yiHq', 'ziHq');
    const other = SIGNATURE_INPUT.replace('binding0', 'other');
    const valid = await fetchWith(response({
      input: SIGNATURE_INPUT + ', ' + other, signature: SIGNATURE + ', ' + bad
    }));
    expect(valid.isSuccess).toBe(true);
    const invalid = await fetchWith(response({
      input: other + ', ' + SIGNATURE_INPUT, signature: SIGNATURE + ', ' + bad
    }));
    expect(invalid.isSuccess).toBe(false);
    expect(invalid.failureReason).toMatch(/did not check out/);
  });
});

describe('White space around a covered response header', () => {
  test('is trimmed where it is a space or a tab, and nothing else', async () => {
    const trimmed = await fetchWith(response(
      { 'content-digest': ' \t' + CONTENT_DIGEST + '\t ' }));
    expect(trimmed.isSuccess).toBe(true);
    const kept = await fetchWith(response(
      { 'content-digest': CONTENT_DIGEST + '\u00a0' }));
    expect(kept.isSuccess).toBe(false);
    expect(kept.failureReason).toMatch(/could not be rebuilt/);
  });
});

describe('A parameter of a covered component of a directory response', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const body = JSON.stringify({
    keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }]
  });
  const digest = 'sha-256=:' +
    crypto.createHash('sha256').update(body).digest('base64') + ':';

  // Fetch a directory whose response signature is good over each value as it
  // was sent, with the given parameters on the two components it covers.
  const fetchCovering = (authorityParameters, digestParameters) => {
    const components = [
      ['"@authority";req' + authorityParameters, 'signature-agent.test'],
      ['"content-digest"' + digestParameters, digest]
    ];
    const params = '(' + components.map(([name]) => name).join(' ') +
      ');created=1735689600;keyid="k1";alg="ed25519";' +
      'tag="http-message-signatures-directory"';
    const base = components.map(([name, value]) => `${name}: ${value}\n`).join('') +
      '"@signature-params": ' + params;
    const signature = crypto.sign(null, Buffer.from(base), privateKey);
    return fetchWith(response({
      'content-digest': digest,
      input: 'sig1=' + params,
      signature: 'sig1=:' + signature.toString('base64') + ':'
    }, body));
  };

  test('is not needed for the response to be read', async () => {
    expect((await fetchCovering('', '')).isSuccess).toBe(true);
  });

  test.each([';sf', ';bs', ';tr', ';sf=?0', ';key="sha-256"'])(
    'makes the directory unavailable where it is %s', async (parameter) => {
      for (const parameters of [[parameter, ''], ['', parameter]]) {
        const entry = await fetchCovering(...parameters);
        expect(entry.isSuccess).toBe(false);
        expect(entry.failureReason).toMatch(/could not be rebuilt/);
      }
    });
});

describe('A directory response signed with an RSA key', () => {
  // Fetch a directory of one RSA key with the given public exponent, whose
  // response is signed with that key.
  const fetchSignedWith = (publicExponent) => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa',
      { modulusLength: 2048, publicExponent });
    const body = JSON.stringify({
      keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }]
    });
    const digest = 'sha-256=:' +
      crypto.createHash('sha256').update(body).digest('base64') + ':';
    const params = '("@authority";req "content-digest");created=1735689600;' +
      'keyid="k1";alg="rsa-pss-sha512";tag="http-message-signatures-directory"';
    const base = '"@authority";req: signature-agent.test\n' +
      `"content-digest": ${digest}\n"@signature-params": ${params}`;
    const signature = crypto.sign('sha512', Buffer.from(base), {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });
    return fetchWith(response({
      'content-digest': digest,
      input: 'sig1=' + params,
      signature: 'sig1=:' + signature.toString('base64') + ':'
    }, body));
  };

  test('verifies where the exponent of the key is 65537', async () => {
    const entry = await fetchSignedWith(65537);
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
  });

  test('is refused where the exponent of the key is 2147483649', async () => {
    const entry = await fetchSignedWith(2147483649);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toBe('the response signature did not check out');
  });
});
