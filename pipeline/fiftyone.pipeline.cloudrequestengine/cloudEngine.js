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

const util = require('util');
const engines = require('fiftyone.pipeline.engines');
const core = require('fiftyone.pipeline.core');
const errorMessages = require('./errorMessages');
const humanConfidence = require('./humanConfidence');
const Engine = engines.Engine;
const AspectDataDictionary = engines.AspectDataDictionary;
const AspectPropertyValue = core.AspectPropertyValue;
const BasicListEvidenceKeyFilter = core.BasicListEvidenceKeyFilter;

/**
 * @typedef {import('fiftyone.pipeline.core').Pipeline} Pipeline
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('./cloudRequestEngine')} CloudRequestEngine
 */

/**
 * This is a template for all 51Degrees cloud engines.
 * It requires the 51Degrees cloudRequestEngine to be placed in a
 *  pipeline before it. It takes that raw JSON response and
 * parses it to extract the part under its data key.
 * It also uses this data to generate a list of properties and an evidence key filter
 *
 * A cloud engine has no cache of its own, because it takes its results from
 * the Cloud Request Engine, so the cache goes on the Cloud Request Engine.
 *
 * @see {@link https://github.com/51Degrees/specifications/blob/main/pipeline-specification/pipeline-elements/cloud-aspect-engine.md#configuration-options|Specification}
 **/
class CloudEngine extends Engine {
  constructor () {
    super(...arguments);

    /**
     * Whether the warning that a given cache is ignored has been logged.
     *
     * @type {boolean}
     */
    this._cacheIgnoredLogged = false;

    // A cache given here is ignored. The engine is in no Pipeline yet, so
    // the warning goes to the console, as the on-premise engines' warnings
    // about their options do.
    this.ignoreCache((message) => console.warn(message));

    this.dataKey = 'CloudEngineBase'; // This should be overridden

    /**
     * Whether an answer without this engine's element has been logged.
     *
     * @type {boolean}
     */
    this._missingElementReported = false;

    /**
     * Whether to log an answer that lacks this engine's element. Set it
     * false in an engine whose element only comes with some requests.
     *
     * @type {boolean}
     */
    this.warnsOnMissingElement = true;

    this.registrationCallbacks.push((pipeline, flowElement) => {
      this.handlePipelineRegistration(pipeline, flowElement);
    });
  }

  /**
   * Handles the registration of the Cloud Engine in a pipeline.
   * This method is called when a pipeline is registered,
   * and it ensures that the CloudRequestEngine is present in the pipeline.
   *
   * @param {Pipeline} pipeline - The pipeline being registered.
   * @param {FlowElement} flowElement - The flow element associated with the Cloud Engine.
   * @throws {Error} If no CloudRequestEngine comes before the Cloud Engine in the pipeline.
   */
  handlePipelineRegistration (pipeline, flowElement) {
    if (!pipeline.flowElements.cloud) {
      throw new Error('No CloudRequestEngine in Pipeline');
    }
    /**
     * @type {CloudRequestEngine}
     */
    this._cloudRequestEngine = pipeline.flowElements.cloud;
    this._flowElement = flowElement;
  }

  /**
   * Updates the Cloud Engine when the CloudRequestEngine is ready.
   * This method fetches properties and evidence keys from the CloudRequestEngine,
   * updating the Cloud Engine accordingly.
   *
   * @param {Function} resolve - Callback to be called on successful completion.
   * @param {Function} reject - Callback to be called if there is an error.
   */
  updateEngineWhenCloudRequestEngineReady (resolve, reject) {
    this._cloudRequestEngine.ready()
      .then(() => {
        this._flowElement.properties = productMetadata(this);
        this.updateProperties();
        this._flowElement.evidenceKeyFilter = new BasicListEvidenceKeyFilter(this._cloudRequestEngine.evidenceKeys);
        resolve(this);
      })
      .catch((error) => {
        this.errors = error;
        reject(this.errors);
      });
  }

  /**
   * Checks if the Cloud Engine is ready.
   * This method returns a Promise that resolves if the CloudRequestEngine is ready,
   * indicating that properties and evidence keys have been successfully fetched.
   *
   * @returns {Promise} A Promise that resolves if the CloudRequestEngine is ready and rejects if there is an error.
   */
  ready () {
    return new Promise((resolve, reject) => this.updateEngineWhenCloudRequestEngineReady(resolve, reject));
  }

  /**
   * The Properties this engine populates. They come from the Cloud Request
   * Engine's discovery, which is made when that engine is built, so they are
   * here as soon as the cloud service has answered and no request has to be
   * processed first. Until then there are none. A list the engine was given,
   * such as by a class that extends this one, is kept.
   *
   * @returns {object} the metadata of each Property, by name
   */
  getProperties () {
    const request = this._cloudRequestEngine;
    const listed = this.properties !== undefined &&
      Object.keys(this.properties).length > 0;
    if (listed || !request || !request.keysAndPropertiesFetched) {
      return this.properties;
    }
    return productMetadata(this) || this.properties;
  }

