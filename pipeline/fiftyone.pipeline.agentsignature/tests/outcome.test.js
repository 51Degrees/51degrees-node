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

const crypto = require('crypto');
const { evaluate } = require('../outcome');
const { HEADER_SOURCE } = require('../signatureBase');
const { parseDirectory } = require('../keyDirectory');
const { succeeded, failed } = require('../fetcher');

const KEYID = 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U';
const AGENT_HEADER = 'agent1="https://agent.parity.test"';
const SIGNATURE =
  'sig1=:6WV6JpQFIPB6zZW6i2Yoy5NZINQhNgpuFOa2Idlj9BRtGEMQtHVizYFwFAajsevaparNygnl5XVQ8KxOQjkjAA==:';
const PARITY_INPUT =
  'sig1=("@authority" "@method" "@path" "signature-agent";key="agent1");' +
  'created=1735689600;expires=4889289600;' +
  `keyid="${KEYID}";alg="ed25519";nonce="parity-nonce";tag="web-bot-auth"`;
const PARITY_EVIDENCE = {
  'header.host': 'example.com',
  'server.request-method': 'GET',
  'server.request-path': '/articles/rust',
  'server.request-query': '',
  'header.signature-agent': AGENT_HEADER
};
const PARITY_DIRECTORY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}],"purpose":"parity"}';

const okCache = (json = PARITY_DIRECTORY) => ({
  lookup: async () => ({ resolved: succeeded(parseDirectory(json), 0, null) })
});

const ctx = (overrides) => {
  return {
    signatureText: SIGNATURE,
    inputText: PARITY_INPUT,
    agentHeader: AGENT_HEADER,
    getEvidence: (key) => PARITY_EVIDENCE[key],
    source: HEADER_SOURCE,
    scheme: 'https',
    cache: okCache(),
    clock: () => 1735689600000 + 1000,
    clockSkew: 60000,
    maxLifetime: 0,
    allowLegacySignatureAgent: true,
    allowInlineDirectory: false,
    ...overrides
  };
};

// An input header built with the given covered components and parameters.
const input = (components, params) => {
  return `sig1=(${components});${params}`;
};
const VALID_PARAMS =
  `created=1735689600;expires=4889289600;keyid="${KEYID}";` +
  'alg="ed25519";tag="web-bot-auth"';

describe('The verified path', () => {
  test('a real parity signature verifies end to end', async () => {
    const outcome = await evaluate(ctx());
    expect(outcome.status).toBe('Verified');
    expect(outcome.reason).toBe('Verified');
    expect(outcome.keyId).toBe(KEYID);
    expect(outcome.agent).toBe('https://agent.parity.test');
    expect(outcome.algorithm).toBe('ed25519');
    expect(outcome.purpose).toBe('parity');
    expect(outcome.created).toBe(1735689600);
  });
});

describe('Malformed and tag outcomes', () => {
  test('one header without the other is Malformed', async () => {
    const outcome = await evaluate(ctx({ signatureText: undefined }));
    expect(outcome.status).toBe('Invalid');
    expect(outcome.reason).toBe('Malformed');
  });

  test('an unreadable Signature-Agent header is Malformed', async () => {
    const outcome = await evaluate(ctx({ agentHeader: 'a=("https://x")' }));
    expect(outcome.reason).toBe('Malformed');
  });

  test('no web-bot-auth tag is TagMismatch', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        `created=1735689600;expires=4889289600;keyid="${KEYID}";tag="other"`)
    }));
    expect(outcome.status).toBe('Invalid');
    expect(outcome.reason).toBe('TagMismatch');
  });
});

describe('Parameter and time outcomes', () => {
  test('a missing keyid is MissingParameter', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        'created=1735689600;expires=4889289600;tag="web-bot-auth"')
    }));
    expect(outcome.reason).toBe('MissingParameter');
  });

  test('a time outside the representable range is Malformed', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        `created=1;expires=999999999999;keyid="${KEYID}";tag="web-bot-auth"`)
    }));
    expect(outcome.reason).toBe('Malformed');
  });

  test('a signature created in the future is NotYetValid', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        `created=4000000000;expires=4889289600;keyid="${KEYID}";tag="web-bot-auth"`)
    }));
    expect(outcome.reason).toBe('NotYetValid');
  });

  test('an expired signature is Expired', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        `created=900000000;expires=1000000000;keyid="${KEYID}";tag="web-bot-auth"`)
    }));
    expect(outcome.reason).toBe('Expired');
  });

  test('a signature longer than the maximum lifetime is Expired', async () => {
    const outcome = await evaluate(ctx({ maxLifetime: 1000 }));
    expect(outcome.reason).toBe('Expired');
  });
});

