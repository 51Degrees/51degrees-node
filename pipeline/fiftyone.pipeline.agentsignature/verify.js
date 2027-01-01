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

const crypto = require('crypto');

// The three algorithms this element verifies, by their RFC 9421 registry
// names, as the .NET package names them. Web Bot Auth signs with Ed25519; the
// other two are verified for parity with the other packages.
const ED25519 = 'ed25519';
const RSA_PSS_SHA512 = 'rsa-pss-sha512';
const ECDSA_P256_SHA256 = 'ecdsa-p256-sha256';
const HMAC_SHA256 = 'hmac-sha256';

// The sizes of RSA key verified, in bits, the same as in the other packages.
const MIN_RSA_MODULUS_BITS = 2048;
const MAX_RSA_MODULUS_BITS = 8192;

// The public exponents of an RSA key that is verified:
// an odd value from 3 to 2^31 - 1, written in at most four bytes.
const MIN_RSA_EXPONENT = 3;
const MAX_RSA_EXPONENT = 2147483647;
const MAX_RSA_EXPONENT_BYTES = 4;

// The length of each coordinate of a P-256 key, in bytes.
const P256_COORDINATE_BYTES = 32;

/**
 * The RFC 7638 thumbprint of a JWK, which a signature's `keyid` may name in
 * place of the key's own `kid`. The OKP, EC and RSA key types each have their
 * own required members; any other type returns null.
 *
 * @param {object} jwk The key.
 * @returns {string|null} The base64url SHA-256 of the key's canonical form, or
 * null where the key type has no thumbprint here.
 */
function jwkThumbprint (jwk) {
  if (jwk === null || typeof jwk !== 'object') {
    return null;
  }
  // The required members only, in lexicographic order, with no whitespace, as
  // RFC 7638 section 3.2 sets out, which differ by key type.
  let canonical;
  if (jwk.kty === 'OKP') {
    if (typeof jwk.crv !== 'string' || typeof jwk.x !== 'string') {
      return null;
    }
    canonical = JSON.stringify({ crv: jwk.crv, kty: 'OKP', x: jwk.x });
  } else if (jwk.kty === 'EC') {
    if (typeof jwk.crv !== 'string' || typeof jwk.x !== 'string' ||
        typeof jwk.y !== 'string') {
      return null;
    }
    canonical = JSON.stringify({ crv: jwk.crv, kty: 'EC', x: jwk.x, y: jwk.y });
  } else if (jwk.kty === 'RSA') {
    if (typeof jwk.e !== 'string' || typeof jwk.n !== 'string') {
      return null;
    }
    canonical = JSON.stringify({ e: jwk.e, kty: 'RSA', n: jwk.n });
  } else {
    return null;
  }
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('base64url');
}

/**
 * The algorithm a key names, by its RFC 9421 registry name, or null where the
 * key does not settle one on its own. A key may name a JOSE algorithm, which
 * RFC 7518 and RFC 8037 register under different names, or name its type and
 * curve. An RSA key on its own does not say which RSA algorithm it is for, so
 * the signature has to.
 *
 * @param {object} key The key.
 * @returns {string|null} The algorithm name, or null where the key names none.
 */
function algorithmOfKey (key) {
  if (typeof key.alg === 'string' && key.alg !== '') {
    switch (key.alg.toUpperCase()) {
      case 'EDDSA': return ED25519;
      case 'PS512': return RSA_PSS_SHA512;
      case 'ES256': return ECDSA_P256_SHA256;
      case 'HS256': return HMAC_SHA256;
      default: return key.alg.toLowerCase();
    }
  }
  switch (key.kty) {
    case 'OKP':
      return key.crv === 'Ed25519'
        ? ED25519
        : (typeof key.crv === 'string' ? key.crv.toLowerCase() : null);
    case 'EC': {
      // The name of a curve has a case, so a key with P-256 written in another
      // case is one that cannot be read, which the check finds.
      const curve = typeof key.crv === 'string' ? key.crv.toLowerCase() : null;
      return curve === 'p-256' ? ECDSA_P256_SHA256 : curve;
    }
    case 'oct':
      return HMAC_SHA256;
    default:
      return null;
  }
}

/**
 * The algorithm the signature is checked with, and whether this element
 * supports it. The key and the signature may each name an algorithm; where
 * both do and they differ there is nothing safe to check with, and where
 * neither does the algorithm is unknown.
 *
 * @param {object} key The key, as a directory key or a JWK.
 * @param {string|null} signatureAlgorithm The `alg` the signature named, or
 * null where it named none.
 * @returns {{name: string, supported: boolean}} The algorithm name to report,
 * and whether it is verified.
 */
function resolveAlgorithm (key, signatureAlgorithm) {
  if (key === null || typeof key !== 'object') {
    return { name: '', supported: false };
  }
  const fromKey = algorithmOfKey(key);
  const fromSignature = (signatureAlgorithm === null ||
    signatureAlgorithm === undefined || signatureAlgorithm === '')
    ? null
    : signatureAlgorithm.toLowerCase();
  if (fromKey !== null && fromSignature !== null && fromKey !== fromSignature) {
    return { name: fromSignature, supported: false };
  }
  const chosen = fromSignature !== null ? fromSignature : fromKey;
  if (chosen === null) {
    return { name: key.alg || key.kty || '', supported: false };
  }
  return { name: chosen, supported: isSupported(chosen) };
}

