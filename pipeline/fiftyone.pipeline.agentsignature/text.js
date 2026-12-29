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
 * A header value without the white space around it, which RFC 9110 section
 * 5.6.3 defines as spaces and tabs. Any other character is part of the value.
 *
 * @param {string} value The header value.
 * @returns {string} The value with no space or tab at either end.
 */
function trimWhitespace (value) {
  const isWhitespace = (character) => character === ' ' || character === '\t';
  let start = 0;
  let end = value.length;
  while (start < end && isWhitespace(value[start])) {
    start++;
  }
  while (end > start && isWhitespace(value[end - 1])) {
    end--;
  }
  return value.slice(start, end);
}

/**
 * Text with the letters A to Z in lower case and every other character as it
 * is, so a character outside ASCII does not become one inside it.
 *
 * @param {string} text The text.
 * @returns {string} The text in lower case.
 */
function lowerCase (text) {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

module.exports = { trimWhitespace, lowerCase };
