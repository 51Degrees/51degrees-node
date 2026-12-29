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

// Two elements can have one data key. Each is run, so each is given the
// evidence it accepts, and counts in what a response depends on.

const PipelineBuilder = require('../pipelineBuilder');
const FlowElement = require('../flowElement');
const BasicListEvidenceKeyFilter = require('../basicListEvidenceKeyFilter');
const FlowData = require('../flowData');
const Helpers = require('../helpers');

let seen;
beforeEach(() => { seen = []; });

const reading = (key, dataKey = 'same') => new FlowElement({
  dataKey,
  evidenceKeyFilter: new BasicListEvidenceKeyFilter([key]),
  processInternal: (flowData) => { seen.push(flowData.evidence.get(key)); }
});

const builder = () => new PipelineBuilder({
  addJavaScriptBuilder: false,
  useSetHeaderProperties: false
});

const etagOf = (flowData) => {
  const headers = {};
  Helpers.writeClientSideResponse({ headers: {} }, {
    setHeader: (name, value) => { headers[name] = value; },
    end: () => {}
  }, flowData, 'text/plain', '');
  expect(headers.ETag).toMatch(/^W\//);
  return headers;
};

// The two that share a key, one after the other and side by side.
const pipelines = [
  ['in turn', () => builder().add(reading('header.one'))
    .add(reading('header.two')).build()],
  ['in parallel', () => builder().addParallel(
    [reading('header.one'), reading('header.two')]).build()]
];

const evidence = { 'header.one': '1', 'header.two': '2', 'header.three': '3' };

describe.each(pipelines)('two elements with one data key, %s', (_, build) => {
  test('are each given the evidence they accept', async () => {
    const flowData = build().createFlowData();
    flowData.evidence.addObject(evidence);
    await flowData.process();
    expect(seen.sort()).toEqual(['1', '2']);
    expect(flowData.evidence.getAll())
      .toEqual({ 'header.one': '1', 'header.two': '2' });
  });

  test('both count in what the Pipeline accepts', () => {
    const { evidenceKeyFilter } = build();
    expect(Object.keys(evidence).map((key) =>
      evidenceKeyFilter.filterEvidenceKey(key))).toEqual([true, true, false]);
  });

  test('both count in the Vary header', () => {
    expect(build().getVaryHeaders()).toEqual(['one', 'two']);
  });

  test('both count in the ETag', async () => {
    const etag = async (values) => {
      const flowData = build().createFlowData();
      flowData.evidence.addObject({ ...evidence, ...values });
      await flowData.process();
      return etagOf(flowData).ETag;
    };
    const tag = await etag({});
    expect(await etag({ 'header.one': 'other' })).not.toBe(tag);
    expect(await etag({ 'header.two': 'other' })).not.toBe(tag);
    expect(await etag({ 'header.three': 'other' })).toBe(tag);
  });
});

test('an element that is in the Pipeline twice is listed once', () => {
  const element = reading('header.one');
  const other = reading('header.two', 'other');
  const pipeline = builder().add(element).add(other).add(element).build();
  expect(pipeline.allFlowElements).toEqual([element, other]);
  expect(Object.isFrozen(pipeline.allFlowElements)).toBe(true);
});

test('a Pipeline made by hand needs only flowElements', () => {
  const flowData = new FlowData(
    { flowElements: { one: reading('header.one') }, log: () => {} });
  flowData.evidence.addObject(evidence);
  expect(flowData.evidence.getAll()).toEqual({ 'header.one': '1' });
  expect(etagOf(flowData).Vary).toBe('one');

  const request = {
    headers: { one: '1', two: '2' },
    connection: { remoteAddress: '192.0.2.1', localAddress: '192.0.2.2' },
    url: '/',
    method: 'GET'
  };
  const pipeline = {
    flowElements: { one: reading('header.one'), path: reading('server.request-path') },
    log: () => {}
  };
  const fromRequest = new FlowData(pipeline);
  fromRequest.evidence.addFromRequest(request);
  expect(fromRequest.evidence.getAll())
    .toEqual({ 'header.one': '1', 'server.request-path': '/' });
  expect(fromRequest.getEvidenceDataKey())
    .toEqual({ 'header.one': '1', 'server.request-path': '/' });
  expect(new FlowData({ flowElements: {}, log: () => {} })
    .getEvidenceDataKey()).toEqual({});
});

test('an element with no evidence filter accepts nothing', () => {
  const none = reading('header.one');
  none.evidenceKeyFilter = undefined;
  const pipeline = builder().add(none).add(reading('header.two')).build();
  const flowData = pipeline.createFlowData();
  flowData.evidence.addObject(evidence);
  expect(flowData.evidence.getAll()).toEqual({ 'header.two': '2' });
  expect(etagOf(flowData).Vary).toBe('two');
});
