/**
 * A parser for the part of RFC 8941, Structured Field Values for HTTP, that
 * the three Web Bot Auth headers use. That is a dictionary whose members are
 * either a single item or an inner list of items, with parameters on both.
 *
 * The parser never throws for any input. A field it cannot read makes the
 * parse function answer with found false, which the element reports as the
 * Invalid status with the Malformed reason.
 *
 * Every parse function takes a state object holding the input string and the
 * current position, in place of the C reference's by-reference integer, and
 * moves the position forward as it reads.
 */
/**
 * Parse a field value as an RFC 8941 dictionary.
 *
 * @param {string} input The field value.
 * @returns {{ found: boolean, value: SfDictionary }} Whether the whole field
 * value was read and the dictionary parsed.
 */
export function tryParseDictionary(input: string): {
    found: boolean;
    value: SfDictionary;
};
/**
 * Parse a field value as a single RFC 8941 item. The bare quoted string form
 * of the 'Signature-Agent' header needs this.
 *
 * @param {string} input The field value.
 * @returns {{ found: boolean, value: SfItem }} Whether the whole field value
 * was read and the item parsed.
 */
export function tryParseItem(input: string): {
    found: boolean;
    value: SfItem;
};
import { tryGetParameter } from "./structuredField";
import { getStringParameter } from "./structuredField";
import { SfDictionary } from "./structuredField";
import { SfItem } from "./structuredField";
export { tryGetParameter, getStringParameter };
