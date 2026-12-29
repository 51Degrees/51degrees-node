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

const { performance } = require('perf_hooks');

const {
  FlowElement,
  ElementDataDictionary,
  BasicListEvidenceKeyFilter,
  AspectPropertyValue
} = require('fiftyone.pipeline.core');

const { evaluate, absentOutcome } = require('./outcome');
const { Fetcher } = require('./fetcher');
const { DirectoryCache, fetchWithLimit } = require('./directoryCache');
const { createHttpsClient } = require('./httpsClient');
const { isSafeUrl } = require('./addressSafety');
const { AGENT_TYPE_DIRECTORY } = require('./signatureAgent');
const { HEADER_SOURCE, QUERY_SOURCE } = require('./signatureBase');
const { SCHEME_KEYS, GATEWAY_KEYS, requestScheme } = require('./scheme');
const { HMAC_SHA256 } = require('./verify');
const { asItIs, format, loggable } = require('./format');
const { trimWhitespace } = require('./text');
const C = require('./constants');

/**
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('fiftyone.pipeline.core').Pipeline} Pipeline
 */

// The evidence keys of the signature headers under each source. The base's own
// host, protocol and request-line keys come from the signatureBase source.
const HEADER_KEYS = {
  signature: 'header.signature',
  input: 'header.signature-input',
  agent: 'header.signature-agent'
};
const QUERY_KEYS = {
  signature: 'query.signature',
  input: 'query.signature-input',
  agent: 'query.signature-agent'
};

// The evidence key of the web request view, which carries the request method,
// path and query that Evidence.add does not surface on their own.
const HTTP_REQUEST_VIEW = 'server.http-request';

/**
 * A property value holding `value`, or the message saying why there is none
 * where `value` is null or empty.
 *
 * @param {*} value The value to wrap, or null or empty text for no value.
 * @param {string} [noValueMessage] Why the property has no value.
 * @returns {AspectPropertyValue} The wrapped property value.
 */
function property (value, noValueMessage) {
  if (value === null || value === undefined || value === '') {
    return new AspectPropertyValue(noValueMessage);
  }
  return new AspectPropertyValue(null, value);
}

/**
 * The point in time a signature time names, which is a time a Date can hold
 * because the element refuses a signature with any other.
 *
 * @param {number|null} seconds The time in Unix seconds, or null for none.
 * @returns {Date|null} The point in time, or null.
 */
function dateOf (seconds) {
  return seconds === null ? null : new Date(seconds * 1000);
}

/**
 * The element's properties for one outcome, each with its value or the reason
 * it has none.
 *
 * @param {object} outcome The outcome of checking the request's signature.
 * @returns {object} The property values by property name.
 */
function propertiesOf (outcome) {
  const detail = (value) => property(value, outcome.missingMessage);
  const card = (value) => property(value, C.NO_VALUE_NO_CARD);
  return {
    [C.PROPERTY_STATUS]: property(outcome.status),
    [C.PROPERTY_REASON]: property(outcome.reason),
    [C.PROPERTY_AGENT]: detail(outcome.agent),
    [C.PROPERTY_KEY_ID]: detail(outcome.keyId),
    [C.PROPERTY_ALGORITHM]: detail(outcome.algorithm),
    [C.PROPERTY_CREATED]: detail(dateOf(outcome.created)),
    [C.PROPERTY_EXPIRES]: detail(dateOf(outcome.expires)),
    [C.PROPERTY_NONCE]: detail(outcome.nonce),
    [C.PROPERTY_PURPOSE]: property(outcome.purpose, outcome.directoryWasRead
      ? C.NO_VALUE_PURPOSE_NOT_STATED
      : C.NO_VALUE_PURPOSE_NOT_READ),
    [C.PROPERTY_NAME]: card(outcome.name),
    [C.PROPERTY_PRODUCT_TOKEN]: card(outcome.productToken),
    [C.PROPERTY_CARD_URL]: card(outcome.cardUrl)
  };
}

// The answer for a request with no signature, which nearly every request is.
// It is made once and frozen, because every such request is given the same
// values.
const ABSENT_PROPERTIES = Object.freeze(propertiesOf(absentOutcome()));
Object.values(ABSENT_PROPERTIES).forEach(Object.freeze);

