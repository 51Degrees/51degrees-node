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

const { PipelineBuilder, BasicListEvidenceKeyFilter, ElementDataDictionary } =
  require('fiftyone.pipeline.core');
const Engine = require('../engine');

// An engine with a cache of its own, which gives the value of its header.
const engineOf = (header) => {
  const stored = new Map();
  const engine = new Engine({
    dataKey: 'same',
    cache: {
      get: (key) => stored.get(key),
      put: (key, value) => { stored.set(key, value); }
    },
    evidenceKeyFilter: new BasicListEvidenceKeyFilter([header]),
    processInternal: function (flowData) {
      flowData.setElementData(new ElementDataDictionary({
        flowElement: this,
        contents: { value: flowData.evidence.get(header) }
      }));
    }
  });
  return { engine, stored };
};

const newBuilder = () => new PipelineBuilder({
  addJavaScriptBuilder: false,
  useSetHeaderProperties: false
});

// As a Pipeline of an earlier version of the core package is.
const earlierCore = (pipeline) => new Proxy(pipeline, {
  get: (target, name) => name === 'allFlowElements'
    ? undefined
    : Reflect.get(target, name)
});

const inTurn = (builder, engines) => engines.forEach((e) => builder.add(e));
const inParallel = (builder, engines) => builder.addParallel(engines);

// The one that sets its data last is under the data key. Its data is cached
// by it, and in a parallel step by no other.
test.each([
  ['in turn', inTurn, 0, [1, 1]],
  ['in parallel', inParallel, 0, [0, 1]],
  ['in parallel, where the first is the slower', inParallel, 1, [1, 0]]
])('an engine caches only its own data, elements %s',
  async (_, add, ticks, cached) => {
    for (const made of [(pipeline) => pipeline, earlierCore]) {
      const both = [engineOf('header.one'), engineOf('header.two')];
      const [{ engine: first }] = both;
      const process = first.processInternal;
      first.processInternal = async function (flowData) {
        for (let i = 0; i < ticks; i++) {
          await undefined;
        }
        process.call(this, flowData);
      };
      const builder = newBuilder();
      add(builder, both.map(({ engine }) => engine));
      const flowData = made(builder.build()).createFlowData();
      flowData.evidence.addObject({ 'header.one': '1', 'header.two': '2' });
      await flowData.process();
      expect(flowData.errors).toEqual({});
      expect(both.map(({ stored }) => stored.size)).toEqual(cached);
      both.forEach(({ engine, stored }) => stored.forEach((data) =>
        expect(data.flowElement).toBe(engine)));
    }
  });

test('an engine caches the data of an engine it wraps', async () => {
  let processed = 0;
  const inner = engineOf('header.one').engine;
  const { engine: outer } = engineOf('header.one');
  outer.processInternal = (flowData) => {
    processed += 1;
    return inner.processInternal(flowData);
  };
  const pipeline = newBuilder().add(outer).build();
  for (let i = 0; i < 3; i++) {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.one', '1');
    await flowData.process();
    expect(flowData.get('same').get('value')).toBe('1');
  }
  expect(processed).toBe(1);
});

test.each([
  undefined, null
])('a Flow Data made by hand can have %s for its Pipeline', async (pipeline) => {
  const { engine, stored } = engineOf('header.one');
  let data;
  await engine.process({
    pipeline,
    evidence: { getAll: () => ({ 'header.one': '1' }), get: () => '1' },
    setElementData: (given) => { data = given; },
    get: () => data
  });
  expect(stored.size).toBe(1);
  expect([...stored.values()][0]).toBe(data);
});
