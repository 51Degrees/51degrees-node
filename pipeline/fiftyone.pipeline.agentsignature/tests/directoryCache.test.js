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
const { DirectoryCache } = require('../directoryCache');
const { Fetcher, succeeded, failed } = require('../fetcher');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A directory agent entry that names an address to fetch.
const AGENT = {
  value: 'https://agent.example',
  agentType: 'directory',
  keyUrl: 'https://agent.example/.well-known/http-message-signatures-directory',
  inlineDirectory: null
};

// A fetcher whose results and delays are planned per call. Each plan is a
// function of the clock returning a directory entry, so its fetchedAt reflects
// the time the fetch finishes. A plan with `until` finishes after that promise.
const fakeFetcher = (clock) => {
  const self = {
    fetchCalls: 0,
    inlineCalls: 0,
    plans: [],
    defaultPlan: (c) => succeeded({ keys: [{ id: 'default' }] }, c(), null),
    async fetch () {
      self.fetchCalls++;
      const plan = self.plans.shift() || { make: self.defaultPlan, delayMs: 0 };
      if (plan.delayMs) {
        await delay(plan.delayMs);
      }
      await plan.until;
      return plan.make(clock);
    },
    // The message, address and kind of document, reason, and whether a fetch was
    // tried, of each line.
    unread: [],
    logUnread (...line) {
      self.unread.push(line);
    },
    readInline () {
      self.inlineCalls++;
      return succeeded({ keys: [{ id: 'inline' }] }, clock(), null);
    }
  };
  return self;
};

const newCache = (fetcher, clock, overrides = {}) => {
  return new DirectoryCache({
    fetcher,
    clock,
    monotonicClock: clock,
    size: 10,
    times: {
      lifetime: 1000,
      negativeLifetime: 100,
      waitBudget: 20,
      fetchTimeout: 5000
    },
    ...overrides
  });
};

describe('Looking up a directory', () => {
  test('a fetch that finishes within the budget resolves', async () => {
    const now = 1000;
    const fetcher = fakeFetcher(() => now);
    const cache = newCache(fetcher, () => now);
    const result = await cache.lookup(AGENT);
    expect(result.resolved.isSuccess).toBe(true);
    expect(result.resolved.directory.keys[0].id).toBe('default');
    expect(fetcher.fetchCalls).toBe(1);
  });

  test('an inline directory resolves without any fetch', async () => {
    const now = 1000;
    const fetcher = fakeFetcher(() => now);
    const cache = newCache(fetcher, () => now);
    const result = await cache.lookup({ ...AGENT, inlineDirectory: Buffer.from('{}') });
    expect(result.resolved.directory.keys[0].id).toBe('inline');
    expect(fetcher.fetchCalls).toBe(0);
    expect(fetcher.inlineCalls).toBe(1);
  });

  test('a fetch that never finishes stops holding a slot after the timeout',
    async () => {
      // A client that never settles would otherwise hold a fetch slot for the
      // life of the process, and enough of them would refuse every fetch.
      const neverFetcher = {
        fetch: () => new Promise(() => {}),
        abandoned: (attempt, reason) => failed(1000, reason)
      };
      const cache = newCache(neverFetcher, () => 1000, {
        times: {
          lifetime: 1000,
          negativeLifetime: 100,
          waitBudget: 20,
          fetchTimeout: 40
        }
      });
      const result = await cache.lookup(AGENT);
      expect(result.pending).toBe(true);
      expect(cache.running).toBe(1);
      // After the fetch timeout the slot is released, though the client hung.
      await new Promise((resolve) => setTimeout(resolve, 90));
      expect(cache.running).toBe(0);
    });

  test('a fetch slower than the budget reports pending, then resolves later', async () => {
    const now = 1000;
    const fetcher = fakeFetcher(() => now);
    fetcher.plans.push({ make: (c) => succeeded({ keys: [{ id: 'slow' }] }, c(), null), delayMs: 80 });
    const cache = newCache(fetcher, () => now);

    const first = await cache.lookup(AGENT);
    expect(first.pending).toBe(true);

    await delay(120);
    const second = await cache.lookup(AGENT);
    expect(second.resolved.directory.keys[0].id).toBe('slow');
    // The same in-flight fetch served both lookups.
    expect(fetcher.fetchCalls).toBe(1);
  });

  test('a fresh directory is answered from the cache with no refetch', async () => {
    let now = 1000;
    const fetcher = fakeFetcher(() => now);
    const cache = newCache(fetcher, () => now);
    await cache.lookup(AGENT);
    now += 500; // Still within the 1000 ms lifetime.
    const again = await cache.lookup(AGENT);
    expect(again.resolved.isSuccess).toBe(true);
    expect(fetcher.fetchCalls).toBe(1);
  });
});

