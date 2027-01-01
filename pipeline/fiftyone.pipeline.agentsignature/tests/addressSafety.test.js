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

const {
  isSafeUrl,
  isHttpsWithoutUserInfo,
  isGloballyReachableAddress
} = require('../addressSafety');

describe('Addresses that may be fetched', () => {
  test('an https address to a public host or IP is safe', () => {
    for (const url of [
      'https://agent.example/keys',
      'https://8.8.8.8/keys',
      'https://[2001:4860:4860::8888]/keys'
    ]) {
      expect(isSafeUrl(url)).toBe(true);
    }
  });

  test('plain http, user information, a private IP or a bad address is not safe', () => {
    for (const url of [
      'http://agent.example/keys',
      'https://user@agent.example/keys',
      'https://127.0.0.1/keys',
      'https://127.1/keys',
      'https://2130706433/keys',
      'https://10.0.0.1/keys',
      'https://172.16.0.1/keys',
      'https://192.168.1.1/keys',
      'https://169.254.169.254/keys',
      'https://100.64.0.1/keys',
      'https://0.0.0.0/keys',
      'https://[::1]/keys',
      'https://[::]/keys',
      'https://[fe80::1]/keys',
      'https://[fd00::1]/keys',
      'https://[::ffff:10.0.0.1]/keys',
      'not an address'
    ]) {
      expect(isSafeUrl(url)).toBe(false);
    }
  });

  test('a public IP next to a private range stays safe', () => {
    for (const url of [
      'https://172.15.0.1/keys',
      'https://172.32.0.1/keys',
      'https://100.63.0.1/keys',
      'https://100.128.0.1/keys',
      'https://11.0.0.1/keys',
      'https://192.88.99.1/keys'
    ]) {
      expect(isSafeUrl(url)).toBe(true);
    }
  });
});

describe('Addresses the registries mark not globally reachable', () => {
  // The IANA IPv4 and IPv6 Special-Purpose Address Registries mark these
  // ranges as not globally reachable, so a key directory is never fetched
  // from one.
  test('a special-purpose IPv4 address is not safe', () => {
    for (const url of [
      'https://0.1.2.3/keys', // 0.0.0.0/8
      'https://192.0.0.1/keys', // 192.0.0.0/24 protocol assignments
      'https://192.0.2.5/keys', // 192.0.2.0/24 documentation
      'https://192.88.99.2/keys', // 192.88.99.2/32 6a44 relay
      'https://198.18.0.1/keys', // 198.18.0.0/15 benchmarking
      'https://198.19.255.1/keys', // 198.18.0.0/15 benchmarking
      'https://198.51.100.9/keys', // 198.51.100.0/24 documentation
      'https://203.0.113.9/keys', // 203.0.113.0/24 documentation
      'https://224.0.0.1/keys', // 224.0.0.0/4 multicast
      'https://239.255.255.255/keys', // 224.0.0.0/4 multicast
      'https://240.0.0.1/keys', // 240.0.0.0/4 reserved
      'https://255.255.255.255/keys' // limited broadcast
    ]) {
      expect(isSafeUrl(url)).toBe(false);
    }
  });

  test('an IPv6 address that embeds an internal IPv4 address is not safe',
    () => {
      for (const url of [
        'https://[64:ff9b::10.0.0.1]/keys', // NAT64 of a private address
        'https://[64:ff9b::192.168.1.1]/keys', // NAT64 of a private address
        'https://[2002:a00:1::1]/keys', // 6to4 of 10.0.0.1
        'https://[::10.0.0.1]/keys', // IPv4-compatible of a private address
        'https://[::ffff:0:10.0.0.1]/keys' // IPv4-translated private address
      ]) {
        expect(isSafeUrl(url)).toBe(false);
      }
    });

  test('a special-purpose IPv6 address is not safe', () => {
    for (const url of [
      'https://[100::1]/keys', // 100::/64 discard only
      'https://[2001:db8::1]/keys', // 2001:db8::/32 documentation
      'https://[2001::1]/keys', // 2001::/23 protocol assignments
      'https://[ff02::1]/keys', // ff00::/8 multicast
      'https://[64:ff9b:1::1]/keys', // 64:ff9b:1::/48 local-use translation
      'https://[3fff::1]/keys', // 3fff::/20 documentation
      'https://[5f00::1]/keys', // 5f00::/16 segment routing
      'https://[100:0:0:1::1]/keys' // 100:0:0:1::/64 dummy prefix
    ]) {
      expect(isSafeUrl(url)).toBe(false);
    }
  });

  test('an IPv4-mapped address is not safe whatever it carries', () => {
    // The registry marks the whole of ::ffff:0:0/96.
    expect(isSafeUrl('https://[::ffff:8.8.8.8]/keys')).toBe(false);
    expect(isGloballyReachableAddress('::ffff:8.8.8.8')).toBe(false);
  });

  test('isGloballyReachableAddress classifies a resolved address', () => {
    // The client checks the address a name resolves to, which is a plain IP.
    expect(isGloballyReachableAddress('8.8.8.8')).toBe(true);
    expect(isGloballyReachableAddress('2001:4860:4860::8888')).toBe(true);
    expect(isGloballyReachableAddress('10.0.0.1')).toBe(false);
    expect(isGloballyReachableAddress('169.254.169.254')).toBe(false);
    expect(isGloballyReachableAddress('198.18.0.1')).toBe(false);
    expect(isGloballyReachableAddress('127.0.0.1')).toBe(false);
    expect(isGloballyReachableAddress('::1')).toBe(false);
    expect(isGloballyReachableAddress('fd00::1')).toBe(false);
    expect(isGloballyReachableAddress('64:ff9b::10.0.0.1')).toBe(false);
    expect(isGloballyReachableAddress('not an address')).toBe(false);
  });

  test('a 6to4 or NAT64 address of a public IPv4 stays safe', () => {
    // The embedded IPv4 address is the one connected to, so where it is
    // globally reachable the address is too.
    expect(isGloballyReachableAddress('64:ff9b::8.8.8.8')).toBe(true);
    expect(isGloballyReachableAddress('2002:808:808::1')).toBe(true);
  });
});

describe('Addresses that are https with no user information', () => {
  test('https with no user information passes', () => {
    expect(isHttpsWithoutUserInfo('https://10.0.0.1/keys')).toBe(true);
    expect(isHttpsWithoutUserInfo('https://agent.example')).toBe(true);
  });

  test('an empty user part fails, and an @ after the authority passes', () => {
    expect(isHttpsWithoutUserInfo('https://@agent.example/keys')).toBe(false);
    expect(isHttpsWithoutUserInfo('https://:@agent.example/keys')).toBe(false);
    expect(isHttpsWithoutUserInfo('https://agent.example/@keys?a=@')).toBe(true);
  });

  test('http, user information or a bad address fails', () => {
    expect(isHttpsWithoutUserInfo('http://agent.example')).toBe(false);
    expect(isHttpsWithoutUserInfo('https://user@agent.example')).toBe(false);
    expect(isHttpsWithoutUserInfo('https://user:pass@agent.example')).toBe(false);
    expect(isHttpsWithoutUserInfo('not an address')).toBe(false);
  });

  test.each(['\u0001https://', 'ht\ttps://'])(
    'user information fails after %j, which a URL parser reads as https', (start) => {
      expect(isHttpsWithoutUserInfo(start + 'agent.example/keys')).toBe(true);
      expect(isHttpsWithoutUserInfo(start + 'user@agent.example/keys')).toBe(false);
      expect(isHttpsWithoutUserInfo(start + ':pass@agent.example/keys')).toBe(false);
    });
});
