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

// Headers that are never passed on, in lower case. They are for this server
// only. Each is matched as the whole key or after a dot, as the usage sharing
// specification says.
const CREDENTIAL_HEADERS = ['header.authorization', 'header.proxy-authorization'];

/**
 * What the Cloud Request Engine and usage sharing pass on of a value. The
 * Authorization and Proxy-Authorization headers are left out, whatever the
 * settings. The Referer header goes up to its first question mark. Any other
 * value is given as it is. Keys are compared in any letter case.
 *
 * @param {string} key the evidence key
 * @param {*} value the evidence value
 * @returns {*} what is passed on, or undefined where nothing is
 */
function passedOnValue (key, value) {
  const lower = String(key).toLowerCase();
  if (CREDENTIAL_HEADERS.some((header) =>
    lower === header || lower.endsWith('.' + header))) {
    return undefined;
  }
  if (lower === 'header.referer') {
    // The value of a header that arrived twice can be a list.
    return String(value).split('?', 1)[0];
  }
  return value;
}

module.exports = passedOnValue;
