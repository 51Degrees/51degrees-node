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

const {
  tryParseDictionary,
  tryParseItem
} = require('../structuredFieldParser');
const { SfToken, SfDecimal } = require('../structuredField');

describe('Structured field parser, dictionary', () => {
  test('reads a Signature-Input member as an inner list with its parameters',
    () => {
      const input = 'sig1=("@authority" "@method");created=1700000000;' +
        'keyid="abc";tag="web-bot-auth";alg="ed25519"';
      const result = tryParseDictionary(input);
      expect(result.found).toBe(true);

      const found = result.value.tryGetValue('sig1');
      expect(found.found).toBe(true);

      const member = found.value;
      expect(member.isInnerList).toBe(true);
      expect(member.innerList).toHaveLength(2);
      expect(member.innerList[0].value).toBe('@authority');
      expect(member.innerList[1].value).toBe('@method');
      expect(member.getStringParameter('tag')).toBe('web-bot-auth');
      expect(member.getStringParameter('keyid')).toBe('abc');
      expect(member.getStringParameter('alg')).toBe('ed25519');
      expect(member.tryGetLongParameter('created'))
        .toEqual({ found: true, value: 1700000000 });
    });

  test('reads a Signature member as a byte sequence', () => {
    const result = tryParseDictionary('sig1=:dGVzdA==:');
    expect(result.found).toBe(true);

    const member = result.value.tryGetValue('sig1').value;
    expect(member.isInnerList).toBe(false);
    expect(Buffer.isBuffer(member.item.value)).toBe(true);
    expect(member.item.value.toString()).toBe('test');
  });

  test('ignores pad bits that are not zero on a byte sequence', () => {
    // RFC 8941 section 4.2.7 says a parser should not fail on them.
    for (const text of ['a=:/x==:', 'a=:/x:']) {
      const result = tryParseDictionary(text);
      expect(result.found).toBe(true);
      expect(result.value.tryGetValue('a').value.item.value)
        .toEqual(Buffer.from([0xff]));
    }
  });

  test('adds the missing base64 padding back on a byte sequence', () => {
    // RFC 8941 section 4.2.7 says a parser should not fail when the padding
    // is absent.
    const result = tryParseDictionary('sig1=:dGVzdA:');
    expect(result.found).toBe(true);
    expect(result.value.tryGetValue('sig1').value.item.value.toString())
      .toBe('test');
  });

  test('reads an empty field value as an empty dictionary', () => {
    const result = tryParseDictionary('');
    expect(result.found).toBe(true);
    expect(result.value.count).toBe(0);
  });

  test('reads a member written without a value as boolean true', () => {
    const result = tryParseDictionary('a;x=1');
    expect(result.found).toBe(true);
    const member = result.value.tryGetValue('a').value;
    expect(member.item.value).toBe(true);
    expect(member.tryGetLongParameter('x')).toEqual({ found: true, value: 1 });
  });

  test('reads a token value as a token, not a string', () => {
    const result = tryParseDictionary('a=foo');
    const value = result.value.tryGetValue('a').value.item.value;
    expect(value).toBeInstanceOf(SfToken);
    expect(value.value).toBe('foo');
  });

  test('reads a decimal value as a decimal, not a whole number', () => {
    const result = tryParseDictionary('a=1.5');
    expect(result.found).toBe(true);
    const value = result.value.tryGetValue('a').value.item.value;
    expect(value).toBeInstanceOf(SfDecimal);
    expect(value.value).toBe(1.5);
  });

  test('keeps the last value when a key is repeated', () => {
    const result = tryParseDictionary('a=1,a=2');
    expect(result.value.count).toBe(1);
    expect(result.value.tryGetValue('a').value.item.value).toBe(2);
  });

  test('keeps the last value when a parameter key is repeated', () => {
    const result = tryParseDictionary('a=1;t="x";t="y"');
    expect(result.value.tryGetValue('a').value.getStringParameter('t'))
      .toBe('y');
  });

  test.each([
    ['a trailing comma', 'a=1,'],
    ['an unterminated string', 'a="x'],
    ['a space inside a byte sequence', 'a=:dG Vz:'],
    ['an unterminated byte sequence', 'a=:dGVz'],
    ['padding inside a byte sequence', 'a=:dG==dG==:'],
    ['more padding than a byte sequence can have', 'a=:d===:'],
    ['an unterminated inner list', 'a=("x"'],
    ['a lone minus sign', 'a=-'],
    ['an integer over fifteen digits', 'a=1234567890123456'],
    ['a control character in a string', 'a="x\u0001y"'],
    ['a member with no key', '=1']
  ])('reports %s as unreadable', (name, input) => {
    expect(tryParseDictionary(input).found).toBe(false);
  });

  test('reports a null field value as unreadable', () => {
    expect(tryParseDictionary(null).found).toBe(false);
    expect(tryParseDictionary(undefined).found).toBe(false);
  });
});

describe('Structured field parser, single item', () => {
  test('reads the quoted string form of the Signature-Agent header', () => {
    const result = tryParseItem('"https://signer.example"');
    expect(result.found).toBe(true);
    expect(result.value.value).toBe('https://signer.example');
  });

  test('reads a token item', () => {
    const result = tryParseItem('web-bot-auth');
    expect(result.found).toBe(true);
    expect(result.value.value).toBeInstanceOf(SfToken);
    expect(result.value.value.value).toBe('web-bot-auth');
  });

  test('reports trailing text after an item as unreadable', () => {
    expect(tryParseItem('"a" "b"').found).toBe(false);
  });
});
