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

const { MAXIMUM_LOGGED_CHARACTERS } = require('./constants');

// A character that does not print, being any control, format, or separator
// character but the space, a backslash, which starts the escape of one, and the
// quote mark, which ends an address in a message.
const ESCAPED = /[\p{C}\\']|(?! )\p{Z}/gu;

/**
 * Text from a request or a response as a log line carries it, on one line and
 * of a limited length. A quote mark, and a character that does not print, is
 * written as an escape, and a backslash as two, so an escape and the same
 * characters sent as text read apart. The text ends before the first character
 * whose written form would pass the limit, so an escape is never cut in two.
 *
 * @param {string} text The text.
 * @returns {string} The text to log.
 */
function loggable (text) {
  let logged = '';
  for (const character of String(text)) {
    const written = character.replace(ESCAPED, escapeCharacter);
    if (logged.length + written.length > MAXIMUM_LOGGED_CHARACTERS) {
      return logged + '...';
    }
    logged += written;
  }
  return logged;
}

/**
 * The escape of one character.
 *
 * @param {string} character The character.
 * @returns {string} The escape.
 */
function escapeCharacter (character) {
  if (character === '\\') {
    return '\\\\';
  }
  const hex = character.codePointAt(0).toString(16);
  if (hex.length <= 2) {
    return '\\x' + hex.padStart(2, '0');
  }
  return hex.length <= 4
    ? '\\u' + hex.padStart(4, '0')
    : '\\U' + hex.padStart(8, '0');
}

/**
 * A message with its numbered placeholders, {0}, {1} and so on, replaced by the
 * given values, as the other language packages format their log messages.
 *
 * @param {string} template The message template.
 * @param {...*} values The values to put in place of the placeholders.
 * @returns {string} The formatted message.
 */
function format (template, ...values) {
  return template.replace(/\{(\d+)\}/g, (match, index) => {
    const value = values[Number(index)];
    return value === undefined ? match : String(value);
  });
}

/**
 * A text as it is, for a log line written with no request to hand.
 *
 * @param {string} text The text.
 * @returns {string} The same text.
 */
function asItIs (text) {
  return text;
}

module.exports = {
  asItIs,
  format,
  loggable
};
