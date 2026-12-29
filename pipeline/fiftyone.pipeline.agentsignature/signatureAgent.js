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

const net = require('net');

const { dictionaryReader } = require('./dictionaryReader');
const { tryParseItem } = require('./structuredFieldParser');

// The three member types the Signature-Agent header may name. A member with no
// type parameter is a directory, which is the common form.
const AGENT_TYPE_DIRECTORY = 'directory';
const AGENT_TYPE_JWKS_URI = 'jwks_uri';
const AGENT_TYPE_CIMD = 'cimd';
const AGENT_TYPES = [AGENT_TYPE_DIRECTORY, AGENT_TYPE_JWKS_URI, AGENT_TYPE_CIMD];

// The well known path a directory origin's keys are fetched from, and the media
// type an inline directory must state.
const DIRECTORY_PATH = '/.well-known/http-message-signatures-directory';
const DIRECTORY_MEDIA_TYPE = 'application/http-message-signatures-directory+json';

// The text before the media type of a data: URI, and the marker that its
// content is base64.
const DATA_SCHEME_PREFIX = 'data:';
const BASE64_MARKER = ';base64';

// An https URI as RFC 3986 writes one, with the parts of its authority and what
// follows them. A '%' always has two hex digits after it. The host is an IPv6
// address in brackets, or labels with a dot between them and at most one after
// the last. A label is 63 characters at most, being letters, digits, '-', and
// '_', and starts with a letter or a digit.
const HTTPS_URI = (() => {
  const characters = (extra) =>
    `(?:[\\w\\-.~!$&'()*+,;=:${extra}]|%[0-9a-f]{2})*`;
  const label = '[a-z0-9][\\w-]{0,62}';
  return new RegExp(
    `^https://(?:(?<user>${characters('')})@)?` +
    `(?:\\[(?<ipv6>[0-9a-f:.]+)\\]|${label}(?:\\.${label})*\\.?)` +
    '(?::(?<port>\\d*))?' +
    `(?<rest>(?:/${characters('@/')})?` +
    `(?:\\?${characters('@/?')})?(?:#${characters('@/?')})?)$`, 'i');
})();
const MAXIMUM_PORT = 65535;

/**
 * Read the Signature-Agent header, whose members say where each agent's keys
 * are. A member is either the common `label="https://origin"` directory form,
 * a `jwks_uri` or `cimd` member fetched exactly as given, or a directory
 * carried inline in a `data:` URI. The older drafts allowed a bare quoted
 * string with no label, read only where `allowLegacyForm` is set.
 *
 * @param {string} header The header value.
 * @param {boolean} allowLegacyForm Whether to read the bare quoted string form.
 * @param {Function} [readDictionary] The request's dictionary reader.
 * @returns {Array<{label: string, value: string, agentType: string,
 * keyUrl: (string|null), inlineDirectory: (Buffer|null)}>|null} The members, or
 * null where the header, or any member of it, cannot be read, which the element
 * reports as the Malformed reason.
 */
function parseSignatureAgents (
  header, allowLegacyForm, readDictionary = dictionaryReader()) {
  if (header === null || header === undefined) {
    return null;
  }
  const trimmed = header.trim();
  if (trimmed.startsWith('"')) {
    // The bare quoted string form the earlier drafts used.
    if (!allowLegacyForm) {
      return null;
    }
    const item = tryParseItem(trimmed);
    if (item.found === false) {
      return null;
    }
    const entry = create('', item.value);
    return entry === null ? null : [entry];
  }

  const dictionary = readDictionary(header);
  if (dictionary.found === false) {
    return null;
  }
  const entries = [];
  for (const { key, value } of dictionary.value.members) {
    // An inner-list member has no single address to read, so it cannot name an
    // agent and the whole header is unreadable.
    if (value.isInnerList) {
      return null;
    }
    const entry = create(key, value.item);
    if (entry === null) {
      return null;
    }
    entries.push(entry);
  }
  return entries;
}

/**
 * Read one member into an entry, or null where it cannot be read.
 *
 * @param {string} label The member's dictionary key, empty for the bare form.
 * @param {import('./structuredField').SfItem} item The member's item.
 * @returns {object|null} The entry, or null where the member is unreadable.
 */
