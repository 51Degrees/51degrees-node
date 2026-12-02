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

// The on-premise data gives the text the data file stores for a property,
// so that a reader can tell a stored Unknown from False, which the typed
// boolean accessor cannot.

const SwigData = require('../swigData');

/**
 * A value as the native results give it.
 *
 * @param {*} value the value, or undefined for no value.
 * @param {string} [message] the reason there is no value.
 * @returns {object} the value.
 */
function nativeValue (value, message = '') {
  return {
    hasValue: () => value !== undefined,
    getValue: () => value,
    getNoValueMessage: () => message
  };
}

/**
 * On-premise data over results that store the text given for each
 * property, and answer the typed boolean accessor as the engine does,
 * true only for the stored text True.
 *
 * @param {object} stored the stored text by the property's own name, or
 *   undefined for a property with no value.
 * @returns {SwigData} the data.
 */
function dataStoring (stored) {
  const properties = {
    isvisible: { name: 'IsVisible', type: 'bool' },
    haswebdriver: { name: 'HasWebDriver', type: 'bool' },
    hardwarename: { name: 'HardwareName', type: 'string[]' },
    drift: { name: 'Drift', type: 'int' }
  };
  const propertyKeys = Object.create(null);
  for (const key of Object.keys(properties)) propertyKeys[key] = key;
  const swigResults = {
    getValueAsString: name => name in stored
      ? nativeValue(stored[name])
      : nativeValue(undefined, `No value for ${name}`),
    getValueAsBool: name => nativeValue(stored[name] === 'True')
  };
  return new SwigData({
    flowElement: { dataKey: 'device', properties, propertyKeys },
    swigResults
  });
}

test('the stored text of a boolean property is given as stored', () => {
  const data = dataStoring({ IsVisible: 'Unknown', HasWebDriver: 'False' });

  expect(data.get('isvisible').value).toBe(false);
  expect(data.getStoredValueAsString('isvisible').value).toBe('Unknown');
  expect(data.getStoredValueAsString('IsVisible').value).toBe('Unknown');
  expect(data.getStoredValueAsString('HASWEBDRIVER').value).toBe('False');
});

test('a property with no value gives its reason', () => {
  const value = dataStoring({}).getStoredValueAsString('isvisible');

  expect(value.hasValue).toBe(false);
  expect(value.noValueMessage).toBe('No value for IsVisible');
});

test('a key with no stored text gives undefined', () => {
  const data = dataStoring({ HardwareName: 'x', Drift: '1' });

  expect(data.getStoredValueAsString('nothing')).toBeUndefined();
  expect(data.getStoredValueAsString('hardwarename')).toBeUndefined();
  expect(data.getStoredValueAsString('drift')).toBeUndefined();
});
