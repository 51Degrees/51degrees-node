import { trimWhitespace } from "./text";
export namespace HEADER_SOURCE {
    let prefix: string;
    let host: string;
    let protocol: string;
    let method: string;
    let path: string;
    let query: string;
}
export namespace QUERY_SOURCE {
    let prefix_1: string;
    export { prefix_1 as prefix };
    let host_1: string;
    export { host_1 as host };
    let protocol_1: string;
    export { protocol_1 as protocol };
    let method_1: string;
    export { method_1 as method };
    let path_1: string;
    export { path_1 as path };
    let query_1: string;
    export { query_1 as query };
}
/**
 * The authority a signature binds: the host without case or a default port.
 * The port is stripped only where it is empty or the scheme's own default, and
 * the port separator is searched for after the last `]` so an IPv6 host keeps
 * its colons. Where the scheme is not known, neither is its default port, so a
 * host with the default port of either scheme gives no authority.
 *
 * @param {string} host The host, optionally with a port.
 * @param {string|null} scheme The scheme, 'http' or 'https', or null where it
 * is not known.
 * @returns {string|null} The authority, or null where the host is absent or
 * has no name before the port, or where its port needs a scheme to settle it.
 */
export function buildAuthority(host: string, scheme: string | null): string | null;
/**
 * Build a resolver that reads a covered component's value from the request
 * evidence `get` reads, under `source`. A header read as a dictionary is
 * parsed once, however many of its members are covered.
 *
 * @param {(key: string) => (string|undefined)} get Reads an evidence value.
 * @param {object} source One of {@link HEADER_SOURCE} or {@link QUERY_SOURCE}.
 * @param {string|null} scheme The request's scheme, or null where it is not
 * known.
 * @param {Function} [readDictionary] The request's dictionary reader.
 * @returns {(component: import('./structuredField').SfItem) => (string|null)}
 * A function that resolves a component to its value, or null where the value
 * is not available, so the whole base cannot be built.
 */
export function componentResolver(get: (key: string) => (string | undefined), source: object, scheme: string | null, readDictionary?: Function): (component: import("./structuredField").SfItem) => (string | null);
/**
 * Build the RFC 9421 signature base for `candidate`, resolving each covered
 * component through `resolve`. A signature base is ASCII text, as RFC 9421
 * section 2.5 has it, so a component whose value holds any other character
 * cannot be rebuilt, and each character of the base is one byte. The length is
 * added up as each value is found and nothing is joined until it is known, so
 * a base over the size the element checks is not built, and the components
 * after the one that passes the limit are not read.
 *
 * @param {import('./signatureInput').SignatureCandidate} candidate The
 * signature whose base to build.
 * @param {Function} resolve Resolves a covered component to its value.
 * @returns {{ text: (string|null), tooLarge: boolean }} The signature base,
 * or null text where a component is repeated or cannot be resolved, or where
 * the base would hold more than MAX_SIGNATURE_BASE_BYTES, which `tooLarge`
 * says.
 */
export function buildSignatureBase(candidate: import("./signatureInput").SignatureCandidate, resolve: Function): {
    text: (string | null);
    tooLarge: boolean;
};
/**
 * Whether the covered components name one identifier more than once. RFC 9421
 * section 2.1 does not allow a component to be covered twice, so such a
 * signature is Malformed. Strict serializations are compared, so one identifier
 * spelled two legal ways is found.
 *
 * @param {import('./signatureInput').SignatureCandidate} candidate The
 * signature whose covered components to check.
 * @returns {boolean} Whether an identifier is covered more than once.
 */
export function coversAComponentTwice(candidate: import("./signatureInput").SignatureCandidate): boolean;
/**
 * The bytes a signature is checked over, being one for each character of the
 * base, because {@link buildSignatureBase} builds a base of ASCII alone.
 *
 * @param {string} base The signature base.
 * @returns {Buffer} The ASCII bytes of the base.
 */
export function asciiBytes(base: string): Buffer;
export { trimWhitespace };
