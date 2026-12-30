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

const {
  FlowElement, listSetting, ElementDataPool
} = require('fiftyone.pipeline.core');

const DataFileUpdateService = require('./dataFileUpdateService');

/**
 * @typedef {import('./dataFile')} DataFile
 * @typedef {import('./dataKeyedCache')} DataKeyedCache
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 */

/**
 * Logs an error of an engine's cache.
 *
 * @param {Engine} engine the engine
 * @param {*} error the error
 * @param {FlowData} flowData the flow data whose result was not stored
 */
const logCacheError = (engine, error, flowData) => {
  try {
    const text = `The result of '${engine.dataKey}' could not be stored in ` +
      `the cache. ${error && error.stack ? error.stack : error}`;
    // An earlier version of the core package has no textToLog.
    engine._log('error', flowData.textToLog
      ? flowData.textToLog(text, error, engine)
      : `The result of '${engine.dataKey}' could not be stored in the cache.`);
  } catch {
    // An error from logging goes no further.
  }
};

/**
 * An Engine is an extension of a FlowElement which adds
 * options such as restricting to a subset of properties
 * and a cache and the ability to load property data
 * from a datafile of the DataFile class
 */
class Engine extends FlowElement {
  /**
   * Constructor for an Engine
   *
   * @param {object} options options for the engine
   * @param {DataFile} options.dataFile an optional datafile
   * to add to the engine
   * @param {DataKeyedCache} options.cache instance of a DataKeyedCache
   * @param {Array<string>|string} options.restrictedProperties specific
   * list of properties to fetch elementData for, or one comma separated
   * string of them, as a configuration file gives a list
   */
  constructor (
    {
      cache, restrictedProperties, dataFile
    } = {}
  ) {
    super(...arguments);

    if (dataFile) {
      this.registerDataFile(dataFile);
    }

    if (cache) {
      this.cache = cache;
    }

    const restricted = listSetting(restrictedProperties);
    if (restricted) {
      this.restrictedProperties = restricted;

      /**
       * The restricted property names in lower case, because property
       * names are compared ignoring case.
       *
       * @type {Set<string>}
       */
      this.restrictedPropertyKeys = new Set(
        restricted.map((name) => name.toLowerCase()));
    }
  }

  /**
   * Whether a result may be stored in the cache and served from it. A result
   * that holds a value created for the one request that asked for it, such
   * as a 51Did, must not be, or the next request with the same evidence
   * would be given it.
   *
   * @param {object} data the element data of a result
   * @returns {boolean} true unless the result holds such a value
   */
  isCacheable (data) {
    return true;
  }

  /**
   * The key the cache keeps a result under, made from the evidence this
   * engine accepts with each key in lower case and the keys in order, so
   * the same evidence gives the same key whatever order it was added in and
   * whatever the letters of its keys. Values keep their letters.
   *
   * @param {FlowData} flowData the flow data being processed
   * @returns {string} the cache key
   */
  cacheKey (flowData) {
    const evidence = this.evidenceKeyFilter
      .filterEvidence(flowData.evidence.getAll());
    const entries = Object.entries(evidence)
      .map(([key, value]) => [key.toLowerCase(), value]);
    entries.sort((a, b) => (a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0)));
    return JSON.stringify(entries);
  }

  /**
   * Checks cache and returns cached result if found.
   *
   * @param {FlowData} flowData checks if a FlowData's evidence
   * is already in the cache and processing can be bypassed
   * @param {string} [key] the flow data's cache key, made from it when not
   * given
   * @returns {boolean} whether in cache
   */
  inCache (flowData, key = this.cacheKey(flowData)) {
    const cached = this.cache.get(key);

    if (cached && this.isCacheable(cached)) {
      ElementDataPool.share(cached);
      flowData.setElementData(cached);

      return true;
    } else {
      return false;
    }
  }

  /**
   * An engine's process function checks cache for an item
   * (calling inCache)
   * If found it returns the cached object
   * If not found it runs the standard processInternal function
   * and adds it to the cache (if a cache is present)
   *
   * @param {FlowData} flowData FlowData to process
   * @returns {Promise<true|void>} result of processing
   */
  process (flowData) {
    const engine = this;

    // The key is made before processing, from the evidence the request
    // brought, so the result is stored under the key the next request with
    // the same evidence looks for, whatever processing adds.
    let key;
    if (this.cache) {
      key = this.cacheKey(flowData);
      if (this.inCache(flowData, key)) {
        return Promise.resolve(true);
      }
    }

    return Promise.resolve(this.processInternal(flowData)).then(function () {
      if (engine.cache) {
        const data = flowData.get(engine.dataKey);
        // Every element, also from an earlier version of the core package,
        // where flowElements has only one for each Data Key.
        const pipeline = flowData.pipeline || {};
        const elements = pipeline.allFlowElements ||
          (pipeline.flowElementsChain ||
            Object.values(pipeline.flowElements || {})).flat(Infinity);
        if (data.flowElement !== engine &&
          elements.includes(data.flowElement)) {
          // An engine caches only its own data, which can come from an engine
          // it wraps that is not in the Pipeline.
          return;
        }
        if (typeof data.hasLazyProperties === 'function' &&
          data.hasLazyProperties()) {
          // The cache may come to share the data with other requests, so
          // it never goes back to a pool. It is marked now, before its
          // tasks have finished, so a Flow Data disposed in the meantime
          // gives it to no pool.
          ElementDataPool.share(data);
          // Data with a lazy property is cached once its tasks have given
          // their values, so a failed task is never served from the cache.
          // That includes a task that failed before processing returned.
          // An error of the cache is logged.
          data.lazySettled().then(function (succeeded) {
            if (succeeded && engine.isCacheable(data)) {
              return engine.cache.put(key, data);
            }
          }).catch((error) => logCacheError(engine, error, flowData));
        } else if (engine.isCacheable(data)) {
          // The cache shares the data with other requests, so it never
          // goes back to a pool.
          ElementDataPool.share(data);
          const stored = engine.cache.put(key, data);
          // A cache can answer with a promise, whose error is logged.
          if (stored && typeof stored.then === 'function') {
            stored.then(undefined,
              (error) => logCacheError(engine, error, flowData));
          }
        }
      }
    });
  }

  /**
   * Callback which runs when an attached DataFile is updated
   * Needs to be overriden by a specific engine to do anything
   *
   * @returns {void}
   */
  refresh () {
    return true;
  }

  /**
   * Function to attach a DataFile to the engine and
   * register it with a DataFileUpdateService if needed
   *
   * @param {DataFile} dataFile the datafile to register
   */
  registerDataFile (dataFile) {
    this.registrationCallbacks.push(function (pipeline) {
      // Create datafile update service if not already created

      if (!pipeline.dataFileUpdateService) {
        pipeline.dataFileUpdateService = new DataFileUpdateService(pipeline);
      }

      pipeline.dataFileUpdateService.registerDataFile(dataFile);
    });
  }
}

module.exports = Engine;
