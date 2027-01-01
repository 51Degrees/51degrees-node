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

// How many levels of objects and arrays a document may have, the outermost one
// included.
const MAX_JSON_DEPTH = 64;

/**
 * Read a JSON document that was fetched, or null where it is not JSON or is
 * nested more than 64 levels deep.
 *
 * @param {string} text The document's text.
 * @returns {*} The value the document holds, or null where it cannot be read.
 */
function parseJson (text) {
  if (isNestedTooDeep(text)) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

/**
 * Whether the text opens more objects and arrays inside one another than may
 * be read. The text is walked once with no recursion, passing over strings,
 * so a document of any depth is measured before it is parsed.
 *
 * @param {string} text The document's text.
 * @returns {boolean} Whether the document is nested too deep.
 */
function isNestedTooDeep (text) {
  let depth = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (inString) {
      if (character === '\\') {
        // The character after a backslash never ends the string.
        i++;
      } else if (character === '"') {
        inString = false;
      }
    } else if (character === '"') {
      inString = true;
    } else if (character === '{' || character === '[') {
      depth++;
      if (depth > MAX_JSON_DEPTH) {
        return true;
      }
    } else if (character === '}' || character === ']') {
      depth--;
    }
  }
  return false;
}

module.exports = {
  parseJson
};
