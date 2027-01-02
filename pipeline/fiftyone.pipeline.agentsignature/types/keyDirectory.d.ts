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
export function parseDirectory(json: string): {
    keys: object[];
    purpose: (string | null);
    signatureAgent: (string | null);
    timesInMilliseconds: boolean;
} | null;
/**
 * The key a `keyid` names, matched first against each key's thumbprint and then
 * against each key's `kid`, because the protocol draft carries the thumbprint in
 * `keyid` while some directories also use it as the `kid`.
 *
 * @param {{ keys: object[] }} directory The directory to search.
 * @param {string} keyId The keyid to match.
 * @returns {object|null} The key, or null where none matches.
 */
export function findKey(directory: {
    keys: object[];
}, keyId: string): object | null;
/**
 * Whether `key` is valid at `seconds`, being after its not-before where it has
 * one and not after its expiry where it has one.
 *
 * @param {{ notBefore: (number|null), expires: (number|null) }} key The key.
 * @param {number} seconds The time to test, in seconds since the Unix epoch.
 * @returns {boolean} Whether the key is valid then.
 */
export function isValidAt(key: {
    notBefore: (number | null);
    expires: (number | null);
}, seconds: number): boolean;
/**
 * The JWK the verifier imports, built from a directory key's members, leaving
 * out the members the key did not carry.
 *
 * @param {object} key A key from {@link parseDirectory}.
 * @returns {object} The JWK built from the key's members.
 */
export function keyToJwk(key: object): object;