// The answer for a request with a signature another server passed on, where
// forwarded evidence is not trusted. It is made once, as the one above is.
const PASSED_ON_PROPERTIES = Object.freeze(propertiesOf({
  ...absentOutcome(),
  status: C.STATUS_UNVERIFIED,
  reason: C.REASON_FORWARDED_NOT_TRUSTED,
  missingMessage: C.NO_VALUE_DETAIL_PASSED_ON
}));
Object.values(PASSED_ON_PROPERTIES).forEach(Object.freeze);

/**
 * Reads the three HTTP headers an automated agent sends when it signs its
 * request under the IETF Web Bot Auth protocol, checks the signature against
 * the public key the agent publishes, and reports what the signature proves.
 * Where the request carries a signature tagged web-bot-auth, it sets
 * `device.IsCrawler` true through the data it shares with the device element,
 * whatever the signature's outcome. It writes no device data, and adds no
 * error, where the pipeline has no device element.
 */
class AgentSignatureElement extends FlowElement {
  constructor (options = {}) {
    super(...arguments);
    this.dataKey = C.ELEMENT_DATA_KEY;
    this.sharedDataKeys = [C.DEVICE_DATA_KEY];

    this.clock = options.clock || (() => Date.now());
    // A clock that setting the system clock does not move limits each fetch and
    // each request's waits, and says how long what was warned of is remembered.
    this.monotonicClock = options.monotonicClock || (() => performance.now());
    // A configuration read from text may give a number or a flag as a string,
    // so each is read for its type. A period or a size that cannot be used is
    // refused here, so a mistake in the settings is found when the element is
    // built rather than by the first request.
    this.clockSkew = periodOf(options, 'clockSkew', C.DEFAULT_CLOCK_SKEW);
    this.maxLifetime = periodOf(options, 'maxLifetime', C.DEFAULT_MAX_LIFETIME);
    // The bare quoted string Signature-Agent form is read by default, as the
    // .NET package reads it, so the rule is the same in every language.
    this.allowLegacySignatureAgent =
      boolOr(options.allowLegacySignatureAgent, true);
    this.allowInlineDirectory = boolOr(options.allowInlineDirectory, false);
    this.trustForwardedEvidence = boolOr(options.trustForwardedEvidence, false);
    /** @type {string|null} */
    this.fixedScheme = fixedSchemeOf(options);
    // These two are timed by a Node timer, which fires at once where it is set
    // for longer than it can run, so each is held to that.
    this.waitBudget = Math.min(C.MAXIMUM_TIMER_MS,
      periodOf(options, 'waitBudget', C.DEFAULT_WAIT_BUDGET));
    this.fetchTimeout = Math.min(C.MAXIMUM_TIMER_MS,
      periodOf(options, 'fetchTimeout', C.DEFAULT_FETCH_TIMEOUT));

    // A host may supply its own client; otherwise the element uses one that
    // fetches over HTTPS and connects only to a globally reachable address, so
    // an element built from a configuration works. The fetcher is kept so any
    // configured registry can use it directly.
    const fetching = {
      client: options.httpClient || createHttpsClient(),
      clock: this.clock,
      monotonicClock: this.monotonicClock,
      maxResponseBytes: sizeOf(
        options, 'maxResponseBytes', C.DEFAULT_MAX_RESPONSE_BYTES)
    };
    this.fetcher = new Fetcher({
      ...fetching,
      log: (level, message) => this._log(level, message)
    });
    // The reachability check logs its own result, so its fetch logs nothing and
    // leaves the warning for its address to the requests.
    this.reachabilityFetcher = new Fetcher(fetching);

    // A directory cache may be given in for testing; otherwise one is built
    // over the fetcher.
    this.cache = options.cache || new DirectoryCache({
      fetcher: this.fetcher,
      clock: this.clock,
      monotonicClock: this.monotonicClock,
      size: sizeOf(options, 'cacheSize', C.DEFAULT_CACHE_SIZE),
      times: {
        lifetime: periodOf(options, 'cacheLifetime', C.DEFAULT_CACHE_LIFETIME),
        negativeLifetime: periodOf(options, 'negativeCacheLifetime',
          C.DEFAULT_NEGATIVE_CACHE_LIFETIME),
        waitBudget: this.waitBudget,
        fetchTimeout: this.fetchTimeout
      }
    });

    // Where an address to check has been configured, it is fetched once in the
    // background when the element joins a pipeline, so the log says plainly
    // whether this deployment can reach the keys agents publish. A pipeline is
    // where the element has a log to write to.
    this.reachabilityCheckUrl = options.reachabilityCheckUrl || null;
    this.reachabilityCheckDone = Promise.resolve();

    // A registry of agent cards may be configured, each read only from an
    // address that may be fetched, so an address that is not is dropped with a
    // warning. The cards are loaded once, in the background, the first time one
    // is wanted, because a card never changes whether a signature is valid.
    const configured = Array.isArray(options.registries)
      ? options.registries
      : (typeof options.registries === 'string'
          ? [options.registries]
          : (options.registry ? [options.registry] : []));
    this.registries = [];
    this.ignoredRegistries = [];
    for (const registry of configured) {
      if (isSafeUrl(registry)) {
        this.registries.push(registry);
      } else {
        this.ignoredRegistries.push(registry);
      }
    }
    this._cardsByKeyUrl = null;

    // The key ids a shared secret warning has been written for, each cut as in a
    // log line, and when the first of them was, by the monotonic clock.
    this._sharedSecretKeys = new Set();
    this._sharedSecretSince = 0;

    this.registrationCallbacks.push((pipeline) => this.onRegistered(pipeline));

    // Forwarded evidence is read only where the caller trusts it, because a
    // web integration turns query string parameters into evidence under the
    // query prefix, and a visitor could otherwise put a captured signature in
    // the address bar and have it checked in place of the request that arrived.
    const keys = sourceKeys(HEADER_SOURCE, HEADER_KEYS);
    // The query keys are accepted and not published with the keys above, as a
    // front server sends the header and never has to learn the query form.
    const unlisted = this.trustForwardedEvidence
      ? sourceKeys(QUERY_SOURCE, QUERY_KEYS)
      : [];
    // Where forwarded evidence is not trusted, two of them only say whether a
    // signature was passed on.
    const passedOn = this.trustForwardedEvidence
      ? []
      : [QUERY_KEYS.signature, QUERY_KEYS.input];
    // What settles the scheme describes how the request reached this server, so
    // it is not published either. Vary names the gateway's headers where they
    // count. With a fixed scheme none is read.
    const isSchemeRead = this.fixedScheme === null;
    if (isSchemeRead) {
      unlisted.push(...SCHEME_KEYS);
    }
    this.evidenceKeyFilter = new BasicListEvidenceKeyFilter(keys, {
      unlisted: [...unlisted, ...passedOn],
      unlistedVary: isSchemeRead && this.trustForwardedEvidence ? GATEWAY_KEYS : []
    });
    // A core from another release can ignore the unlisted keys, and what they
    // hold would then not be read. A signature that was passed on is then
    // reported as none, which needs no refusal.
    if (unlisted.some((key) => !this.evidenceKeyFilter.filterEvidenceKey(key))) {
      throw new Error(C.ERROR_CORE_VERSION);
    }

    this.properties = {
      [C.PROPERTY_STATUS]: { type: 'string', description: 'Whether the request carried a verifiable Web Bot Auth signature.' },
      [C.PROPERTY_REASON]: { type: 'string', description: 'Why the signature has the status it has.' },
      [C.PROPERTY_AGENT]: { type: 'string', description: 'The agent the Signature-Agent header named.' },
      [C.PROPERTY_KEY_ID]: { type: 'string', description: 'The key id the signature named.' },
      [C.PROPERTY_ALGORITHM]: { type: 'string', description: 'The algorithm the signature was verified with.' },
      [C.PROPERTY_CREATED]: { type: 'datetime', description: 'When the signature was created, as a Date.' },
      [C.PROPERTY_EXPIRES]: { type: 'datetime', description: 'When the signature expires, as a Date.' },
      [C.PROPERTY_NONCE]: { type: 'string', description: 'The nonce the signature named.' },
      [C.PROPERTY_PURPOSE]: { type: 'string', description: 'What the agent says it uses fetched pages for.' },
      [C.PROPERTY_NAME]: { type: 'string', description: 'The agent name from the agent card.' },
      [C.PROPERTY_PRODUCT_TOKEN]: { type: 'string', description: 'The robots.txt product token from the agent card.' },
      [C.PROPERTY_CARD_URL]: { type: 'string', description: 'The address of the agent card.' }
    };
  }

