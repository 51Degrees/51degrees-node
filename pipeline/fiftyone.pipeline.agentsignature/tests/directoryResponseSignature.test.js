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

  test('is refused when one signature header is present without the other', async () => {
    const entry = await fetchWith(response({ input: null }));
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/incomplete/);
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
});
