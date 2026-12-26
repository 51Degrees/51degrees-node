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

const { SfToken, SfDecimal } = require('./structuredField');

/**
 * Writes the structures the parser produces back out in the one form RFC
 * 8941 section 4.1 allows, which the standard calls strict serialisation.
 * RFC 9421 has a verifier rebuild the signature base from this form rather
 * than from the text as the signer happened to write it, so that a signer
 * whose spelling differs in some legal detail, such as a space after a
 * parameter semicolon, still verifies.
 *
 * The inputs come from the parser, which only produces values RFC 8941 can
 * serialise, so the functions here return text rather than reporting
 * failure. A value outside what the standard can carry, which only a caller
 * other than the parser could supply, throws.
 */

/**
 * Serialise one dictionary member value with its parameters, leaving the key
 * out, as RFC 9421 section 2.1.2 puts on the signature base line of a
 * component covered with the 'key' parameter. A member written without a
 * value serialises as '?1' here even though the dictionary form writes it as
 * the bare key.
 *
 * @param {import('./structuredField').SfMember} member The member.
 * @returns {string} The member value as text.
 */
function serializeMember (member) {
  const parts = [];
  appendMember(parts, member);
  return parts.join('');
}

/**
 * Serialise one item with its parameters, as RFC 8941 section 4.1.3
 * describes. RFC 9421 section 2.5 writes each covered component identifier in
 * this form.
 *
 * @param {import('./structuredField').SfItem} item The item.
 * @returns {string} The item as text.
 */
function serializeItem (item) {
  const parts = [];
  appendItem(parts, item);
  return parts.join('');
}

/**
 * Serialise one dictionary member, whether a single item or an inner list.
 *
 * @param {Array} parts The text parts to append to.
 * @param {object} member The member to serialise.
 */
function appendMember (parts, member) {
  if (member.isInnerList) {
    appendInnerList(parts, member.innerList, member.parameters);
  } else {
    appendItem(parts, member.item);
  }
}

/**
 * Serialise one item's bare value followed by its parameters.
 *
 * @param {Array} parts The text parts to append to.
 * @param {object} item The item to serialise.
 */
function appendItem (parts, item) {
  appendBareValue(parts, item.value);
  appendParameters(parts, item.parameters);
}

/**
 * Serialise an inner list, as RFC 8941 section 4.1.1.1 describes, being the
 * items separated by single spaces inside parentheses, followed by the
 * parameters of the list itself.
 *
 * @param {Array} parts The text parts to append to.
 * @param {Array} items The items of the inner list.
 * @param {Array} parameters The parameters of the inner list.
 */
function appendInnerList (parts, items, parameters) {
  parts.push('(');
  for (let i = 0; i < items.length; i++) {
    if (i > 0) {
      parts.push(' ');
    }
    appendItem(parts, items[i]);
  }
  parts.push(')');
  appendParameters(parts, parameters);
}

/**
 * Serialise parameters, as RFC 8941 section 4.1.1.2 describes. There are no
 * spaces, and a parameter whose value is the boolean true is written as its
 * key alone.
 *
 * @param {Array} parts The text parts to append to.
 * @param {Array} parameters The parameters to serialise, or null for none.
 */
function appendParameters (parts, parameters) {
  if (parameters === null || parameters === undefined) {
    return;
  }
  for (const parameter of parameters) {
    parts.push(';');
    parts.push(parameter.name);
    if (parameter.value === true) {
      continue;
    }
    parts.push('=');
    appendBareValue(parts, parameter.value);
  }
}

/**
 * Serialise one bare value by its type, throwing where the type cannot be
 * carried by a structured field.
 *
 * @param {Array} parts The text parts to append to.
 * @param {*} value The bare value to serialise.
 */
