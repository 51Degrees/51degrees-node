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

const { spawn } = require('child_process');
const http = require('http');
const { PipelineBuilder } = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const { createHttpsClient } = require('../httpsClient');

const ONE = 'https://registry.example/one';
const TWO = 'https://registry.example/two';
const A = 'https://cards.example/a';
const B = 'https://cards.example/b';
const KEYS = 'https://agent.example/keys';
const MINUTE_MS = 60 * 1000;
const WAIT_MS = 10 * MINUTE_MS;

const turn = () => new Promise((resolve) => setImmediate(resolve));

// The longest a test may take. It only ends a test that hangs.
jest.setTimeout(MINUTE_MS);

// A process that starts the read of a registry with a card that is never
// answered. It has nothing else to do once that card is asked for. The server
// has a second address, before the one it listens at, where nothing does.
const READER = `
const http = require('http');
const https = require('https');
const [port, element, keepAlive] = process.argv.slice(1);
const agent = keepAlive === 'true' && new http.Agent({ keepAlive: true });
const lookup = (host, { all }, callback) => all
  ? callback(null,
    [{ address: '::1', family: 6 }, { address: '127.0.0.1', family: 4 }])
  : callback(null, '127.0.0.1', 4);
https.request = ({ path, method, headers }, callback) => http.request(
  { host: 'cards.example', port, path, method, headers, lookup, agent },
  callback);
const AgentSignatureElement = require(element);
new AgentSignatureElement({
  registries: ['https://registry.example/list'],
  fetchTimeout: ${WAIT_MS}
}).registryCards.startDue();
process.stdin.once('data', () => process.stdin.destroy());
`;

// A process that starts the read of a registry of 100 cards, over a client that
// keeps the process running until it gives up on a card. It writes how many
// cards it asked for.
const GIVING_UP = `
const AgentSignatureElement = require(process.argv[1]);
let asked = 0;
const list = Array.from({ length: 100 }, (_, i) => 'https://cards.example/' + i);
const get = ({ url }) => {
  if (url === 'https://registry.example/list') {
    return Promise.resolve(
      { status: 200, url, headers: [], body: Buffer.from(list.join('\\n')) });
  }
  asked++;
  return new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('no answer')), 20);
  });
};
new AgentSignatureElement({
  registries: ['https://registry.example/list'], httpClient: { get }
}).registryCards.startDue();
process.on('exit', () => process.stdout.write(String(asked)));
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
    const site = new Site([ONE, TWO]);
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
    const site = new Site([ONE]);
    site.hold(ONE);
    site.cards.startDue();
    site.now += WAIT_MS;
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
    const site = new Site([ONE]);
    site.texts[ONE] = `${A}\n${B}`;
    site.card(A, 'a');
    site.card(B, 'b', `${KEYS}/b`);
    const get = site.get.bind(site);
    site.get = async (url) => {
      site.now += WAIT_MS - 1;
      return get(url);
    };
    site.cards.startDue();
    await site.ended();
    expect(site.cards.registries[0].cards.size).toBe(2);
    expect(site.lines).toEqual([]);
  });
});

test.each([
  ['a new connection', false],
  ['the connection of the fetch before it', true]
])('A fetch over %s does not keep the process running', async (_, keepAlive) => {
  const cards = Array.from({ length: 100 },
    (_, i) => `https://cards.example/${i}`);
  // More than Node lets listen to one event of a connection without a warning.
  const answered = 12;
  const asked = [];
  let reader = null;
  let connections = 0;
  const server = http.createServer((request, response) => {
    asked.push(request.url);
    if (request.url === '/list') {
      response.end(cards.join('\n'));
    } else if (asked.length <= answered + 1) {
      response.end(JSON.stringify({
        client_id: `https://cards.example${request.url}`,
        client_name: 'a',
        jwks_uri: KEYS
      }));
    } else {
      reader.stdin.write('.');
    }
  });
  server.on('connection', () => connections++);
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    reader = spawn(process.execPath, ['-e', READER,
      String(server.address().port), require.resolve('../agentSignatureElement'),
      String(keepAlive)]);
    let errors = '';
    reader.stderr.on('data', (chunk) => { errors += chunk; });
    const code = await new Promise((resolve) => reader.on('close', resolve));

    expect(errors).toBe('');
    expect(code).toBe(0);
    // It would ask for the next card once the time for this one was up.
    expect(asked).toHaveLength(answered + 2);
    expect(connections).toBe(keepAlive ? 1 : asked.length);
  } finally {
    if (reader !== null) {
      reader.kill();
    }
    server.closeAllConnections?.();
    server.close();
  }
});