  processInternal (flowData) {
    // Nearly every request has no signature at all, which is never evidence
    // against the request, so the headers are looked for before anything is
    // parsed.
    const evidence = flowData.evidence;
    if (!hasSignatureHeader(evidence, HEADER_KEYS) &&
        !(this.trustForwardedEvidence &&
          hasSignatureHeader(evidence, QUERY_KEYS))) {
      // Where forwarded evidence is trusted, one that was passed on has been
      // found above and is checked below.
      this.setProperties(flowData, wasPassedOn(evidence)
        ? PASSED_ON_PROPERTIES
        : ABSENT_PROPERTIES);
      return undefined;
    }
    return this.checkSignature(flowData);
  }

  /**
   * Give the flow data this element's properties.
   *
   * @param {FlowData} flowData The flow data being processed.
   * @param {object} properties The property values by property name.
   */
  setProperties (flowData, properties) {
    flowData.setElementData(new ElementDataDictionary({
      flowElement: this,
      contents: { ...properties }
    }));
  }

  /**
   * Check the signature of a request that carries either signature header, and
   * report what it proves.
   *
   * @param {FlowData} flowData The flow data being processed.
   */
  async checkSignature (flowData) {
    // Gives a text as the elements of the request's pipeline change it.
    const textToLog = (text) => flowData.textToLog(text, undefined, this);

    // A value that isn't in the evidence is looked for on the request view,
    // under the same key.
    const requestView = flowData.evidence.get(HTTP_REQUEST_VIEW);
    const read = (key) => {
      const value = flowData.evidence.get(key);
      if (value !== undefined) {
        return value;
      }
      if (requestView !== null && typeof requestView === 'object' &&
          Object.prototype.hasOwnProperty.call(requestView, key)) {
        return requestView[key];
      }
      return undefined;
    };

    // A signature header read as anything but a string, which a form parser or
    // evidence added by hand could produce, is treated as absent, because the
    // structured field parser reads a string, and the element never fails a
    // request.
    const readString = (key) => {
      const value = read(key);
      return typeof value === 'string' ? value : undefined;
    };

    // Forwarded evidence stands in for a header a trusted service moved into
    // the query, used only where the caller trusts it.
    const useQuery = this.trustForwardedEvidence &&
      hasSignatureHeader(flowData.evidence, QUERY_KEYS);
    const keys = useQuery ? QUERY_KEYS : HEADER_KEYS;
    const source = useQuery ? QUERY_SOURCE : HEADER_SOURCE;

    const outcome = await evaluate({
      signatureText: readString(keys.signature),
      inputText: readString(keys.input),
      agentHeader: readString(keys.agent),
      getEvidence: read,
      source,
      scheme: requestScheme(read, this, useQuery),
      cache: this.cache,
      clock: this.clock,
      // One wait budget for the whole request, counted from here, shared
      // across the directory, the card and every signature it carries.
      monotonicClock: this.monotonicClock,
      waitDeadline: this.monotonicClock() + this.waitBudget,
      clockSkew: this.clockSkew,
      maxLifetime: this.maxLifetime,
      allowLegacySignatureAgent: this.allowLegacySignatureAgent,
      allowInlineDirectory: this.allowInlineDirectory,
      findCardInRegistries: (keyUrl, budget) =>
        this.findCardInRegistries(keyUrl, budget),
      textToLog,
      reportUnsupportedAlgorithm: (algorithm, keyId) =>
        this.reportSharedSecret(algorithm, keyId, textToLog)
    });
    this.setProperties(flowData, propertiesOf(outcome));

    if (outcome.webBotAuth) {
      this.setIsCrawler(flowData);
    }
  }

