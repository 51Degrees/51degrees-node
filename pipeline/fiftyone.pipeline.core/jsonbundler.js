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

const FlowElement = require('./flowElement.js');
const ElementDataDictionary = require('./elementDataDictionary.js');
const BasicListEvidenceKeyFilter = require('./basicListEvidenceKeyFilter.js');

// The delayed execution Properties of each element by its data key, kept for
// each Pipeline, because one JSON Builder can be added to several Pipelines
// whose elements differ. An element's entry is made again once its
// Properties are replaced, as a cloud engine's are when discovery succeeds
// and an on-premise engine's when its data file is refreshed.
const pipelineCaches = new WeakMap();

/**
 * Whether a value is an Aspect Property Value, which carries hasValue.
 *
 * @param {*} value the value
 * @returns {boolean} true when it carries hasValue
 */
const isAspectValue = function (value) {
  return value !== null && typeof value === 'object' &&
    Object.prototype.hasOwnProperty.call(value, 'hasValue');
};

/**
 * An item of a list Property as the JSON carries it. An item that is Element
 * Data, or an object whose every value is an Aspect Property Value as each
 * hardware profile is, is written as an object whose Properties follow the
 * rules for the Element Data's own Properties, so a Property with no value
 * is null with its nullreason, a plain null has no entry, and every key is
 * in lower case. Any other item is written as it is.
 *
 * @param {*} item the item
 * @returns {*} the item as the JSON carries it
 */
const listItem = function (item) {
  let contents;
  if (item instanceof ElementDataDictionary) {
    contents = item.contents;
  } else if (item !== null && typeof item === 'object' &&
    Array.isArray(item) === false && Object.keys(item).length > 0 &&
    Object.values(item).every(isAspectValue)) {
    contents = item;
  } else {
    return item;
  }
  const written = {};
  for (const [key, value] of Object.entries(contents)) {
    const name = key.toLowerCase();
    if (isAspectValue(value)) {
      if (value.hasValue) {
        written[name] = value.value;
      } else {
        written[name] = null;
        written[name + 'nullreason'] = value.noValueMessage;
      }
    } else if (value !== null && value !== undefined) {
      written[name] = value;
    }
  }
  return written;
};

/**
 * Whether an item of a list is a weighted value, as the on-premise engines
 * give one with rawWeight, or as the cloud service writes one with
 * rawweighting.
 *
 * @param {*} item the item
 * @returns {boolean} true when it is a weighted value
 */
const isWeightedItem = function (item) {
  return item !== null && typeof item === 'object' &&
    Array.isArray(item) === false &&
    Object.prototype.hasOwnProperty.call(item, 'value') &&
    (typeof item.rawWeight === 'number' ||
      typeof item.rawweighting === 'number');
};

// The types of a Property whose value is WKT text, in lower case.
const wktTypes = ['wkb', 'wkbr', 'wkt', 'wktstring'];

/**
 * The type a Property's metadata gives, in lower case.
 *
 * @param {object} metadata the Property's metadata
 * @returns {string} the type, or empty text where there is none
 */
const typeOf = function (metadata) {
  const key = Object.keys(metadata).find(
    (name) => name.toLowerCase() === 'type');
  return key === undefined ? '' : String(metadata[key]).toLowerCase();
};

/**
 * A Property's value as the JSON carries it. Each item of a weighted value
 * has the lower-case keys rawweighting and value, and keeps the weight and
 * rawWeight it had beside them, which are deprecated and go in a later
 * release. Each item of any other list is written as listItem writes it.
 *
 * @param {*} value the value
 * @returns {*} the value as the JSON carries it
 */
const jsonValue = function (value) {
  if (Array.isArray(value) === false) {
    return value;
  }
  return value.map((item) => {
    if (isWeightedItem(item) === false) {
      return listItem(item);
    }
    const written = {
      rawweighting: typeof item.rawWeight === 'number'
        ? item.rawWeight
        : item.rawweighting,
      value: item.value
    };
    for (const name of ['weight', 'rawWeight']) {
      if (name in item) {
        written[name] = item[name];
      }
    }
    return written;
  });
};

/**
 * @typedef {import('./flowData')} FlowData
 */

