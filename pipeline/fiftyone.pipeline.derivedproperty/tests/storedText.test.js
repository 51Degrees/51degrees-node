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
 * Where a script reads a property as a boolean, the element reads the text
 * the source stored when the source can give it, so a stored Unknown is
 * never read as false.
 */

const core = require('fiftyone.pipeline.core');
const DerivedPropertyElementBuilder =
  require('../derivedPropertyElementBuilder');
const { SourceElement, pipelineOf, processed } = require('./helpers');

/**
 * Element data that answers the typed accessor as the on-premise device
 * detection engine does, true only for the stored text True, and gives
 * the stored text through getStoredValueAsString.
 */
class StoredTextData extends core.ElementDataDictionary {
  /**
   * The text stored for a property.
   *
   * @param {string} key the property name.
   * @returns {object|undefined} the stored text, or undefined where the
   *   property is not one this data holds.
   */
  getStoredValueAsString (key) {
    const stored = this._stored[key.toLowerCase()];
    return stored === undefined
      ? undefined
      : new core.AspectPropertyValue(null, stored);
  }
}

/**
 * A device element giving stored text for each value, with typed values
 * through get as the on-premise engine gives them.
 */
class DeviceElement extends core.FlowElement {
  /**
   * Holds the stored text of each value.
   *
   * @param {object} stored the stored text by property name.
   * @param {boolean} offersStored whether the data gives the stored text.
   */
  constructor (stored, offersStored = true) {
    super({ dataKey: 'device' });
    this.stored = stored;
    this.offersStored = offersStored;
    this.properties = {};
    for (const name of Object.keys(stored)) {
      this.properties[name] = { name, type: 'string' };
    }
  }

  /**
   * Writes the values.
   *
   * @param {object} flowData the flow data being processed.
   */
  processInternal (flowData) {
    const contents = {};
    const stored = {};
    for (const [name, text] of Object.entries(this.stored)) {
      stored[name.toLowerCase()] = text;
      contents[name] = new core.AspectPropertyValue(null, typed(text));
    }
    const DataClass = this.offersStored
      ? StoredTextData
      : core.ElementDataDictionary;
    const data = new DataClass({ flowElement: this, contents });
    data._stored = stored;
    flowData.setElementData(data);
  }
}

/**
 * The typed value the engine gives for stored text: a number for a
 * number, 0 for N/A as the typed number accessor gives it, and otherwise
 * a boolean true only for True, as the typed boolean accessor does.
 *
 * @param {string} text the stored text.
 * @returns {*} the typed value.
 */
function typed (text) {
  if (/^-?\d+$/.test(text)) return Number(text);
  if (text === 'N/A') return 0;
  return text === 'True';
}

/** A browser released this month, on a request from a person. */
const PERSON = {
  IsCrawler: 'False',
  HasWebDriver: 'False',
  IsHeadless: 'False',
  IsVisible: 'True',
  BrowserReleaseYear: '2026',
  BrowserReleaseAge: '1',
  BrowserPreviewYear: '0',
  BrowserPreviewAge: '0'
};

/**
 * Runs the built in HumanConfidence against the device values given.
 *
 * @param {object} device the stored text of each device property.
 * @param {boolean} [offersStored] whether the data gives the stored text.
 * @returns {Promise<object>} the HumanConfidence value.
 */
async function humanConfidence (device, offersStored = true) {
  const pipeline = pipelineOf([
    new DeviceElement(device, offersStored),
    new SourceElement('ip', {
      HumanProbability: 10,
      ConnectionType: 'Broadband'
    }),
    new DerivedPropertyElementBuilder()
      .addBuiltInScript('HumanConfidence')
      .build()
  ]);
  const flowData = await processed(pipeline);
  return flowData.get('derived').get('HumanConfidence');
}

test('a stored Unknown window has no value, not a band', async () => {
  const value = await humanConfidence({ ...PERSON, IsVisible: 'Unknown' });
  expect(value.hasValue).toBe(false);
  expect(value.noValueMessage).toContain('IsVisible');
  expect(value.noValueMessage).toContain('Unknown');
});

test('a stored Unknown web driver has no value, not a band', async () => {
  const value = await humanConfidence({ ...PERSON, HasWebDriver: 'Unknown' });
  expect(value.hasValue).toBe(false);
  expect(value.noValueMessage).toContain('HasWebDriver');
});

test('stored True and False read as booleans', async () => {
  const value = await humanConfidence(PERSON);
  expect(value.hasValue).toBe(true);
  expect(value.value).toBe('High');

  const hidden = await humanConfidence({ ...PERSON, IsVisible: 'False' });
  expect(hidden.hasValue).toBe(true);
  expect(hidden.value).toBe('Medium');
});

test('a number is read through the typed accessor', async () => {
  // A browser still in preview has no release date, stored as N/A, which
  // the typed accessor gives as 0 and the preview checks rely on. Read as
  // stored text, N/A could not be read as a number and there would be no
  // value.
  const value = await humanConfidence({
    ...PERSON,
    BrowserReleaseYear: 'N/A',
    BrowserReleaseAge: 'N/A',
    BrowserPreviewYear: '2026',
    BrowserPreviewAge: '1'
  });
  expect(value.hasValue).toBe(true);
  expect(value.value).toBe('High');
});

test('data with no stored text is read through the typed accessor',
  async () => {
    const value = await humanConfidence(
      { ...PERSON, IsVisible: 'Unknown' }, false);
    expect(value.hasValue).toBe(true);
    expect(value.value).toBe('Medium');
  });
