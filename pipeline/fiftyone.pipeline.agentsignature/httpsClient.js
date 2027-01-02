/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2027 51 Degrees Mobile Experts Limited, Davidson House,
 * Forbury Square, Reading, Berkshire, United Kingdom RG1 3EU.
 *
 * This Original Work is licensed under the European Union Public Licence
 * (EUPL) v.1.2 and is subject to its terms as set out below.
 *
 * If a copy of the EUPL was not distributed with this file, You can obtain
 * one at https://opensource.org/licenses/EUPL-1.2.
 *
 * The 'Compatible Licences' set out in the Appendix to the EUPL (as may be
 * amended by the European Commission) shall be deemed incompatible for
 * the purposes of the Work and the provisions of the compatibility
 * clause in Article 5 of the EUPL shall not apply.
 *
 * If using the Work as, or as part of, a network application, by
 * including the attribution notice(s) required under Article 5 of the EUPL
 * in the end user terms of the application under an appropriate heading,
 * such notice(s) shall fulfill the requirements of that article.
 * ********************************************************************* */

const https = require('https');
const net = require('net');
const dns = require('dns');
const { performance } = require('perf_hooks');

const { addressRefused, isGloballyReachableAddress } = require('./addressSafety');
const TimedOut = require('./timedOut');

// The most addresses of one host a fetch tries to connect to.
const MAX_ADDRESSES_TRIED = 8;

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
 * an error, or a list of address and family pairs. It may return a function
 * that ends the lookup, which is called where the fetch ends first.
 * @param {Function} [options.connect] Opens a TCP connection, as net.connect
 * does.
 * @param {boolean} [options.background] Whether a fetch leaves the process free
 * to end before it does, for one that nothing may be waiting for.
 * @returns {{get: Function}} The client.
 */
function createHttpsClient (options = {}) {
  const request = options.request || https.request;
  const resolve = options.resolve || resolveHost;
  const lookup = checkedLookup(resolve);
  const connect = options.connect || net.connect;
  return {
    get (requestOptions) {
      return performGet(requestOptions, request, lookup, connect,
        options.background === true);
    }
  };
}

/**
 * Ask the name servers this machine is set up with for the addresses of a host.
 * The IPv4 and the IPv6 addresses are given in turn, an IPv4 one first, so both
 * kinds are among the addresses the client tries. One kind is enough. The hosts
 * file of the machine is not read, and a localhost name is always the loopback
 * address, as RFC 6761 section 6.3 has it.
 *
 * @param {string} hostname The host name.
 * @param {Function} callback Called once with an error, or with null and a list
 * of address and family pairs.
 * @returns {Function} Ends the lookup.
 */
function resolveHost (hostname, callback) {
  if (/(^|\.)localhost\.?$/i.test(hostname)) {
    callback(null, [{ address: '127.0.0.1', family: 4 }]);
    return () => {};
  }
  const resolver = new dns.Resolver();
  const found = { 4: [], 6: [] };
  let waiting = 2;
  let failure = null;
  const answer = (family) => (error, addresses) => {
    if (error) {
      // The IPv4 error is the one given, whichever comes first.
      failure = failure === null || family === 4 ? error : failure;
    } else {
      found[family] = addresses;
    }
    if (--waiting > 0) {
      return;
    }
    const list = [];
    for (let i = 0; i < Math.max(found[4].length, found[6].length); i++) {
      for (const each of [4, 6]) {
        if (i < found[each].length) {
          list.push({ address: found[each][i], family: each });
        }
      }
    }
    callback(list.length === 0 ? failure : null, list);
  };
  resolver.resolve4(hostname, answer(4));
  resolver.resolve6(hostname, answer(6));
  return () => resolver.cancel();
}

/**
 * A DNS lookup that keeps only the IP addresses the special-purpose registries
 * mark as globally reachable, and refuses the fetch where there is none.
 * The request connects to one of the addresses this returns, so the address
 * checked is the address connected to. As dns.lookup does, it answers with a
 * list of address and family pairs when the `all` option asks for it, and with
 * one address otherwise. It returns what the resolver returns.
 *
 * @param {Function} resolve Resolves a host name, calling back with an error,
 * or a list of address and family pairs.
 * @returns {Function} A lookup for the HTTPS request options.
 */