describe('A fetch by a client that does not settle within the time limit', () => {
  const CARD_URL = 'https://card.example/card';
  const CARD_KEYS_URL = 'https://keys.example/jwks';
  const cardAgent = { ...AGENT, agentType: 'cimd', keyUrl: CARD_URL };

  // A cache over a client that answers the card and nothing else, with what is
  // logged and a way to fail the requests that were not answered.
  const stalled = () => {
    const lines = [];
    const unanswered = [];
    const state = { now: 1000 };
    const client = {
      get: ({ url }) => url === CARD_URL
        ? Promise.resolve({
          status: 200,
          url,
          headers: [],
          body: JSON.stringify({
            client_id: CARD_URL, client_name: 'Bot', jwks_uri: CARD_KEYS_URL
          })
        })
        : new Promise((resolve, reject) => unanswered.push(reject))
    };
    const clock = () => state.now;
    const monotonicClock = () => state.now;
    const fetcher = new Fetcher({
      client,
      clock,
      monotonicClock,
      maxResponseBytes: 262144,
      log: (level, message) => lines.push([level, message])
    });
    const cache = newCache(fetcher, clock, {
      monotonicClock,
      times: {
        lifetime: 1000, negativeLifetime: 100, waitBudget: 5000, fetchTimeout: 40
      }
    });
    return { cache, lines, state, unanswered };
  };
  const line = (level, url) => [level, expect.stringContaining(
    `'${url}' could not be read because the fetch timed out`)];

  test('is a warning once, and a debug message after that', async () => {
    const { cache, lines, state } = stalled();
    const { resolved } = await cache.lookup(AGENT);
    expect(resolved.failureReason).toBe('the fetch timed out');
    expect(lines).toEqual([line('warn', AGENT.keyUrl)]);
    state.now += 200; // Past the negative lifetime.
    await cache.lookup(AGENT);
    expect(lines).toEqual([
      line('warn', AGENT.keyUrl), line('debug', AGENT.keyUrl)]);
  });

  test('names the address of the keys where a card names them', async () => {
    const { cache, lines } = stalled();
    await cache.lookup(cardAgent);
    expect(lines).toEqual([line('warn', CARD_KEYS_URL)]);
  });

  test.each([['directory', AGENT, AGENT.keyUrl], ['card', cardAgent, CARD_KEYS_URL]])(
    'adds no line where the fetch of a %s fails after that', async (_, agent, url) => {
      const { cache, lines, unanswered } = stalled();
      await cache.lookup(agent);
      unanswered.forEach((reject) => reject(new Error('the connection was lost')));
      await delay(5);
      expect(unanswered).toHaveLength(1);
      expect(lines).toEqual([line('warn', url)]);
    });
});

describe('A fetch by a client whose answer is not a response', () => {
  test('is a warning naming the address', async () => {
    const lines = [];
    const fetcher = new Fetcher({
      client: { get: async () => undefined },
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144,
      log: (level, message) => lines.push([level, message])
    });
    const { resolved } = await newCache(fetcher, () => 1000).lookup(AGENT);
    expect(resolved.failureReason).toBe('the fetch did not complete');
    expect(lines).toEqual([['warn', expect.stringContaining(
      `'${AGENT.keyUrl}' could not be read because the fetch did not complete`)]]);
  });
});

describe('The time limit of a fetch, where the cache is given no clock for it', () => {
  test('is by a clock the system clock does not move', async () => {
    const steady = jest.spyOn(performance, 'now').mockReturnValue(5000);
    try {
      const deadlines = [];
      const cache = new DirectoryCache({
        fetcher: {
          fetch: async (url, agentType, deadline) => {
            deadlines.push(deadline);
            return succeeded({ keys: [] }, 1000, null);
          }
        },
        clock: () => 1735689600000,
        size: 10,
        times: {
          lifetime: 1000, negativeLifetime: 100, waitBudget: 1000, fetchTimeout: 200
        }
      });
      await cache.lookup(AGENT);
      expect(deadlines).toEqual([5200]);
    } finally {
      steady.mockRestore();
    }
  });
});

