export const ADDRESS_REFUSED: "ADDRESS_REFUSED";
/**
 * The error for a host that has no address that may be fetched.
 *
 * @param {string} message Why the fetch was refused.
 * @returns {Error} The error, whose code is ADDRESS_REFUSED.
 */
export function addressRefused(message: string): Error;
/**
 * Whether an address may be fetched. It must be HTTPS with no user
 * information, and a host written as an IP address must be globally reachable.
 *
 * @param {string} url The address.
 * @returns {boolean} Whether the address may be fetched.
 */
export function isSafeUrl(url: string): boolean;
/**
 * Whether an address is HTTPS with no user information, which the
 * specification asks of every address fetched, a registry's included.
 *
 * @param {string} url The address.
 * @returns {boolean} Whether the address is HTTPS with no user information.
 */
export function isHttpsWithoutUserInfo(url: string): boolean;
/**
 * Whether a resolved address may be connected to. The client checks the
 * address a name resolves to, which is the address it then connects to, so a
 * name cannot resolve to one address for the check and another for the fetch.
 *
 * @param {string} address The IPv4 or IPv6 address, written plainly with no
 * surrounding brackets, as a resolver returns it.
 * @returns {boolean} Whether the address is globally reachable.
 */
export function isGloballyReachableAddress(address: string): boolean;