  /**
   * Set IsCrawler to true in the device data. Where the pipeline has no device
   * element there is nothing to set. A member of a parallel group may not
   * write another element's data, which the pipeline was warned of when it was
   * built, so the request goes on without it.
   *
   * @param {FlowData} flowData The flow data being processed.
   */
  setIsCrawler (flowData) {
    let shared = false;
    try {
      // The value is wrapped as device detection wraps its own, so a reader
      // that expects device.iscrawler to carry a value reads true from it.
      shared = flowData.setValue(
        C.DEVICE_DATA_KEY,
        C.DEVICE_IS_CRAWLER,
        new AspectPropertyValue(null, true));
    } catch (error) {
      shared = false;
    }
    if (shared && !this._setValueChecked) {
      // The core package keeps the value set and the engines package reads it
      // back, so the first one set is read once to see that both do.
      this._setValueChecked = true;
      if (!readsIsCrawler(flowData)) {
        this._log('warn', C.MESSAGE_SET_VALUE_NOT_READ);
      }
    }
  }

  /**
   * Called when the element joins a pipeline. Warns where the element is
   * placed so that it cannot set IsCrawler, and starts the reachability check,
   * once, now that the element has a log to write to.
   *
   * @param {Pipeline} pipeline The pipeline the element joins.
   */
  onRegistered (pipeline) {
    const misplaced = placementWarning(pipeline, this);
    if (misplaced !== null) {
      // Written once the pipeline is built, so a listener added to it then
      // reads the warning.
      queueMicrotask(() => quietly(() => pipeline.log('warn', misplaced)));
    }
    if (this._registered) {
      return;
    }
    this._registered = true;
    this.startReachabilityCheck();
    // The ignored registries are logged once the element has joined the
    // pipeline and has a log to write to.
    if (this.ignoredRegistries.length > 0) {
      const ignored = this.ignoredRegistries;
      queueMicrotask(() => {
        for (const registry of ignored) {
          this._log('warn', format(C.MESSAGE_REGISTRY_IGNORED, registry));
        }
      });
    }
  }