describe('Ageing and refreshing', () => {
  test('a stale success answers at once and starts a refresh', async () => {
    let now = 1000;
    const fetcher = fakeFetcher(() => now);
    const first = succeeded({ keys: [{ id: 'first' }] }, 1000, null);
    fetcher.plans.push({ make: () => first, delayMs: 0 });
    fetcher.plans.push({ make: (c) => succeeded({ keys: [{ id: 'second' }] }, c(), null), delayMs: 0 });
    const cache = newCache(fetcher, () => now);

    await cache.lookup(AGENT);
    now += 1500; // Past the 1000 ms lifetime.
    const stale = await cache.lookup(AGENT);
    expect(stale.resolved.directory.keys[0].id).toBe('first');
    expect(fetcher.fetchCalls).toBe(2);

    await delay(5);
    const fresh = await cache.lookup(AGENT);
    expect(fresh.resolved.directory.keys[0].id).toBe('second');
    expect(fetcher.fetchCalls).toBe(2);
  });

  test('a failure is remembered for the negative lifetime, then refetched', async () => {
    let now = 1000;
    const fetcher = fakeFetcher(() => now);
    fetcher.plans.push({ make: (c) => failed(c(), 'down'), delayMs: 0 });
    fetcher.plans.push({ make: (c) => failed(c(), 'down again'), delayMs: 0 });
    const cache = newCache(fetcher, () => now);

    const first = await cache.lookup(AGENT);
    expect(first.resolved.isSuccess).toBe(false);
    expect(fetcher.fetchCalls).toBe(1);

    now += 50; // Within the 100 ms negative lifetime.
    await cache.lookup(AGENT);
    expect(fetcher.fetchCalls).toBe(1);

    now += 100; // Past the negative lifetime.
    await cache.lookup(AGENT);
    expect(fetcher.fetchCalls).toBe(2);
  });

  test('keys already held answer where a refresh is answered at the time limit', async () => {
    let steady = 5000;
    let taken = 0;
    const lines = [];
    const fetcher = new Fetcher({
      client: {
        // Holds the thread, so no timer runs before the answer.
        get: async ({ url }) => {
          steady += taken;
          return {
            status: 200,
            url,
            headers: [['Content-Type',
              'application/http-message-signatures-directory+json']],
            body: '{"keys":[{"kty":"OKP","crv":"Ed25519",' +
              '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}'
          };
        }
      },
      clock: () => 1000,
      monotonicClock: () => steady,
      maxResponseBytes: 262144,
      log: (level, message) => lines.push([level, message])
    });
    const cache = newCache(fetcher, () => 1000, {
      monotonicClock: () => steady,
      times: {
        lifetime: 10000, negativeLifetime: 100, waitBudget: 20, fetchTimeout: 5000
      }
    });
    const first = (await cache.lookup(AGENT)).resolved;
    expect(first.isSuccess).toBe(true);

    steady += 12000; // Stale, but within two lifetimes of the success.
    taken = 5000;
    expect((await cache.lookup(AGENT)).resolved).toBe(first);
    await delay(5);
    expect((await cache.lookup(AGENT)).resolved).toBe(first);
    expect(cache.running).toBe(0);
    expect(lines).toEqual([['warn', expect.stringContaining(
      `'${AGENT.keyUrl}' could not be read because the fetch timed out`)]]);

    steady += 3000; // Two lifetimes from the success.
    expect((await cache.lookup(AGENT)).resolved.isSuccess).toBe(false);
  });

  test('keys already held answer whilst a refresh keeps failing', async () => {
    let now = 1000;
    const fetcher = fakeFetcher(() => now);
    const good = succeeded({ keys: [{ id: 'good' }] }, 1000, null);
    fetcher.plans.push({ make: () => good, delayMs: 0 });
    fetcher.plans.push({ make: (c) => failed(c(), 'down'), delayMs: 0 });
    const cache = newCache(fetcher, () => now);

    await cache.lookup(AGENT); // Reads 'good'.
    now += 1200; // Stale, but within two lifetimes of the success.
    await cache.lookup(AGENT); // Returns stale success, starts a failing refresh.
    await delay(5);

    const held = await cache.lookup(AGENT);
    // The current entry is now a fresh failure, but the known keys still answer.
    expect(held.resolved.isSuccess).toBe(true);
    expect(held.resolved.directory.keys[0].id).toBe('good');
  });
});

