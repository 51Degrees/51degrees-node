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

// The Cloud Request Engine builds its request while it processes, starts it,
// and returns without waiting for the response, which is the task of its
// 'cloud' lazy property. Every reader waits for that task, the task never
// reads the Flow Data, and a failed request is recorded once, as the Cloud
// Request Engine's error.

const { PipelineBuilder, FlowElement } = require('fiftyone.pipeline.core');
const { LruCache } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');
const CloudEngine = require('../cloudEngine');
const MockRequestClient = require('./classes/mockRequestClient');

// Answers the evidence keys and properties at once, and each request for
// a result only when the test says.
class HeldClient extends MockRequestClient {
  constructor () {
    super();
    this.posts = 0;
    this.held = [];
  }

  post (url, headers, data) {
    this.posts++;
    return new Promise((resolve, reject) => {
      this.held.push({ resolve, reject });
    });
  }

  answer () {
    this.held.shift().resolve(JSON.stringify(this.json));
  }

  fail (error) {
    this.held.shift().reject(error);
  }
}

// Answers the evidence keys and properties, and throws at once when asked
// for a result, before it gives a promise.
class ThrowingClient extends MockRequestClient {
  constructor () {
    super();
    this.posts = 0;
  }

  post (url, headers, data) {
    this.posts++;
    throw new URIError('URI malformed');
  }
}

// A cloud engine for the device part of the response.
const deviceEngine = (dataKey = 'device') => {
  const engine = new CloudEngine();
  engine.dataKey = dataKey;
  return engine;
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('The Cloud Request Engine response', () => {
  test('is not waited for by the engine\'s process function', async () => {
    const client = new HeldClient();
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine).build();
    await engine.ready();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'iPhone');
    const outcome = await Promise.race([
      engine.process(flowData).then(() => 'returned'),
      pause(500).then(() => 'still waiting')]);
    expect(outcome).toBe('returned');
    expect(client.posts).toBe(1);
    client.answer();
    expect(JSON.parse(await flowData.cloud.getAsync('cloud')))
      .toEqual(client.json);
  });

  test('is waited for by every cloud engine that reads it', async () => {
    const client = new HeldClient();
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine)
      .add(deviceEngine())
      .build();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'iPhone');
    const processing = flowData.process();
    while (client.held.length === 0) {
      await pause(5);
    }
    await pause(20);
    client.answer();
    await processing;
    expect(flowData.device.get('ismobile').value).toBe(false);
    expect(JSON.parse(flowData.cloud.get('cloud'))).toEqual(client.json);
  });

  test('is fetched by a task that does not read the Flow Data', async () => {
    const client = new HeldClient();
    client.json = Object.assign({ warnings: ['a warning'] }, client.json);
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine).build();
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    await engine.ready();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'iPhone');
    await engine.process(flowData);
    const cloud = flowData.get('cloud');
    // Every read of the Flow Data from now on fails.
    for (const name of ['pipeline', 'evidence', 'data', 'errors']) {
      Object.defineProperty(flowData, name, {
        get () { throw new Error('the Flow Data was read'); }
      });
    }
    client.answer();
    expect(JSON.parse(await cloud.getAsync('cloud'))).toEqual(client.json);
    expect(warnings).toContain('a warning');
  });

  test('that fails is recorded once, as the Cloud Request Engine\'s error',
    async () => {
      const client = new HeldClient();
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client
      });
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine)
        .add(deviceEngine('device'))
        .add(deviceEngine('location'))
        .build();
      pipeline.suppressProcessExceptions = true;
      pipeline.on('error', () => {});
      const flowData = pipeline.createFlowData();
      flowData.evidence.add('header.user-agent', 'iPhone');
      const processing = flowData.process();
      while (client.held.length === 0) {
        await pause(5);
      }
      client.fail({ statusCode: 500, headers: {}, content: '' });
      await processing;
      expect(Object.keys(flowData.errors)).toEqual(['cloud']);
      expect(flowData.errors.cloud).toBe(engine.errors);
      expect(() => flowData.device.get('ismobile'))
        .toThrow('an upstream cloud request failed');
    });

  test('that fails is not cached', async () => {
    const client = new HeldClient();
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client,
      cache: new LruCache({ size: 10 })
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine).build();
    pipeline.on('error', () => {});
    await engine.ready();
    const process = async (respond) => {
      const flowData = pipeline.createFlowData();
      flowData.evidence.add('header.user-agent', 'iPhone');
      const processing = flowData.process().then(() => 'ok', () => 'failed');
      while (client.held.length === 0) {
        await pause(5);
      }
      respond();
      return processing;
    };
    expect(await process(() => client.fail({ statusCode: 500, headers: {}, content: '' })))
      .toBe('failed');
    expect(await process(() => client.answer())).toBe('ok');
    expect(client.posts).toBe(2);
  });

  test('that fails before the engine returns is recorded and not cached',
    async () => {
      const client = new ThrowingClient();
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client,
        cache: new LruCache({ size: 10 })
      });
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine).build();
      pipeline.suppressProcessExceptions = true;
      pipeline.on('error', () => {});
      await engine.ready();
      const process = async () => {
        const flowData = pipeline.createFlowData();
        flowData.evidence.add('header.user-agent', 'iPhone');
        await flowData.process();
        return flowData;
      };
      const first = await process();
      expect(Object.keys(first.errors)).toEqual(['cloud']);
      expect(String(first.errors.cloud)).toContain('URI malformed');
      // The same Evidence is sent again, not served from the cache.
      const second = await process();
      expect(Object.keys(second.errors)).toEqual(['cloud']);
      expect(String(second.errors.cloud)).toContain('URI malformed');
      expect(client.posts).toBe(2);
    });
});

