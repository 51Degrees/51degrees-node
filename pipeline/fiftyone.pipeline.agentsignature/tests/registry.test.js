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

const { performance } = require('perf_hooks');
const { Readable } = require('stream');
const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const { addressRefused } = require('../addressSafety');
const { Fetcher, parseRegistry } = require('../fetcher');

// Longer than any test runs, so an answer that never comes fails the test.
const WAIT_MS = 10 * 60 * 1000;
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

// The longest a test may take. It only ends a test that hangs.
jest.setTimeout(60 * 1000);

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

// Read every registry of an element now, and give the cards by the address
// their keys are at.
const loadCards = async (element) => {
  const { registries } = element.registryCards;
  for (const registry of registries) {
    registry.fetched = null;
  }
  element.registryCards.startDue();
  await Promise.all(registries.map(({ read }) => read));
  return new Map(registries.flatMap(({ cards }) => [...cards]));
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
      const urls = await fetcher.fetchRegistry(REGISTRY_URL, performance.now() + WAIT_MS);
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
    expect(await fetcher.fetchRegistry(REGISTRY_URL, performance.now() + WAIT_MS))
      .toEqual([]);
  });

  test('fetchRegistry gives nothing for a missing or unsafe registry',
    async () => {
      const fetcher = new Fetcher({
        client: registryClient(),
        maxResponseBytes: 65536
      });
      expect(await fetcher.fetchRegistry(
        'https://registry.example/missing', performance.now() + WAIT_MS)).toEqual([]);
      expect(await fetcher.fetchRegistry(
        'https://10.0.0.1/cards', performance.now() + WAIT_MS)).toEqual([]);
    });

  test('a directory agent is described from a configured registry', async () => {
    const element = new AgentSignatureElement({
      httpClient: registryClient(),
      registries: [REGISTRY_URL],
      clock: () => 1735689600000 + 1000,
      waitBudget: WAIT_MS,
      fetchTimeout: WAIT_MS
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
  const read = async (client, fetchTimeout = WAIT_MS) => {
    const element = new AgentSignatureElement({
      httpClient: client,
      registries: [REGISTRY_URL],
      clock: () => 1735689600000 + 1000,
      monotonicClock: () => 1000,
      waitBudget: WAIT_MS,
      fetchTimeout: WAIT_MS
    });
    element.registryCards.fetchTimeout = fetchTimeout;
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
      }, 1);
      expect(propertyOf(flowData, 'agentsignaturename')).toBeNull();
      // The reading has ended, so a later request does not wait for it.
      const [registry] = element.registryCards.registries;
      await registry.read;
      expect(registry.cards.size).toBe(0);
      expect(registry.waitEnd).toBeNull();
      expect(warnings).toEqual([expect.stringContaining(
        `'${REGISTRY_URL}' could not be read because the fetch timed out.`),
      expect.stringContaining(`The read of the registry at '${REGISTRY_URL}' ` +
        'ended early because an earlier fetch was still running.')]);
    });

  test('a registry that answers after the time is up has no card asked for', async () => {
    const asked = [];
    let answer;
    const { element } = await read({
      get: (request) => {
        asked.push(request.url);
        return request.url === REGISTRY_URL
          ? new Promise((resolve) => { answer = resolve; })
          : registryClient().get(request);
      }
    }, 1);
    const [registry] = element.registryCards.registries;
    await registry.read;
    answer(ok(REGISTRY_URL, 'text/plain', CARD_URL));
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked.sort()).toEqual([DIRECTORY_URL, REGISTRY_URL].sort());
    expect(registry.cards.size).toBe(0);
    expect(registry.fetching).toBe(false);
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
    element.registryCards.startDue();
    const card = await element.findCardInRegistries(DIRECTORY_URL, WAIT_MS);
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

describe('A registry whose client gives no response that can be read', () => {
  const FIRST_REGISTRY_URL = 'https://registry.example/first';
  const answer = (body) => ({
    status: 200, url: FIRST_REGISTRY_URL, headers: [], body
  });

  test.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 5],
    ['an object', {}],
    ['a status of null', { status: null }],
    ['a body that is a number', answer(5)],
    ['a body that is an object', answer({})],
    ['a body that is a stream', answer(Readable.from([Buffer.from(CARD_URL)]))]
  ])('is named in a warning, and the next is read, for %s', async (_, given) => {
    const lines = [];
    const element = new AgentSignatureElement({
      httpClient: {
        get: async (request) => request.url === FIRST_REGISTRY_URL
          ? given
          : registryClient().get(request)
      },
      registries: [FIRST_REGISTRY_URL, REGISTRY_URL],
      clock: () => 1000
    });
    element._log = (level, message) => lines.push([level, message]);
    const cards = await loadCards(element);
    expect([...cards.keys()]).toEqual([DIRECTORY_URL]);
    expect(lines).toEqual([['warn',
      `The agent card registry at '${FIRST_REGISTRY_URL}' could not be read ` +
      'because the fetch did not complete. The signature status is unaffected.']]);
  });
});