describe('Keys held for two lifetimes', () => {
  // A directory read once and not asked for again until the time given.
  const heldFor = async (age, refresh) => {
    let now = 1000;
    const fetcher = fakeFetcher(() => now);
    fetcher.plans.push({
      make: (c) => succeeded({ keys: [{ id: 'old' }] }, c(), null), delayMs: 0
    });
    fetcher.plans.push(refresh);
    const cache = newCache(fetcher, () => now);
    await cache.lookup(AGENT);
    now += age;
    const result = await cache.lookup(AGENT);
    expect(fetcher.fetchCalls).toBe(2);
    return result;
  };
  const fresh = {
    make: (c) => succeeded({ keys: [{ id: 'new' }] }, c(), null), delayMs: 0
  };

  test('answer up to the last moment of the second lifetime', async () => {
    const result = await heldFor(1999, fresh);
    expect(result.resolved.directory.keys[0].id).toBe('old');
  });

  test('answer no longer, and the request gets the fresh copy', async () => {
    const result = await heldFor(2000, fresh);
    expect(result.resolved.directory.keys[0].id).toBe('new');
  });

  test('answer no longer where the refresh fails', async () => {
    const result = await heldFor(2000, {
      make: (c) => failed(c(), 'down'), delayMs: 0
    });
    expect(result.resolved.isSuccess).toBe(false);
  });

  test.each([[1999, true], [2000, false]])(
    'at an age of %i ms where no fetch can start, answer is %s',
    async (age, answers) => {
      let now = 1000;
      const fetcher = fakeFetcher(() => now);
      const cache = newCache(fetcher, () => now);
      await cache.lookup(AGENT);
      cache.maxFetchesRunning = 0;
      now += age;
      const { resolved } = await cache.lookup(AGENT);
      expect(resolved.isSuccess).toBe(answers);
      expect(fetcher.fetchCalls).toBe(1);
      if (!answers) {
        expect(resolved.failureReason).toBe('too many fetches had started');
      }
    });

  test('answer no longer where the refresh outlasts the wait', async () => {
    const result = await heldFor(2000, { ...fresh, delayMs: 60 });
    expect(result.pending).toBe(true);
  });
});

describe('The running cap', () => {
  test('a fetch that cannot start is a failure that is retried at once', async () => {
    const now = 1000;
    const fetcher = fakeFetcher(() => now);
    const cache = newCache(fetcher, () => now, { maxFetchesRunning: 0 });
    const result = await cache.lookup(AGENT);
    expect(result.resolved.isSuccess).toBe(false);
    expect(result.resolved.failureReason).toBe('too many fetches had started');
    expect(fetcher.fetchCalls).toBe(0);
    // It was not tried, so it is logged and is no warning.
    expect(fetcher.unread).toEqual([[
      expect.stringContaining('key directory'),
      { url: AGENT.keyUrl, agentType: AGENT.agentType },
      'too many fetches had started', false]]);
  });
});

describe('One fetch more than may run at once', () => {
  // Starts fetches that aren't answered until the test ends, each with the
  // signal it was given. The last is started after the time given.
  const finishers = [];
  afterEach(() => finishers.splice(0).forEach((finish) => finish()));
  const start = (urls, maxFetchesRunning, after) => {
    let now = 1000;
    const clock = () => now;
    const fetcher = fakeFetcher(clock);
    const signals = [];
    fetcher.fetch = (url, agentType, deadline, attempt) => {
      signals.push(attempt.signal);
      return new Promise((resolve) => {
        finishers.push(() => resolve(failed(clock(), 'finished')));
      });
    };
    const cache = newCache(fetcher, clock, { maxFetchesRunning, size: 100 });
    const results = urls.map((keyUrl, i) => {
      now += i === urls.length - 1 ? after : 0;
      return cache.lookup({ ...AGENT, keyUrl }, 1000);
    });
    now += after;
    return { cache, fetcher, results, ended: signals.map((s) => s.aborted) };
  };

  test('ends the one started first', async () => {
    const { cache, fetcher, results, ended } = start(
      ['https://a.example/', 'https://b.example/', 'https://c.example/'], 2,
      1000);
    expect(ended).toEqual([true, false, false]);
    const { resolved } = await results[0];
    expect(resolved.failureReason).toBe('another fetch took its place');
    expect(cache.running).toBe(2);
    expect(fetcher.unread).toEqual([[
      expect.stringContaining('key directory'),
      { url: 'https://a.example/', agentType: AGENT.agentType },
      'another fetch took its place', false]]);
    // It is not remembered, so the next request fetches it again.
    cache.lookup({ ...AGENT, keyUrl: 'https://a.example/' }, 0);
    expect(cache.places.size).toBe(2);
    expect([...cache.places].map((place) => place.site))
      .toEqual(['c.example', 'a.example']);
  });

  test('ends one of the site with the most, where that is over its share',
    () => {
      const urls = ['https://a.example/', ...Array.from({ length: 15 },
        (_, i) => i < 3 ? `https://${i}.b.example/` : `https://c${i}.example/`),
      'https://d.example/'];
      const { ended } = start(urls, 16, 1000);
      expect(ended.indexOf(true)).toBe(1);
      expect(ended.filter((each) => each)).toHaveLength(1);
    });
});

