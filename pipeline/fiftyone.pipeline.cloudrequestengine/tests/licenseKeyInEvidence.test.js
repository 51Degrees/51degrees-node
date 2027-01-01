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

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { LruCache } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');

const KEY = 'EVIDENCEKEY-0001';
const text = (value) => `the value '${value}' is not valid`;

/**
 * A stand-in for the cloud service, which gives every JSON call one answer.
 */
class Cloud {
  constructor (answer) {
    this.answer = answer;
    this.calls = 0;
  }

  post () {
    this.calls++;
    return this.answer.errors === undefined
      ? Promise.resolve(JSON.stringify(this.answer))
      : Promise.reject(Object.assign(new Error(), {
        statusCode: 400, headers: {}, content: JSON.stringify(this.answer)
      }));
  }

  get (url) {
    return Promise.resolve(JSON.stringify(url.includes('evidencekeys')
      ? ['header.user-agent']
      : { Products: {} }));
  }
}

/**
 * Processes a request, the number of times given.
 *
 * @param {Cloud} cloud the stand-in for the cloud service
 * @param {object} evidence the evidence
 * @param {object} [options] more options for the engine
 * @param {number} [times] how many times
 * @returns {Promise<string[]>} the errors and warnings, as text
 */
async function run (cloud, evidence, options = {}, times = 1) {
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false, useSetHeaderProperties: false
  }).add(new CloudRequestEngine(Object.assign(
    { resourceKey: 'resourceKey', requestClient: cloud }, options))).build();
  const texts = [];
  pipeline.on('warn', (entry) => texts.push(String(entry)));
  pipeline.on('error', (entry) => texts.push(String(entry)));
  for (let i = 0; i < times; i++) {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'Mozilla/5.0');
    for (const [key, value] of Object.entries(evidence)) {
      flowData.evidence.add(key, value);
    }
    await flowData.process().catch((error) => texts.push(String(error)));
    texts.push(...Object.values(flowData.errors).flat().map(String));
  }
  return texts;
}

describe('a License Key in Evidence', () => {
  test.each([
    'fiftyone.license-key', 'server.License-Key', 'license-key',
    'header.license-key', 'query.license-key'
  ])('is left out of errors and warnings, as %s', async (key) => {
    for (const value of [KEY, `${KEY},OTHERKEY-0002`]) {
      for (const answer of [
        { errors: [text(value)] }, { warnings: [text(value)], device: {} }
      ]) {
        const texts = (await run(new Cloud(answer), { [key]: value }))
          .join('\n');
        expect(texts).toContain(text('[hidden]'));
        expect(texts).not.toContain(KEY);
      }
    }
  });

  test.each(['fiftyone.license-key', 'header.license-key'])(
    'leaves a request cached as any other is, as %s', async (key) => {
      const cloud = new Cloud({ device: { ismobile: true } });
      await run(cloud, { [key]: KEY }, { cache: new LruCache({ size: 10 }) }, 3);
      expect(cloud.calls).toBe(1);
    });
});
