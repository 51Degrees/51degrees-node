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

const { isSafeUrl, isHttpsWithoutUserInfo } = require('../addressSafety');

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
      'https://[::ffff:8.8.8.8]/keys'
    ]) {
      expect(isSafeUrl(url)).toBe(true);
    }
  });
});

describe('Addresses that are https with no user information', () => {
  test('https with no user information passes', () => {
    expect(isHttpsWithoutUserInfo('https://10.0.0.1/keys')).toBe(true);
    expect(isHttpsWithoutUserInfo('https://agent.example')).toBe(true);
  });

  test('http, user information or a bad address fails', () => {
    expect(isHttpsWithoutUserInfo('http://agent.example')).toBe(false);
    expect(isHttpsWithoutUserInfo('https://user@agent.example')).toBe(false);
    expect(isHttpsWithoutUserInfo('https://user:pass@agent.example')).toBe(false);
    expect(isHttpsWithoutUserInfo('not an address')).toBe(false);
  });
});
