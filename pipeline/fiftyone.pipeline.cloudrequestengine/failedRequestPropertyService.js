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
const errorMessages = require('./errorMessages');

/**
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */

/**
 * The missing property service of the Element Data a cloud engine adds for
 * a request that failed. Whatever the engine's metadata lists, a Property is
 * missing because there was no response to read it from.
 */
class FailedRequestPropertyService extends engines.MissingPropertyService {
  /**
   * Throws the message for a cloud request that failed.
   *
   * @param {string} key the Property asked for
   * @param {FlowElement} flowElement the engine the data is from
   * @throws {Error} the message saying why the Property is missing
   */
  check (key, flowElement) {
    throw new Error(util.format(errorMessages.missingPropertyRequestFailed,
      key, flowElement === undefined ? 'Unknown' : flowElement.dataKey));
  }
}

module.exports = FailedRequestPropertyService;