  /**
   * A card describing the agent whose keys are at `keyUrl`, from a configured
   * registry, or null where there is none. The registries are read once, in
   * the background; a request that arrives before that finishes waits at most
   * the wait budget and then gets no card, because a card never changes whether
   * a signature is valid.
   *
   * @param {string} keyUrl The address the agent's keys are at.
   * @param {number} [budget] The time left to the request's shared wait budget,
   * in milliseconds; without one the configured budget stands.
   * @returns {Promise<object|null>} The card, or null where there is none.
   */
  async findCardInRegistries (keyUrl, budget) {
    if (this.registries.length === 0 || !keyUrl) {
      return null;
    }
    if (this._cardsByKeyUrl === null) {
      this._cardsByKeyUrl = this.loadCards();
    }
    const wait = budget === undefined ? this.waitBudget : budget;
    const cards = await waitForCards(this._cardsByKeyUrl, wait);
    return cards === null ? null : (cards.get(keyUrl) || null);
  }

  /**
   * Log a message to each pipeline the element is in. Most of what the element
   * logs is written from a timer or while a fetch holds its place, so what a
   * site's log listener throws is dropped, and the fetch finishes all the same.
   * Each pipeline is written to on its own, so the others still get the message.
   *
   * @param {string} type The log level.
   * @param {*} message The message.
   */
  _log (type, message) {
    for (const pipeline of this.pipelines || []) {
      quietly(() => pipeline.log(type, message));
    }
  }

  /**
   * Log a signature made with a shared secret, which the protocol forbids and
   * which points at a misconfigured agent. The first time for each key id is a
   * warning, for as many key ids as are remembered, and every other time is a
   * debug message. The key ids are all forgotten an hour after the first of them
   * was warned of.
   *
   * @param {string} algorithm The algorithm the signature was made with.
   * @param {string} keyId The key id the signature named.
   * @param {function(string): string} [textToLog] Gives the text of the key id
   * to log, before it is cut. It is logged as it is without one.
   */
  reportSharedSecret (algorithm, keyId, textToLog = asItIs) {
    if (algorithm !== HMAC_SHA256) {
      return;
    }
    const known = loggable(keyId);
    const now = this.monotonicClock();
    if (now - this._sharedSecretSince >= C.WARNINGS_RESET_MINUTES * 60 * 1000) {
      this._sharedSecretKeys.clear();
    }
    const warns = this._sharedSecretKeys.size < C.MAXIMUM_LOGGED_KEYS &&
      !this._sharedSecretKeys.has(known);
    if (warns) {
      if (this._sharedSecretKeys.size === 0) {
        this._sharedSecretSince = now;
      }
      this._sharedSecretKeys.add(known);
    }
    this._log(warns ? 'warn' : 'debug', format(
      C.MESSAGE_SHARED_SECRET, algorithm, loggable(textToLog(keyId))));
  }

