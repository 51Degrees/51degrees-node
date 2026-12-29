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

// Checks what every Flow Element must declare (conceptual-overview.md lines
// 73 to 80), which is the Evidence keys it accepts, the Properties it
// populates, and the string Data Key its Element Data is found under. Each
// package's own elementContract.test.js calls these for its elements.

const core = require('../../fiftyone.pipeline.core');

/**
 * The names of a package's exports that are Flow Elements.
 *
 * @param {object} exported what the package exports
 * @returns {Array<string>} the names, sorted
 */
const elementNames = (exported) => Object.keys(exported)
  .filter((name) => typeof exported[name] === 'function' &&
    exported[name].prototype instanceof core.FlowElement)
  .sort();

/**
 * Checks one element.
 *
 * @param {FlowElement} element the element
 * @param {object} expected what it must declare
 * @param {string} expected.dataKey its Data Key
 * @param {Array<string>} expected.accepts Evidence keys it accepts. None
 * says that it accepts no Evidence.
 * @param {Array<string>} expected.populates the names of its Properties, in
 * lower case
 */
const expectContract = (element, { dataKey, accepts, populates }) => {
  expect(element.dataKey).toBe(dataKey);

  const filter = element.evidenceKeyFilter;
  expect(filter).toBeInstanceOf(core.EvidenceKeyFilter);
  expect(accepts.filter((key) => !filter.filterEvidenceKey(key))).toEqual([]);
  for (const key of ['header.not-a-key', 'query.not-a-key']) {
    expect(filter.filterEvidenceKey(key)).toBeFalsy();
  }
  if (accepts.length === 0) {
    expect(filter.filterEvidenceKey('header.user-agent')).toBeFalsy();
  }

  const properties = element.getProperties();
  expect(Object.keys(properties).map((name) => name.toLowerCase()).sort())
    .toEqual(populates.slice().sort());
  for (const name of Object.keys(properties)) {
    expect(typeof properties[name].type).toBe('string');
  }
};

module.exports = { elementNames, expectContract };
