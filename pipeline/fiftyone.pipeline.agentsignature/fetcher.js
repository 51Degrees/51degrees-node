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

const crypto = require('crypto');
const { performance } = require('perf_hooks');

const { ADDRESS_REFUSED, isSafeUrl } = require('./addressSafety');
const { parseDirectory, findKey, keyToJwk } = require('./keyDirectory');
const { parseAgentCard } = require('./agentCard');
const {
  AGENT_TYPE_DIRECTORY,
  AGENT_TYPE_JWKS_URI,
  AGENT_TYPE_CIMD,
  DIRECTORY_MEDIA_TYPE
} = require('./signatureAgent');
const { tryParseDictionary } = require('./structuredFieldParser');
const { tryGetParameter } = require('./structuredField');
const { tryBuildDirectoryCandidate } = require('./signatureInput');
const {
  trimWhitespace,
  buildSignatureBase,
  buildAuthority,
  asciiBytes
} = require('./signatureBase');
const { resolveAlgorithm, verify } = require('./verify');
const {
  asItIs, configuredAddress, configuredReason, format, loggable
} = require('./format');
const TimedOut = require('./timedOut');
const C = require('./constants');
const packageVersion = require('./package.json').version;

const WARNINGS_RESET_MS = C.WARNINGS_RESET_MINUTES * 60 * 1000;

// The status a directory response must have, and the media type a set of keys
// named directly may use in place of the directory media type.
const STATUS_OK = 200;
const JSON_MEDIA_TYPE = 'application/json';
const TEXT_MEDIA_TYPE = 'text/plain';
// The content digest member the response signature's body is checked against.
const DIGEST_SHA_256 = 'sha-256';

/**
 * What one fetch of a key directory found. A successful entry holds the
 * directory; a failed entry holds the reason, which the element reports as the
 * Unverified status, not as evidence against the agent.
 *
 * @param {object|null} directory The directory, or null where the fetch failed.
 * @param {number} fetchedAt When the fetch finished, in milliseconds of the
 * monotonic clock, which the cache ages the entry from.
 * @param {string|null} failureReason Why the fetch failed, or null on success.
 * @param {number|null} maxAge The response's max-age in milliseconds, or null.
 * @param {object|null} card The agent card the keys came from, for a cimd
 * member, or null.
 * @returns {object} The entry.
 */
function directoryEntry (directory, fetchedAt, failureReason, maxAge, card) {
  return {
    directory,
    fetchedAt,
    failureReason,
    maxAge,
    card: card || null,
    isSuccess: directory !== null
  };
}

/**
 * A successful directory entry holding the directory that was read.
 *
 * @param {object} directory The directory that was read.
 * @param {number} fetchedAt When the fetch finished, in milliseconds of the
 * monotonic clock.
 * @param {number|null} maxAge The response's max-age in milliseconds, or null.
 * @param {object} [card] The agent card the keys came from, for a cimd member.
 * @returns {object} The entry.
 */
function succeeded (directory, fetchedAt, maxAge, card) {
  return directoryEntry(directory, fetchedAt, null, maxAge, card || null);
}

