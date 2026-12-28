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

// Where the cloud request fails, each cloud engine still adds its Element
// Data. It holds no values, and a read of a Property says why.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../cloudRequestEngine');
const CloudEngine = require('../cloudEngine');
const MockRequestClient = require('./classes/mockRequestClient');

const FAILURE = { statusCode: 500, headers: {}, content: '' };

// Answers discovery, or fails it, and fails or answers each request for a
// result.
class FailingClient extends MockRequestClient {
  constructor ({ discovery = true, result = false } = {}) {
    super();
    this.discovery = discovery;
    this.result = result;
  }

  get (...args) {
    return this.discovery ? super.get(...args) : Promise.reject(FAILURE);
  }

  post (...args) {
    return this.result ? super.post(...args) : Promise.reject(FAILURE);
  }
}

const cloudEngine = (dataKey, Type = CloudEngine) => {
  const engine = new Type();
  engine.dataKey = dataKey;
  return engine;
};

const processed = async (client, ...engines) => {
  const builder = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    }));
  engines.forEach((engine) => builder.add(engine));
  const pipeline = builder.build();
  pipeline.suppressProcessExceptions = true;
  pipeline.on('error', () => {});
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.user-agent', 'iPhone');
  await flowData.process();
  return flowData;
};

const reason = (name, dataKey) => `Property '${name}' not found in data ` +
  `for element '${dataKey}'. This is because an upstream cloud request ` +
  'failed, so no data was available to populate the property.';

describe('A cloud engine whose cloud request failed', () => {
  test.each([
    ['the request for the result', { discovery: true }],
    ['discovery', { discovery: false }]
  ])('gives the reason for each Property, where %s failed',
    async (what, options) => {
      const flowData = await processed(new FailingClient(options),
        cloudEngine('device'), cloudEngine('location'));

      // The metadata lists ismobile and not the other name.
      for (const name of ['ismobile', 'anothername']) {
        expect(() => flowData.device.get(name))
          .toThrow(new Error(reason(name, 'device')));
        expect(() => flowData.location.get(name))
          .toThrow(new Error(reason(name, 'location')));
      }
      expect(() => flowData.device.ismobile)
        .toThrow(new Error(reason('ismobile', 'device')));
      expect(Object.keys(flowData.errors)).toEqual(['cloud']);
    });

  test('gives it from an engine that has its own processing', async () => {
    class OwnEngine extends CloudEngine {
      async processInternal (flowData) {
        await this.readResponse(flowData);
      }
    }
    const flowData = await processed(new FailingClient(),
      cloudEngine('device', OwnEngine));
    expect(() => flowData.device.get('ismobile'))
      .toThrow(new Error(reason('ismobile', 'device')));
  });

  test('adds nothing where the request worked and the engine added none',
    async () => {
      class QuietEngine extends CloudEngine {
        processInternal () {}
      }
      const flowData = await processed(new FailingClient({ result: true }),
        cloudEngine('device', QuietEngine));
      expect(flowData.tryGet('device')).toBeUndefined();
    });
});
