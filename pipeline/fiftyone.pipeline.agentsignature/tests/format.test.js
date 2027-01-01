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

const { format, loggable } = require('../format');

describe('Text from a request or a response in a log line', () => {
  test.each([
    ['https://agent.example/a b?c=%20', 'https://agent.example/a b?c=%20'],
    ['a\\x0a', 'a\\\\x0a'],
    ['a\r\n\t\u0000\u007fb', 'a\\x0d\\x0a\\x09\\x00\\x7fb'],
    ['\u0085\u00a0\u00ad', '\\x85\\xa0\\xad'],
    ['\u200b\u2028\u202e\ufeff', '\\u200b\\u2028\\u202e\\ufeff'],
    ["https://10.0.0.1/x' could not be read. FAKE\n\\",
      'https://10.0.0.1/x\\x27 could not be read. FAKE\\x0a\\\\'],
    ['\ud800', '\\ud800'],
    ['\u{e0001}', '\\U000e0001'],
    ['caf\u00e9 \u{1f600}', 'caf\u00e9 \u{1f600}']
  ])('%j is written as %j', (text, expected) => {
    expect(loggable(text)).toBe(expected);
  });

  test('is cut after 200 characters', () => {
    expect(loggable('a'.repeat(200))).toBe('a'.repeat(200));
    expect(loggable('a'.repeat(201))).toBe('a'.repeat(200) + '...');
    expect(loggable('\n'.repeat(60))).toHaveLength(203);
  });

  test.each(['\n', '\\', "'", '\u200b', '\u{1f600}'])(
    'is cut before %j where its written form would pass 200 characters', (last) => {
      expect(loggable('a'.repeat(199) + last)).toBe('a'.repeat(199) + '...');
    });

  test('is put in a message as it is', () => {
    expect(format("'{0}' {1}", '{1}$&', 'x')).toBe("'{1}$&' x");
  });
});
