/**
 * The HTTP client the element uses where a host supplies none, so an element
 * built from a configuration fetches the keys agents publish. It does what the
 * element asks of a client: it does not follow redirects, it reads at most the
 * response limit, it honours the timeout, and it reports the address it reached
 * so a redirect is seen. It connects only to the address a name resolves to
 * after that address is found globally reachable, and connects to that same
 * address, so a name cannot resolve to one address for the check and another
 * for the connection.
 *
 * @param {object} [options] The client's dependencies, for testing.
 * @param {Function} [options.request] Makes the HTTPS request, as https.request
 * does.
 * @param {Function} [options.resolve] Resolves a host name to one address,
 * calling back with an error, or the address and its family.
 * @param {boolean} [options.background] Whether a fetch leaves the process free
 * to end before it does, for one that nothing may be waiting for.
 * @returns {{get: Function}} The client.
 */
export function createHttpsClient(options?: {
    request?: Function;
    resolve?: Function;
    background?: boolean;
}): {
    get: Function;
};
/**
 * A DNS lookup that keeps only the resolved addresses the special-purpose
 * registries mark as globally reachable, and refuses the fetch where none is.
 * The request connects to one of the addresses this returns, so the address
 * checked is the address connected to. Since Node turned on selecting the
 * address family automatically, it calls a custom lookup with the `all` option
 * and expects a list of address and family pairs, so this answers in that form
 * when `all` is asked for, and with one address otherwise.
 *
 * @param {Function} resolve Resolves a host name, calling back with an error,
 * or a list of address and family pairs.
 * @returns {Function} A lookup for the HTTPS request options.
 */
export function checkedLookup(resolve: Function): Function;
