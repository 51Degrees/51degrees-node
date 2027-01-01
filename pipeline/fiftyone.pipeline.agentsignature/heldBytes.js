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

// The bytes each part of an entry takes in 64-bit Node. Text is counted at two
// bytes a character, the most it takes, so a directory in plain ASCII can take
// less than is counted.

// The slot, its fetch, the entry, the directory, and the card, without their
// keys and text.
const SLOT = 1280;
// A key and the reference to it, without its text and times.
const KEY = 120;
// A string, without its characters.
const TEXT = 16;
// A number held outside the object that has it.
const NUMBER = 16;

/**
 * The bytes a text takes.
 *
 * @param {*} text The text, or null or undefined for none.
 * @returns {number} The bytes, being none for an empty text, which is shared,
 * and for anything that is not a string.
 */
function bytesOfText (text) {
  // An object takes a whole number of eight bytes.
  return typeof text === 'string' && text !== ''
    ? Math.ceil((TEXT + 2 * text.length) / 8) * 8
    : 0;
}

/**
 * The bytes a key takes.
 *
 * @param {object} key A key of a directory.
 * @returns {number} The bytes.
 */
function bytesOfKey (key) {
  return KEY +
    bytesOfText(key.kty) +
    bytesOfText(key.kid) +
    bytesOfText(key.alg) +
    bytesOfText(key.crv) +
    bytesOfText(key.x) +
    bytesOfText(key.y) +
    bytesOfText(key.n) +
    bytesOfText(key.e) +
    bytesOfText(key.thumbprint) +
    (key.notBefore === null ? 0 : NUMBER) +
    (key.expires === null ? 0 : NUMBER);
}

/**
 * The bytes a slot of the cache takes before its first fetch has finished.
 *
 * @param {string} key The key the cache holds the slot by.
 * @param {string} url The address the slot fetches.
 * @returns {number} The bytes.
 */
function bytesOfSlot (key, url) {
  return SLOT + bytesOfText(key) + bytesOfText(url);
}

/**
 * The bytes that the keys and the text of a directory entry take. The keys a
 * card carries are those of the entry, so they are counted once.
 *
 * @param {object} entry The directory entry.
 * @returns {number} The bytes.
 */
function bytesOfEntry (entry) {
  let total = bytesOfText(entry.failureReason);
  const directory = entry.directory;
  if (directory !== null) {
    total += bytesOfText(directory.purpose) +
      bytesOfText(directory.signatureAgent);
    for (const key of directory.keys) {
      total += bytesOfKey(key);
    }
  }
  const card = entry.card;
  if (card !== null) {
    total += bytesOfText(card.clientId) +
      bytesOfText(card.clientName) +
      bytesOfText(card.jwksUri) +
      bytesOfText(card.productToken) +
      bytesOfText(card.purpose);
  }
  return total;
}

module.exports = {
  bytesOfSlot,
  bytesOfEntry
};