/**
 * A failed directory entry holding the reason the fetch did not complete.
 *
 * @param {number} fetchedAt When the fetch finished, in milliseconds of the
 * monotonic clock.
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
 * A directory response that carries its own signature under the directory tag
 * is checked against the key the signature names in the body. A response with
 * no signature is accepted, because the directory draft only recommends
 * signing one. A cimd member is read as an agent card and the keys it points
 * to, and a registry of cards is read one address to a line.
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
   * @param {Function} [options.monotonicClock] Reads a time in milliseconds
   * that setting the system clock does not move, which limits each fetch.
   * @param {number} options.maxResponseBytes The most of a body that is read.
   * @param {string} [options.userAgent] The User-Agent header value.
   * @param {Function} [options.log] Writes a message at a log level.
   */
  constructor (options) {
    this.client = options.client;
    this.clock = options.clock || (() => Date.now());
    this.monotonicClock = options.monotonicClock || (() => performance.now());
    this.maxResponseBytes = options.maxResponseBytes;
    this.userAgent = options.userAgent ||
      `fiftyone.pipeline.agentsignature/${packageVersion}`;
    this.log = options.log || (() => {});
    // The kind of document and the address, cut to the longest a log line gives
    // but with its query, of each fetch a warning has been written for, and
    // when the first of them was, by the monotonic clock. The agent cards a
    // registry lists are held apart, so they take no place from what a request
    // names.
    this.warned = { keys: new Set(), since: 0 };
    this.warnedCards = { keys: new Set(), since: 0 };
  }

  /**
   * Fetch the keys at `url` for a member of type `agentType`, abandoning the
   * fetch at `deadline`. Gives a failed entry for anything that goes wrong, and
   * rejects only where the client gives no response, or one that is not in the
   * form it should be, which the caller logs through abandoned.
   *
   * @param {string} url The address to fetch.
   * @param {string} agentType The member type.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds of the monotonic clock.
   * @param {object} [attempt] Given the address the fetch is on and the kind of
   * document asked for there, for a caller that gives the fetch up to pass to
   * abandoned. Where it holds a `textToLog` function, that gives the text to log
   * for the address and for why it could not be read.
   * @returns {Promise<object>} The directory entry.
   */
  async fetch (url, agentType, deadline, attempt = {}) {
    startOn(attempt, url, agentType);
    if (!isSafeUrl(url)) {
      return this.failed(attempt, 'the address may not be fetched', false);
    }
    if (agentType === AGENT_TYPE_CIMD) {
      return this.fetchCardAndKeys(attempt, deadline);
    }
    return this.fetchDirectory(attempt, deadline);
  }

  /**
   * The entry for a fetch the caller gives up, once that has been logged. The
   * fetch is not canceled, but logs no failure of its own after this.
   *
   * @param {object} attempt The attempt given to fetch.
   * @param {string} reason Why the fetch was given up.
   * @returns {object} The entry.
   */
  abandoned (attempt, reason) {
    const entry = this.failed(attempt, reason);
    attempt.stopped = true;
    return entry;
  }

  /**
   * Read a directory the agent carried inline in a data: URI.
   *
   * @param {string} url The data: URI.
   * @param {Buffer} content The directory bytes.
   * @returns {object} The directory entry.
   */
  readInline (url, content) {
    // The address is the whole key set, so a log line says what it is instead.
    const name = 'data:';
    const directory = parseDirectory(content.toString('utf8'));
    if (directory === null) {
      // Nothing was fetched, so this is no failed fetch to warn of.
      return this.failed({ url: name, agentType: AGENT_TYPE_DIRECTORY },
        'the directory could not be read', false);
    }
    this.logKeyTimes({ url: name }, directory);
    return succeeded(directory, this.monotonicClock(), null);
  }

  async fetchDirectory (attempt, deadline, card) {
    const { url, agentType } = attempt;
    let response;
    try {
      response = await this.send(
        url, DIRECTORY_MEDIA_TYPE, deadline, attempt.signal);
    } catch (reason) {
      return this.failed(attempt, reasonText(reason), wasTried(reason));
    }
    const refused = refusal(response, url);
    if (refused !== null) {
      return this.failed(attempt, refused);
    }
    const type = mediaType(response);
    if (!isAcceptableMediaType(type, agentType)) {
      return this.failed(attempt, `the media type was ${type || 'absent'}`);
    }
    const body = this.readBody(response);
    if (body === null) {
      return this.failed(attempt, 'the document was too long to read');
    }
    const directory = parseDirectory(body.toString('utf8'));
    if (directory === null) {
      return this.failed(attempt, 'the directory could not be read');
    }
    const reason = verifyResponseSignature(url, response, body, directory);
    if (reason !== null) {
      return this.failed(attempt, reason);
    }
    this.logKeyTimes(attempt, directory);
    return succeeded(directory, this.monotonicClock(), maxAge(response), card || null);
  }

  /**
   * Fetch an agent card and the keys it points to, for a cimd member. The card
   * may carry its keys inline, or name an address they are fetched from, which
   * is checked as the member's own address was.
   *
   * @param {{url: string, agentType: string}} attempt The agent card's address,
   * and the member type.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds of the monotonic clock.
   * @returns {Promise<object>} The directory entry, carrying the card.
   */
  async fetchCardAndKeys (attempt, deadline) {
    const { url } = attempt;
    const { card, reason, tried } =
      await this.readCard(url, deadline, attempt.signal);
    if (card === null) {
      return this.failed(
        attempt, `the agent card could not be read because ${reason}`, tried);
    }
    if (card.jwks !== null) {
      this.logKeyTimes(attempt, card.jwks);
      return succeeded(card.jwks, this.monotonicClock(), null, card);
    }
    if (card.jwksUri === null || card.jwksUri === '') {
      return this.failed(attempt, 'the agent card names no keys');
    }
    // The card was fetched because of a header the sender wrote, so the address
    // it names is checked as the header's own is.
    if (!isSafeUrl(card.jwksUri)) {
      return this.failed(
        attempt, 'the agent card names an address that may not be fetched', false);
    }
    startOn(attempt, card.jwksUri, AGENT_TYPE_JWKS_URI);
    return this.fetchDirectory(attempt, deadline, card);
  }

  /**
   * Fetch an agent card a registry lists, or null where it cannot be read, once
   * the reason has been logged.
   *
   * @param {string} url The agent card's address.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds of the monotonic clock.
   * @param {object} [attempt] Given the address, for a caller that gives the
   * fetch up to pass to cardFailed.
   * @returns {Promise<object|null>} The card, or null where it cannot be read.
   */
  async fetchCard (url, deadline, attempt = {}) {
    Object.assign(attempt, { url, agentType: AGENT_TYPE_CIMD });
    try {
      const { card, reason, tried } = await this.readCard(url, deadline);
      return card === null ? this.cardFailed(attempt, reason, tried) : card;
    } catch (error) {
      return this.cardFailed(attempt, 'the fetch did not complete');
    }
  }

  /**
   * No card, once the reason has been logged, the first time only.
   *
   * @param {object} attempt The attempt given to fetchCard.
   * @param {string} reason Why the card could not be read.
   * @param {boolean} [tried] Whether a fetch was tried, rather than refused.
   * @returns {null} No card.
   */
  cardFailed (attempt, reason, tried = true) {
    if (!attempt.stopped) {
      attempt.stopped = true;
      this.logUnread(C.MESSAGE_CARD_FETCH_FAILED,
        { ...attempt, address: configuredAddress(attempt.url) },
        reason, tried, this.warnedCards);
    }
    return null;
  }

  /**
   * Fetch an agent card. A card is read only from a 200 that was not redirected
   * and is within the response limit.
   *
   * @param {string} url The agent card's address.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds of the monotonic clock.
   * @param {AbortSignal} [signal] Ends the fetch sooner.
   * @returns {Promise<{card: (object|null), reason: (string|null),
   * tried: boolean}>} The card, or null and the reason it could not be read, and
   * whether a fetch of it was tried.
   */
  async readCard (url, deadline, signal) {
    let response;
    try {
      response = await this.send(url, JSON_MEDIA_TYPE, deadline, signal);
    } catch (reason) {
      return {
        card: null,
        reason: configuredText(reason, url),
        tried: wasTried(reason)
      };
    }
    const refused = refusal(response, url);
    if (refused !== null) {
      return { card: null, reason: refused, tried: true };
    }
    const body = this.readBody(response);
    if (body === null) {
      return { card: null, reason: 'the document was too long to read', tried: true };
    }
    const card = parseAgentCard(body.toString('utf8'), url);
    return {
      card,
      reason: card === null ? 'it is not an agent card' : null,
      tried: true
    };
  }

  /**
   * Read the addresses of the agent cards a registry lists. A registry is a
   * plain text document, one address to a line, and is read only from an
   * address that may be fetched and a 200 within the response limit. Nothing
   * is thrown: anything that goes wrong gives no addresses, because a registry
   * only adds description to a result that is already decided.
   *
   * @param {string} url The registry's address.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds of the monotonic clock.
   * @param {object} [attempt] Given the address, for a caller that gives the
   * fetch up to pass to registryFailed.
   * @returns {Promise<string[]>} The card addresses, or none.
   */
  async fetchRegistry (url, deadline, attempt = {}) {
    attempt.url = url;
    if (!isSafeUrl(url)) {
      return this.registryFailed(attempt, 'the address may not be fetched');
    }
    let response;
    try {
      response = await this.send(url, TEXT_MEDIA_TYPE, deadline);
    } catch (reason) {
      return this.registryFailed(attempt, configuredText(reason, url));
    }
    try {
      const refused = refusal(response, url);
      if (refused !== null) {
        return this.registryFailed(attempt, refused);
      }
      const body = this.readBody(response);
      if (body === null) {
        return this.registryFailed(attempt, 'the document was too long to read');
      }
      return parseRegistry(body.toString('utf8'));
    } catch (error) {
      // The client gave no response, or a body that holds no bytes.
      return this.registryFailed(attempt, 'the fetch did not complete');
    }
  }

  /**
   * Ask the client for a document.
   *
   * @param {string} url The address.
   * @param {string} accept The media type asked for.
   * @param {number} deadline The time the fetch is abandoned at, in
   * milliseconds of the monotonic clock.
   * @param {AbortSignal} [signal] Ends the fetch sooner, where it can be.
   * @returns {Promise<object>} The response.
   */
  async send (url, accept, deadline, signal) {
    if (signal !== undefined && signal.aborted) {
      throw new OutOfTime('the fetch was ended');
    }
    const timeout = deadline - this.monotonicClock();
    if (timeout <= 0) {
      throw new OutOfTime('the fetch timed out');
    }
    const response = await this.client.get({
      url,
      accept,
      userAgent: this.userAgent,
      // A whole number of milliseconds, because AbortSignal.timeout takes no
      // other. It's rounded up, so it's never 0, and an answer after the
      // deadline is refused below.
      timeout: Math.ceil(timeout),
      maxResponseBytes: this.maxResponseBytes,
      ...(signal === undefined ? {} : { signal })
    });
    // A client that holds the thread answers before the timer that ends the
    // fetch can run, so the time is checked here as well.
    if (this.monotonicClock() >= deadline) {
      throw new TimedOut('the fetch timed out');
    }
    return response;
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

  /**
   * A failed directory entry, once the reason has been logged, unless the fetch
   * was given up, which was logged then.
   *
   * @param {object} attempt The address that was asked for, the kind of document
   * it was asked for as, and whether the fetch was given up.
   * @param {string} reason Why the directory could not be read.
   * @param {boolean} [tried] Whether a fetch was tried, rather than refused.
   * @returns {object} The entry.
   */
  failed (attempt, reason, tried = true) {
    if (!attempt.stopped) {
      this.logUnread(C.MESSAGE_DIRECTORY_FETCH_FAILED, attempt, reason, tried);
    }
    return failed(this.monotonicClock(), reason);
  }

  /**
   * Log a key directory or an agent card that could not be read. The first time
   * a fetch of each address was tried for each kind of document is a warning,
   * for as many of them as are remembered, and every other time is a debug
   * message. One that was refused, so was never tried, is a debug message and is
   * not remembered. They are all forgotten an hour after the first of them was
   * warned of.
   *
   * @param {string} message The message template.
   * @param {{url: string, agentType: string,
   * textToLog?: function(string): string}} attempt The address that was asked
   * for, the kind of document it was asked for as, and what gives the text to
   * log, where there is a request.
   * @param {string} reason Why it could not be read.
   * @param {boolean} tried Whether a fetch was tried.
   * @param {{keys: Set<string>, since: number}} [warned] What has been warned
   * of, and when the first of it was.
   */
  logUnread (message, attempt, reason, tried, warned = this.warned) {
    const key = `${attempt.agentType} ${loggable(attempt.url)}`;
    const now = this.monotonicClock();
    if (now - warned.since >= WARNINGS_RESET_MS) {
      warned.keys.clear();
    }
    const warns = tried &&
      warned.keys.size < C.MAXIMUM_LOGGED_ADDRESSES &&
      !warned.keys.has(key);
    if (warns) {
      if (warned.keys.size === 0) {
        warned.since = now;
      }
      warned.keys.add(key);
    }
    this.log(warns ? 'warn' : 'debug', format(
      message, addressToLog(attempt), loggable(textToLogOf(attempt)(reason))));
  }

  /**
   * No card addresses, once the reason has been logged, the first time only.
   *
   * @param {{url: string}} attempt The attempt given to fetchRegistry.
   * @param {string} reason Why the registry could not be read.
   * @returns {string[]} No addresses.
   */
  registryFailed (attempt, reason) {
    if (!attempt.stopped) {
      attempt.stopped = true;
      this.log('warn', format(C.MESSAGE_REGISTRY_FETCH_FAILED,
        loggable(configuredAddress(attempt.url)),
        loggable(reason)));
    }
    return [];
  }

  /**
   * Log a directory whose key times were in milliseconds, which the drafts
   * give in seconds.
   *
   * @param {object} attempt The attempt, with the address the directory came
   * from.
   * @param {object} directory The directory.
   */
  logKeyTimes (attempt, directory) {
    if (directory.timesInMilliseconds) {
      this.log('debug', format(
        C.MESSAGE_MILLISECOND_KEY_TIMES, addressToLog(attempt)));
    }
  }
}

