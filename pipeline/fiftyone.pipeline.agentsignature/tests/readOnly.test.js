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

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');

// A client that answers nothing, so the element reaches no network. A
// request with no signature takes the absent path, which still writes the
// element's data, so the test can read it and try to change it.
const noClient = {
  get: async () => ({ status: 404, url: '', headers: [], body: Buffer.alloc(0) })
};

test("an AgentSignatureElement's Element Data is read only once processed",
  async () => {
    const element = new AgentSignatureElement({ httpClient: noClient });
    const flowData = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(element).build().createFlowData();
    await flowData.process();

    const data = flowData.get('agent-signature');
    // The absent request still carries a status, so there is data to read.
    expect(data.get('agentsignature').hasValue).toBe(true);
    expect(() => { data.probe = 1; }).toThrow('has finished processing');
    expect(() => { data.contents.agentsignature = 1; })
      .toThrow('has finished processing');
    expect(() => { delete data.contents.agentsignature; })
      .toThrow('has finished processing');
  });