function appendBareValue (parts, value) {
  if (typeof value === 'string') {
    appendString(parts, value);
  } else if (value instanceof SfToken) {
    // The parser only builds a token from characters the token grammar
    // allows, so the characters go out as they came in, which is what RFC
    // 8941 section 4.1.7 asks for.
    parts.push(value.value);
  } else if (typeof value === 'boolean') {
    // RFC 8941 section 4.1.9.
    parts.push(value ? '?1' : '?0');
  } else if (typeof value === 'number') {
    // The parser reads a whole number as a plain number and a decimal as an
    // SfDecimal, so a plain number here is always an integer.
    appendInteger(parts, value);
  } else if (value instanceof SfDecimal) {
    appendDecimal(parts, value.value);
  } else if (Buffer.isBuffer(value)) {
    // RFC 8941 section 4.1.8 requires standard base64 with the '=' padding
    // kept, which Buffer's base64 encoding writes.
    parts.push(':');
    parts.push(value.toString('base64'));
    parts.push(':');
  } else {
    throw new Error('A structured field cannot carry a value of type \'' +
      (value === null ? 'null' : typeof value) + '\'.');
  }
}

/**
 * Serialise an integer, as RFC 8941 section 4.1.4 describes. The range check
 * matters because a JavaScript number can hold values a structured field
 * cannot, although the parser never reads a number that large.
 *
 * @param {Array} parts The text parts to append to.
 * @param {number} value The integer value.
 */
function appendInteger (parts, value) {
  if (value < -999999999999999 || value > 999999999999999) {
    throw new Error('A structured field integer holds at most fifteen ' +
      'digits.');
  }
  parts.push(String(value));
}

/**
 * Serialise a decimal, as RFC 8941 section 4.1.5 describes. The value is
 * rounded to three places, taking the even digit when the value sits exactly
 * half way, and the fraction is written without trailing zeros but never
 * empty, so 1.200 becomes '1.2' and 1.000 becomes '1.0'.
 *
 * @param {Array} parts The text parts to append to.
 * @param {number} value The decimal value.
 */
function appendDecimal (parts, value) {
  const rounded = roundHalfToEven(value, 3);
  const integerPart = Math.abs(Math.trunc(rounded));
  if (integerPart > 999999999999) {
    // The rounding is done first on purpose. RFC 8941 puts the digit check
    // after the rounding, because rounding can carry into a thirteenth
    // digit.
    throw new Error('A structured field decimal holds at most twelve ' +
      'digits before the decimal point.');
  }
  // Write at least one fraction digit and drop trailing zeros beyond it, so
  // 1.250 becomes '1.25', 1.200 becomes '1.2' and 1.000 becomes '1.0'.
  let text = rounded.toFixed(3).replace(/0+$/, '');
  if (text.endsWith('.')) {
    text += '0';
  }
  parts.push(text);
}

/**
 * Round to the given number of decimal places, taking the even digit when
 * the value sits exactly half way, as RFC 8941 section 4.1.5 requires.
 *
 * @param {number} value The value.
 * @param {number} places The number of decimal places.
 * @returns {number} The rounded value.
 */
function roundHalfToEven (value, places) {
  const factor = Math.pow(10, places);
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  let result;
  if (diff > 0.5) {
    result = floor + 1;
  } else if (diff < 0.5) {
    result = floor;
  } else {
    result = (floor % 2 === 0) ? floor : floor + 1;
  }
  return result / factor;
}

/**
 * Serialise a string, as RFC 8941 section 4.1.6 describes. Only the
 * backslash and the double quote are escaped, and a character outside the
 * printable ASCII range cannot be carried at all, although the parser never
 * reads one.
 *
 * @param {Array} parts The text parts to append to.
 * @param {string} value The string value.
 */
function appendString (parts, value) {
  parts.push('"');
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 0x20 || code >= 0x7f) {
      throw new Error('A structured field string carries printable ASCII ' +
        'only.');
    }
    if (character === '"' || character === '\\') {
      parts.push('\\');
    }
    parts.push(character);
  }
  parts.push('"');
}

module.exports = {
  serializeMember,
  serializeItem
};
