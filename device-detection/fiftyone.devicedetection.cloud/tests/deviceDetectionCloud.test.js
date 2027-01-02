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
const path = require('path');
const needs = require(path.join(__dirname, '../../../pipeline/fiftyone.pipeline.engines/tests/needs'));
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const core = require51('fiftyone.pipeline.core');
const PipelineBuilder = core.PipelineBuilder;

const cloudRequestEngine = require51('fiftyone.pipeline.cloudrequestengine');
const RequestEngineBuilder = cloudRequestEngine.CloudRequestEngine;

const EngineBuilder = require51('fiftyone.devicedetection.cloud').DeviceDetectionCloud;

const DeviceDetectionCloudPipelineBuilder = require51('fiftyone.devicedetection.cloud').DeviceDetectionCloudPipelineBuilder;

const errorMessages = require(path.join(__dirname, '../../fiftyone.devicedetection.shared')).errorMessages;

const fs = require('fs');
const each = require('jest-each').default;
require('../../../pipeline/fiftyone.pipeline.cloudrequestengine/tests/liveCloud')
  .limitLiveRequests(__dirname, 2);

const CSVDataFile = path.join(__dirname, '51Degrees.csv');
const MobileUserAgent =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 7_1 like Mac OS X) ' +
  'AppleWebKit/537.51.2 (KHTML, like Gecko) Version/7.0 Mobile' +
  '/11D167 Safari/9537.53';

// The resource key is read from the '_51DEGREES_RESOURCE_KEY_BESPOKE'
// environment variable.
const myResourceKey = process.env._51DEGREES_RESOURCE_KEY_BESPOKE ||
  '!!YOUR_RESOURCE_KEY!!';

const needsKey = needs.resourceKey('_51DEGREES_RESOURCE_KEY_BESPOKE', 'device');