/**
 * Whether this element verifies signatures made with the named algorithm.
 *
 * @param {string} algorithm The RFC 9421 registry name.
 * @returns {boolean} True when the algorithm is one of the three.
 */
function isSupported (algorithm) {
  return algorithm === ED25519 ||
    algorithm === RSA_PSS_SHA512 ||
    algorithm === ECDSA_P256_SHA256;
}

/**
 * The size of an RSA key in bits, or zero where it cannot be read.
 *
 * @param {object} key The public key object.
 * @returns {number} The modulus length in bits, or zero.
 */
function modulusLength (key) {
  const details = key.asymmetricKeyDetails;
  return details && typeof details.modulusLength === 'number'
    ? details.modulusLength
    : 0;
}

/**
 * Whether a member of a P-256 key is a coordinate of the length RFC 7518
 * sections 6.2.1.2 and 6.2.1.3 give it, which is exactly 32 bytes. A key with
 * one of any other length cannot be read.
 *
 * @param {string} value The base64url text of the coordinate.
 * @returns {boolean} Whether the coordinate has the right length.
 */
function isP256Coordinate (value) {
  return Buffer.from(value, 'base64url').length === P256_COORDINATE_BYTES;
}

/**
 * Whether the modulus of an RSA key is written as RFC 7518 section 6.3.1.1
 * has it, in the fewest bytes that hold it, so with no zero byte in front. A
 * key with one written any other way cannot be read.
 *
 * @param {string} value The base64url text of the modulus.
 * @returns {boolean} Whether the modulus has no zero byte in front.
 */
function isRsaModulus (value) {
  return Buffer.from(value, 'base64url')[0] !== 0;
}

/**
 * Whether the public exponent of an RSA key is one the element accepts, which
 * is an odd value from 3 to 2^31 - 1, written in one to four bytes.
 *
 * @param {string} value The base64url text of the public exponent.
 * @returns {boolean} Whether the public exponent is accepted.
 */
function isRsaExponent (value) {
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length === 0 || bytes.length > MAX_RSA_EXPONENT_BYTES) {
    return false;
  }
  const exponent = bytes.readUIntBE(0, bytes.length);
  return exponent % 2 === 1 &&
    exponent >= MIN_RSA_EXPONENT &&
    exponent <= MAX_RSA_EXPONENT;
}

/**
 * Whether `signature` is a valid `algorithm` signature of `base` under `jwk`.
 * False for any failure, including a key that cannot be read, because a
 * signature that cannot be checked has not been checked.
 *
 * @param {string} algorithm The algorithm from {@link resolveAlgorithm}.
 * @param {Buffer} base The signature base bytes.
 * @param {Buffer} signature The signature bytes.
 * @param {object} jwk The public key.
 * @returns {boolean} Whether the signature verifies.
 */
function verify (algorithm, base, signature, jwk) {
  if (jwk === null || typeof jwk !== 'object') {
    return false;
  }
  let key;
  try {
    key = crypto.createPublicKey({ format: 'jwk', key: jwk });
  } catch (error) {
    return false;
  }
  try {
    switch (algorithm) {
      case ED25519:
        // crypto.verify with a null algorithm checks an RSA key as PKCS#1, so
        // the key type is checked here: only an Ed25519 key verifies ed25519,
        // or a signature could be reported Verified under the wrong algorithm.
        if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519') {
          return false;
        }
        return crypto.verify(null, base, key, signature);
      case RSA_PSS_SHA512:
        // RFC 9421 section 3.3.1: SHA-512 for the hash and the MGF1, and a
        // salt the length of the hash. The key must be RSA, and of a size
        // and with a public exponent that are verified.
        if (jwk.kty !== 'RSA' || !isRsaModulus(jwk.n) ||
            !isRsaExponent(jwk.e) ||
            modulusLength(key) < MIN_RSA_MODULUS_BITS ||
            modulusLength(key) > MAX_RSA_MODULUS_BITS) {
          return false;
        }
        return crypto.verify('sha512', base, {
          key,
          padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
          saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
        }, signature);
      case ECDSA_P256_SHA256:
        // RFC 9421 section 3.3.4: the signature is the raw r and s values,
        // not the DER encoding node reads by default. The key must be an
        // EC key on the P-256 curve.
        if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' ||
            !isP256Coordinate(jwk.x) || !isP256Coordinate(jwk.y)) {
          return false;
        }
        return crypto.verify('sha256', base, {
          key,
          dsaEncoding: 'ieee-p1363'
        }, signature);
      default:
        return false;
    }
  } catch (error) {
    return false;
  }
}

module.exports = {
  HMAC_SHA256,
  jwkThumbprint,
  resolveAlgorithm,
  verify
};
