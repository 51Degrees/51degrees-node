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

const { tryParseDictionary } = require('./structuredFieldParser');
const { serializeItem, serializeMember } = require('./structuredFieldSerializer');
const { tryGetParameter, getStringOnlyParameter } = require('./structuredField');
const { MAX_SIGNATURE_BASE_BYTES } = require('./constants');

// The start of the last line of a signature base, which the signature
// parameters follow, and the bytes a line holds beside its identifier and
// value, being the colon and space between them and the newline after.
const SIGNATURE_PARAMS_PREFIX = '"@signature-params": ';
const LINE_SEPARATOR_BYTES = ': '.length + '\n'.length;

// The evidence keys each source reads for the derived components, per RFC 9421.
// A header request names the two signature headers under `header`, and the
// request line under `server`. A forwarded request a trusted service rewrote
// names everything under `query`.
const HEADER_SOURCE = {
  prefix: 'header',
  host: 'header.host',
  protocol: 'header.protocol',
  method: 'server.request-method',
  path: 'server.request-path',
  query: 'server.request-query'
};

const QUERY_SOURCE = {
  prefix: 'query',
  host: 'query.host',
  protocol: 'query.protocol',
  method: 'query.request-method',
  path: 'query.request-path',
  query: 'query.request-query'
};

// The only headers a covered component may name. A signature over any other
// header cannot be rebuilt, so it is reported as unavailable rather than
// trusted blind.
const ACCEPTED_HEADERS = new Set([
  'signature',
  'signature-input',
  'signature-agent',
  'host',
  'protocol'
]);

/**
 * Whether `params` holds a parameter of the given name.
 *
 * @param {Array} params The parameters to search, or null for none.
 * @param {string} name The parameter name to look for.
 * @returns {boolean} True where a parameter of that name is present.
 */
function hasParameter (params, name) {
  return tryGetParameter(params || [], name).found;
}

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

/**
 * Whether text holds only ASCII characters.
 *
 * @param {string} text The text.
 * @returns {boolean} Whether every character is ASCII.
 */
function isAscii (text) {
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 127) {
      return false;
    }
  }
  return true;
}

/**
 * The authority a signature binds: the host without case or a default port.
 * The port is stripped only where it is the scheme's own default, and the port
 * separator is searched for after the last `]` so an IPv6 host keeps its
 * colons.
 *
 * @param {string} host The host, optionally with a port.
 * @param {string} scheme The URL scheme, used to find the default port.
 * @returns {string|null} The authority, or null where the host is absent or
 * has no name before the port.
 */
function buildAuthority (host, scheme) {
  if (typeof host !== 'string') {
    return null;
  }
  const lowered = lowerCase(trimWhitespace(host));
  // RFC 9110 sections 4.2.1 and 4.2.2 make an address with an empty host
  // invalid, so a host that starts with a colon gives no authority.
  if (lowered === '' || lowered.startsWith(':')) {
    return null;
  }
  const schemeText = typeof scheme === 'string' ? scheme : '';
  const defaultPort = lowerCase(trimWhitespace(schemeText)) === 'http' ? ':80' : ':443';
  const afterBracket = lowered.lastIndexOf(']');
  const colon = lowered.indexOf(':', afterBracket + 1);
  if (colon !== -1 && lowered.slice(colon) === defaultPort) {
    return lowered.slice(0, colon);
  }
  return lowered;
}

/**
 * Build a resolver that reads a covered component's value from the request
 * evidence `get` reads, under `source`. A header read as a dictionary is
 * parsed once, however many of its members are covered.
 *
 * @param {(key: string) => (string|undefined)} get Reads an evidence value.
 * @param {object} source One of {@link HEADER_SOURCE} or {@link QUERY_SOURCE}.
 * @returns {(component: import('./structuredField').SfItem) => (string|null)}
 * A function that resolves a component to its value, or null where the value
 * is not available, so the whole base cannot be built.
 */
