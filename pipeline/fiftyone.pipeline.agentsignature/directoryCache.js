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
  DEFAULT_MAX_CACHE_BYTES,
  DEFAULT_MAX_RESPONSE_BYTES,
  MAXIMUM_TIMER_MS,
  MESSAGE_DIRECTORY_FETCH_FAILED
} = require('./constants');
const { failed } = require('./fetcher');
const { bytesOfEntry, bytesOfSlot } = require('./heldBytes');

// No more than this many fetches run at once, because the sender chooses the
// address and each fetch holds a connection.
const MAXIMUM_FETCHES_RUNNING = 64;

// The earliest time there is, which a fetch that could not even start is dated
// to, so the entry counts as old at once and the next request tries again.
const EARLIEST_TIME = -8640000000000000;

/**
 * A fetch of one directory that any number of requests can wait on for a
 * limited time. The fetch carries on whether a waiter gives up or not, so the
 * next request reads back the finished result.
 */
class Pending {
  /**
   * Wraps a fetch and records its result the first time it settles.
   *
   * @param {Promise<object>} promise The fetch, resolving with a directory
   * entry.
   */
  constructor (promise) {
    this.settled = false;
    this.value = null;
    this.promise = promise.then((value) => {
      if (!this.settled) {
        this.settled = true;
        this.value = value;
      }
      return this.value;
    });
  }

  /**
   * Reads the settled result without waiting.
   *
   * @returns {object|null} The result where it has settled, else null.
   */
  get () {
    return this.settled ? this.value : null;
  }

  /**
   * Wait for the result for at most `budget` milliseconds, returning null
   * where it is still being worked out after that. A budget longer than a Node
   * timer can run for is held to that, about 24.8 days.
   *
   * @param {number} budget The wait budget in milliseconds.
   * @returns {Promise<object|null>} The result, or null where it is not ready.
   */
  async wait (budget) {
    if (this.settled) {
      return this.value;
    }
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(
        () => resolve(TIMED_OUT), Math.min(budget, MAXIMUM_TIMER_MS));
    });
    try {
      const result = await Promise.race([this.promise, timeout]);
      return result === TIMED_OUT ? null : result;
    } finally {
      clearTimeout(timer);
    }
  }
}

const TIMED_OUT = Symbol('timed-out');

/**
 * The key directory cache. It is bounded by the number of directories and by
 * the bytes they take, dropping the least recently used to keep within both. It
 * ages entries itself so a stale directory keeps answering whilst a fresh copy
 * is fetched.
 * A failed fetch is remembered for the shorter negative lifetime, and keys
 * already held answer for at most one further lifetime, whether refreshes keep
 * failing or none was asked for, because taking a directory offline is how an
 * agent withdraws a key.
 */
class DirectoryCache {
  /**
   * Builds the cache from its dependencies and cache periods.
   *
   * @param {object} options The cache's dependencies.
   * @param {object} options.fetcher The fetcher, with `fetch`, `abandoned`,
   * `logUnread` and `readInline`.
   * @param {Function} [options.clock] Reads the time in milliseconds since the
   * Unix epoch.
   * @param {Function} [options.monotonicClock] Reads a time in milliseconds
   * that setting the system clock does not move, which limits each fetch
   * and gives the age of what is held.
   * @param {number} options.size The most directories held.
   * @param {number} [options.maxBytes] The most bytes the directories held may
   * take in all, by the count of heldBytes.js.
   * @param {number} [options.fetchBytes] The bytes counted for each fetch that
   * is running, being the longest document it may read.
   * @param {object} options.times The cache periods, all in milliseconds:
   * `lifetime`, `negativeLifetime`, `waitBudget` and `fetchTimeout`.
   * @param {number} [options.maxFetchesRunning] The most fetches run at once.
   */
  constructor (options) {
    this.fetcher = options.fetcher;
    this.clock = options.clock || (() => Date.now());
    this.monotonicClock = options.monotonicClock || (() => performance.now());
    this.size = Math.max(1, options.size);
    this.maxBytes = options.maxBytes === undefined
      ? DEFAULT_MAX_CACHE_BYTES
      : options.maxBytes;
    this.fetchBytes = options.fetchBytes === undefined
      ? DEFAULT_MAX_RESPONSE_BYTES
      : options.fetchBytes;
    this.times = options.times;
    this.maxFetchesRunning = options.maxFetchesRunning === undefined
      ? MAXIMUM_FETCHES_RUNNING
      : options.maxFetchesRunning;
    // A Map keeps insertion order, so the least recently used slot is the
    // first key, which is dropped when the cache is full.
    this.slots = new Map();
    // The sum of the bytes counted for each slot in the map.
    this.heldBytes = 0;
    this.running = 0;
  }

