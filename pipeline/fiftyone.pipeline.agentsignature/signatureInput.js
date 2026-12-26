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

const { serializeMember } = require('./structuredFieldSerializer');

/**
 * One signature offered by the request, being the pairing of a member of the
 * 'Signature-Input' header with the member of the 'Signature' header that
 * carries the same label.
 */
class SignatureCandidate {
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
  constructor (label, input, signature) {
    this.label = label;
    // The components the signature covers, in the order the signer listed
    // them.
    this.coveredComponents = input.innerList;
    // The strict serialisation of the 'Signature-Input' member value, the
    // inner list of covered components with its parameters written the one
    // way RFC 8941 section 4.1 allows. RFC 9421 section 2.3 has the signer
    // build the last line of the signature base from this form, so the
    // verifier rebuilds from the same form rather than from the text as the
    // agent happened to write it.
    this.signatureParams = serializeMember(input);
    this.signature = signature;
    // The 'created' parameter as Unix seconds, or null when absent.
    const created = input.tryGetLongParameter('created');
    this.created = created.found ? created.value : null;
    // The 'expires' parameter as Unix seconds, or null when absent.
    const expires = input.tryGetLongParameter('expires');
    this.expires = expires.found ? expires.value : null;
    // RFC 9421 section 2.3 makes 'keyid', 'tag', 'nonce' and 'alg' each a
    // String, so a value of another type, a Token included, is read as absent.
    // The 'keyid' parameter, the thumbprint of the public key, or null.
    this.keyId = input.getStringOnlyParameter('keyid');
    // The 'tag' parameter, which Web Bot Auth requires to be 'web-bot-auth',
    // or null when absent.
    this.tag = input.getStringOnlyParameter('tag');
    // The 'nonce' parameter, or null when absent.
    this.nonce = input.getStringOnlyParameter('nonce');
    // The 'alg' parameter, or null when absent. The parameter is optional,
    // because the key normally says which algorithm it is for.
    this.algorithm = input.getStringOnlyParameter('alg');
  }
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
function tryBuildCandidates (input, signature) {
  if (input === null || input === undefined ||
    signature === null || signature === undefined ||
    input.count === 0 ||
    input.count !== signature.count) {
    return { found: false, value: null };
  }

  const result = [];
  for (const entry of input.members) {
    if (entry.value.isInnerList === false) {
      return { found: false, value: null };
    }
    const signatureMember = signature.tryGetValue(entry.key);
    if (signatureMember.found === false) {
      return { found: false, value: null };
    }
    if (signatureMember.value.isInnerList ||
      Buffer.isBuffer(signatureMember.value.item.value) === false) {
      return { found: false, value: null };
    }
    result.push(new SignatureCandidate(
      entry.key,
      entry.value,
      signatureMember.value.item.value));
  }

  return { found: true, value: result };
}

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
function tryBuildDirectoryCandidate (input, signature, directoryTag) {
  let entry = null;
  if (input !== null && input !== undefined) {
    for (const member of input.members) {
      if (member.value.isInnerList &&
        member.value.getStringOnlyParameter('tag') === directoryTag) {
        entry = member;
        break;
      }
    }
  }
  if (entry === null) {
    return { directory: false, value: null };
  }
  if (signature === null || signature === undefined) {
    return { directory: true, value: null };
  }
  const signatureMember = signature.tryGetValue(entry.key);
  if (signatureMember.found === false ||
    signatureMember.value.isInnerList ||
    Buffer.isBuffer(signatureMember.value.item.value) === false) {
    return { directory: true, value: null };
  }
  return {
    directory: true,
    value: new SignatureCandidate(
      entry.key, entry.value, signatureMember.value.item.value)
  };
}

module.exports = {
  SignatureCandidate,
  tryBuildCandidates,
  tryBuildDirectoryCandidate
};
