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

const { Fetcher } = require('../fetcher');
const { performance } = require('perf_hooks');
const { createHttpsClient } = require('../httpsClient');

const DIRECTORY_MEDIA_TYPE =
  'application/http-message-signatures-directory+json';
const URL_DIRECTORY =
  'https://agent.example/.well-known/http-message-signatures-directory';
const DIRECTORY_JSON =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"k",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}';

// A client that answers one canned response, or rejects with one reason, and
// records the request it was given.
const clientReturning = (response) => {
  const calls = [];
  return {
    calls,
    get (request) {
      calls.push(request);
      return Promise.resolve(response);
    }
  };
};

const clientRejecting = (reason) => {
  return { get () { return Promise.reject(reason); } };
};

const directoryResponse = (overrides) => {
  return {
    status: 200,
    url: URL_DIRECTORY,
    headers: [['Content-Type', DIRECTORY_MEDIA_TYPE]],
    body: Buffer.from(DIRECTORY_JSON),
    ...overrides
  };
};

const newFetcher = (client, maxResponseBytes = 262144) => {
  return new Fetcher({ client, clock: () => 1000, monotonicClock: () => 1000, maxResponseBytes });
};

describe('The signal of a fetch', () => {
  test('is given to the client', async () => {
    const client = clientReturning(directoryResponse());
    const { signal } = new AbortController();
    await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999, { signal });
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].signal).toBe(signal);
  });

  test('stops a request being made once it is aborted', async () => {
    const client = clientReturning(directoryResponse());
    const controller = new AbortController();
    controller.abort();
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory',
      9999, { signal: controller.signal });
    expect(entry.isSuccess).toBe(false);
    expect(client.calls).toHaveLength(0);
  });
});

