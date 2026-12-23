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

const {
  SfToken,
  SfDecimal,
  SfParameter,
  SfItem,
  SfMember,
  SfDictionary,
  tryGetParameter,
  getStringParameter
} = require('./structuredField');

/**
 * A parser for the part of RFC 8941, Structured Field Values for HTTP, that
 * the three Web Bot Auth headers use. That is a dictionary whose members are
 * either a single item or an inner list of items, with parameters on both.
 *
 * The parser never throws for any input. A field it cannot read makes the
 * parse function answer with found false, which the element reports as the
 * Invalid status with the Malformed reason.
 *
 * Every parse function takes a state object holding the input string and the
 * current position, in place of the C reference's by-reference integer, and
 * moves the position forward as it reads.
 */

/**
 * Parse a field value as an RFC 8941 dictionary.
 *
 * @param {string} input The field value.
 * @returns {{ found: boolean, value: SfDictionary }} Whether the whole field
 * value was read and the dictionary parsed.
 */
function tryParseDictionary (input) {
  if (input === null || input === undefined) {
    return notFound();
  }

  const dictionary = new SfDictionary();
  const state = { input, position: 0 };
  skipSpaces(state);
  if (state.position >= input.length) {
    // An empty field value is an empty dictionary.
    return { found: true, value: dictionary };
  }

  while (state.position < input.length) {
    const key = tryParseKey(state);
    if (key.found === false) {
      return notFound();
    }

    let member;
    if (state.position < input.length && input[state.position] === '=') {
      state.position++;
      const parsed = tryParseMemberValue(state);
      if (parsed.found === false) {
        return notFound();
      }
      member = parsed.value;
    } else {
      // A member written without a value is the boolean true with whatever
      // parameters follow it.
      const start = state.position;
      const parameters = tryParseParameters(state);
      if (parameters.found === false) {
        return notFound();
      }
      const raw = input.substring(start, state.position);
      member = new SfMember({
        item: new SfItem(true, parameters.value, raw),
        raw
      });
    }

    dictionary.add(key.value, member);

    skipOptionalWhitespace(state);
    if (state.position >= input.length) {
      break;
    }
    if (input[state.position] !== ',') {
      return notFound();
    }
    state.position++;
    skipOptionalWhitespace(state);
    // RFC 8941 forbids a trailing comma.
    if (state.position >= input.length) {
      return notFound();
    }
  }

  return { found: true, value: dictionary };
}

/**
 * Parse a field value as a single RFC 8941 item. The bare quoted string form
 * of the 'Signature-Agent' header needs this.
 *
 * @param {string} input The field value.
 * @returns {{ found: boolean, value: SfItem }} Whether the whole field value
 * was read and the item parsed.
 */
function tryParseItem (input) {
  if (input === null || input === undefined) {
    return notFound();
  }
  const state = { input, position: 0 };
  skipSpaces(state);
  const item = tryParseItemAt(state);
  if (item.found === false) {
    return notFound();
  }
  skipSpaces(state);
  if (state.position !== input.length) {
    return notFound();
  }
  return item;
}

