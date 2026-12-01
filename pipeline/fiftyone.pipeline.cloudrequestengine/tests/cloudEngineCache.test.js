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

// A cloud engine takes its results from the Cloud Request Engine and uses no
// evidence, so the cache goes on the Cloud Request Engine. A cache given to
// a cloud engine, or set on it later, is ignored with one warning and never
// used, and each request gets the result made for its own evidence. See the configuration
// options of cloud-aspect-engine.md in the specifications repository.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { LruCache } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');
const CloudEngine = require('../cloudEngine');
const MockRequestClient = require('./classes/mockRequestClient');

const cacheSize = 10;
const mobileUserAgent = 'mobile';
const desktopUserAgent = 'desktop';

// A device engine whose processing is the base class's.
class DeviceEngine extends CloudEngine {
  constructor () {
    super(...arguments);
    this.dataKey = 'device';
  }
}

// Answers a request whose User-Agent is mobileUserAgent as a mobile device
// and any other as not, and counts the data requests.
class DeviceClient extends MockRequestClient {
  constructor () {
    super();
    this.posts = 0;
  }

  post (url, content, origin) {
    this.posts++;
    const userAgent = Object.entries(content)
      .find(([name]) => name.toLowerCase() === 'user-agent');
    this.json = {
      device: { ismobile: userAgent[1] === mobileUserAgent },
      javascriptProperties: []
    };
    return super.post(url, content, origin);
  }
}

const build = (client, engine, requestEngineCache) =>
  new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client,
      cache: requestEngineCache
    }))
    .add(engine)
    .build();

// A cache that records each read and write.
const spyCache = () => ({ get: jest.fn(), put: jest.fn() });

const isMobile = async (pipeline, userAgent) => {
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.User-Agent', userAgent);
  await flowData.process();
  return flowData.device.ismobile.value;
};

describe('cloud engine cache', () => {
  test('ignores a cache given to a cloud engine, with one warning',
    async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const cache = spyCache();
        const engine = new DeviceEngine({ cache });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0][0])
          .toMatch(/DeviceEngine ignores the cache.*CloudRequestEngine/);
        expect(engine.cache).toBeUndefined();

        const pipeline = build(new DeviceClient(), engine);
        expect(await isMobile(pipeline, mobileUserAgent)).toBe(true);
        expect(await isMobile(pipeline, desktopUserAgent)).toBe(false);
        expect(cache.get).not.toHaveBeenCalled();
        expect(cache.put).not.toHaveBeenCalled();
      } finally {
        warn.mockRestore();
      }
    });

  test('ignores a cache set on a cloud engine later, with one warning',
    async () => {
      const engine = new DeviceEngine();
      const first = spyCache();
      const second = spyCache();
      engine.cache = first;
      const pipeline = build(new DeviceClient(), engine);
      const warnings = [];
      pipeline.on('warn', (message) => warnings.push(message));

      expect(await isMobile(pipeline, mobileUserAgent)).toBe(true);
      engine.cache = second;
      expect(await isMobile(pipeline, desktopUserAgent)).toBe(false);

      const cacheWarnings = warnings
        .filter((message) => /ignores the cache/.test(message));
      expect(cacheWarnings).toHaveLength(1);
      expect(cacheWarnings[0]).toMatch(/DeviceEngine.*CloudRequestEngine/);
      for (const cache of [first, second]) {
        expect(cache.get).not.toHaveBeenCalled();
        expect(cache.put).not.toHaveBeenCalled();
      }
    });

  test('serves a repeated request from the Cloud Request Engine cache, ' +
    'and each request gets its own result', async () => {
    const client = new DeviceClient();
    const pipeline = build(
      client, new DeviceEngine(), new LruCache({ size: cacheSize }));
    expect(await isMobile(pipeline, mobileUserAgent)).toBe(true);
    expect(await isMobile(pipeline, desktopUserAgent)).toBe(false);
    expect(await isMobile(pipeline, mobileUserAgent)).toBe(true);
    expect(client.posts).toBe(2);
  });
});
