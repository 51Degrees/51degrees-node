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
const { AgentSignatureElement } = require('../agentSignatureElement');

// A Signature header whose one member carries sixty-four bytes under 'sig1'.
const SIGNATURE = (label) =>
  (label || 'sig1') + '=:' + Buffer.alloc(64, 1).toString('base64') + ':';

// A Signature-Input header for 'sig1' with the given trailing parameters.
const INPUT = (params) =>
  'sig1=("@authority" "@method");created=1700000000;keyid="k1";' + params;

// A stand-in device element that writes an IsCrawler property defaulting to
// false, so a shared write can be seen to override it.
const deviceElement = () => new core.FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { IsCrawler: new core.AspectPropertyValue(null, false) }
    }));
  }
});

const build = (...elements) => {
  let builder = new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    suppressProcessExceptions: true
  });
  for (const element of elements) {
    builder = builder.add(element);
  }
  return builder.build();
};

const run = async (evidence, elements) => {
  const flowData = build(...elements).createFlowData();
  for (const key of Object.keys(evidence)) {
    flowData.evidence.add(key, evidence[key]);
  }
  await flowData.process();
  return flowData;
};

// The device IsCrawler reading, unwrapped from an AspectPropertyValue or taken
// raw where the shared write set it, or undefined where there is no device data.
const isCrawler = (flowData) => {
  const device = flowData.tryGet('device');
  if (device === undefined) {
    return undefined;
  }
  const value = device.get('IsCrawler');
  if (value !== null && typeof value === 'object' && 'hasValue' in value) {
    return value.hasValue ? value.value : undefined;
  }
  return value;
};

// The agent signature status the element reported, or null where it has none.
const statusOf = (flowData) => {
  const data = flowData.get('agent-signature');
  const value = data.get('agentsignature');
  return value.hasValue ? value.value : null;
};

const errorKeys = (flowData) => Object.keys(flowData.errors);

describe('Agent signature element sets IsCrawler', () => {
  test('a web-bot-auth signature sets device IsCrawler true', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE(),
        'header.signature-input': INPUT('tag="web-bot-auth";alg="ed25519";nonce="n1"')
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(isCrawler(flowData)).toBe(true);
    expect(statusOf(flowData)).toBe('Unverified');
    const data = flowData.get('agent-signature');
    expect(data.get('agentsignaturekeyid').value).toBe('k1');
    expect(data.get('agentsignaturealgorithm').value).toBe('ed25519');
    expect(data.get('agentsignaturecreated').value).toBe(1700000000);
  });

  test('no signature headers leave IsCrawler false and report Absent', async () => {
    const flowData = await run(
      {},
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Absent');
  });

  test('a signature with another tag leaves IsCrawler false', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE(),
        'header.signature-input': INPUT('tag="other"')
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Invalid');
    expect(flowData.get('agent-signature').get('agentsignaturereason').value)
      .toBe('TagMismatch');
  });

  test('one header alone is not counted and does not set IsCrawler', async () => {
    const flowData = await run(
      { 'header.signature-input': INPUT('tag="web-bot-auth"') },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Invalid');
  });

  test('a Signature-Agent header alone reports Absent', async () => {
    const flowData = await run(
      { 'header.signature-agent': '"https://agent.example"' },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(false);
    expect(statusOf(flowData)).toBe('Absent');
  });

  test('with no device element the element runs, reports, and adds no error', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE(),
        'header.signature-input': INPUT('tag="web-bot-auth"')
      },
      [new AgentSignatureElement()]
    );
    expect(errorKeys(flowData)).toEqual([]);
    expect(isCrawler(flowData)).toBeUndefined();
    expect(statusOf(flowData)).toBe('Unverified');
  });

  test('the Signature-Agent value is reported with the signature', async () => {
    const flowData = await run(
      {
        'header.signature': SIGNATURE(),
        'header.signature-input': INPUT('tag="web-bot-auth"'),
        'header.signature-agent': '"https://agent.example/"'
      },
      [deviceElement(), new AgentSignatureElement()]
    );
    expect(isCrawler(flowData)).toBe(true);
    expect(flowData.get('agent-signature').get('agentsignatureagent').value)
      .toBe('https://agent.example/');
  });
});
