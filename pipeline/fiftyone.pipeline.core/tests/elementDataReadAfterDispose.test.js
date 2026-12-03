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

// Element Data from a pool goes back to it when its Flow Data is disposed,
// and the next request may be given the same storage. A reference kept
// after dispose must throw when read, and never give the next request's
// values. Each test keeps a reference, disposes, processes another request,
// and checks the old reference throws while the new one reads its own.

const util = require('util');
const core = require('fiftyone.pipeline.core');

const disposed = /Flow Data that held the data for element ".*" has been disposed/;

// Writes values named by the request, including a header the set headers
// element turns into a response header, so every pooled element's values
// differ from one request to the next.
const visitor = () => new core.FlowElement({
  dataKey: 'visitor',
  evidenceKeyFilter: new core.BasicListEvidenceKeyFilter(['query.visitor']),
  properties: {
    name: { name: 'name', type: 'string' },
    'SetHeaderBrowserAccept-CH': {
      name: 'SetHeaderBrowserAccept-CH', type: 'string'
    }
  },
  processInternal: function (flowData) {
    const name = flowData.evidence.get('query.visitor');
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { name, 'SetHeaderBrowserAccept-CH': 'Sec-CH-' + name }
    }));
  }
});

// Throws unless the read throws the error for disposed data, naming the
// read that failed.
const throwsDisposed = (name, read) => {
  let error;
  try {
    read();
  } catch (e) {
    error = e;
  }
  if (!(error instanceof Error) || !disposed.test(error.message)) {
    throw new Error(name + ' gave no error for disposed data, but ' +
      (error === undefined ? 'returned' : error.message));
  }
};

const build = () => new core.PipelineBuilder()
  .add(visitor())
  .build();

const processed = async (pipeline, name) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('query.visitor', name);
  flowData.evidence.add('query.session-id', 'session-' + name);
  await flowData.process();
  return flowData;
};

// Each pooled element, its data key, the property it gives and a check that
// a value read from it belongs to the named request.
const pooled = [
  ['sequence', 'session-id',
    (value, name) => expect(value).toBe('session-' + name)],
  ['jsonbundler', 'json',
    (value, name) => expect(value.visitor.name).toBe(name)],
  ['javascriptbuilder', 'javascript',
    (value, name) => expect(value).toContain(name)],
  ['set-headers', 'responseheadersdictionary',
    (value, name) => expect(value['Accept-CH']).toBe('Sec-CH-' + name)]
];

// Every way a caller reads Element Data, each of which must throw once the
// Flow Data that held it is disposed.
const reads = (data, property) => [
  ['get', () => data.get(property)],
  ['a property by name', () => data[property]],
  ['getAsString', () => data.getAsString(property)],
  ['contents', () => data.contents],
  ['the values it keeps', () => data._contents],
  ['iteration', () => [...data]],
  ['Object.keys', () => Object.keys(data)],
  ['a property descriptor',
    () => Object.getOwnPropertyDescriptor(data, '_contents')],
  ['in', () => property in data],
  ['JSON.stringify', () => JSON.stringify(data)],
  ['String', () => String(data)],
  ['util.inspect', () => util.inspect(data)],
  ['a write', () => { data._contents = {}; }]
];

describe.each(pooled)('Pooled Element Data of %s', (key, property, owns) => {
  test('throws on every read once disposed, before another request',
    async () => {
      const pipeline = build();
      const first = await processed(pipeline, 'A');
      const kept = first.get(key);
      owns(kept.get(property), 'A');
      first.dispose();
      for (const [name, read] of reads(kept, property)) {
        throwsDisposed(name, read);
      }
    });

  test('throws once disposed and reused, and the new data reads its own ' +
    'values', async () => {
    const pipeline = build();
    const first = await processed(pipeline, 'A');
    const kept = first.get(key);
    first.dispose();
    const second = await processed(pipeline, 'B');
    const fresh = second.get(key);
    expect(pipeline.flowElements[key].elementDataPool.created).toBe(1);
    for (const [name, read] of reads(kept, property)) {
      throwsDisposed(name, read);
    }
    owns(fresh.get(property), 'B');
    owns(fresh[property], 'B');
    owns(second[key][property], 'B');
    second.dispose();
  });

  test('keeps nothing in a kept Flow Data once disposed', async () => {
    const pipeline = build();
    const first = await processed(pipeline, 'A');
    first.dispose();
    const second = await processed(pipeline, 'B');
    expect(() => first.get(key)).toThrow();
    expect(() => first[key]).toThrow();
    expect(first.tryGet(key)).toBeUndefined();
    expect(first.listElementData()).toEqual([]);
    expect(Object.keys(first.data)).toEqual([]);
    owns(second.get(key).get(property), 'B');
    second.dispose();
  });

  test('throws on a read that waits while the Flow Data is disposed and ' +
    'reused', async () => {
    const pipeline = build();
    const first = await processed(pipeline, 'A');
    const kept = first.get(key);
    // getAsync reads once its wait has ended, by which time the data has
    // gone back to its pool and been given to the next request.
    const waiting = kept.getAsync(property);
    first.dispose();
    const second = pipeline.createFlowData();
    second.evidence.add('query.visitor', 'B');
    second.evidence.add('query.session-id', 'session-B');
    const processing = second.process();
    await expect(waiting).rejects.toThrow(disposed);
    await processing;
    owns(second.get(key).get(property), 'B');
    second.dispose();
  });
});

describe('Pooled Element Data of a Flow Element of your own', () => {
  test('throws once disposed, even when the pool is full and drops it',
    async () => {
      const element = new core.FlowElement({
        dataKey: 'own',
        processInternal: function (flowData) {
          const data = this.pooledElementData(() =>
            new core.ElementDataDictionary({ flowElement: this, contents: {} }));
          data.contents = { name: 'own' };
          flowData.setElementData(data);
        }
      });
      const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
        .add(element)
        .build();
      element.elementDataPool = new core.ElementDataPool({ size: 0 });
      const flowData = await processed(pipeline, 'A');
      const kept = flowData.get('own');
      flowData.dispose();
      expect(element.elementDataPool.size).toBe(0);
      expect(() => kept.get('name')).toThrow(disposed);
    });
});
