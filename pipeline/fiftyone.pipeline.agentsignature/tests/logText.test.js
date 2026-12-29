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

// The log lines of the element in a pipeline with a Cloud Request Engine,
// which leaves the License Key, the sealed result, and the transaction out of
// them. The values here are made up.

const { PipelineBuilder, FlowElement } = require('fiftyone.pipeline.core');
const CloudRequestEngine =
  require('fiftyone.pipeline.cloudrequestengine/cloudRequestEngine');
const AgentSignatureElement = require('../agentSignatureElement');

const LICENSE = 'TESTLICENSEKEYNOTREAL1234';
const SEALED = 'sealedResultNotReal_0123456789-abcdef';
const NOW = 1735689600000 + 1000;
const VALUES = ['License Key', 'sealed result', 'transaction'];
const PLACES = ['before', 'after'];

// The order of the two by where the engine is. A list is a parallel group.
const other = () => new FlowElement({
  dataKey: 'other', processInternal: () => {}
});
const ORDERS = {
  before: (engine, element) => [engine, element],
  after: (engine, element) => [element, engine],
  'in a group before': (engine, element) => [[other(), engine], element],
  'in a group after': (engine, element) => [element, [other(), engine]],
  'in one group with and before': (engine, element) => [[engine, element]],
  'in one group with and after': (engine, element) => [[element, engine]]
};
const EACH = PLACES.flatMap((place) => VALUES.map((value) => [value, place]));

const SECRETS = JSON.stringify({ keys: [{ kty: 'oct', kid: 'k' }] });
const MILLISECONDS = JSON.stringify({
  keys: [{
    kty: 'OKP',
    crv: 'Ed25519',
    kid: 'k',
    x: 'JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs',
    nbf: 1735689600000,
    exp: 4889289600000
  }]
});

// The cloud service, which answers every call with no data.
const cloud = {
  get: async (url) => JSON.stringify(url.includes('evidencekeys')
    ? ['header.user-agent', 'query.humanconfidence']
    : { Products: { device: { DataTier: 'Cloud', Properties: [] } } }),
  post: async () => '{"device":{}}'
};

const answer = (url, body, type = 'application/json') => ({
  status: 200, url, headers: { 'content-type': type }, body: Buffer.from(body)
});

/**
 * A pipeline of the element and a Cloud Request Engine.
 *
 * @param {object} options The element's options.
 * @param {string} [place] Where the engine is, one of ORDERS.
 * @returns {Promise<object>} What a test uses of it.
 */
const setUp = async (options, place = 'before') => {
  const engine = new CloudRequestEngine({
    resourceKey: 'AQTestResourceKey', licenseKey: LICENSE, requestClient: cloud
  });
  const element = new AgentSignatureElement({ clock: () => NOW, ...options });
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false, useSetHeaderProperties: false
  });
  for (const slot of ORDERS[place](engine, element)) {
    if (Array.isArray(slot)) {
      pipeline.addParallel(slot);
    } else {
      pipeline.add(slot);
    }
  }
  const built = pipeline.build();
  await engine.ready();
  const lines = [];
  for (const level of ['warn', 'debug']) {
    built.on(level, (message) => lines.push([level, String(message)]));
  }
  const { page, script } = engine.newHumanConfidencePage();
  const transaction = new URL(script).searchParams.get('transaction');
  const values = {
    'License Key': LICENSE, 'sealed result': SEALED, transaction
  };
  const sent = {
    'header.user-agent': 'Mozilla/5.0 (test)',
    'query.humanconfidence': SEALED,
    'query.humanconfidencepage': page
  };
  const request = async (agent, { keyId = 'k', evidence = sent } = {}) => {
    const flowData = built.createFlowData();
    const all = {
      ...evidence,
      'header.signature': `sig1=:${Buffer.alloc(64, 1).toString('base64')}:`,
      'header.signature-input':
        'sig1=("@authority" "signature-agent";key="agent1");' +
        `created=1735689600;expires=4889289600;keyid="${keyId}";` +
        'tag="web-bot-auth"',
      'header.signature-agent': `agent1=${agent}`,
      'header.host': 'example.com',
      'header.protocol': 'https'
    };
    for (const [key, value] of Object.entries(all)) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();
    return flowData;
  };
  // The lines of the element about a document or a key id.
  const logged = () => lines.filter(([, text]) =>
    /key directory at|agent card at|key id '/.test(text));
  return { element, built, request, logged, values };
};

const at = (address, type = 'jwks_uri') => `"${address}";type=${type}`;
const failure = (address, reason) => `The key directory at '${address}' ` +
  `could not be read because ${reason}. The request reports the Unverified ` +
  'status, which is not evidence against the agent.';

