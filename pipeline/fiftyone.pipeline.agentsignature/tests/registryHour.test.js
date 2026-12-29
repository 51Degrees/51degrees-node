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

const { spawn } = require('child_process');
const http = require('http');
const AgentSignatureElement = require('../agentSignatureElement');

const ONE = 'https://registry.example/one';
const TWO = 'https://registry.example/two';
const A = 'https://cards.example/a';
const B = 'https://cards.example/b';
const KEYS = 'https://agent.example/keys';
const MINUTE_MS = 60 * 1000;
const WAIT_MS = 10 * MINUTE_MS;

const turn = () => new Promise((resolve) => setImmediate(resolve));

// A process that starts the read of a registry whose first card is never
// answered. It has nothing else to do once that card is asked for.
const READER = `
const http = require('http');
const https = require('https');
const [port, element] = process.argv.slice(1);
https.request = ({ path, method, headers }, callback) => http.request(
  { host: '127.0.0.1', port, path, method, headers, agent: false }, callback);
const AgentSignatureElement = require(element);
new AgentSignatureElement({ registries: ['https://registry.example/list'] })
  .registryCards.startDue();
process.stdin.once('data', () => process.stdin.destroy());
`;

/**
 * The registries of an element, over a client that answers each address with
 * its text, 404 where it has none, and only once it is released where it is
 * held. Time moves only where a test moves it.
 */
class Site {
  constructor (registries = [ONE], options = {}) {
    this.now = 1000;
    this.texts = {};
    this.asked = [];
    this.held = new Map();
    this.lines = [];
    this.element = new AgentSignatureElement({
      httpClient: { get: (request) => this.get(request.url) },
      registries,
      clock: () => 1735689601000,
      monotonicClock: () => this.now,
      // Longer than a test may take, so one that nothing wakes fails.
      fetchTimeout: WAIT_MS,
      ...options
    });
    this.element._log = (level, message) => this.lines.push([level, message]);
    this.cards = this.element.registryCards;
  }

  async get (url) {
    this.asked.push(url);
    if (this.held.has(url)) {
      await this.held.get(url).promise;
    }
    const text = this.texts[url];
    return {
      status: text === undefined ? 404 : 200,
      url,
      headers: [],
      body: Buffer.from(text || '')
    };
  }

  card (url, name, keys = KEYS) {
    this.texts[url] = JSON.stringify(
      { client_id: url, client_name: name, jwks_uri: keys });
  }

  hold (url) {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    this.held.set(url, { promise, release });
  }

  release (url) {
    this.held.get(url).release();
    this.held.delete(url);
  }

  calls (url) {
    return this.asked.filter((asked) => asked === url).length;
  }

  minutes (minutes) {
    this.now += minutes * MINUTE_MS;
  }

  // The name a signature that starts the reads that are due is given.
  async name (budget = WAIT_MS) {
    this.cards.startDue();
    const card = await this.element.findCardInRegistries(KEYS, budget);
    return card && card.clientName;
  }

  ended () {
    return Promise.all(this.cards.registries.map(({ read }) => read));
  }

  // Until the read has asked for an address `count` times in all.
  async reaches (url, count) {
    while (this.calls(url) < count) {
      await turn();
    }
  }
}