describe('The signal of a fetch', () => {
  test('is aborted when the fetch timeout ends it', async () => {
    const fetcher = fakeFetcher();
    let signal;
    fetcher.fetch = (url, agentType, deadline, attempt) => {
      signal = attempt.signal;
      return new Promise(() => {});
    };
    fetcher.abandoned = (attempt, reason) => failed(0, reason);
    const cache = newCache(fetcher, () => 0, {
      times: {
        lifetime: 1000, negativeLifetime: 100, waitBudget: 200, fetchTimeout: 20
      }
    });
    const { resolved } = await cache.lookup(AGENT);
    expect(resolved.failureReason).toBe('the fetch timed out');
    expect(signal.aborted).toBe(true);
  });
});

describe('The fetches that may start', () => {
  // Asks for so many new addresses at once, and gives how many are fetched.
  const starter = (maxFetchesRunning, maxFetchesPerSecond) => {
    let now = 5000;
    let next = 0;
    const fetcher = fakeFetcher(() => now);
    const cache = newCache(fetcher, () => now,
      { maxFetchesRunning, maxFetchesPerSecond, size: 1000 });
    return async (count, after = 0, hostOf = (n) => `${n}.example`) => {
      now += after;
      const before = fetcher.fetchCalls;
      for (let i = 0; i < count; i++) {
        await cache.lookup(
          { ...AGENT, keyUrl: `https://${hostOf(`a${next++}`)}/` });
      }
      return fetcher.fetchCalls - before;
    };
  };

  test('are as many as may run at once, and then those set for a second',
    async () => {
      const fetched = starter(16, 8);
      expect(await fetched(40)).toBe(16);
      expect(await fetched(40, 500)).toBe(4);
      expect(await fetched(40, 1000)).toBe(8);
      expect(await fetched(40, 60000)).toBe(16);
    });

  test('are those set for a second, whatever may run at once', async () => {
    const fetched = starter(16, 4);
    expect(await fetched(40)).toBe(16);
    expect(await fetched(40, 1000)).toBe(4);
  });

  test('leave some to other sites where few may run at once', async () => {
    const fetched = starter(16, 128);
    // Half are left for the first 9, which is more than its share of 1.
    expect(await fetched(80, 0, (n) => `${n}.one.example`)).toBe(9);
    expect(await fetched(80)).toBe(7);
  });

  test('leave half to other sites, but for a share', async () => {
    const fetched = starter(64, 32);
    const ofOne = (n) => `${n}.one.example`;
    // Over half are left for the first 33, which is more than its share of 4.
    expect(await fetched(80, 0, ofOne)).toBe(33);
    expect(await fetched(1)).toBe(1);
    expect(await fetched(80)).toBe(30);
  });
});