function checkedLookup (resolve) {
  return (hostname, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    const wantAll = typeof options === 'object' && options !== null &&
      options.all === true;
    return resolve(hostname, (error, addresses) => {
      if (error) {
        done(error);
        return;
      }
      const list = Array.isArray(addresses)
        ? addresses
        : [{ address: addresses, family: undefined }];
      const safe = list.filter((entry) => net.isIP(entry.address) !== 0 &&
        isGloballyReachableAddress(entry.address));
      if (safe.length === 0) {
        done(addressRefused('the address the host resolved to may not be fetched'));
        return;
      }
      if (wantAll) {
        done(null, safe);
      } else {
        done(null, safe[0].address, safe[0].family);
      }
    });
  };
}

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
function connectToAddresses (target, connect, done,
  clock = () => performance.now()) {
  const { port, deadline, background } = target;
  const addresses = target.addresses.slice(0, MAX_ADDRESSES_TRIED);
  let leave = () => {};

  const attempt = (index) => {
    const left = deadline - clock();
    if (left <= 0) {
      done(new TimedOut('the request timed out'));
      return;
    }
    const remaining = addresses.length - index;
    const next = (error) => {
      if (remaining > 1) {
        attempt(index + 1);
      } else {
        done(error);
      }
    };
    let socket;
    try {
      socket = connect({ host: addresses[index], port, noDelay: true });
    } catch (error) {
      next(error);
      return;
    }
    let share = null;
    const connected = () => {
      clearTimeout(share);
      socket.removeListener('error', failed);
      done(null, socket);
    };
    const failed = (error) => {
      leave();
      next(error);
    };
    leave = () => {
      clearTimeout(share);
      socket.removeListener('connect', connected);
      socket.removeListener('error', failed);
      // Nothing more is wanted of this socket, whatever it reports.
      socket.on('error', () => {});
      socket.destroy();
    };
    socket.once('connect', connected);
    socket.once('error', failed);
    if (remaining > 1) {
      share = setTimeout(failed, Math.max(1, left / remaining));
    }
    if (background) {
      socket.unref();
      if (share !== null) {
        share.unref();
      }
    }
  };

  attempt(0);
  return () => leave();
}

/**
 * An agent for one request, which connects through connectToAddresses and then
 * runs TLS over that connection just as https.Agent does over its own. The
 * server name, the certificate check, and the Host header stay those of the
 * URL, because only the TCP connection is made here. No other request uses it,
 * so a kept-alive socket the host application opened to the same name and port
 * cannot be reused in place of a fresh connection to a checked address.
 *
 * @param {Function} connect Opens a TCP connection, as net.connect does.
 * @param {number} deadline When the fetch ends, by performance.now.
 * @param {boolean} background Whether unref is called on each connection and
 * timer.
 * @returns {{agent: https.Agent, stop: Function}} The agent, and what stops it
 * looking up the host or connecting.
 */
function addressAgent (connect, deadline, background) {
  const agent = new https.Agent();
  const secure = agent.createConnection;
  let stopped = false;
  let leave = null;

  agent.createConnection = (options, callback) => {
    let looking = true;
    const start = (error, found) => {
      looking = false;
      leave = null;
      if (stopped) {
        return;
      }
      if (error) {
        callback(error);
        return;
      }
      leave = connectToAddresses({
        addresses: found.map((entry) => entry.address),
        port: Number(options.port),
        deadline,
        background
      }, connect, (failure, socket) => {
        leave = null;
        if (failure) {
          callback(failure);
          return;
        }
        let secured;
        try {
          secured = secure.call(agent, { ...options, socket });
        } catch (reason) {
          socket.destroy();
          callback(reason);
          return;
        }
        callback(null, secured);
      });
    };
    // An address written as an IP needs no lookup.
    if (net.isIP(options.host) !== 0) {
      start(null, [{ address: options.host }]);
    } else {
      const end = options.lookup(options.host, { all: true }, start);
      // The lookup may have called back already.
      if (looking && typeof end === 'function') {
        leave = end;
      }
    }
  };

  return {
    agent,
    stop () {
      stopped = true;
      if (leave !== null) {
        const end = leave;
        leave = null;
        end();
      }
    }
  };
}

/**
 * A buffer with room for `length` bytes of a body, which starts with the bytes
 * read so far. It is the buffer given where that is long enough. Otherwise it
 * is a new one of twice the size, or of `length` where that is more, but never
 * longer than the limit.
 *
 * @param {Buffer} held The buffer the body is read into.
 * @param {number} length How many bytes it must have room for, at most the
 * limit.
 * @param {number} limit The most of a body that is read.
 * @returns {Buffer} The buffer to go on with.
 */