describe('A component covered twice', () => {
  // The repeat is checked before anything else about the signature, so it is
  // Malformed whatever else the signature lacks.
  const TWICE = '"@authority" "@authority" "signature-agent";key="agent1"';
  const cases = {
    'no keyid': [TWICE, 'created=1735689600;expires=4889289600;tag="web-bot-auth"'],
    'an expires in the past':
      [TWICE, `created=900000000;expires=1000000000;keyid="${KEYID}";tag="web-bot-auth"`],
    'no covered signature-agent': ['"@authority" "@authority"', VALID_PARAMS],
    'nothing tying it to the request':
      ['"@method" "@method" "signature-agent";key="agent1"', VALID_PARAMS],
    'an identifier that is not a String':
      ['"@authority" x x "signature-agent";key="agent1"', VALID_PARAMS]
  };
  for (const [name, [components, params]] of Object.entries(cases)) {
    test(`is Malformed with ${name}`, async () => {
      const outcome = await evaluate(ctx({ inputText: input(components, params) }));
      expect(outcome.status).toBe('Invalid');
      expect(outcome.reason).toBe('Malformed');
    });
  }
});

describe('Binding and agent outcomes', () => {
  test('no covered Signature-Agent is NoAgent', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority"', VALID_PARAMS)
    }));
    expect(outcome.status).toBe('Unverified');
    expect(outcome.reason).toBe('NoAgent');
  });

  test('a signature bound to nothing is UnboundSignature', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@method" "signature-agent";key="agent1"', VALID_PARAMS)
    }));
    expect(outcome.reason).toBe('UnboundSignature');
  });

  test('an inline directory that is not allowed is InlineDirectory', async () => {
    const inline =
      'a="data:application/http-message-signatures-directory+json;base64,e30="';
    const outcome = await evaluate(ctx({
      agentHeader: inline,
      inputText: input('"@authority" "signature-agent"', VALID_PARAMS)
    }));
    expect(outcome.reason).toBe('InlineDirectory');
  });

  test('a covered component that cannot be rebuilt is ComponentUnavailable', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1" "x-custom"',
        VALID_PARAMS)
    }));
    expect(outcome.reason).toBe('ComponentUnavailable');
  });
});

describe('Directory and key outcomes', () => {
  test('a directory still being fetched is Timeout', async () => {
    const outcome = await evaluate(ctx({
      cache: { lookup: async () => ({ pending: true }) }
    }));
    expect(outcome.status).toBe('Timeout');
    expect(outcome.reason).toBe('DirectoryPending');
  });

  test('a directory that could not be fetched is DirectoryUnavailable', async () => {
    const outcome = await evaluate(ctx({
      cache: { lookup: async () => ({ resolved: failed(0, 'down') }) }
    }));
    expect(outcome.status).toBe('Unverified');
    expect(outcome.reason).toBe('DirectoryUnavailable');
  });

  test('a key the directory does not hold is UnknownKey', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "@method" "@path" "signature-agent";key="agent1"',
        'created=1735689600;expires=4889289600;keyid="withdrawn";' +
        'alg="ed25519";tag="web-bot-auth"')
    }));
    expect(outcome.reason).toBe('UnknownKey');
  });

  test('a key not valid when the signature was created is KeyExpired', async () => {
    const json =
      '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
      '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs","nbf":4000000000}]}';
    const outcome = await evaluate(ctx({ cache: okCache(json) }));
    expect(outcome.reason).toBe('KeyExpired');
  });

  test('an algorithm the element does not verify is UnsupportedAlgorithm', async () => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "@method" "@path" "signature-agent";key="agent1"',
        'created=1735689600;expires=4889289600;' +
        `keyid="${KEYID}";alg="rsa-pss-sha512";tag="web-bot-auth"`)
    }));
    expect(outcome.status).toBe('Unverified');
    expect(outcome.reason).toBe('UnsupportedAlgorithm');
  });

  test('a signature that does not check out is SignatureMismatch', async () => {
    const outcome = await evaluate(ctx({
      getEvidence: (key) =>
        ({ ...PARITY_EVIDENCE, 'server.request-path': '/articles/other' })[key]
    }));
    expect(outcome.status).toBe('Invalid');
    expect(outcome.reason).toBe('SignatureMismatch');
  });
});