/**
 * Parse one dictionary member value, an inner list with its parameters or a
 * single item.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseMemberValue (state) {
  const input = state.input;
  const start = state.position;
  if (state.position < input.length && input[state.position] === '(') {
    const inner = tryParseInnerList(state);
    if (inner.found === false) {
      return notFound();
    }
    const parameters = tryParseParameters(state);
    if (parameters.found === false) {
      return notFound();
    }
    return {
      found: true,
      value: new SfMember({
        innerList: inner.value,
        parameters: parameters.value,
        raw: input.substring(start, state.position)
      })
    };
  }

  const item = tryParseItemAt(state);
  if (item.found === false) {
    return notFound();
  }
  return {
    found: true,
    value: new SfMember({
      item: item.value,
      raw: input.substring(start, state.position)
    })
  };
}

/**
 * Parse an inner list, the parenthesised items, with the opening bracket at
 * the position.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseInnerList (state) {
  const input = state.input;
  if (state.position >= input.length || input[state.position] !== '(') {
    return notFound();
  }
  state.position++;
  const list = [];
  while (true) {
    skipSpaces(state);
    if (state.position >= input.length) {
      // The closing bracket is missing.
      return notFound();
    }
    if (input[state.position] === ')') {
      state.position++;
      return { found: true, value: list };
    }
    const item = tryParseItemAt(state);
    if (item.found === false) {
      return notFound();
    }
    list.push(item.value);
    if (state.position < input.length &&
      input[state.position] !== ' ' &&
      input[state.position] !== ')') {
      return notFound();
    }
  }
}

/**
 * Parse one item at the position, its bare value with the parameters that
 * follow.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseItemAt (state) {
  const start = state.position;
  const value = tryParseBareItem(state);
  if (value.found === false) {
    return notFound();
  }
  const parameters = tryParseParameters(state);
  if (parameters.found === false) {
    return notFound();
  }
  return {
    found: true,
    value: new SfItem(
      value.value,
      parameters.value,
      state.input.substring(start, state.position))
  };
}

/**
 * Parse the parameters that follow an item or member, a repeated key keeping
 * the last value.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseParameters (state) {
  const input = state.input;
  const list = [];
  while (state.position < input.length && input[state.position] === ';') {
    state.position++;
    skipSpaces(state);
    const name = tryParseKey(state);
    if (name.found === false) {
      return notFound();
    }
    let value = true;
    if (state.position < input.length && input[state.position] === '=') {
      state.position++;
      const parsed = tryParseBareItem(state);
      if (parsed.found === false) {
        return notFound();
      }
      value = parsed.value;
    }
    // RFC 8941 section 4.2.3.2 step 7 says a repeated parameter key
    // overwrites the value already read and keeps its original position, so
    // the last one written wins. Adding both would leave this element
    // reading a different tag, expiry or agent from every other verifier,
    // because callers take the first match.
    let existing = -1;
    for (let i = 0; i < list.length; i++) {
      if (list[i].name === name.value) {
        existing = i;
        break;
      }
    }
    if (existing >= 0) {
      list[existing] = new SfParameter(name.value, value);
    } else {
      list.push(new SfParameter(name.value, value));
    }
  }
  return { found: true, value: list };
}

/**
 * Parse a key, as a parameter name or a dictionary member key.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseKey (state) {
  const input = state.input;
  if (state.position >= input.length) {
    return notFound();
  }
  const first = input[state.position];
  if (isLowerAlpha(first) === false && first !== '*') {
    return notFound();
  }
  const start = state.position;
  state.position++;
  while (state.position < input.length) {
    const current = input[state.position];
    if (isLowerAlpha(current) ||
      isDigit(current) ||
      current === '_' ||
      current === '-' ||
      current === '.' ||
      current === '*') {
      state.position++;
    } else {
      break;
    }
  }
  return { found: true, value: input.substring(start, state.position) };
}

/**
 * Parse one bare value, dispatching on the character at the position.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseBareItem (state) {
  const input = state.input;
  if (state.position >= input.length) {
    return notFound();
  }
  const current = input[state.position];
  if (current === '"') {
    return tryParseString(state);
  }
  if (current === ':') {
    return tryParseByteSequence(state);
  }
  if (current === '?') {
    return tryParseBoolean(state);
  }
  if (current === '-' || isDigit(current)) {
    return tryParseNumber(state);
  }
  if (isAlpha(current) || current === '*') {
    return tryParseToken(state);
  }
  return notFound();
}

/**
 * Parse a quoted string, with the opening quote at the position.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseString (state) {
  const input = state.input;
  // Skip the opening quote.
  state.position++;
  let builder = '';
  while (state.position < input.length) {
    const current = input[state.position];
    state.position++;
    if (current === '\\') {
      if (state.position >= input.length) {
        return notFound();
      }
      const escaped = input[state.position];
      state.position++;
      if (escaped !== '"' && escaped !== '\\') {
        return notFound();
      }
      builder += escaped;
    } else if (current === '"') {
      return { found: true, value: builder };
    } else {
      const code = current.charCodeAt(0);
      if (code < 0x20 || code >= 0x7f) {
        return notFound();
      }
      builder += current;
    }
  }
  // The closing quote is missing.
  return notFound();
}

/**
 * Parse a byte sequence, the base64 between two colons, with the opening colon
 * at the position.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseByteSequence (state) {
  const input = state.input;
  // Skip the opening colon.
  state.position++;
  const start = state.position;
  while (state.position < input.length && input[state.position] !== ':') {
    // RFC 8941 section 4.2.7 allows only the base64 alphabet between the two
    // colons. The check matters because a decoder that quietly ignores
    // characters outside the alphabet would read a byte sequence written
    // with a space inside it as a value rather than reporting it unreadable.
    if (isBase64Character(input[state.position]) === false) {
      return notFound();
    }
    state.position++;
  }
  if (state.position >= input.length) {
    // The closing colon is missing.
    return notFound();
  }
  let encoded = input.substring(start, state.position);
  // Skip the closing colon.
  state.position++;
  // RFC 8941 section 4.2.7 step 7 says to add the padding back if it is
  // needed, and the note says a parser should not fail when the '=' padding
  // is absent. A length that leaves one character over cannot be base64 at
  // all, so that is still refused.
  switch (encoded.length % 4) {
    case 1:
      return notFound();
    case 2:
      encoded += '==';
      break;
    case 3:
      encoded += '=';
      break;
    default:
      break;
  }
  const decoded = decodeBase64(encoded);
  if (decoded === null) {
    return notFound();
  }
  return { found: true, value: decoded };
}

/**
 * Parse a boolean, with the question mark at the position.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseBoolean (state) {
  const input = state.input;
  // Skip the question mark.
  state.position++;
  if (state.position >= input.length) {
    return notFound();
  }
  const current = input[state.position];
  let value;
  if (current === '0') {
    value = false;
  } else if (current === '1') {
    value = true;
  } else {
    return notFound();
  }
  state.position++;
  return { found: true, value };
}

/**
 * Parse a number, returning an SfDecimal where it carries a fraction and a
 * plain number otherwise.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseNumber (state) {
  const input = state.input;
  const start = state.position;
  if (input[state.position] === '-') {
    state.position++;
  }
  if (state.position >= input.length || isDigit(input[state.position]) === false) {
    // A number needs at least one digit, so a lone minus sign is not a
    // number.
    return notFound();
  }
  // RFC 8941 section 4.2.4 puts limits on how long a number may be, and a
  // number over the limit is not a number that has been rounded, it is a
  // field that cannot be read. Without these checks a value too large for
  // the standard would be accepted and reported as though the agent had sent
  // something valid.
  let integerDigits = 0;
  let fractionDigits = 0;
  let isDecimal = false;
  let length = 0;
  while (state.position < input.length) {
    const current = input[state.position];
    if (isDigit(current)) {
      if (isDecimal) {
        fractionDigits++;
      } else {
        integerDigits++;
      }
      length++;
      state.position++;
    } else if (current === '.' && isDecimal === false) {
      // The part before the decimal point holds at most twelve digits.
      if (integerDigits > 12) {
        return notFound();
      }
      isDecimal = true;
      length++;
      state.position++;
    } else {
      break;
    }
    // A whole number holds at most fifteen digits, and a fractional number
    // at most sixteen characters counting the decimal point itself.
    if (length > (isDecimal ? 16 : 15)) {
      return notFound();
    }
  }
  if (isDecimal && (fractionDigits < 1 || fractionDigits > 3)) {
    // A fractional number has between one and three digits after the
    // decimal point.
    return notFound();
  }
  const text = input.substring(start, state.position);
  const number = Number(text);
  if (Number.isNaN(number)) {
    return notFound();
  }
  // A decimal keeps its own type so it serialises back with its fraction,
  // even where the fraction is zero, as 1.0 does. A whole number stays a
  // plain number.
  return { found: true, value: isDecimal ? new SfDecimal(number) : number };
}

/**
 * Parse a token, with the first token character at the position.
 *
 * @param {object} state The parse state, with `input` and `position`.
 * @returns {object} The parse result, with `found` and `value`.
 */
