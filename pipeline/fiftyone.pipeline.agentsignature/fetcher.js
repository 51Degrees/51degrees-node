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

const { isSafeUrl } = require('./addressSafety');
const { parseDirectory } = require('./keyDirectory');
const {
  AGENT_TYPE_JWKS_URI,
  DIRECTORY_MEDIA_TYPE
} = require('./signatureAgent');

// The status a directory response must have, and the media type a set of keys
// named directly may use in place of the directory media type.
const STATUS_OK = 200;
const JSON_MEDIA_TYPE = 'application/json';

/**
 * What one fetch of a key directory found. A successful entry holds the
 * directory; a failed entry holds the reason, which the element reports as the
 * Unverified status, not as evidence against the agent.
 *
 * @param {object|null} directory The directory, or null where the fetch failed.
 * @param {number} fetchedAt When the fetch finished, in milliseconds since the
 * Unix epoch, which the cache ages the entry from.
 * @param {string|null} failureReason Why the fetch failed, or null on success.
 * @param {number|null} maxAge The response's max-age in milliseconds, or null.
 * @returns {object} The entry.
 */
function directoryEntry (directory, fetchedAt, failureReason, maxAge) {
  return {
    directory,
    fetchedAt,
    failureReason,
    maxAge,
    isSuccess: directory !== null
  };
}

/**
 * A successful directory entry holding the directory that was read.
 *
 * @param {object} directory The directory that was read.
 * @param {number} fetchedAt When the fetch finished, in milliseconds since the
 * Unix epoch.
 * @param {number|null} maxAge The response's max-age in milliseconds, or null.
 * @returns {object} The entry.
 */
function succeeded (directory, fetchedAt, maxAge) {
  return directoryEntry(directory, fetchedAt, null, maxAge);
}

/**
 * A failed directory entry holding the reason the fetch did not complete.
 *
 * @param {number} fetchedAt When the fetch finished, in milliseconds since the
 * Unix epoch.
 * @param {string} reason Why the fetch failed.
 * @returns {object} The entry.
 */
function failed (fetchedAt, reason) {
  return directoryEntry(null, fetchedAt, reason, null);
}

/**
 * The value of the named header, joined with ', ' where it appears more than
 * once, or null where the response does not carry it. Names are matched
 * without regard to case. The response's headers may be an array of
 * `[name, value]` pairs or a plain object.
 *
 * @param {object} response The response.
 * @param {string} name The header name.
 * @returns {string|null} The header value, or null where it is absent.
 */
function headerValue (response, name) {
  const headers = response.headers;
  const lower = name.toLowerCase();
  const values = [];
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      if (String(key).toLowerCase() === lower) {
        values.push(value);
      }
    }
  } else if (headers && typeof headers === 'object') {
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === lower) {
        values.push(headers[key]);
      }
    }
  }
  return values.length === 0 ? null : values.join(', ');
}

/**
 * Fetches and reads the key directories an agent publishes, checking every
 * response before it is used. The HTTP client is given in, so the element is
 * tested without a network and a host supplies its own client.
 *
 * The directory response signature, the agent card and registry forms, and the
 * cimd member type are not yet read here; a cimd member and a registry are
 * deferred, and a directory response carrying its own signature is accepted on
 * its transport, which the directory draft only recommends signing.
 */
class Fetcher {
  /**
   * Builds the fetcher from its HTTP client and limits.
   *
   * @param {object} options The fetcher's dependencies.
   * @param {{get: Function}} options.client The HTTP client, whose `get`
   * takes a request and resolves with a response or rejects with a reason.
   * @param {Function} [options.clock] Reads the time in milliseconds since the
   * Unix epoch.
   * @param {number} options.maxResponseBytes The most of a body that is read.
   * @param {string} [options.userAgent] The User-Agent header value.
   */
  constructor (options) {
    this.client = options.client;
    this.clock = options.clock || (() => Date.now());
    this.maxResponseBytes = options.maxResponseBytes;
    this.userAgent = options.userAgent ||
      'fiftyone.pipeline.agentsignature';
  }

  /**
   * Fetch the keys at `url` for a member of type `agentType`, abandoning the
   * fetch at `deadline`. Never throws on what the response holds, and gives a
   * failed entry for anything that goes wrong.
   *
   * @param {string} url The address to fetch.
   * @param {string} agentType The member type.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds since the Unix epoch.
   * @returns {Promise<object>} The directory entry.
   */
  async fetch (url, agentType, deadline) {
    if (!isSafeUrl(url)) {
      return this.failed(url, 'the address may not be fetched');
    }
    return this.fetchDirectory(url, agentType, deadline);
  }

  /**
   * Read a directory the agent carried inline in a data: URI.
   *
   * @param {string} url The data: URI, used only in a log line.
   * @param {Buffer} content The directory bytes.
   * @returns {object} The directory entry.
   */
  readInline (url, content) {
    const directory = parseDirectory(content.toString('utf8'));
    return directory === null
      ? this.failed(url, 'the directory could not be read')
      : succeeded(directory, this.clock(), null);
  }

