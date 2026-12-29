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

const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');

const TEXT = 'sig1=("@authority");tag="web-bot-auth"';
const PASSED_ON = ['Unverified', 'ForwardedNotTrusted'];
const NONE = ['Absent', 'NoSignature'];
const MESSAGE = 'The signature was not in the request headers, so this element did not check it.';

const device = () => new core.FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { IsCrawler: new core.AspectPropertyValue(null, false) }
    }));
  }
});

/**
 * Process one request with an element that fails the test if it looks a key up.
 *
 * @param {Function} fill Adds the evidence to a flow data.
 * @param {object} options The element's options.
 * @returns {Promise<object>} The flow data.
 */
const processed = async (fill, options = {}) => {
  const lookup = jest.fn(() => { throw new Error('A key was looked up.'); });
  const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
    .add(device())
    .add(new AgentSignatureElement({ cache: { lookup }, ...options }))
    .build();
  const flowData = pipeline.createFlowData();
  fill(flowData.evidence);
  await flowData.process();
  expect(lookup).not.toHaveBeenCalled();
  return flowData;
};

const answer = (flowData) => {
  const data = flowData.get('agent-signature');
  return [data.get('AgentSignature').value, data.get('AgentSignatureReason').value];
};

const from = (values) => (evidence) => {
  for (const [key, value] of Object.entries(values)) {
    evidence.add(key, value);
  }
};

const both = (signature, input) => from({
  ...(signature === null ? {} : { 'query.signature': signature }),
  ...(input === null ? {} : { 'query.signature-input': input })
});

const request = (method, url, body) => (evidence) => evidence.addFromRequest({
  method,
  url,
  headers: body === undefined
    ? { host: 'example.com' }
    : { host: 'example.com', 'content-type': 'application/x-www-form-urlencoded' },
  connection: {},
  body
});

const QUERY = 'signature=x&signature-input=' + encodeURIComponent(TEXT);

describe('A signature that was passed on, with forwarded evidence not trusted', () => {
  test.each([
    ['signature alone', both('x', null), NONE],
    ['signature-input alone', both(null, TEXT), NONE],
    ['no text', both('x', 'sig1=("@authority");tag="other"'), NONE],
    ['an empty signature', both('', TEXT), NONE],
    ['a signature of spaces and tabs', both(' \t', TEXT), NONE],
    ['a signature-input of spaces', both('x', '   '), NONE],
    ['both', both('x', TEXT), PASSED_ON],
    ['both, with empty headers', from({
      'header.signature': '',
      'header.signature-input': ' \t',
      'query.signature': 'x',
      'query.signature-input': TEXT
    }), PASSED_ON],
    ['an input that cannot be parsed', both('x', ')(;;web-bot-auth'), PASSED_ON],
    ['the text in other letters', both('x', 'sig1=();tag="Web-Bot-Auth"'), NONE],
    ['the text in the second of two joined values', both('x', 'a=1,' + TEXT), PASSED_ON],
    ['an address', request('GET', '/page?' + QUERY), PASSED_ON],
    ['a form', request('POST', '/page', QUERY), PASSED_ON],
    ['keys in other letters', from({
      'QUERY.Signature': 'x',
      'QUERY.Signature-Input': TEXT
    }), PASSED_ON],
    ['one signature header', from({
      'header.signature': 'sig1=:AAAA:',
      'query.signature': 'x',
      'query.signature-input': TEXT
    }), ['Invalid', 'Malformed']],
    ['both signature headers', from({
      'header.signature': 'sig1=:AAAA:',
      'header.signature-input': 'sig1=("@authority");tag="other"',
      'query.signature': 'x',
      'query.signature-input': TEXT
    }), ['Invalid', 'TagMismatch']]
  ])('%s', async (name, fill, expected) => {
    const flowData = await processed(fill);
    expect(answer(flowData)).toEqual(expected);
    expect(flowData.get('device').get('IsCrawler').value).toBe(false);
  });

  test('gives no other property a value', async () => {
    const data = (await processed(both('x', TEXT))).get('agent-signature');
    for (const name of ['Agent', 'KeyId', 'Algorithm', 'Created', 'Expires', 'Nonce']) {
      const value = data.get('AgentSignature' + name);
      expect(value.hasValue).toBe(false);
      expect(value.noValueMessage).toBe(MESSAGE);
    }
    expect(data.get('AgentSignaturePurpose').noValueMessage)
      .toBe('The signature was not verified so the directory was not read');
    for (const name of ['Name', 'ProductToken', 'CardUrl']) {
      expect(data.get('AgentSignature' + name).noValueMessage)
        .toBe('No agent card available');
    }
  });

  test('gives every such request the same values', async () => {
    const first = (await processed(both('x', TEXT))).get('agent-signature');
    const second = (await processed(both('y', TEXT))).get('agent-signature');
    for (const name of ['AgentSignature', 'AgentSignatureReason', 'AgentSignatureAgent']) {
      expect(first.get(name)).toBe(second.get(name));
      expect(Object.isFrozen(first.get(name))).toBe(true);
    }
  });

  test('is not the answer where forwarded evidence is trusted', async () => {
    const flowData = await processed(
      both('x', TEXT), { trustForwardedEvidence: true });
    expect(answer(flowData)).toEqual(['Invalid', 'Malformed']);
  });
});
