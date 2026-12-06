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

// A result that holds a value created for one request, such as a 51Did,
// must never be stored in the cache or served from it.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { LruCache, AspectDataDictionary } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');

// Default products from the stand-in client. The browser test cases add
// browserderived to them.
const defaultProducts = () => new MockRequestClient().properties.Products;

const baseJson = {
  device: { ismobile: false },
  javascriptProperties: []
};

// Answers each request with the next body, and counts the requests. Under a
// resource key the evidence keys and accessible properties are both gets.
class CountingClient extends MockRequestClient {
  constructor (bodies) {
    super({ json: bodies[0] });
    this.bodies = bodies;
    this.posts = 0;
    this.gets = 0;
  }

  post (url, headers, data) {
    this.json = this.bodies[Math.min(this.posts, this.bodies.length - 1)];
    this.posts++;
    return super.post(url, headers, data);
  }

  get (url, origin) {
    this.gets++;
    return super.get(url, origin);
  }
}

const request = async (pipeline) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.User-Agent', 'iPhone');
  await flowData.process();
  return JSON.parse(flowData.cloud.cloud);
};

// No JavaScript elements, which these tests of the cache do not need.
const build = (client) => new PipelineBuilder({ addJavaScriptBuilder: false })
  .add(new CloudRequestEngine({
    resourceKey: 'AAAAAAAAAAAA',
    requestClient: client,
    cache: new LruCache({ size: 10 })
  })).build();

