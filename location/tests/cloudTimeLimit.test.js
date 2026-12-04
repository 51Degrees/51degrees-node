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

// The geolocation pipeline builder gives the Cloud Request Engine the time
// limit and recovery period it is given, and leaves its defaults otherwise.

const path = require('path');

const GeoLocation = require(path.resolve(__dirname, '..'));
const RequestClient = require(
  'fiftyone.pipeline.cloudrequestengine/requestClient');

/**
 * The Cloud Request Engine of a Pipeline built with the options, which
 * asks the cloud service nothing, as the tests need only the Pipeline.
 *
 * @param {object} options the builder's options besides the resource key
 * @returns {object} the Cloud Request Engine
 */
const engineFor = (options) => {
  const get = jest.spyOn(RequestClient.prototype, 'get')
    .mockReturnValue(new Promise(() => {}));
  try {
    return new GeoLocation.GeoLocationPipelineBuilder(Object.assign(
      { resourceKey: 'AAAAAAAAAAAA' }, options)).build().flowElements.cloud;
  } finally {
    get.mockRestore();
  }
};

test('GeoLocationPipelineBuilder passes on timeoutSeconds and ' +
  'recoverySeconds', () => {
  const engine = engineFor({ timeoutSeconds: 0.1, recoverySeconds: 7 });
  expect(engine.timeoutSeconds).toBe(0.1);
  expect(engine.recoverySeconds).toBe(7);
});

test('GeoLocationPipelineBuilder leaves the defaults of 2 and 60 seconds ' +
  'when given neither', () => {
  const engine = engineFor({});
  expect(engine.timeoutSeconds).toBe(2);
  expect(engine.recoverySeconds).toBe(60);
});
