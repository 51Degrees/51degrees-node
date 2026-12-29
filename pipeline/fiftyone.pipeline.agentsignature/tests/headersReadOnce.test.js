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

// Each signature header is read once per request, and its keys and parameters
// are looked up by name.

const mockBuilt = [];
jest.mock('../structuredField', () => {
  const actual = jest.requireActual('../structuredField');
  return {
    ...actual,
    SfDictionary: class extends actual.SfDictionary {
      constructor () {
        super();
        mockBuilt.push(this);
      }
    }
  };
});

const C = require('../constants');
const { evaluate } = require('../outcome');
const { HEADER_SOURCE } = require('../signatureBase');
const { SfDictionary, SfParameter, tryGetParameter } =
  require('../structuredField');
const { tryParseDictionary } = require('../structuredFieldParser');

const NOW = 1000000;
const COUNT = 500;
const names = Array.from({ length: COUNT }, (_, i) => 'k' + i);

beforeEach(() => { mockBuilt.length = 0; });

/**
 * Checks a request whose signatures each cover members of all three headers.
 *
 * @param {number} signatures how many signatures the request has
 * @param {string} agentHeader the Signature-Agent header
 * @returns {Promise<object>} the outcome, and the bases asked for
 */
const check = async (signatures, agentHeader) => {
  const labels = names.slice(0, signatures);
  const covered = '("@authority" "signature-agent";key="a" ' +
    '"signature-agent";key="b" "signature";key="k0" ' +
    '"signature-input";key="k0" "signature-input";key="k0";x)';
  const evidence = {
    'header.host': 'example.com',
    'header.signature': labels.map((label) => label + '=:AAAA:').join(', '),
    'header.signature-input': labels.map((label) => label + '=' + covered +
      `;created=${NOW};expires=${NOW + 60};keyid="k";tag="web-bot-auth"`)
      .join(', '),
    'header.signature-agent': agentHeader
  };
  const lookups = [];
  const outcome = await evaluate({
    signatureText: evidence['header.signature'],
    inputText: evidence['header.signature-input'],
    agentHeader,
    getEvidence: (key) => evidence[key],
    source: HEADER_SOURCE,
    scheme: 'https',
    cache: {
      lookup: async (agent) => {
        lookups.push(agent.label);
        return { pending: true };
      }
    },
    clock: () => NOW * 1000,
    clockSkew: 0,
    maxLifetime: 0,
    allowLegacySignatureAgent: false,
    allowInlineDirectory: false
  });
  return { outcome, lookups };
};

test.each([[1], [2], [3]])(
  'each header is read once for a request with %i signatures',
  async (signatures) => {
    const { outcome, lookups } = await check(
      signatures, 'a="https://a.example", b="https://b.example"');
    // Every signature got as far as the key directory, so its base was built.
    expect(lookups).toEqual(Array(signatures).fill('a'));
    expect(outcome.reason).toBe(C.REASON_DIRECTORY_PENDING);
    expect(mockBuilt.length).toBe(3);
  });

test('each request reads its own headers', async () => {
  await check(1, 'a="https://a.example", b="https://b.example"');
  await check(1, 'a="https://a.example", b="https://b.example"');
  expect(mockBuilt.length).toBe(6);
});

test('a header that cannot be read is Malformed', async () => {
  const { outcome } = await check(1, 'a="https://a.example", !');
  expect(outcome.reason).toBe(C.REASON_MALFORMED);
  expect(outcome.webBotAuth).toBe(true);
});

test('a member is looked up by its key', () => {
  const dictionary = new SfDictionary();
  let reads = 0;
  dictionary.members = new Proxy([], {
    get (target, property) {
      if (typeof property === 'string' && /^\d+$/.test(property)) {
        reads++;
      }
      return Reflect.get(target, property);
    }
  });
  for (const name of names) {
    dictionary.add(name, name);
  }
  for (const name of names) {
    expect(dictionary.tryGetValue(name)).toEqual({ found: true, value: name });
  }
  expect(dictionary.tryGetValue('absent')).toEqual({ found: false, value: null });
  expect(reads).toBeLessThanOrEqual(2 * COUNT);
});

test('a parameter is looked up by its name', () => {
  let reads = 0;
  Object.defineProperty(SfParameter.prototype, 'name', {
    configurable: true,
    get () { reads++; return this.counted; },
    set (value) { this.counted = value; }
  });
  try {
    const parsed = tryParseDictionary('a;' + names.join(';'));
    expect(parsed.value.tryGetValue('a').value.parameters).toHaveLength(COUNT);
    expect(reads).toBe(0);
  } finally {
    delete SfParameter.prototype.name;
  }
});

test('a repeated key or parameter has the last value in the first place', () => {
  const { value } = tryParseDictionary('a=1, b=2;x=1;y=2;x=3, a=4');
  expect(value.members.map(({ key }) => key)).toEqual(['a', 'b']);
  expect(value.count).toBe(2);
  expect(value.tryGetValue('a').value.item.value).toBe(4);
  const { parameters } = value.tryGetValue('b').value;
  expect(parameters.map(({ name }) => name)).toEqual(['x', 'y']);
  expect(tryGetParameter(parameters, 'x').value).toBe(3);
});

test('a key with the name of an object member is only a key', () => {
  expect(tryParseDictionary('a=1').value.tryGetValue('constructor').found)
    .toBe(false);
  expect(tryParseDictionary('constructor=1').value
    .tryGetValue('constructor').value.item.value).toBe(1);
});
