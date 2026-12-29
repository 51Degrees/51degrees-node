/**
 * Read the Signature-Agent header, whose members say where each agent's keys
 * are. A member is either the common `label="https://origin"` directory form,
 * a `jwks_uri` or `cimd` member fetched exactly as given, or a directory
 * carried inline in a `data:` URI. The older drafts allowed a bare quoted
 * string with no label, read only where `allowLegacyForm` is set.
 *
 * @param {string} header The header value.
 * @param {boolean} allowLegacyForm Whether to read the bare quoted string form.
 * @param {Function} [readDictionary] The request's dictionary reader.
 * @returns {Array<{label: string, value: string, agentType: string,
 * keyUrl: (string|null), inlineDirectory: (Buffer|null)}>|null} The members, or
 * null where the header, or any member of it, cannot be read, which the element
 * reports as the Malformed reason.
 */
export function parseSignatureAgents(header: string, allowLegacyForm: boolean, readDictionary?: Function): Array<{
    label: string;
    value: string;
    agentType: string;
    keyUrl: (string | null);
    inlineDirectory: (Buffer | null);
}> | null;
export const AGENT_TYPE_DIRECTORY: "directory";
export const AGENT_TYPE_JWKS_URI: "jwks_uri";
export const AGENT_TYPE_CIMD: "cimd";
export const DIRECTORY_PATH: "/.well-known/http-message-signatures-directory";
export const DIRECTORY_MEDIA_TYPE: "application/http-message-signatures-directory+json";