  /**
   * Drops a cache given to the engine, logging the warning once for the
   * engine. The engine uses no evidence, so a cache would have no key to
   * tell one request from another.
   *
   * @param {Function} warn logs the warning's text
   * @returns {void}
   */
  ignoreCache (warn) {
    if (!this.cache) {
      return;
    }
    this.cache = undefined;
    if (this._cacheIgnoredLogged === false) {
      this._cacheIgnoredLogged = true;
      warn(util.format(errorMessages.cloudEngineCache, this.constructor.name));
    }
  }

  /**
   * Waits for the Cloud Request Engine's raw JSON response. A failed
   * request is recorded once, as the Cloud Request Engine's error, and
   * gives undefined, so the cloud engine adds no data and no error of its
   * own.
   *
   * @param {FlowData} flowData the Flow Data being processed
   * @returns {Promise<string|undefined>} the response, or undefined
   */
  readResponse (flowData) {
    const cloud = flowData.get('cloud');
    const engine = this;
    return cloud.getAsync('cloud').catch(function (failure) {
      if (engine.dataKey === humanConfidence.derivedKey) {
        humanConfidence.noteNotRedeemed(flowData,
          humanConfidence.failureReason(failure));
      }
      cloud.recordLazyFailures(flowData);
      return undefined;
    });
  }

  /**
   * A cloud response parsed from JSON, with the License Key left out of its
   * values, its reasons and any error, because the cloud's text can name the
   * key it was sent.
   *
   * @param {string} text the response
   * @returns {*} the response parsed
   */
  parseAnswer (text) {
    const request = this._cloudRequestEngine;
    return request && request.parseAnswer
      ? request.hideInAnswer(request.parseAnswer(text))
      : JSON.parse(text);
  }

  /**
   * Internal process method for all cloud engines
   *
   * @param {FlowData} flowData FlowData to process
   * @returns {Promise<void> | void} Completion promise
   */
  processInternal (flowData) {
    const engine = this;

    // Where the Cloud Request Engine failed before it added its data, such
    // as when its discovery failed, that failure is this engine's too,
    // rather than a reason to ask for discovery again. The copy of the
    // failure under this engine's own key in flowData.errors is deprecated.
    // Read it under the Cloud Request Engine's key, which is cloud.
    const request = engine._cloudRequestEngine;
    if (request && flowData.tryGet(request.dataKey) === undefined &&
      flowData.errors && flowData.errors[request.dataKey] !== undefined) {
      return Promise.reject(flowData.errors[request.dataKey]);
    }

    return engine.ready().then(function () {
      return engine.readResponse(flowData);
    }).then(function (response) {
      if (response === undefined) {
        return;
      }
      const cloudData = engine.parseAnswer(response);
      const elementData = cloudData
        ? memberIgnoringCase(cloudData, engine.dataKey)
        : undefined;
      const result = {};

      if (elementData === undefined) {
        // The cloud service leaves out a product the keys in use do not
        // include, and under a license key alone one that requestedProperties
        // names none of. That is not a fault in the request and cannot change
        // while the keys and the list stay the same, so it is a warning,
        // logged once rather than on every request, and the request carries
        // on with empty element data.
        if (engine.warnsOnMissingElement &&
          engine._missingElementReported === false) {
          engine._missingElementReported = true;
          flowData.pipeline.log('warn', util.format(
            errorMessages.elementMissing, engine.dataKey, engine.dataKey,
            productHint(flowData, engine.dataKey)));
        }
      } else if (elementData === null) {
        // A null element is an answer to this request, so its reason is
        // logged every time.
        const reason = memberIgnoringCase(
          cloudData, engine.dataKey + 'nullreason');
        flowData.pipeline.log('error', engine.dataKey + ' not populated. ' +
          (reason
            ? flowData.textToLog(String(reason), undefined, engine)
            : util.format(errorMessages.elementNullNoReason,
              productHint(flowData, engine.dataKey))));
      } else {
        // A property with no value has a '<name>nullreason' beside it.
        Object.entries(elementData).forEach(function ([key, value]) {
          result[key] = new AspectPropertyValue();

          if (elementData[key + 'nullreason']) {
            result[key].noValueMessage =
              String(elementData[key + 'nullreason']);
          } else {
            result[key].value = value;
          }
        });
      }

      if (engine.dataKey === humanConfidence.derivedKey) {
        humanConfidence.keepValues(result,
          humanConfidence.sealedResult(flowData.evidence) !== undefined,
          AspectPropertyValue, (key) => missingReason(engine, key));
      }

      flowData.setElementData(engine._newElementData(result));
    });
  }

