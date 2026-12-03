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

const RequestClientError = require('./requestClientError');

/**
 * The reason a request got no answer. A host with more than one address
 * fails with one error that holds an error for each address and has no
 * message of its own, so the reasons of those are joined.
 *
 * @param {Error} err the error the request gave
 * @returns {string} the reason the request failed
 */
const failureReason = function (err) {
  if (err.message) {
    return err.message;
  }
  if (Array.isArray(err.errors) && err.errors.length > 0) {
    return err.errors.map((each) => each.message).join(', ');
  }
  return err.code || '';
};

// The status codes of a redirect, which a request never follows:
// https://github.com/51Degrees/specifications/blob/main/pipeline-specification/pipeline-elements/cloud-request-engine.md#http-requests
const redirects = [301, 302, 303, 307, 308];

/**
 * Whether a status code is a redirect.
 *
 * @param {number} statusCode the status code
 * @returns {boolean} true for a redirect
 */
const isRedirect = function (statusCode) {
  return redirects.includes(statusCode);
};

/**
 * Whether a status code is a failure, being a redirect, or any status from
 * 400.
 *
 * @param {number} statusCode the status code
 * @returns {boolean} true for a failure
 */
const failed = function (statusCode) {
  return isRedirect(statusCode) || statusCode > 399;
};

/**
 * The headers of a response, without the Location of a redirect, as a
 * request never goes there.
 *
 * @param {object} resp the response
 * @returns {object|undefined} the headers
 */
const headersOf = function (resp) {
  if (resp === undefined || resp === null) {
    return undefined;
  }
  if (isRedirect(resp.statusCode) === false) {
    return resp.headers;
  }
  const headers = Object.assign({}, resp.headers);
  delete headers.location;
  return headers;
};

/**
 * Settles a request from its response. It rejects with a
 * {@link RequestClientError} for a failure status, a redirect included, or
 * when the connection fails before the content has all arrived, and
 * otherwise resolves with the content. A redirect is never followed, and
 * its Location is left out of the headers.
 *
 * @param {import('http').IncomingMessage} resp the response
 * @param {Function} resolve resolves the request's promise
 * @param {Function} reject rejects the request's promise
 */
const readResponse = function (resp, resolve, reject) {
  let data = '';
  const result = {
    headers: headersOf(resp),
    statusCode: resp ? resp.statusCode : undefined
  };

  resp.on('data', (chunk) => {
    data += chunk;
  });

  resp.on('error', (err) => {
    const reason = failureReason(err);
    reject(new RequestClientError(reason, { content: reason }, err));
  });

  resp.on('end', () => {
    result.content = data;
    if (failed(resp.statusCode)) {
      reject(new RequestClientError(
        `The request failed with status ${resp.statusCode}`, result));
    } else {
      resolve(data);
    }
  });
};

class RequestClient {
  /**
   * Make a POST request to the specified url
   *
   * @param {string} url The url to send a request to
   * @param {object | null} data The data to send in the body of the request
   * @param {string | null} origin The value to use for the Origin header when
   * making the request
   * @param {object} [options] how the request is made
   * @param {AbortSignal} [options.signal] stops the request, wherever it
   * has got to, when it is aborted
   * @returns {Promise<string>} the content of the response. A response with
   * a failure status, a redirect included, or no response, rejects with a
   * {@link RequestClientError} that holds the headers, status code and
   * content of the response, or the reason there was none. A redirect is
   * never followed, and its Location is left out of the headers
   */
  post (url, data, origin, options) {
    let httpModule;

    if (url.indexOf('https') !== -1) {
      httpModule = require('https');
    } else {
      httpModule = require('http');
    }
    let requestData = '';
    if (data) {
      const keys = Object.keys(data);
      for (let i = 0; i < keys.length; i++) {
        requestData += encodeURIComponent(keys[i]) + '=' + encodeURIComponent(data[keys[i]]);
        if (i < (keys.length - 1)) requestData += '&';
      }
    }

    return new Promise(function (resolve, reject) {
      const httpOptions = {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      };
      if (origin) {
        httpOptions.headers.Origin = origin;
      }
      if (requestData) {
        httpOptions.headers['Content-Length'] = requestData.length;
      }
      if (options && options.signal) {
        httpOptions.signal = options.signal;
      }

      const req = httpModule.request(url, httpOptions, function (resp) {
        readResponse(resp, resolve, reject);
      });

      req.on('error', (err) => {
        const reason = failureReason(err);
        reject(new RequestClientError(reason, { content: reason }, err));
      });

      req.write(requestData);
      req.end();
    });
  }

  /**
   * Make a GET request to the specified url
   *
   * @param {string} url The url to send a request to
   * @param {string | null} origin The value to use for the Origin header when
   * making the request
   * @param {object} [options] how the request is made
   * @param {AbortSignal} [options.signal] stops the request, wherever it
   * has got to, when it is aborted
   * @returns {Promise<string>} the content of the response. A response with
   * a failure status, a redirect included, or no response, rejects with a
   * {@link RequestClientError} that holds the headers, status code and
   * content of the response, or the reason there was none. A redirect is
   * never followed, and its Location is left out of the headers
   */
  get (url, origin, options) {
    let httpModule;

    if (url.indexOf('https') !== -1) {
      httpModule = require('https');
    } else {
      httpModule = require('http');
    }

    return new Promise(function (resolve, reject) {
      const httpOptions = {
        method: 'GET'
      };
      if (origin) {
        httpOptions.headers = {
          Origin: origin
        };
      }
      if (options && options.signal) {
        httpOptions.signal = options.signal;
      }

      httpModule.get(url, httpOptions, function (resp) {
        readResponse(resp, resolve, reject);
      }).on('error', (err) => {
        const reason = failureReason(err);
        reject(new RequestClientError(reason, { content: reason }, err));
      });
    });
  }
}

module.exports = RequestClient;