describe('The agent cards of a registry that cannot be read', () => {
  const NEXT_REGISTRY_URL = 'https://registry.example/next';
  const cardUrl = (name) => `https://cards.example/${name}`;
  const card = (url) => ok(url, 'application/json', JSON.stringify({
    client_id: url, client_name: 'Bot', jwks_uri: `${url}/keys`
  }));

  // An element over a registry that lists `urls`, whose cards are answered by
  // `get`, and the lines it logs. The time limit is by `monotonicClock`.
  const reading = (urls, get, registries = [REGISTRY_URL],
    monotonicClock = () => 1000, clock = () => 1735689601000) => {
    const lines = [];
    const element = new AgentSignatureElement({
      httpClient: {
        get: async (request) => request.url === REGISTRY_URL
          ? ok(request.url, 'text/plain', urls.join('\n'))
          : get(request.url)
      },
      registries,
      clock,
      monotonicClock,
      fetchTimeout: WAIT_MS
    });
    element._log = (level, message) => lines.push([level, message]);
    return { element, lines };
  };
  const unread = (level, url, reason = '') => [level, expect.stringContaining(
    `agent card at '${url}' could not be read because ${reason}`)];
  const closing = (count, listed) => ['warn',
    `${count} of the ${listed} agent cards in the registry at '${REGISTRY_URL}' could not be read.`];
  const down = () => { throw new Error('the network is down'); };

  test('are each a warning once an hour, and counted in one line each read', async () => {
    const urls = ['a', 'b', 'c', 'd', 'e'].map(cardUrl);
    const bad = [urls[0], urls[2], urls[4]];
    let now = 5000;
    const { element, lines } = reading(urls,
      (url) => bad.includes(url) ? down() : card(url), undefined, () => now);
    expect((await loadCards(element)).size).toBe(2);
    expect(lines).toEqual([
      ...bad.map((url) => unread('warn', url)), closing(3, 5)]);
    lines.length = 0;
    await loadCards(element);
    expect(lines).toEqual([
      ...bad.map((url) => unread('debug', url)), closing(3, 5)]);
    lines.length = 0;
    now += 60 * 60 * 1000;
    await loadCards(element);
    expect(lines).toEqual([
      ...bad.map((url) => unread('warn', url)), closing(3, 5)]);
  });

  test('write no line where all are read', async () => {
    const { element, lines } = reading(['a', 'b'].map(cardUrl), card);
    expect((await loadCards(element)).size).toBe(2);
    expect(lines).toEqual([]);
  });

  test('are told from a line that names no card that may be read', async () => {
    // A line of each kind but a fetch that could not start, because the cards
    // are read one after another and so always can.
    let now = 1000;
    const { element, lines } = reading([
      '# a comment', '', cardUrl('read'), cardUrl('failed'), cardUrl('refused'),
      cardUrl('next'), 'https://10.0.0.1/card'
    ], (url) => {
      if (url === cardUrl('failed')) {
        down();
      }
      if (url === cardUrl('refused')) {
        now += 60000; // The time for this card runs out, and not for the next.
        throw addressRefused('the address the host resolved to may not be fetched');
      }
      return card(url);
    }, [REGISTRY_URL], () => now);
    expect((await loadCards(element)).size).toBe(2);
    expect(lines).toEqual([
      unread('warn', cardUrl('failed'), 'the network is down'),
      unread('debug', cardUrl('refused'), 'the address the host resolved to'),
      closing(2, 4)
    ]);
  });

  test.each([
    ['fails', ({ reject }) => reject(new Error('the connection was lost'))],
    ['answers', ({ resolve }) => resolve(card(cardUrl('stalled')))]
  ])('count one the time limit stopped that then %s, and one it left out', async (_, end) => {
    const urls = [cardUrl('read'), cardUrl('stalled'), cardUrl('left')];
    const asked = [];
    let stalled;
    const { element, lines } = reading(urls, (url) => {
      asked.push(url);
      // Only the fetch after this one, which has no answer, is to end.
      element.registryCards.fetchTimeout = 1;
      return url === cardUrl('stalled')
        ? new Promise((resolve, reject) => { stalled = { resolve, reject }; })
        : card(url);
    });
    const cards = await loadCards(element);
    expect(cards.size).toBe(1);
    const expected = [
      unread('warn', cardUrl('stalled'), 'the fetch timed out'),
      ['warn', expect.stringContaining(`'${REGISTRY_URL}' ended early`)],
      closing(2, 3)
    ];
    expect(lines).toEqual(expected);
    // What the fetch does after that adds no line and no card, and the card
    // left out is not asked for.
    end(stalled);
    await new Promise((resolve) => setImmediate(resolve));
    expect(lines).toEqual(expected);
    expect(cards.size).toBe(1);
    expect(asked).toEqual(urls.slice(0, 2));
  });

  test('count one whose answer is not a response', async () => {
    const { element, lines } = reading(['a', 'b'].map(cardUrl),
      (url) => url === cardUrl('a') ? undefined : card(url));
    expect((await loadCards(element)).size).toBe(1);
    expect(lines).toEqual([
      unread('warn', cardUrl('a'), 'the fetch did not complete'), closing(1, 2)]);
  });

  // A client that holds the thread for `taken` as it answers for `slow`, so no
  // timer runs before the answer. The time limit is WAIT_MS. The system
  // clock is moved by `step` as the first request is answered.
  const readingSlowly = async (slow, taken, step = 0) => {
    let now = 1000;
    let system = 1735689601000;
    const asked = [];
    const { element, lines } = reading([], (url) => {
      if (asked.length === 0) {
        system += step;
      }
      asked.push(url);
      if (url === slow) {
        now += taken;
      }
      return url === NEXT_REGISTRY_URL
        ? ok(url, 'text/plain', cardUrl('a'))
        : card(url);
    }, [NEXT_REGISTRY_URL], () => now, () => system);
    const cards = await loadCards(element);
    return { read: cards.size, asked, lines };
  };

  test.each([['a card', cardUrl('a')], ['a registry', NEXT_REGISTRY_URL]])(
    'are read where %s answers just within the time limit', async (_, slow) => {
      expect(await readingSlowly(slow, WAIT_MS - 1)).toEqual({
        read: 1, asked: [NEXT_REGISTRY_URL, cardUrl('a')], lines: []
      });
    });

  test('count one that answers at the time limit', async () => {
    expect(await readingSlowly(cardUrl('a'), WAIT_MS)).toEqual({
      read: 0,
      asked: [NEXT_REGISTRY_URL, cardUrl('a')],
      lines: [
        unread('warn', cardUrl('a'), 'the fetch timed out'),
        ['warn', closing(1, 1)[1].replace(REGISTRY_URL, NEXT_REGISTRY_URL)]]
    });
  });

  test.each([-3000, 3000])(
    'have the same time limit where the system clock moves by %i after the registry', async (step) => {
      expect((await readingSlowly(cardUrl('a'), WAIT_MS - 1, step)).read).toBe(1);
      expect(await readingSlowly(cardUrl('a'), WAIT_MS, step)).toMatchObject({
        read: 0, asked: [NEXT_REGISTRY_URL, cardUrl('a')]
      });
    });

  test('are not counted where the registry answers at the time limit', async () => {
    expect(await readingSlowly(NEXT_REGISTRY_URL, WAIT_MS)).toEqual({
      read: 0,
      asked: [NEXT_REGISTRY_URL],
      lines: [['warn', expect.stringContaining(
        `'${NEXT_REGISTRY_URL}' could not be read because the fetch timed out.`)]]
    });
  });

  test('are counted for each registry on its own', async () => {
    const { element, lines } = reading([cardUrl('a')], (url) =>
      url === NEXT_REGISTRY_URL
        ? ok(url, 'text/plain', cardUrl('b'))
        : down(), [REGISTRY_URL, NEXT_REGISTRY_URL]);
    await loadCards(element);
    expect(lines).toHaveLength(4);
    expect(lines).toEqual(expect.arrayContaining([
      unread('warn', cardUrl('a')),
      closing(1, 1),
      unread('warn', cardUrl('b')),
      ['warn', closing(1, 1)[1].replace(REGISTRY_URL, NEXT_REGISTRY_URL)]]));
  });

  test('are not asked for where the registry fails after the time is up', async () => {
    let fail;
    const { element, lines } = reading([], () =>
      new Promise((resolve, reject) => { fail = reject; }), [NEXT_REGISTRY_URL]);
    element.registryCards.fetchTimeout = 1;
    await loadCards(element);
    const expected = [
      ['warn', expect.stringContaining(
        `'${NEXT_REGISTRY_URL}' could not be read because the fetch timed out.`)],
      ['warn', expect.stringContaining(`'${NEXT_REGISTRY_URL}' ended early`)]];
    expect(lines).toEqual(expected);
    // The registry has the one line, whatever its fetch does after that.
    fail(new Error('the connection was lost'));
    await new Promise((resolve) => setImmediate(resolve));
    expect(lines).toEqual(expected);
  });

  test('take no warning from a card a request names, nor give one', async () => {
    const urls = Array.from({ length: 1500 }, (_, i) => cardUrl(i));
    const { element, lines } = reading(urls, down);
    // A request names the first card, and then the registry lists it.
    await element.fetcher.fetch(urls[0], 'cimd', WAIT_MS);
    expect(lines.splice(0)).toEqual([['warn', expect.stringContaining(urls[0])]]);
    await loadCards(element);
    expect(lines.pop()).toEqual(closing(1500, 1500));
    expect(lines.map(([level]) => level)).toEqual(
      urls.map((_, i) => i < 1000 ? 'warn' : 'debug'));
    lines.length = 0;
    await element.fetcher.fetch(urls[1], 'cimd', WAIT_MS);
    expect(lines).toEqual([['warn', expect.stringContaining(urls[1])]]);
  });
});
