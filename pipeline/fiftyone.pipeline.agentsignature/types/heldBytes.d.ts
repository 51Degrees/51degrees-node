/**
 * The bytes a slot of the cache takes before its first fetch has finished.
 *
 * @param {string} key The key the cache holds the slot by.
 * @param {string} url The address the slot fetches.
 * @returns {number} The bytes.
 */
export function bytesOfSlot(key: string, url: string): number;
/**
 * The bytes that the keys and the text of a directory entry take. The keys a
 * card carries are those of the entry, so they are counted once.
 *
 * @param {object} entry The directory entry.
 * @returns {number} The bytes.
 */
export function bytesOfEntry(entry: object): number;
