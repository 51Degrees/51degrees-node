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
const { performance } = require('perf_hooks');
const core = require('fiftyone.pipeline.core');
const { AspectDataDictionary } = require('fiftyone.pipeline.engines');
const AgentSignatureElement = require('../agentSignatureElement');
const { parseDirectory } = require('../keyDirectory');
const { succeeded } = require('../fetcher');

// A Signature header whose one member carries sixty-four bytes under 'sig1'.
const SIGNATURE = 'sig1=:' + Buffer.alloc(64, 1).toString('base64') + ':';
// A Signature-Input header for 'sig1' covering @authority with the given tag,
// but no expires, so a tagged signature reaches a determinate outcome with no
// network: it still marks a crawler.
const INPUT = (tag) =>
  `sig1=("@authority");created=1700000000;keyid="k1";tag="${tag}"`;

// The RFC 9421 appendix B.1.4 parity fixture: a real Ed25519 signature, the
// request it signs, and the directory that holds its key.
const KEYID = 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U';
const PARITY_SIGNATURE =
  'sig1=:6WV6JpQFIPB6zZW6i2Yoy5NZINQhNgpuFOa2Idlj9BRtGEMQtHVizYFwFAajsevaparNygnl5XVQ8KxOQjkjAA==:';
const PARITY_INPUT =
  'sig1=("@authority" "@method" "@path" "signature-agent";key="agent1");' +
  'created=1735689600;expires=4889289600;' +
  `keyid="${KEYID}";alg="ed25519";nonce="parity-nonce";tag="web-bot-auth"`;
const PARITY_DIRECTORY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}],"purpose":"parity"}';
const PARITY_EVIDENCE = {
  'header.signature': PARITY_SIGNATURE,
  'header.signature-input': PARITY_INPUT,
  'header.signature-agent': 'agent1="https://agent.parity.test"',
  'header.host': 'example.com',
  'header.protocol': 'https',
  'server.request-method': 'GET',
  'server.request-path': '/articles/rust',
  'server.request-query': ''
};
const parityCache = () => ({
  lookup: async () => ({ resolved: succeeded(parseDirectory(PARITY_DIRECTORY), 0, null) })
});

// A stand-in device element that writes an IsCrawler property defaulting to
// false, so a shared write can be seen to override it.
const deviceElement = () => new core.FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { IsCrawler: new core.AspectPropertyValue(null, false) }
    }));
  }
});

// A device element whose data is held in AspectData, as on-premise and cloud
// device detection hold theirs, so the shared write is proven on the kind of
// data it reaches in production, not only on the core dictionary stand-in.
const aspectDeviceElement = () => new core.FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new AspectDataDictionary({
      flowElement: this,
      contents: { iscrawler: new core.AspectPropertyValue(null, false) }
    }));
  }
});

const build = (...elements) => {
  let builder = new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    suppressProcessExceptions: true
  });
  for (const element of elements) {
    builder = builder.add(element);
  }
  return builder.build();
};

const run = async (evidence, elements) => {
  const flowData = build(...elements).createFlowData();
  for (const key of Object.keys(evidence)) {
    flowData.evidence.add(key, evidence[key]);
  }
  await flowData.process();
  return flowData;
};

const isCrawler = (flowData) => {
  const device = flowData.tryGet('device');
  if (device === undefined) {
    return undefined;
  }
  const value = device.get('IsCrawler');
  if (value !== null && typeof value === 'object' && 'hasValue' in value) {
    return value.hasValue ? value.value : undefined;
  }
  return value;
};

const propertyOf = (flowData, name) => {
  const value = flowData.get('agent-signature').get(name);
  return value.hasValue ? value.value : null;
};
const statusOf = (flowData) => propertyOf(flowData, 'agentsignature');
const reasonOf = (flowData) => propertyOf(flowData, 'agentsignaturereason');
const errorKeys = (flowData) => Object.keys(flowData.errors);

