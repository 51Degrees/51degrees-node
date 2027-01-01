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

const {
  PipelineBuilder, BasicListEvidenceKeyFilter
} = require('fiftyone.pipeline.core');
const Engine = require('../engine');
const LruCache = require('../lruCache');
const AspectDataDictionary = require('../aspectDataDictionary');

test('an engine can be given a cache once its Pipeline is built', async () => {
  let made = 0;
  const engine = new Engine({
    dataKey: 'device',
    evidenceKeyFilter: new BasicListEvidenceKeyFilter(['header.user-agent']),
    processInternal: function (flowData) {
      made++;
      flowData.setElementData(new AspectDataDictionary(
        { flowElement: this, contents: { ismobile: true } }));
    }
  });
  const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(engine).build();
  engine.cache = new LruCache({ size: 10 });
  for (let i = 0; i < 2; i++) {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'one browser');
    await flowData.process();
    expect(flowData.device.ismobile).toBe(true);
  }
  expect(made).toBe(1);
});
