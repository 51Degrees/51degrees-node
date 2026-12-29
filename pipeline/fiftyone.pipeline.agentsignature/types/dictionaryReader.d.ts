/**
 * A reader that parses each field value as a dictionary once, however often
 * it is asked for. It is made for one request and dropped with it.
 *
 * @returns {typeof tryParseDictionary} Reads a field value as
 * tryParseDictionary does.
 */
export function dictionaryReader(): typeof tryParseDictionary;
import { tryParseDictionary } from "./structuredFieldParser";
