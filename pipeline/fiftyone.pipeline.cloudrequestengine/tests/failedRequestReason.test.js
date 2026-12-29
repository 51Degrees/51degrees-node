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

// Where the cloud request fails, a read of a Property says so. Everything else
// about the Flow Data stays as it was.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../cloudRequestEngine');
const CloudEngine = require('../cloudEngine');
const errorMessages = require('../errorMessages');
const MockRequestClient = require('./classes/mockRequestClient');

const FAILURE = { statusCode: 500, headers: {}, content: '' };

// Fails discovery, the request for the result, or neither.
class FailingClient extends MockRequestClient {
  constructor (failing) {
    super();
    this.failing = failing;
  }

  get (...args) {
    return this.failing === 'discovery'
      ? Promise.reject(FAILURE)
      : super.get(...args);
  }

  post (...args) {
    return this.failing === 'result'
      ? Promise.reject(FAILURE)
      : super.post(...args);
  }
}

const cloudEngine = (dataKey, Type = CloudEngine) => {
  const engine = new Type();
  engine.dataKey = dataKey;
  return engine;
};

const processed = async (failing, engines) => {
  const builder = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: new FailingClient(failing)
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

const messageOf = (read) => {
  try {
    read();
  } catch (error) {
    return error.message;
  }
};

test('the reason is the one the missing property service gives', () => {
  expect(require('../../fiftyone.pipeline.engines/errorMessages')
    .missingPropertyCloudRequestFailed)
    .toContain(errorMessages.noDataRequestFailed);
});

describe.each(['discovery', 'result'])('where %s failed', (failing) => {
  let flowData;
  beforeAll(async () => {
    flowData = await processed(failing,
      [cloudEngine('device'), cloudEngine('location')]);
  });

  test.each([
    ['device', (data) => data.device.ismobile],
    ['device', (data) => data.get('device').get('ismobile')],
    ['Device', (data) => data.Device],
    ['location', (data) => data.location.town]
  ])('a read of %s says the request failed, after the message it had',
    (key, read) => {
      const message = messageOf(() => read(flowData));
      expect(message.startsWith(
        `There is no element data for "${key}" against this flow data. ` +
        'Available element data keys are: ')).toBe(true);
      expect(message.endsWith(' ' + errorMessages.noDataRequestFailed))
        .toBe(true);
    });

  test('there is no Element Data, as before', () => {
    expect(flowData.tryGet('device')).toBeUndefined();
    expect(flowData.tryGet('location')).toBeUndefined();
    expect(flowData.listElementData().map((data) => data.flowElement.dataKey))
      .not.toContain('device');
  });

  test('a key no engine has gives no reason', () => {
    expect(messageOf(() => flowData.other))
      .not.toContain('upstream cloud request');
  });
});

test('a failed discovery is recorded for each engine too, as before',
  async () => {
    const { errors } = await processed('discovery',
      [cloudEngine('device'), cloudEngine('location')]);
    expect(Object.keys(errors)).toEqual(['cloud', 'device', 'location']);
    expect(errors.device).toBe(errors.cloud);
    expect(errors.location).toBe(errors.cloud);
  });

test('a failed request for the result is recorded once, as before',
  async () => {
    const { errors } = await processed('result', [cloudEngine('device')]);
    expect(Object.keys(errors)).toEqual(['cloud']);
  });

test('no reason is given where the request worked', async () => {
  class QuietEngine extends CloudEngine {
    processInternal () {}
  }
  const flowData = await processed(undefined,
    [cloudEngine('device', QuietEngine)]);
  const message = messageOf(() => flowData.device);
  expect(message).toContain('There is no element data for "device"');
  expect(message).not.toContain('upstream cloud request');
});
