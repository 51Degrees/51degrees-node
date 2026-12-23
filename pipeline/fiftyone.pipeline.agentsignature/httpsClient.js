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
const dns = require('dns');

const { isGloballyReachableAddress } = require('./addressSafety');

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
 * @returns {{get: Function}} The client.
 */
function createHttpsClient (options = {}) {
  const request = options.request || https.request;
  const resolve = options.resolve ||
    ((hostname, callback) => dns.lookup(hostname, { verbatim: true }, callback));
  const lookup = checkedLookup(resolve);
  return {
    get (requestOptions) {
      return performGet(requestOptions, request, lookup);
    }
  };
}

/**
 * A DNS lookup that refuses an address the special-purpose registries mark as
 * not globally reachable. The request connects to the address this returns, so
 * the address checked is the address connected to.
 *
 * @param {Function} resolve Resolves a host name to one address.
 * @returns {Function} A lookup for the HTTPS request options.
 */
function checkedLookup (resolve) {
  return (hostname, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    resolve(hostname, (error, address, family) => {
      if (error) {
        done(error);
        return;
      }
      if (!isGloballyReachableAddress(address)) {
        done(new Error('the address the host resolved to may not be fetched'));
        return;
      }
      done(null, address, family);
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
 * @returns {Promise<object>} The response, with status, url, headers and body.
 */
function performGet (requestOptions, request, lookup) {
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
    const settle = (action, value) => {
      if (!settled) {
        settled = true;
        action(value);
      }
    };

    const clientRequest = request({
      method: 'GET',
      hostname: url.hostname,
      port: url.port === '' ? 443 : url.port,
      path: `${url.pathname}${url.search}`,
      servername: url.hostname,
      lookup,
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
      clientRequest.destroy(new Error('the request timed out'));
    });
    clientRequest.end();
  });
}

module.exports = {
  createHttpsClient,
  checkedLookup
};
