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

const crypto = require('crypto');

// The algorithm an Ed25519 key signs with. Web Bot Auth signs with Ed25519,
// which the key names through its curve. The signer may also name the algorithm
// in the signature; where it names a different one the signature cannot be
// trusted, so the algorithm is unsupported.
const ED25519 = 'ed25519';

/**
 * The RFC 7638 thumbprint of a JWK, which a signature's `keyid` may name in
 * place of the key's own `kid`. Only the OKP keys Web Bot Auth uses have one
 * here; any other key type returns null.
 *
 * @param {object} jwk The key.
 * @returns {string|null} The base64url SHA-256 of the key's canonical form, or
 * null where the key is not an OKP key.
 */
function jwkThumbprint (jwk) {
  if (jwk === null || typeof jwk !== 'object' || jwk.kty !== 'OKP') {
    return null;
  }
  if (typeof jwk.crv !== 'string' || typeof jwk.x !== 'string') {
    return null;
  }
  // The required members only, in lexicographic order, with no whitespace, as
  // RFC 7638 section 3.2 sets out.
  const canonical = JSON.stringify({ crv: jwk.crv, kty: 'OKP', x: jwk.x });
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('base64url');
}

/**
 * The algorithm the key verifies with, or null where it is one this element
 * does not support or the signature names a different one.
 *
 * @param {object} jwk The key.
 * @param {string|null} signatureAlgorithm The `alg` the signature named, or
 * null where it named none.
 * @returns {string|null} The algorithm name, or null where it is unsupported.
 */
function resolveAlgorithm (jwk, signatureAlgorithm) {
  if (jwk === null || typeof jwk !== 'object') {
    return null;
  }
  // Ed25519 is the one algorithm Web Bot Auth requires. The key names it through
  // its OKP curve, or a JOSE key may name it as EdDSA.
  const isEd25519 = (jwk.kty === 'OKP' && jwk.crv === 'Ed25519') ||
    jwk.alg === 'EdDSA' || jwk.alg === 'ed25519';
  if (!isEd25519) {
    return null;
  }
  if (signatureAlgorithm !== null &&
      signatureAlgorithm !== undefined &&
      signatureAlgorithm !== ED25519) {
    return null;
  }
  return ED25519;
}

/**
 * Whether `signature` is a valid `algorithm` signature of `base` under `jwk`.
 *
 * @param {string} algorithm The algorithm from {@link resolveAlgorithm}.
 * @param {Buffer} base The signature base bytes.
 * @param {Buffer} signature The signature bytes.
 * @param {object} jwk The public key.
 * @returns {boolean} Whether the signature verifies.
 */
function verify (algorithm, base, signature, jwk) {
  if (algorithm !== ED25519) {
    return false;
  }
  let key;
  try {
    key = crypto.createPublicKey({ format: 'jwk', key: jwk });
  } catch (error) {
    return false;
  }
  try {
    return crypto.verify(null, base, key, signature);
  } catch (error) {
    return false;
  }
}

module.exports = {
  jwkThumbprint,
  resolveAlgorithm,
  verify
};
