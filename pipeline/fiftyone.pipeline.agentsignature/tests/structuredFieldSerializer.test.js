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

const { tryParseDictionary } = require('../structuredFieldParser');
const {
  serializeMember,
  serializeItem
} = require('../structuredFieldSerializer');

// Serialise the value of the single dictionary member under key 'a'.
const itemValue = (text) =>
  serializeItem(tryParseDictionary('a=' + text).value.tryGetValue('a')
    .value.item);

// Serialise the whole member value under key 'sig1'.
const member = (text) =>
  serializeMember(tryParseDictionary('sig1=' + text).value
    .tryGetValue('sig1').value);

describe('Structured field serializer', () => {
  test('writes a Signature-Input member in the strict RFC 8941 form', () => {
    const value = '("@authority" "@method");created=1700000000;' +
      'keyid="abc";tag="web-bot-auth";alg="ed25519"';
    expect(member(value)).toBe(value);
  });

  test('collapses extra spaces inside an inner list to single spaces', () => {
    // RFC 9421 rebuilds the signature base from the strict form, so a signer
    // who wrote extra spaces still verifies.
    expect(member('("@a"   "@b")')).toBe('("@a" "@b")');
  });

  test('writes a true parameter as its key alone', () => {
    expect(member('("@a");x')).toBe('("@a");x');
  });

  test('writes a byte sequence with its base64 padding', () => {
    expect(itemValue(':dGVzdA==:')).toBe(':dGVzdA==:');
  });

  test.each([
    ['42', '42'],
    ['-7', '-7'],
    ['1.5', '1.5'],
    ['1.200', '1.2'],
    ['1.0', '1.0'],
    ['1.250', '1.25'],
    ['1.125', '1.125'],
    ['-2.500', '-2.5']
  ])('writes the number %s as %s', (input, expected) => {
    expect(itemValue(input)).toBe(expected);
  });

  test('escapes the quote and backslash in a string', () => {
    // The dictionary value a="x\"y\\z" parses to x"y\z and writes back the
    // same way.
    const parsed = tryParseDictionary('a="x\\"y\\\\z"');
    expect(parsed.found).toBe(true);
    expect(serializeItem(parsed.value.tryGetValue('a').value.item))
      .toBe('"x\\"y\\\\z"');
  });
});
