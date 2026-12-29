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
/**
 * The address of a registry, or of a card one lists, as the log gives it,
 * without its query, its fragment, and any user information. One that has an
 * "@" and is not an HTTP or HTTPS address is given as its scheme alone. It
 * still has to be made loggable.
 *
 * @param {*} address What was given as the address.
 * @returns {string} The address without them.
 */
export function configuredAddress(address: any): string;
/**
 * The text of a client's error for a registry, or a card one lists, as the log
 * gives it. The address is given without its query and fragment there too, and
 * a text with them in any other form is replaced. It still has to be made
 * loggable.
 *
 * @param {string} reason The text of the error.
 * @param {string} address The address that was asked for.
 * @returns {string} The text without them.
 */
export function configuredReason(reason: string, address: string): string;