function tryParseToken (state) {
  const input = state.input;
  const start = state.position;
  state.position++;
  while (state.position < input.length &&
    isTokenCharacter(input[state.position])) {
    state.position++;
  }
  return {
    found: true,
    value: new SfToken(input.substring(start, state.position))
  };
}

/**
 * Whether the character may appear in a token.
 *
 * @param {string} value The character to test.
 * @returns {boolean} True where the character may appear in a token.
 */
function isTokenCharacter (value) {
  if (isAlpha(value) || isDigit(value)) {
    return true;
  }
  switch (value) {
    case '!':
    case '#':
    case '$':
    case '%':
    case '&':
    case '\'':
    case '*':
    case '+':
    case '-':
    case '.':
    case '^':
    case '_':
    case '`':
    case '|':
    case '~':
    case ':':
    case '/':
      return true;
    default:
      return false;
  }
}

/**
 * Advance the position past any spaces.
 *
 * @param {object} state The parse state, with `input` and `position`.
 */
function skipSpaces (state) {
  while (state.position < state.input.length &&
    state.input[state.position] === ' ') {
    state.position++;
  }
}

/**
 * Advance the position past any spaces and tabs.
 *
 * @param {object} state The parse state, with `input` and `position`.
 */
function skipOptionalWhitespace (state) {
  while (state.position < state.input.length &&
    (state.input[state.position] === ' ' ||
      state.input[state.position] === '\t')) {
    state.position++;
  }
}