describe('A registry is kept for an hour', () => {
  test('and read again with every card by the first signature after it', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${A}\n${B}`;
    site.card(A, 'a');
    site.card(B, 'b', `${KEYS}/b`);
    expect(await site.name()).toBe('a');
    await site.ended();
    const once = [ONE, A, B];
    expect(site.asked).toEqual(once);
    site.minutes(59);
    expect(await site.name()).toBe('a');
    expect(site.asked).toEqual(once);
    // Nothing is fetched while no signature arrives.
    site.minutes(121);
    await turn();
    expect(site.asked).toEqual(once);
    expect(await site.name()).toBe('a');
    await Promise.all(Array.from({ length: 10 }, () => site.name()));
    await site.ended();
    expect(site.asked).toEqual([...once, ...once]);
  });

  test('from the end of its fetch, whether or not it was read', async () => {
    const site = new Site();
    site.hold(ONE);
    site.cards.startDue();
    site.minutes(30);
    site.release(ONE);
    await site.ended();
    site.minutes(59);
    expect(await site.name()).toBeNull();
    expect(site.calls(ONE)).toBe(1);
    site.minutes(1);
    expect(await site.name()).toBeNull();
    expect(site.calls(ONE)).toBe(2);
  });

  test('on its own', async () => {
    const site = new Site([ONE, TWO]);
    site.hold(TWO);
    site.cards.startDue();
    await turn();
    site.minutes(30);
    site.release(TWO);
    await site.ended();
    site.minutes(30);
    await site.name();
    await site.ended();
    expect([site.calls(ONE), site.calls(TWO)]).toEqual([2, 1]);
  });

  test('and one that is given twice is read once', async () => {
    const site = new Site([ONE, TWO, ONE]);
    site.cards.startDue();
    await site.ended();
    expect(site.asked).toEqual([ONE, TWO]);
  });

  test('and one read is made at a time, to the end of its list', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'a');
    site.card(B, 'b', `${KEYS}/b`);
    site.hold(A);
    site.cards.startDue();
    await site.reaches(A, 1);
    site.minutes(90);
    site.cards.startDue();
    site.release(A);
    await site.ended();
    expect(site.asked).toEqual([ONE, A, B]);
    await site.name();
    expect(site.calls(ONE)).toBe(2);
  });
});

describe('While a registry is read again', () => {
  const again = async (site) => {
    await site.ended();
    site.cards.registries[0].fetched = null;
  };

  test('the card of the read before is used until the new one was read', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'old');
    await site.name();
    await again(site);
    site.card(A, 'new');
    site.hold(A);
    site.hold(B);
    expect(await site.name(0)).toBe('old');
    await site.reaches(A, 2);
    expect(await site.name(0)).toBe('old');
    site.release(A);
    await site.reaches(B, 2);
    expect(await site.name(0)).toBe('new');
    site.release(B);
  });

  test('a card whose hour is over is waited for', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'a');
    await site.name();
    await site.ended();
    site.minutes(120);
    site.hold(A);
    site.hold(B);
    expect(await site.name(0)).toBeNull();
    const found = site.name();
    await site.reaches(A, 2);
    site.release(A);
    // The read goes on, and the request has its card.
    expect(await found).toBe('a');
    expect(site.cards.registries[0].waitEnd).not.toBeNull();
    site.release(B);
  });

  test('a card is not used after its hour, though its read goes on', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'a');
    site.hold(B);
    expect(await site.name()).toBe('a');
    await site.reaches(B, 1);
    site.minutes(59);
    expect(await site.name(0)).toBe('a');
    site.minutes(1);
    expect(await site.name(0)).toBeNull();
    site.release(B);
    await site.ended();
  });

  test.each([
    ['is no longer listed', (site) => { site.texts[ONE] = B; }],
    ['cannot be fetched', (site) => { delete site.texts[A]; }],
    ['is of a registry that cannot be fetched', (site) => { delete site.texts[ONE]; }]
  ])('a card that %s is used until the read ends', async (_, change) => {
    const site = new Site();
    site.texts[ONE] = A;
    site.card(A, 'a');
    await site.name();
    await again(site);
    change(site);
    expect(await site.name(0)).toBe('a');
    await site.ended();
    expect(await site.name(0)).toBeNull();
    const { length } = site.asked;
    site.minutes(59);
    expect(await site.name()).toBeNull();
    expect(site.asked).toHaveLength(length);
  });
});

describe('Of two cards for the same keys', () => {
  test('the first one listed stays, and the later one is used until it was read', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${B}`;
    site.card(B, 'b');
    expect(await site.name()).toBe('b');
    await site.ended();
    site.lines.length = 0;
    site.minutes(60);
    site.card(A, 'a');
    expect(await site.name()).toBe('a');
    await site.ended();
    expect(await site.name()).toBe('a');
    expect(site.lines).toEqual([['debug',
      `The agent card at '${B}' is ignored, because the agent card at '${A}' ` +
      'names the same keys and was read first.']]);
  });

  test('that of the first registry is used, or of the next where it has none', async () => {
    const site = new Site([ONE, TWO]);
    site.texts[ONE] = A;
    site.texts[TWO] = B;
    site.card(A, 'one');
    site.card(B, 'two');
    site.cards.startDue();
    await site.ended();
    expect(await site.name()).toBe('one');
    // The first is read again, and its card is no longer in its hour.
    site.minutes(30);
    site.cards.registries[1].fetched = site.now;
    site.cards.registries[1].cards.get(KEYS).fetched = site.now;
    site.minutes(30);
    site.hold(A);
    expect(await site.name(0)).toBe('two');
    site.release(A);
    await site.ended();
    expect(await site.name()).toBe('one');
  });
});