describe('The public exponent of an RSA key', () => {
  const { buildSignatureBase, componentResolver, asciiBytes } =
    require('../signatureBase');
  const { tryBuildCandidates } = require('../signatureInput');
  const { tryParseDictionary } = require('../structuredFieldParser');

  // A key with the exponent, and a request signed with it that names it.
  const signedWith = (kid, publicExponent) => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa',
      { modulusLength: 2048, publicExponent });
    const inputText = input(
      '"@authority" "@method" "@path" "signature-agent";key="agent1"',
      `created=1735689600;expires=4889289600;keyid="${kid}";` +
      'alg="rsa-pss-sha512";tag="web-bot-auth"');
    // The base does not hold the signature, so any will do to build it.
    const candidate = tryBuildCandidates(
      tryParseDictionary(inputText).value,
      tryParseDictionary(SIGNATURE).value).value[0];
    const base = buildSignatureBase(candidate, componentResolver(
      (key) => PARITY_EVIDENCE[key], HEADER_SOURCE, 'https'));
    const signature = crypto.sign('sha512', asciiBytes(base.text), {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });
    return {
      jwk: { ...publicKey.export({ format: 'jwk' }), kid },
      request: {
        inputText,
        signatureText: `sig1=:${signature.toString('base64')}:`
      }
    };
  };
  const accepted = signedWith('accepted', 65537);
  const notAccepted = signedWith('not-accepted', 2147483649);
  const read = ({ request }, ...keys) => evaluate(ctx({
    ...request,
    cache: okCache(JSON.stringify({ keys: keys.map(({ jwk }) => jwk) }))
  }));

  test('a key with 65537 is Verified', async () => {
    const outcome = await read(accepted, accepted);
    expect(outcome.status).toBe('Verified');
    expect(outcome.reason).toBe('Verified');
  });

  test('a key with an exponent not accepted is SignatureMismatch', async () => {
    const outcome = await read(notAccepted, notAccepted);
    expect(outcome.status).toBe('Invalid');
    expect(outcome.reason).toBe('SignatureMismatch');
    expect(outcome.algorithm).toBe('rsa-pss-sha512');
  });

  test('the other key of the same directory is still Verified', async () => {
    const outcome = await read(accepted, notAccepted, accepted);
    expect(outcome.status).toBe('Verified');
    expect((await read(notAccepted, notAccepted, accepted)).reason)
      .toBe('SignatureMismatch');
  });
});

describe('Card properties', () => {
  const CARD = {
    clientName: 'Agent',
    productToken: 'AgentBot',
    clientId: 'https://agent.parity.test/card',
    purpose: 'search'
  };
  const cardCache = (json, card) => ({
    lookup: async () => ({ resolved: succeeded(parseDirectory(json), 0, null, card) })
  });

  test('a card fills the name, product token and card address', async () => {
    const outcome = await evaluate(ctx({ cache: cardCache(PARITY_DIRECTORY, CARD) }));
    expect(outcome.status).toBe('Verified');
    expect(outcome.name).toBe('Agent');
    expect(outcome.productToken).toBe('AgentBot');
    expect(outcome.cardUrl).toBe('https://agent.parity.test/card');
    // The directory gave a purpose, so the card's is not used.
    expect(outcome.purpose).toBe('parity');
  });

  test('the card purpose is used where the directory gives none', async () => {
    const noPurpose =
      '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
      '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}';
    const outcome = await evaluate(ctx({ cache: cardCache(noPurpose, CARD) }));
    expect(outcome.status).toBe('Verified');
    expect(outcome.purpose).toBe('search');
  });
});

