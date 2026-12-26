export const HMAC_SHA256: "hmac-sha256";
/**
 * The RFC 7638 thumbprint of a JWK, which a signature's `keyid` may name in
 * place of the key's own `kid`. The OKP, EC and RSA key types each have their
 * own required members; any other type returns null.
 *
 * @param {object} jwk The key.
 * @returns {string|null} The base64url SHA-256 of the key's canonical form, or
 * null where the key type has no thumbprint here.
 */
export function jwkThumbprint(jwk: object): string | null;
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
export function resolveAlgorithm(key: object, signatureAlgorithm: string | null): {
    name: string;
    supported: boolean;
};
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
export function verify(algorithm: string, base: Buffer, signature: Buffer, jwk: object): boolean;
