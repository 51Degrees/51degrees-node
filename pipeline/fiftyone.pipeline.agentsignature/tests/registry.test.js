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

const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const { Fetcher, parseRegistry } = require('../fetcher');

const DIRECTORY_URL =
  'https://agent.parity.test/.well-known/http-message-signatures-directory';
const REGISTRY_URL = 'https://registry.example/cards';
const CARD_URL = 'https://cards.example/example-bot';
const DIRECTORY_MEDIA_TYPE =
  'application/http-message-signatures-directory+json';

// The RFC 9421 appendix B.1.4 parity fixture, as the element test uses.
const KEYID = 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U';
const PARITY_SIGNATURE =
  'sig1=:6WV6JpQFIPB6zZW6i2Yoy5NZINQhNgpuFOa2Idlj9BRtGEMQtHVizYFwFAajsevaparNygnl5XVQ8KxOQjkjAA==:';
const PARITY_INPUT =
  'sig1=("@authority" "@method" "@path" "signature-agent";key="agent1");' +
  'created=1735689600;expires=4889289600;' +
  `keyid="${KEYID}";alg="ed25519";nonce="parity-nonce";tag="web-bot-auth"`;
const DIRECTORY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}],"purpose":"parity"}';
const CARD = JSON.stringify({
  client_id: CARD_URL,
  client_name: 'Example Bot',
  jwks_uri: DIRECTORY_URL,
  web_bot_auth: {
    'rfc9309-product-token': 'ExampleBot/1.0',
    purpose: 'search'
  }
});
const EVIDENCE = {
  'header.signature': PARITY_SIGNATURE,
  'header.signature-input': PARITY_INPUT,
  'header.signature-agent': 'agent1="https://agent.parity.test"',
  'header.host': 'example.com',
  'header.protocol': 'https',
  'server.request-method': 'GET',
  'server.request-path': '/articles/rust',
  'server.request-query': ''
};

const ok = (url, mediaType, body) => ({
  status: 200,
  url,
  headers: [['Content-Type', mediaType]],
  body: Buffer.from(body)
});

// A client serving the directory, a registry that lists one card, and that
// card, which names the directory as where its keys are.
const registryClient = () => ({
  get: async (request) => {
    if (request.url === DIRECTORY_URL) {
      return ok(request.url, DIRECTORY_MEDIA_TYPE, DIRECTORY);
    }
    if (request.url === REGISTRY_URL) {
      return ok(request.url, 'text/plain',
        `# the agent cards\n${CARD_URL}\n\n`);
    }
    if (request.url === CARD_URL) {
      return ok(request.url, 'application/json', CARD);
    }
    return { status: 404, url: request.url, headers: [], body: Buffer.alloc(0) };
  }
});

const deviceElement = () => new core.FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { IsCrawler: new core.AspectPropertyValue(null, false) }
    }));
  }
});

const propertyOf = (flowData, name) => {
  const value = flowData.get('agent-signature').get(name);
  return value.hasValue ? value.value : null;
};