describe('One wait budget across a request', () => {
  // A request waits for its fetches for one budget in total, counted from when
  // it starts waiting, across the directory, the card and every signature, so
  // three signatures never wait three budgets. The budget passed to each wait
  // is the time left to the shared deadline, which the mock clock advances as
  // each wait is taken.
  const START = 1735689600000 + 1000;
  const WAIT_BUDGET = 1000;

  test('the directory and the card share one wait budget', async () => {
    let now = START;
    const budgets = {};
    const cache = {
      lookup: async (agent, budget) => {
        budgets.directory = budget;
        now += 400;
        return { resolved: succeeded(parseDirectory(PARITY_DIRECTORY), 0, null) };
      }
    };
    const findCardInRegistries = async (keyUrl, budget) => {
      budgets.card = budget;
      now += 300;
      return null;
    };
    await evaluate(ctx({
      cache,
      monotonicClock: () => now,
      waitDeadline: START + WAIT_BUDGET,
      findCardInRegistries
    }));
    // The directory wait gets the whole budget; the card wait gets what is left
    // after the 400 ms the directory took, not a fresh budget of its own.
    expect(budgets.directory).toBe(1000);
    expect(budgets.card).toBe(600);
  });

  test('a second signature does not get a fresh budget', async () => {
    let now = START;
    const seen = [];
    const cache = {
      lookup: async (agent, budget) => {
        seen.push(budget);
        now += 400;
        return { resolved: failed(0, 'the directory could not be read') };
      }
    };
    const secondInput =
      'sig2=("@authority" "@method" "@path" "signature-agent";key="agent1");' +
      'created=1735689600;expires=4889289600;' +
      `keyid="${KEYID}";alg="ed25519";nonce="second";tag="web-bot-auth"`;
    const secondSignature =
      'sig2=:' + Buffer.alloc(64, 7).toString('base64') + ':';
    await evaluate(ctx({
      cache,
      monotonicClock: () => now,
      waitDeadline: START + WAIT_BUDGET,
      signatureText: SIGNATURE + ', ' + secondSignature,
      inputText: PARITY_INPUT + ', ' + secondInput
    }));
    // Both tagged signatures wait, sharing the one deadline, so the second is
    // bounded by what the first left, not a fresh budget.
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(1000);
    expect(seen[1]).toBe(600);
  });
});

describe('Parameters written as a Token in place of a String', () => {
  // RFC 9421 sections 2.3 and 2.1.2 make tag, alg, nonce and a component's key
  // Strings, so the same text written as a Token is not the parameter.
  const PARITY_COMPONENTS =
    '"@authority" "@method" "@path" "signature-agent";key="agent1"';

  test('a tag is not the Web Bot Auth tag', async () => {
    const outcome = await evaluate(ctx({
      inputText: PARITY_INPUT.replace('tag="web-bot-auth"', 'tag=web-bot-auth')
    }));
    expect(outcome.status).toBe('Invalid');
    expect(outcome.reason).toBe('TagMismatch');
  });

  test('an alg is absent, so an RSA key that names none settles none', async () => {
    const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'rsa-key' };
    const params = 'created=1735689600;expires=4889289600;keyid="rsa-key";' +
      'tag="web-bot-auth"';
    const cache = okCache(JSON.stringify({ keys: [jwk] }));
    const asToken = await evaluate(ctx({
      cache,
      inputText: input(PARITY_COMPONENTS, params + ';alg=rsa-pss-sha512')
    }));
    expect(asToken.status).toBe('Unverified');
    expect(asToken.reason).toBe('UnsupportedAlgorithm');
    // The String names the algorithm, so the signature is checked.
    const asString = await evaluate(ctx({
      cache,
      inputText: input(PARITY_COMPONENTS, params + ';alg="rsa-pss-sha512"')
    }));
    expect(asString.reason).toBe('SignatureMismatch');
  });

  test('a nonce has no value', async () => {
    const outcome = await evaluate(ctx({
      inputText: PARITY_INPUT.replace('nonce="parity-nonce"', 'nonce=parity-nonce')
    }));
    expect(outcome.nonce).toBeNull();
  });

  test('a signature-agent key names no agent', async () => {
    const outcome = await evaluate(ctx({
      inputText: PARITY_INPUT.replace('key="agent1"', 'key=agent1')
    }));
    expect(outcome.status).toBe('Unverified');
    expect(outcome.reason).toBe('NoAgent');
  });

  for (const header of ['signature', 'signature-input']) {
    test(`a ${header} key names no member to rebuild`, async () => {
      const evaluateKey = (key) => {
        const inputText = input(
          `"@authority" "signature-agent";key="agent1" "${header}";key=${key}`,
          VALID_PARAMS);
        const evidence = {
          ...PARITY_EVIDENCE,
          'header.signature': SIGNATURE,
          'header.signature-input': inputText
        };
        return evaluate(ctx({ inputText, getEvidence: (name) => evidence[name] }));
      };
      expect((await evaluateKey('sig1')).reason).toBe('ComponentUnavailable');
      // The String names the member, so the base is built and checked.
      expect((await evaluateKey('"sig1"')).reason).toBe('SignatureMismatch');
    });
  }
});

