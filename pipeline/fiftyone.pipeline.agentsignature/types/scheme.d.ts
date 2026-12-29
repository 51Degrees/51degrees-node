export const SCHEME_KEYS: string[];
export const GATEWAY_KEYS: string[];
/**
 * The scheme a request's signature is checked with. RFC 9112 section 3.3 has a
 * server use the scheme its configuration fixes, or the one a trusted gateway
 * gives, and otherwise the scheme of the connection.
 *
 * @param {(key: string) => *} get Reads an evidence value.
 * @param {object} settings How the element is set up.
 * @param {string|null} settings.fixedScheme The scheme every request to the site
 * has, or null where none is set.
 * @param {boolean} settings.trustForwardedEvidence Whether the gateway's headers
 * count.
 * @param {boolean} forwarded Whether the signature is one a trusted service
 * moved into the query, which describes a request to another server.
 * @returns {string|null} 'http' or 'https', or null where it is not known.
 */
export function requestScheme(get: (key: string) => any, settings: {
    fixedScheme: string | null;
    trustForwardedEvidence: boolean;
}, forwarded: boolean): string | null;
