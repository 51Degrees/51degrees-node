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

const C = require('./constants');
const { configuredAddress, format, loggable } = require('./format');

const LIFETIME_MS = C.REGISTRY_LIFETIME_MINUTES * 60 * 1000;
const TIMED_OUT = 'the fetch timed out';
const STILL_RUNNING = 'an earlier fetch was still running';
const FETCH_FAILED = 'the fetch failed';

// How long the process has to end after a failed fetch, in milliseconds.
const IDLE_MS = 10;

/**
 * The agent cards the configured registries list. Each registry is read on its
 * own, in the background, and is kept for an hour from the end of its fetch. A
 * signature that a card could match starts the reads that are due, so nothing
 * is fetched while none arrives. A registry and its cards are fetched one after
 * another, and take none of the places of the key directory fetches.
 */
class RegistryCards {
  /**
   * Nothing is read until a read is started.
   *
   * @param {object} options What the cards are read with.
   * @param {string[]} options.registries The addresses of the registries.
   * @param {object} options.fetcher Fetches the registries and the cards.
   * @param {Function} options.monotonicClock Reads a time in milliseconds that
   * setting the system clock does not move.
   * @param {number} options.fetchTimeout The longest one fetch may take, in
   * milliseconds.
   * @param {Function} options.log Writes a message at a log level.
   */
  constructor ({ registries, fetcher, monotonicClock, fetchTimeout, log }) {
    this.fetcher = fetcher;
    this.monotonicClock = monotonicClock;
    this.fetchTimeout = fetchTimeout;
    this.log = log;
    // One that is given twice is read once.
    this.registries = [...new Set(registries)].map((url) => ({
      url,
      // When the last fetch of the registry ended, or when the last read
      // started where it made none. Null before the first.
      fetched: null,
      // Until when a request waits for a card of the read that runs, or null
      // where none runs.
      waitEnd: null,
      // The cards the last read gave, each with when its fetch ended, by the
      // address their keys are at, and those of the read before while it runs.
      cards: new Map(),
      before: new Map(),
      // Whether the client has not ended the last fetch.
      fetching: false,
      // Settles once the last read has ended.
      read: Promise.resolve()
    }));
    // The requests that wait for a card, each woken to look again.
    this.waiting = new Set();
  }

  /**
   * Start a read of every registry that was never read, or whose last fetch
   * ended an hour ago, unless one runs already.
   */
  startDue () {
    const now = this.monotonicClock();
    for (const registry of this.registries) {
      if (registry.waitEnd === null &&
          (registry.fetched === null || !inItsHour(registry.fetched, now))) {
        registry.fetched = now;
        registry.waitEnd = now + this.fetchTimeout;
        registry.before = registry.cards;
        registry.cards = new Map();
        registry.read = this.run(registry);
      }
    }
  }

  /**
   * The card whose keys are at an address, from the first registry that has one
   * in its hour, waiting for it where none has and one may still be read. A
   * request waits no longer than its budget, and only within the first fetch
   * timeout of the read that started last.
   *
   * @param {string} keyUrl The address the keys are at.
   * @param {number} budget The longest to wait, in milliseconds.
   * @returns {Promise<object|null>} The card, or null where there is none.
   */
  async find (keyUrl, budget) {
    const end = this.monotonicClock() + budget;
    for (;;) {
      const card = this.held(keyUrl);
      const ends = this.registries
        .map((registry) => registry.waitEnd)
        .filter((waitEnd) => waitEnd !== null);
      if (card !== null || ends.length === 0) {
        return card;
      }
      const wait = Math.min(end, Math.max(...ends)) - this.monotonicClock();
      if (wait <= 0 || !await this.isWoken(keyUrl, wait)) {
        return this.held(keyUrl);
      }
    }
  }

  /**
   * The card to use now for the keys at an address.
   *
   * @param {string} keyUrl The address the keys are at.
   * @returns {object|null} The card, or null where there is none.
   */
  held (keyUrl) {
    const now = this.monotonicClock();
    for (const { cards, before } of this.registries) {
      for (const kept of [cards.get(keyUrl), before.get(keyUrl)]) {
        if (kept !== undefined && inItsHour(kept.fetched, now)) {
          return kept.card;
        }
      }
    }
    return null;
  }

  /**
   * Wait for a card, or for a read to end.
   *
   * @param {string} keyUrl The address the keys of the card are at.
   * @param {number} limit The longest to wait, in milliseconds.
   * @returns {Promise<boolean>} Whether there is something new to look at.
   */
  isWoken (keyUrl, limit) {
    return new Promise((resolve) => {
      const waiter = { keyUrl, wake: null };
      const end = (woken) => {
        clearTimeout(timer);
        this.waiting.delete(waiter);
        resolve(woken);
      };
      const timer = setTimeout(() => end(false), Math.ceil(limit));
      waiter.wake = () => end(true);
      this.waiting.add(waiter);
    });
  }

  /**
   * Read a registry, and wake every request that waits once that has ended.
   *
   * @param {object} registry The registry.
   * @returns {Promise<void>} Settles once the read has ended.
   */
  async run (registry) {
    try {
      await this.readAll(registry);
    } finally {
      registry.waitEnd = null;
      registry.before = new Map();
      for (const { wake } of [...this.waiting]) {
        wake();
      }
    }
  }