/**
 * What gives the text to log for a text of an attempt.
 *
 * @param {object} attempt The attempt.
 * @returns {function(string): string} Gives the text, which is the same text
 * where the attempt is for no request.
 */
function textToLogOf (attempt) {
  return attempt.textToLog || asItIs;
}

/**
 * Put an attempt on an address, and work out the address to log.
 *
 * @param {object} attempt The attempt.
 * @param {string} url The address, which is fetched as it is.
 * @param {string} agentType The kind of document asked for there.
 */
function startOn (attempt, url, agentType) {
  Object.assign(attempt, {
    url, agentType, address: textToLogOf(attempt)(url)
  });
}

/**
 * The address of an attempt as a log line carries it.
 *
 * @param {object} attempt The attempt.
 * @returns {string} The address to log.
 */
function addressToLog (attempt) {
  return loggable(attempt.address === undefined
    ? textToLogOf(attempt)(attempt.url)
    : attempt.address);
}

/**
 * The error for a fetch whose time was up before its request was sent.
 */
class OutOfTime extends TimedOut {}

/**
 * Whether a fetch that failed was tried, which it was unless the client refused
 * every address of the host, or its time was up before its request was sent.
 *
 * @param {*} reason What the fetch was rejected with.
 * @returns {boolean} Whether the fetch was tried.
 */