// From this sequence number on, no JavaScript properties are listed, so that
// the JavaScript does not call back to the server without end.
const MaxJavaScriptSequence = 10;

// The HumanConfidence levels, in lower case.
const humanConfidenceLevels = ['high', 'medium', 'low'];

/**
 * Whether a Property is left out of the JSON the page receives. The page
 * only ever holds a sealed Human Confidence result, which its server
 * redeems, so derived.humanconfidence is written only where it is a sealed
 * result, being text that is not blank and not a level once trimmed. A
 * level, or a HumanConfidenceSource with a value, comes from the server
 * route, and the visitor could read or change it in the page.
 * HumanConfidenceSource with no value keeps its reason.
 *
 * @param {string} flowElement the element's data key
 * @param {string} property the Property's name
 * @param {*} value the value
 * @returns {boolean} true where the Property is left out
 */
const leftOutOfPage = function (flowElement, property, value) {
  if (flowElement.toLowerCase() !== 'derived') {
    return false;
  }
  const name = property.toLowerCase();
  if (name === 'humanconfidence') {
    const text = typeof value === 'string' ? value.trim() : '';
    return text === '' || humanConfidenceLevels.includes(text.toLowerCase());
  }
  return name === 'humanconfidencesource' &&
    value !== null && value !== undefined;
};

const elementBlacklist = [
  'jsonbundler', 'javascriptbuilder', 'set-headers', 'cloud', 'shareUsage'
];

/**
 * The JSONBundler aggregates all properties from FlowElements
 * into a JSON object
 * It is used for retrieving via an endpoint from the client
 * side via the JavaScriptBuilder and also used inside the
 * JavaScriptBuilder itself to pass properties to the client side.
 * Both this and the JavaScriptBuilder element are automatically
 * added to a pipeline unless specifically ommited in the PipelineBuilder
 */
class JSONBundlerElement extends FlowElement {
  constructor () {
    super(...arguments);

    this.dataKey = 'jsonbundler';
    this.evidenceKeyFilter = new BasicListEvidenceKeyFilter([]);
    this.properties = {
      json: {
        name: 'json',
        type: 'string',
        description: 'The raw JSON produced by this element.'
      }
    };
    this.propertyCache = null;
  }

  /**
   * The sequence number the Sequence Element produced, which is its Element
   * Data or, as a whole number a caller put in the evidence, query.sequence.
   * Text from a query string does not count.
   *
   * @param {FlowData} flowData the FlowData being processed
   * @returns {number} the sequence number
   * @throws {Error} when there is no sequence number, which a Sequence
   * Element placed before the JSON Builder gives
   */
  getSequence (flowData) {
    let sequence;
    try {
      sequence = flowData.get('sequence').get('sequence');
    } catch (e) {
      sequence = flowData.evidence.get('query.sequence');
    }
    if (!Number.isInteger(sequence)) {
      throw new Error('The JSON Builder needs a sequence number. Place a ' +
        'Sequence Element before the JSON Builder in the Pipeline.');
    }
    return sequence;
  }

