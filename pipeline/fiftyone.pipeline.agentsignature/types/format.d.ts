/**
 * A text as it is, for a log line written with no request to hand.
 *
 * @param {string} text The text.
 * @returns {string} The same text.
 */
export function asItIs(text: string): string;
/**
 * A message with its numbered placeholders, {0}, {1} and so on, replaced by the
 * given values, as the other language packages format their log messages.
 *
 * @param {string} template The message template.
 * @param {...*} values The values to put in place of the placeholders.
 * @returns {string} The formatted message.
 */
export function format(template: string, ...values: any[]): string;
/**
 * Text from a request or a response as a log line carries it, on one line and
 * of a limited length. A quote mark, and a character that does not print, is
 * written as an escape, and a backslash as two, so an escape and the same
 * characters sent as text read apart. The text ends before the first character
 * whose written form would pass the limit, so an escape is never cut in two.
 *
 * @param {string} text The text.
 * @returns {string} The text to log.
 */
export function loggable(text: string): string;
