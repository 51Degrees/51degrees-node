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
const { tryBuildCandidates } = require('../signatureInput');

// A Signature header whose one member carries sixty-four bytes under 'sig1'.
const signatureHeader = (label) =>
  tryParseDictionary((label || 'sig1') + '=:' +
    Buffer.alloc(64, 1).toString('base64') + ':').value;

const inputHeader = (text) => tryParseDictionary(text).value;

describe('Signature candidate building', () => {
  test('pairs a Signature-Input member with its Signature member', () => {
    const input = inputHeader('sig1=("@authority" "@method");' +
      'created=1700000000;expires=1700003600;keyid="abc";' +
      'tag="web-bot-auth";alg="ed25519";nonce="n1"');
    const result = tryBuildCandidates(input, signatureHeader());
    expect(result.found).toBe(true);
    expect(result.value).toHaveLength(1);

    const candidate = result.value[0];
    expect(candidate.label).toBe('sig1');
    expect(candidate.tag).toBe('web-bot-auth');
    expect(candidate.keyId).toBe('abc');
    expect(candidate.algorithm).toBe('ed25519');
    expect(candidate.nonce).toBe('n1');
    expect(candidate.created).toBe(1700000000);
    expect(candidate.expires).toBe(1700003600);
    expect(candidate.coveredComponents).toHaveLength(2);
    expect(candidate.signature).toHaveLength(64);
    expect(candidate.signatureParams).toContain('tag="web-bot-auth"');
  });

  test('builds a candidate whose tag is not web-bot-auth', () => {
    // The caller decides what counts. Building keeps every tagged signature.
    const result = tryBuildCandidates(
      inputHeader('sig1=("@a");tag="other"'), signatureHeader());
    expect(result.found).toBe(true);
    expect(result.value[0].tag).toBe('other');
  });

  test('leaves created and expires null when they are absent', () => {
    const result = tryBuildCandidates(
      inputHeader('sig1=("@a");tag="web-bot-auth"'), signatureHeader());
    expect(result.found).toBe(true);
    expect(result.value[0].created).toBeNull();
    expect(result.value[0].expires).toBeNull();
  });

  test.each([
    ['a label is in Signature-Input but not Signature',
      'sig1=("@a")', 'other=:AAA=:'],
    ['the two headers hold different numbers of signatures',
      'sig1=("@a")', 'sig1=:AAA=:,sig2=:AAA=:'],
    ['the Signature member is not a byte sequence',
      'sig1=("@a")', 'sig1=42'],
    ['the Signature-Input member is not an inner list',
      'sig1="x"', 'sig1=:AAA=:']
  ])('reports malformed when %s', (name, inputText, signatureText) => {
    const result = tryBuildCandidates(
      inputHeader(inputText), inputHeader(signatureText));
    expect(result.found).toBe(false);
  });

  test('reports malformed when the Signature-Input header is empty', () => {
    const result = tryBuildCandidates(
      inputHeader(''), signatureHeader());
    expect(result.found).toBe(false);
  });
});