describe('deviceDetectionCloud', () => {
  // Check that if no evidence is provided for device
  // detection engine, accessing a valid property will
  // return HasValue=false and a correct error message
  //
  // TODO: Enable when supported.
  test.skip('No evidence error message', done => {
    if (myResourceKey === '!!YOUR_RESOURCE_KEY!!') {
      throw new Error('No resource key is present!');
    } else {
      const pipeline = new DeviceDetectionCloudPipelineBuilder({
        resourceKey: myResourceKey
      }).build();
      const flowData = pipeline.createFlowData();

      flowData.process().then(function () {
        const ismobile = flowData.device.ismobile;
        expect(ismobile.hasValue).toBe(false);
        expect(ismobile.noValueMessage.indexOf(
          errorMessages.evidenceNotFound) !== -1).toBe(true);

        done();
      });
    }
  });

  // Check that for a successful detection, all properties loaded by the engine
  // are accessible in the results.
  // The Properties the cloud returns for a Resource Key are the ones its
  // accessibleproperties answer lists, as the Pipeline specification says,
  // and the engine takes that list as its own. So each Property the engine
  // lists must be in the results, with a value or the reason it has none. A
  // Property the key does not include is not listed, so it is not expected,
  // as in Java's ValueTests.availableProperties.
  needs.test(needsKey, 'Available Properties', async () => {
    const requestEngine = new RequestEngineBuilder({
      resourceKey: myResourceKey
    });
    const engine = new EngineBuilder();

    const pipeline = new PipelineBuilder()
      .add(requestEngine)
      .add(engine)
      .build();

    const flowData = pipeline.createFlowData();

    flowData.evidence.add('header.user-agent', MobileUserAgent);

    await flowData.process();

    // A key with no device product leaves the engine no properties.
    const properties = Object.keys(engine.properties || {});
    expect(properties.length).toBeGreaterThan(0);

    properties.forEach(key => {
    // TODO: Once 'setheader' properties are supported, remove this check.
      if (!key.toLowerCase().startsWith('setheader')) {
        const apv = flowData.device[key.toLowerCase()];
        if (apv === undefined) {
          throw new Error(`Aspect property value for ${key} should not be undefined.`);
        }
        expect(apv).not.toBeNull();
        if (apv.hasValue === true) {
          if (apv.value === null || apv.value === undefined) {
            throw new Error(`${key}.value should not be null`);
          }
        } else {
          if (apv.noValueMessage === null || apv.noValueMessage === undefined) {
            throw new Error(`${key}.noValueMessage should not be null`);
          }
        }
      }
    });
  });

  const needsKeyAndCsv = needs.all(needsKey, needs.file(CSVDataFile));
  needs.test(needsKeyAndCsv, 'Value Types', async () => {
    const line = await readFirstLine(CSVDataFile).catch(e => {});

    const properties = line
      .replace(/["\r]/g, '')
      .split(',');

    const requestEngine = new RequestEngineBuilder({
      resourceKey: myResourceKey
    });
    const engine = new EngineBuilder();

    const pipeline = new PipelineBuilder()
      .add(requestEngine)
      .add(engine)
      .build();

    const flowData = pipeline.createFlowData();

    flowData.evidence.add('header.user-agent', MobileUserAgent);

    await flowData.process();

    // The engine's properties are the ones the resource key grants. A CSV
    // name that is not among them is skipped, and the skipped names are
    // written out after the loop.
    const skipped = [];
    let checked = 0;
    properties.forEach(key => {
    // TODO: Remove this check once 'setheader' properties are supported in Cloud.
      if (!key.toLowerCase().startsWith('setheader') && key.length > 0) {
        const property = engine.properties[key.toLowerCase()];
        if (property === undefined) {
          skipped.push(key);
          return;
        }
        const expectedType = property.type;
        const apv = flowData.device[key.toLowerCase()];
        expect(apv).not.toBe(null);
        expect(apv).toBeDefined();
        // A property with no value for this evidence holds the reason
        // instead, so only a value's type is checked.
        if (apv.hasValue === true) {
          expect(apv.value).toBe51DType(key, expectedType);
          checked++;
        } else {
          expect(typeof apv.noValueMessage).toBe('string');
        }
      }
    });
    if (skipped.length > 0) {
      console.warn(`Skipped ${skipped.length} properties that are not in ` +
        `this resource key's accessible properties: ${skipped.join(', ')}`);
    }
    // Fails when no CSV property both is granted and has a value, as the
    // loop would then check no type.
    expect(checked).toBeGreaterThan(0);
  });
});

/**
 * Read the first line of a file
 *
 * @param {string} filePath Path to a file
 * @returns {Promise<string>} A promise that resolves to a string containing the first line.
 * @throws {Error} If read operation fails
 */
function readFirstLine (filePath) {
  const rs = fs.createReadStream(path.resolve(filePath));
  let line = '';
  let pos = 0;
  let index;
  return new Promise((resolve, reject) => {
    rs
      .on('data', function (chunk) {
        index = chunk.indexOf('\n');
        line += chunk;
        index !== -1 ? rs.close() : pos += chunk.length;
      })
      .on('close', function () {
        resolve(line.slice(0, pos + index));
      })
      .on('error', function (err) {
        reject(err);
      });
  });
}

expect.extend({
  // Method to validate a given value has the expected type.
  toBe51DType (received, name, fodType) {
    const valueType = typeof received;
    let valid = false;

    switch (fodType) {
      case 'Boolean':
        valid = valueType === 'boolean';
        break;
      case 'String':
        valid = valueType === 'string';
        break;
      case 'JavaScript':
        valid = valueType === 'string';
        break;
      case 'Int32':
        valid = valueType === 'number';
        break;
      case 'Double':
        valid = valueType === 'number';
        break;
      case 'Array':
        valid = valueType === 'object' && Array.isArray(received);
        break;
      default:
        valid = false;
        break;
    }

    if (valid) {
      return {
        message: () =>
          `${name}: expected node type '${valueType}' not to be equivalent to fodType '${fodType}' for value: '${received}'`,
        pass: true
      };
    } else {
      return {
        message: () =>
          `${name}: expected node type '${valueType}' to be equivalent to fodType '${fodType}' for value: '${received}'`,
        pass: false
      };
    }
  }
});

// Verify that making requests using a resource key that
// is limited to particular origins will fail or succeed
// in the expected scenarios.
// This is an integration test that uses the live cloud service
// so any problems with that service could affect the result
// of this test.
describe('Origin Header', () => {
  each([
    ['', true],
    ['test.com', true],
    ['51degrees.com', false]
  ]).test('origin header set to "%s"', async (origin, expectError) => {
    const expectErrorMessage = `This resource key is not authorised for the domain '${origin}'`;
    const text = (error) => String(error && error.message ? error.message : error);

    const pipeline = new DeviceDetectionCloudPipelineBuilder({
      // Resource key configured with '51degrees.com' as allowed domains.
      resourceKey: 'AQRVdgJ-AT9Z6gsc30g',
      cloudRequestOrigin: origin
    }).build();

    // We want to monitor for the expected error message
    const messages = [];
    pipeline.on('error', (err) => {
      messages.push(text(err));
    });

    const flowData = pipeline.createFlowData();
    const rejection = await flowData.process().then(
      () => undefined, (e) => e);

    expect(messages.length > 0).toBe(expectError);
    if (expectError) {
      expect(messages.some((m) => m.includes(expectErrorMessage))).toBe(true);
      // Every recorded error is in the rejection. The cloud request engine
      // records its errors as one array.
      expect(rejection).toHaveProperty('name', 'AggregateError');
      expect(rejection.errors.flat().some(
        (e) => text(e).includes(expectErrorMessage))).toBe(true);
    } else {
      expect(rejection).toBeUndefined();
    }
  });
});