function withRoomFor (held, length, limit) {
  if (length <= held.length) {
    return held;
  }
  const doubled = Math.max(length, held.length * 2);
  const larger = Buffer.allocUnsafe(doubled > limit ? limit : doubled);
  larger.set(held);
  return larger;
}

/**
 * Make one GET request and read its response, enforcing the limit and the
 * timeout and following no redirect.
 *
 * @param {object} requestOptions The request, as the fetcher builds it.
 * @param {Function} request Makes the HTTPS request.
 * @param {Function} lookup The checked DNS lookup.
 * @param {Function} connect Opens a TCP connection, as net.connect does.
 * @param {boolean} background Whether the process may end before the fetch.
 * @returns {Promise<object>} The response, with status, url, headers and body.
 */
function performGet (requestOptions, request, lookup, connect, background) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(requestOptions.url);
    } catch (error) {
      reject(error);
      return;
    }
    const limit = requestOptions.maxResponseBytes;
    let settled = false;
    let deadlineTimer = null;
    const settle = (action, value) => {
      if (!settled) {
        settled = true;
        if (deadlineTimer !== null) {
          clearTimeout(deadlineTimer);
        }
        action(value);
      }
    };

    // An IPv6 literal keeps its brackets in the host name, which do not
    // resolve, so the connection drops them, while the Host header keeps them
    // as HTTP requires.
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    // An address written as an IP is connected to with no lookup, so it is
    // checked here.
    const isLiteral = net.isIP(hostname) !== 0;
    if (isLiteral && !isGloballyReachableAddress(hostname)) {
      settle(reject, addressRefused('the address may not be fetched'));
      return;
    }
    const { agent, stop } = addressAgent(
      connect, performance.now() + requestOptions.timeout, background);
    const clientRequest = request({
      method: 'GET',
      hostname,
      port: url.port === '' ? 443 : url.port,
      path: `${url.pathname}${url.search}`,
      // RFC 6066 section 3 does not allow an IP address as the server name.
      servername: isLiteral ? undefined : hostname,
      lookup,
      agent,
      timeout: requestOptions.timeout,
      headers: {
        Accept: requestOptions.accept,
        'User-Agent': requestOptions.userAgent,
        Host: url.host
      }
    }, (response) => {
      let held = Buffer.alloc(0);
      let length = 0;
      const complete = (body) => settle(resolve, {
        status: response.statusCode,
        url: requestOptions.url,
        headers: response.headers,
        body
      });
      response.on('data', (chunk) => {
        const start = length;
        length += chunk.length;
        // One byte over the limit is enough to know the body is too long, so
        // the read is stopped rather than buffering a body of any size.
        if (length > limit) {
          clientRequest.destroy();
          complete(Buffer.concat([held.subarray(0, start), chunk]));
          return;
        }
        held = withRoomFor(held, length, limit);
        held.set(chunk, start);
      });
      response.on('end', () => complete(held.subarray(0, length)));
      response.on('error', (error) => settle(reject, error));
    });

    clientRequest.on('error', (error) => settle(reject, error));
    clientRequest.on('timeout', () => {
      clientRequest.destroy(new TimedOut('the request timed out'));
    });
    // The socket timeout above measures idleness only, so a response that
    // keeps the socket busy without ending would hold it open. A total
    // deadline destroys the request whatever it is doing, so a fetch cannot
    // outlast its timeout and hold its slot in the cache.
    deadlineTimer = setTimeout(() => {
      const timedOut = new TimedOut('the request timed out');
      stop();
      clientRequest.destroy(timedOut);
      // A request with no socket yet reports nothing when it is destroyed.
      settle(reject, timedOut);
    }, requestOptions.timeout);
    if (requestOptions.signal !== undefined) {
      requestOptions.signal.addEventListener('abort', () => {
        if (!settled) {
          const ended = new TimedOut('the fetch was ended');
          stop();
          clientRequest.destroy(ended);
          settle(reject, ended);
        }
      }, { once: true });
    }
    if (background) {
      deadlineTimer.unref();
      clientRequest.on('socket', (socket) => {
        socket.unref();
        if (socket.connecting) {
          // Where a name has several addresses, each try has its own handle.
          socket.once('connect', () => socket.unref());
        }
      });
    }
    clientRequest.end();
  });
}

module.exports = {
  createHttpsClient,
  checkedLookup,
  connectToAddresses,
  resolveHost
};
