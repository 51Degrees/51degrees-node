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

/**
 * Whether an address may be fetched. It must be HTTPS with no user
 * information, and a host written as an IP address must not be in a range that
 * only appears inside a network, because a sender-chosen address in one is how
 * a server is made to fetch its own internal services.
 *
 * @param {string} url The address.
 * @returns {boolean} Whether the address may be fetched.
 */
function isSafeUrl (url) {
  const parsed = parseHttpsWithoutUserInfo(url);
  if (parsed === null) {
    return false;
  }
  const host = parsed.hostname;
  if (host === '') {
    return false;
  }
  if (host.startsWith('[') && host.endsWith(']')) {
    const segments = parseIpv6(host.substring(1, host.length - 1));
    return segments === null ? false : !isPrivateIpv6(segments);
  }
  if (net.isIPv4(host)) {
    return !isPrivateIpv4(host.split('.').map((octet) => Number(octet)));
  }
  // A domain name, which is resolved by the client when the fetch is made.
  return true;
}

/**
 * Whether an address is HTTPS with no user information, which the
 * specification asks of every address fetched, a registry's included.
 *
 * @param {string} url The address.
 * @returns {boolean} Whether the address is HTTPS with no user information.
 */
function isHttpsWithoutUserInfo (url) {
  return parseHttpsWithoutUserInfo(url) !== null;
}

/**
 * The parsed address where it is HTTPS and carries no user information.
 * Anything before an '@' in the authority names a user rather than a host, and
 * is a well worn way of writing an address that reads as one host and connects
 * to another.
 *
 * @param {string} url The address.
 * @returns {URL|null} The parsed address, or null where it is not HTTPS or
 * carries user information.
 */
function parseHttpsWithoutUserInfo (url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (error) {
    return null;
  }
  if (parsed.protocol !== 'https:' ||
      parsed.username !== '' ||
      parsed.password !== '') {
    return null;
  }
  return parsed;
}

/**
 * Loopback, private, link local, carrier grade and the unspecified address.
 *
 * @param {number[]} octets The four octets of the IPv4 address.
 * @returns {boolean} Whether the address is one that only appears inside a
 * network.
 */
function isPrivateIpv4 (octets) {
  const [first, second, third, fourth] = octets;
  return (first === 0 && second === 0 && third === 0 && fourth === 0) ||
    first === 10 ||
    first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254) ||
    (first === 100 && second >= 64 && second <= 127);
}

/**
 * Loopback, the unspecified address, link local, site local, unique local, and
 * an IPv4 address mapped into IPv6, which is checked as the IPv4 address it
 * carries.
 *
 * @param {number[]} segments The eight 16-bit segments of the IPv6 address.
 * @returns {boolean} Whether the address is one that only appears inside a
 * network.
 */
function isPrivateIpv6 (segments) {
  const first = segments[0];
  // The loopback address ::1 and the unspecified address ::.
  if (segments.every((segment) => segment === 0) ||
      (segments.slice(0, 7).every((segment) => segment === 0) && segments[7] === 1)) {
    return true;
  }
  // fe80::/10 is link local, fec0::/10 is site local and fc00::/7 is held
  // back for use inside one network.
  if ((first & 0xffc0) === 0xfe80 ||
      (first & 0xffc0) === 0xfec0 ||
      (first & 0xfe00) === 0xfc00) {
    return true;
  }
  // An IPv4 address mapped into IPv6 is ::ffff:0:0/96, with the IPv4 address
  // in the last two segments.
  if (segments[0] === 0 && segments[1] === 0 && segments[2] === 0 &&
      segments[3] === 0 && segments[4] === 0 && segments[5] === 0xffff) {
    const mapped = [
      segments[6] >> 8, segments[6] & 0xff,
      segments[7] >> 8, segments[7] & 0xff
    ];
    return isPrivateIpv4(mapped);
  }
  return false;
}

/**
 * The eight 16-bit segments of an IPv6 address, expanding the '::' that stands
 * for a run of zero segments and reading an IPv4 tail where one is written.
 *
 * @param {string} text The IPv6 address, without its surrounding brackets.
 * @returns {number[]|null} The eight segments, or null where the address
 * cannot be read.
 */
function parseIpv6 (text) {
  const doubleColon = text.indexOf('::');
  if (doubleColon >= 0) {
    if (text.indexOf('::', doubleColon + 1) >= 0) {
      return null;
    }
    const left = splitIpv6Groups(text.substring(0, doubleColon));
    const right = splitIpv6Groups(text.substring(doubleColon + 2));
    if (left === null || right === null) {
      return null;
    }
    const missing = 8 - left.length - right.length;
    if (missing < 1) {
      return null;
    }
    return left.concat(new Array(missing).fill(0), right);
  }
  const groups = splitIpv6Groups(text);
  return groups !== null && groups.length === 8 ? groups : null;
}

/**
 * The 16-bit groups of one side of an IPv6 address, reading an IPv4 tail in
 * the last group as its two 16-bit halves.
 *
 * @param {string} segment One side of the address.
 * @returns {number[]|null} The groups, or null where a group cannot be read.
 */
function splitIpv6Groups (segment) {
  if (segment === '') {
    return [];
  }
  const groups = [];
  for (const piece of segment.split(':')) {
    if (piece.includes('.')) {
      const octets = piece.split('.');
      if (octets.length !== 4) {
        return null;
      }
      const numbers = octets.map((octet) => Number(octet));
      if (numbers.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
        return null;
      }
      groups.push((numbers[0] << 8) | numbers[1], (numbers[2] << 8) | numbers[3]);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) {
        return null;
      }
      groups.push(parseInt(piece, 16));
    }
  }
  return groups;
}

module.exports = {
  isSafeUrl,
  isHttpsWithoutUserInfo
};
