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

// The JSON Builder writes each item of a weighted value with the lower-case
// keys rawweighting and value (weighted-values.md lines 45 to 58), keeping
// the weight and rawWeight it had beside them. It writes WKT as an object with
// the one member, value (value-types.md lines 123 to 130), under the
// Property's name and wkt, and keeps the text it had under the name alone.

const core = require('fiftyone.pipeline.core');

// The raw weighting that stands for a weight of 1.
const RAW_WEIGHTING_MAX = 65535;

// The JSON written for one element whose Property metadata and data are
// given, with the Sequence Element the JSON Builder needs.
const json = async (properties, contents) => {
  const element = new core.FlowElement({
    dataKey: 'test',
    properties,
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
  return flowData.jsonbundler.json.test;
};

const withValue = (value) => new core.AspectPropertyValue(null, value);

// A weighted value as the on-premise engines give one.
const weighted = (value, rawWeight) =>
  ({ value, weight: rawWeight / RAW_WEIGHTING_MAX, rawWeight });

describe('JSON value forms', () => {
  test('a weighted value has rawweighting and value, and keeps the rest',
    async () => {
      const written = await json(
        { names: { type: 'weightedstring' } },
        {
          names: withValue(
            [weighted('First', 32768), weighted('Second', 32767)])
        });
      expect(written.names).toEqual([
        { rawweighting: 32768, ...weighted('First', 32768) },
        { rawweighting: 32767, ...weighted('Second', 32767) }
      ]);
    });

  test('a weighted value that keeps rawweighting is written the same way',
    async () => {
      const written = await json(
        { names: { type: 'WeightedString' } },
        {
          names: withValue([{
            value: 'First', weight: 1, rawWeight: 65535, rawweighting: 65535
          }])
        });
      expect(written.names).toEqual([
        { rawweighting: 65535, value: 'First', weight: 1, rawWeight: 65535 }
      ]);
    });

  test.each(['wkb', 'wkbr', 'WktString', 'WKT'])(
    'text of type %s is kept, with an object holding it beside it',
    async (type) => {
      const written = await json(
        { Areas: { type } }, { areas: withValue('POINT(2 4)') });
      expect(written).toEqual({
        areas: 'POINT(2 4)',
        areaswkt: { value: 'POINT(2 4)' }
      });
    });

  test('a Property that has the name of the object keeps its own value',
    async () => {
      const written = await json(
        { areas: { type: 'wkbr' }, AreasWkt: { type: 'string' } },
        { areas: withValue('POINT(2 4)'), areaswkt: withValue('mine') });
      expect(written).toEqual({ areas: 'POINT(2 4)', areaswkt: 'mine' });
    });

  test('WKT the cloud service sent as an object, and no WKT, are kept as ' +
    'they are', async () => {
    const none = new core.AspectPropertyValue('no areas');
    const written = await json(
      { areas: { Type: 'WktString' }, none: { type: 'wkbr' } },
      { areas: withValue({ value: 'POINT(2 4)' }), none });
    expect(written).toEqual({
      areas: { value: 'POINT(2 4)' },
      areaswkt: { value: 'POINT(2 4)' },
      none: null,
      nonenullreason: 'no areas'
    });
  });

  test('WKT in a weighted value stays text', async () => {
    const written = await json(
      { areas: { type: 'weightedwkb' } },
      { areas: withValue([weighted('POINT(2 4)', 65535)]) });
    expect(written).toEqual({
      areas: [{ rawweighting: 65535, ...weighted('POINT(2 4)', 65535) }]
    });
  });

  test('other values are written as they are', async () => {
    const written = await json(
      { name: { type: 'string' }, list: { type: 'string[]' } },
      { name: withValue('a'), list: withValue(['x', 'y']) });
    expect(written.name).toBe('a');
    expect(written.list).toEqual(['x', 'y']);
  });
});
