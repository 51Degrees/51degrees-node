/**
 * The structured field value types the three Web Bot Auth headers use, as
 * RFC 8941 defines them. A token is held in its own type so that it is never
 * confused with a quoted string, which matters because the two serialise
 * differently. A byte sequence is held as a Node Buffer. A whole number is a
 * JavaScript number, which holds every value the standard's fifteen integer
 * digits allow, and a decimal is a JavaScript number as well.
 */
/**
 * A token as RFC 8941 section 3.3.4 defines it.
 */
export class SfToken {
    /**
     * Build a token from its characters.
     *
     * @param {string} value The characters of the token, without any quoting.
     */
    constructor(value: string);
    value: string;
    /**
     * The token as text.
     *
     * @returns {string} The characters of the token.
     */
    toString(): string;
}
/**
 * A decimal as RFC 8941 section 3.3.2 defines it. A decimal is held in its
 * own type so that it is never confused with a whole number, which matters
 * because the two serialise differently: 1.0 is a decimal and keeps its
 * fraction, where 1 is an integer. A whole number is a plain JavaScript
 * number, so a parameter read as a whole number stays a plain number.
 */
export class SfDecimal {
    /**
     * Build a decimal from its value.
     *
     * @param {number} value The decimal value.
     */
    constructor(value: number);
    value: number;
    /**
     * The decimal as text.
     *
     * @returns {string} The decimal value as text.
     */
    toString(): string;
}
/**
 * One parameter on a structured field item, inner list or dictionary member,
 * as RFC 8941 section 3.1.2 defines it.
 */
export class SfParameter {
    /**
     * Build a parameter from its name and value.
     *
     * @param {string} name The parameter name, which RFC 8941 requires to be
     * lower case.
     * @param {*} value The parameter value. A parameter written without a value
     * has the boolean value true.
     */
    constructor(name: string, value: any);
    name: string;
    value: any;
}
/**
 * An item as RFC 8941 section 3.3 defines it, being a bare value with its
 * parameters.
 */
export class SfItem {
    /**
     * Build an item from its bare value, parameters and raw text.
     *
     * @param {*} value The bare value. One of a string, an {@link SfToken}, a
     * number, a Node Buffer or a boolean.
     * @param {SfParameter[]} parameters The parameters on this item, in the
     * order they were written.
     * @param {string} raw The text of this item, including its parameters,
     * exactly as it appeared in the header. The signature base is built from
     * the strict serialisation instead, as RFC 9421 section 2.5 requires, so
     * this text is kept only as a record of what was read.
     */
    constructor(value: any, parameters: SfParameter[], raw: string);
    value: any;
    parameters: SfParameter[];
    raw: string;
    /**
     * Read the named parameter.
     *
     * @param {string} name The parameter name.
     * @returns {{ found: boolean, value: * }} Whether the parameter was present
     * and the value found.
     */
    tryGetParameter(name: string): {
        found: boolean;
        value: any;
    };
    /**
     * Read the named parameter as text.
     *
     * @param {string} name The parameter name.
     * @returns {string|null} The parameter value as text, or null when it was
     * absent or held a value that is neither a string nor a token.
     */
    getStringParameter(name: string): string | null;
    /**
     * Read the named parameter only where it was written as a String.
     *
     * @param {string} name The parameter name.
     * @returns {string|null} The parameter value, or null when it was absent or
     * held a value of any other type, a Token included.
     */
    getStringOnlyParameter(name: string): string | null;
}
/**
 * The value of one dictionary member, which RFC 8941 allows to be either a
 * single item or an inner list of items.
 */