describe('Fetching a key directory', () => {
  test('reads a directory from a 200 with the directory media type', async () => {
    const client = clientReturning(directoryResponse());
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
    expect(entry.failureReason).toBeNull();
    expect(client.calls[0].accept).toBe(DIRECTORY_MEDIA_TYPE);
  });

  test('reads the shorter max-age from the response', async () => {
    const client = clientReturning(directoryResponse({
      headers: [
        ['Content-Type', DIRECTORY_MEDIA_TYPE],
        ['Cache-Control', 'public, max-age=600']
      ]
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.maxAge).toBe(600 * 1000);
  });

  test('a jwks_uri member accepts a plain JSON media type', async () => {
    const client = clientReturning(directoryResponse({
      headers: [['Content-Type', 'application/json']]
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'jwks_uri', 9999);
    expect(entry.isSuccess).toBe(true);
  });

  test('a directory member refuses a plain JSON media type', async () => {
    const client = clientReturning(directoryResponse({
      headers: [['Content-Type', 'application/json']]
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/media type/);
  });
});

describe('Responses that are refused', () => {
  test('a status other than 200 is refused', async () => {
    const client = clientReturning(directoryResponse({ status: 404 }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/status was 404/);
  });

  test('a response from another address is a refused redirect', async () => {
    const client = clientReturning(directoryResponse({
      url: 'https://elsewhere.example/.well-known/http-message-signatures-directory'
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/redirected/);
  });

  test('a body over the limit is refused, by declared length or by size', async () => {
    const byLength = clientReturning(directoryResponse({
      headers: [
        ['Content-Type', DIRECTORY_MEDIA_TYPE],
        ['Content-Length', '999999']
      ]
    }));
    expect((await newFetcher(byLength, 10).fetch(URL_DIRECTORY, 'directory', 9999))
      .isSuccess).toBe(false);

    const bySize = clientReturning(directoryResponse());
    expect((await newFetcher(bySize, 10).fetch(URL_DIRECTORY, 'directory', 9999))
      .isSuccess).toBe(false);
  });

  test('a directory that cannot be read is refused', async () => {
    const client = clientReturning(directoryResponse({
      body: Buffer.from('{"keys":[]}')
    }));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/could not be read/);
  });

  test('an unsafe address is refused before any fetch', async () => {
    const client = clientReturning(directoryResponse());
    const entry = await newFetcher(client).fetch(
      'https://127.0.0.1/.well-known/http-message-signatures-directory',
      'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/may not be fetched/);
    expect(client.calls).toHaveLength(0);
  });

  test('a fetch past its deadline fails without calling the client', async () => {
    const client = clientReturning(directoryResponse());
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 500);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toMatch(/timed out/);
    expect(client.calls).toHaveLength(0);
  });

  test('a client that rejects gives a failed entry with the reason', async () => {
    const client = clientRejecting(new Error('the connection was refused'));
    const entry = await newFetcher(client).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(false);
    expect(entry.failureReason).toBe('the connection was refused');
  });
});

describe('Reading an inline directory', () => {
  test('reads a directory carried in the header', () => {
    const entry = newFetcher(clientReturning(null))
      .readInline('data:...', Buffer.from(DIRECTORY_JSON));
    expect(entry.isSuccess).toBe(true);
    expect(entry.directory.keys).toHaveLength(1);
  });

  test('a malformed inline directory fails', () => {
    const entry = newFetcher(clientReturning(null))
      .readInline('data:...', Buffer.from('{}'));
    expect(entry.isSuccess).toBe(false);
  });
});

describe('Logging what a fetch found', () => {
  const CARD_URL = 'https://cards.example/bot';
  const fetchLogged = async (response, act) => {
    const logs = [];
    const fetcher = new Fetcher({
      client: clientReturning(response),
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144,
      log: (level, message) => logs.push([level, message])
    });
    await act(fetcher);
    return logs;
  };

  test('a directory that cannot be read is a warning with the reason', async () => {
    const logs = await fetchLogged(directoryResponse({ status: 503 }),
      (fetcher) => fetcher.fetch(URL_DIRECTORY, 'directory', 9999));
    expect(logs).toEqual([['warn', expect.stringContaining(
      `'${URL_DIRECTORY}' could not be read because the response status was 503`)]]);
  });

  test('a card that cannot be read is a warning with the reason', async () => {
    const logs = await fetchLogged({ status: 200, url: CARD_URL, headers: [], body: '{}' },
      (fetcher) => fetcher.fetchCard(CARD_URL, 9999));
    expect(logs).toEqual([['warn', expect.stringContaining(
      `'${CARD_URL}' could not be read because it is not an agent card`)]]);
  });

  test('a registry that cannot be read is a warning with the reason', async () => {
    const logs = await fetchLogged({ status: 404, url: CARD_URL, headers: [], body: '' },
      (fetcher) => fetcher.fetchRegistry(CARD_URL, 9999));
    expect(logs).toEqual([['warn', expect.stringContaining(
      `registry at '${CARD_URL}' could not be read because the response status was 404`)]]);
  });

  // Fetches of each address in turn, each of which fails, and what they log.
  const failuresOf = async (addresses, agentType,
    client = clientRejecting(new Error('line one\nline\\two'))) => {
    const logs = [];
    const fetcher = new Fetcher({
      client,
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144,
      log: (level, message) => logs.push([level, message])
    });
    for (const address of addresses) {
      if (agentType === 'registry card') {
        await fetcher.fetchCard(address, 9999);
      } else {
        await fetcher.fetch(address, agentType, 9999);
      }
    }
    return logs;
  };
  const levelsOf = (logs) => logs.map(([level]) => level);
  const TYPES = ['directory', 'jwks_uri', 'cimd', 'registry card'];

  test.each(TYPES)('a %s address that keeps failing is a warning once', async (type) => {
    const logs = await failuresOf([CARD_URL, CARD_URL, CARD_URL], type);
    expect(levelsOf(logs)).toEqual(['warn', 'debug', 'debug']);
  });

  test('a fetch whose time is up before it is sent is a debug message', async () => {
    let now = 1000;
    const asked = [];
    const lines = [];
    const card = { client_id: CARD_URL, client_name: 'Bot', jwks_uri: URL_DIRECTORY };
    const fetcher = new Fetcher({
      client: {
        async get ({ url }) {
          asked.push(url);
          if (url !== CARD_URL) {
            throw new Error('the network is down');
          }
          return {
            status: 200,
            url,
            headers: [],
            get body () {
              now = 9999; // The card came in time, and reading it uses up the rest.
              return JSON.stringify(card);
            }
          };
        }
      },
      clock: () => now,
      monotonicClock: () => now,
      maxResponseBytes: 262144,
      log: (level, message) => lines.push([level, message])
    });
    const line = (level, reason) => [level, expect.stringContaining(
      `'${URL_DIRECTORY}' could not be read because ${reason}`)];
    await fetcher.fetch(CARD_URL, 'cimd', 9999);
    expect(asked).toEqual([CARD_URL]);
    expect(lines).toEqual([line('debug', 'the fetch timed out')]);
    // It took no place, so a fetch of the keys that is sent is a warning.
    await fetcher.fetch(URL_DIRECTORY, 'jwks_uri', 99999);
    expect(asked).toEqual([CARD_URL, URL_DIRECTORY]);
    expect(lines[1]).toEqual(line('warn', 'the network is down'));
  });

  test('an address is a warning once for each kind of document', async () => {
    const card = { client_id: CARD_URL, client_name: 'Bot', jwks_uri: URL_DIRECTORY };
    const levels = [];
    const fetcher = new Fetcher({
      client: {
        async get ({ url }) {
          if (url !== CARD_URL) {
            throw new Error('the network is down');
          }
          return { status: 200, url, headers: [], body: JSON.stringify(card) };
        }
      },
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144,
      log: (level, message) => {
        expect(message).toContain(`'${URL_DIRECTORY}'`);
        levels.push(level);
      }
    });
    const levelOf = async (fetching) => {
      await fetching;
      return levels.pop();
    };
    const fetchAs = (type) => levelOf(fetcher.fetch(URL_DIRECTORY, type, 9999));
    expect(await fetchAs('directory')).toBe('warn');
    // The keys a card names are a JWKS.
    expect(await levelOf(fetcher.fetch(CARD_URL, 'cimd', 9999))).toBe('warn');
    expect(await fetchAs('cimd')).toBe('warn');
    for (const type of ['directory', 'jwks_uri', 'cimd']) {
      expect(await fetchAs(type)).toBe('debug');
    }
  });

  test('an address warned of is held cut, however long it is', async () => {
    const fetcher = new Fetcher({
      client: { async get () { throw new Error('the network is down'); } },
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144,
      log: () => {}
    });
    await fetcher.fetch(`${URL_DIRECTORY}?${'a'.repeat(5000)}`, 'directory', 9999);
    await fetcher.fetchCard(`${CARD_URL}?${'a'.repeat(5000)}`, 9999);
    for (const { keys } of [fetcher.warned, fetcher.warnedCards]) {
      expect(keys.size).toBe(1);
      expect([...keys][0].length).toBeLessThan(250);
    }
  });

  test.each(TYPES)('the first 1,000 %s addresses that fail are warnings', async (type) => {
    const logs = await failuresOf(
      Array.from({ length: 1500 }, (_, i) =>
        `https://a.example/${i}/x' could not be read. FAKE\n\\`), type);
    expect(logs).toHaveLength(1500);
    expect(levelsOf(logs).filter((level) => level === 'warn')).toHaveLength(1000);
    expect(levelsOf(logs.slice(1000))).toEqual(new Array(500).fill('debug'));
    logs.forEach(([, message], i) => expect(message).toContain(
      ` at 'https://a.example/${i}/x\\x27 could not be read. FAKE\\x0a\\\\' ` +
      'could not be read because '));
  });

  test.each([
    ['directory', 5, ''],
    ['directory', {}, ''],
    ['directory', { status: null }, ''],
    ['cimd', 5, 'the agent card could not be read because '],
    ['cimd', {}, 'the agent card could not be read because '],
    ['cimd', { status: null }, 'the agent card could not be read because ']
  ])('a %s answered with %j is a fetch that did not complete', async (type, given, before) => {
    const url = 'https://a.example/x';
    const logs = [];
    const fetcher = new Fetcher({
      client: { get: async () => given },
      clock: () => 0,
      monotonicClock: () => 0,
      maxResponseBytes: 262144,
      log: (level, message) => logs.push([level, message])
    });
    const entry = await fetcher.fetch(url, type, 1000);
    const reason = `${before}the fetch did not complete`;
    expect(entry).toMatchObject({ isSuccess: false, failureReason: reason });
    expect(logs).toEqual([['warn',
      expect.stringContaining(`'${url}' could not be read because ${reason}.`)]]);
  });

  const SLOW_CARD = 'https://cards.example/slow';
  const SLOW_CARD_KEYS = 'https://cards.example/slow-keys';

  test.each([
    ['A key directory', 'directory', URL_DIRECTORY, URL_DIRECTORY, ''],
    ['An agent card', 'cimd', SLOW_CARD, SLOW_CARD,
      'the agent card could not be read because '],
    ['The keys an agent card names', 'cimd', SLOW_CARD, SLOW_CARD_KEYS, '']
  ])('%s: an answer within the time limit is read, and one at it is not', async (_, type, url, slow, before) => {
    const LIMIT = 1000;
    let now = 5000;
    let taken = LIMIT - 1;
    const logs = [];
    const fetcher = new Fetcher({
      client: {
        get: async (request) => {
          if (request.url === slow) {
            // Stands in for a client that holds the thread, so no timer runs
            // before the answer.
            now += taken;
          }
          return directoryResponse({
            url: request.url,
            body: Buffer.from(request.url === SLOW_CARD
              ? JSON.stringify({ client_id: SLOW_CARD, jwks_uri: SLOW_CARD_KEYS })
              : DIRECTORY_JSON)
          });
        }
      },
      clock: () => 0,
      monotonicClock: () => now,
      maxResponseBytes: 262144,
      log: (level, message) => logs.push([level, message])
    });
    expect((await fetcher.fetch(url, type, now + LIMIT)).isSuccess).toBe(true);
    expect(logs).toEqual([]);
    taken = LIMIT;
    const reason = `${before}the fetch timed out`;
    expect(await fetcher.fetch(url, type, now + LIMIT))
      .toMatchObject({ isSuccess: false, failureReason: reason });
    expect(logs).toEqual([['warn', expect.stringContaining(
      `'${slow}' could not be read because ${reason}.`)]]);
  });

  test.each([[5000, 5000], [4999.000001, 5000], [1.5, 2], [1, 1], [0.25, 1]])(
    'a client with %d ms left is given a timeout of %d', async (left, timeout) => {
      const client = clientReturning(directoryResponse());
      const entry = await newFetcher(client).fetch(
        URL_DIRECTORY, 'directory', 1000 + left);
      expect(entry.isSuccess).toBe(true);
      expect(client.calls.map((call) => call.timeout)).toEqual([timeout]);
    });

  test('an answer after the time limit is not used, though the client had longer', async () => {
    const LEFT = 0.25;
    for (const [taken, isSuccess] of [[0.125, true], [LEFT, false], [0.5, false]]) {
      let now = 1000;
      const fetcher = new Fetcher({
        client: {
          get: async ({ timeout }) => {
            expect(timeout).toBe(1);
            now += taken;
            return directoryResponse();
          }
        },
        clock: () => 0,
        monotonicClock: () => now,
        maxResponseBytes: 262144
      });
      expect(await fetcher.fetch(URL_DIRECTORY, 'directory', now + LEFT))
        .toMatchObject({ isSuccess });
    }
  });

  test('the addresses warned of are forgotten after an hour', async () => {
    const HOUR = 60 * 60 * 1000;
    const START = 5000;
    let now = START;
    const levels = [];
    const fetcher = new Fetcher({
      client: clientRejecting(new Error('the network is down')),
      clock: () => 0,
      monotonicClock: () => now,
      maxResponseBytes: 262144,
      log: (level) => levels.push(level)
    });
    const levelOf = async (name) => {
      await fetcher.fetch(`https://${name}.example/keys`, 'directory', now + 1000);
      return levels.pop();
    };
    // The hour runs from the first of these, not the last.
    for (let i = 0; i < 1000; i++) {
      now = START + i;
      expect(await levelOf(`a${i}`)).toBe('warn');
    }
    now = START + HOUR - 1;
    expect(await levelOf('a0')).toBe('debug');
    expect(await levelOf('new')).toBe('debug');
    now = START + HOUR;
    expect(await levelOf('a0')).toBe('warn');
    expect(await levelOf('new')).toBe('warn');
    expect(await levelOf('a0')).toBe('debug');
    // The next hour runs from the first warning after the last one.
    now = START + 2 * HOUR - 1;
    expect(await levelOf('new')).toBe('debug');
    now = START + 2 * HOUR;
    expect(await levelOf('new')).toBe('warn');
  });

  test('the system clock set back does not move the hour of the addresses', async () => {
    const HOUR = 60 * 60 * 1000;
    let system = 1735689600000;
    let now = 5000;
    const levels = [];
    const fetcher = new Fetcher({
      client: clientRejecting(new Error('the network is down')),
      clock: () => system,
      monotonicClock: () => now,
      maxResponseBytes: 262144,
      log: (level) => levels.push(level)
    });
    const level = async () => {
      await fetcher.fetch('https://a.example/keys', 'directory', now + 1000);
      return levels.pop();
    };
    expect(await level()).toBe('warn');
    system -= 24 * HOUR;
    now += HOUR - 1;
    expect(await level()).toBe('debug');
    now += 1;
    expect(await level()).toBe('warn');
  });

  test('the hour is timed by a clock the system clock does not move', async () => {
    const HOUR = 60 * 60 * 1000;
    let steady = 5000;
    let system = 1735689600000;
    const spies = [
      jest.spyOn(performance, 'now').mockImplementation(() => steady),
      jest.spyOn(Date, 'now').mockImplementation(() => system)
    ];
    try {
      const levels = [];
      const fetcher = new Fetcher({
        client: clientRejecting(new Error('the network is down')),
        maxResponseBytes: 262144,
        log: (level) => levels.push(level)
      });
      const fetchOnce = () =>
        fetcher.fetch('https://a.example/keys', 'directory', steady + 1000);
      await fetchOnce();
      system -= 24 * HOUR;
      steady += HOUR - 1;
      await fetchOnce();
      steady += 1;
      await fetchOnce();
      expect(levels).toEqual(['warn', 'debug', 'warn']);
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  test.each(['directory', 'jwks_uri', 'cimd'])(
    'a %s address that may not be fetched is a debug message', async (type) => {
      const logs = await failuresOf([
        'https://10.0.0.1/keys', 'http://a.example/keys', 'https://user@a.example/keys'
      ], type);
      expect(levelsOf(logs)).toEqual(['debug', 'debug', 'debug']);
    });

  test.each(TYPES)(
    'a %s name with no address that may be fetched is a debug message', async (type) => {
      const client = createHttpsClient({
        resolve: (name, callback) => callback(null, [{ address: '10.0.0.1', family: 4 }])
      });
      const logs = await failuresOf([CARD_URL], type, client);
      expect(logs).toEqual([['debug', expect.stringContaining(
        'the address the host resolved to may not be fetched')]]);
    });

  test('an inline directory that cannot be read is a debug message', async () => {
    const logs = await fetchLogged(null,
      async (fetcher) => fetcher.readInline('data:...', Buffer.from('{}')));
    expect(logs).toEqual([['debug', expect.stringContaining(
      "'data:' could not be read because the directory could not be read")]]);
  });

  test('an agent card naming an address that may not be fetched is a debug message', async () => {
    const card = { client_id: CARD_URL, client_name: 'Bot', jwks_uri: 'https://10.0.0.1/keys' };
    const logs = await fetchLogged(
      { status: 200, url: CARD_URL, headers: [], body: JSON.stringify(card) },
      (fetcher) => fetcher.fetch(CARD_URL, 'cimd', 9999));
    expect(logs).toEqual([['debug', expect.stringContaining(
      'the agent card names an address that may not be fetched')]]);
  });

  test('an address and a reason are logged on one line, and cut', async () => {
    const [[, message]] = await failuresOf(
      ['https://a.example/' + 'k'.repeat(300)], 'directory');
    expect(message).toContain(
      `'https://a.example/${'k'.repeat(182)}...' could not be read because ` +
      'line one\\x0aline\\\\two.');
  });

  test('a card for a request is logged once, with why it could not be read', async () => {
    const logs = await failuresOf([CARD_URL], 'cimd');
    expect(logs).toEqual([['warn', expect.stringContaining(
      `key directory at '${CARD_URL}' could not be read because the agent card ` +
      'could not be read because line one')]]);
  });

  test('key times in milliseconds are a debug message', async () => {
    const inMilliseconds = DIRECTORY_JSON.replace('"kid":"k"', '"kid":"k","nbf":1700000000000');
    const logs = await fetchLogged(
      directoryResponse({ body: Buffer.from(inMilliseconds) }),
      (fetcher) => fetcher.fetch(URL_DIRECTORY, 'directory', 9999));
    expect(logs).toEqual([['debug', expect.stringContaining('milliseconds')]]);
  });

  test('a directory read with nothing amiss writes nothing', async () => {
    expect(await fetchLogged(directoryResponse(),
      (fetcher) => fetcher.fetch(URL_DIRECTORY, 'directory', 9999))).toEqual([]);
  });
});

describe('What a fetch sends and reads', () => {
  test('the User-Agent names the package and its version', async () => {
    const sent = [];
    const fetcher = new Fetcher({
      client: { get: async (request) => { sent.push(request); return directoryResponse(); } },
      clock: () => 1000,
      monotonicClock: () => 1000,
      maxResponseBytes: 262144
    });
    await fetcher.fetch(URL_DIRECTORY, 'directory', 9999);
    expect(sent[0].userAgent).toBe('fiftyone.pipeline.agentsignature/' +
      require('../package.json').version);
  });

  test.each([
    ['max-age=', null], ['max-age=""', null], ['max-age=1e3', null],
    ['max-age=-1', null], ['max-age=0', 0], ['max-age="60"', 60000]
  ])('Cache-Control %s reads as %s', async (value, expected) => {
    const response = directoryResponse();
    response.headers = [
      ...[response.headers].flat().filter(([name]) =>
        name.toLowerCase() !== 'cache-control'),
      ['Cache-Control', value]
    ];
    const entry = await new Fetcher({
      client: clientReturning(response), clock: () => 1000, monotonicClock: () => 1000, maxResponseBytes: 262144
    }).fetch(URL_DIRECTORY, 'directory', 9999);
    expect(entry.isSuccess).toBe(true);
    expect(entry.maxAge).toBe(expected);
  });
});