  /**
   * The JSON Builder extracts all properties and serializes them into JSON
   *
   * @param {FlowData} flowData the FlowData being processed
   */
  processInternal (flowData) {
    // Fails, and sets no JSON, where no sequence number has been produced.
    const sequence = this.getSequence(flowData);

    // Get every property on every flowElement
    // Storing JavaScript properties in an extra section

    const output = {
      javascriptProperties: []
    };

    // This Pipeline's property cache

    let cache = pipelineCaches.get(flowData.pipeline);

    if (cache === undefined) {
      cache = {};
      pipelineCaches.set(flowData.pipeline, cache);
    }

    // Holds the first Pipeline's, as it always has.
    if (!this.propertyCache) {
      this.propertyCache = /** @type {{}} */ (cache);
    }

    for (const flowElement in flowData.pipeline.flowElements) {
      let blacklisted = false;
      elementBlacklist.forEach(name => {
        if (name === flowElement) {
          blacklisted = true;
        }
      });
      if (blacklisted) {
        continue;
      }

      // Create empty area for flowElement properties to go
      output[flowElement.toLowerCase()] = {};

      const flowElementObject = flowData.pipeline.flowElements[flowElement];

      const properties = flowElementObject.getProperties();

      if (cache[flowElement] === undefined ||
        cache[flowElement].properties !== properties) {
        const delayExecutionList = [];
        const delayedEvidenceProperties = {};

        // Loop over all properties and see if any have delay execution set to true

        for (const property in properties) {
          const propertyInfo = properties[property];

          if (propertyInfo.delayexecution) {
            delayExecutionList.push(property);
          }
        }

        // Loop over all properties again and see if any have evidenceproperties which
        // have delayedExecution set to true

        for (const property in properties) {
          const propertyInfo = properties[property];

          if (propertyInfo.evidenceproperties) {
            const delayedEvidencePropertiesList = propertyInfo.evidenceproperties.filter(function (evidenceProperty) {
              return delayExecutionList.indexOf(evidenceProperty) !== -1;
            });

            if (delayedEvidencePropertiesList.length) {
              delayedEvidenceProperties[property] = delayedEvidencePropertiesList.map(function (property) {
                return flowElement + '.' + property;
              });
            }
          }
        }

        cache[flowElement] = {
          properties,
          delayExecutionList,
          evidenceProperties: delayedEvidenceProperties
        };
      }

      const propertyCache = cache[flowElement];

      for (const property in properties) {
        // Get the value

        let value;
        let nullReason = 'Unknown';
        let found = true;

        try {
          const valueContainer = flowData.get(flowElement).get(property);

          // Check if value is of the aspect property value type

          if (Object.prototype.hasOwnProperty.call(valueContainer, 'hasValue')) {
            // Check if it has a value

            if (valueContainer.hasValue) {
              value = valueContainer.value;
            } else {
              value = null;
              nullReason = valueContainer.noValueMessage;
            }
          } else {
            // Standard value

            value = valueContainer;
          }

          // Each item of a weighted value gets rawweighting and value, and
          // each item of a list of Element Data, such as the hardware
          // profiles, is written as that Element Data's own Properties are.
          value = jsonValue(value);
        } catch (e) {
          // Catching missing property exceptions and other errors

          found = false;
        }

        // A property with a value whose execution is delayed is marked, so
        // the client does not run it straight away.

        if (found && value !== null && value !== undefined &&
          propertyCache.delayExecutionList.indexOf(property) !== -1) {
          output[flowElement.toLowerCase()][property.toLowerCase() + 'delayexecution'] = true;
        }

        // Check if property has any delayed execution evidence properties and set in JSON if yes

        if (propertyCache.evidenceProperties[property]) {
          output[flowElement.toLowerCase()][property.toLowerCase() + 'evidenceproperties'] = propertyCache.evidenceProperties[property];
        }

        if (!found || leftOutOfPage(flowElement, property, value)) {
          continue;
        }

        output[flowElement.toLowerCase()][property.toLowerCase()] = value;
        if (value == null) {
          output[flowElement.toLowerCase()][property.toLowerCase() + 'nullreason'] = nullReason;
        }

        // WKT is an object with the one member, value, under the Property's
        // name and wkt. The text under the name alone is deprecated.
        const wktName = property.toLowerCase() + 'wkt';
        if (value !== null && value !== undefined &&
          wktTypes.includes(typeOf(properties[property])) &&
          Object.keys(properties).every(
            (name) => name.toLowerCase() !== wktName)) {
          output[flowElement.toLowerCase()][wktName] =
            typeof value === 'string' ? { value } : value;
        }

        const propertyObject = properties[property];

        if (sequence < MaxJavaScriptSequence) {
          if (typeOf(propertyObject) === 'javascript') {
            if (value) {
              output.javascriptProperties.push(flowElement.toLowerCase() + '.' + property.toLowerCase());
            }
          }
        }
      }
    }

    const data = this.pooledElementData(() => new ElementDataDictionary({
      flowElement: this,
      contents: {}
    }));
    data.contents = { json: output };

    flowData.setElementData(data);
  }
}

// Reads another element's lazy properties only with getAsync, so a Cloud
// Request Engine before it need not wait for its response.
Object.defineProperty(JSONBundlerElement.prototype, 'readsLazyPropertiesAsync', {
  value: true
});

module.exports = JSONBundlerElement;
