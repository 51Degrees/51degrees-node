/**
 * Writes the structures the parser produces back out in the one form RFC
 * 8941 section 4.1 allows, which the standard calls strict serialisation.
 * RFC 9421 has a verifier rebuild the signature base from this form rather
 * than from the text as the signer happened to write it, so that a signer
 * whose spelling differs in some legal detail, such as a space after a
 * parameter semicolon, still verifies.
 *
 * The inputs come from the parser, which only produces values RFC 8941 can
 * serialise, so the functions here return text rather than reporting
 * failure. A value outside what the standard can carry, which only a caller
 * other than the parser could supply, throws.
 */
/**
 * Serialise one dictionary member value with its parameters, leaving the key
 * out, as RFC 9421 section 2.1.2 puts on the signature base line of a
 * component covered with the 'key' parameter. A member written without a
 * value serialises as '?1' here even though the dictionary form writes it as
 * the bare key.
 *
 * @param {import('./structuredField').SfMember} member The member.
 * @returns {string} The member value as text.
 */
export function serializeMember(member: import("./structuredField").SfMember): string;
/**
 * Serialise one item with its parameters, as RFC 8941 section 4.1.3
 * describes. RFC 9421 section 2.5 writes each covered component identifier in
 * this form.
 *
 * @param {import('./structuredField').SfItem} item The item.
 * @returns {string} The item as text.
 */
export function serializeItem(item: import("./structuredField").SfItem): string;