describe('The wait for a registry card', () => {
  const START = 1735689600000 + 1000;
  const WAIT_BUDGET = 1000;
  const CARD = {
    clientName: 'Agent', productToken: null, clientId: 'https://a.test/card', purpose: null
  };
  // Two tagged signatures, where the first agent's directory lacks its key and
  // the second is the parity signature with a directory that holds it.
  const FIRST = 'sig0=("@authority" "signature-agent";key="agent0");' +
    'created=1735689600;expires=4889289600;keyid="withdrawn";tag="web-bot-auth"';
  const twoSignatures = (overrides) => {
    const agentHeader = 'agent0="https://first.parity.test", ' + AGENT_HEADER;
    const evidence = { ...PARITY_EVIDENCE, 'header.signature-agent': agentHeader };
    return ctx({
      signatureText:
        'sig0=:' + Buffer.alloc(64, 7).toString('base64') + ':, ' + SIGNATURE,
      inputText: FIRST + ', ' + PARITY_INPUT,
      agentHeader,
      getEvidence: (key) => evidence[key],
      waitDeadline: START + WAIT_BUDGET,
      ...overrides
    });
  };

  test('comes after every signature\'s directory, for the outcome reported',
    async () => {
      let now = START;
      const waits = [];
      const outcome = await evaluate(twoSignatures({
        monotonicClock: () => now,
        cache: {
          lookup: async (agent, budget) => {
            waits.push(['directory', agent.label, budget]);
            now += 100;
            return { resolved: succeeded(parseDirectory(PARITY_DIRECTORY), 0, null) };
          }
        },
        // A registry that does not answer takes all the time it is given.
        findCardInRegistries: async (keyUrl, budget) => {
          waits.push(['card', new URL(keyUrl).hostname, budget]);
          now += budget;
          return null;
        }
      }));
      expect(outcome.status).toBe('Verified');
      expect(outcome.name).toBeNull();
      expect(waits).toEqual([
        ['directory', 'agent0', 1000],
        ['directory', 'agent1', 900],
        ['card', 'agent.parity.test', 800]
      ]);
    });

  test('describes the first signature where none verifies', async () => {
    const outcome = await evaluate(ctx({
      inputText: PARITY_INPUT.replace(KEYID, 'withdrawn'),
      findCardInRegistries: async () => CARD
    }));
    expect(outcome.reason).toBe('UnknownKey');
    expect(outcome.name).toBe('Agent');
  });

  test('is not made where no directory was read', async () => {
    const findCardInRegistries = jest.fn();
    await evaluate(ctx({
      cache: { lookup: async () => ({ resolved: failed(0, 'down') }) },
      findCardInRegistries
    }));
    expect(findCardInRegistries).not.toHaveBeenCalled();
  });
});

describe('A P-256 key in the directory', () => {
  const { publicKey, privateKey } =
    crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'ec' };
  const PARAMS = '("@authority" "signature-agent";key="agent1");' +
    'created=1735689600;expires=4889289600;keyid="ec";tag="web-bot-auth"';
  const signature = crypto.sign('sha256', Buffer.from(
    '"@authority": example.com\n' +
    '"signature-agent";key="agent1": "https://agent.parity.test"\n' +
    '"@signature-params": ' + PARAMS),
  { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64');
  const outcomeOf = (key, parameters = '') => evaluate(ctx({
    signatureText: `sig1=:${signature}:`,
    inputText: 'sig1=' + PARAMS + parameters,
    cache: {
      lookup: async () => ({
        resolved: succeeded(parseDirectory(JSON.stringify({ keys: [key] })), 0, null)
      })
    }
  }));

  test('verifies the signature made with it', async () => {
    expect((await outcomeOf(jwk)).status).toBe('Verified');
  });

  test('is Invalid with a coordinate longer than 32 bytes', async () => {
    const x = Buffer.concat([Buffer.alloc(1), Buffer.from(jwk.x, 'base64url')]);
    const outcome = await outcomeOf({ ...jwk, x: x.toString('base64url') });
    expect(outcome.status).toBe('Invalid');
    expect(outcome.reason).toBe('SignatureMismatch');
  });

  test.each([
    ['p-256', '', ['Invalid', 'SignatureMismatch']],
    ['p-256', ';alg="ecdsa-p256-sha256"', ['Invalid', 'SignatureMismatch']],
    ['P-384', '', ['Unverified', 'UnsupportedAlgorithm']],
    ['P-384', ';alg="ecdsa-p256-sha256"', ['Unverified', 'UnsupportedAlgorithm']]
  ])('with crv %s and parameters "%s" is %j', async (crv, parameters, expected) => {
    const outcome = await outcomeOf({ ...jwk, crv }, parameters);
    expect([outcome.status, outcome.reason]).toEqual(expected);
  });
});

describe('White space around a covered value', () => {
  // RFC 9110 section 5.6.3 has only spaces and tabs around a header value.
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'own' };
  const PARAMS = '("@authority" "@scheme" "signature-agent";key="agent1");' +
    'created=1735689600;expires=4889289600;keyid="own";tag="web-bot-auth"';
  const signature = crypto.sign(null, Buffer.from(
    '"@authority": example.com\n' +
    '"@scheme": https\n' +
    '"signature-agent";key="agent1": "https://agent.parity.test"\n' +
    '"@signature-params": ' + PARAMS), privateKey).toString('base64');
  const outcomeWith = (host) => evaluate(ctx({
    signatureText: `sig1=:${signature}:`,
    inputText: 'sig1=' + PARAMS,
    getEvidence: (key) =>
      key === 'header.host' ? host : PARITY_EVIDENCE[key],
    cache: {
      lookup: async () => ({
        resolved: succeeded(parseDirectory(JSON.stringify({ keys: [jwk] })), 0, null)
      })
    }
  }));

  test('is trimmed where it is a space or a tab', async () => {
    expect((await outcomeWith(' \texample.com\t ')).status).toBe('Verified');
  });

  test('is part of the value where it is any other character', async () => {
    expect((await outcomeWith('example.com\v')).reason).toBe('SignatureMismatch');
    // One outside ASCII cannot be in a signature base.
    const outcome = await outcomeWith('example.com\u00a0');
    expect(outcome.status).toBe('Unverified');
    expect(outcome.reason).toBe('ComponentUnavailable');
  });
});

