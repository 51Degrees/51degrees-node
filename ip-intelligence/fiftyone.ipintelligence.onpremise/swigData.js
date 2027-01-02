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

const AspectData = require('fiftyone.pipeline.engines').AspectData;
const AspectPropertyValue = require('fiftyone.pipeline.core').AspectPropertyValue;

const swigHelpers = require('./swigHelpers');

const DataFileMissingPropertyService = require('./dataFileMissingPropertyService');

// The number of decimal places a location is given to, whether it is a
// number or a point in a WKT string.
const defaultDecimalPlaces = 3;

// Properties whose numbers are given to the decimal places above. The rule
// covers a value the data file stores as an Azimuth or a Declination, and
// the swig results do not say which stored type a value came from, so the
// two properties the IP Intelligence data model gives as those types are
// named here instead.
const locationProperties = ['latitude', 'longitude'];

// The weighted type each other type is read as when a property's weighted
// values are asked for. Any type not here is read as weighted strings.
const weightedTypes = {
  bool: 'weightedbool',
  int: 'weightedint',
  single: 'weightedsingle',
  double: 'weighteddouble',
  wkb: 'weightedwkb',
  wkbr: 'weightedwkbr'
};

/**
 * Rounds a number to the decimal places, to the binary floating point number
 * nearest to the rounded decimal. Zero is never negative.
 *
 * @param {number} value the number to round
 * @returns {number} the rounded number
 */
const roundLocation = function (value) {
  return Number(value.toFixed(defaultDecimalPlaces)) + 0;
};

/**
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */

/**
 * Extension of aspectData which stores the results created by the SWIG wrapper
 */
class SwigData extends AspectData {
  /**
   * Constructor for SwigData
   *
   * @param {object} options options object
   * @param {FlowElement} options.flowElement the FlowElement the
   * data is part of
   * @param {object} options.swigResults the results from the
   * swig engine
   */
  constructor ({
    flowElement, swigResults
  }) {
    super(...arguments);
    this.swigResults = swigResults;
    this.missingPropertyService = new DataFileMissingPropertyService();
  }

  /**
   * Retrieves elementData via the swigWrapper but also casts it to the
   * correct type via a check of the engine's property list metadata.
   * IP intelligence properties are usually lists of weighted values
   * where the weight indicates the proportion of the result that
   * the value applies to. These are returned as JavaScript arrays of
   * objects with 'value', 'weight' and 'rawWeight' entries.
   *
   * @param {string} key the property key to retrieve
   * @returns {AspectPropertyValue} value property value
   */
  getInternal (key) {
    const property = this.flowElement.properties[key];

    if (property) {
      let type = property.type;

      // The MCC property is a list of weighted strings even though
      // the metadata type is a string.
      if (type === 'string' && property.name.toUpperCase() === 'MCC') {
        type = 'weightedstring';
      }

      return this._read(property, type);
    }
  }

  /**
   * Retrieves a property as a list of weighted values, whether or not get
   * gives it as one. Each is an object with 'value', 'weight' and
   * 'rawWeight' entries, as get gives a weighted property's values. A
   * property with one value has a list of one, with the weight the data
   * file gives it. These are the engine's own values, so a value another
   * flow element has set in place of one is only given by get.
   *
   * @param {string} key the property key to retrieve, in any letter case
   * @returns {AspectPropertyValue} the property's weighted values, or why
   * there are none
   * @throws {Error} when the property is not available, as get does
   */
  getWeighted (key) {
    const properties = this.flowElement.properties;
    const name = String(key).toLowerCase();

    // Only the engine's own names, and not one every object has, such as
    // constructor.
    if (!Object.prototype.hasOwnProperty.call(properties, name)) {
      // Throws with the reason the property is missing.
      return this.missingPropertyService.check(key, this.flowElement);
    }
    const property = properties[name];

    return this._read(property, weightedTypes[property.type] ||
      (property.type.startsWith('weighted')
        ? property.type
        : 'weightedstring'));
  }

  /**
   * Reads a property from the swig results as a type.
   *
   * @private
   * @param {object} property the property's metadata
   * @param {string} type the type to read it as, in lower case
   * @returns {AspectPropertyValue} the property's value
   */
  _read (property, type) {
    let value;
    let isWeighted = false;

    switch (type) {
      case 'bool':
        value = this.swigResults.getValueAsBool(property.name);
        break;
      case 'string':
        value = this.swigResults.getValueAsString(property.name);
        break;
      case 'javascript':
        value = this.swigResults.getValueAsString(property.name);
        break;
      case 'int':
        value = this.swigResults.getValueAsInteger(property.name);
        break;
      case 'single':
      case 'double':
        value = this.swigResults.getValueAsDouble(property.name);
        break;
      case 'ipaddress':
        value = this.swigResults.getValueAsString(property.name);
        break;
      case 'wkb':
      case 'wkbr':
        value = this.swigResults.getValueAsString(property.name);
        break;
      case 'string[]':
        value = this.swigResults.getValues(property.name);
        break;
      case 'weightedbool':
        value = this.swigResults.getValuesAsWeightedBoolList(property.name);
        isWeighted = true;
        break;
      case 'weightedint':
        value = this.swigResults.getValuesAsWeightedIntegerList(property.name);
        isWeighted = true;
        break;
      case 'weightedsingle':
      case 'weighteddouble':
        value = this.swigResults.getValuesAsWeightedDoubleList(property.name);
        isWeighted = true;
        break;
      case 'weightedstring':
      case 'weightedipaddress':
        value = this.swigResults.getValuesAsWeightedStringList(property.name);
        isWeighted = true;
        break;
      case 'weightedwkb':
      case 'weightedwkbr':
        value = this.swigResults.getValuesAsWeightedWKTStringList(
          property.name, defaultDecimalPlaces);
        isWeighted = true;
        break;
      default:
        value = this.swigResults.getValueAsString(property.name);
        break;
    }

    const result = new AspectPropertyValue();

    if (value.hasValue()) {
      result.value = value.getValue();

      if (isWeighted) {
        result.value = swigHelpers.weightedVectorToArray(result.value);
        if (locationProperties.includes(property.name.toLowerCase()) &&
          (type === 'weightedsingle' || type === 'weighteddouble')) {
          result.value.forEach(function (weighted) {
            weighted.value = roundLocation(weighted.value);
          });
        }
      } else if (type === 'string[]') {
        result.value = swigHelpers.vectorToArray(result.value);
      }
    } else {
      result.noValueMessage = value.getNoValueMessage();
    }

    return result;
  }

  /**
   * Looks for a key again in lower case, which is how the engine keys its
   * properties, so a key in any letter case finds its property.
   *
   * @param {string} key the property key to retrieve
   * @returns {AspectPropertyValue} value property value
   */
  getInternalIgnoringCase (key) {
    if (typeof key !== 'string') {
      return undefined;
    }
    const lowerKey = key.toLowerCase();
    return lowerKey === key ? undefined : this.getInternal(lowerKey);
  }
}

module.exports = SwigData;