  async fetchDirectory (url, agentType, deadline) {
    let response;
    try {
      response = await this.send(url, DIRECTORY_MEDIA_TYPE, deadline);
    } catch (reason) {
      return this.failed(url, reasonText(reason));
    }
    if (response.status !== STATUS_OK) {
      return this.failed(url, `the response status was ${response.status}`);
    }
    // The well known path is what ties a key set to a domain, so a response
    // from anywhere else is not the document asked for.
    if (wasRedirected(response, url)) {
      return this.failed(url, 'the request was redirected');
    }
    const type = mediaType(response);
    if (!isAcceptableMediaType(type, agentType)) {
      return this.failed(url, `the media type was '${type || 'absent'}'`);
    }
    const body = this.readBody(response);
    if (body === null) {
      return this.failed(url, 'the document was too long to read');
    }
    const directory = parseDirectory(body.toString('utf8'));
    if (directory === null) {
      return this.failed(url, 'the directory could not be read');
    }
    return succeeded(directory, this.clock(), maxAge(response));
  }

  async send (url, accept, deadline) {
    const timeout = deadline - this.clock();
    if (timeout <= 0) {
      throw new Error('the fetch timed out');
    }
    return this.client.get({
      url,
      accept,
      userAgent: this.userAgent,
      timeout,
      maxResponseBytes: this.maxResponseBytes
    });
  }

  /**
   * The body, or null where it is longer than the limit, whether the response
   * declared the length or not.
   *
   * @param {object} response The response.
   * @returns {Buffer|null} The body, or null where it is too long.
   */
  readBody (response) {
    const declared = headerValue(response, 'content-length');
    if (declared !== null) {
      const length = Number(declared.trim());
      if (Number.isFinite(length) && length > this.maxResponseBytes) {
        return null;
      }
    }
    const body = response.body === undefined || response.body === null
      ? Buffer.alloc(0)
      : Buffer.from(response.body);
    return body.length > this.maxResponseBytes ? null : body;
  }

  failed (url, reason) {
    return failed(this.clock(), reason);
  }
}

/**
 * Whether the response came from an address other than the one asked for. An
 * address that is empty or cannot be read counts as another address, so a
 * client that does not say where its answer came from is never trusted.
 *
 * @param {object} response The response.
 * @param {string} url The address asked for.
 * @returns {boolean} Whether the response was redirected.
 */
function wasRedirected (response, url) {
  let asked;
  let answered;
  try {
    asked = new URL(url);
    answered = new URL(response.url);
  } catch (error) {
    return true;
  }
  asked.hash = '';
  answered.hash = '';
  return asked.href !== answered.href;
}

/**
 * The media type of the response, without its parameters.
 *
 * @param {object} response The response.
 * @returns {string|null} The media type, or null where it is absent.
 */
function mediaType (response) {
  const value = headerValue(response, 'content-type');
  return value === null ? null : value.split(';')[0].trim();
}

/**
 * A directory must carry the directory media type. A set of keys named
 * directly is an ordinary JSON document, so plain JSON is accepted for it.
 *
 * @param {string|null} type The response media type.
 * @param {string} agentType The member type.
 * @returns {boolean} Whether the media type is acceptable.
 */
function isAcceptableMediaType (type, agentType) {
  if (type === null) {
    return false;
  }
  const lower = type.toLowerCase();
  return lower === DIRECTORY_MEDIA_TYPE ||
    (agentType === AGENT_TYPE_JWKS_URI && lower === JSON_MEDIA_TYPE);
}

/**
 * The max-age of a Cache-Control header, in milliseconds, or null where it is
 * absent or unreadable.
 *
 * @param {object} response The response.
 * @returns {number|null} The max-age in milliseconds, or null.
 */
function maxAge (response) {
  const header = headerValue(response, 'cache-control');
  if (header === null) {
    return null;
  }
  for (const directive of header.split(',')) {
    const equals = directive.indexOf('=');
    if (equals < 0) {
      continue;
    }
    const name = directive.substring(0, equals).trim();
    if (name.toLowerCase() !== 'max-age') {
      continue;
    }
    const value = directive.substring(equals + 1).trim().replace(/^"|"$/g, '');
    const seconds = Number(value);
    if (Number.isInteger(seconds) && seconds >= 0) {
      return seconds * 1000;
    }
    return null;
  }
  return null;
}

/**
 * The message for a failure reason, whether it is an Error, a string, or
 * neither.
 *
 * @param {*} reason The failure reason.
 * @returns {string} The message describing the reason.
 */
function reasonText (reason) {
  if (reason instanceof Error) {
    return reason.message;
  }
  return typeof reason === 'string' ? reason : 'the fetch did not complete';
}

module.exports = {
  Fetcher,
  succeeded,
  failed,
  headerValue
};