describe('A time outside the range that can be held', () => {
  const timesOf = async (created, expires) => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        `created=${created};expires=${expires};keyid="${KEYID}";tag="web-bot-auth"`)
    }));
    expect(outcome.reason).toBe('Malformed');
    return [outcome.created, outcome.expires];
  };

  test('in expires leaves created reported', async () => {
    expect(await timesOf(1735689600, 253402300800)).toEqual([1735689600, null]);
    expect(await timesOf(1735689600, -62135596801)).toEqual([1735689600, null]);
  });

  test('in created leaves neither reported', async () => {
    expect(await timesOf(253402300800, 1735689600)).toEqual([null, null]);
  });
});

describe('A key whose type or curve is not named as registered', () => {
  // The names of RFC 7518 and RFC 8037 have a case, so these are not the
  // Ed25519 key they look like.
  const [KEY] = JSON.parse(PARITY_DIRECTORY).keys;
  test.each([
    ['no crv', { crv: undefined }],
    ['crv in another case', { crv: 'ed25519' }],
    ['kty in another case', { kty: 'okp' }]
  ])('with %s is a SignatureMismatch', async (name, members) => {
    const outcome = await evaluate(ctx({
      inputText: input('"@authority" "signature-agent";key="agent1"',
        VALID_PARAMS.replace(KEYID, KEY.kid)),
      cache: okCache(JSON.stringify({ keys: [{ ...KEY, ...members }] }))
    }));
    expect([outcome.status, outcome.reason]).toEqual(['Invalid', 'SignatureMismatch']);
  });
});

describe('The registry reads that are due are started', () => {
  const agentIs = (value) => ({ agentHeader: `agent1=${value}` });

  test.each([
    ['by a directory', 1, 'Verified', {}],
    ['by a jwks_uri', 1, 'Verified',
      agentIs('"https://agent.parity.test/keys";type=jwks_uri')],
    ['before the signature is found not to cover the request', 1, 'UnboundSignature',
      { inputText: input('"signature-agent";key="agent1"', VALID_PARAMS) }],
    ['but not by a cimd card', 0, 'Verified',
      agentIs('"https://agent.parity.test/card";type=cimd')],
    ['but not by an inline directory', 0, 'InlineDirectory', agentIs(
      '"data:application/http-message-signatures-directory+json;base64,e30="')],
    ['but not by a signature that has expired', 0, 'Expired',
      { clock: () => 4889289600000 + 3600000 }]
  ])('%s', async (_, starts, reason, given) => {
    const startRegistryReads = jest.fn();
    const outcome = await evaluate(ctx({ ...given, startRegistryReads }));
    expect(outcome.reason).toBe(reason);
    expect(startRegistryReads).toHaveBeenCalledTimes(starts);
  });
});