// An element that is not marked as reading lazy properties with getAsync,
// such as a customer's own element or an engine from an earlier release,
// may read the response with get while it processes, so the Cloud Request
// Engine waits for the response before such an element runs.
describe('The Cloud Request Engine response, before an element that reads ' +
  'it with get', () => {
  // Processes one request, answering or failing it once it is held.
  const processHeld = async (pipeline, client, respond) => {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'iPhone');
    const processing = flowData.process();
    while (client.held.length === 0) {
      await pause(5);
    }
    await pause(20);
    respond();
    await processing;
    return flowData;
  };

  test('is waited for before a plain FlowElement runs', async () => {
    const client = new HeldClient();
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    });
    let seen;
    const reader = new FlowElement({
      dataKey: 'reader',
      processInternal: (flowData) => {
        seen = flowData.get('cloud').get('cloud');
      }
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine)
      .add(reader)
      .build();
    const flowData = await processHeld(pipeline, client,
      () => client.answer());
    expect(Object.keys(flowData.errors)).toEqual([]);
    expect(JSON.parse(seen)).toEqual(client.json);
  });

  test('is waited for before a cloud engine subclass that reads it with get',
    async () => {
      class OldStyleEngine extends CloudEngine {
        processInternal (flowData) {
          this.seen = JSON.parse(flowData.get('cloud').get('cloud'));
        }
      }
      const client = new HeldClient();
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client
      });
      const oldStyle = new OldStyleEngine();
      oldStyle.dataKey = 'device';
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine)
        .add(oldStyle)
        .build();
      const flowData = await processHeld(pipeline, client,
        () => client.answer());
      expect(Object.keys(flowData.errors)).toEqual([]);
      expect(oldStyle.seen).toEqual(client.json);
    });

  // A subclass of the engine written for an earlier release reads the
  // response with get once the engine's own processing has finished.
  test.each([
    ['a marked engine', () => [deviceEngine()]],
    ['nothing', () => []]
  ])('is waited for by a subclass of the engine that reads it with get, ' +
    'followed by %s', async (after, followers) => {
    class OldStyleRequestEngine extends CloudRequestEngine {
      processInternal (flowData) {
        return super.processInternal(flowData).then(() => {
          this.seen = JSON.parse(flowData.get('cloud').get('cloud'));
        });
      }
    }
    const client = new HeldClient();
    const engine = new OldStyleRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    });
    const builder = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine);
    followers().forEach((element) => builder.add(element));
    const flowData = await processHeld(builder.build(), client,
      () => client.answer());
    expect(Object.keys(flowData.errors)).toEqual([]);
    expect(engine.seen).toEqual(client.json);
  });

  test('is not waited for when only marked elements follow', async () => {
    const client = new HeldClient();
    const engine = new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine)
      .add(deviceEngine())
      .build();
    await engine.ready();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'iPhone');
    const outcome = await Promise.race([
      engine.process(flowData).then(() => 'returned'),
      pause(500).then(() => 'still waiting')]);
    expect(outcome).toBe('returned');
    client.answer();
    expect(JSON.parse(await flowData.cloud.getAsync('cloud')))
      .toEqual(client.json);
  });

  test('that fails is still recorded once, as the engine\'s error',
    async () => {
      const client = new HeldClient();
      const engine = new CloudRequestEngine({
        resourceKey: 'AAAAAAAAAAAA',
        requestClient: client
      });
      const reader = new FlowElement({
        dataKey: 'reader',
        processInternal: () => {}
      });
      const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
        .add(engine)
        .add(reader)
        .build();
      pipeline.suppressProcessExceptions = true;
      pipeline.on('error', () => {});
      const flowData = await processHeld(pipeline, client,
        () => client.fail({ statusCode: 500, headers: {}, content: '' }));
      expect(Object.keys(flowData.errors)).toEqual(['cloud']);
      expect(flowData.errors.cloud).toBe(engine.errors);
    });
});