  /**
   * Read every configured registry and the cards it lists, one after another,
   * sharing one time limit, into a map from the address a card's keys are at to
   * the card. A registry or card that cannot be read is logged and skipped,
   * because a card only adds description to a result that is already decided.
   * The time limit holds for a client that never answers as well. The read of
   * a registry ends with a warning that says how many of its cards could not be
   * read, if any, and each registry the time limit left unread has a warning.
   *
   * @returns {Promise<Map<string, object>>} The cards, by key address.
   */
  async loadCards () {
    const cards = new Map();
    const deadline = this.monotonicClock() + this.fetchTimeout;
    const reading = {
      left: [...this.registries],
      registry: null,
      count: null,
      attempt: null,
      stopped: false
    };
    await settlesWithin(
      this.readRegistries(cards, deadline, reading), this.fetchTimeout);
    reading.stopped = true;
    if (reading.attempt !== null) {
      this.fetcher.cardFailed(reading.attempt, 'the fetch timed out');
    }
    if (reading.count !== null) {
      this.logUnreadCards(reading.count);
    }
    if (reading.registry !== null) {
      this.fetcher.registryFailed(reading.registry, 'the fetch timed out');
    }
    for (const url of reading.left) {
      this.fetcher.registryFailed(
        { url }, 'the fetch timeout ran out before it was read');
    }
    return cards;
  }

  /**
   * Log how many of the cards a registry lists could not be read, if any, once
   * its read has ended.
   *
   * @param {{url: string, listed: number, unread: number}} count The registry's
   * address, how many cards it lists, and how many of them are unread.
   */
  logUnreadCards ({ url, listed, unread }) {
    if (unread > 0) {
      this._log('warn', format(
        C.MESSAGE_REGISTRY_CARDS_UNREAD, unread, listed, loggable(url)));
    }
  }

  /**
   * Read the registries and their cards into `cards` until the deadline.
   *
   * @param {Map<string, object>} cards The cards read, by key address.
   * @param {number} deadline The time the reading is abandoned at, in
   * milliseconds of the monotonic clock.
   * @param {object} reading Holds the registries left to read, and is given the
   * registry being fetched, or the count of the one whose cards are being read
   * and the card being fetched. The caller sets `stopped` to end the reading,
   * and logs what it was on.
   * @returns {Promise<void>} Settles once the reading has ended.
   */
  async readRegistries (cards, deadline, reading) {
    const ended = () => this.monotonicClock() >= deadline;
    while (reading.left.length > 0 && !ended()) {
      const url = reading.left.shift();
      reading.registry = {};
      const cardUrls = await this.fetcher.fetchRegistry(
        url, deadline, reading.registry);
      if (reading.stopped) {
        // The registry was logged as unread when the time was up.
        return;
      }
      reading.registry = null;
      const count = { url, listed: cardUrls.length, unread: cardUrls.length };
      reading.count = count;
      for (const cardUrl of cardUrls) {
        if (ended()) {
          // The cards left are counted as unread.
          break;
        }
        reading.attempt = {};
        const card = await this.fetcher.fetchCard(
          cardUrl, deadline, reading.attempt);
        if (reading.stopped) {
          // The card was logged as unread when the time was up, so one that
          // answers after that is left out.
          return;
        }
        reading.attempt = null;
        if (card !== null) {
          count.unread--;
          if (card.jwksUri) {
            cards.set(card.jwksUri, card);
          }
        }
      }
      reading.count = null;
      this.logUnreadCards(count);
    }
  }

