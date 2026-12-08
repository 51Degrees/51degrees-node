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

const path = require('path');
const {
  enterpriseDataFileName, getDataFilePath
} = require(path.join(__dirname, '/../../../tests/testHelper'));

const example = require(path.join(__dirname, '/gettingStarted.js'));

/**
 * Read a weighted list from element data, returning an empty array when the
 * property is absent or has no value.
 *
 * @param {object} data the element data
 * @param {string} key the property key
 * @returns {Array} the weighted value array
 */
const readWeighted = (data, key) => {
  try {
    const value = data.get(key);
    return value && value.hasValue ? value.value : [];
  } catch (e) {
    return [];
  }
};

/**
 * Assert that one dimension's "All" lists are produced with the most probable
 * country first.
 *
 * @param {object} flowData the processed flow data
 * @param {Array<string>} codes the ordered "All" codes list
 * @param {Array<string>} names the ordered "All" names list
 * @param {string} codesProperty the IP engine weighted codes property name
 */
const assertOrdered = (flowData, codes, names, codesProperty) => {
  // Codes and names are index-aligned and complete.
  expect(codes.length).toBe(names.length);
  expect(codes.length).toBeGreaterThan(200);

  // The weighted countries lead the list, ordered by descending weight.
  const weighted = readWeighted(flowData.get('ip'), codesProperty);
  const codeSet = new Set(codes);
  const validWeighted = weighted.filter((item) => codeSet.has(item.value));
  // The Enterprise data file gives weighted countries for the address, so
  // there is an order to check.
  expect(validWeighted.length).toBeGreaterThan(0);
  const prefix = codes.slice(0, validWeighted.length);
  expect(new Set(prefix)).toEqual(new Set(validWeighted.map((w) => w.value)));

  const weightByCode = {};
  weighted.forEach((item) => { weightByCode[item.value] = item.rawWeight; });
  for (let i = 1; i < prefix.length; i++) {
    expect(weightByCode[prefix[i - 1]])
      .toBeGreaterThanOrEqual(weightByCode[prefix[i]]);
  }
};

// Ordering the countries needs the country codes, which only the Enterprise
// data file has, so the test reads that file by its own name. Where it cannot
// be found the test is skipped, and says so. The tests of the examples
// without settings check what the example writes with a free data file.
let enterpriseDataFile;
try {
  enterpriseDataFile = getDataFilePath(enterpriseDataFileName);
} catch (e) {
  console.log(`Skipping the country translation test, as no ${
    enterpriseDataFileName} was found.`);
}

describe('Examples', () => {
  const testFunc = enterpriseDataFile ? test : test.skip;
  testFunc('onpremise country translation console - most probable first',
    async () => {
      const result = await example.run(enterpriseDataFile, { write: () => {} });

      // The Enterprise data file has the country codes, so the example must
      // order the countries rather than stop.
      expect(result).toBeDefined();

      assertOrdered(result.flowData, result.geographicalCodes,
        result.geographicalNames, 'countrycodesgeographical');
      assertOrdered(result.flowData, result.populationCodes,
        result.populationNames, 'countrycodespopulation');
    });
});
