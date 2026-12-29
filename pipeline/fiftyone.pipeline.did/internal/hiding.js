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

// Writes a marker for a License Key, or for another value given, in a text,
// however the text writes it. See
// https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md
// The cloud request engine and the 51Did package each hold a copy of this
// file, as neither depends on the other. Keep the two the same.

/**
 * The values to look for, in lower case.
 *
 * @typedef {object} Wanted
 * @property {string[]} keys the License Keys
 * @property {string[]} others the other values, such as a sealed result and
 * its transaction
 * @property {boolean} parameters whether the value of every License Key
 * parameter in the text is a License Key as well
 */

/**
 * A text in lower case, as written or with its escapes decoded.
 *
 * @typedef {object} Reading
 * @property {string} text the text
 * @property {Reading} [from] the reading this one was decoded from, or
 * undefined for the text as written
 * @property {number} [start] where the text as written starts in the whole text
 * @property {Int32Array} [decoded] where each decoded escape ends in this
 * reading, in order
 * @property {Int32Array} [written] where each ends in the one it is from
 */

const jsonEscapes = /\\(?:u[0-9a-f]{4}|["\\/bfnrt])/g;
const jsonLetters = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };

// The percent-encoded characters of UTF-8, one to four bytes each. Bytes
// that are no character are not matched.
const percentPattern = [
  '%[0-7]h',
  '%(?:c[2-9a-f]|dh)%[89ab]h',
  '%(?:e0%[ab]h|ed%[89]h|e[1-9a-cef]%[89ab]h)%[89ab]h',
  '%(?:f0%[9ab]h|f4%8h|f[1-3]%[89ab]h)%[89ab]h%[89ab]h'
].join('|').replace(/h/g, '[0-9a-f]');
const percentEscapes = new RegExp(percentPattern, 'g');
const formEscapes = new RegExp('\\+|' + percentPattern, 'g');

// A License Key parameter in a URL or a message, up to the end of its value,
// and the punctuation after a value that is no part of it. These are the
// parameters fiftyone.pipeline.core masks. A value that is [hidden] or (hidden)
// with nothing after it but closing punctuation was left out before, so it
// stays.
const keyParameters = new RegExp('(licen[sc]e(?:key)?s?=)' +
  '(?!(?:\\[hidden\\]|\\(hidden\\))[.,;:)!?\\]}>]*(?:[&#\\s\'"]|$))' +
  '([^&#\\s\'"]+)', 'gi');
const trailingPunctuation = '.,;:)!?';
const closingPunctuation = trailingPunctuation + ']}>';

// A parameter's name at the end of a text, and the rest of its value at the
// start of the text after it.
const endsInParameter = /licen[sc]e(?:key)?s?=$/i;
const restOfValue = /^[^&#\s'"]+/;

// What marks a character of a License Key's place, and of another value's.
const KEY = 1;
const OTHER = 2;

// The most characters one character of a value is written with, being nine as a
// percent escape, each of them six as a JSON escape, and each of those six more
// in JSON quoted in a JSON string.
const LONGEST_WRITTEN = 324;

// The bytes in a block of text, and the characters that need two bytes each.
const BLOCK_BYTES = 32768;
const notLatin1 = /[\u0100-\uffff]/;

// A string in a JSON document, with the string after its colon where it names
// a member that holds one.
const jsonString = '"[^"\\\\]*(?:\\\\.[^"\\\\]*)*"';
const jsonMembers = new RegExp(
  `(${jsonString})(?:(\\s*:\\s*)(${jsonString}))?`, 'gs');

// The numbers in a part of a JSON document that holds no string.
const jsonNumbers = /-?\d[\d.e+-]*/gi;

/**
 * The text with A to Z alone in lower case, so each character stays at the
 * same place.
 *
 * @param {string} text the text
 * @returns {string} the text in lower case
 */
function lowerCase (text) {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/**
 * The values to look for, leaving out any that is blank.
 *
 * @param {Array<string|null|undefined>} keys the License Keys
 * @param {Array<string|null|undefined>} others the other values
 * @param {boolean} [parameters] whether to hide the value of every License
 * Key parameter
 * @returns {Wanted} the values to look for
 */
function wantedOf (keys, others, parameters = true) {
  const [wantedKeys, wantedOthers] = [keys, others].map((values) => [
    ...new Set(values
      .filter((value) => typeof value === 'string' && value.trim() !== '')
      .map(lowerCase))
  ]);
  return { keys: wantedKeys, others: wantedOthers, parameters };
}

/**
 * Whether there is nothing to look for in a text.
 *
 * @param {Wanted} wanted the values
 * @param {number} [length] the length of the text
 * @returns {boolean} true where there is nothing to look for
 */
function nothingToFind (wanted, length = Infinity) {
  return [...wanted.keys, ...wanted.others].every(
    (value) => value.length > length);
}

/**
 * What to hide for a License Key setting, being the setting whole and, where
 * it joins several keys with a comma or a pipe, each of them.
 *
 * @param {string|null} setting the setting, or null where there is none
 * @returns {string[]} the values to hide
 */
function licenseKeysOf (setting) {
  return setting === null
    ? []
    : [setting].concat(setting.split(/[,|]/).map((key) => key.trim()));
}

/**
 * Finds each place the value is in the text.
 *
 * @param {string} text the text to look in
 * @param {string} value the value to look for, not empty
 * @param {function(number, number): void} found called with the start and
 * end of every match in order, the ones that overlap included
 */
function eachMatch (text, value, found) {
  if (value.length > text.length) {
    return;
  }
  // For each part match, the longest shorter one that ends at the same place.
  const shorter = new Int32Array(value.length);
  const next = (matched, code) => {
    while (matched > 0 && value.charCodeAt(matched) !== code) {
      matched = shorter[matched - 1];
    }
    return value.charCodeAt(matched) === code ? matched + 1 : matched;
  };
  for (let i = 1, matched = 0; i < value.length; i++) {
    matched = next(matched, value.charCodeAt(i));
    shorter[i] = matched;
  }
  for (let i = 0, matched = 0; i < text.length; i++) {
    matched = next(matched, text.charCodeAt(i));
    if (matched === value.length) {
      found(i + 1 - value.length, i + 1);
      matched = shorter[matched - 1];
    }
  }
}

/**
 * The character a JSON escape in lower case stands for.
 *
 * @param {string} escape the escape
 * @returns {string} the character
 */
function jsonCharacter (escape) {
  return escape.length > 2
    ? String.fromCharCode(parseInt(escape.slice(2), 16))
    : jsonLetters[escape[1]] || escape[1];
}

/**
 * The character a percent escape stands for, or the space a form writes as
 * a plus.
 *
 * @param {string} escape the escape
 * @returns {string} the character
 */
function percentCharacter (escape) {
  return escape === '+' ? ' ' : decodeURIComponent(escape);
}

/**
 * The numbers with room for as many again.
 *
 * @param {Int32Array} numbers the numbers
 * @returns {Int32Array} the numbers, then as many zeros
 */
function doubled (numbers) {
  const result = new Int32Array(numbers.length * 2);
  result.set(numbers);
  return result;
}

/**
 * The reading with its escapes decoded.
 *
 * @param {Reading} from the reading
 * @param {RegExp} escapes finds the escapes
 * @param {function(string): string} characterOf gives what one stands for
 * @returns {Reading} the reading decoded
 */
function decode (from, escapes, characterOf) {
  let decoded = new Int32Array(8);
  let written = new Int32Array(8);
  let count = 0;
  let removed = 0;
  const text = from.text.replace(escapes, (escape, offset) => {
    const character = characterOf(escape);
    const end = offset + escape.length;
    removed += escape.length - character.length;
    if (count === decoded.length) {
      decoded = doubled(decoded);
      written = doubled(written);
    }
    decoded[count] = end - removed;
    written[count] = end;
    count++;
    return character;
  });
  return {
    text: lowerCase(text),
    from,
    decoded: decoded.subarray(0, count),
    written: written.subarray(0, count)
  };
}

/**
 * Where a place in a reading is in the whole text as written.
 *
 * @param {Reading} reading the reading
 * @param {number} place the place in it
 * @returns {number} the place in the whole text
 */
function placeOf (reading, place) {
  for (; reading.from !== undefined; reading = reading.from) {
    // The last escape that ends at or before the place.
    let low = 0;
    let high = reading.decoded.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (reading.decoded[middle] > place) {
        high = middle;
      } else {
        low = middle + 1;
      }
    }
    if (low > 0) {
      place += reading.written[low - 1] - reading.decoded[low - 1];
    }
  }
  return reading.start + place;
}

/**
 * The parts of a text that hold an escape, with enough around each that a value
 * with an escape in it is in one part whole. No two parts touch, so none cuts
 * an escape.
 *
 * @param {string} text the text
 * @param {boolean} spaced whether a plus is an escape
 * @param {number} longest the length of the longest value
 * @yields {{start: number, end: number}} each part in order
 * @returns {void}
 */
function * escapedParts (text, spaced, longest) {
  const around = longest * LONGEST_WRITTEN;
  let part;
  for (const { index } of text.matchAll(spaced ? /[\\%+]/g : /[\\%]/g)) {
    if (part !== undefined && index - around > part.end) {
      yield part;
      part = undefined;
    }
    part = part || { start: Math.max(0, index - around) };
    part.end = Math.min(text.length, index + 1 + around);
  }
  if (part !== undefined) {
    yield part;
  }
}

/**
 * Every reading of a text: as written, with its JSON escapes decoded, and
 * with those left after that decoded too, for JSON quoted in a JSON string.
 * Each of these is also given with its percent escapes decoded, so a value is
 * found whichever of its characters are escaped. Only the parts that hold an
 * escape are decoded, as the rest reads as written. A reading with nothing to
 * decode is the same as the one it is from, so it is left out.
 *
 * @param {string} text the text
 * @param {string[]} values the values looked for
 * @yields {Reading} each reading in turn
 * @returns {void}
 */
function * readingsOf (text, values) {
  // A form writes a space as a plus.
  const spaced = values.some((value) => value.includes(' '));
  const longest = values.reduce((most, { length }) => Math.max(most, length), 0);
  const whole = lowerCase(text);
  yield { text: whole, start: 0 };
  for (const { start, end } of escapedParts(whole, spaced, longest)) {
    let reading = { text: whole.slice(start, end), start };
    for (let times = 0; times < 3; times++) {
      if (times > 0) {
        reading = decode(reading, jsonEscapes, jsonCharacter);
        if (reading.decoded.length === 0) {
          break;
        }
        yield reading;
      }
      for (const escapes of spaced
        ? [percentEscapes, formEscapes]
        : [percentEscapes]) {
        const decoded = decode(reading, escapes, percentCharacter);
        if (decoded.decoded.length > 0) {
          yield decoded;
        }
      }
    }
  }
}

/**
 * Marks where the value of each License Key parameter is in a text.
 *
 * @param {string} text the text
 * @param {Uint8Array} marks the marks, one for each character
 * @returns {boolean} true where there is one
 */
function markParameters (text, marks) {
  let found = false;
  for (const match of text.matchAll(keyParameters)) {
    const start = match.index + match[1].length;
    let end = start + match[2].length;
    while (end > start && trailingPunctuation.includes(text[end - 1])) {
      end--;
    }
    marks.fill(KEY, start, end);
    found = found || end > start;
  }
  return found;
}

/**
 * Marks the rest of a License Key parameter's value at the start of a text.
 *
 * @param {string} text the text
 * @param {Uint8Array} marks the marks, one for each character
 * @returns {boolean} true where there is more of it than closing punctuation
 */
function markRest (text, marks) {
  const [rest] = restOfValue.exec(text) || [''];
  let end = rest.length;
  while (end > 0 && closingPunctuation.includes(rest[end - 1])) {
    end--;
  }
  marks.fill(KEY, 0, end);
  return end > 0;
}

/**
 * Marks where any of the values is in a text.
 *
 * @param {Iterable<Reading>} readings the readings of the text
 * @param {string[]} values the values
 * @param {number} mark what to mark them with. A match for OTHER that overlaps
 * a KEY is left out whole
 * @param {Uint8Array} marks the marks, one for each character
 * @returns {boolean} true where there is one
 */
function markMatches (readings, values, mark, marks) {
  let found = false;
  if (values.length === 0) {
    return found;
  }
  for (const reading of readings) {
    for (const value of values) {
      let marked = 0;
      // The first character of a key at or after the start of the match.
      let key = mark === KEY ? marks.length : -1;
      eachMatch(reading.text, value, (from, to) => {
        const start = placeOf(reading, from);
        const end = placeOf(reading, to);
        if (key < start) {
          key = marks.indexOf(KEY, start);
          key = key === -1 ? marks.length : key;
        }
        if (key < end) {
          return;
        }
        for (let at = Math.max(start, marked); at < end; at++) {
          marks[at] = mark;
        }
        marked = end;
        found = true;
      });
    }
  }
  return found;
}

/**
 * The parts of a text to hide, as a mark for each character. The License Key's
 * places are found first, the value of every License Key parameter among them.
 * A match of another value that overlaps one is left out, and one that touches
 * it stays a part of its own.
 *
 * @param {string} text the text
 * @param {Wanted} wanted the values
 * @param {boolean} [continues] whether the text starts inside the value of a
 * License Key parameter
 * @returns {Uint8Array|undefined} the marks, where characters next to each
 * other with the same mark are one part and 0 is no part, or undefined where
 * there is nothing to hide
 */
function marksOf (text, wanted, continues = false) {
  const { keys, others } = wanted;
  const fits = !nothingToFind(wanted, text.length);
  if (!fits && !continues && !(wanted.parameters && text.includes('='))) {
    return undefined;
  }
  const marks = new Uint8Array(text.length);
  let found = wanted.parameters && markParameters(text, marks);
  found = (continues && markRest(text, marks)) || found;
  if (fits) {
    for (const [values, mark] of [[keys, KEY], [others, OTHER]]) {
      found = markMatches(readingsOf(text, values), values, mark, marks) ||
        found;
    }
  }
  return found ? marks : undefined;
}

/**
 * The text with every part to hide replaced at once. Every value is looked
 * for in the text as it came.
 *
 * @param {string} text the text
 * @param {Wanted} wanted the values
 * @param {string} hidden what to write in place of each part
 * @param {boolean} [continues] whether the text starts inside the value of a
 * License Key parameter
 * @returns {string} the text without the values
 */
function replaceIn (text, wanted, hidden, continues = false) {
  const marks = marksOf(text, wanted, continues);
  if (marks === undefined) {
    return text;
  }
  // The text is written a block at a time.
  const wide = notLatin1.test(text) || notLatin1.test(hidden);
  const encoding = wide ? 'utf16le' : 'latin1';
  // The most bytes one character of the text is written as.
  const most = 2 * Math.max(hidden.length, 1);
  const block = Buffer.alloc(
    Math.max(most, Math.min(BLOCK_BYTES, most * text.length)));
  let kept = '';
  let size = 0;
  const write = (code) => {
    block[size++] = code & 0xff;
    if (wide) {
      block[size++] = code >>> 8;
    }
  };
  for (let at = 0; at < text.length; at++) {
    if (size + most > block.length) {
      kept += block.toString(encoding, 0, size);
      size = 0;
    }
    if (marks[at] === 0) {
      write(text.charCodeAt(at));
    } else if (at === 0 || marks[at] !== marks[at - 1]) {
      for (let i = 0; i < hidden.length; i++) {
        write(hidden.charCodeAt(i));
      }
    }
  }
  return kept + block.toString(encoding, 0, size);
}

/**
 * The text with each of the values, and the value of every License Key
 * parameter, left out whole, in any letter case.
 *
 * @param {string} text the text
 * @param {Array<string|null|undefined>} keys the License Keys
 * @param {Array<string|null|undefined>} others the other values
 * @param {string} hidden what to write in place of each
 * @param {boolean} [parameters] whether to hide the value of every License
 * Key parameter, which is done unless this is false
 * @returns {string} the text without the values
 */
function hideInText (text, keys, others, hidden, parameters = true) {
  return replaceIn(text, wantedOf(keys, others, parameters), hidden);
}

/**
 * Whether a text is JSON.
 *
 * @param {string} text the text
 * @returns {boolean} true where it is
 */
function isJson (text) {
  try {
    JSON.parse(text);
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * A JSON document with some of its strings and numbers written another way.
 * Everything else keeps every byte.
 *
 * @param {string} text the document, which must be JSON
 * @param {function(string): string} stringAs gives what to write for a
 * string, from how the document writes it
 * @param {function(string): string} numberAs gives the same for a number
 * @returns {string} the document
 */
function rewriteJson (text, stringAs, numberAs) {
  let kept = '';
  let from = 0;
  for (let at = 0; at < text.length;) {
    const quote = text.indexOf('"', at);
    const start = quote === -1 ? text.length : quote;
    for (const match of text.slice(at, start).matchAll(jsonNumbers)) {
      const shown = numberAs(match[0]);
      if (shown !== match[0]) {
        kept += text.slice(from, at + match.index) + shown;
        from = at + match.index + match[0].length;
      }
    }
    if (quote === -1) {
      break;
    }
    at = start + 1;
    while (at < text.length && text[at] !== '"') {
      at += text[at] === '\\' ? 2 : 1;
    }
    at++;
    const literal = text.slice(start, at);
    const shown = stringAs(literal);
    if (shown !== literal) {
      kept += text.slice(from, start) + shown;
      from = at;
    }
  }
  return kept + text.slice(from);
}

/**
 * A JSON document with each License Key left out of every string in it,
 * member names included, and a number that is one of them written as a
 * string. Strings and numbers without one keep every byte. A text that is not
 * JSON is searched as text.
 *
 * @param {string} text the document
 * @param {Array<string|null|undefined>} keys the License Keys
 * @param {string} hidden what to write in place of each
 * @returns {string} the document without the keys
 */
function hideInJson (text, keys, hidden) {
  const wanted = wantedOf(keys, [], false);
  if (typeof text !== 'string' || nothingToFind(wanted)) {
    return text;
  }
  // A text with no escape in it is searched as it is written.
  if (!text.includes('\\') && marksOf(text, wanted) === undefined) {
    return text;
  }
  if (!isJson(text)) {
    return replaceIn(text, wanted, hidden);
  }
  return rewriteJson(text, (literal) => {
    const held = literal.includes('\\')
      ? JSON.parse(literal)
      : literal.slice(1, -1);
    const shown = replaceIn(held, wanted, hidden);
    return shown === held ? literal : JSON.stringify(shown);
  }, (number) => wanted.keys.includes(lowerCase(number))
    ? JSON.stringify(hidden)
    : number);
}

/**
 * Leaves values out of each null reason in an answer. Everything else in it
 * keeps every byte.
 *
 * @param {string} body the answer, which must be JSON
 * @param {function(string): string} hide leaves the values out of a text
 * @returns {string} the answer without the values in its null reasons
 */
function hideInNullReasons (body, hide) {
  return body.replace(jsonMembers, (member, name, colon, value) => {
    if (value === undefined ||
      !JSON.parse(name).toLowerCase().endsWith('nullreason')) {
      return member;
    }
    const reason = JSON.parse(value);
    const shown = hide(reason);
    return shown === reason ? member : name + colon + JSON.stringify(shown);
  });
}

/**
 * A response body parsed for the messages in it. Each number is given as the
 * text the body has for it, as the parser rounds a long one.
 *
 * @param {string} text the body, which must be JSON
 * @returns {*} the body parsed
 */
function parseMessages (text) {
  return JSON.parse(rewriteJson(text, (literal) => literal,
    (number) => JSON.stringify(number)));
}

/**
 * Gives what hides the values, and the value of every License Key parameter,
 * in a text. A marker the text has already is not searched.
 *
 * @param {Array<string|null|undefined>} keys the License Keys
 * @param {Array<string|null|undefined>} others the other values
 * @param {string} hidden what to write in place of each
 * @returns {function(string): string} gives a text without them
 */
function hiderOf (keys, others, hidden) {
  const wanted = wantedOf(keys, others);
  return (text) => {
    let kept = '';
    let before;
    let continues = false;
    for (const part of text.split(hidden)) {
      // Whether the part starts inside a License Key parameter's value.
      continues = before !== undefined && (endsInParameter.test(before) ||
        (continues && !/[&#\s'"]/.test(before)));
      const shown = replaceIn(part, wanted, hidden, continues);
      // The rest of a value is one part with what was hidden before it.
      kept += before === undefined || (continues && shown.startsWith(hidden))
        ? shown
        : hidden + shown;
      before = part;
    }
    return kept;
  };
}

/**
 * What a transport the caller gave threw, as the same object. Each of the
 * values, and the value of every License Key parameter, is left out of its
 * message and its stack, where they can be set. Nothing else in it is read.
 *
 * @param {*} error what was thrown
 * @param {Array<string|null|undefined>} keys the License Keys
 * @param {Array<string|null|undefined>} others the other values
 * @param {string} hidden what to write in place of each
 * @returns {*} what to throw
 */
function hideInError (error, keys, others, hidden) {
  // One error can come from many calls.
  const replace = hiderOf(keys, others, hidden);
  if (typeof error === 'string') {
    return replace(error);
  }
  if (error === null || typeof error !== 'object') {
    return error;
  }
  for (const name of ['message', 'stack']) {
    try {
      const text = error[name];
      const shown = typeof text === 'string' ? replace(text) : text;
      if (shown !== text) {
        error[name] = shown;
      }
    } catch (fixed) {
      // The caller's error is worth more than one about it.
    }
  }
  return error;
}

module.exports = {
  licenseKeysOf,
  hideInText,
  hideInJson,
  hideInNullReasons,
  hideInError,
  hiderOf,
  parseMessages
};
