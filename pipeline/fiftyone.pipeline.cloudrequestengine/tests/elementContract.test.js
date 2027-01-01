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

// What each element of this package declares. The names come from the
// Element Data table of cloud-request-engine.md, where Node calls both the
// Data Key and the Property cloud, and from the stand-in cloud service's
// list for the cloud engines.

const exported = require('..');
const core = require('../../fiftyone.pipeline.core');
const MockRequestClient = require('./classes/mockRequestClient');
const { elementNames, expectContract } =
  require('../../fiftyone.pipeline.engines/tests/elementContract');

const property = (Name) => ({ Name, Type: 'String', Category: 'Test' });

const PRODUCTS = {
  Products: {
    CloudEngineBase: { Properties: [property('IsMobile')] },
    derived: { Properties: [property('HumanConfidence')] },
    browserderived: { Properties: [property('BrowserConfidence')] }
  }
};

const CLOUD_ENGINES = {
  CloudEngine: { dataKey: 'CloudEngineBase', populates: ['ismobile'] },
  DerivedCloudEngine: { dataKey: 'derived', populates: ['humanconfidence'] },
  BrowserDerivedCloudEngine: {
    dataKey: 'browserderived',
    populates: ['browserconfidence']
  }
};

// Lets the stand-in's answers, and all that follows from them, finish.
const settle = () => new Promise((resolve) => setImmediate(resolve));

// A Pipeline of the Cloud Request Engine and one cloud engine.
const build = (cloudEngine, requestClient, addJavaScriptBuilder = false) => {
  const request = new exported.CloudRequestEngine({
    resourceKey: 'AAAAAAAAAAAA',
    requestClient
  });
  const pipeline = new core.PipelineBuilder({
    addJavaScriptBuilder,
    useSetHeaderProperties: false
  }).add(request).add(cloudEngine).build();
  return { pipeline, request };
};

test('every element this package exports is covered', () => {
  expect(elementNames(exported))
    .toEqual(['CloudRequestEngine', ...Object.keys(CLOUD_ENGINES)].sort());
});

test('CloudRequestEngine', async () => {
  const { request } = build(new exported.CloudEngine(),
    new MockRequestClient({ properties: PRODUCTS }));
  await settle();
  expectContract(request, {
    dataKey: 'cloud',
    accepts: ['header.user-agent', 'query.51d_profileids'],
    populates: ['cloud']
  });
});

// The Properties are there once discovery has answered, which it does as the
// Pipeline is built (cloud-aspect-engine.md, Start-up activity).
test.each(Object.entries(CLOUD_ENGINES))(
  '%s, before a request is processed', async (name, expected) => {
    const engine = new exported[name]();
    build(engine, new MockRequestClient({ properties: PRODUCTS }));
    await settle();
    expectContract(engine, { ...expected, accepts: [] });
  });

test('a cloud engine has no Properties until discovery has answered',
  async () => {
    const engine = new exported.CloudEngine();
    let answer;
    const client = new MockRequestClient({ properties: PRODUCTS });
    const get = client.get.bind(client);
    const waiting = new Promise((resolve) => { answer = resolve; });
    client.get = (...args) => waiting.then(() => get(...args));
    build(engine, client);
    await settle();
    expect(engine.getProperties()).toEqual({});

    answer();
    await settle();
    await settle();
    expect(Object.keys(engine.getProperties())).toEqual(['ismobile']);
  });

test('a cloud engine whose product the key lacks has no Properties',
  async () => {
    const engine = new exported.BrowserDerivedCloudEngine();
    build(engine, new MockRequestClient());
    await settle();
    expect(engine.getProperties()).toEqual({});
  });

test('a cloud engine has no Properties while discovery fails', async () => {
  const engine = new exported.CloudEngine();
  const { pipeline } = build(engine,
    new MockRequestClient({ error: new Error('no answer') }));
  pipeline.on('error', () => {});
  await settle();
  expect(engine.getProperties()).toEqual({});
});

// Classes that extend an engine, as a site's own can.
class OwnList extends exported.CloudEngine {
  constructor () {
    super(...arguments);
    this.properties = { own: { name: 'Own', type: 'string' } };
  }

  processInternal (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this, contents: { own: 'kept' }
    }));
  }
}

class OwnKey extends exported.CloudRequestEngine {
  constructor () {
    super(...arguments);
    this.dataKey = 'second';
  }
}

const jsonOf = async (pipeline) =>
  JSON.parse(JSON.stringify(
    (await pipeline.createFlowData().process()).jsonbundler.json));

test('a list set by a class that extends a cloud engine is kept', async () => {
  const engine = new OwnList();
  const { pipeline } = build(engine,
    new MockRequestClient({ properties: PRODUCTS }), true);
  await settle();
  expect(Object.keys(engine.getProperties())).toEqual(['own']);
  expect((await jsonOf(pipeline)).cloudenginebase).toEqual({ own: 'kept' });
});

test('the raw response stays out of the page under another Data Key',
  async () => {
    const requestClient = new MockRequestClient({ properties: PRODUCTS });
    const resourceKey = 'AAAAAAAAAAAA';
    const second = new OwnKey({ resourceKey, requestClient });
    const pipeline = new core.PipelineBuilder()
      .add(new exported.CloudRequestEngine({ resourceKey, requestClient }))
      .add(second).build();
    await settle();
    expect(second.getProperties()).toEqual({});
    const json = await jsonOf(pipeline);
    expect(json.second).toEqual({});
    expect(json.cloud).toBeUndefined();
  });

test('getWhere finds the response by its type', async () => {
  const { pipeline } = build(new exported.CloudEngine(),
    new MockRequestClient({
      properties: PRODUCTS,
      json: { cloudenginebase: { ismobile: 'yes' } }
    }));
  const flowData = await pipeline.createFlowData().process();
  expect(JSON.parse(flowData.getWhere('type', 'string').cloud))
    .toEqual({ cloudenginebase: { ismobile: 'yes' } });
});
