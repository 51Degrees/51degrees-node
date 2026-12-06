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

// Checks a pipeline from the device detection cloud pipeline builder, which
// adds the browserderived cloud engine. The browser tests should be in the
// Flow Data as JavaScript Properties with nothing added by the user, and
// the cloud request engine's request should be the only one made. Names are
// made up. Every request is answered by a stand-in cloud on a local port.

const http = require('http');
const DeviceDetectionCloudPipelineBuilder =
  require('../deviceDetectionCloudPipelineBuilder');

// The accessible properties. One device property, and one browser test with
// a made-up name and the JavaScript type.
const PROPERTIES = {
  Products: {
    device: { Properties: [{ Name: 'IsMobile', Type: 'Boolean' }] },
    browserderived: {
      Properties: [{ Name: 'Q7Hx2b', Type: 'JavaScript' }]
    }
  }
};

const ANSWER = {
  device: { ismobile: false },
  browserderived: { q7hx2b: 'window.q7=1;' },
  javascriptProperties: ['browserderived.q7hx2b']
};

let server;
let jsonCalls = 0;
let allCalls = 0;
let base;

beforeAll(async () => {
  server = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      allCalls++;
      response.writeHead(200, { 'Content-Type': 'application/json' });
      if (request.url.includes('evidencekeys')) {
        response.end(JSON.stringify(['header.user-agent']));
      } else if (request.url.includes('accessibleproperties')) {
        response.end(JSON.stringify(PROPERTIES));
      } else {
        jsonCalls++;
        response.end(JSON.stringify(ANSWER));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port + '/api/v4/';
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

test('a cloud pipeline carries the browser tests with no extra request',
  async () => {
    const pipeline = new DeviceDetectionCloudPipelineBuilder({
      resourceKey: 'AAAAAAAAAAAA',
      cloudEndPoint: base
    }).build();
    const keys = pipeline.flowElementsChain.flat()
      .map((element) => element.dataKey);
    expect(keys.indexOf('browserderived'))
      .toBe(keys.indexOf('cloud') + 1);
    await pipeline.flowElements.cloud.ready();
    await pipeline.flowElements.browserderived.ready();

    const browserDerived = pipeline.flowElements.browserderived;
    expect(browserDerived.properties.q7hx2b.type).toBe('JavaScript');

    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'Mozilla/5.0');
    await flowData.process();
    expect(flowData.browserderived.q7hx2b.value).toBe('window.q7=1;');
    expect(flowData.jsonbundler.json.javascriptProperties)
      .toContain('browserderived.q7hx2b');
    expect(jsonCalls).toBe(1);
    // The evidence keys, the accessible Properties and the json call.
    expect(allCalls).toBe(3);
  });

test('the device detection pipeline builder\'s cloud pipeline carries ' +
  'them too', async () => {
  const { DeviceDetectionPipelineBuilder } = require(
    '../../fiftyone.devicedetection');
  jsonCalls = 0;
  const pipeline = new DeviceDetectionPipelineBuilder({
    resourceKey: 'AAAAAAAAAAAA',
    cloudEndPoint: base
  }).build();
  const keys = pipeline.flowElementsChain.flat()
    .map((element) => element.dataKey);
  expect(keys.indexOf('browserderived')).toBe(keys.indexOf('cloud') + 1);
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.user-agent', 'Mozilla/5.0');
  await flowData.process();
  expect(flowData.browserderived.q7hx2b.value).toBe('window.q7=1;');
  expect(jsonCalls).toBe(1);
});
