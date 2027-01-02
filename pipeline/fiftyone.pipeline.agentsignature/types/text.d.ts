/**
 * A header value without the white space around it, which RFC 9110 section
 * 5.6.3 defines as spaces and tabs. Any other character is part of the value.
 *
 * @param {string} value The header value.
 * @returns {string} The value with no space or tab at either end.
 */
export function trimWhitespace(value: string): string;
/**
 * Text with the letters A to Z in lower case and every other character as it
 * is, so a character outside ASCII does not become one inside it.
 *
 * @param {string} text The text.
 * @returns {string} The text in lower case.
 */
export function lowerCase(text: string): string;