  /**
   * Find the directory for an agent.
   *
   * @param {object} agent A Signature-Agent entry.
   * @param {number} [budget] The time left to the request's shared wait budget,
   * in milliseconds; without one the configured budget stands.
   * @param {function(string): string} [textToLog] Gives the text to log for a
   * text, for a fetch this request starts.
   * @returns {Promise<{resolved: object}|{pending: true}>} The directory
   * entry, or that the fetch had not finished when the wait budget ran out.
   */
  async lookup (agent, budget, textToLog) {
    if (agent.inlineDirectory) {
      // The agent carried the directory in the header, so there is nothing to
      // fetch and nothing to cache.
      return { resolved: this.fetcher.readInline(agent.value, agent.inlineDirectory) };
    }
    const slot = this.slot(agent.keyUrl || '', agent.agentType);
    return slot.resolve(this.monotonicClock, this.times, budget, textToLog);
  }

  /**
   * The slot for an address. The key carries the member type as well as the
   * address, because what a fetch does with the address depends on the type,
   * so a request naming another agent's address under the wrong type must not
   * cache a failure that answers the real agent.
   *
   * @param {string} url The address.
   * @param {string} agentType The member type.
   * @returns {Slot} The slot.
   */
  slot (url, agentType) {
    const key = `${agentType} ${url}`;
    const existing = this.slots.get(key);
    if (existing !== undefined) {
      // Move it to the most recently used end.
      this.slots.delete(key);
      this.slots.set(key, existing);
      return existing;
    }
    const slot = new Slot(key, bytesOfSlot(key, url),
      (textToLog) => this.load(slot, url, agentType, textToLog));
    this.slots.set(key, slot);
    this.heldBytes += slot.countedBytes;
    while (this.slots.size > this.size) {
      this.drop(this.slots.values().next().value);
    }
    return slot;
  }

  /**
   * Take a slot out of the cache, with the bytes counted for it.
   *
   * @param {Slot} slot A slot in the map.
   */
  drop (slot) {
    this.slots.delete(slot.key);
    this.heldBytes -= slot.countedBytes;
  }

  /**
   * Drop the least recently used slots until the rest, with the fetches that
   * are running, are within the bytes allowed. The fetches count for no more
   * than half of them, so there is always room to hold directories. A slot
   * with a fetch running and no directory read yet is passed over, so requests
   * for its address share the one fetch.
   */
  trim () {
    const allowed = this.maxBytes -
      Math.min(this.running * this.fetchBytes, this.maxBytes / 2);
    for (const slot of this.slots.values()) {
      if (this.heldBytes <= allowed) {
        return;
      }
      if (!slot.isFetching || slot.lastSuccess !== null) {
        this.drop(slot);
      }
    }
  }

  /**
   * Give a slot the result of its fetch, and count what it now holds. A slot
   * that takes more than half of `maxBytes`, the least that `trim` allows, is
   * dropped, and otherwise the least recently used are. One dropped while its
   * fetch ran is not put back.
   *
   * @param {Slot} slot The slot the fetch was for.
   * @param {object} entry The directory entry.
   * @returns {object} The directory entry.
   */
  finish (slot, entry) {
    const bytes = slot.remember(entry);
    if (this.slots.get(slot.key) === slot) {
      this.heldBytes += bytes - slot.countedBytes;
      slot.countedBytes = bytes;
      if (bytes > this.maxBytes / 2) {
        this.drop(slot);
      }
    }
    this.trim();
    return entry;
  }

  /**
   * Fetch one directory, taking one of the places among the fetches allowed to
   * run at once. A fetch that cannot start is a failure dated the earliest
   * time there is, so the next request tries again.
   *
   * @param {Slot} slot The slot the fetch is for.
   * @param {string} url The address.
   * @param {string} agentType The member type.
   * @param {function(string): string} [textToLog] Gives the text to log for a
   * text.
   * @returns {Promise<object>} The directory entry.
   */
  async load (slot, url, agentType, textToLog) {
    if (this.running >= this.maxFetchesRunning) {
      const reason = `${this.maxFetchesRunning} fetches were already running`;
      this.fetcher.logUnread(
        MESSAGE_DIRECTORY_FETCH_FAILED, { url, agentType, textToLog }, reason,
        false);
      return this.finish(slot, failed(EARLIEST_TIME, reason));
    }
    this.running++;
    slot.isFetching = true;
    this.trim();
    let entry;
    try {
      const deadline = this.monotonicClock() + this.times.fetchTimeout;
      // The fetch is bounded by the fetch timeout here as well as in the
      // client, so a client that never settles frees its slot all the same,
      // rather than holding it for the life of the process.
      const attempt = { textToLog };
      entry = await fetchWithLimit(
        this.fetcher.fetch(url, agentType, deadline, attempt),
        this.times.fetchTimeout,
        (reason) => this.fetcher.abandoned(attempt, reason));
    } finally {
      this.running--;
      slot.isFetching = false;
    }
    return this.finish(slot, entry);
  }
}

/**
 * What the cache holds for one address: the latest fetch, and the last fetch
 * that read the directory, which answers whilst a refresh runs or keeps
 * failing.
 */
