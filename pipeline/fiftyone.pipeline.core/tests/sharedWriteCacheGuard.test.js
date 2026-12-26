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

'use strict';

// These test the guard the Pipeline puts up at build against a results cache
// on data another element writes: it refuses to build, and after a build it
// fixes the cache, the data key and the shared keys.

const {
  PipelineBuilder, FlowElement, ElementDataDictionary
} = require('fiftyone.pipeline.core');

// A stand-in results cache. The Pipeline reads it by duck typing, so an
// object that has one is treated as an engine that caches.
const resultsCache = () => ({ get: () => undefined, put: () => {} });

// A stand-in device engine that holds a results cache.
const cachedDeviceEngine = () => {
  const engine = new FlowElement({
    dataKey: 'device',
    processInternal: function (flowData) {
      flowData.setElementData(new ElementDataDictionary(
        { flowElement: this, contents: { iscrawler: false } }));
    }
  });
  engine.cache = resultsCache();
  return engine;
};

// A device engine with no cache.
const plainDeviceEngine = () => new FlowElement({
  dataKey: 'device',
  processInternal: function (flowData) {
    flowData.setElementData(new ElementDataDictionary(
      { flowElement: this, contents: { iscrawler: false } }));
  }
});

// An element that writes device.IsCrawler, as the agent signature element
// does, by naming the device data key in sharedDataKeys.
const sharingElement = (sharedDataKeys = ['device']) => new FlowElement({
  dataKey: 'agent',
  sharedDataKeys,
  processInternal: function (flowData) {
    flowData.setElementData(new ElementDataDictionary(
      { flowElement: this, contents: { ok: true } }));
    flowData.setValue('device', 'IsCrawler', true);
  }
});

const build = (...elements) => {
  const builder = new PipelineBuilder(
    { addJavaScriptBuilder: false, suppressProcessExceptions: true });
  elements.forEach((element) => builder.add(element));
  return builder.build();
};

describe('A results cache on data another element writes', () => {
  test('the Pipeline refuses to build', () => {
    expect(() => build(cachedDeviceEngine(), sharingElement()))
      .toThrow(/cache/i);
  });

  test('the Pipeline refuses to build whatever the case of the key', () => {
    // The write finds the data without regard to case, so the guard does too.
    expect(() => build(cachedDeviceEngine(), sharingElement(['Device'])))
      .toThrow(/cache/i);
  });

  test('a cache cannot be put on later whatever the case of the key', () => {
    const device = plainDeviceEngine();
    build(device, sharingElement(['DEVICE']));
    expect(() => { device.cache = resultsCache(); }).toThrow();
  });

  test('the Pipeline builds where the written engine has no cache', () => {
    expect(() => build(plainDeviceEngine(), sharingElement())).not.toThrow();
  });

  test('a cache cannot be put on the written engine after the build', () => {
    const device = plainDeviceEngine();
    build(device, sharingElement());
    expect(() => { device.cache = resultsCache(); }).toThrow();
    expect(device.cache).toBeUndefined();
  });
});

describe('The keys that decide what an element writes and where', () => {
  test('a data key cannot change after the build', () => {
    const device = plainDeviceEngine();
    build(device, sharingElement());
    expect(() => { device.dataKey = 'device-staging'; }).toThrow();
    expect(device.dataKey).toBe('device');
  });

  test('the shared keys cannot be replaced after the build', () => {
    const sharer = sharingElement();
    build(plainDeviceEngine(), sharer);
    expect(() => { sharer.sharedDataKeys = []; }).toThrow();
    expect(sharer.sharedDataKeys).toEqual(['device']);
  });

  test('the shared keys cannot be added to after the build', () => {
    const sharer = sharingElement();
    build(plainDeviceEngine(), sharer);
    expect(() => { sharer.sharedDataKeys.push('other'); }).toThrow();
    expect(sharer.sharedDataKeys).toEqual(['device']);
  });
});
