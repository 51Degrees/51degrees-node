/**
 * Read a JSON document that was fetched, or null where it is not JSON or is
 * nested more than 64 levels deep.
 *
 * @param {string} text The document's text.
 * @returns {*} The value the document holds, or null where it cannot be read.
 */
export function parseJson(text: string): any;