/**
 * Whether the character is in the base64 alphabet, including the padding.
 *
 * @param {string} value The character to test.
 * @returns {boolean} True where the character is in the base64 alphabet.
 */
function isBase64Character (value) {
  return isAlpha(value) ||
    isDigit(value) ||
    value === '+' ||
    value === '/' ||
    value === '=';
}

/**
 * Whether the character is a lower-case letter.
 *
 * @param {string} value The character to test.
 * @returns {boolean} True where the character is a lower-case letter.
 */
function isLowerAlpha (value) {
  return value >= 'a' && value <= 'z';
}

/**
 * Whether the character is a letter.
 *
 * @param {string} value The character to test.
 * @returns {boolean} True where the character is a letter.
 */
function isAlpha (value) {
  return (value >= 'a' && value <= 'z') || (value >= 'A' && value <= 'Z');
}

/**
 * Whether the character is a digit.
 *
 * @param {string} value The character to test.
 * @returns {boolean} True where the character is a digit.
 */
function isDigit (value) {
  return value >= '0' && value <= '9';
}

/**
 * Decode a padded base64 string, having already checked every character is
 * in the base64 alphabet. Node's Buffer.from with 'base64' does not fail on
 * bad input, so the decoded bytes are re-encoded and compared with what was
 * read to confirm the string was genuine base64.
 *
 * @param {string} encoded The padded base64 string.
 * @returns {Buffer|null} The bytes, or null when the string is not base64.
 */
function decodeBase64 (encoded) {
  const decoded = Buffer.from(encoded, 'base64');
  if (decoded.toString('base64') !== encoded) {
    return null;
  }
  return decoded;
}

/**
 * A result meaning nothing was parsed.
 *
 * @returns {object} A result with `found` false and `value` null.
 */
function notFound () {
  return { found: false, value: null };
}

module.exports = {
  tryParseDictionary,
  tryParseItem,
  tryGetParameter,
  getStringParameter
};