  /**
   * Why there is no Element Data where the cloud request failed.
   *
   * @param {FlowData} flowData the Flow Data that was read
   * @returns {string | undefined} the reason, or undefined where the request
   * did not fail
   */
  missingDataReason (flowData) {
    const request = this._cloudRequestEngine;
    return request !== undefined && flowData.errors &&
      flowData.errors[request.dataKey] !== undefined
      ? errorMessages.noDataRequestFailed
      : undefined;
  }

  /**
   * Makes the Element Data for a request. An engine whose data can be read in
   * more ways gives a class of its own.
   *
   * @private
   * @param {object} contents the values, by Property key
   * @returns {AspectDataDictionary} the Element Data
   */
  _newElementData (contents) {
    return new AspectDataDictionary({ flowElement: this, contents });
  }

  /**
   * Processes every request without a cache. A cache set on the engine
   * since it was made is dropped, with the warning logged to the Pipeline,
   * and never read from or stored in. For the derived element on a request
   * that carries a sealed Human Confidence result, gives HumanConfidence
   * Medium and HumanConfidenceSource no value, with a message that says
   * why, wherever there is no response to read. A failed request is then
   * recorded once, as the Cloud Request Engine's error, and this engine adds
   * no error of its own.
   *
   * @param {FlowData} flowData FlowData to process
   * @returns {Promise<void>} Completion promise
   */
  process (flowData) {
    this.ignoreCache((message) => flowData.pipeline.log('warn', message));
    if (this.dataKey !== humanConfidence.derivedKey ||
      humanConfidence.sealedResult(flowData.evidence) === undefined) {
      return Promise.resolve(this.processInternal(flowData));
    }
    return Promise.resolve()
      .then(() => this.processInternal(flowData))
      .catch(() => humanConfidence.noteNotRedeemed(flowData,
        humanConfidence.notRedeemedReasons.requestFailed))
      .then(() => {
        if (hasData(flowData, this.dataKey) === false) {
          flowData.setElementData(new AspectDataDictionary({
            flowElement: this,
            contents: humanConfidence.notRedeemedContents(
              AspectPropertyValue,
              humanConfidence.notRedeemedReason(flowData))
          }));
        }
      });
  }
}

/**
 * Whether a Flow Data holds Element Data under a key.
 *
 * @param {FlowData} flowData the flow data
 * @param {string} dataKey the key
 * @returns {boolean} true when it does
 */
function hasData (flowData, dataKey) {
  return flowData.tryGet(dataKey) !== undefined;
}

/**
 * The reason a read gives for a Property the response leaves out.
 *
 * @param {CloudEngine} engine the engine
 * @param {string} key the Property's key
 * @returns {string|undefined} the reason
 */
function missingReason (engine, key) {
  let reason;
  try {
    new engines.MissingPropertyService().check(key, engine);
  } catch (error) {
    reason = error.message;
  }
  return reason;
}

/**
 * A member of an object by its name, in the letters given where there is
 * one, and otherwise in any case.
 *
 * @param {object} owner the object, such as the cloud's answer
 * @param {string} name the member's name, such as a product's data key
 * @returns {*} the member, or undefined where there is none
 */
function memberIgnoringCase (owner, name) {
  if (owner === null || typeof owner !== 'object') {
    return undefined;
  }
  if (Object.prototype.hasOwnProperty.call(owner, name)) {
    return owner[name];
  }
  const lower = String(name).toLowerCase();
  const found = Object.keys(owner).find((key) => key.toLowerCase() === lower);
  return found === undefined ? undefined : owner[found];
}

/**
 * The metadata the Cloud Request Engine's discovery gave for an engine's
 * product. The cloud names some products in other letters than the answer
 * does, such as FODid for fodid, so the product is found in any case.
 *
 * @param {CloudEngine} engine the cloud engine
 * @returns {object|undefined} the metadata of each Property, by name, or
 * undefined where the keys in use do not include the product
 */
function productMetadata (engine) {
  return memberIgnoringCase(
    engine._cloudRequestEngine.flowElementProperties, engine.dataKey);
}

/**
 * How to check whether the key in use includes a product. The hint names a
 * resource key only where one is in use.
 *
 * @param {FlowData} flowData the flow data being processed
 * @param {string} dataKey the product's data key
 * @returns {string} the hint
 */
function productHint (flowData, dataKey) {
  const cloud = flowData.pipeline.flowElements.cloud;
  const licenseKeyAlone = cloud !== undefined && cloud.resourceKey === '';
  return util.format(licenseKeyAlone
    ? errorMessages.productHintLicenseKey
    : errorMessages.productHintResourceKey, dataKey);
}

// Reads another element's lazy properties only with getAsync, so a Cloud
// Request Engine before it need not wait for its response.
Object.defineProperty(CloudEngine.prototype, 'readsLazyPropertiesAsync', {
  value: true
});

module.exports = CloudEngine;