  /**
   * Where an address to check has been configured, fetch it once in the
   * background and say in the log whether this deployment can reach an agent's
   * keys. Nothing is awaited and nothing is thrown, because an element that
   * reached the network while joining a pipeline would hold up a site starting
   * when the network was down. The check ends at the fetch timeout for a client
   * that never answers as well. The outcome changes nothing a request sees.
   */
  startReachabilityCheck () {
    const url = this.reachabilityCheckUrl;
    if (!url) {
      return;
    }
    this.reachabilityCheckDone = (async () => {
      const deadline = this.monotonicClock() + this.fetchTimeout;
      const attempt = {};
      const entry = await fetchWithLimit(
        this.reachabilityFetcher.fetch(
          url, AGENT_TYPE_DIRECTORY, deadline, attempt),
        this.fetchTimeout,
        (reason) => this.reachabilityFetcher.abandoned(attempt, reason));
      if (entry.isSuccess) {
        this._log('info', format(C.MESSAGE_REACHABILITY_GOOD, url));
      } else {
        this._log('error', format(
          C.MESSAGE_REACHABILITY_BAD, url,
          loggable(entry.failureReason || 'no reason was given')));
      }
    })();
  }
}

/**
 * Write to a site's log, dropping what a listener of it throws.
 *
 * @param {Function} write Writes the message.
 */
function quietly (write) {
  try {
    write();
  } catch (error) {
    // The log that would carry this is the one that failed.
  }
}

/**
 * Whether the evidence holds either of the two signature headers as text.
 *
 * @param {object} evidence The request's evidence.
 * @param {object} keys The evidence keys of the signature headers.
 * @returns {boolean} Whether either is there.
 */
function hasSignatureHeader (evidence, keys) {
  return isThere(evidence.get(keys.signature)) ||
    isThere(evidence.get(keys.input));
}

/**
 * Whether a value was sent. One that is empty, or only spaces and tabs, was
 * not, as RFC 9651 section 3.2 has it.
 *
 * @param {*} value The evidence value.
 * @returns {boolean} Whether it is text that is not blank.
 */
function isThere (value) {
  return typeof value === 'string' && trimWhitespace(value) !== '';
}

/**
 * Whether another server passed a signature on in the query evidence. This
 * looks for the tag's text only. Neither value is parsed, and anyone can send
 * both, so it says nothing about the sender.
 *
 * @param {object} evidence The request's evidence.
 * @returns {boolean} Whether both parameters are there and the input has the
 * text.
 */
function wasPassedOn (evidence) {
  // An ordinary request does not have the input, so it is looked at first.
  const input = evidence.get(QUERY_KEYS.input);
  return isThere(input) && isThere(evidence.get(QUERY_KEYS.signature)) &&
    input.includes(C.TAG_WEB_BOT_AUTH);
}

/**
 * The eight evidence keys for one source: its three signature headers, and the
 * host, protocol and request line the signature base is built from.
 *
 * @param {object} baseSource The source's host, protocol and request-line
 *   evidence keys.
 * @param {object} headerKeys The source's signature, input and agent header
 *   keys.
 * @returns {Array} The eight evidence keys for the source.
 */
function sourceKeys (baseSource, headerKeys) {
  return [
    headerKeys.signature,
    headerKeys.input,
    headerKeys.agent,
    baseSource.host,
    baseSource.protocol,
    baseSource.method,
    baseSource.path,
    baseSource.query
  ];
}

/**
 * The number an option holds, reading the text of one as a configuration may
 * give it.
 *
 * @param {*} value The option value.
 * @returns {number} The number, or NaN where the value is not one.
 */
function toNumber (value) {
  if (typeof value === 'string' && value.trim() !== '') {
    return Number(value);
  }
  return typeof value === 'number' ? value : NaN;
}

/**
 * A period read from the options, in milliseconds, or the default where the
 * option is not set.
 *
 * @param {object} options The element's options.
 * @param {string} name The option name.
 * @param {number} fallback The default.
 * @returns {number} The period.
 * @throws {RangeError} where the option is not a number, is negative, or is
 * longer than a year
 */
function periodOf (options, name, fallback) {
  const value = options[name];
  if (value === undefined || value === null) {
    return fallback;
  }
  const period = toNumber(value);
  if (!(period >= 0 && period <= C.MAXIMUM_PERIOD_MS)) {
    throw new RangeError(
      format(C.ERROR_PERIOD, name, value, C.MAXIMUM_PERIOD_MS));
  }
  return period;
}

