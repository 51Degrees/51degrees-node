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

// The RFC 9421 appendix B.1.4 parity fixture: a signature over four components,
// one of them the Signature-Agent member under key "agent1".
const INPUT =
  'sig1=("@authority" "@method" "@path" "signature-agent";key="agent1");' +
  'created=1735689600;expires=4889289600;' +
  'keyid="poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U";' +
  'alg="ed25519";nonce="parity-nonce";tag="web-bot-auth"';
const SIGNATURE =
  'sig1=:6WV6JpQFIPB6zZW6i2Yoy5NZINQhNgpuFOa2Idlj9BRtGEMQtHVizYFwFAajsevaparNygnl5XVQ8KxOQjkjAA==:';

const EXPECTED_BASE =
  '"@authority": example.com\n' +
  '"@method": GET\n' +
  '"@path": /articles/rust\n' +
  '"signature-agent";key="agent1": "https://agent.parity.test"\n' +
  '"@signature-params": ("@authority" "@method" "@path" "signature-agent";key="agent1");' +
  'created=1735689600;expires=4889289600;' +
  'keyid="poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U";' +
  'alg="ed25519";nonce="parity-nonce";tag="web-bot-auth"';

const PARITY_EVIDENCE = {
  'header.host': 'example.com',
  'header.protocol': 'https',
  'server.request-method': 'GET',
  'server.request-path': '/articles/rust',
  'server.request-query': '',
  'header.signature-agent': 'agent1="https://agent.parity.test"'
};

const candidate = (input, signature) => {
  const inputDict = tryParseDictionary(input).value;
  const signatureDict = tryParseDictionary(signature).value;
  return tryBuildCandidates(inputDict, signatureDict).value[0];
};

const resolverFor = (evidence) =>
  componentResolver((key) => evidence[key], HEADER_SOURCE);

describe('RFC 9421 signature base', () => {
  test('builds the parity fixture base byte for byte', () => {
    const base = buildSignatureBase(
      candidate(INPUT, SIGNATURE),
      resolverFor(PARITY_EVIDENCE)
    );
    expect(base).toBe(EXPECTED_BASE);
  });

  test('derives @authority, @method, @path and @query from the request', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@authority" "@method" "@path" "@query");created=1', SIGNATURE),
      resolverFor({
        'header.host': 'Example.COM:443',
        'header.protocol': 'https',
        'server.request-method': 'POST',
        'server.request-path': '/a/b',
        'server.request-query': 'x=1&y=2'
      })
    );
    expect(base).toBe(
      '"@authority": example.com\n' +
      '"@method": POST\n' +
      '"@path": /a/b\n' +
      '"@query": ?x=1&y=2\n' +
      '"@signature-params": ("@authority" "@method" "@path" "@query");created=1'
    );
  });

  test('an empty path becomes a single slash', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@path");created=1', SIGNATURE),
      resolverFor({ 'server.request-path': '' })
    );
    expect(base).toBe('"@path": /\n"@signature-params": ("@path");created=1');
  });

  test('an absent path cannot be resolved and fails the build', () => {
    // The evidence carries no request path at all, which is not the same as an
    // empty path, so the base cannot be built rather than being built for the
    // root. A signature captured for one path could otherwise verify on any.
    const base = buildSignatureBase(
      candidate('sig1=("@path");created=1', SIGNATURE),
      resolverFor({})
    );
    expect(base).toBeNull();
  });

  test('an absent query cannot be resolved and fails the build', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@query");created=1', SIGNATURE),
      resolverFor({})
    );
    expect(base).toBeNull();
  });

  test('a target uri with no path evidence fails the build', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@target-uri");created=1', SIGNATURE),
      resolverFor({
        'header.host': 'example.com',
        'header.protocol': 'https',
        'server.request-query': ''
      })
    );
    expect(base).toBeNull();
  });

  test('an empty query is the question mark alone', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@query");created=1', SIGNATURE),
      resolverFor({ 'server.request-query': '' })
    );
    expect(base).toBe('"@query": ?\n"@signature-params": ("@query");created=1');
  });

  test('a covered component that cannot be resolved fails the build', () => {
    // A header the element does not accept is never read, so the base cannot be
    // built and the signature will be reported as ComponentUnavailable.
    const base = buildSignatureBase(
      candidate('sig1=("x-custom");created=1', SIGNATURE),
      resolverFor({ 'header.x-custom': 'anything' })
    );
    expect(base).toBeNull();
  });

  test('a repeated covered component fails the build', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@method" "@method");created=1', SIGNATURE),
      resolverFor({ 'server.request-method': 'GET' })
    );
    expect(base).toBeNull();
  });

  test('a component with the req parameter is not supported', () => {
    const base = buildSignatureBase(
      candidate('sig1=("@method";req);created=1', SIGNATURE),
      resolverFor({ 'server.request-method': 'GET' })
    );
    expect(base).toBeNull();
  });

  test('non-string evidence leaves the component unavailable, not an error',
    () => {
      // Evidence is normally strings, but a host could add a value of another
      // type, and reading it must not fail the request.
      for (const input of [
        'sig1=("@authority");created=1',
        'sig1=("@scheme");created=1',
        'sig1=("@method");created=1',
        'sig1=("@path");created=1',
        'sig1=("@query");created=1',
        'sig1=("@target-uri");created=1'
      ]) {
        const base = buildSignatureBase(
          candidate(input, SIGNATURE),
          resolverFor({
            'header.host': 12345,
            'header.protocol': { scheme: 'https' },
            'server.request-method': 7,
            'server.request-path': ['/a'],
            'server.request-query': 9
          })
        );
        expect(base).toBeNull();
      }
    });

  test('non-ASCII characters map to a question mark in the signed bytes', () => {
    const bytes = asciiBytes('aéb');
    expect(Array.from(bytes)).toEqual([0x61, 0x3f, 0x62]);
  });
});
