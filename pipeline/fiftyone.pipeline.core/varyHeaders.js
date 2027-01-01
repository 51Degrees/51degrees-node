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

/**
 * @typedef {import('./pipeline')} Pipeline
 */

const allFlowElements = require('./allFlowElements');

const HEADER = 'header.';

/**
 * The HTTP headers the Pipeline's elements read evidence from, for the Vary
 * header, whether or not a request has them. An element names the ones in
 * its filter's list, and those its filter gives as unlistedVary, which is the
 * only way for a filter without a list to name any.
 *
 * @param {Pipeline} pipeline the Pipeline whose elements are asked
 * @returns {string[]} the header names in lower case, sorted, each once
 */
const varyHeaders = function (pipeline) {
  const names = new Set();
  for (const element of allFlowElements(pipeline)) {
    const { list, unlistedVary } = element.evidenceKeyFilter || {};
    for (const key of [list, unlistedVary].filter(Array.isArray).flat()) {
      const lower = String(key).toLowerCase();
      if (lower.startsWith(HEADER) && lower.length > HEADER.length) {
        names.add(lower.substring(HEADER.length));
      }
    }
  }
  return [...names].sort();
};

module.exports = varyHeaders;