describe('Reading a registry of agent cards', () => {
  test('parseRegistry keeps safe addresses and drops comments and blanks',
    () => {
      const text =
        '# a comment\n' +
        'https://cards.example/one  # trailing comment\n' +
        '\n' +
        '   https://cards.example/two\n' +
        'http://cards.example/insecure\n' +
        'https://10.0.0.1/internal\n';
      expect(parseRegistry(text)).toEqual([
        'https://cards.example/one',
        'https://cards.example/two'
      ]);
    });

  test('fetchRegistry reads the card addresses from a text response',
    async () => {
      const fetcher = new Fetcher({
        client: registryClient(),
        maxResponseBytes: 65536
      });
      const urls = await fetcher.fetchRegistry(REGISTRY_URL, Date.now() + 1000);
      expect(urls).toEqual([CARD_URL]);
    });

  test('fetchRegistry refuses a redirected response', async () => {
    const redirected = {
      get: async (request) => ({
        status: 200,
        url: 'https://elsewhere.example/cards',
        headers: [['Content-Type', 'text/plain']],
        body: Buffer.from(CARD_URL)
      })
    };
    const fetcher = new Fetcher({ client: redirected, maxResponseBytes: 65536 });
    expect(await fetcher.fetchRegistry(REGISTRY_URL, Date.now() + 1000))
      .toEqual([]);
  });

  test('fetchRegistry gives nothing for a missing or unsafe registry',
    async () => {
      const fetcher = new Fetcher({
        client: registryClient(),
        maxResponseBytes: 65536
      });
      expect(await fetcher.fetchRegistry(
        'https://registry.example/missing', Date.now() + 1000)).toEqual([]);
      expect(await fetcher.fetchRegistry(
        'https://10.0.0.1/cards', Date.now() + 1000)).toEqual([]);
    });

  test('a directory agent is described from a configured registry', async () => {
    const element = new AgentSignatureElement({
      httpClient: registryClient(),
      registries: [REGISTRY_URL],
      clock: () => 1735689600000 + 1000,
      waitBudget: 500,
      fetchTimeout: 1000
    });
    const flowData = new core.PipelineBuilder({
      addJavaScriptBuilder: false,
      suppressProcessExceptions: true
    }).add(deviceElement()).add(element).build().createFlowData();
    for (const key of Object.keys(EVIDENCE)) {
      flowData.evidence.add(key, EVIDENCE[key]);
    }
    await flowData.process();

    expect(Object.keys(flowData.errors)).toEqual([]);
    expect(propertyOf(flowData, 'agentsignature')).toBe('Verified');
    expect(propertyOf(flowData, 'agentsignaturename')).toBe('Example Bot');
    expect(propertyOf(flowData, 'agentsignatureproducttoken'))
      .toBe('ExampleBot/1.0');
    expect(propertyOf(flowData, 'agentsignaturecardurl')).toBe(CARD_URL);
  });

  test('an unsafe registry is ignored and not fetched', async () => {
    let askedRegistry = false;
    const client = {
      get: async (request) => {
        if (request.url.includes('registry')) {
          askedRegistry = true;
        }
        return registryClient().get(request);
      }
    };
    const logs = [];
    const element = new AgentSignatureElement({
      httpClient: client,
      registries: ['http://registry.example/insecure']
    });
    const pipeline = new core.PipelineBuilder({
      addJavaScriptBuilder: false,
      suppressProcessExceptions: true
    }).add(element).build();
    pipeline.on('warn', (message) => logs.push(message));
    // The warning is logged once the element has joined the pipeline, so the
    // test waits a turn for it.
    await new Promise((resolve) => setImmediate(resolve));
    // The element keeps no safe registry, so a lookup reads none.
    expect(element.registries).toEqual([]);
    expect(logs.some((message) =>
      message.includes('http://registry.example/insecure'))).toBe(true);
    expect(askedRegistry).toBe(false);
  });
});

describe('Reading the registries once', () => {
  const read = async (client, options = {}) => {
    const element = new AgentSignatureElement({
      httpClient: client,
      registries: [REGISTRY_URL],
      clock: () => 1735689600000 + 1000,
      waitBudget: 200,
      fetchTimeout: 40,
      ...options
    });
    const pipeline = new core.PipelineBuilder({
      addJavaScriptBuilder: false
    }).add(element).build();
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    const flowData = pipeline.createFlowData();
    for (const key of Object.keys(EVIDENCE)) {
      flowData.evidence.add(key, EVIDENCE[key]);
    }
    await flowData.process();
    expect(propertyOf(flowData, 'agentsignature')).toBe('Verified');
    return { element, flowData, warnings };
  };

  test('a client that never answers ends at the fetch timeout, with a warning',
    async () => {
      const { element, flowData, warnings } = await read({
        get: (request) => request.url === REGISTRY_URL
          ? new Promise(() => {})
          : registryClient().get(request)
      });
      expect(propertyOf(flowData, 'agentsignaturename')).toBeNull();
      // The reading has ended, so a later request does not wait for it.
      expect((await element._cardsByKeyUrl).size).toBe(0);
      expect(warnings).toEqual([expect.stringContaining('40 ms')]);
    });

  test('a log listener that throws does not end the reading', async () => {
    const element = new AgentSignatureElement({
      httpClient: registryClient(),
      registries: ['https://registry.example/missing', REGISTRY_URL],
      clock: () => 1735689600000 + 1000
    });
    const pipeline = new core.PipelineBuilder({
      addJavaScriptBuilder: false
    }).add(element).build();
    pipeline.on('warn', () => { throw new Error('the listener failed'); });
    const card = await element.findCardInRegistries(DIRECTORY_URL, 1000);
    expect(card).toMatchObject({ clientName: 'Example Bot' });
  });

  test('a registry that cannot be read is a warning naming it', async () => {
    const { warnings } = await read({
      get: async (request) => request.url === REGISTRY_URL
        ? { status: 500, url: request.url, headers: [], body: '' }
        : registryClient().get(request)
    });
    expect(warnings).toEqual([expect.stringContaining(REGISTRY_URL)]);
  });
});
