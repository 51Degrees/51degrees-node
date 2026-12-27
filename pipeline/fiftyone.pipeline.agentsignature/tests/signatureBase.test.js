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

// The text of the base, or null where it cannot be built.
const baseText = (...args) => buildSignatureBase(...args).text;

describe('RFC 9421 signature base', () => {
  test('builds the parity fixture base byte for byte', () => {
    const base = baseText(
      candidate(INPUT, SIGNATURE),
      resolverFor(PARITY_EVIDENCE)
    );
    expect(base).toBe(EXPECTED_BASE);
  });

  test('derives @authority, @method, @path and @query from the request', () => {
    const base = baseText(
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
    const base = baseText(
      candidate('sig1=("@path");created=1', SIGNATURE),
      resolverFor({ 'server.request-path': '' })
    );
    expect(base).toBe('"@path": /\n"@signature-params": ("@path");created=1');
  });

  test('an absent path cannot be resolved and fails the build', () => {
    // The evidence carries no request path at all, which is not the same as an
    // empty path, so the base cannot be built rather than being built for the
    // root. A signature captured for one path could otherwise verify on any.
    const base = baseText(
      candidate('sig1=("@path");created=1', SIGNATURE),
      resolverFor({})
    );
    expect(base).toBeNull();
  });

  test('an absent query cannot be resolved and fails the build', () => {
    const base = baseText(
      candidate('sig1=("@query");created=1', SIGNATURE),
      resolverFor({})
    );
    expect(base).toBeNull();
  });

  test('a target uri with no path evidence fails the build', () => {
    const base = baseText(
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
    const base = baseText(
      candidate('sig1=("@query");created=1', SIGNATURE),
      resolverFor({ 'server.request-query': '' })
    );
    expect(base).toBe('"@query": ?\n"@signature-params": ("@query");created=1');
  });

  test('a covered component that cannot be resolved fails the build', () => {
    // A header the element does not accept is never read, so the base cannot be
    // built and the signature will be reported as ComponentUnavailable.
    const base = baseText(
      candidate('sig1=("x-custom");created=1', SIGNATURE),
      resolverFor({ 'header.x-custom': 'anything' })
    );
    expect(base).toBeNull();
  });

  test('a repeated covered component fails the build', () => {
    const base = baseText(
      candidate('sig1=("@method" "@method");created=1', SIGNATURE),
      resolverFor({ 'server.request-method': 'GET' })
    );
    expect(base).toBeNull();
  });

  test('a component with the req parameter is not supported', () => {
    const base = baseText(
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
        const base = baseText(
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

  test('the signed bytes are one for each character of the base', () => {
    expect(Array.from(asciiBytes('a?b'))).toEqual([0x61, 0x3f, 0x62]);
  });

  // U+212A is not ASCII, though its lower case is the letter k.
  test.each(['\u00a0', '\u00e9', '\u212a', '\ud83d\ude00'])(
    'a value holding %j cannot be rebuilt', (character) => {
      const evidence = {
        'header.host': 'agent.example',
        'header.protocol': 'https',
        'server.request-method': 'GET',
        'server.request-path': '/a',
        'server.request-query': 'b',
        'header.signature-agent': '"https://agent.example"'
      };
      for (const [name, key] of [
        ['@authority', 'header.host'],
        ['@scheme', 'header.protocol'],
        ['@method', 'server.request-method'],
        ['@path', 'server.request-path'],
        ['@query', 'server.request-query'],
        ['@target-uri', 'server.request-query'],
        ['@target-uri', 'header.host'],
        ['host', 'header.host'],
        ['signature-agent', 'header.signature-agent']
      ]) {
        const baseOf = (values) => buildSignatureBase(
          candidate(`sig1=("${name}");created=1`, SIGNATURE), resolverFor(values));
        expect(baseOf(evidence).text).not.toBeNull();
        expect(baseOf({ ...evidence, [key]: 'x' + character + 'x' }))
          .toEqual({ text: null, tooLarge: false });
      }
    });
});

describe('The size of a signature base', () => {
  const MAX_BYTES = 64 * 1024;
  // The base of a signature covering @query alone, less the query's own text.
  const QUERY_INPUT = 'sig1=("@query");created=1';
  const FIXED_BYTES =
    '"@query": ?\n"@signature-params": ("@query");created=1'.length;
  const queryOf = (query) => buildSignatureBase(
    candidate(QUERY_INPUT, SIGNATURE),
    resolverFor({ 'server.request-query': query }));

  test('a base of exactly the limit is built', () => {
    const base = queryOf('a'.repeat(MAX_BYTES - FIXED_BYTES));
    expect(base.tooLarge).toBe(false);
    expect(base.text).toHaveLength(MAX_BYTES);
  });

  test('a base one byte over the limit is not built', () => {
    expect(queryOf('a'.repeat(MAX_BYTES - FIXED_BYTES + 1)))
      .toEqual({ text: null, tooLarge: true });
  });

  // A base over the components given, whose '@signature-params' line has the
  // length given.
  const paramsOf = (length, coveredComponents) => buildSignatureBase({
    coveredComponents,
    signatureParams: 'a'.repeat(length - '"@signature-params": '.length)
  }, resolverFor({}));

  test('the parameters alone are built up to the limit', () => {
    const base = paramsOf(MAX_BYTES, []);
    expect(base.tooLarge).toBe(false);
    expect(base.text).toHaveLength(MAX_BYTES);
    expect(paramsOf(MAX_BYTES + 1, [])).toEqual({ text: null, tooLarge: true });
  });

  test('a first component that cannot be rebuilt decides before the parameters',
    () => {
      expect(paramsOf(MAX_BYTES + 1, [{ value: '@query', parameters: [] }]))
        .toEqual({ text: null, tooLarge: false });
    });

  test('a value that is not ASCII is unavailable before its length counts', () => {
    expect(queryOf('\u00e9'.repeat(MAX_BYTES)))
      .toEqual({ text: null, tooLarge: false });
  });

  test('the components after the one that passes the limit are not read', () => {
    const names = Array.from({ length: 700 }, (_, i) => `"@query";p${i}`);
    let resolved = 0;
    const base = buildSignatureBase(
      candidate(`sig1=(${names.join(' ')});created=1`, SIGNATURE),
      () => {
        resolved++;
        return 'a'.repeat(16 * 1024);
      });
    expect(base).toEqual({ text: null, tooLarge: true });
    // The fourth value of 16 KB takes the base past 64 KB.
    expect(resolved).toBe(4);
  });

  test('a base over the limit before a part that cannot be rebuilt is too large',
    () => {
      const base = buildSignatureBase(
        candidate('sig1=("@query" "x-custom");created=1', SIGNATURE),
        resolverFor({ 'server.request-query': 'a'.repeat(MAX_BYTES) }));
      expect(base.tooLarge).toBe(true);
    });

  test('a header covered by many of its members is parsed once', () => {
    jest.isolateModules(() => {
      const parser = require('../structuredFieldParser');
      const parse = jest.spyOn(parser, 'tryParseDictionary');
      const isolated = require('../signatureBase');
      const resolve = isolated.componentResolver(
        () => 'a="1", b="2"', isolated.HEADER_SOURCE);
      const components = candidate(
        'sig1=("signature-agent";key="a" "signature-agent";key="b");created=1',
        SIGNATURE).coveredComponents;
      expect(components.map(resolve)).toEqual(['"1"', '"2"']);
      expect(parse).toHaveBeenCalledTimes(1);
    });
  });
});

describe('The case of a component name', () => {
  test('is exact for a derived component, and ignored for a header', () => {
    const resolve = resolverFor({
      'header.host': 'agent.example', 'header.protocol': 'https'
    });
    const valueOf = (name) => resolve({ value: name, parameters: [] });
    expect(valueOf('@authority')).toBe('agent.example');
    expect(valueOf('@Authority')).toBeNull();
    expect(valueOf('Host')).toBe('agent.example');
  });
});

describe('A host with no name before the port', () => {
  test.each([':443', ':', ':8443', ' :443', '::1'])(
    'gives no @authority and no @target-uri where it is %j', (host) => {
      const resolve = resolverFor({ ...PARITY_EVIDENCE, 'header.host': host });
      expect(resolve({ value: '@authority', parameters: [] })).toBeNull();
      expect(resolve({ value: '@target-uri', parameters: [] })).toBeNull();
    });
});

describe('The white space trimmed from a covered value', () => {
  // The value of each component where `space` is on both sides of each header.
  const valuesWith = (space) => {
    const around = (value) => space + value + space;
    const resolve = resolverFor({
      'header.host': around('agent.example'),
      'header.protocol': around('https'),
      'server.request-path': '/',
      'server.request-query': '',
      'header.signature-agent': around('"https://agent.example"')
    });
    return ['@authority', '@scheme', '@target-uri', 'signature-agent']
      .map((value) => resolve({ value, parameters: [] }));
  };

  test('is spaces and tabs', () => {
    expect(valuesWith(' \t ')).toEqual([
      'agent.example', 'https', 'https://agent.example/', '"https://agent.example"'
    ]);
  });

  test.each(['\u00a0', '\ufeff', '\v'])('is not %j', (space) => {
    const around = (value) => space + value + space;
    expect(valuesWith(space)).toEqual([
      around('agent.example'),
      around('https'),
      around('https') + '://' + around('agent.example') + '/',
      around('"https://agent.example"')
    ]);
  });
});

describe('The sf, bs, and tr parameters', () => {
  const resolve = resolverFor({ ...PARITY_EVIDENCE });
  const NAMES = ['@authority', '@scheme', '@method', '@path', '@query',
    '@target-uri', 'signature-agent'];

  test.each(NAMES)('stop %s being rebuilt', (value) => {
    expect(resolve({ value, parameters: [] })).not.toBeNull();
    for (const parameter of ['sf', 'bs', 'tr']) {
      const component = candidate(
        `sig1=("${value}";${parameter});created=1`, SIGNATURE).coveredComponents[0];
      expect(resolve(component)).toBeNull();
    }
  });
});
