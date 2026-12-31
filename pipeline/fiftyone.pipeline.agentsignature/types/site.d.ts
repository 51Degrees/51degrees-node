/**
 * The site an address belongs to, being the end of its host name that one owner
 * usually registers. It is found from the shape of the name and not from a list
 * of public suffixes. Every host written as an IP address is of one site.
 *
 * @param {string} url The address.
 * @returns {string} The site, or an empty text where the address has no host.
 */
export function siteOf(url: string): string;