class Slot {
  /**
   * Holds the loader used to start a fetch for this address.
   *
   * @param {string} key The key the cache holds the slot by.
   * @param {number} emptyBytes The bytes the slot takes with no entry.
   * @param {Function} load Starts a fetch, resolving with a directory entry,
   * given what the request it is for logs its text with.
   */
  constructor (key, emptyBytes, load) {
    this.key = key;
    this.emptyBytes = emptyBytes;
    this.countedBytes = emptyBytes;
    this.load = load;
    this.isFetching = false;
    this.current = null;
    this.lastSuccess = null;
    this.lastSuccessBytes = 0;
  }

  async resolve (clock, times, budget, textToLog) {
    const current = this.currentOrStart(textToLog);
    const entry = current.get();
    if (entry === null) {
      return this.wait(current, clock, times, budget);
    }
    const now = clock();
    const limit = entry.isSuccess
      ? shorter(times.lifetime, entry.maxAge)
      : times.negativeLifetime;
    if (now - entry.fetchedAt < limit) {
      return { resolved: this.answer(entry, clock, times) };
    }
    this.startRefresh(current, textToLog);
    // Answer from what is already known whilst the fresh copy is fetched. A
    // directory that fails to resolve must not throw away a key already held.
    // Keys held for two lifetimes or more answer no longer, so the request
    // waits for the fresh copy as a first request does.
    const known = this.usableKnown(clock, times);
    if (known !== null) {
      return { resolved: known };
    }
    return this.wait(this.currentOrStart(), clock, times, budget);
  }

  async wait (pending, clock, times, budget) {
    // Keys already held answer at once, which serves every request that
    // arrives whilst a refresh of a stale directory runs.
    const known = this.usableKnown(clock, times);
    if (known !== null) {
      return { resolved: known };
    }
    // The caller may give the time left to a request's one shared wait budget;
    // without one, the configured budget stands.
    const entry = await pending.wait(budget === undefined ? times.waitBudget : budget);
    if (entry === null) {
      return { pending: true };
    }
    return { resolved: this.answer(entry, clock, times) };
  }

  answer (entry, clock, times) {
    if (entry.isSuccess) {
      return entry;
    }
    const known = this.usableKnown(clock, times);
    return known !== null ? known : entry;
  }

  /**
   * The keys last read, where they are less than two lifetimes old.
   *
   * @param {Function} clock Reads a time in milliseconds that setting the
   * system clock does not move.
   * @param {object} times The cache periods.
   * @returns {object|null} The last directory read, or null.
   */
  usableKnown (clock, times) {
    const known = this.lastSuccess;
    if (known === null) {
      return null;
    }
    return clock() - known.fetchedAt < times.lifetime + times.lifetime
      ? known
      : null;
  }

  /**
   * Take the result of a fetch as soon as it finishes, so a directory that was
   * read replaces the one before it.
   *
   * @param {object} entry The directory entry.
   * @returns {number} The bytes the slot now takes, with a failed entry and the
   * directory last read both counted.
   */
  remember (entry) {
    const bytes = bytesOfEntry(entry);
    if (entry.isSuccess) {
      this.lastSuccess = entry;
      this.lastSuccessBytes = bytes;
      return this.emptyBytes + bytes;
    }
    return this.emptyBytes + this.lastSuccessBytes + bytes;
  }

  /**
   * The current fetch, starting the first one where there is none.
   *
   * @param {function(string): string} [textToLog] Given to a fetch it starts.
   * @returns {Pending} The current fetch.
   */
  currentOrStart (textToLog) {
    if (this.current === null) {
      this.current = new Pending(this.load(textToLog));
    }
    return this.current;
  }

  /**
   * Start a fresh fetch in place of `observed`, unless another request already
   * has.
   *
   * @param {Pending} observed The fetch seen to be stale.
   * @param {function(string): string} [textToLog] Given to a fetch it starts.
   */
  startRefresh (observed, textToLog) {
    if (this.current === observed) {
      this.current = new Pending(this.load(textToLog));
    }
  }
}

/**
 * The shorter of the configured lifetime and the response's max-age.
 *
 * @param {number} lifetime The configured lifetime in milliseconds.
 * @param {number|null} maxAge The response max-age in milliseconds, or null.
 * @returns {number} The shorter period.
 */
function shorter (lifetime, maxAge) {
  return maxAge !== null && maxAge < lifetime ? maxAge : lifetime;
}

/**
 * The entry the fetch resolves to, or a failed entry where it does not settle
 * within the limit. The fetch is not canceled, but its slot is freed, so a
 * client that never settles cannot hold a fetch slot for ever.
 *
 * @param {Promise<object>} promise The fetch.
 * @param {number} limitMs The longest to wait, in milliseconds.
 * @param {Function} abandoned Gives the entry for a fetch that did not settle
 * within the limit, or that threw, from the reason.
 * @returns {Promise<object>} The directory entry.
 */
function fetchWithLimit (promise, limitMs, abandoned) {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(abandoned('the fetch timed out'));
      }
    }, Math.min(limitMs, MAXIMUM_TIMER_MS));
    const finish = (entry) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(entry);
      }
    };
    promise.then(
      (entry) => finish(entry),
      () => finish(abandoned('the fetch did not complete')));
  });
}

module.exports = {
  DirectoryCache,
  Pending,
  fetchWithLimit,
  MAXIMUM_FETCHES_RUNNING
};