describe('A request that waits for a card', () => {
  test('waits within the first fetch timeout of the newest read', async () => {
    const site = new Site([ONE, TWO], { fetchTimeout: 5000 });
    site.hold(ONE);
    site.hold(TWO);
    site.texts[TWO] = A;
    site.card(A, 'a');
    site.cards.startDue();
    // The read of the first registry has gone past its first fetch timeout.
    site.cards.registries[0].waitEnd = site.now - 1;
    const found = site.name();
    await turn();
    site.release(TWO);
    expect(await found).toBe('a');
    site.release(ONE);
  });

  test('does not wait after it', async () => {
    const site = new Site([ONE], { fetchTimeout: 5000 });
    site.hold(ONE);
    site.cards.startDue();
    site.now += 5000;
    expect(await site.name()).toBeNull();
    site.release(ONE);
  });

  test('goes on when the read ends without one', async () => {
    const site = new Site();
    site.hold(ONE);
    const found = site.name();
    await turn();
    site.release(ONE);
    expect(await found).toBeNull();
  });
});

describe('A client that does not end a fetch', () => {
  test('ends the read, and is asked for nothing more of it until it has', async () => {
    const site = new Site([ONE, TWO]);
    site.texts[ONE] = `${A}\n${B}`;
    site.hold(A);
    const get = site.get.bind(site);
    site.get = (url) => {
      // Only the card that is held is to run out of time.
      site.cards.fetchTimeout = url === A ? 1 : 60000;
      return get(url);
    };
    site.cards.startDue();
    await site.ended();
    expect([site.calls(A), site.calls(B)]).toEqual([1, 0]);
    expect(site.lines.slice(-2)).toEqual([
      ['warn', `The read of the registry at '${ONE}' ended early because an ` +
        'earlier fetch was still running.'],
      ['warn', `2 of the 2 agent cards in the registry at '${ONE}' could not be read.`]]);
    site.minutes(60);
    site.cards.startDue();
    await site.ended();
    // The other registry is read as before.
    expect([site.calls(ONE), site.calls(TWO)]).toEqual([1, 2]);
    expect(site.lines).toContainEqual(['warn',
      `The agent card registry at '${ONE}' could not be read because an earlier ` +
      'fetch was still running. The signature status is unaffected.']);
    site.release(A);
    await turn();
    // The read that made no fetch counts for an hour too.
    site.minutes(59);
    site.cards.startDue();
    expect(site.calls(ONE)).toBe(1);
    site.minutes(1);
    site.cards.startDue();
    await site.ended();
    expect(site.calls(ONE)).toBe(2);
  });

  test('has a moment to end it after its time limit, and then the read goes on', async () => {
    const site = new Site();
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'a');
    site.card(B, 'b', `${KEYS}/b`);
    site.hold(A);
    const { cardFailed } = site.cards.fetcher;
    site.cards.fetcher.cardFailed = function (...failed) {
      // The time limit of the card has passed, and the client ends it now.
      site.release(A);
      site.cards.fetchTimeout = 60000;
      return cardFailed.apply(this, failed);
    };
    const get = site.get.bind(site);
    site.get = (url) => {
      site.cards.fetchTimeout = url === A ? 1 : 60000;
      return get(url);
    };
    site.cards.startDue();
    await site.ended();
    // The card that came too late is left out.
    expect([...site.cards.registries[0].cards.keys()]).toEqual([`${KEYS}/b`]);
    expect(site.lines.map(([, line]) => line)).toEqual([
      expect.stringContaining(`'${A}' could not be read because the fetch timed out`),
      expect.stringContaining('1 of the 2 agent cards')]);
  });

  test('has a time limit for each fetch and not for the read', async () => {
    const site = new Site([ONE], { fetchTimeout: 5000 });
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'a');
    site.card(B, 'b', `${KEYS}/b`);
    const get = site.get.bind(site);
    site.get = async (url) => {
      site.now += 4999;
      return get(url);
    };
    site.cards.startDue();
    await site.ended();
    expect(site.cards.registries[0].cards.size).toBe(2);
    expect(site.lines).toEqual([]);
  });
});

test('A read that goes on does not keep the process running', async () => {
  const cards = Array.from({ length: 100 },
    (_, i) => `https://cards.example/${i}`);
  const asked = [];
  let reader = null;
  const server = http.createServer((request, response) => {
    asked.push(request.url);
    if (request.url === '/list') {
      response.end(cards.join('\n'));
    } else {
      reader.stdin.write('.');
    }
  });
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    reader = spawn(process.execPath, ['-e', READER,
      String(server.address().port), require.resolve('../agentSignatureElement')]);
    let errors = '';
    reader.stderr.on('data', (chunk) => { errors += chunk; });
    const code = await new Promise((resolve) => reader.on('close', resolve));

    expect(errors).toBe('');
    expect(code).toBe(0);
    // It would ask for the next card once the time for this one was up.
    expect(asked).toEqual(['/list', '/0']);
  } finally {
    if (reader !== null) {
      reader.kill();
    }
    server.closeAllConnections?.();
    server.close();
  }
});