describe('The number of directories held', () => {
  // A cache of eight, and what looks an address up in it. An address with
  // 'none' in it gives no keys.
  const eight = () => {
    const fetcher = fakeFetcher(() => 1000);
    fetcher.fetch = async (url) => url.includes('none')
      ? failed(1000, 'none')
      : succeeded({ keys: [{ id: url }] }, 1000, null);
    const cache = newCache(fetcher, () => 1000, { size: 8 });
    const look = async (...hosts) => {
      for (const host of hosts) {
        await cache.lookup({ ...AGENT, keyUrl: `https://${host}/` });
      }
    };
    const held = () => [...cache.slots.values()]
      .map((slot) => slot.key.replace(/^.*\/\/|\/$/g, ''));
    return { cache, look, held };
  };
  const SIX = ['a.example', 'b.example', 'c.example', 'd.example', 'e.example',
    'f.example'];

  test('keeps addresses that gave keys before ones that gave none', async () => {
    const { look, held } = eight();
    await look(...SIX, ...Array.from({ length: 20 }, (_, i) => `none${i}.example`));
    expect(held()).toEqual([...SIX, 'none18.example', 'none19.example']);
  });

  test('gives up one of a site with more than its share for its own',
    async () => {
      const { look, held } = eight();
      await look(...SIX, '1.g.example', '2.g.example', '3.g.example',
        '4.g.example');
      expect(held().filter((host) => SIX.includes(host))).toHaveLength(6);
      expect(held()).toContain('4.g.example');
    });

  test('counts what is held as it is, whatever is dropped', async () => {
    const { cache, look } = eight();
    await look(...SIX, 'none1.example', 'a.example', '1.g.example',
      '2.g.example', 'none2.example', 'b.example', '1.a.example', 'h.example');
    const slots = [...cache.slots.values()];
    expect(cache.withKeys.size + cache.withoutKeys.size).toBe(slots.length);
    expect(cache.heldBytes)
      .toBe(slots.reduce((sum, slot) => sum + slot.countedBytes, 0));
    const bySite = [...cache.sites.values()];
    expect(bySite.reduce((sum, own) => sum + own.slots.size, 0))
      .toBe(cache.withKeys.size);
    expect(bySite.reduce((sum, own) => sum + own.bytes, 0))
      .toBe([...cache.withKeys].reduce((sum, slot) => sum + slot.countedBytes, 0));
  });

  test('is kept by dropping the one used least recently', async () => {
    const fetcher = fakeFetcher(() => 1000);
    const cache = newCache(fetcher, () => 1000, { size: 2 });
    const look = (host) => cache.lookup({ ...AGENT, keyUrl: `https://${host}/` });
    await look('a.example');
    await look('b.example');
    await look('a.example'); // Used again, so b is now the least recent.
    await look('c.example');
    expect(fetcher.fetchCalls).toBe(3);
    await look('a.example');
    expect(fetcher.fetchCalls).toBe(3);
    await look('b.example');
    expect(fetcher.fetchCalls).toBe(4);
    expect(cache.slots.size).toBe(2);
  });
});

describe('What is kept of a fetch', () => {
  const look = (cache, host) =>
    cache.lookup({ ...AGENT, keyUrl: `https://${host}/` });

  test('leaves out a directory that takes over half of maxBytes', async () => {
    const fetcher = fakeFetcher(() => 1000);
    const cache = newCache(fetcher, () => 1000, { maxBytes: 10000 });
    const directoryOf = (kid) =>
      ({ make: (c) => succeeded({ keys: [{ kid }] }, c(), null), delayMs: 0 });
    fetcher.plans.push(directoryOf('a'.repeat(1000)));
    fetcher.plans.push(directoryOf('b'.repeat(2500)));
    await look(cache, 'a.example');
    const result = await look(cache, 'b.example');
    expect(result.resolved.directory.keys[0].kid).toMatch(/^b+$/);
    await look(cache, 'a.example');
    expect(fetcher.fetchCalls).toBe(2);
    await look(cache, 'b.example');
    expect(fetcher.fetchCalls).toBe(3);
  });

  test('drops a failed fetch as it does a directory', async () => {
    const fetcher = fakeFetcher(() => 1000);
    const cache = newCache(fetcher, () => 1000, { size: 1 });
    fetcher.plans.push({ make: (c) => failed(c(), 'planned'), delayMs: 0 });
    await look(cache, 'a.example');
    await look(cache, 'a.example');
    expect(fetcher.fetchCalls).toBe(1);
    await look(cache, 'b.example');
    await look(cache, 'a.example');
    expect(fetcher.fetchCalls).toBe(3);
  });
});

describe('A period longer than a Node timer can run for', () => {
  // Thirty days, where a Node timer runs for at most about 24.8.
  const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
  const lookUp = (times) => {
    const fetcher = fakeFetcher(() => 1000);
    fetcher.plans.push({ make: fetcher.defaultPlan, delayMs: 40 });
    return newCache(fetcher, () => 1000, {
      times: { lifetime: 1000, negativeLifetime: 100, ...times }
    }).lookup(AGENT);
  };

  test('is waited for as the wait budget', async () => {
    const result = await lookUp({ waitBudget: THIRTY_DAYS, fetchTimeout: 5000 });
    expect(result.resolved.isSuccess).toBe(true);
  });

  test('is waited for as the fetch timeout', async () => {
    const result = await lookUp({ waitBudget: 1000, fetchTimeout: THIRTY_DAYS });
    expect(result.resolved.isSuccess).toBe(true);
  });
});
