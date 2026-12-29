export = passedOnValue;
/**
 * What the Cloud Request Engine and usage sharing pass on of a value. The
 * Authorization and Proxy-Authorization headers are left out, whatever the
 * settings. The Referer header goes up to its first question mark. Any other
 * value is given as it is. Keys are compared in any letter case.
 *
 * @param {string} key the evidence key
 * @param {*} value the evidence value
 * @returns {*} what is passed on, or undefined where nothing is
 */
declare function passedOnValue(key: string, value: any): any;
