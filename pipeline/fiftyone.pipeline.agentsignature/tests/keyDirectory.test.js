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

const { parseDirectory, findKey, isValidAt } = require('../keyDirectory');

// The directory the parity harness serves for the agent, holding the RFC 9421
// appendix B.1.4 Ed25519 test key.
const PARITY_DIRECTORY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}],"purpose":"parity"}';
const THUMBPRINT = 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U';

describe('Key directory parsing', () => {
  test('reads the parity directory and its one key', () => {
    const directory = parseDirectory(PARITY_DIRECTORY);
    expect(directory).not.toBeNull();
    expect(directory.purpose).toBe('parity');
    expect(directory.keys).toHaveLength(1);
    const key = directory.keys[0];
    expect(key.kty).toBe('OKP');
    expect(key.crv).toBe('Ed25519');
    expect(key.x).toBe('JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs');
    expect(key.kid).toBe('test-key-ed25519');
    expect(key.thumbprint).toBe(THUMBPRINT);
  });

  test('a directory with no keys, or a key with no type, is unreadable', () => {
    expect(parseDirectory('{"keys":[]}')).toBeNull();
    expect(parseDirectory('{}')).toBeNull();
    expect(parseDirectory('{"keys":[{"kid":"x"}]}')).toBeNull();
    expect(parseDirectory('not json')).toBeNull();
  });

  test('reads times given in milliseconds as seconds', () => {
    const directory = parseDirectory(
      '{"keys":[{"kty":"OKP","crv":"Ed25519","x":"AA","nbf":1700000000000,"exp":"1700003600"}]}');
    const key = directory.keys[0];
    expect(key.notBefore).toBe(1700000000);
    expect(key.expires).toBe(1700003600);
  });
});

describe('Finding a key by its keyid', () => {
  const directory = parseDirectory(PARITY_DIRECTORY);

  test('matches the thumbprint a keyid carries', () => {
    expect(findKey(directory, THUMBPRINT)).toBe(directory.keys[0]);
  });

  test('matches a kid where the keyid is one', () => {
    expect(findKey(directory, 'test-key-ed25519')).toBe(directory.keys[0]);
  });

  test('finds no key for an unknown or empty keyid', () => {
    expect(findKey(directory, 'withdrawn')).toBeNull();
    expect(findKey(directory, '')).toBeNull();
  });
});

describe('Key validity at a time', () => {
  test('a key with no times is always valid', () => {
    expect(isValidAt({ notBefore: null, expires: null }, 1700000000)).toBe(true);
  });

  test('a key is invalid before its not-before and after its expiry', () => {
    const key = { notBefore: 100, expires: 200 };
    expect(isValidAt(key, 150)).toBe(true);
    expect(isValidAt(key, 100)).toBe(true);
    expect(isValidAt(key, 200)).toBe(true);
    expect(isValidAt(key, 50)).toBe(false);
    expect(isValidAt(key, 250)).toBe(false);
  });
});

describe('The top level of a key directory', () => {
  test('keeps the signature_agent field', () => {
    const directory = parseDirectory(PARITY_DIRECTORY.replace(
      '"purpose"', '"signature_agent":"https://agent.parity.test","purpose"'));
    expect(directory.signatureAgent).toBe('https://agent.parity.test');
    expect(parseDirectory(PARITY_DIRECTORY).signatureAgent).toBeNull();
  });
});

describe('How deep a key directory may be nested', () => {
  // The document with an array nested so that it has `levels` levels in all,
  // the object that holds everything being the first.
  const nested = (levels) => PARITY_DIRECTORY.slice(0, -1) + ',"x":' +
    '['.repeat(levels - 1) + ']'.repeat(levels - 1) + '}';
  const read = (json) => parseDirectory(json);

  test('64 levels are read, and 65 are not', () => {
    expect(read(nested(64))).not.toBeNull();
    expect(read(nested(65))).toBeNull();
  });

  test('any depth past that is unreadable and throws nothing', () => {
    expect(read(nested(100000))).toBeNull();
  });

  test('brackets inside text are not levels', () => {
    expect(read(PARITY_DIRECTORY.replace(
      '"parity"', JSON.stringify('"\\' + '['.repeat(100))))).not.toBeNull();
  });
});