/**
 * A size read from the options, or the default where the option is not set.
 *
 * @param {object} options The element's options.
 * @param {string} name The option name.
 * @param {number} fallback The default.
 * @returns {number} The size.
 * @throws {RangeError} where the option is not a number of at least one
 */
function sizeOf (options, name, fallback) {
  const value = options[name];
  if (value === undefined || value === null) {
    return fallback;
  }
  const size = toNumber(value);
  if (!(size >= 1 && Number.isFinite(size))) {
    throw new RangeError(format(C.ERROR_SIZE, name, value));
  }
  return size;
}

/**
 * The scheme every request to the site is taken to have, or null where the
 * option is not set.
 *
 * @param {object} options The element's options.
 * @returns {string|null} 'http', 'https', or null.
 * @throws {RangeError} where the option is anything else
 */
function fixedSchemeOf (options) {
  const value = options.fixedScheme;
  if (value === undefined || value === null) {
    return null;
  }
  if (value !== 'http' && value !== 'https') {
    throw new RangeError(format(C.ERROR_SCHEME, 'fixedScheme', value));
  }
  return value;
}

/**
 * A boolean read from the option, reading the strings 'true' and 'false' a
 * configuration from text may give, or the fallback where the value is neither
 * a boolean nor one of those strings.
 *
 * @param {*} value The option value.
 * @param {boolean} fallback The default where the value cannot be read.
 * @returns {boolean} The boolean, or the fallback.
 */
function boolOr (value, fallback) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'true') {
      return true;
    }
    if (lower === 'false') {
      return false;
    }
  }
  return fallback;
}

/**
 * The warning for an element placed so that it cannot set IsCrawler, or null
 * where it can or where the pipeline has no device element. The chain holds
 * the elements in the order they run, with each parallel group as a list at
 * its place.
 *
 * @param {Pipeline} pipeline The pipeline the element joins.
 * @param {FlowElement} element The agent signature element.
 * @returns {string|null} The warning, or null.
 */
function placementWarning (pipeline, element) {
  const isDevice = (candidate) =>
    String(candidate.dataKey).toLowerCase() === C.DEVICE_DATA_KEY;
  const steps = pipeline.flowElementsChain.map((slot) => [slot].flat());
  const own = steps.findIndex((step) => step.includes(element));
  if (steps.slice(own + 1).some((step) => step.some(isDevice))) {
    return C.MESSAGE_DEVICE_AFTER;
  }
  return Array.isArray(pipeline.flowElementsChain[own]) &&
    steps.some((step) => step.some(isDevice))
    ? C.MESSAGE_IN_PARALLEL_GROUP
    : null;
}

/**
 * Whether reading IsCrawler from the device data gives the value just set.
 *
 * @param {FlowData} flowData The flow data being processed.
 * @returns {boolean} Whether the value is read back as true.
 */
function readsIsCrawler (flowData) {
  try {
    const value = flowData.get(C.DEVICE_DATA_KEY).get(C.DEVICE_IS_CRAWLER);
    return value.hasValue && value.value === true;
  } catch (error) {
    return false;
  }
}

/**
 * Wait for the reading of the registries to end or fail, for no longer than the
 * limit.
 *
 * @param {Promise<void>} promise The reading of the registries.
 * @param {number} limitMs The longest to wait, in milliseconds.
 * @returns {Promise<void>} Settles once the wait is over.
 */
function settlesWithin (promise, limitMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, limitMs);
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    promise.then(finish, finish);
  });
}

/**
 * The cards the promise resolves to, or null where the wait budget runs out
 * first. The load is not canceled, so a later request reads the cards it goes
 * on to produce. The load never rejects, but a rejection is treated as no
 * cards all the same.
 *
 * @param {Promise<Map>} promise The load of the cards.
 * @param {number} budgetMs The longest to wait, in milliseconds.
 * @returns {Promise<Map|null>} The cards, or null where the wait ran out.
 */
function waitForCards (promise, budgetMs) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, budgetMs);
    const finish = (value) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }
    };
    promise.then((cards) => finish(cards), () => finish(null));
  });
}

// Exported as the class itself, so a configuration can name the element by its
// module path and the pipeline builds it with new, as the other elements are.
module.exports = AgentSignatureElement;