describe('Agent signature element sets IsCrawler', () => {
  test('a web-bot-auth signature marks a crawler whatever the outcome', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE,
        'header.signature-input': INPUT('web-bot-auth')
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(isCrawler(flowData)).toBe(true);
    // No expires, so the outcome is a determinate failure, but it is a crawler.
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('MissingParameter');
  });

  test('a crawler is marked on AspectData device data, as in production',
    async () => {
      const flowData = await run(
        {
          'header.signature': SIGNATURE,
          'header.signature-input': INPUT('web-bot-auth')
        },
        [aspectDeviceElement(), new AgentSignatureElement()]
      );
      expect(errorKeys(flowData)).toEqual([]);
      const value = flowData.get('device').get('iscrawler');
      // The write is read back through AspectData.get, wrapped as device
      // detection wraps its own values.
      expect(value.hasValue).toBe(true);
      expect(value.value).toBe(true);
    });

  test('no signature headers leave IsCrawler false and report Absent', async () => {
    const flowData = await run(
      {},
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Absent');
  });

  test('non-string signature evidence does not fail the request', async () => {
    // A form parser or hand-added evidence could put a value of another type
    // under a signature key, and reading it must not throw.
    const flowData = await run(
      {
        'header.signature': ['one', 'two'],
        'header.signature-input': 12345,
        'header.signature-agent': { not: 'a string' }
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(statusOf(flowData)).toBe('Absent');
    expect(isCrawler(flowData)).toBe(false);
  });

  test('a signature with another tag leaves IsCrawler false', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE,
        'header.signature-input': INPUT('other')
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('TagMismatch');
  });

  test('one header alone is Malformed and does not set IsCrawler', async () => {
    const flowData = await run(
      { 'header.signature-input': INPUT('web-bot-auth') },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('Malformed');
  });

  test('a Signature-Agent header alone reports Absent', async () => {
    const flowData = await run(
      { 'header.signature-agent': '"https://agent.example"' },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Absent');
  });

  test('a web-bot-auth signature in a mismatched pair still marks a crawler',
    async () => {
      // Signature-Input names two signatures and Signature names one, so the
      // pair cannot be built and the request is Malformed. One of the two is a
      // web-bot-auth signature whose label is in Signature, so it is a crawler.
      const twoInput = INPUT('web-bot-auth') +
        ', sig2=("@authority");created=1700000000;keyid="k2";tag="other"';
      const flowData = await run(
        {
          'header.signature': SIGNATURE,
          'header.signature-input': twoInput
        },
        [deviceElement(), new AgentSignatureElement()]
      );
      expect(statusOf(flowData)).toBe('Invalid');
      expect(reasonOf(flowData)).toBe('Malformed');
      expect(isCrawler(flowData)).toBe(true);
    });

  test('a malformed Signature-Agent header still marks a crawler', async () => {
    // The request carries a web-bot-auth signature, so it is a crawler
    // whatever the outcome, even where the Signature-Agent header cannot be
    // read and the signature is reported Malformed.
    const flowData = await run(
      {
        'header.signature': SIGNATURE,
        'header.signature-input': INPUT('web-bot-auth'),
        'header.signature-agent': 'agent1="http://insecure.example"'
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(true);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('Malformed');
  });

  test('the legacy Signature-Agent form is read by default', () => {
    // The .NET package reads the bare quoted string form by default, so this
    // package does too, for the same rule in every language.
    expect(new AgentSignatureElement().allowLegacySignatureAgent).toBe(true);
  });

  test('a parallel group does not error a signed request', async () => {
    const pipeline = new core.PipelineBuilder({
      addJavaScriptBuilder: false,
      suppressProcessExceptions: true
    }).add(deviceElement()).addParallel([new AgentSignatureElement()]).build();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.signature', SIGNATURE);
    flowData.evidence.add('header.signature-input', INPUT('web-bot-auth'));
    await flowData.process();
    expect(errorKeys(flowData)).toEqual([]);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(isCrawler(flowData)).toBe(false);
  });

  test('with no device element the element runs, reports, and adds no error', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE,
        'header.signature-input': INPUT('web-bot-auth')
      },
      [new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(isCrawler(flowData)).toBeUndefined();
    expect(statusOf(flowData)).toBe('Invalid');
  });
});

describe('Agent signature element warns of its place when built', () => {
  // Each layout is a list of steps, where a list is a parallel group, of the
  // agent signature element, the device element and one unrelated element.
  const layoutWarnings = async (layout) => {
    const make = {
      agent: () => new AgentSignatureElement(),
      device: deviceElement,
      other: () => new core.FlowElement({ dataKey: 'other' })
    };
    const builder = new core.PipelineBuilder({ addJavaScriptBuilder: false });
    for (const step of layout) {
      if (Array.isArray(step)) {
        builder.addParallel(step.map((name) => make[name]()));
      } else {
        builder.add(make[step]());
      }
    }
    const warnings = [];
    const pipeline = builder.build();
    pipeline.on('warn', (message) => warnings.push(message));
    // The warning needs no request, and is written once the pipeline is built.
    await new Promise((resolve) => setImmediate(resolve));
    return warnings;
  };

  test.each([
    [['agent', 'device'], 'Device Detection comes after it'],
    [['agent', ['device', 'other']], 'Device Detection comes after it'],
    [[['agent', 'other'], 'device'], 'Device Detection comes after it'],
    [[['other'], 'agent', 'device'], 'Device Detection comes after it'],
    [[['agent', 'device']], 'it is in a parallel group'],
    [['device', ['agent', 'other']], 'it is in a parallel group']
  ])('%j is built and writes one warning', async (layout, text) => {
    const warnings = await layoutWarnings(layout);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(text);
  });

  test.each([
    [['device', 'agent']],
    [[['device', 'other'], 'agent']],
    [['device', 'agent', 'other']],
    [['agent']],
    [[['agent', 'other']]]
  ])('%j writes no warning', async (layout) => {
    expect(await layoutWarnings(layout)).toEqual([]);
  });

  test('device data that is not there to set writes no warning', async () => {
    // The device element ran first and added no data, so the place is right.
    const empty = new core.FlowElement({ dataKey: 'device' });
    const pipeline = build(empty, new AgentSignatureElement());
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.signature', SIGNATURE);
    flowData.evidence.add('header.signature-input', INPUT('web-bot-auth'));
    await flowData.process();
    expect(warnings).toEqual([]);
  });

  test('device data that does not give back the value set is warned of once',
    async () => {
      // Element data whose get does not look for a value another element set,
      // as an engines package from an earlier release reads its own.
      class OwnValuesOnly extends core.ElementDataDictionary {
        get (key) {
          return this.getInternal(key);
        }
      }
      const device = new core.FlowElement({
        dataKey: 'device',
        processInternal: function (flowData) {
          flowData.setElementData(new OwnValuesOnly({
            flowElement: this,
            contents: { IsCrawler: new core.AspectPropertyValue(null, false) }
          }));
        }
      });
      const pipeline = build(device, new AgentSignatureElement());
      const warnings = [];
      pipeline.on('warn', (message) => warnings.push(message));
      for (let i = 0; i < 2; i++) {
        const flowData = pipeline.createFlowData();
        flowData.evidence.add('header.signature', SIGNATURE);
        flowData.evidence.add('header.signature-input', INPUT('web-bot-auth'));
        await flowData.process();
      }
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('same release');
    });
});

describe('Agent signature element validates its options', () => {
  test('numeric options given as strings are coerced to numbers', () => {
    // A configuration read from text can give a number as a string, which must
    // not be used as it is: a string clock skew would disable the expiry check.
    const element = new AgentSignatureElement({
      clockSkew: '1000',
      fetchTimeout: '50',
      waitBudget: '20'
    });
    expect(element.clockSkew).toBe(1000);
    expect(element.fetchTimeout).toBe(50);
    expect(element.waitBudget).toBe(20);
  });

  const PERIODS = ['cacheLifetime', 'negativeCacheLifetime', 'waitBudget',
    'fetchTimeout', 'clockSkew', 'maxLifetime'];
  const YEAR = 365 * 24 * 60 * 60 * 1000;

  test.each(PERIODS)('a %s that cannot be used is refused', (name) => {
    for (const value of [-1, '-1', YEAR + 1, Infinity, NaN, 'soon', '', true, {}]) {
      expect(() => new AgentSignatureElement({ [name]: value }))
        .toThrow(new RegExp(`'${name}'.*period`));
    }
  });

  test.each(PERIODS)('a %s from zero to a year is used', (name) => {
    for (const value of [0, '1000', YEAR]) {
      expect(() => new AgentSignatureElement({ [name]: value })).not.toThrow();
    }
  });

  test.each(['cacheSize', 'maxResponseBytes'])(
    'a %s below one is refused', (name) => {
      for (const value of [0, -1, NaN, Infinity, 'many']) {
        expect(() => new AgentSignatureElement({ [name]: value }))
          .toThrow(new RegExp(`'${name}'.*size`));
      }
      expect(() => new AgentSignatureElement({ [name]: '1' })).not.toThrow();
    });

  test('an option that is not set uses its default', () => {
    const element = new AgentSignatureElement({
      clockSkew: undefined, fetchTimeout: null
    });
    expect(element.clockSkew).toBe(60000);
    expect(element.fetchTimeout).toBe(5000);
  });

  test('a wait longer than a timer can run is still a wait', async () => {
    // A Node timer set for longer than it can run fires at once.
    let answer;
    const element = new AgentSignatureElement({
      httpClient: { get: () => new Promise((resolve) => { answer = resolve; }) },
      clock: () => 1735689600000 + 1000,
      waitBudget: YEAR,
      fetchTimeout: YEAR
    });
    const processed = run(PARITY_EVIDENCE, [element]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    answer({
      status: 200,
      url: 'https://agent.parity.test/.well-known/http-message-signatures-directory',
      headers: [['Content-Type', 'application/http-message-signatures-directory+json']],
      body: Buffer.from(PARITY_DIRECTORY)
    });
    expect(statusOf(await processed)).toBe('Verified');
  });

  test('a single registry given as a string is read', () => {
    const element = new AgentSignatureElement({
      registries: 'https://registry.example/cards'
    });
    expect(element.registries).toEqual(['https://registry.example/cards']);
  });

  test('a flag given as a string is read', () => {
    expect(new AgentSignatureElement({ allowLegacySignatureAgent: 'false' })
      .allowLegacySignatureAgent).toBe(false);
    expect(new AgentSignatureElement({ allowInlineDirectory: 'true' })
      .allowInlineDirectory).toBe(true);
  });
});

describe('Agent signature element verifies a real signature', () => {
  test('the parity signature reports Verified and marks a crawler', async () => {
    const element = new AgentSignatureElement({
      cache: parityCache(),
      clock: () => 1735689600000 + 1000
    });
    const flowData = await run(PARITY_EVIDENCE, [deviceElement(), element]);
    expect(errorKeys(flowData)).toEqual([]);
    expect(statusOf(flowData)).toBe('Verified');
    expect(reasonOf(flowData)).toBe('Verified');
    expect(isCrawler(flowData)).toBe(true);
    expect(propertyOf(flowData, 'agentsignaturekeyid')).toBe(KEYID);
    expect(propertyOf(flowData, 'agentsignatureagent')).toBe('https://agent.parity.test');
    expect(propertyOf(flowData, 'agentsignaturecreated'))
      .toEqual(new Date('2025-01-01T00:00:00Z'));
    expect(propertyOf(flowData, 'agentsignatureexpires'))
      .toEqual(new Date(4889289600 * 1000));
    expect(propertyOf(flowData, 'agentsignaturepurpose')).toBe('parity');
  });

  test('reads the request line from the request view, as a real request gives it',
    async () => {
      // A real request made through Evidence.addFromRequest carries the method,
      // path and query on the server.http-request view, not as evidence get
      // reads directly, so the element must read them from the view or a
      // signature covering them is never rebuildable.
      const element = new AgentSignatureElement({
        cache: parityCache(),
        clock: () => 1735689600000 + 1000
      });
      const flowData = build(deviceElement(), element).createFlowData();
      flowData.evidence.addFromRequest({
        method: 'GET',
        url: '/articles/rust',
        connection: { encrypted: true },
        headers: {
          signature: PARITY_SIGNATURE,
          'signature-input': PARITY_INPUT,
          'signature-agent': 'agent1="https://agent.parity.test"',
          host: 'example.com'
        }
      });
      await flowData.process();
      expect(errorKeys(flowData)).toEqual([]);
      expect(statusOf(flowData)).toBe('Verified');
      expect(isCrawler(flowData)).toBe(true);
    });

  test('without a reachable directory a real signature is Unverified', async () => {
    const element = new AgentSignatureElement({
      // A client that reaches nothing stands in for a deployment with no
      // outbound access, so the test needs no network of its own.
      httpClient: { get: () => Promise.reject(new Error('no network')) },
      clock: () => 1735689600000 + 1000,
      waitBudget: 20,
      fetchTimeout: 50
    });
    const flowData = await run(PARITY_EVIDENCE, [deviceElement(), element]);
    expect(errorKeys(flowData)).toEqual([]);
    // The no-network client rejects, so the directory is unavailable; the
    // request is still marked a crawler.
    expect(statusOf(flowData)).toBe('Unverified');
    expect(reasonOf(flowData)).toBe('DirectoryUnavailable');
    expect(isCrawler(flowData)).toBe(true);
  });

  test.each([
    [1024, 'Verified', 'Verified'],
    [64 * 1024 + 1, 'Unverified', 'DirectoryUnavailable']
  ])('a directory signed over no component with a base of %i bytes gives %s, %s',
    async (length, status, reason) => {
      const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
      const body = JSON.stringify({
        keys: [
          ...JSON.parse(PARITY_DIRECTORY).keys,
          { ...publicKey.export({ format: 'jwk' }), kid: 'directory' }
        ]
      });
      // The '@signature-params' line is the whole base, and has the length
      // given.
      const name = '"@signature-params": ';
      const start = name + '();keyid="directory";' +
        'tag="http-message-signatures-directory";nonce="';
      const base = start.padEnd(length - 1, 'a') + '"';
      const signature = crypto.sign(null, Buffer.from(base), privateKey);
      const element = new AgentSignatureElement({
        httpClient: {
          get: async ({ url }) => ({
            status: 200,
            url,
            headers: [
              ['Content-Type', 'application/http-message-signatures-directory+json'],
              ['Signature-Input', 'sig1=' + base.slice(name.length)],
              ['Signature', 'sig1=:' + signature.toString('base64') + ':']
            ],
            body
          })
        },
        clock: () => 1735689600000 + 1000
      });
      const flowData = await run(PARITY_EVIDENCE, [element]);
      expect(errorKeys(flowData)).toEqual([]);
      expect([statusOf(flowData), reasonOf(flowData)]).toEqual([status, reason]);
    });
});

describe('Agent signature element follows the specification rulings', () => {
  test('a key id written as a Token is read as absent', async () => {
    // RFC 9421 section 2.3 makes keyid a String. Written as a Token it is not
    // one, so it is absent and the required parameter is missing, rather than
    // the Token's text being read and looked up as a key.
    const element = new AgentSignatureElement({
      cache: parityCache(), clock: () => 1735689600000 + 1000
    });
    const tokenKeyid = PARITY_INPUT.replace(`keyid="${KEYID}"`, `keyid=${KEYID}`);
    const flowData = await run(
      { ...PARITY_EVIDENCE, 'header.signature-input': tokenKeyid },
      [deviceElement(), element]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('MissingParameter');
  });

  test('a signature base over the set size is left Unverified', async () => {
    // The element builds and checks a base up to 64 KB. A covered @query longer
    // than that takes the base over the limit, so it is Unverified with reason
    // BaseTooLarge rather than built and checked.
    const element = new AgentSignatureElement({
      cache: parityCache(), clock: () => 1735689600000 + 1000
    });
    const input =
      'sig1=("@authority" "@query" "signature-agent";key="agent1");' +
      'created=1735689600;expires=4889289600;' +
      `keyid="${KEYID}";alg="ed25519";tag="web-bot-auth"`;
    const flowData = await run(
      {
        ...PARITY_EVIDENCE,
        'header.signature-input': input,
        'server.request-query': 'q=' + 'a'.repeat(65 * 1024)
      },
      [deviceElement(), element]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(statusOf(flowData)).toBe('Unverified');
    expect(reasonOf(flowData)).toBe('BaseTooLarge');
  });

  test('a component covered twice is Malformed', async () => {
    // RFC 9421 section 2.1 has each covered component appear once. The same
    // component listed twice makes the signature Malformed, not a base that
    // cannot be built and so reported as a component that is unavailable.
    const element = new AgentSignatureElement({
      cache: parityCache(), clock: () => 1735689600000 + 1000
    });
    const input =
      'sig1=("@authority" "@authority" "signature-agent";key="agent1");' +
      'created=1735689600;expires=4889289600;' +
      `keyid="${KEYID}";alg="ed25519";tag="web-bot-auth"`;
    const flowData = await run(
      { ...PARITY_EVIDENCE, 'header.signature-input': input },
      [deviceElement(), element]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('Malformed');
  });

  test('a Signature member that is not bytes does not mark a crawler', async () => {
    // RFC 9421 section 4.2 writes a signature as a Byte Sequence. A member of
    // another type, here a Boolean, is not a signature, so the request is
    // Malformed and IsCrawler is not set.
    const flowData = await run(
      {
        'header.signature': 'sig1=?1',
        'header.signature-input': INPUT('web-bot-auth')
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(reasonOf(flowData)).toBe('Malformed');
  });
});

describe('Agent signature element says why a property has no value', () => {
  // The messages of the specification, by the situation each is for.
  const ABSENT = 'No signature headers were present in the request';
  const MALFORMED = 'The signature headers could not be read';
  const WRONG_TAG =
    'No signature in the request was made for automated agent traffic';
  const NO_AGENT =
    'The signature named no agent, so there was nowhere to fetch a key from';
  const UNBOUND = 'The signature covered nothing that ties it to this request, ' +
    'so it was not checked.';
  const INLINE = 'The agent sent its key with the request rather than ' +
    'publishing it, which this element does not accept.';
  const NOT_SENT = 'The signature did not carry this information';
  const NOT_READ = 'The signature was not verified so the directory was not read';
  const NOT_STATED = 'The agent does not say what its keys are for';
  const NO_CARD = 'No agent card available';

  const NO_PURPOSE_DIRECTORY = PARITY_DIRECTORY.replace(',"purpose":"parity"', '');
  const messagesOf = async (evidence, directory = PARITY_DIRECTORY) => {
    const element = new AgentSignatureElement({
      cache: {
        lookup: async () => ({
          resolved: succeeded(parseDirectory(directory), 0, null)
        })
      },
      clock: () => 1735689600000 + 1000
    });
    const flowData = await run(evidence, [element]);
    expect(errorKeys(flowData)).toEqual([]);
    const messageOf = (name) => {
      const value = flowData.get('agent-signature').get(name);
      return value.hasValue ? null : value.noValueMessage;
    };
    return {
      reason: reasonOf(flowData),
      nonce: messageOf('agentsignaturenonce'),
      purpose: messageOf('agentsignaturepurpose'),
      cards: ['name', 'producttoken', 'cardurl'].map((name) =>
        messageOf('agentsignature' + name))
    };
  };
  const withInput = (components, params =
  `created=1735689600;expires=4889289600;keyid="${KEYID}";tag="web-bot-auth"`) => ({
    ...PARITY_EVIDENCE, 'header.signature-input': `sig1=(${components});${params}`
  });
  const COMPONENTS = '"@authority" "signature-agent";key="agent1"';

  test.each([
    ['no signature headers', {}, 'NoSignature', ABSENT],
    ['headers that cannot be read',
      { ...PARITY_EVIDENCE, 'header.signature': '(' }, 'Malformed', MALFORMED],
    ['a Signature-Agent that cannot be read',
      { ...PARITY_EVIDENCE, 'header.signature-agent': '(' }, 'Malformed', MALFORMED],
    ['no Web Bot Auth tag',
      withInput(COMPONENTS, 'created=1;tag="other"'), 'TagMismatch', WRONG_TAG],
    ['no agent', withInput('"@authority"'), 'NoAgent', NO_AGENT],
    ['nothing tying it to the request',
      withInput('"@method" "signature-agent";key="agent1"'),
      'UnboundSignature', UNBOUND],
    ['a key set sent inline',
      {
        ...withInput(COMPONENTS),
        'header.signature-agent': 'agent1="data:application/' +
          'http-message-signatures-directory+json;base64,e30="'
      }, 'InlineDirectory', INLINE],
    ['a component covered twice',
      withInput('"@authority" ' + COMPONENTS), 'Malformed', MALFORMED],
    ['a base over the size checked',
      { ...withInput('"@query" ' + COMPONENTS), 'server.request-query': 'a'.repeat(65536) },
      'BaseTooLarge', NOT_SENT],
    ['a detail the signature did not carry',
      withInput(COMPONENTS, 'created=1;tag="web-bot-auth"'),
      'MissingParameter', NOT_SENT]
  ])('%s', async (name, evidence, reason, message) => {
    expect(await messagesOf(evidence)).toEqual({
      reason,
      nonce: message,
      purpose: NOT_READ,
      cards: [NO_CARD, NO_CARD, NO_CARD]
    });
  });

  test('a directory that states no purpose, and no card', async () => {
    expect(await messagesOf(PARITY_EVIDENCE, NO_PURPOSE_DIRECTORY)).toEqual({
      reason: 'Verified',
      nonce: null,
      purpose: NOT_STATED,
      cards: [NO_CARD, NO_CARD, NO_CARD]
    });
  });

  test('a detail sent as empty text has no value', async () => {
    const messages = await messagesOf(withInput(COMPONENTS,
      `created=1735689600;expires=4889289600;keyid="${KEYID}";nonce="";` +
      'tag="web-bot-auth"'));
    expect(messages.nonce).toBe(NOT_SENT);
  });
});

describe('Agent signature element warns of a shared secret', () => {
  test('once for each key id', async () => {
    const directory = '{"keys":[{"kty":"oct","kid":"one"},{"kty":"oct","kid":"two"}]}';
    const element = new AgentSignatureElement({
      cache: {
        lookup: async () => ({ resolved: succeeded(parseDirectory(directory), 0, null) })
      },
      clock: () => 1735689600000 + 1000
    });
    const pipeline = build(element);
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    for (const keyId of ['one', 'one', 'two']) {
      const flowData = pipeline.createFlowData();
      const evidence = {
        ...PARITY_EVIDENCE,
        'header.signature-input':
          'sig1=("@authority" "signature-agent";key="agent1");created=1735689600;' +
          `expires=4889289600;keyid="${keyId}";tag="web-bot-auth"`
      };
      for (const key of Object.keys(evidence)) {
        flowData.evidence.add(key, evidence[key]);
      }
      await flowData.process();
      expect(reasonOf(flowData)).toBe('UnsupportedAlgorithm');
    }
    expect(warnings).toEqual([
      expect.stringContaining("key id 'one'"),
      expect.stringContaining("key id 'two'")
    ]);
  });

  const secret = (label, keyId) => ({
    signature: `${label}=:AAAA:`,
    input: `${label}=("@authority" "signature-agent";key="agent1");` +
      `created=1735689600;expires=4889289600;keyid="${keyId}";tag="web-bot-auth"`
  });
  const VERIFIES = { signature: PARITY_SIGNATURE, input: PARITY_INPUT };
  const DOES_NOT = {
    signature: PARITY_SIGNATURE.replace(':6W', ':7W'), input: PARITY_INPUT
  };

  test.each([
    ['the next verifies', [secret('a', 'one'), VERIFIES], 'Verified',
      [['warn', 'one']]],
    ['the one before is reported', [DOES_NOT, secret('b', 'one')],
      'SignatureMismatch', [['warn', 'one']]],
    ['each is made with one', [secret('a', 'one'), secret('b', 'two')],
      'UnsupportedAlgorithm', [['warn', 'one'], ['warn', 'two']]],
    ['two are made with the same one', [secret('a', 'one'), secret('b', 'one')],
      'UnsupportedAlgorithm', [['warn', 'one'], ['debug', 'one']]],
    ['the one before verifies, so it is not checked',
      [VERIFIES, secret('b', 'one')], 'Verified', []]
  ])('for each signature checked, where %s', async (_, signed, reason, expected) => {
    const directory = JSON.parse(PARITY_DIRECTORY);
    directory.keys.push({ kty: 'oct', kid: 'one' }, { kty: 'oct', kid: 'two' });
    const element = new AgentSignatureElement({
      cache: {
        lookup: async () => ({
          resolved: succeeded(parseDirectory(JSON.stringify(directory)), 0, null)
        })
      },
      clock: () => 1735689600000 + 1000
    });
    const pipeline = build(element);
    const lines = [];
    element._log = (level, message) =>
      lines.push([level, /key id '(.*?)'/.exec(message)[1]]);
    const flowData = pipeline.createFlowData();
    const evidence = {
      ...PARITY_EVIDENCE,
      'header.signature': signed.map(({ signature }) => signature).join(', '),
      'header.signature-input': signed.map(({ input }) => input).join(', ')
    };
    for (const key of Object.keys(evidence)) {
      flowData.evidence.add(key, evidence[key]);
    }
    await flowData.process();
    expect(reasonOf(flowData)).toBe(reason);
    expect(lines).toEqual(expected);
  });

  // The level and key id of each line logged, in order, where each of these is
  // reported.
  const loggedOf = (keyIds) => {
    const element = new AgentSignatureElement();
    const lines = [];
    element._log = (level, message) =>
      lines.push([level, /key id '(.*?)'/.exec(message)[1]]);
    for (const keyId of keyIds) {
      element.reportSharedSecret('hmac-sha256', keyId);
    }
    expect(element._sharedSecretKeys.size).toBeLessThanOrEqual(1000);
    for (const key of element._sharedSecretKeys) {
      expect(key.length).toBeLessThan(250);
    }
    return lines;
  };

  test('and holds a key id cut, however long it is', () => {
    expect(loggedOf(['a'.repeat(5000)])).toHaveLength(1);
  });

  test('for the first 1,000 key ids, and logs the rest at debug level', () => {
    const ids = Array.from({ length: 1500 }, (_, i) => `k${i}`);
    // k0 is still held, so it is not warned of again.
    const lines = loggedOf([...ids, 'k0']);
    expect(lines.filter(([level]) => level === 'warn')).toHaveLength(1000);
    expect(lines).toEqual([...ids, 'k0'].map(
      (id, i) => [i < 1000 ? 'warn' : 'debug', id]));
  });

  test('again after an hour, when the key ids warned of are forgotten', () => {
    const HOUR = 60 * 60 * 1000;
    const START = 5000;
    let now = START;
    let system = 1735689600000;
    const element = new AgentSignatureElement({
      clock: () => system, monotonicClock: () => now
    });
    const levels = [];
    element._log = (level) => levels.push(level);
    const levelOf = (keyId) => {
      element.reportSharedSecret('hmac-sha256', keyId);
      return levels.pop();
    };
    // The hour runs from the first of these, not the last.
    for (let i = 0; i < 1000; i++) {
      now = START + i;
      expect(levelOf(`k${i}`)).toBe('warn');
    }
    now = START + HOUR - 1;
    expect(['k0', 'new'].map(levelOf)).toEqual(['debug', 'debug']);
    now = START + HOUR;
    expect(['k0', 'new', 'k0'].map(levelOf)).toEqual(['warn', 'warn', 'debug']);
    // The system clock set back does not move the hour.
    system -= 24 * HOUR;
    now = START + 2 * HOUR - 1;
    expect(levelOf('k0')).toBe('debug');
    now = START + 2 * HOUR;
    expect(levelOf('k0')).toBe('warn');
  });

  test('by a clock the system clock does not move, where none is given', () => {
    const HOUR = 60 * 60 * 1000;
    const steady = jest.spyOn(performance, 'now').mockReturnValue(5000);
    const system = jest.spyOn(Date, 'now').mockReturnValue(1735689600000);
    try {
      const element = new AgentSignatureElement();
      const levels = [];
      element._log = (level) => levels.push(level);
      element.reportSharedSecret('hmac-sha256', 'k');
      system.mockReturnValue(1735689600000 - 24 * HOUR);
      steady.mockReturnValue(5000 + HOUR - 1);
      element.reportSharedSecret('hmac-sha256', 'k');
      steady.mockReturnValue(5000 + HOUR);
      element.reportSharedSecret('hmac-sha256', 'k');
      expect(levels).toEqual(['warn', 'debug', 'warn']);
    } finally {
      steady.mockRestore();
      system.mockRestore();
    }
  });

  test('with a key id cut to 200 characters and on one line', () => {
    expect(loggedOf(['k'.repeat(300), 'a\\b'])).toEqual(
      [['warn', 'k'.repeat(200) + '...'], ['warn', 'a\\\\b']]);
  });
});

describe('Agent signature element logs an address that cannot be read', () => {
  test('as a warning only where a fetch was tried', async () => {
    const element = new AgentSignatureElement({
      httpClient: { get: async () => { throw new Error('the network is down'); } },
      clock: () => 1735689600000 + 1000
    });
    const pipeline = build(element);
    const levels = [];
    element._log = (level) => levels.push(level);
    const request = async (origin) => {
      const flowData = pipeline.createFlowData();
      const evidence = {
        ...PARITY_EVIDENCE, 'header.signature-agent': `agent1="${origin}"`
      };
      for (const key of Object.keys(evidence)) {
        flowData.evidence.add(key, evidence[key]);
      }
      await flowData.process();
      expect(reasonOf(flowData)).toBe('DirectoryUnavailable');
    };
    for (let i = 0; i < 1500; i++) {
      await request(`https://10.0.${i >> 8}.${i & 255}`);
    }
    expect(levels).toEqual(new Array(1500).fill('debug'));
    await request('https://agent.example');
    expect(levels.slice(1500)).toEqual(['warn']);
  });
});

describe('Agent signature element time limit for a card and its keys', () => {
  const CARD_URL = 'https://cards.example/bot';
  const CARD_KEYS_URL = 'https://cards.example/bot-keys';
  const LIMIT = 1000;

  // The result where the card takes 100 of the time limit and moves the system
  // clock by `step`, and its keys take `taken`. The client holds the thread, so
  // no timer runs before an answer.
  const requestWith = async (step, taken) => {
    let now = 5000;
    let system = 1735689600000 + 60000;
    const asked = [];
    const element = new AgentSignatureElement({
      httpClient: {
        get: async ({ url, timeout }) => {
          asked.push([url, timeout]);
          if (url === CARD_URL) {
            now += 100;
            system += step;
          } else {
            now += taken;
          }
          return {
            status: 200,
            url,
            headers: [['Content-Type', 'application/json']],
            body: url === CARD_URL
              ? JSON.stringify({ client_id: CARD_URL, jwks_uri: CARD_KEYS_URL })
              : PARITY_DIRECTORY
          };
        }
      },
      clock: () => system,
      monotonicClock: () => now,
      fetchTimeout: LIMIT
    });
    const pipeline = build(element);
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    const flowData = pipeline.createFlowData();
    const evidence = {
      'header.host': 'example.com',
      'header.protocol': 'https',
      'header.signature-agent': `agent1="${CARD_URL}";type=cimd`,
      'header.signature-input':
        'sig1=("@authority" "signature-agent";key="agent1");created=1735689600;' +
        `expires=4889289600;keyid="${KEYID}";tag="web-bot-auth"`,
      'header.signature': SIGNATURE
    };
    for (const key of Object.keys(evidence)) {
      flowData.evidence.add(key, evidence[key]);
    }
    await flowData.process();
    expect(asked).toEqual([[CARD_URL, LIMIT], [CARD_KEYS_URL, LIMIT - 100]]);
    expect(element.cache.running).toBe(0);
    return { reason: reasonOf(flowData), warnings };
  };

  test.each([0, -3000, 3000])(
    'is the same where the system clock moves by %i between them', async (step) => {
      // The keys are read, and the signature is not one made with them.
      expect(await requestWith(step, LIMIT - 101))
        .toEqual({ reason: 'SignatureMismatch', warnings: [] });
      expect(await requestWith(step, LIMIT - 100)).toEqual({
        reason: 'DirectoryUnavailable',
        warnings: [expect.stringContaining(
          `'${CARD_KEYS_URL}' could not be read because the fetch timed out.`)]
      });
    });
});

describe('Agent signature element wait budget', () => {
  const HOUR = 60 * 60 * 1000;

  test.each([-HOUR, 0, HOUR])(
    'is the same where the system clock moves by %i while a request waits', async (step) => {
      let now = 5000;
      let system = 1735689600000 + 2 * HOUR;
      const waits = [];
      const element = new AgentSignatureElement({
        cache: {
          // The directory takes 100.25 of the budget to read.
          lookup: async (agent, budget) => {
            waits.push(budget);
            now += 100.25;
            system += step;
            return parityCache().lookup(agent);
          }
        },
        clock: () => system,
        monotonicClock: () => now,
        waitBudget: 500
      });
      element.findCardInRegistries = async (keyUrl, budget) => {
        waits.push(budget);
        return null;
      };
      const flowData = build(element).createFlowData();
      for (const key of Object.keys(PARITY_EVIDENCE)) {
        flowData.evidence.add(key, PARITY_EVIDENCE[key]);
      }
      await flowData.process();
      expect(reasonOf(flowData)).toBe('Verified');
      // What is left for the card is a whole number, rounded up.
      expect(waits).toEqual([500, 400]);
    });
});

describe('Agent signature element with a client that uses AbortSignal.timeout', () => {
  const CHECK_URL = 'https://check.example/keys';
  const CARD_URL = 'https://cards.example/bot';
  const CARD_KEYS_URL = 'https://cards.example/bot-keys';
  const REGISTRY_URL = 'https://registry.example/list';
  const LISTED_URL = 'https://cards.example/listed';
  const DIRECTORY_TYPE = 'application/http-message-signatures-directory+json';
  const ANSWERS = {
    [CHECK_URL]: [DIRECTORY_TYPE, PARITY_DIRECTORY],
    [CARD_URL]: ['application/json',
      JSON.stringify({ client_id: CARD_URL, jwks_uri: CARD_KEYS_URL })],
    [CARD_KEYS_URL]: ['application/json', PARITY_DIRECTORY],
    [REGISTRY_URL]: ['text/plain', LISTED_URL],
    [LISTED_URL]: ['application/json',
      JSON.stringify({ client_id: LISTED_URL, jwks_uri: CARD_KEYS_URL })]
  };

  test('reads every kind of document, by the clocks it has by default', async () => {
    const asked = [];
    const element = new AgentSignatureElement({
      httpClient: {
        get: async ({ url, timeout }) => {
          // This throws where the timeout is not a whole number.
          AbortSignal.timeout(timeout);
          asked.push(url);
          const [type, body] = ANSWERS[url];
          return { status: 200, url, headers: [['Content-Type', type]], body };
        }
      },
      reachabilityCheckUrl: CHECK_URL,
      registries: [REGISTRY_URL]
    });
    const pipeline = build(element);
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    await element.reachabilityCheckDone;
    const flowData = pipeline.createFlowData();
    const evidence = {
      ...PARITY_EVIDENCE,
      'header.signature-agent': `agent1="${CARD_URL}";type=cimd`
    };
    for (const key of Object.keys(evidence)) {
      flowData.evidence.add(key, evidence[key]);
    }
    await flowData.process();
    // The keys are read, and the signature covers another Signature-Agent.
    expect(reasonOf(flowData)).toBe('SignatureMismatch');
    element.registryCards.startDue();
    const [registry] = element.registryCards.registries;
    await registry.read;
    expect(registry.cards.size).toBe(1);
    // The element reads its registries for the request too, where it wants one.
    expect(new Set(asked)).toEqual(new Set(Object.keys(ANSWERS)));
    expect(warnings).toEqual([]);
  });
});

describe('Agent signature element with a log listener that throws', () => {
  const throwing = () => { throw new Error('the listener failed'); };
  const answer = (url) => ({
    status: 200,
    url,
    headers: [['Content-Type',
      'application/http-message-signatures-directory+json']],
    body: PARITY_DIRECTORY
  });
  const elementWith = (get) => new AgentSignatureElement({
    httpClient: { get },
    clock: () => 1735689600000 + 1000,
    monotonicClock: () => 1000,
    waitBudget: 500,
    fetchTimeout: 40
  });
  const reasonFrom = async (pipeline) => {
    const flowData = pipeline.createFlowData();
    for (const key of Object.keys(PARITY_EVIDENCE)) {
      flowData.evidence.add(key, PARITY_EVIDENCE[key]);
    }
    await flowData.process();
    expect(errorKeys(flowData)).toEqual([]);
    return reasonOf(flowData);
  };

  test('frees the place of a fetch stopped at its time limit', async () => {
    const element = elementWith(() => new Promise(() => {}));
    const pipeline = build(element);
    pipeline.on('warn', throwing);
    expect(await reasonFrom(pipeline)).toBe('DirectoryUnavailable');
    expect(element.cache.running).toBe(0);
  });

  test('reads the keys once there is a place for the fetch', async () => {
    const element = elementWith(async ({ url }) => answer(url));
    const pipeline = build(element);
    // The core package logs at this level too, which is not what is tested.
    pipeline.on('debug', (message) => {
      if (message.includes('key directory')) {
        throwing();
      }
    });
    const places = element.cache.maxFetchesRunning;
    element.cache.maxFetchesRunning = 0;
    expect(await reasonFrom(pipeline)).toBe('DirectoryUnavailable');
    element.cache.maxFetchesRunning = places;
    expect(await reasonFrom(pipeline)).toBe('Verified');
  });

  test('writes to each other pipeline the element is in', () => {
    const element = elementWith(async ({ url }) => answer(url));
    const lines = [];
    build(element).on('warn', throwing);
    build(element).on('warn', (message) => lines.push(message));
    element.reportSharedSecret('hmac-sha256', 'k1');
    expect(lines).toEqual([expect.stringContaining("key id 'k1'")]);
  });

  test('builds the pipeline where the element is out of place', async () => {
    const pipeline = build(elementWith(async ({ url }) => answer(url)),
      deviceElement());
    const listener = jest.fn(throwing);
    pipeline.on('warn', listener);
    await new Promise((resolve) => setImmediate(resolve));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('Agent signature element answers a request with no signature', () => {
  test('from the same values each time, which no reader can change', async () => {
    const element = new AgentSignatureElement();
    const pipeline = build(element);
    const absent = async () => {
      const flowData = pipeline.createFlowData();
      await flowData.process();
      // In a list, because awaiting element data asks it for a property "then".
      return [flowData.get('agent-signature')];
    };
    const [first] = await absent();
    const [second] = await absent();
    expect(first).not.toBe(second);
    for (const name of Object.keys(element.properties)) {
      const value = first.get(name);
      expect(value).toBe(second.get(name));
      expect(() => { value.value = 'changed'; }).toThrow(TypeError);
    }
    expect(first.get('agentsignature').value).toBe('Absent');
    expect(first.get('agentsignaturereason').value).toBe('NoSignature');
  });
});

describe('Agent signature element reads forwarded evidence where trusted', () => {
  // The parity request as a service that received it forwarded sees it, with
  // every key under the query prefix and its own call under the header prefix.
  const FORWARDED = { 'header.host': 'service.example', 'header.protocol': 'http' };
  for (const [key, value] of Object.entries(PARITY_EVIDENCE)) {
    FORWARDED['query.' + key.split('.')[1]] = value;
  }
  const process = (evidence, trustForwardedEvidence) => run(evidence, [
    deviceElement(),
    new AgentSignatureElement({
      cache: parityCache(),
      clock: () => 1735689600000 + 1000,
      trustForwardedEvidence
    })
  ]);

  test('wholly from the query keys', async () => {
    const flowData = await process(FORWARDED, true);
    expect(statusOf(flowData)).toBe('Verified');
    expect(isCrawler(flowData)).toBe(true);
  });

  test('and never fills a missing query key from the header keys', async () => {
    const evidence = { ...PARITY_EVIDENCE, ...FORWARDED };
    delete evidence['query.host'];
    expect(reasonOf(await process(evidence, true))).toBe('ComponentUnavailable');
  });

  test.each([
    [{}, false],
    [{ trustForwardedEvidence: true }, true],
    [{ trustForwardedEvidence: true, fixedScheme: 'https' }, true]
  ])('and never publishes the query keys, with %p', (options, accepted) => {
    const { evidenceKeyFilter } = new AgentSignatureElement(options);
    for (const name of ['signature', 'signature-input', 'signature-agent',
      'host', 'protocol', 'request-method', 'request-path', 'request-query']) {
      for (const key of [`query.${name}`, `QUERY.${name}`]) {
        // The two signature keys say whether a signature was passed on.
        expect(Boolean(evidenceKeyFilter.filterEvidenceKey(key))).toBe(
          accepted || name === 'signature' || name === 'signature-input');
        expect(evidenceKeyFilter.list).not.toContain(key);
      }
    }
    expect(evidenceKeyFilter.list).toContain('header.signature');
  });

  test('and not where it is not trusted', async () => {
    const flowData = await process(FORWARDED, false);
    expect(statusOf(flowData)).toBe('Unverified');
    expect(reasonOf(flowData)).toBe('ForwardedNotTrusted');
    expect(isCrawler(flowData)).toBe(false);
  });
});
