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

const { AspectPropertyValue } = require('fiftyone.pipeline.core');
const { AspectDataDictionary } = require('fiftyone.pipeline.engines');

// The raw weighting of the only value of a Property, which has all of it.
const FULL_RAW_WEIGHT = 65535;

/**
 * Whether a value is a list of weighted values, as get gives one.
 *
 * @param {*} value the value
 * @returns {boolean} true when it is
 */
const isWeighted = (value) => Array.isArray(value) && value.every(
  (item) => item !== null && typeof item === 'object' && 'rawWeight' in item);

/**
 * The Element Data of the IP Intelligence cloud engine, which gives any of its
 * Properties as weighted values.
 */
class IpIntelligenceCloudData extends AspectDataDictionary {
  /**
   * Retrieves a property as a list of weighted values, whether or not get
   * gives it as one. The list is in the form get gives a weighted property
   * in. A property with one value has a list of one with a weight of 1, as the
   * cloud gives none. A value another flow element has set is given, as get
   * gives it.
   *
   * @param {string} key the property key to retrieve, in any letter case
   * @returns {AspectPropertyValue} the property's weighted values, or why
   * there are none
   * @throws {Error} when the property is not available, as get does
   */
  getWeighted (key) {
    const held = this.get(String(key));
    const property = held instanceof AspectPropertyValue
      ? held
      : new AspectPropertyValue(null, held);
    if (!property.hasValue || isWeighted(property.value)) {
      return property;
    }
    return new AspectPropertyValue(null, [{
      value: property.value,
      weight: 1,
      rawWeight: FULL_RAW_WEIGHT,
      rawweighting: FULL_RAW_WEIGHT
    }]);
  }
}

module.exports = IpIntelligenceCloudData;