describe.each(EACH)('The %s, with the Cloud Request Engine %s the element,',
  (name, place) => {
    test('is left out of the address and the reason a fetch failed for',
      async () => {
        const asked = [];
        const { request, logged, values } = await setUp({
          httpClient: {
            get: async ({ url }) => {
              asked.push(url);
              throw new Error(`no answer from ${url}`);
            }
          }
        }, place);
        const url = `https://agent.example/${values[name]}/keys`;
        await request(at(url));
        const shown = 'https://agent.example/[hidden]/keys';
        expect(logged()).toEqual(
          [['warn', failure(shown, `no answer from ${shown}`)]]);
        // What is fetched is the address as it was sent.
        expect(asked).toEqual([url]);
      });

    test('is left out where the address may not be fetched', async () => {
      const { request, logged, values } = await setUp({}, place);
      await request(at(`https://10.0.0.1/${values[name]}`));
      expect(logged()).toEqual([['debug', failure(
        'https://10.0.0.1/[hidden]', 'the address may not be fetched')]]);
    });

    test('is left out where too many fetches are running', async () => {
      const { element, request, logged, values } = await setUp({}, place);
      element.cache.maxFetchesRunning = 0;
      await request(at(`https://agent.example/${values[name]}`));
      expect(logged()).toEqual([['debug', failure(
        'https://agent.example/[hidden]', '0 fetches were already running')]]);
    });

    test('is left out of the media type in a line', async () => {
      const given = {};
      const { request, logged, values } = await setUp({
        httpClient: { get: async ({ url }) => answer(url, '{}', given.type) }
      }, place);
      given.type = `text/${values[name]}`;
      await request(at('https://agent.example/keys'));
      expect(logged()).toEqual([['warn', failure(
        'https://agent.example/keys', 'the media type was text/[hidden]')]]);
    });

    test('is left out of the address an agent card names', async () => {
      const card = {};
      const { request, logged, values } = await setUp({
        httpClient: {
          get: async ({ url }) => {
            if (url === card.keys) {
              throw new Error('no route');
            }
            return answer(url, JSON.stringify(
              { client_id: url, client_name: 'Agent', jwks_uri: card.keys }));
          }
        }
      }, place);
      card.keys = `https://keys.example/${values[name]}`;
      await request(at('https://agent.example/card', 'cimd'));
      expect(logged()).toEqual(
        [['warn', failure('https://keys.example/[hidden]', 'no route')]]);
    });

    test('is left out of the line about key times in milliseconds', async () => {
      const { request, logged, values } = await setUp({
        httpClient: { get: async ({ url }) => answer(url, MILLISECONDS) }
      }, place);
      await request(at(`https://agent.example/${values[name]}`));
      expect(logged()).toEqual([['debug', expect.stringContaining(
        "The key directory at 'https://agent.example/[hidden]' carried")]]);
    });

    test('is left out of the key id of a shared secret', async () => {
      const { request, logged, values } = await setUp({
        httpClient: {
          get: async ({ url }) =>
            answer(url, SECRETS.replace('"k"', `"a-${values[name]}-z"`))
        }
      }, place);
      await request(at('https://agent.example/keys'),
        { keyId: `a-${values[name]}-z` });
      expect(logged()).toEqual(
        [['warn', expect.stringContaining("key id 'a-[hidden]-z'")]]);
    });

    test('is left out whole where the text is cut inside it', async () => {
      // The cut, at 200 characters, comes ten into the value.
      const textWith = (start, value) =>
        start.padEnd(190, 'x') + value + 'y'.repeat(9);
      const cut = (start) => start.padEnd(190, 'x') + '[hidden]yy...';
      const start = 'https://agent.example/';
      const address = await setUp({
        httpClient: { get: async ({ url }) => { throw new Error(url); } }
      }, place);
      await address.request(at(textWith(start, address.values[name])));
      expect(address.logged()).toEqual(
        [['warn', failure(cut(start), cut(start))]]);

      const named = {};
      const secret = await setUp({
        httpClient: {
          get: async ({ url }) =>
            answer(url, SECRETS.replace('"k"', `"${named.keyId}"`))
        }
      }, place);
      named.keyId = textWith('', secret.values[name]);
      await secret.request(at('https://agent.example/keys'), named);
      expect(secret.logged()).toEqual(
        [['warn', expect.stringContaining(`key id '${cut('')}'`)]]);
    });

    test('is left out of a line written once the request is over', async () => {
      let fail;
      const { request, logged, values } = await setUp({
        waitBudget: 0,
        httpClient: {
          get: ({ url }) => new Promise((resolve, reject) => {
            fail = () => reject(new Error(`no answer from ${url}`));
          })
        }
      }, place);
      await request(at(`https://agent.example/${values[name]}`));
      expect(logged()).toEqual([]);
      fail();
      await new Promise(setImmediate);
      const shown = 'https://agent.example/[hidden]';
      expect(logged()).toEqual(
        [['warn', failure(shown, `no answer from ${shown}`)]]);
    });
  });