function create (label, item) {
  // The address is always a quoted string, never a token or a number.
  if (typeof item.value !== 'string') {
    return null;
  }
  const value = item.value;
  // The type is directory only where the parameter is absent. One that is there
  // names a type, as a String or a Token, and any value but the three types,
  // an empty one or one of another kind included, makes the header unreadable.
  const agentType = item.tryGetParameter('type').found
    ? item.getStringParameter('type')
    : AGENT_TYPE_DIRECTORY;
  if (!AGENT_TYPES.includes(agentType)) {
    return null;
  }

  // A directory may be carried inline in a data: URI, which needs no fetch.
  if (value.toLowerCase().startsWith(DATA_SCHEME_PREFIX)) {
    if (agentType !== AGENT_TYPE_DIRECTORY) {
      return null;
    }
    const inlineDirectory = decodeDataUri(value);
    if (inlineDirectory === null) {
      return null;
    }
    return { label, value, agentType, keyUrl: null, inlineDirectory };
  }

  // A key fetched over plain HTTP proves nothing about the agent, so HTTPS is
  // required even though the protocol draft allows HTTP.
  const parts = readHttpsUri(value);
  if (parts === null) {
    return null;
  }

  let keyUrl;
  if (agentType === AGENT_TYPE_DIRECTORY) {
    // The member carries an origin and nothing else, with at most the path '/'.
    // An '@' in the authority ends a user part, even an empty one.
    if ((parts.rest !== '' && parts.rest !== '/') || parts.user !== undefined) {
      return null;
    }
    keyUrl = originOf(value) + DIRECTORY_PATH;
  } else {
    // A jwks_uri or cimd member is fetched exactly as it is given.
    keyUrl = value;
  }
  return { label, value, agentType, keyUrl, inlineDirectory: null };
}

/**
 * The parts of an https URI, or null where the text is not one. The text is
 * checked as it was sent, because a URL parser changes it to one it can read.
 *
 * @param {string} value The text of the member.
 * @returns {{user: (string|undefined), ipv6: (string|undefined),
 * port: (string|undefined), rest: string}|null} The parts, or null.
 */
function readHttpsUri (value) {
  const match = HTTPS_URI.exec(value);
  if (match === null) {
    return null;
  }
  const parts = match.groups;
  if (Number(parts.port || 0) > MAXIMUM_PORT ||
      (parts.ipv6 !== undefined && !net.isIPv6(parts.ipv6))) {
    return null;
  }
  return parts;
}

/**
 * The origin of an https URI with no user part and no path but '/'. A URL
 * parser cannot read some hosts that end in a number, such as 1.2.3.256. Such
 * an origin is kept as text, and no fetch is made from it.
 *
 * @param {string} value The https URI.
 * @returns {string} The origin, in lower case.
 */
function originOf (value) {
  try {
    return new URL(value).origin;
  } catch (error) {
    return value.toLowerCase().replace(/\/$/, '');
  }
}

/**
 * The content of a data: URI, which must state the key directory media type,
 * because an empty media type means text/plain.
 *
 * @param {string} value The data: URI.
 * @returns {Buffer|null} The decoded bytes, or null where the URI is not a key
 * directory.
 */
function decodeDataUri (value) {
  const comma = value.indexOf(',');
  if (comma < 0) {
    return null;
  }
  let metadata = value.substring(DATA_SCHEME_PREFIX.length, comma);
  const payload = value.substring(comma + 1);
  const isBase64 = endsWithIgnoreCase(metadata, BASE64_MARKER);
  if (isBase64) {
    metadata = metadata.substring(0, metadata.length - BASE64_MARKER.length);
  }
  // The media type runs to the first semicolon, and parameters may follow it.
  // A data: URI has no space on either side of it.
  const mediaType = metadata.split(';')[0].toLowerCase();
  if (mediaType !== DIRECTORY_MEDIA_TYPE) {
    return null;
  }
  return isBase64 ? decodeStandardBase64(payload) : percentDecode(payload);
}

/**
 * Decode standard base64, which a data: URI uses in place of the base64url the
 * signature itself uses. Node's Buffer.from does not fail on text outside the
 * alphabet, so the bytes are re-encoded and compared with what was read.
 *
 * @param {string} text The base64 text, with its padding.
 * @returns {Buffer|null} The bytes, or null where the text is not base64.
 */
function decodeStandardBase64 (text) {
  const decoded = Buffer.from(text, 'base64');
  return decoded.toString('base64') === text ? decoded : null;
}

/**
 * Percent decode a data: URI payload into bytes. A '%' not followed by two hex
 * digits is kept as written, as a percent decoder does. Every other character
 * is a single byte, because the structured field parser only reads a quoted
 * string of ASCII.
 *
 * @param {string} text The percent-encoded payload.
 * @returns {Buffer} The decoded bytes.
 */
function percentDecode (text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(text.substr(i + 1, 2))) {
      bytes.push(parseInt(text.substr(i + 1, 2), 16));
      i += 2;
    } else {
      bytes.push(text.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/**
 * Whether `text` ends with `suffix`, matched without regard to case.
 *
 * @param {string} text The text to test.
 * @param {string} suffix The suffix to look for.
 * @returns {boolean} True where `text` ends with `suffix`.
 */
function endsWithIgnoreCase (text, suffix) {
  return text.length >= suffix.length &&
    text.substring(text.length - suffix.length).toLowerCase() === suffix.toLowerCase();
}

module.exports = {
  parseSignatureAgents,
  AGENT_TYPE_DIRECTORY,
  AGENT_TYPE_JWKS_URI,
  AGENT_TYPE_CIMD,
  DIRECTORY_PATH,
  DIRECTORY_MEDIA_TYPE
};
