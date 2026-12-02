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

// The DeviceDetection pipeline builders give the Cloud Request Engine the time
// limit and recovery period they are given, and leave its defaults
// otherwise.

const path = require('path');
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const { DeviceDetectionPipelineBuilder } = require51('fiftyone.devicedetection');
const { DeviceDetectionCloudPipelineBuilder } = require51('fiftyone.devicedetection.cloud');
const RequestClient = require51(
  'fiftyone.pipeline.cloudrequestengine/requestClient');

describe.each([
  ['DeviceDetectionPipelineBuilder', DeviceDetectionPipelineBuilder],
  ['DeviceDetectionCloudPipelineBuilder', DeviceDetectionCloudPipelineBuilder]
])('%s', (name, Builder) => {
  let get;

  beforeEach(() => {
    // The cloud service is not asked, as the tests need only the Pipeline.
    get = jest.spyOn(RequestClient.prototype, 'get')
      .mockReturnValue(new Promise(() => {}));
  });

  afterEach(() => {
    get.mockRestore();
  });

  test('passes on timeoutSeconds and recoverySeconds', () => {
    const pipeline = new Builder({
      resourceKey: 'AAAAAAAAAAAA',
      timeoutSeconds: 0.1,
      recoverySeconds: 7
    }).build();
    expect(pipeline.flowElements.cloud.timeoutSeconds).toBe(0.1);
    expect(pipeline.flowElements.cloud.recoverySeconds).toBe(7);
  });

  test('leaves the defaults of 2 and 60 seconds when given neither', () => {
    const pipeline = new Builder({ resourceKey: 'AAAAAAAAAAAA' }).build();
    expect(pipeline.flowElements.cloud.timeoutSeconds).toBe(2);
    expect(pipeline.flowElements.cloud.recoverySeconds).toBe(60);
  });
});
