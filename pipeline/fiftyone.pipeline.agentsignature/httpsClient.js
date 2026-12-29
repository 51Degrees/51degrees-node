/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2026 51 Degrees Mobile Experts Limited, Davidson House,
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

const { addressRefused, isGloballyReachableAddress } = require('./addressSafety');
const TimedOut = require('./timedOut');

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
function createHttpsClient (options = {}) {
  const request = options.request || https.request;
  const resolve = options.resolve ||
    ((hostname, callback) =>
      dns.lookup(hostname, { all: true, verbatim: true }, callback));
  const lookup = checkedLookup(resolve);
  return {
    get (requestOptions) {
      return performGet(
        requestOptions, request, lookup, options.background === true);
    }
  };
}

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
function checkedLookup (resolve) {
  return (hostname, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    const wantAll = typeof options === 'object' && options !== null &&
      options.all === true;
    resolve(hostname, (error, addresses) => {
      if (error) {
        done(error);
        return;
      }
      const list = Array.isArray(addresses)
        ? addresses
        : [{ address: addresses, family: undefined }];
      const safe = list.filter((entry) =>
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
 * Make one GET request and read its response, enforcing the limit and the
 * timeout and following no redirect.
 *
 * @param {object} requestOptions The request, as the fetcher builds it.
 * @param {Function} request Makes the HTTPS request.
 * @param {Function} lookup The checked DNS lookup.
 * @param {boolean} background Whether the process may end before the fetch.
 * @returns {Promise<object>} The response, with status, url, headers and body.
 */
function performGet (requestOptions, request, lookup, background) {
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
    const clientRequest = request({
      method: 'GET',
      hostname,
      port: url.port === '' ? 443 : url.port,
      path: `${url.pathname}${url.search}`,
      // RFC 6066 section 3 does not allow an IP address as the server name.
      servername: isLiteral ? undefined : hostname,
      lookup,
      // No connection pool, so a kept-alive socket the host application opened
      // to the same name and port cannot be reused in place of a fresh
      // connection that goes through the checked lookup.
      agent: false,
      timeout: requestOptions.timeout,
      headers: {
        Accept: requestOptions.accept,
        'User-Agent': requestOptions.userAgent,
        Host: url.host
      }
    }, (response) => {
      const chunks = [];
      let length = 0;
      response.on('data', (chunk) => {
        length += chunk.length;
        chunks.push(chunk);
        // One byte over the limit is enough to know the body is too long, so
        // the read is stopped rather than buffering a body of any size.
        if (length > limit) {
          clientRequest.destroy();
          settle(resolve, {
            status: response.statusCode,
            url: requestOptions.url,
            headers: response.headers,
            body: Buffer.concat(chunks)
          });
        }
      });
      response.on('end', () => {
        settle(resolve, {
          status: response.statusCode,
          url: requestOptions.url,
          headers: response.headers,
          body: Buffer.concat(chunks)
        });
      });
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
      clientRequest.destroy(new TimedOut('the request timed out'));
    }, requestOptions.timeout);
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
  checkedLookup
};
