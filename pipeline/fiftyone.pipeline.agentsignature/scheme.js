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

const { HEADER_SOURCE, QUERY_SOURCE } = require('./signatureBase');
const { trimWhitespace, lowerCase } = require('./text');

// The evidence that says how the request reached this server. The element
// reads these four keys to settle the scheme and does not publish them.
const CONNECTION_SCHEME = 'server.request-scheme';
const FORWARDED = 'header.forwarded';
const ORIGIN_PROTO = 'header.x-origin-proto';
const FORWARDED_PROTO = 'header.x-forwarded-proto';
const GATEWAY_KEYS = [FORWARDED, ORIGIN_PROTO, FORWARDED_PROTO];
const SCHEME_KEYS = [CONNECTION_SCHEME, ...GATEWAY_KEYS];

// One name and value of a Forwarded element, as RFC 7239 section 4 has it.
// The value is a token or a quoted string, and nothing is allowed around the
// equals sign.
const FORWARDED_PAIR = new RegExp(
  "([!#$%&'*+\\-.^_`|~0-9A-Za-z]+)=" +
  "(?:([!#$%&'*+\\-.^_`|~0-9A-Za-z]+)|" +
  '"((?:[\\t \\x21\\x23-\\x5b\\x5d-\\x7e\\x80-\\xff]|\\\\[\\t \\x21-\\x7e\\x80-\\xff])*)")',
  'y');

/**
 * The scheme a value is, which is read without regard to letter case.
 *
 * @param {string} value The value.
 * @returns {string|null} 'http' or 'https', or null where it is neither.
 */
function exactSchemeOf (value) {
  const scheme = lowerCase(value);
  return scheme === 'http' || scheme === 'https' ? scheme : null;
}

/**
 * The scheme a header or evidence value names, without the white space around
 * it.
 *
 * @param {*} value The value.
 * @returns {string|null} 'http' or 'https', or null where it names neither.
 */
function schemeOf (value) {
  return typeof value === 'string' ? exactSchemeOf(trimWhitespace(value)) : null;
}

/**
 * The scheme the last element of a Forwarded header gives. Each proxy adds its
 * element after those already there, so the last is the one the nearest gateway
 * wrote. An element that is empty is ignored, as RFC 9110 section 5.6.1.2
 * requires.
 *
 * @param {*} header The header's value.
 * @returns {string|null|undefined} 'http' or 'https', undefined where the last
 * element has no proto, or null where the header is empty, cannot be parsed, or
 * names another scheme.
 */
function forwardedScheme (header) {
  if (typeof header !== 'string') {
    return null;
  }
  const skipWhitespace = (from) => {
    while (header[from] === ' ' || header[from] === '\t') {
      from++;
    }
    return from;
  };
  let last = null;
  let position = 0;
  for (;;) {
    position = skipWhitespace(position);
    const start = position;
    const pairs = new Map();
    for (;;) {
      FORWARDED_PAIR.lastIndex = position;
      const pair = FORWARDED_PAIR.exec(header);
      if (pair !== null) {
        const name = lowerCase(pair[1]);
        if (pairs.has(name)) {
          // A name given twice in an element leaves its value unsettled.
          return null;
        }
        pairs.set(name, pair[2] !== undefined
          ? pair[2]
          : pair[3].replace(/\\(.)/g, '$1'));
        position = FORWARDED_PAIR.lastIndex;
      }
      if (header[position] !== ';') {
        break;
      }
      position++;
    }
    if (position > start) {
      last = pairs;
    }
    position = skipWhitespace(position);
    if (position === header.length) {
      break;
    }
    if (header[position] !== ',') {
      return null;
    }
    position++;
  }
  if (last === null) {
    return null;
  }
  // White space inside the quotes is part of the value.
  return last.has('proto') ? exactSchemeOf(last.get('proto')) : undefined;
}

/**
 * The scheme the gateway in front of this server gives in the three headers it
 * can use.
 *
 * @param {(key: string) => *} get Reads an evidence value.
 * @returns {string|null|undefined} 'http' or 'https', undefined where no header
 * gives one, or null where the headers do not settle it.
 */
function gatewayScheme (get) {
  const given = new Set();
  const forwarded = get(FORWARDED);
  if (forwarded !== undefined) {
    given.add(forwardedScheme(forwarded));
  }
  const originProto = get(ORIGIN_PROTO);
  if (originProto !== undefined) {
    // A list is neither scheme, so it gives none.
    given.add(schemeOf(originProto));
  }
  const forwardedProto = get(FORWARDED_PROTO);
  if (forwardedProto !== undefined) {
    // The last value of a list is the one the nearest gateway wrote.
    given.add(typeof forwardedProto === 'string'
      ? schemeOf(forwardedProto.slice(forwardedProto.lastIndexOf(',') + 1))
      : null);
  }
  given.delete(undefined);
  if (given.size === 0) {
    return undefined;
  }
  return given.size === 1 ? given.values().next().value : null;
}

/**
 * The scheme a request's signature is checked with. RFC 9112 section 3.3 has a
 * server use the scheme its configuration fixes, or the one a trusted gateway
 * gives, and otherwise the scheme of the connection.
 *
 * @param {(key: string) => *} get Reads an evidence value.
 * @param {object} settings How the element is set up.
 * @param {string|null} settings.fixedScheme The scheme every request to the site
 * has, or null where none is set.
 * @param {boolean} settings.trustForwardedEvidence Whether the gateway's headers
 * count.
 * @param {boolean} forwarded Whether the signature is one a trusted service
 * moved into the query, which describes a request to another server.
 * @returns {string|null} 'http' or 'https', or null where it is not known.
 */
function requestScheme (get, settings, forwarded) {
  if (forwarded) {
    return schemeOf(get(QUERY_SOURCE.protocol));
  }
  if (settings.fixedScheme) {
    return settings.fixedScheme;
  }
  if (settings.trustForwardedEvidence) {
    const scheme = gatewayScheme(get);
    if (scheme !== undefined) {
      return scheme;
    }
  }
  const connection = get(CONNECTION_SCHEME);
  if (connection !== undefined) {
    return schemeOf(connection);
  }
  // With one of the gateway's headers there, header.protocol can be what the
  // header says, so it does not settle the scheme.
  return GATEWAY_KEYS.some((key) => get(key) !== undefined)
    ? null
    : schemeOf(get(HEADER_SOURCE.protocol));
}

module.exports = { SCHEME_KEYS, GATEWAY_KEYS, requestScheme };
