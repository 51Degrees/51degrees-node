/**
 * One signature offered by the request, being the pairing of a member of the
 * 'Signature-Input' header with the member of the 'Signature' header that
 * carries the same label.
 */
export class SignatureCandidate {
    /**
     * Construct a candidate from the two parsed header members.
     *
     * @param {string} label The label the two members share, for example
     * 'sig1'.
     * @param {import('./structuredField').SfMember} input The 'Signature-Input'
     * member, which holds an inner list.
     * @param {Buffer} signature The signature bytes from the 'Signature'
     * header.
     */
    constructor(label: string, input: import("./structuredField").SfMember, signature: Buffer);
    label: string;
    coveredComponents: import("./structuredField").SfItem[];
    signatureParams: string;
    signature: Buffer<ArrayBufferLike>;
    created: number;
    expires: number;
    keyId: string;
    tag: string;
    nonce: string;
    algorithm: string;
}
/**
 * Build the list of signatures the request offers, being every label that
 * appears in both headers with an inner list of covered components and a byte
 * sequence signature.
 *
 * @param {import('./structuredField').SfDictionary} input The parsed
 * 'Signature-Input' header.
 * @param {import('./structuredField').SfDictionary} signature The parsed
 * 'Signature' header.
 * @returns {{ found: boolean, value: SignatureCandidate[] }} The signatures
 * found, or found false when a label appears in one header without the other,
 * or a member is not of the shape the standard requires, which the element
 * reports as Malformed.
 */
export function tryBuildCandidates(input: import("./structuredField").SfDictionary, signature: import("./structuredField").SfDictionary): {
    found: boolean;
    value: SignatureCandidate[];
};
/**
 * Build the one signature a key directory response carries under the directory
 * tag. Only the label tagged for the directory is read: a label under any other
 * tag says nothing about the directory, so it is ignored, even where its own
 * signature cannot be read. The tag is a String, so the same text written as a
 * Token is another tag. The result says whether a directory-tagged label
 * was present and, where it was, the candidate for it, or a null value where
 * that label's signature could not be read.
 *
 * @param {import('./structuredField').SfDictionary} input The parsed
 * 'Signature-Input' header.
 * @param {import('./structuredField').SfDictionary|null} signature The parsed
 * 'Signature' header, or null where it is absent or could not be read.
 * @param {string} directoryTag The tag that marks a directory signature.
 * @returns {{ directory: boolean, value: SignatureCandidate|null }} Whether a
 * directory-tagged label was present, and its candidate, or a null value where
 * the directory label's signature could not be read.
 */
export function tryBuildDirectoryCandidate(input: import("./structuredField").SfDictionary, signature: import("./structuredField").SfDictionary | null, directoryTag: string): {
    directory: boolean;
    value: SignatureCandidate | null;
};