export class SfMember {
    /**
     * Construct a member holding a single item, or a member holding an inner
     * list. When {@link innerList} is given the member holds the inner list and
     * the parameters written after the closing bracket, otherwise it holds the
     * single item and that item's parameters.
     *
     * @param {object} fields The member fields.
     * @param {SfItem} [fields.item] The single item.
     * @param {SfItem[]} [fields.innerList] The items of the inner list.
     * @param {SfParameter[]} [fields.parameters] The parameters on an inner
     * list member.
     * @param {string} fields.raw The text of the whole member value, including
     * its parameters, exactly as it appeared in the header.
     */
    constructor(fields: {
        item?: SfItem;
        innerList?: SfItem[];
        parameters?: SfParameter[];
        raw: string;
    });
    isInnerList: boolean;
    item: SfItem;
    innerList: SfItem[];
    parameters: SfParameter[];
    raw: string;
    /**
     * Read the named parameter.
     *
     * @param {string} name The parameter name.
     * @returns {{ found: boolean, value: * }} Whether the parameter was present
     * and the value found.
     */
    tryGetParameter(name: string): {
        found: boolean;
        value: any;
    };
    /**
     * Read the named parameter as text.
     *
     * @param {string} name The parameter name.
     * @returns {string|null} The parameter value as text, or null when it was
     * absent or held a value that is neither a string nor a token.
     */
    getStringParameter(name: string): string | null;
    /**
     * Read the named parameter only where it was written as a String.
     *
     * @param {string} name The parameter name.
     * @returns {string|null} The parameter value, or null when it was absent or
     * held a value of any other type, a Token included.
     */
    getStringOnlyParameter(name: string): string | null;
    /**
     * Read the named parameter as a whole number.
     *
     * @param {string} name The parameter name.
     * @returns {{ found: boolean, value: number }} Whether the parameter was
     * present and held a whole number, and the value found.
     */
    tryGetLongParameter(name: string): {
        found: boolean;
        value: number;
    };
}
/**
 * A dictionary as RFC 8941 section 3.2 defines it. The order of the members
 * is kept, because the signature base depends on it.
 */
export class SfDictionary {
    /**
     * The members in the order they were written, each an entry with a key
     * and an {@link SfMember} value.
     *
     * @type {Array<{ key: string, value: SfMember }>}
     */
    members: Array<{
        key: string;
        value: SfMember;
    }>;
    _places: Map<any, any>;
    /**
     * The number of members.
     *
     * @returns {number} The number of members.
     */
    get count(): number;
    /**
     * Add a member. RFC 8941 says a repeated key keeps the last value, so an
     * existing member with the same key is replaced, in the place of the first.
     *
     * @param {string} key The member key.
     * @param {SfMember} member The member value.
     */
    add(key: string, member: SfMember): void;
    /**
     * Find the member with the given key.
     *
     * @param {string} key The member key.
     * @returns {{ found: boolean, value: SfMember }} Whether a member with that
     * key was present and the member found.
     */
    tryGetValue(key: string): {
        found: boolean;
        value: SfMember;
    };
}
/**
 * Find the value of the named parameter in a list of parameters.
 *
 * @param {SfParameter[]} parameters The parameters to search.
 * @param {string} name The parameter name.
 * @returns {{ found: boolean, value: * }} Whether the parameter was present
 * and the value found.
 */
export function tryGetParameter(parameters: SfParameter[], name: string): {
    found: boolean;
    value: any;
};
/**
 * Read the named parameter as text, whether it was written as a quoted string
 * or as a token.
 *
 * @param {SfParameter[]} parameters The parameters to search.
 * @param {string} name The parameter name.
 * @returns {string|null} The parameter value, or null when the parameter was
 * absent or held a value that is neither a string nor a token.
 */
export function getStringParameter(parameters: SfParameter[], name: string): string | null;
/**
 * The value of a parameter where it is a String, or null where it is absent or
 * of any other type. RFC 9421 section 2.3 makes keyid, alg, nonce and tag
 * String values, and section 2.1.2 does the same for a component's key, so a
 * Token written in their place is not read.
 *
 * @param {SfParameter[]} parameters The parameters to read from.
 * @param {string} name The parameter name.
 * @returns {string|null} The string value, or null.
 */
export function getStringOnlyParameter(parameters: SfParameter[], name: string): string | null;
