/**
 * The HTTP client the element uses where a host supplies none, so an element
 * built from a configuration fetches the keys agents publish. It does what the
 * element asks of a client: it does not follow redirects, it reads at most the
 * response limit, it honours the timeout, and it reports the address it reached
 * so a redirect is seen. It connects only to an address a name resolves to
 * after that address is found globally reachable, and connects to that same
 * address, so a name cannot resolve to one address for the check and another
 * for the connection. It tries each of those addresses in turn, as
 * connectToAddresses does.
 *
 * @param {object} [options] The client's dependencies, for testing.
 * @param {Function} [options.request] Makes the HTTPS request, as https.request
 * does.
 * @param {Function} [options.resolve] Resolves a host name, calling back with
 * an error, or a list of address and family pairs.
 * @param {Function} [options.connect] Opens a TCP connection, as net.connect
 * does.
 * @param {boolean} [options.background] Whether a fetch leaves the process free
 * to end before it does, for one that nothing may be waiting for.
 * @returns {{get: Function}} The client.
 */
export function createHttpsClient(options?: {
    request?: Function;
    resolve?: Function;
    connect?: Function;
    background?: boolean;
}): {
    get: Function;
};
/**
 * A DNS lookup that keeps only the IP addresses the special-purpose registries
 * mark as globally reachable, and refuses the fetch where there is none.
 * The request connects to one of the addresses this returns, so the address
 * checked is the address connected to. As dns.lookup does, it answers with a
 * list of address and family pairs when the `all` option asks for it, and with
 * one address otherwise.
 *
 * @param {Function} resolve Resolves a host name, calling back with an error,
 * or a list of address and family pairs.
 * @returns {Function} A lookup for the HTTPS request options.
 */
export function checkedLookup(resolve: Function): Function;
/**
 * Open a TCP connection to the first of the addresses that takes one, trying
 * them in the order given. Each has an equal share of the time left among the
 * addresses still to try, and the last has all that is left, which the caller
 * ends by calling the function returned. An address that takes no connection
 * in its share is left as one that refused it is, and the next is tried. So is
 * one where connect throws. Only the first eight are tried, and none is once the
 * time is up.
 *
 * @param {object} target Where to connect to.
 * @param {string[]} target.addresses The addresses, at least one.
 * @param {number} target.port The port.
 * @param {number} target.deadline When the time is up, by the clock.
 * @param {boolean} [target.background] Whether unref is called on each
 * connection and timer.
 * @param {Function} connect Opens a TCP connection, as net.connect does.
 * @param {Function} done Called once with the error of the last address, or
 * with null and the connected socket.
 * @param {Function} [clock] Reads a time in milliseconds that setting the
 * system clock does not move.
 * @returns {Function} Stops the attempt, after which done is not called.
 */
export function connectToAddresses(target: {
    addresses: string[];
    port: number;
    deadline: number;
    background?: boolean;
}, connect: Function, done: Function, clock?: Function): Function;
