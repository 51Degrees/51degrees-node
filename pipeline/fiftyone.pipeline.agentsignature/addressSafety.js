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

// The start of an address with an '@' in its authority, which ends a user part
// even where that part is empty and a URL parser reports none.
const USER_PART = /^\s*https:[/\\]*[^/?#\\]*@/i;

// The code of the error a client rejects with where it connects to no address,
// because none the host has may be fetched.
const ADDRESS_REFUSED = 'ADDRESS_REFUSED';

/**
 * The error for a host that has no address that may be fetched.
 *
 * @param {string} message Why the fetch was refused.
 * @returns {Error} The error, whose code is ADDRESS_REFUSED.
 */
function addressRefused (message) {
  return Object.assign(new Error(message), { code: ADDRESS_REFUSED });
}

/**
 * Whether an address may be fetched. It must be HTTPS with no user
 * information, and a host written as an IP address must be globally reachable.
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
    return segments === null ? false : isGloballyReachableIpv6(segments);
  }
  if (net.isIPv4(host)) {
    return isGloballyReachableIpv4(host.split('.').map((octet) => Number(octet)));
  }
  // A domain name, which the client resolves when the fetch is made. The
  // address it resolves to is checked then, with isGloballyReachableAddress.
  return true;
}

/**
 * Whether a resolved address may be connected to. The client checks the
 * address a name resolves to, which is the address it then connects to, so a
 * name cannot resolve to one address for the check and another for the fetch.
 *
 * @param {string} address The IPv4 or IPv6 address, written plainly with no
 * surrounding brackets, as a resolver returns it.
 * @returns {boolean} Whether the address is globally reachable.
 */
function isGloballyReachableAddress (address) {
  if (net.isIPv4(address)) {
    return isGloballyReachableIpv4(address.split('.').map((octet) => Number(octet)));
  }
  const segments = parseIpv6(address);
  return segments === null ? false : isGloballyReachableIpv6(segments);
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
  // The parser drops some characters the pattern does not expect around the
  // scheme, so what it read is tested as well as the text.
  if (parsed.protocol !== 'https:' || parsed.username !== '' ||
      parsed.password !== '' || USER_PART.test(url)) {
    return null;
  }
  return parsed;
}

/**
 * Whether an IPv4 address is globally reachable, which it is unless it falls in
 * a range the IANA IPv4 Special-Purpose Address Registry marks as not globally
 * reachable (RFC 6890), or is a multicast or reserved address. Those are the
 * ranges that only appear inside a network, or name no single host, so a key
 * directory is never fetched from one.
 *
 * @param {number[]} octets The four octets of the IPv4 address.
 * @returns {boolean} Whether the address is globally reachable.
 */
function isGloballyReachableIpv4 (octets) {
  const [a, b, c] = octets;
  if (a === 0) return false; // 0.0.0.0/8 this network
  if (a === 10) return false; // 10.0.0.0/8 private
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 shared
  if (a === 127) return false; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return false; // 169.254.0.0/16 link local
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12 private
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 protocol
  if (a === 192 && b === 0 && c === 2) return false; // 192.0.2.0/24 documentation
  if (a === 192 && b === 88 && c === 99 && octets[3] === 2) {
    return false; // 192.88.99.2/32 6a44 relay
  }
  if (a === 192 && b === 168) return false; // 192.168.0.0/16 private
  if (a === 198 && (b === 18 || b === 19)) return false; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // 198.51.100.0/24 documentation
  if (a === 203 && b === 0 && c === 113) return false; // 203.0.113.0/24 documentation
  if (a >= 224 && a <= 239) return false; // 224.0.0.0/4 multicast
  if (a >= 240) return false; // 240.0.0.0/4 reserved, and the broadcast address
  return true;
}

/**
 * Whether an IPv6 address is globally reachable, which it is unless it falls in
 * a range the IANA IPv6 Special-Purpose Address Registry marks as not globally
 * reachable (RFC 6890), or is a multicast address. An address that embeds an
 * IPv4 address, whether translated, 6to4 or compatible, is checked as the IPv4
 * address it carries, because that is the address connected to. An IPv4-mapped
 * address is refused whatever it carries, because the registry marks the whole
 * of ::ffff:0:0/96 as not globally reachable.
 *
 * @param {number[]} segments The eight 16-bit segments of the IPv6 address.
 * @returns {boolean} Whether the address is globally reachable.
 */
function isGloballyReachableIpv6 (segments) {
  if (segments.slice(0, 5).every((segment) => segment === 0) &&
      segments[5] === 0xffff) return false; // ::ffff:0:0/96 IPv4-mapped
  const embedded = embeddedIpv4(segments);
  if (embedded !== null) {
    return isGloballyReachableIpv4(embedded);
  }
  const first = segments[0];
  // The unspecified address :: and the loopback address ::1.
  if (segments.every((segment) => segment === 0) ||
      (segments.slice(0, 7).every((segment) => segment === 0) && segments[7] === 1)) {
    return false;
  }
  if ((first & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link local
  if ((first & 0xffc0) === 0xfec0) return false; // fec0::/10 site local
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  // 100::/64 discard only.
  if (first === 0x0100 && segments[1] === 0 &&
      segments[2] === 0 && segments[3] === 0) return false;
  // 100:0:0:1::/64 dummy prefix.
  if (first === 0x0100 && segments[1] === 0 &&
      segments[2] === 0 && segments[3] === 0x0001) return false;
  // 2001::/23 protocol assignments, which holds Teredo and ORCHIDv2.
  if (first === 0x2001 && segments[1] <= 0x01ff) return false;
  // 2001:db8::/32 documentation.
  if (first === 0x2001 && segments[1] === 0x0db8) return false;
  // 64:ff9b:1::/48, the translation prefix for local use, which embeds an IPv4
  // address at a position that depends on the prefix, so the whole range is
  // refused rather than unwrapped.
  if (first === 0x0064 && segments[1] === 0xff9b &&
      segments[2] === 0x0001) return false;
  // 3fff::/20 documentation.
  if (first === 0x3fff && (segments[1] & 0xf000) === 0) return false;
  // 5f00::/16 segment routing.
  if (first === 0x5f00) return false;
  return true;
}

/**
 * The four octets of the IPv4 address an IPv6 address embeds, or null where it
 * embeds none. A translated (64:ff9b::/96 or ::ffff:0:0:0/96), 6to4
 * (2002::/16) or IPv4-compatible (::/96) address each carries an IPv4 address,
 * which is the address connected to.
 *
 * @param {number[]} segments The eight 16-bit segments of the IPv6 address.
 * @returns {number[]|null} The four octets, or null where none is embedded.
 */
function embeddedIpv4 (segments) {
  const highZero = segments[0] === 0 && segments[1] === 0 &&
    segments[2] === 0 && segments[3] === 0;
  // ::ffff:0:a.b.c.d is the IPv4-translated form of RFC 2765.
  if (highZero && segments[4] === 0xffff && segments[5] === 0) {
    return tailIpv4(segments);
  }
  // ::a.b.c.d is an IPv4-compatible address, other than :: and ::1.
  if (highZero && segments[4] === 0 && segments[5] === 0 &&
      (segments[6] !== 0 || segments[7] > 1)) {
    return tailIpv4(segments);
  }
  // 64:ff9b::a.b.c.d is the well known NAT64 translation prefix.
  if (segments[0] === 0x0064 && segments[1] === 0xff9b &&
      segments[2] === 0 && segments[3] === 0 &&
      segments[4] === 0 && segments[5] === 0) {
    return tailIpv4(segments);
  }
  // 2002:a.b.c.d::/48 is a 6to4 address, with the IPv4 address in the two
  // segments after the prefix.
  if (segments[0] === 0x2002) {
    return [
      segments[1] >> 8, segments[1] & 0xff,
      segments[2] >> 8, segments[2] & 0xff
    ];
  }
  return null;
}

/**
 * The IPv4 address written in the last two segments of an IPv6 address.
 *
 * @param {number[]} segments The eight 16-bit segments of the IPv6 address.
 * @returns {number[]} The four octets of the embedded IPv4 address.
 */
function tailIpv4 (segments) {
  return [
    segments[6] >> 8, segments[6] & 0xff,
    segments[7] >> 8, segments[7] & 0xff
  ];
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
  ADDRESS_REFUSED,
  addressRefused,
  isSafeUrl,
  isHttpsWithoutUserInfo,
  isGloballyReachableAddress
};
