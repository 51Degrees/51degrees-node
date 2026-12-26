/**
 * A message with its numbered placeholders, {0}, {1} and so on, replaced by the
 * given values, as the other language packages format their log messages.
 *
 * @param {string} template The message template.
 * @param {...*} values The values to put in place of the placeholders.
 * @returns {string} The formatted message.
 */
export function format(template: string, ...values: any[]): string;
