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

/**
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('fiftyone.pipeline.engines').MissingPropertyService} MissingPropertyService
 */

const CloudEngine = require('fiftyone.pipeline.cloudrequestengine').CloudEngine;
const IpIntelligenceCloudData = require('./ipIntelligenceCloudData');

// The raw weighting that stands for a weight of 1.
const RAW_WEIGHTING_MAX = 65535;

/**
 * Whether an item of a list is a weighted value as the service sends one,
 * with a rawweighting member and a value member.
 *
 * @param {*} item the item
 * @returns {boolean} true when it is a weighted value
 */
const isWeighted = function (item) {
  return item !== null && typeof item === 'object' &&
    Object.prototype.hasOwnProperty.call(item, 'rawweighting') &&
    Object.prototype.hasOwnProperty.call(item, 'value');
};

/**
 * The WKT text of a value the service sent as an object with one member,
 * value, which is the form value-types.md requires a WKT value to be
 * written in and asks this engine to read. A value sent as text is already
 * the form the on-premise engine gives, and anything else is left alone.
 *
 * @param {*} value the value the service sent
 * @returns {*} the WKT text, or the value unchanged
 */
const fromWkt = function (value) {
  if (value !== null && typeof value === 'object' &&
    Array.isArray(value) === false &&
    Object.keys(value).length === 1 &&
    typeof value.value === 'string') {
    return value.value;
  }
  return value;
};

/**
 * A value in the form the on-premise engine gives it. A list of weighted
 * values becomes objects with value, weight and rawWeight, where weight is
 * the raw weighting as a proportion of 65535. Each keeps rawweighting, the
 * name the service writes, which is deprecated in favour of rawWeight. A
 * WKT value, on its own or as a weighted value, is read into its WKT text,
 * which is what the on-premise engine gives. Any other value is returned as
 * the service sent it.
 *
 * @param {*} value the value the service sent
 * @returns {*} the value as the Element Data gives it
 */
const fromService = function (value) {
  if (Array.isArray(value) && value.length > 0 && value.every(isWeighted)) {
    return value.map((item) => ({
      value: fromWkt(item.value),
      weight: item.rawweighting / RAW_WEIGHTING_MAX,
      rawWeight: item.rawweighting,
      rawweighting: item.rawweighting
    }));
  }
  return fromWkt(value);
};

/**
 * The IP intelligence cloud engine requires the 51Degrees
 * cloudRequestEngine to be placed in a pipeline before it.
 * It takes that raw JSON response and parses it to extract the
 * IP intelligence part. It also uses this data to generate a list
 * of properties. Properties that have weighted values are returned
 * as arrays of objects with 'value', 'weight' and 'rawWeight' entries, as
 * the on-premise engine returns them, each keeping 'rawweighting', which is
 * deprecated in favour of 'rawWeight'. A WKT value, which the service sends
 * as an object whose one member 'value' is the WKT text, is read into that
 * text, which is what the on-premise engine gives. The Element Data's
 * getWeighted gives any property as weighted values.
 **/
class IpIntelligenceCloud extends CloudEngine {
  /**
   * Constructor for IpIntelligenceCloud
   */
  constructor () {
    super(...arguments);

    this.dataKey = 'ip';
  }

  /**
   * Makes the Element Data, whose getWeighted gives any property as weighted
   * values.
   *
   * @protected
   * @param {object} contents the values, by property key
   * @param {MissingPropertyService} [missingPropertyService] says why a
   * property is missing, where the default isn't right
   * @returns {IpIntelligenceCloudData} the Element Data
   */
  _newElementData (contents, missingPropertyService) {
    return new IpIntelligenceCloudData(
      { flowElement: this, contents, missingPropertyService });
  }

  /**
   * Reads the IP Intelligence part of the cloud response as the
   * CloudEngine does, then gives each value in the form the on-premise
   * engine gives it.
   *
   * @param {FlowData} flowData the flow data to process
   * @returns {Promise<void>|void} resolves once the Element Data is set
   */
  processInternal (flowData) {
    const engine = this;
    return super.processInternal(flowData).then(function () {
      // The CloudEngine has set the Element Data, empty where the response
      // held no IP Intelligence part. Where the request failed there is
      // none yet, and process adds it.
      if (!(engine.dataKey in flowData.data)) {
        return;
      }
      const data = flowData.get(engine.dataKey);
      for (const value of Object.values(data.contents)) {
        if (value !== null && typeof value === 'object' && value.hasValue) {
          value.value = fromService(value.value);
        }
      }
    });
  }
}

// Reads another element's lazy properties only with getAsync, so a Cloud
// Request Engine before it need not wait for its response.
Object.defineProperty(IpIntelligenceCloud.prototype, 'readsLazyPropertiesAsync', {
  value: true
});

module.exports = IpIntelligenceCloud;
