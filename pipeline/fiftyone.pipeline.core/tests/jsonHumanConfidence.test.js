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

// The page only ever holds a sealed Human Confidence result, which its
// server redeems. So the JSON the page receives never holds a
// HumanConfidence level, where the visitor could read or change it, and
// still holds a sealed result for the page to send back.

const core = require('fiftyone.pipeline.core');

// The derived member of the JSON written for the given contents, with the
// Sequence Element the JSON Builder needs.
const json = async (contents) => {
  const element = new core.FlowElement({
    dataKey: 'derived',
    properties: {
      HumanConfidence: { type: 'string' },
      HumanConfidenceSource: { type: 'string' }
    },
    processInternal: function (flowData) {
      flowData.setElementData(new core.ElementDataDictionary({
        flowElement: this,
        contents
      }));
    }
  });
  const pipeline = new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  })
    .add(new core.SequenceElement())
    .add(element)
    .add(new core.JsonBundler())
    .build();
  const flowData = pipeline.createFlowData();
  await flowData.process();
  expect(flowData.errors).toEqual({});
  return flowData.jsonbundler.json.derived;
};

const withValue = (value) => new core.AspectPropertyValue(null, value);

describe('JSON for the page and Human Confidence', () => {
  test.each(['High', 'Medium', 'Low', 'high', ' High', 'high\n', 'LOW '])(
    'a level, %j, is left out', async (level) => {
      const written = await json({ HumanConfidence: withValue(level) });
      expect(written).not.toHaveProperty('humanconfidence');
      expect(written).not.toHaveProperty('humanconfidencenullreason');
      expect(JSON.stringify(written)).not.toContain(level.trim());
    });

  test.each(['', '   '])('a blank value, %j, is left out', async (blank) => {
    const written = await json({ HumanConfidence: withValue(blank) });
    expect(written).not.toHaveProperty('humanconfidence');
  });

  test('no value is left out with its reason', async () => {
    const written = await json({
      HumanConfidence: new core.AspectPropertyValue('No value: a reason')
    });
    expect(written).not.toHaveProperty('humanconfidence');
    expect(written).not.toHaveProperty('humanconfidencenullreason');
  });

  test('a sealed result is kept for the page to send back', async () => {
    const written = await json({
      HumanConfidence: withValue('AJhDP8PrWWHIsealedResultNotReal')
    });
    expect(written.humanconfidence).toBe('AJhDP8PrWWHIsealedResultNotReal');
  });

  test.each(['Passive', 'Active'])(
    'a source with a value, %s, is left out', async (source) => {
      const written = await json({
        HumanConfidence: withValue('AJhDP8PrWWHIsealedResultNotReal'),
        HumanConfidenceSource: withValue(source)
      });
      expect(written).not.toHaveProperty('humanconfidencesource');
      expect(JSON.stringify(written)).not.toContain(source);
    });

  test('a source with no value keeps its reason', async () => {
    const written = await json({
      HumanConfidenceSource: new core.AspectPropertyValue('No value: why')
    });
    expect(written.humanconfidencesource).toBeNull();
    expect(written.humanconfidencesourcenullreason).toBe('No value: why');
  });
});