// The request holds a sealed result and a page, and no transaction. The answer
// comes once the request is over, when the engine has used the page's
// transaction.
describe.each(Object.keys(ORDERS))('With the Cloud Request Engine %s the element, the ' +
  'transaction of the page', (place) => {
  const URL_ASKED = 'https://agent.example/keys';
  const HIDDEN_KEYS = 'https://keys.example/[hidden]';

  test.each([
    ['media type', 'jwks_uri', (value) => (url) =>
      answer(url, '{}', `text/${value}`),
    failure(URL_ASKED, 'the media type was text/[hidden]')],
    ['client\'s error', 'jwks_uri', (value) => () => {
      throw new Error(`no route: ${value}`);
    }, failure(URL_ASKED, 'no route: [hidden]')],
    ['jwks_uri of an agent card', 'cimd', (value) => (url) => {
      const keys = `https://keys.example/${value}`;
      if (url === keys) {
        throw new Error(`no answer from ${url}`);
      }
      return answer(url, JSON.stringify(
        { client_id: url, client_name: 'Agent', jwks_uri: keys }));
    }, failure(HIDDEN_KEYS, `no answer from ${HIDDEN_KEYS}`)]
  ])('is left out of the %s in a line written after the request',
    async (_, type, answering, line) => {
      let release;
      const over = new Promise((resolve) => { release = resolve; });
      const client = {};
      const { request, logged, values } = await setUp({
        waitBudget: 0,
        httpClient: {
          get: async ({ url }) => {
            await over;
            return client.answer(url);
          }
        }
      }, place);
      client.answer = answering(values.transaction);
      await request(at(URL_ASKED, type));
      expect(logged()).toEqual([]);
      release();
      await new Promise(setImmediate);
      expect(logged()).toEqual([['warn', line]]);
    });
});

test('A fetch given up at its time limit is logged without the values',
  async () => {
    const { request, logged } = await setUp({
      fetchTimeout: 20,
      waitBudget: 5000,
      httpClient: { get: () => new Promise(() => {}) }
    });
    await request(at(`https://agent.example/${SEALED}`));
    expect(logged()).toEqual([['warn',
      failure('https://agent.example/[hidden]', 'the fetch timed out')]]);
  });

test('A fetch that fails after another request of the page took the ' +
  'transaction is logged without it', async () => {
  let fail;
  const { request, logged, values } = await setUp({
    waitBudget: 5000,
    httpClient: {
      get: ({ url }) => new Promise((resolve, reject) => {
        fail = () => reject(new Error(`no answer from ${url}`));
      })
    }
  }, 'after');
  const waiting = request(at(`https://agent.example/${values.transaction}`));
  await new Promise(setImmediate);
  await request(at('https://10.0.0.1/keys'));
  expect(logged()).toHaveLength(1);
  fail();
  await waiting;
  const shown = 'https://agent.example/[hidden]';
  expect(logged()[1]).toEqual(
    ['warn', failure(shown, `no answer from ${shown}`)]);
});

test('A repeated fetch is logged without the values of the request it is for',
  async () => {
    let now = 1000;
    const { request, logged } = await setUp({
      monotonicClock: () => now,
      negativeCacheLifetime: 1000,
      httpClient: { get: async () => { throw new Error('no route'); } }
    });
    const agent = at(`https://agent.example/${SEALED}`);
    // The first request holds no sealed result, so the text is not one.
    await request(agent, { evidence: {} });
    now += 2000;
    await request(agent);
    expect(logged()).toEqual([
      ['warn', failure(`https://agent.example/${SEALED}`, 'no route')],
      ['debug', failure('https://agent.example/[hidden]', 'no route')]
    ]);
  });

test('Each address and each key id has a warning, where the lines read the same',
  async () => {
    const { element, request, logged } = await setUp({
      httpClient: { get: async () => { throw new Error('no route'); } }
    });
    const evidence = (sealed) => ({ 'query.humanconfidence': sealed });
    for (const sealed of ['resultOneNotReal', 'resultTwoNotReal']) {
      await request(at(`https://agent.example/${sealed}`),
        { evidence: evidence(sealed) });
      element.reportSharedSecret(
        'hmac-sha256', sealed, (text) => text.replace(sealed, '[hidden]'));
    }
    const lines = logged();
    expect(lines.map(([level]) => level)).toEqual(new Array(4).fill('warn'));
    expect(lines[2]).toEqual(lines[0]);
    expect(lines[3]).toEqual(lines[1]);
  });

test('A line is changed by any element of the pipeline, given the element',
  async () => {
    const element = new AgentSignatureElement({
      clock: () => NOW,
      httpClient: { get: async () => { throw new Error('no route'); } }
    });
    const given = [];
    const other = new FlowElement({ dataKey: 'other', processInternal () {} });
    other.errorLogText = (text, flowData, error, failed) => {
      given.push([error, failed]);
      return text.replace('/one', '/two');
    };
    const pipeline = new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    }).add(element).add(other).build();
    const lines = [];
    pipeline.on('warn', (line) => lines.push(line));
    const flowData = pipeline.createFlowData();
    for (const [key, value] of Object.entries({
      'header.signature': 'sig1=:AAAA:',
      'header.signature-input': 'sig1=("@authority" "signature-agent";' +
        'key="agent1");created=1735689600;expires=4889289600;keyid="k";' +
        'tag="web-bot-auth"',
      'header.signature-agent': `agent1=${at('https://agent.example/one')}`,
      'header.host': 'example.com',
      'header.protocol': 'https'
    })) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();
    expect(lines).toEqual([failure('https://agent.example/two', 'no route')]);
    expect(given).toContainEqual([undefined, element]);
  });