function componentResolver (get, source) {
  const dictionaries = new Map();
  const dictionaryOf = (name, raw) => {
    let parsed = dictionaries.get(name);
    if (parsed === undefined) {
      parsed = tryParseDictionary(raw);
      dictionaries.set(name, parsed);
    }
    return parsed;
  };

  const derived = (name, params) => {
    switch (name) {
      case '@authority':
        return buildAuthority(get(source.host), get(source.protocol));
      case '@scheme': {
        const scheme = get(source.protocol);
        return typeof scheme === 'string' ? lowerCase(trimWhitespace(scheme)) : null;
      }
      case '@method': {
        const method = get(source.method);
        return typeof method === 'string' && method !== '' ? method : null;
      }
      case '@path': {
        // An absent path is not the same as an empty one: where the request
        // path was never given, the base cannot be built, so a signature
        // captured for one path does not verify on another. An empty path is
        // the single slash, as RFC 9421 section 2.2.6 has it.
        const path = get(source.path);
        if (typeof path !== 'string') {
          return null;
        }
        return path === '' ? '/' : path;
      }
      case '@query': {
        // RFC 9421 section 2.2.7. A request with no query still has the
        // question mark, but a request whose query was never given cannot be
        // rebuilt.
        const query = get(source.query);
        if (typeof query !== 'string') {
          return null;
        }
        return '?' + query;
      }
      case '@target-uri': {
        // Every part has to be there, because an address missing its path or
        // its query is a different address.
        const scheme = get(source.protocol);
        const authority = buildAuthority(get(source.host), scheme);
        const path = get(source.path);
        const query = get(source.query);
        if (typeof scheme !== 'string' || authority === null ||
            typeof path !== 'string' || typeof query !== 'string') {
          return null;
        }
        const uri = lowerCase(trimWhitespace(scheme)) + '://' + authority +
          (path === '' ? '/' : path);
        return query === '' ? uri : uri + '?' + query;
      }
      default:
        return null;
    }
  };

  const headerComponent = (name, params) => {
    if (!ACCEPTED_HEADERS.has(name)) {
      return null;
    }
    const raw = get(source.prefix + '.' + name);
    if (raw === undefined || raw === null) {
      return null;
    }
    if (hasParameter(params, 'key')) {
      // RFC 9421 section 2.1.2 makes the key a String, so a key of another
      // type names no member, and the component cannot be rebuilt.
      const keyLabel = getStringOnlyParameter(params, 'key');
      if (keyLabel === null) {
        return null;
      }
      const parsed = dictionaryOf(name, raw);
      if (!parsed.found) {
        return null;
      }
      const member = parsed.value.tryGetValue(keyLabel);
      if (!member.found) {
        return null;
      }
      return serializeMember(member.value);
    }
    return trimWhitespace(String(raw));
  };

  return (component) => {
    if (typeof component.value !== 'string') {
      return null;
    }
    const params = component.parameters || [];
    // A `;req` component signs the request a response answers, which this
    // element never has, so it is never available.
    if (hasParameter(params, 'req')) {
      return null;
    }
    // The strict serialization, byte serialization and trailers forms are not
    // supported, so a component of any kind that asks for one
    // cannot be rebuilt.
    if (hasParameter(params, 'sf') || hasParameter(params, 'bs') || hasParameter(params, 'tr')) {
      return null;
    }
    // Header names have no case, while a derived component is one of the exact
    // names RFC 9421 section 2.2 lists.
    return component.value.startsWith('@')
      ? derived(component.value, params)
      : headerComponent(component.value.toLowerCase(), params);
  };
}

/**
 * Whether the covered components name one identifier more than once. RFC 9421
 * section 2.1 does not allow a component to be covered twice, so such a
 * signature is Malformed. Strict serializations are compared, so one identifier
 * spelled two legal ways is found.
 *
 * @param {import('./signatureInput').SignatureCandidate} candidate The
 * signature whose covered components to check.
 * @returns {boolean} Whether an identifier is covered more than once.
 */
function coversAComponentTwice (candidate) {
  const seen = new Set();
  for (const component of candidate.coveredComponents) {
    const identifier = serializeItem(component);
    if (seen.has(identifier)) {
      return true;
    }
    seen.add(identifier);
  }
  return false;
}

/**
 * Build the RFC 9421 signature base for `candidate`, resolving each covered
 * component through `resolve`. A signature base is ASCII text, as RFC 9421
 * section 2.5 has it, so a component whose value holds any other character
 * cannot be rebuilt, and each character of the base is one byte. The length is
 * added up as each value is found and nothing is joined until it is known, so
 * a base over the size the element checks is not built, and the components
 * after the one that passes the limit are not read.
 *
 * @param {import('./signatureInput').SignatureCandidate} candidate The
 * signature whose base to build.
 * @param {Function} resolve Resolves a covered component to its value.
 * @returns {{ text: (string|null), tooLarge: boolean }} The signature base,
 * or null text where a component is repeated or cannot be resolved, or where
 * the base would hold more than MAX_SIGNATURE_BASE_BYTES, which `tooLarge`
 * says.
 */
function buildSignatureBase (candidate, resolve) {
  const unavailable = { text: null, tooLarge: false };
  const lastLine = SIGNATURE_PARAMS_PREFIX + candidate.signatureParams;
  let length = lastLine.length;
  const lines = [];
  const seen = new Set();
  for (const component of candidate.coveredComponents) {
    if (typeof component.value !== 'string') {
      return unavailable;
    }
    const identifier = serializeItem(component);
    if (seen.has(identifier)) {
      return unavailable;
    }
    seen.add(identifier);
    const value = resolve(component);
    if (value === null || value === undefined || !isAscii(value)) {
      return unavailable;
    }
    length += identifier.length + value.length + LINE_SEPARATOR_BYTES;
    if (length > MAX_SIGNATURE_BASE_BYTES) {
      return { text: null, tooLarge: true };
    }
    lines.push(identifier + ': ' + value);
  }
  // With no component, the '@signature-params' line is the whole base.
  if (length > MAX_SIGNATURE_BASE_BYTES) {
    return { text: null, tooLarge: true };
  }
  lines.push(lastLine);
  return { text: lines.join('\n'), tooLarge: false };
}

/**
 * The bytes a signature is checked over, being one for each character of the
 * base, because {@link buildSignatureBase} builds a base of ASCII alone.
 *
 * @param {string} base The signature base.
 * @returns {Buffer} The ASCII bytes of the base.
 */
function asciiBytes (base) {
  return Buffer.from(base, 'latin1');
}

module.exports = {
  trimWhitespace,
  HEADER_SOURCE,
  QUERY_SOURCE,
  buildAuthority,
  componentResolver,
  buildSignatureBase,
  coversAComponentTwice,
  asciiBytes
};
