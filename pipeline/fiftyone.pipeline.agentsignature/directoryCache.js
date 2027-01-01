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

const { performance } = require('perf_hooks');
const {
  DEFAULT_MAX_CACHE_BYTES,
  DEFAULT_MAX_RESPONSE_BYTES,
  MAXIMUM_TIMER_MS,
  DEFAULT_MAX_FETCHES,
  DEFAULT_MAX_FETCHES_PER_SECOND,
  MESSAGE_DIRECTORY_FETCH_FAILED
} = require('./constants');
const { failed } = require('./fetcher');
const { bytesOfEntry, bytesOfSlot } = require('./heldBytes');
const { siteOf } = require('./site');

// The part of the fetches that run, and of the directories held, that one site
// has before it gives up one of its own first.
const SITE_SHARE = 1 / 8;

// The part of the slots that may be of addresses that have given no keys.
const WITHOUT_KEYS_SHARE = 1 / 4;

const PLACE_TAKEN = 'another fetch took its place';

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
 * the bytes they take, dropping some to keep within both, in the order `spare`
 * gives. It ages entries itself so a stale directory keeps answering whilst a fresh copy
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
   * @param {number} [options.maxFetchesPerSecond] The most that start in a
   * second, once as many as may run at once have started.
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
      ? DEFAULT_MAX_FETCHES
      : options.maxFetchesRunning;
    this.maxFetchesPerSecond = options.maxFetchesPerSecond === undefined
      ? DEFAULT_MAX_FETCHES_PER_SECOND
      : options.maxFetchesPerSecond;
    // A Map keeps insertion order, so the least recently used slot is the
    // first key.
    this.slots = new Map();
    // The same slots, apart, each in the same order: those that have given no
    // keys, those that have, and the latter by site.
    this.withoutKeys = new Set();
    this.withKeys = new Set();
    this.sites = new Map();
    // The fetches that are running, the first started first.
    this.places = new Set();
    // How many fetches may start now, null until the first, and when that was
    // worked out.
    this.starts = null;
    this.startsAt = 0;
    // How many each site has started in the second that began at secondAt.
    this.startsBySite = new Map();
    this.secondAt = -Infinity;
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
      this.leaveQueue(existing);
      this.joinQueue(existing);
      return existing;
    }
    const slot = new Slot(key, bytesOfSlot(key, url),
      (textToLog) => this.load(slot, url, agentType, textToLog));
    slot.site = siteOf(url);
    this.slots.set(key, slot);
    this.joinQueue(slot);
    this.heldBytes += slot.countedBytes;
    while (this.slots.size > this.size) {
      this.drop(this.spare(slot, false));
    }
    return slot;
  }

  /**
   * Add a slot to the most recently used end of the slots it belongs with.
   *
   * @param {Slot} slot A slot in the map.
   */
  joinQueue (slot) {
    if (slot.lastSuccess === null) {
      this.withoutKeys.add(slot);
      return;
    }
    this.withKeys.add(slot);
    let own = this.sites.get(slot.site);
    if (own === undefined) {
      own = { slots: new Set(), bytes: 0 };
      this.sites.set(slot.site, own);
    }
    own.slots.add(slot);
    own.bytes += slot.countedBytes;
  }

  /**
   * Take a slot out of the slots it is with. Its counted bytes and whether it
   * has given keys are as they were when it joined them.
   *
   * @param {Slot} slot A slot in the map.
   */
  leaveQueue (slot) {
    if (this.withoutKeys.delete(slot)) {
      return;
    }
    this.withKeys.delete(slot);
    const own = this.sites.get(slot.site);
    own.slots.delete(slot);
    own.bytes -= slot.countedBytes;
    if (own.slots.size === 0) {
      this.sites.delete(slot.site);
    }
  }

  /**
   * The slot to drop to make room for another. Addresses that have given no
   * keys go first where they have more than their share of the slots, and of
   * those one whose fetch has ended. Then a site with more than its share of the
   * directories gives up one of its own for its own. Otherwise it is the one used
   * least recently of those that have given keys.
   *
   * @param {Slot} slot The slot to make room for, which is the last choice.
   * @param {boolean} keepsFetching Whether a slot with a fetch running and no
   * directory read yet is passed over.
   * @returns {Slot|undefined} The slot to drop, if there is one.
   */
  spare (slot, keepsFetching) {
    const isKept = (each) => each.isFetching && each.lastSuccess === null;
    const first = (slots, passesOver) => {
      for (const each of slots) {
        if (each !== slot && !(passesOver && isKept(each))) {
          return each;
        }
      }
      return undefined;
    };
    const share = Math.max(1, Math.floor(this.size * WITHOUT_KEYS_SHARE));
    const without = () => first(this.withoutKeys, true) ||
      (keepsFetching ? undefined : first(this.withoutKeys, false));
    const own = this.sites.get(slot.site);
    const isOver = own !== undefined && (
      own.slots.size > Math.max(1, this.size * SITE_SHARE) ||
      own.bytes > this.maxBytes * SITE_SHARE);
    return (this.withoutKeys.size > share ? without() : undefined) ||
      (isOver ? first(own.slots, false) : undefined) ||
      first(this.withKeys, false) || without() ||
      (this.slots.get(slot.key) !== slot || (keepsFetching && isKept(slot))
        ? undefined
        : slot);
  }

  /**
   * Take a slot out of the cache, with the bytes counted for it.
   *
   * @param {Slot} slot A slot in the map.
   */
  drop (slot) {
    this.slots.delete(slot.key);
    this.leaveQueue(slot);
    this.heldBytes -= slot.countedBytes;
  }

  /**
   * Drop slots until the rest, with the fetches that are running, are within
   * the bytes allowed. The fetches count for no more than half of them, so there
   * is always room to hold directories. A slot with a fetch running and no
   * directory read yet is passed over, so requests for its address share the one
   * fetch.
   *
   * @param {Slot} slot The slot the room is for, which is the last choice.
   */
  trim (slot) {
    const allowed = this.maxBytes -
      Math.min(this.running * this.fetchBytes, this.maxBytes / 2);
    while (this.heldBytes > allowed) {
      const spare = this.spare(slot, true);
      if (spare === undefined) {
        return;
      }
      this.drop(spare);
    }
  }

  /**
   * Give a slot the result of its fetch, and count what it now holds. A slot
   * that takes more than half of `maxBytes`, the least that `trim` allows, is
   * dropped, and otherwise `trim` chooses. One dropped while its fetch ran is
   * not put back.
   *
   * @param {Slot} slot The slot the fetch was for.
   * @param {object} entry The directory entry.
   * @returns {object} The directory entry.
   */
  finish (slot, entry) {
    const isHeld = this.slots.get(slot.key) === slot;
    if (isHeld) {
      this.leaveQueue(slot);
    }
    const bytes = slot.remember(entry);
    if (isHeld) {
      this.heldBytes += bytes - slot.countedBytes;
      slot.countedBytes = bytes;
      this.joinQueue(slot);
      if (bytes > this.maxBytes / 2) {
        this.drop(slot);
      }
    }
    this.trim(slot);
    return entry;
  }

  /**
   * Whether a fetch for a site may start now. When fewer are left, a site that
   * has had its share waits, so the rest are there for other sites.
   *
   * @param {string} site The site the fetch is for.
   * @returns {boolean} Whether it may, in which case it is counted.
   */
  mayStart (site) {
    const most = this.maxFetchesRunning;
    if (most < 1) {
      return false;
    }
    const perSecond = this.maxFetchesPerSecond;
    const now = this.monotonicClock();
    this.starts = Math.min(most, this.starts === null
      ? most
      : this.starts + (now - this.startsAt) / 1000 * perSecond);
    this.startsAt = now;
    if (now - this.secondAt >= 1000) {
      this.secondAt = now;
      this.startsBySite.clear();
    }
    const own = this.startsBySite.get(site) || 0;
    const share = Math.max(1, Math.min(perSecond, most / 2) * SITE_SHARE);
    if (this.starts < 1 || (this.starts < most / 2 && own >= share)) {
      return false;
    }
    this.starts--;
    this.startsBySite.set(site, own + 1);
    return true;
  }

  /**
   * End a running fetch where there is no place for another. It is the one
   * started first of the site with the most, where that has more than its share,
   * and otherwise the one started first of all.
   */
  makePlace () {
    if (this.places.size < this.maxFetchesRunning) {
      return;
    }
    let most = null;
    const counts = new Map();
    for (const { site } of this.places) {
      const count = (counts.get(site) || 0) + 1;
      counts.set(site, count);
      if (most === null || count > counts.get(most)) {
        most = site;
      }
    }
    const isOver =
      counts.get(most) > Math.max(1, this.maxFetchesRunning * SITE_SHARE);
    for (const place of this.places) {
      if (!isOver || place.site === most) {
        this.places.delete(place);
        place.end();
        return;
      }
    }
  }

  /**
   * Fetch one directory, taking one of the places among the fetches allowed to
   * run at once, or the place of one that is ended, as makePlace does. A fetch
   * that was ended, or that cannot start, is a failure dated the earliest time
   * there is, so the next request tries again.
   *
   * @param {Slot} slot The slot the fetch is for.
   * @param {string} url The address.
   * @param {string} agentType The member type.
   * @param {function(string): string} [textToLog] Gives the text to log for a
   * text.
   * @returns {Promise<object>} The directory entry.
   */
  async load (slot, url, agentType, textToLog) {
    if (!this.mayStart(slot.site)) {
      const reason = 'too many fetches had started';
      this.fetcher.logUnread(
        MESSAGE_DIRECTORY_FETCH_FAILED, { url, agentType, textToLog }, reason,
        false);
      return this.finish(slot, failed(EARLIEST_TIME, reason));
    }
    this.makePlace();
    const controller = new AbortController();
    const attempt = { textToLog, signal: controller.signal };
    const place = { site: slot.site, end: null };
    const ended = new Promise((resolve) => {
      place.end = () => {
        // The fetch logs nothing of its own after this.
        attempt.stopped = true;
        controller.abort();
        this.fetcher.logUnread(MESSAGE_DIRECTORY_FETCH_FAILED,
          { url, agentType, textToLog }, PLACE_TAKEN, false);
        resolve(failed(EARLIEST_TIME, PLACE_TAKEN));
      };
    });
    this.places.add(place);
    this.running++;
    slot.isFetching = true;
    this.trim(slot);
    let entry;
    try {
      const deadline = this.monotonicClock() + this.times.fetchTimeout;
      // The fetch is bounded by the fetch timeout here as well as in the
      // client, so a client that never settles frees its slot all the same,
      // rather than holding it for the life of the process.
      entry = await Promise.race([fetchWithLimit(
        this.fetcher.fetch(url, agentType, deadline, attempt),
        this.times.fetchTimeout,
        (reason) => {
          const entry = this.fetcher.abandoned(attempt, reason);
          controller.abort();
          return entry;
        }), ended]);
    } finally {
      this.places.delete(place);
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
    this.site = '';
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
  fetchWithLimit
};
