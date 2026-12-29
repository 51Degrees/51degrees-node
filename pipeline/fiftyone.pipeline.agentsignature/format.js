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

// The shortest text of a query that a reason is searched for. A shorter one is
// found in reasons that don't give the address.
const SHORTEST_TEXT = 4;

/**
 * The address of a registry, or of a card one lists, as the log gives it,
 * without its query, its fragment, and any user information. One that has an
 * "@" and is not an HTTP or HTTPS address is given as its scheme alone. It
 * still has to be made loggable.
 *
 * @param {*} address What was given as the address.
 * @returns {string} The address without them.
 */
function configuredAddress (address) {
  const text = String(address);
  if (!text.includes('@')) {
    return text.split(/[?#]/, 1)[0];
  }
  try {
    const { protocol, host, pathname } = new URL(text);
    if (protocol === 'https:' || protocol === 'http:') {
      return `${protocol}//${host}${pathname}`;
    }
  } catch (error) {
    // It is not an address, so nothing tells the parts of it apart.
  }
  const [scheme] = /^[a-z][a-z0-9+.-]*:\/\//i.exec(text) || [''];
  return scheme + '...';
}

/**
 * The text of a client's error for a registry, or a card one lists, as the log
 * gives it. The address is given without its query and fragment there too, and
 * a text with them in any other form is replaced. It still has to be made
 * loggable.
 *
 * @param {string} reason The text of the error.
 * @param {string} address The address that was asked for.
 * @returns {string} The text without them.
 */
function configuredReason (reason, address) {
  const start = configuredAddress(address);
  const shown = String(reason).split(address).join(start);
  const texts = [shown, decoded(shown)].map((text) => text.toLowerCase());
  const parts = String(address).split(/[?#]/).slice(1);
  const pairs = parts.flatMap((part) => part.split('&'));
  const holds = [...parts, ...pairs, ...pairs.map(valueOf)]
    .filter((text) => text.length >= SHORTEST_TEXT)
    .flatMap((text) => [text, decoded(text)])
    .some((text) => texts.some((held) => held.includes(text.toLowerCase())));
  // A client may give only the start of a long address.
  const cut = ['?', '#'].some((mark) => shown.includes(start + mark));
  return holds || cut ? 'the fetch did not complete' : shown;
}

/**
 * The value of a name and value pair of a query, or its name where the value is
 * too short to search for.
 *
 * @param {string} pair The pair.
 * @returns {string} The value or the name.
 */
function valueOf (pair) {
  const [name, ...value] = pair.split('=');
  return value.join('=').length < SHORTEST_TEXT ? name : value.join('=');
}

/**
 * Text with its percent-encoded characters decoded, except any that can't be.
 *
 * @param {string} text The text.
 * @returns {string} The text decoded.
 */
function decoded (text) {
  return text.replace(/\+/g, ' ').replace(/(?:%[0-9a-f]{2})+/gi, (encoded) => {
    try {
      return decodeURIComponent(encoded);
    } catch (error) {
      return encoded;
    }
  });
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
  loggable,
  configuredAddress,
  configuredReason
};