function wasTried (reason) {
  return !(reason instanceof OutOfTime) &&
    (!(reason instanceof Error) || reason.code !== ADDRESS_REFUSED);
}

/**
 * Why a response is not the document asked for, or null where it is. A
 * document is read only from a 200 at the address asked for, because the
 * address is what ties a key set or a card to its agent.
 *
 * @param {object} response The response.
 * @param {string} url The address asked for.
 * @returns {string|null} The reason, or null.
 */
function refusal (response, url) {
  if (response.status === undefined || response.status === null) {
    // The client answered with something that is not a response.
    return 'the fetch did not complete';
  }
  if (response.status !== STATUS_OK) {
    return `the response status was ${response.status}`;
  }
  return wasRedirected(response, url) ? 'the request was redirected' : null;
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
    return /^\d+$/.test(value) ? Number(value) * 1000 : null;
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

/**
 * The text of the reason a fetch of a registry, or of a card one lists, was
 * rejected with, as the log gives it.
 *
 * @param {*} reason What the fetch was rejected with.
 * @param {string} url The address that was asked for.
 * @returns {string} The text, which still has to be made loggable.
 */
function configuredText (reason, url) {
  const text = reasonText(reason);
  return reason instanceof TimedOut ? text : configuredReason(text, url);
}

/**
 * Check the signature a key directory response carries under the directory
 * tag, with the key in the body its keyid names. A response with no signature
 * headers is accepted, because the directory draft only recommends them, and
 * one signed under another tag says nothing about the directory.
 *
 * @param {string} url The address the directory was fetched from.
 * @param {object} response The response.
 * @param {Buffer} body The response body.
 * @param {object} directory The directory read from the body.
 * @returns {string|null} The reason the signature is not acceptable, or null
 * where the response is accepted.
 */
function verifyResponseSignature (url, response, body, directory) {
  // The body digest is checked whenever a Content-Digest header is present,
  // whether or not the response is signed. A header that cannot be read, or one
  // with no sha-256 member, is not evidence against the response; a readable
  // sha-256 member that does not match the body makes the directory unavailable.
  const digestHeader = headerValue(response, 'content-digest');
  if (digestHeader !== null && digestMismatches(digestHeader, body)) {
    return 'the content digest did not match the body';
  }
  // A Signature-Input that is absent or cannot be read counts as no signature
  // headers, so the response is accepted; the directory draft only recommends
  // them.
  const inputHeader = headerValue(response, 'signature-input');
  if (inputHeader === null) {
    return null;
  }
  const input = tryParseDictionary(inputHeader);
  if (!input.found) {
    return null;
  }
  // Only the label tagged for the directory matters. One under any other tag,
  // or none at all, says nothing about the directory, so it is accepted.
  const signatureHeader = headerValue(response, 'signature');
  const signature = signatureHeader === null
    ? null
    : tryParseDictionary(signatureHeader);
  const built = tryBuildDirectoryCandidate(
    input.value,
    signature !== null && signature.found ? signature.value : null,
    C.TAG_DIRECTORY);
  if (!built.directory) {
    return null;
  }
  // A directory-tagged label is present, so the Signature header and that
  // label's member must be readable for the signature check to pass.
  if (built.value === null) {
    return 'the response signature headers could not be read';
  }
  const candidate = built.value;
  const base = buildSignatureBase(
    candidate, responseResolver(response, requestAuthority(url)));
  if (base.tooLarge) {
    return 'the signature base of the response would be longer than the limit';
  }
  if (base.text === null) {
    return 'a covered component of the response signature could not be rebuilt';
  }
  const key = findKey(directory, candidate.keyId || '');
  if (key === null) {
    return 'the response signature named a key the directory does not hold';
  }
  const jwk = keyToJwk(key);
  const algorithm = resolveAlgorithm(jwk, candidate.algorithm);
  if (!algorithm.supported ||
      !verify(algorithm.name, asciiBytes(base.text), candidate.signature, jwk)) {
    return 'the response signature did not check out';
  }
  return null;
}

/**
 * A resolver for the covered components of a key directory response signature.
 * The directory draft has the response cover the authority of the request,
 * written with ;req, and otherwise covers its own response headers.
 *
 * @param {object} response The response.
 * @param {string|null} authority The authority of the request.
 * @returns {Function} A function resolving a covered component to its value.
 */
function responseResolver (response, authority) {
  return (component) => {
    if (typeof component.value !== 'string') {
      return null;
    }
    const params = component.parameters || [];
    // The strict serialization, byte serialization and trailers forms, and a
    // named member of a dictionary header, are not supported here, so a
    // component of any kind that asks for one cannot be rebuilt.
    if (['sf', 'bs', 'tr', 'key'].some((form) => hasParameter(params, form))) {
      return null;
    }
    const name = component.value;
    if (name === '@authority') {
      return hasParameter(params, 'req') ? authority : null;
    }
    // A request header or any other derived component is not carried back here.
    if (name.startsWith('@') || hasParameter(params, 'req')) {
      return null;
    }
    const value = headerValue(response, name);
    return value === null ? null : trimWhitespace(value);
  };
}

/**
 * Whether a Content-Digest header's sha-256 member matches the body. Only
 * SHA-256 is checked, because that is what the directory draft uses, and a
 * digest of any other kind is not evidence against the response.
 *
 * @param {string} header The Content-Digest header value.
 * @param {Buffer} body The response body.
 * @returns {boolean} Whether a readable sha-256 member does not match the body.
 * A header that cannot be read, or one with no sha-256 member, is not evidence
 * against the response, so it does not count as a mismatch.
 */
function digestMismatches (header, body) {
  const dictionary = tryParseDictionary(header);
  if (!dictionary.found) {
    return false;
  }
  const member = dictionary.value.tryGetValue(DIGEST_SHA_256);
  if (!member.found || member.value.isInnerList ||
      !Buffer.isBuffer(member.value.item.value)) {
    return false;
  }
  const actual = crypto.createHash('sha256').update(body).digest();
  return Buffer.compare(member.value.item.value, actual) !== 0;
}

/**
 * The authority of the request that fetched the directory, which its response
 * signature covers with ;req.
 *
 * @param {string} url The address fetched.
 * @returns {string|null} The authority, or null where the address cannot be
 * read.
 */
function requestAuthority (url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (error) {
    return null;
  }
  if (parsed.hostname === '') {
    return null;
  }
  const authority = parsed.port === ''
    ? parsed.hostname
    : `${parsed.hostname}:${parsed.port}`;
  return buildAuthority(authority, parsed.protocol.replace(':', ''));
}

/**
 * Whether the parameters hold one of the given name.
 *
 * @param {Array} params The parameters.
 * @param {string} name The parameter name.
 * @returns {boolean} Whether a parameter of that name is present.
 */
function hasParameter (params, name) {
  return tryGetParameter(params, name).found;
}

/**
 * The card addresses a registry lists. A registry is a plain text document,
 * one address to a line. Everything after a '#' on a line is a comment, a line
 * with no address is skipped, and only an address that may be fetched is kept,
 * because a registry chooses the addresses the element then reads.
 *
 * @param {string} text The registry text.
 * @returns {string[]} The card addresses.
 */
function parseRegistry (text) {
  const result = [];
  if (!text) {
    return result;
  }
  for (const rawLine of text.split('\n')) {
    let line = rawLine;
    const comment = line.indexOf('#');
    if (comment >= 0) {
      line = line.substring(0, comment);
    }
    line = line.trim();
    if (line.length === 0) {
      continue;
    }
    if (isSafeUrl(line)) {
      result.push(line);
    }
  }
  return result;
}

module.exports = {
  Fetcher,
  succeeded,
  failed,
  headerValue,
  parseRegistry
};