describe('cloud request engine cache', () => {
  // A default pipeline, with the Sequence Element giving each request a
  // session id and sequence. A request carrying either is made for one
  // visitor, so the cache neither serves nor stores it.
  test('serves no request from the cache in a default pipeline',
    async () => {
      const client = new CountingClient([baseJson]);
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client,
        cache: new LruCache({ size: 10 })
      });
      const pipeline = new PipelineBuilder().add(engine).build();
      await engine.ready();
      const sessions = [];
      for (let i = 0; i < 2; i++) {
        const flowData = pipeline.createFlowData();
        flowData.evidence.add('header.User-Agent', 'iPhone');
        await flowData.process();
        sessions.push(flowData.evidence.get('query.session-id'));
      }
      expect(typeof sessions[0]).toBe('string');
      expect(client.posts).toBe(2);
    });

  test('serves a repeated request from the cache with no cloud engine',
    async () => {
      // Nothing calls ready, as only a cloud engine does, so the engine has
      // to fetch its evidence keys itself before it builds a cache key.
      const client = new CountingClient([baseJson]);
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client,
        cache: new LruCache({ size: 10 })
      });
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine).build();
      for (let i = 0; i < 2; i++) {
        const flowData = pipeline.createFlowData();
        flowData.evidence.add('header.User-Agent', 'iPhone');
        await flowData.process();
      }
      expect(client.posts).toBe(1);
    });

  test('fetches the evidence keys and properties once for many requests',
    async () => {
      const client = new CountingClient([baseJson]);
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client,
        cache: new LruCache({ size: 10 })
      });
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine).build();
      for (let i = 0; i < 3; i++) {
        const flowData = pipeline.createFlowData();
        flowData.evidence.add('header.User-Agent', 'iPhone');
        await flowData.process();
      }
      await engine.ready();
      // One get for the evidence keys and one for the accessible properties.
      expect(client.gets).toBe(2);
      expect(client.posts).toBe(1);
    });

  test('serves a response with no 51Did from the cache', async () => {
    const client = new CountingClient([baseJson]);
    const pipeline = build(client);
    await request(pipeline);
    await request(pipeline);
    expect(client.posts).toBe(1);
  });

  test('does not store or serve a response with a top level fodid',
    async () => {
      const client = new CountingClient([
        { ...baseJson, fodid: 'first' },
        { ...baseJson, fodid: 'second' }
      ]);
      const pipeline = build(client);
      const first = await request(pipeline);
      const second = await request(pipeline);
      expect(client.posts).toBe(2);
      expect(first.fodid).toBe('first');
      expect(second.fodid).toBe('second');
    });

  // The specification says the member name is matched in any case.
  test.each(['FodId', 'FODID'])(
    'does not store or serve a response with a top level %s',
    async (name) => {
      const client = new CountingClient([
        { ...baseJson, [name]: 'first' },
        { ...baseJson, [name]: 'second' }
      ]);
      const pipeline = build(client);
      const first = await request(pipeline);
      const second = await request(pipeline);
      expect(client.posts).toBe(2);
      expect(first[name]).toBe('first');
      expect(second[name]).toBe('second');
    });

  test('does not serve a response with a fodid that it finds in the cache',
    async () => {
      const client = new CountingClient([baseJson]);
      const cache = new LruCache({ size: 10 });
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client,
        cache
      });
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine).build();
      await engine.ready();
      const flowData = pipeline.createFlowData();
      flowData.evidence.add('header.User-Agent', 'iPhone');
      const key = engine.cacheKey(flowData);
      cache.put(key, new AspectDataDictionary({
        flowElement: engine,
        contents: { cloud: JSON.stringify({ ...baseJson, fodid: 'stale' }) }
      }));
      await flowData.process();
      expect(client.posts).toBe(1);
      expect(JSON.parse(flowData.cloud.cloud)).toEqual(baseJson);
    });

  test('caches a response that has a fodid below the top level',
    async () => {
      const client = new CountingClient([
        { ...baseJson, device: { ismobile: false, fodid: 'inner' } }
      ]);
      const pipeline = build(client);
      await request(pipeline);
      await request(pipeline);
      expect(client.posts).toBe(1);
    });

  // Two answers, one for each request, so a request served from the cache
  // shows the first answer where it should show the second.
  const twoAnswers = [
    { ...baseJson, device: { ismobile: true } },
    { ...baseJson, device: { ismobile: false } }
  ];

  const requestWith = async (pipeline, key, value) => {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.User-Agent', 'iPhone');
    flowData.evidence.add(key, value);
    await flowData.process();
    return JSON.parse(flowData.cloud.cloud);
  };

  // A value whose name starts 51D_ is part of the cache key, under any
  // prefix, in any case and including the name 51D_ alone, whether or not
  // the cloud service lists it, as the engine sends it to the cloud.
  test.each([
    'cookie.51D_Q7Hx2bAnswer',
    'query.51D_Q7Hx2bAnswer',
    'cookie.51D_',
    'query.51d_',
    'COOKIE.51d_Anything',
    'session.51D_Q7Hx2bAnswer',
    'header.51D_Q7Hx2bAnswer',
    'server.51D_x',
    'form.51d_x'
  ])('gives requests that differ only in %s their own answers',
    async (key) => {
      const client = new CountingClient(twoAnswers);
      const pipeline = build(client);
      const first = await requestWith(pipeline, key, 'a');
      const second = await requestWith(pipeline, key, 'b');
      expect(client.posts).toBe(2);
      expect(first.device.ismobile).toBe(true);
      expect(second.device.ismobile).toBe(false);
    });

  test('serves a request with the same 51D_ value from the cache',
    async () => {
      const client = new CountingClient(twoAnswers);
      const pipeline = build(client);
      await requestWith(pipeline, 'cookie.51D_Q7Hx2bAnswer', 'a');
      const second =
        await requestWith(pipeline, 'cookie.51D_Q7Hx2bAnswer', 'a');
      expect(client.posts).toBe(1);
      expect(second.device.ismobile).toBe(true);
    });

  // With no evidence keys every cache key would be the same, so the cache
  // is not used.
  test('does not use the cache when the cloud lists no evidence keys',
    async () => {
      const client = new CountingClient(twoAnswers);
      client.keys = [];
      const pipeline = build(client);
      const first = await request(pipeline);
      const second = await request(pipeline);
      expect(client.posts).toBe(2);
      expect(first.device.ismobile).toBe(true);
      expect(second.device.ismobile).toBe(false);
    });

  // A sealed HumanConfidence is found in any element of the response.
  test('does not store or serve a response with a sealed HumanConfidence ' +
    'under device', async () => {
    const values = { HumanConfidence: 'sealed-value' };
    const client = new CountingClient([
      { ...baseJson, device: { ismobile: true, ...values } },
      { ...baseJson, device: { ismobile: false, ...values } }
    ]);
    const pipeline = build(client);
    await request(pipeline);
    const second = await request(pipeline);
    expect(client.posts).toBe(2);
    expect(second.device.ismobile).toBe(false);
  });

  // Browser tests are the JavaScript Properties of browserderived. These
  // cases tell them apart the way the caching rule says. All names are
  // made up.
  const typed = {
    Products: {
      ...defaultProducts(),
      browserderived: {
        Properties: [
          { Name: 'Q7Hx2b', Type: 'JavaScript' },
          { Name: 'W4tLabel', Type: 'String' }
        ]
      }
    }
  };
  // The type is text, which leaves javascriptProperties as the only way to
  // make it a JavaScript Property.
  const textTyped = {
    Products: {
      ...defaultProducts(),
      browserderived: { Properties: [{ Name: 'K2Mz9P', Type: 'String' }] }
    }
  };
  const untyped = {
    Products: { ...defaultProducts(), browserderived: { Properties: [] } }
  };
  const browserTestCases = [
    ['only the accessible Properties type it, in another letter case', typed,
      { browserderived: { Q7HX2B: 'run();' } }],
    ['only javascriptProperties lists it', textTyped,
      {
        browserderived: { k2mz9p: 'run();' },
        javascriptProperties: ['browserderived.k2mz9p']
      }],
    ['only javascriptProperties lists it, in another letter case', textTyped,
      {
        browserderived: { k2mz9p: 'run();' },
        javascriptProperties: ['BrowserDerived.K2Mz9P']
      }],
    ['the accessible Properties give no type and nothing lists it', untyped,
      // javascriptProperties is undefined, and JSON leaves it out entirely.
      {
        browserderived: { k2mz9p: 'run();' },
        javascriptProperties: undefined
      }]
  ];

  // The accessible Properties are supplied before the engine is built.
  const buildWith = (client, properties, cache) => {
    client.properties = properties;
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client,
      cache: cache || new LruCache({ size: 10 })
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine).build();
    return { engine, pipeline };
  };

  test.each(browserTestCases)('does not store a response with a browser ' +
    'test where %s', async (name, properties, body) => {
    const client = new CountingClient([{ ...baseJson, ...body }]);
    const { pipeline } = buildWith(client, properties);
    await request(pipeline);
    await request(pipeline);
    expect(client.posts).toBe(2);
  });

  test.each(browserTestCases)('does not serve a stored response with a ' +
    'browser test where %s', async (name, properties, body) => {
    const client = new CountingClient([baseJson]);
    const cache = new LruCache({ size: 10 });
    const { engine, pipeline } = buildWith(client, properties, cache);
    await engine.ready();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.User-Agent', 'iPhone');
    cache.put(engine.cacheKey(flowData), new AspectDataDictionary({
      flowElement: engine,
      contents: { cloud: JSON.stringify({ ...baseJson, ...body }) }
    }));
    await flowData.process();
    expect(client.posts).toBe(1);
    expect(JSON.parse(flowData.cloud.cloud)).toEqual(baseJson);
  });

  test.each([
    ['a Property of browserderived the accessible Properties type as text',
      { browserderived: { w4tlabel: 'plain' }, javascriptProperties: [] }],
    ['a Property of browserderived with no type that javascriptProperties ' +
      'leaves out', {
      browserderived: { k2mz9p: 'plain' },
      javascriptProperties: ['browserderived.other']
    }],
    ['a JavaScript Property of another element',
      {
        device: { q7hx2b: 'run();' },
        javascriptProperties: ['device.q7hx2b']
      }]
  ])('caches a response with %s', async (name, body) => {
    const client = new CountingClient([{ ...baseJson, ...body }]);
    const { pipeline } = buildWith(client, typed);
    await request(pipeline);
    await request(pipeline);
    expect(client.posts).toBe(1);
  });
});
