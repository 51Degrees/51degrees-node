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

// Element Data is reused through an object pool. An instance goes back to
// its pool only when the Flow Data that holds it is disposed and its
// processing has finished, and one taken from a pool starts with no values
// and open for writing. These tests count the instances made.

const core = require('fiftyone.pipeline.core');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Element Data that counts the instances made.
let made = 0;
class CountedData extends core.ElementDataDictionary {
  constructor (options) {
    super(options);
    made += 1;
  }
}

// A Flow Element that takes its Element Data from its pool, records the
// values the instance held when taken, then writes its own.
const pooled = (dataKey, wait, held) => new core.FlowElement({
  dataKey,
  evidenceKeyFilter: new core.BasicListEvidenceKeyFilter(['query.request']),
  processInternal: function (flowData) {
    const data = this.pooledElementData(
      () => new CountedData({ flowElement: this, contents: {} }));
    if (held) {
      held.push(Object.keys(data.contents));
    }
    flowData.setElementData(data);
    return pause(wait).then(() => {
      data.contents = {
        name: dataKey,
        request: flowData.evidence.get(
          'query.request')
      };
    });
  }
});

// A Pipeline with the elements the builder adds, being the sequence, JSON
// and JavaScript builder elements, and pooled elements alone and in a
// parallel group.
const build = (held) => new core.PipelineBuilder()
  .add(pooled('alone', 0, held))
  .addParallel([pooled('slow', 5), pooled('fast', 0)])
  .build();

// Processes one request and checks the values of each pooled Flow Element
// are its own.
const request = async (pipeline, index,
  keys = ['alone', 'slow', 'fast']) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('query.request', String(index));
  await flowData.process();
  for (const key of keys) {
    expect(flowData.get(key).get('request')).toBe(String(index));
  }
  return flowData;
};

beforeEach(() => {
  made = 0;
});

describe('Element Data pools', () => {
  test('make one instance for each Flow Element over many requests when ' +
    'each Flow Data is disposed', async () => {
    const held = [];
    const pipeline = build(held);
    for (let i = 0; i < 100; i++) {
      (await request(pipeline, i)).dispose();
    }
    expect(made).toBe(3);
    // Every Flow Element of the Pipeline that pools, including those the
    // builder adds, made one instance.
    const pools = Object.values(pipeline.flowElements)
      .filter((element) => element.elementDataPool !== undefined);
    expect(pools.map((element) => element.dataKey).sort()).toEqual(
      ['alone', 'fast', 'javascriptbuilder', 'jsonbundler', 'sequence',
        'set-headers', 'slow'].sort());
    for (const element of pools) {
      expect(element.elementDataPool.created).toBe(1);
    }
    // An instance taken from a pool held no values.
    expect(held.every((keys) => keys.length === 0)).toBe(true);
  });

  test('take no instance from a Flow Data that is not disposed',
    async () => {
      const pipeline = build();
      const kept = [];
      for (let i = 0; i < 10; i++) {
        kept.push(await request(pipeline, i));
      }
      expect(made).toBe(30);
      kept.forEach((flowData, i) => {
        expect(flowData.get('slow').get('request')).toBe(String(i));
      });
    });

  test('take back an instance from a Flow Data disposed while it ' +
    'processes only once its processing has finished', async () => {
    const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
      .add(pooled('slow', 20))
      .build();
    const first = pipeline.createFlowData();
    first.evidence.add('query.request', 'first');
    // Held as a value, so a failure is seen by the expect below.
    const firstDone = first.process().then(() => undefined, (e) => e);
    first.dispose();
    const second = await request(pipeline, 2, ['slow']);
    expect(await firstDone).toBeUndefined();
    // The first instance was still being written, so the second request
    // made its own.
    expect(made).toBe(2);
    second.dispose();
    (await request(pipeline, 3, ['slow'])).dispose();
    (await request(pipeline, 4, ['slow'])).dispose();
    expect(made).toBe(2);
  });

  test('keep no more instances than their size', () => {
    const element = pooled('bounded', 0);
    const pool = new core.ElementDataPool({ size: 2 });
    const create = () => new CountedData({
      flowElement: element,
      contents: {}
    });
    const taken = [pool.take(create), pool.take(create), pool.take(create)];
    taken.forEach((data) => pool.give(data));
    expect(pool.size).toBe(2);
    expect(made).toBe(3);
    pool.take(create);
    pool.take(create);
    pool.take(create);
    expect(made).toBe(4);
  });

  test('give an instance taken from a pool no values and open it for ' +
    'writing', async () => {
    const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
      .add(pooled('one', 0))
      .build();
    const flowData = await request(pipeline, 1, ['one']);
    const data = flowData.get('one');
    // A finished instance refuses a write.
    expect(() => { data.contents = {}; }).toThrow();
    flowData.dispose();
    const again = pipeline.flowElements.one.elementDataPool.take(
      () => new CountedData({
        flowElement: pipeline.flowElements.one,
        contents: {}
      }));
    // The same instance behind a new reference. The old one throws.
    expect(made).toBe(1);
    expect(again).not.toBe(data);
    expect(() => data.get('name')).toThrow(/has been disposed/);
    expect(Object.keys(again.contents)).toEqual([]);
    again.contents = { name: 'written' };
    expect(again.get('name')).toBe('written');
  });
});

