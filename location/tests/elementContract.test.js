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

// What each element of this package declares. A cloud engine accepts no
// Evidence, and its Properties are the ones the cloud service lists for its
// product (cloud-aspect-engine.md, Accepted Evidence and Start-up activity).

const exported = require('..');
// By name, as the package itself loads them, so there's one copy of each where
// the packages are installed.
const core = require('fiftyone.pipeline.core');
const { CloudRequestEngine } = require('fiftyone.pipeline.cloudrequestengine');
const MockRequestClient = require(
  '../../pipeline/fiftyone.pipeline.cloudrequestengine/tests/classes/mockRequestClient');
const { elementNames, expectContract } =
  require('../../pipeline/fiftyone.pipeline.engines/tests/elementContract');

const PROPERTIES = [{ Name: 'Country', Type: 'String', Category: 'Location' }];

test('every element this package exports is covered', () => {
  expect(elementNames(exported)).toEqual(['GeoLocationCloud']);
});

test.each([
  ['fiftyonedegrees', 'location'],
  ['digitalelement', 'location_digitalelement']
])('GeoLocationCloud for %s', async (locationProvider, dataKey) => {
  const engine = new exported.GeoLocationCloud({ locationProvider });
  new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  }).add(new CloudRequestEngine({
    resourceKey: 'AAAAAAAAAAAA',
    requestClient: new MockRequestClient({
      properties: { Products: { [dataKey]: { Properties: PROPERTIES } } }
    })
  })).add(engine).build();
  // Lets the stand-in's discovery answers arrive.
  await new Promise((resolve) => setImmediate(resolve));

  expectContract(engine, { dataKey, accepts: [], populates: ['country'] });
});
