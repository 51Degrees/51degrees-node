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

// Run by humanConfidenceRedeem.test.js in a process of its own, as a
// DOMException is an Error of another realm inside Jest. Prints, as JSON, what
// is recorded and logged for each error whose message can't be changed.

const util = require('util');

const {
  FlowElement, PipelineBuilder
} = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../cloudRequestEngine');
const DerivedCloudEngine = require('../derivedCloudEngine');

const [license, sealed] = process.argv.slice(2);

const KINDS = {
  'a frozen error': (text) => Object.freeze(
    Object.assign(new TypeError(text), { status: 502 })),
  'a DOMException': (text) => new DOMException(text, 'AbortError')
};

/**
 * Processes a request that carries a sealed result, where one error is
 * thrown.
 *
 * @param {string} kind the kind of error
 * @param {string} where what throws it
 * @param {string} parameter the text before the key's second place
 * @returns {Promise<object>} what is recorded and logged
 */
async function resultOf (kind, where, parameter) {
  const thrown = {};
  const fail = () => { throw thrown.error; };
  const engine = new CloudRequestEngine({
    resourceKey: 'TESTRESOURCEKEY',
    licenseKey: license,
    requestClient: {
      get: async () => '["query.humanconfidence"]',
      post: async (url) => {
        if (url.includes('accessibleproperties')) {
          return JSON.stringify({
            Products: {
              derived: {
                DataTier: 'CloudV5Bespoke',
                Properties: [{ Name: 'HumanConfidence', Type: 'String' }]
              }
            }
          });
        }
        return '{}';
      }
    }
  });
  const { page, script } = engine.newHumanConfidencePage();
  const transaction = new URL(script).searchParams.get('transaction');
  const text = `Refused ${license} ${parameter}${license} ${sealed} ` +
    transaction;
  const failure = KINDS[kind](text);
  thrown.error = failure;
  const another = new FlowElement(
    { dataKey: 'another', processInternal: fail });
  const elements = {
    'an element before the engine': [another, engine],
    'an element after the engine': [engine, another],
    'the request client': [engine]
  }[where];
  const builder = new PipelineBuilder(
    { addJavaScriptBuilder: false, useSetHeaderProperties: false });
  elements.forEach((element) => builder.add(element));
  // The engine sends a sealed result only where an element reads it.
  const pipeline = builder.add(new DerivedCloudEngine()).build();
  // Discovery is done by now, so only the redeeming call fails.
  await engine.ready();
  if (where === 'the request client') {
    engine.requestClient.post = fail;
  }
  const logs = [];
  pipeline.on('error', (entry) => logs.push(entry));
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('query.humanconfidence', sealed);
  flowData.evidence.add('query.humanconfidencepage', page);
  const rejection = await flowData.process().catch((error) => error);
  const recorded = flowData.errors[
    where === 'the request client' ? 'cloud' : 'another'];
  return {
    kind,
    where,
    parameter,
    transaction,
    logs,
    message: recorded.message,
    stack: recorded.stack,
    status: recorded.status,
    name: recorded.name,
    code: recorded.code,
    text: String(recorded),
    printed: util.inspect(recorded),
    isCopy: recorded !== failure,
    isRejected: rejection.errors[0] === recorded,
    sameType: Object.getPrototypeOf(recorded) ===
      Object.getPrototypeOf(failure),
    keptMessage: failure.message === text
  };
}

(async () => {
  const results = [];
  for (const kind of Object.keys(KINDS)) {
    for (const where of ['an element before the engine',
      'an element after the engine', 'the request client']) {
      for (const parameter of ['license=', '']) {
        results.push(await resultOf(kind, where, parameter));
      }
    }
  }
  process.stdout.write(JSON.stringify(results));
})();