// A promise that settles only when the test says.
const deferred = () => {
  const d = {};
  d.promise = new Promise((resolve) => { d.resolve = resolve; });
  return d;
};

describe('Pooled Element Data with a lazy property', () => {
  // Specification, resource-cleanup.md: "An instance goes back to its pool
  // only when the Flow Data that holds it is disposed and any lazy task
  // writing it has finished", and one taken from a pool starts "with no
  // values and open for writing".
  test('is reused only once its lazy task has finished, with no lazy ' +
    'property, and the last request\'s task writes nothing into it',
  async () => {
    // For each request that has a lazy property, its task, and the instance
    // the Flow Element was given once it has it.
    const lazy = {};
    const element = new core.FlowElement({
      dataKey: 'lazy',
      evidenceKeyFilter: new core.BasicListEvidenceKeyFilter(
        ['query.request']),
      processInternal: function (flowData) {
        const data = this.pooledElementData(
          () => new CountedData({ flowElement: this, contents: {} }));
        const request = flowData.evidence.get('query.request');
        data.contents = { request };
        if (lazy[request] !== undefined) {
          data.addLazyProperty('answer', lazy[request].task.promise);
          // Kept rather than resolved with, as a promise would read 'then'
          // from the Element Data, which has no such property.
          lazy[request].data = data;
          lazy[request].took.resolve();
        }
        flowData.setElementData(data);
      }
    });
    const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
      .add(element)
      .build();
    const create = () => new CountedData({
      flowElement: element,
      contents: {}
    });

    // The first request has a lazy property whose task has not finished,
    // and its Flow Data is disposed while it processes.
    lazy.first = { task: deferred(), took: deferred() };
    const first = pipeline.createFlowData();
    first.evidence.add('query.request', 'first');
    // Held as a value, so a failure is seen by the expect below.
    const firstDone = first.process().then(() => undefined, (e) => e);
    first.dispose();
    await lazy.first.took.promise;
    const firstData = lazy.first.data;

    // The task has not finished, so the next request is given another
    // instance.
    const second = await request(pipeline, 'second', ['lazy']);
    expect(second.get('lazy')).not.toBe(firstData);
    expect(made).toBe(2);
    second.dispose();

    lazy.first.task.resolve('first answer');
    expect(await firstDone).toBeUndefined();

    // The task has finished, so the instance went back, and the next
    // request is given it, behind a new reference, with no lazy property.
    // The reference the first request had throws.
    const third = await request(pipeline, 'third', ['lazy']);
    const reused = third.get('lazy');
    expect(reused).not.toBe(firstData);
    expect(made).toBe(2);
    expect(() => firstData.get('request')).toThrow(/has been disposed/);
    expect(reused.hasLazyProperties()).toBe(false);
    expect(reused.isLazyProperty('answer')).toBe(false);
    expect(() => reused.get('answer')).toThrow(/Property "answer" not found/);
    third.dispose();

    // Processing finishes only once every lazy task has, so a disposed Flow
    // Data never gives back an instance whose task is still running. Giving
    // it back as dispose does, while its task runs, shows such a task writes
    // nothing into the instance once it is reused.
    const stale = deferred();
    const taken = element.elementDataPool.take(create);
    expect(made).toBe(2);
    taken.addLazyProperty('answer', stale.promise);
    core.ElementDataPool.release(taken);

    lazy.fourth = { task: deferred(), took: deferred() };
    const fourth = pipeline.createFlowData();
    fourth.evidence.add('query.request', 'fourth');
    const fourthDone = fourth.process().then(() => undefined, (e) => e);
    await lazy.fourth.took.promise;
    const fourthData = lazy.fourth.data;
    expect(made).toBe(2);
    expect(() => taken.get('request')).toThrow(/has been disposed/);

    // The last request's task finishes after the instance was reused. Its
    // handler was added first, so it has run once this await returns.
    stale.resolve('stale answer');
    await stale.promise;
    expect(fourthData.get('request')).toBe('fourth');
    expect(fourthData.hasPendingLazyProperties()).toBe(true);
    expect(() => fourthData.get('answer')).toThrow(/getAsync\("answer"\)/);

    lazy.fourth.task.resolve('fourth answer');
    expect(await fourthDone).toBeUndefined();
    expect(fourth.get('lazy')).toBe(fourthData);
    expect(fourth.get('lazy').get('answer')).toBe('fourth answer');
    expect(made).toBe(2);
    fourth.dispose();
  });
});
