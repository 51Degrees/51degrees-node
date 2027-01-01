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

const path = require('path');
const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');

// The element's module path, which a configuration names so the pipeline reads
// the element and builds it with new, as it does the other elements.
const ELEMENT = path.join(__dirname, '..', 'agentSignatureElement');

const buildFrom = (elementParameters) =>
  new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    suppressProcessExceptions: true
  }).buildFromConfiguration({
    PipelineOptions: {
      Elements: [{ elementName: ELEMENT, elementParameters }]
    }
  });

describe('Building the element from a configuration', () => {
  test('constructs the element with its configured settings', () => {
    const element = buildFrom({
      allowInlineDirectory: true,
      allowLegacySignatureAgent: true,
      trustForwardedEvidence: true,
      fixedScheme: 'https',
      clockSkew: 1000,
      waitBudget: 25
    }).getElement('agent-signature');

    expect(element).toBeInstanceOf(AgentSignatureElement);
    expect(element.allowInlineDirectory).toBe(true);
    expect(element.allowLegacySignatureAgent).toBe(true);
    expect(element.trustForwardedEvidence).toBe(true);
    expect(element.fixedScheme).toBe('https');
    expect(element.clockSkew).toBe(1000);
  });

  test('a configured element with no settings uses the defaults and runs', async () => {
    const pipeline = buildFrom(undefined);
    const element = pipeline.getElement('agent-signature');
    expect(element.allowInlineDirectory).toBe(false);
    expect(element.trustForwardedEvidence).toBe(false);

    const flowData = pipeline.createFlowData();
    await flowData.process();
    expect(Object.keys(flowData.errors)).toEqual([]);
    expect(flowData.get('agent-signature').get('agentsignature').value).toBe('Absent');
  });
});
