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

// The JavaScript Builder accepts the four keys its specification lists, and
// no other, and its parameters carry only the query values that a Flow
// Element in the Pipeline accepts (javascript-builder.md, Accepted Evidence
// and step 7 of Process).

const path = require('path');

const PipelineBuilder = require(path.resolve(__dirname, '..', 'pipelineBuilder'));
const FlowElement = require(path.resolve(__dirname, '..', 'flowElement'));
const BasicListEvidenceKeyFilter = require(
  path.resolve(__dirname, '..', 'basicListEvidenceKeyFilter'));
const JavaScriptBuilderElement = require(
  path.resolve(__dirname, '..', 'javascriptbuilder'));

test.each([
  ['header.host'],
  ['header.protocol'],
  ['query.fod-js-object-name'],
  ['query.fod-js-enable-cookies'],
  ['Header.Host'],
  ['QUERY.FOD-JS-OBJECT-NAME']
])('the builder accepts %s', (key) => {
  const builder = new JavaScriptBuilderElement({});

  expect(builder.evidenceKeyFilter.filterEvidenceKey(key)).toBe(true);
});

test.each([
  ['query.field'],
  ['query.51D_field'],
  ['query.user-agent'],
  ['query.session-id'],
  ['header.user-agent'],
  ['cookie.51D_field']
])('the builder does not accept %s', (key) => {
  const builder = new JavaScriptBuilderElement({});

  expect(builder.evidenceKeyFilter.filterEvidenceKey(key)).toBeFalsy();
});

test.each([
  ['with a callback URL', true,
    { host: 'localhost', endPoint: '/json', minify: false }],
  ['with no callback URL', false, { minify: false }]
])('an element can read query evidence it does not accept, %s, and the ' +
  'script does not carry it', async (_, callsBack, javascriptBuilderSettings) => {
  let read;
  const pipeline = new PipelineBuilder({ javascriptBuilderSettings })
    .add(new FlowElement({
      dataKey: 'reading',
      processInternal: (flowData) => {
        read = ['query.campaign', 'Query.Campaign', 'cookie.campaign']
          .map((key) => flowData.evidence.get(key));
      }
    }))
    .build();
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('query.campaign', 'winter');
  flowData.evidence.add('cookie.campaign', 'summer');
  await flowData.process();

  expect(read).toEqual(['winter', 'winter', undefined]);
  expect(pipeline.evidenceKeyFilter.filterEvidenceKey('query.campaign'))
    .toBeFalsy();
  const script = flowData.javascriptbuilder.javascript;
  expect(script.includes('localhost/json')).toBe(callsBack);
  expect(script).not.toContain('winter');
});

test('the parameters carry only the query values the Pipeline accepts',
  async () => {
    const pipeline = new PipelineBuilder({
      javascriptBuilderSettings: { endPoint: '/json', minify: false }
    })
      .add(new FlowElement({
        dataKey: 'accepting',
        evidenceKeyFilter: new BasicListEvidenceKeyFilter(['query.accepted']),
        processInternal: () => {}
      }))
      .build();
    const flowData = pipeline.createFlowData();
    for (const [key, value] of Object.entries({
      'header.host': 'localhost',
      'query.accepted': 'kept',
      'query.field': 'left-out'
    })) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();

    const script = flowData.javascriptbuilder.javascript;
    const line = script.split(/\r?\n/)
      .find(l => /parameters\s*=/i.test(l) && l.includes('{'));
    const parameters = JSON.parse(/return\s+(\{.*\});\s*\};/.exec(line)[1]);
    expect(parameters).toStrictEqual({ accepted: 'kept' });
    expect(script).not.toContain('left-out');
  });
