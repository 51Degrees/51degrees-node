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

const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const corpus = require('./fixtures/agent-signature-parity.json');

// The directories the parity program serves in place of the network. The slow
// agent answers after the wait budget, so its first request reports Timeout,
// and any other address is not found. The public key is the Ed25519 test key of
// RFC 9421 appendix B.1.4.
const DIRECTORY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}],"purpose":"parity"}';
const AGENT =
  'https://agent.parity.test/.well-known/http-message-signatures-directory';
const SLOW_AGENT =
  'https://slow-agent.parity.test/.well-known/http-message-signatures-directory';
const WAIT_BUDGET = 25;
const SLOW_DELAY = 60;
// A time between the corpus signatures' created and expires, and after the
// expired case's November 2023 expiry, as the parity program's system clock is.
const CLOCK = Date.parse('2026-12-23T00:00:00Z');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const keyDirectories = {
  async get (request) {
    if (request.url === SLOW_AGENT) {
      await delay(SLOW_DELAY);
    } else if (request.url !== AGENT) {
      return { status: 404, url: request.url, headers: [], body: Buffer.alloc(0) };
    }
    return {
      status: 200,
      url: request.url,
      headers: [['Content-Type', 'application/http-message-signatures-directory+json']],
      body: Buffer.from(DIRECTORY)
    };
  }
};

const deviceElement = () => new core.FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { IsCrawler: new core.AspectPropertyValue(null, false) }
    }));
  }
});

const isCrawler = (flowData) => {
  const device = flowData.tryGet('device');
  const value = device.get('IsCrawler');
  if (value !== null && typeof value === 'object' && 'hasValue' in value) {
    return value.hasValue ? value.value : undefined;
  }
  return value;
};

const propertyOf = (flowData, name) => {
  const value = flowData.get('agent-signature').get(name);
  return value.hasValue ? value.value : null;
};

describe('Agent signature parity corpus', () => {
  let pipeline;

  beforeAll(() => {
    const element = new AgentSignatureElement({
      httpClient: keyDirectories,
      clock: () => CLOCK,
      waitBudget: WAIT_BUDGET
    });
    pipeline = new core.PipelineBuilder({
      addJavaScriptBuilder: false,
      suppressProcessExceptions: true
    }).add(deviceElement()).add(element).build();
  });

  // Every case the cross-implementation parity corpus carries for the agent
  // signature element must report the same status and reason here. The corpus
  // also says which cases are a crawler's, and the element leaves that alone.
  for (const testCase of corpus.cases) {
    test(`${testCase.id}: ${testCase.about}`, async () => {
      const flowData = pipeline.createFlowData();
      for (const key of Object.keys(testCase.evidence)) {
        flowData.evidence.add(key, testCase.evidence[key]);
      }
      await flowData.process();
      expect(Object.keys(flowData.errors)).toEqual([]);
      expect(propertyOf(flowData, 'agentsignature')).toBe(testCase.expected.status);
      expect(propertyOf(flowData, 'agentsignaturereason')).toBe(testCase.expected.reason);
      expect(isCrawler(flowData)).toBe(false);
    });
  }
});