  /**
   * Read a registry and each card it lists, to the end of the list, however
   * long that takes. It ends early only where the client does not end a fetch,
   * or where the process has nothing else to do.
   *
   * @param {object} registry The registry.
   * @returns {Promise<void>} Settles once the read has ended.
   */
  async readAll (registry) {
    const { url } = registry;
    const registryFailed = (attempt, reason) =>
      this.fetcher.registryFailed(attempt, reason);
    if (registry.fetching) {
      registryFailed({ url }, STILL_RUNNING);
      return;
    }
    const listed = await this.fetch(registry, (deadline, attempt) =>
      this.fetcher.fetchRegistry(url, deadline, attempt), registryFailed) || [];
    registry.fetched = this.monotonicClock();
    // A card that is listed again is fetched once and counted once.
    const cardUrls = [...new Set(listed)];
    let unread = cardUrls.length;
    for (const cardUrl of cardUrls) {
      if (registry.fetching) {
        // The cards left are counted as unread.
        break;
      }
      const card = await this.fetch(registry, (deadline, attempt) =>
        this.fetcher.fetchCard(cardUrl, deadline, attempt),
      (attempt, reason) => this.fetcher.cardFailed(attempt, reason));
      if (card !== null) {
        unread--;
        this.add(registry, card, cardUrl);
      } else if (!registry.fetching) {
        await idle();
      }
    }
    if (registry.fetching) {
      this.log('warn', format(
        C.MESSAGE_REGISTRY_READ_ENDED,
        loggable(configuredAddress(url)), STILL_RUNNING));
    }
    if (unread > 0) {
      this.log('warn', format(C.MESSAGE_REGISTRY_CARDS_UNREAD,
        unread, cardUrls.length, loggable(configuredAddress(url))));
    }
  }

  /**
   * Have a card used, whose fetch ended now. Where a card the registry lists
   * before it names the same keys that one stays, so every request is given the
   * same card.
   *
   * @param {object} registry The registry that lists the card.
   * @param {object} card The card.
   * @param {string} cardUrl The address of the card.
   */
  add (registry, card, cardUrl) {
    if (!card.jwksUri) {
      return;
    }
    const first = registry.cards.get(card.jwksUri);
    if (first !== undefined) {
      this.log('debug', format(C.MESSAGE_CARD_IGNORED,
        loggable(configuredAddress(cardUrl)),
        loggable(configuredAddress(first.cardUrl))));
      return;
    }
    registry.cards.set(card.jwksUri,
      { card, cardUrl, fetched: this.monotonicClock() });
    for (const { keyUrl, wake } of [...this.waiting]) {
      if (keyUrl === card.jwksUri) {
        wake();
      }
    }
  }

  /**
   * Fetch one registry or card within a fetch timeout of its own. A client that
   * has not ended it by then has a second more, and after that it counts as
   * still running, so no more than one is ever left with the client.
   *
   * @param {object} registry The registry.
   * @param {Function} start Starts the fetch, given the time it is abandoned at
   * and the attempt.
   * @param {Function} failed Logs the attempt as failed, for a reason.
   * @returns {Promise<*>} What the fetch gave, or null where it ran out of time.
   */
  async fetch (registry, start, failed) {
    const attempt = {};
    registry.fetching = true;
    const fetch = start(this.monotonicClock() + this.fetchTimeout, attempt)
      .then((value) => {
        registry.fetching = false;
        return value;
      }, () => {
        registry.fetching = false;
        failed(attempt, FETCH_FAILED);
        return null;
      });
    await settlesWithin(fetch, this.fetchTimeout);
    if (!registry.fetching) {
      return fetch;
    }
    failed(attempt, TIMED_OUT);
    await settlesWithin(fetch, C.FETCH_END_MS);
    return null;
  }
}

/**
 * Whether less than an hour has passed since a fetch ended.
 *
 * @param {number} fetched When it ended, by the monotonic clock.
 * @param {number} now The time now, by the same clock.
 * @returns {boolean} Whether it is in its hour.
 */
function inItsHour (fetched, now) {
  return now - fetched < LIFETIME_MS;
}

/**
 * A moment for the process to end in, where it has nothing else to do. A fetch
 * that is still looking for its server keeps the process running, and without
 * this the next one would start before the process could end.
 *
 * @returns {Promise<void>} Settles after the moment.
 */
function idle () {
  return new Promise((resolve) => {
    setTimeout(resolve, IDLE_MS).unref();
  });
}

/**
 * Wait for a fetch to end, for no longer than the limit. The wait doesn't keep
 * the process running, as a request that waits for a card has its own timer.
 *
 * @param {Promise<*>} fetch The fetch, which never rejects.
 * @param {number} limit The longest to wait, in milliseconds.
 * @returns {Promise<void>} Settles once the wait is over.
 */
function settlesWithin (fetch, limit) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, limit);
    timer.unref();
    fetch.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

module.exports = { RegistryCards };