test('A process with nothing else to do waits for one fetch at most', async () => {
  const reader = spawn(process.execPath, ['-e', GIVING_UP,
    require.resolve('../agentSignatureElement')]);
  let asked = '';
  reader.stdout.on('data', (chunk) => { asked += chunk; });
  const code = await new Promise((resolve) => reader.on('close', resolve));

  expect(code).toBe(0);
  // One, or a few where the machine is too busy to end it at once.
  expect(Number(asked)).toBeGreaterThan(0);
  expect(Number(asked)).toBeLessThan(100);
});

test('A card whose fetch rejects is counted as unread', async () => {
  const site = new Site();
  site.texts[ONE] = `${A}\n${B}`;
  site.card(B, 'b');
  const { fetcher } = site.cards;
  const fetchCard = fetcher.fetchCard.bind(fetcher);
  fetcher.fetchCard = (url, ...rest) => url === A
    ? Promise.reject(new Error('no'))
    : fetchCard(url, ...rest);

  expect(await site.name()).toBe('b');
  await site.ended();
  expect(site.lines.filter(([level]) => level === 'warn')).toHaveLength(2);
});

describe('A log line gives an address without its query and fragment', () => {
  const LIST = `${ONE}?list=first-list#part-one`;
  const FIRST = `${A}?card=first-card`;
  const SECOND = `${A}?card=second-card`;

  const read = async (site) => {
    site.cards.startDue();
    await site.ended();
    return site.lines;
  };

  // A site whose client rejects each address given with the error made for it.
  const rejecting = (registries, errors) => {
    const site = new Site(registries);
    const answer = site.get.bind(site);
    site.get = (url) => errors[url]
      ? Promise.reject(errors[url](url))
      : answer(url);
    return site;
  };

  test('where a registry could not be read', async () => {
    expect(await read(new Site([LIST]))).toEqual([['warn',
      `The agent card registry at '${ONE}' could not be read because the ` +
      'response status was 404. The signature status is unaffected.']]);
  });

  test('where cards could not be read, each warned of by its whole address', async () => {
    const site = new Site([LIST]);
    site.texts[LIST] = `${FIRST}\n${SECOND}`;
    const card = `The agent card at '${A}' could not be read because the ` +
      'response status was 404. The signature status is unaffected.';
    expect(await read(site)).toEqual([
      ['warn', card],
      ['warn', card],
      ['warn', `2 of the 2 agent cards in the registry at '${ONE}' could not ` +
        'be read.']]);
    expect(site.asked).toEqual([LIST, FIRST, SECOND]);
  });

  test('where a card is ignored', async () => {
    const site = new Site([LIST]);
    site.texts[LIST] = `${FIRST}\n${B}?card=second-card`;
    site.card(FIRST, 'a');
    site.card(`${B}?card=second-card`, 'b');
    expect(await read(site)).toEqual([['debug',
      `The agent card at '${B}' is ignored, because the agent card at '${A}' ` +
      'names the same keys and was read first.']]);
  });

  test.each([
    ['the address', (url) => `no answer from ${url}`, `no answer from ${ONE}`],
    ['its path and query', (url) => `no answer to ${new URL(url).search}`,
      'the fetch did not complete'],
    ['a value of the query', () => 'first-list was refused',
      'the fetch did not complete'],
    ['the name of a short value', () => 'list was refused',
      'the fetch did not complete', `${ONE}?list=1`],
    ['the pairs of the query in another order', () => 'bb=2&aa=1 was refused',
      'the fetch did not complete', `${ONE}?aa=1&bb=2`],
    ['a value of the query with a "%" beside it', () => '100% of FIRST%2Dlist',
      'the fetch did not complete'],
    ['the start of the address', (url) => `no answer from ${url.slice(0, -20)}`,
      'the fetch did not complete'],
    ['none of it', () => 'the network is down', 'the network is down']
  ])('where the error of a client gives %s', async (_, message, reason, registry = LIST) => {
    const lines = await read(rejecting([registry],
      { [registry]: (url) => new Error(message(url)) }));
    expect(lines).toEqual([['warn',
      `The agent card registry at '${ONE}' could not be read because ` +
      `${reason}. The signature status is unaffected.`]]);
  });

  test('and the reason, whatever the query is', async () => {
    const [[, line]] = await read(new Site([`${ONE}?404&a&status`]));
    expect(line).toContain('because the response status was 404.');
  });

  test("and the element's own reason, whatever the query is", async () => {
    const late = `${ONE}?time=1`;
    const site = new Site([late], { fetchTimeout: 1000 });
    const answer = site.get.bind(site);
    site.get = async (url) => {
      const response = await answer(url);
      site.now += 1000;
      return response;
    };
    expect(await read(site)).toEqual([['warn',
      `The agent card registry at '${ONE}' could not be read because the ` +
      'fetch timed out. The signature status is unaffected.']]);
  });

  test("and the reason of the element's own client, from a server that never answers", async () => {
    const server = http.createServer(() => {});
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    // The request goes to the server here in place of the registry, with a
    // timeout of its own that is up long before the element's.
    const request = ({ method, path, headers }, callback) => http.request(
      { host: '127.0.0.1', port, method, path, headers, agent: false, timeout: 50 },
      callback);
    try {
      expect(await read(new Site([`${ONE}?time=1`],
        { httpClient: createHttpsClient({ request }) }))).toEqual([['warn',
        `The agent card registry at '${ONE}' could not be read because the ` +
        'request timed out. The signature status is unaffected.']]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test('where the error of a client for a card gives the address', async () => {
    const site = rejecting([LIST],
      { [FIRST]: (url) => new Error(`no answer from ${url}`) });
    site.texts[LIST] = FIRST;
    expect((await read(site))[0]).toEqual(['warn',
      `The agent card at '${A}' could not be read because no answer from ` +
      `${A}. The signature status is unaffected.`]);
  });

  test('where the read of a registry ends early', async () => {
    const site = new Site([LIST]);
    site.texts[LIST] = FIRST;
    site.hold(FIRST);
    const get = site.get.bind(site);
    site.get = (url) => {
      // Only the card that is held is to run out of time.
      site.cards.fetchTimeout = url === FIRST ? 1 : 60000;
      return get(url);
    };
    expect(await read(site)).toEqual([
      ['warn', `The agent card at '${A}' could not be read because the fetch ` +
        'timed out. The signature status is unaffected.'],
      ['warn', `The read of the registry at '${ONE}' ended early because an ` +
        'earlier fetch was still running.'],
      ['warn', `1 of the 1 agent cards in the registry at '${ONE}' could not ` +
        'be read.']]);
    site.release(FIRST);
  });

  test.each([
    ['http://registry.example/list?list=first#part', 'http://registry.example/list'],
    ['https://name:word@registry.example/list?a=b', 'https://registry.example/list'],
    ['https://name:wo?rd@registry.example/list', 'https://...'],
    ['https://name:wo#rd@registry.example/list', 'https://...'],
    ['https://name@one.example:wo?rd@registry.example/list', 'https://...'],
    ['https://name@one.example:wo#rd@registry.example/list', 'https://...'],
    ['https://name:wo/rd?e@registry.example/list', 'https://...'],
    ['name:word@registry.example/list', '...'],
    ['http://registry.example/list@2?mail=a@b', 'http://registry.example/list@2'],
    ['registry.example/list', 'registry.example/list']
  ])('where the registry %s is ignored', async (registry, shown) => {
    const site = new Site([registry]);
    new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(site.element).build();
    await turn();
    expect(site.lines.filter(([, message]) => message.includes('is ignored'))
      .map(([, message]) => message.split("'")[1])).toEqual([shown]);
  });
});
