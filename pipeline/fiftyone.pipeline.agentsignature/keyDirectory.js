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

const { parseJson } = require('./jsonDocument');
const { jwkThumbprint } = require('./verify');

// A time above this many seconds is read as milliseconds, since no plausible
// Unix-seconds time reaches it. The seconds a directory may carry are bounded
// by the range a four-digit year allows.
const MILLISECOND_THRESHOLD = 100000000000;
const EARLIEST_UNIX_SECONDS = -62135596800;
const LATEST_UNIX_SECONDS = 253402300799;

/**
 * Read a JWK time, which a directory may give as seconds or milliseconds, and
 * as a JSON number or a string. A time outside the range a four-digit year
 * allows is dropped rather than trusted.
 *
 * @param {*} value The JWK time value.
 * @param {Function} onMilliseconds Called where the time was in milliseconds.
 * @returns {number|null} The time in seconds, or null where it is unreadable.
 */
function readTime (value, onMilliseconds) {
  if (value === undefined || value === null) {
    return null;
  }
  let seconds;
  if (typeof value === 'number') {
    seconds = value;
  } else if (typeof value === 'string' && value.trim() !== '') {
    seconds = Number(value);
  } else {
    return null;
  }
  if (!Number.isFinite(seconds)) {
    return null;
  }
  seconds = Math.trunc(seconds);
  if (seconds > MILLISECOND_THRESHOLD) {
    seconds = Math.trunc(seconds / 1000);
    onMilliseconds();
  }
  if (seconds < EARLIEST_UNIX_SECONDS || seconds > LATEST_UNIX_SECONDS) {
    return null;
  }
  return seconds;
}

const stringOrNull = (value) => (typeof value === 'string' ? value : null);

/**
 * Read one key. A key must name its type, so a member that does not is dropped.
 *
 * @param {*} source The key member from the directory.
 * @param {Function} onMilliseconds Called where a time was in milliseconds.
 * @returns {object|null} The key, or null where it cannot be read.
 */
function parseKey (source, onMilliseconds) {
  if (source === null || typeof source !== 'object') {
    return null;
  }
  const kty = stringOrNull(source.kty);
  if (kty === null || kty === '') {
    return null;
  }
  // Every member is named here, the thumbprint too, because one added to the
  // object afterwards takes more room.
  const key = {
    kty,
    kid: stringOrNull(source.kid),
    alg: stringOrNull(source.alg),
    crv: stringOrNull(source.crv),
    x: stringOrNull(source.x),
    y: stringOrNull(source.y),
    n: stringOrNull(source.n),
    e: stringOrNull(source.e),
    notBefore: readTime(source.nbf, onMilliseconds),
    expires: readTime(source.exp, onMilliseconds),
    thumbprint: ''
  };
  key.thumbprint = jwkThumbprint(keyToJwk(key)) || '';
  return key;
}

/**
 * Read a key directory from its JSON text. A directory must hold at least one
 * key that names its type, or it is unreadable.
 *
 * @param {string} json The directory's JSON text.
 * @returns {{ keys: object[], purpose: (string|null),
 * signatureAgent: (string|null), timesInMilliseconds: boolean }|null} The
 * directory, and whether any key time in it was in milliseconds, or null where
 * it cannot be read.
 */
function parseDirectory (json) {
  const root = parseJson(json);
  if (root === null || typeof root !== 'object' || !Array.isArray(root.keys)) {
    return null;
  }
  let timesInMilliseconds = false;
  const onMilliseconds = () => { timesInMilliseconds = true; };
  const keys = root.keys.map((source) => parseKey(source, onMilliseconds))
    .filter((key) => key !== null);
  if (keys.length === 0) {
    return null;
  }
  return {
    keys,
    purpose: stringOrNull(root.purpose),
    signatureAgent: stringOrNull(root.signature_agent),
    timesInMilliseconds
  };
}

/**
 * The key a `keyid` names, matched first against each key's thumbprint and then
 * against each key's `kid`, because the protocol draft carries the thumbprint in
 * `keyid` while some directories also use it as the `kid`.
 *
 * @param {{ keys: object[] }} directory The directory to search.
 * @param {string} keyId The keyid to match.
 * @returns {object|null} The key, or null where none matches.
 */
function findKey (directory, keyId) {
  if (!keyId) {
    return null;
  }
  const byThumbprint = directory.keys.find((key) => key.thumbprint === keyId);
  if (byThumbprint !== undefined) {
    return byThumbprint;
  }
  const byKid = directory.keys.find((key) => key.kid === keyId);
  return byKid === undefined ? null : byKid;
}

/**
 * Whether `key` is valid at `seconds`, being after its not-before where it has
 * one and not after its expiry where it has one.
 *
 * @param {{ notBefore: (number|null), expires: (number|null) }} key The key.
 * @param {number} seconds The time to test, in seconds since the Unix epoch.
 * @returns {boolean} Whether the key is valid then.
 */
function isValidAt (key, seconds) {
  if (key.notBefore !== null && key.notBefore !== undefined && seconds < key.notBefore) {
    return false;
  }
  if (key.expires !== null && key.expires !== undefined && seconds > key.expires) {
    return false;
  }
  return true;
}

/**
 * The JWK the verifier imports, built from a directory key's members, leaving
 * out the members the key did not carry.
 *
 * @param {object} key A key from {@link parseDirectory}.
 * @returns {object} The JWK built from the key's members.
 */
function keyToJwk (key) {
  const jwk = { kty: key.kty };
  if (key.crv !== null) jwk.crv = key.crv;
  if (key.x !== null) jwk.x = key.x;
  if (key.y !== null) jwk.y = key.y;
  if (key.n !== null) jwk.n = key.n;
  if (key.e !== null) jwk.e = key.e;
  if (key.alg !== null) jwk.alg = key.alg;
  return jwk;
}

module.exports = {
  parseDirectory,
  findKey,
  isValidAt,
  keyToJwk
};
