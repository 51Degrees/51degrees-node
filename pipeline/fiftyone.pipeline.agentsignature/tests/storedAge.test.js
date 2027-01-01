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
const AgentSignatureElement = require('../agentSignatureElement');

const SECOND = 1000;
const HOUR = 60 * 60 * SECOND;
const LIFETIME = 24 * HOUR;
const NEGATIVE_LIFETIME = 5 * 60 * SECOND;
const START = 1735689600000;

const KEYS = '{"keys":[{"kty":"OKP","crv":"Ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}';
const DIRECTORY = {
  value: 'https://agent.example',
  agentType: 'directory',
  keyUrl: 'https://agent.example/.well-known/http-message-signatures-directory',
  inlineDirectory: null
};
const CARD = {
  value: 'https://card.example/card',
  agentType: 'cimd',
  keyUrl: 'https://card.example/card',
  inlineDirectory: null
};
// A card that names the address of its keys, where CARD holds its own.
const POINTING_CARD = {
  ...CARD, value: 'https://card.example/other', keyUrl: 'https://card.example/other'
};
const KEYS_URL = 'https://keys.example/jwks';
const KINDS = [
  ['a directory', DIRECTORY],
  ['an agent card with its own keys', CARD],
  ['an agent card that names a directory', POINTING_CARD]
];

// An element whose system clock is `time.system` and whose monotonic clock is
// `time.steady`, over a client that counts the fetches it gets, a card and the
// directory it names being one. Requests fail
// while `answer.down` is true, and a directory carries `answer.headers`.
const elementWith = (clocks) => {
  const time = { system: START, steady: 5000 };
  const answer = { down: false, headers: [], fetches: 0 };
  const element = new AgentSignatureElement({
    httpClient: {
      get: async ({ url }) => {
        if (url !== KEYS_URL) {
          answer.fetches++;
        }
        if (answer.down) {
          throw new Error('the network is unreachable');
        }
        return url === CARD.keyUrl || url === POINTING_CARD.keyUrl
          ? {
              status: 200,
              url,
              headers: [['Content-Type', 'application/json']],
              body: JSON.stringify({
                client_id: url,
                client_name: 'Bot',
                ...(url === CARD.keyUrl
                  ? { jwks: JSON.parse(KEYS) }
                  : { jwks_uri: KEYS_URL })
              })
            }
          : {
              status: 200,
              url,
              headers: [['Content-Type',
                'application/http-message-signatures-directory+json'],
              ...answer.headers],
              body: KEYS
            };
      }
    },
    ...clocks(time)
  });
  // Looks up the agent, and lets a refresh that this starts finish.
  const lookUp = async (agent) => {
    const { resolved } = await element.cache.lookup(agent);
    await new Promise((resolve) => setImmediate(resolve));
    return resolved;
  };
  return { time, answer, lookUp };
};
const given = () => elementWith((time) => ({
  clock: () => time.system, monotonicClock: () => time.steady
}));

describe('How long a result is kept, by a clock the system time does not move', () => {
  test.each(KINDS)(
    'a failed fetch of %s is made again on time with the system time set back',
    async (_, agent) => {
      const { time, answer, lookUp } = given();
      answer.down = true;
      expect((await lookUp(agent)).isSuccess).toBe(false);
      answer.down = false;
      time.system -= HOUR;

      time.steady += NEGATIVE_LIFETIME - 1;
      expect((await lookUp(agent)).isSuccess).toBe(false);
      expect(answer.fetches).toBe(1);

      time.steady += 1;
      expect((await lookUp(agent)).isSuccess).toBe(true);
      expect(answer.fetches).toBe(2);
    });

  test.each(KINDS)(
    '%s is used with no second fetch with the system time set forward',
    async (_, agent) => {
      const { time, answer, lookUp } = given();
      const first = await lookUp(agent);
      expect(first.isSuccess).toBe(true);
      time.system += 3 * LIFETIME;

      time.steady += LIFETIME - 1;
      expect(await lookUp(agent)).toBe(first);
      expect(answer.fetches).toBe(1);

      time.steady += 1;
      expect(await lookUp(agent)).toBe(first);
      expect(answer.fetches).toBe(2);
    });

  test('max-age is counted from the fetch', async () => {
    const { time, answer, lookUp } = given();
    answer.headers = [['Cache-Control', 'max-age=60']];
    await lookUp(DIRECTORY);
    time.system += HOUR;

    time.steady += 60 * SECOND - 1;
    await lookUp(DIRECTORY);
    expect(answer.fetches).toBe(1);

    time.steady += 1;
    await lookUp(DIRECTORY);
    expect(answer.fetches).toBe(2);
  });

  test.each([[3 * LIFETIME], [-3 * LIFETIME]])(
    'keys answer for two lifetimes with the system time moved by %i', async (step) => {
      const { time, answer, lookUp } = given();
      const first = await lookUp(DIRECTORY);
      answer.down = true;
      time.system += step;

      time.steady += 2 * LIFETIME - 1;
      expect(await lookUp(DIRECTORY)).toBe(first);

      time.steady += 1;
      expect((await lookUp(DIRECTORY)).isSuccess).toBe(false);
    });

  test('a directory the request carries is dated by it', async () => {
    const { time, lookUp } = given();
    const carried = await lookUp({
      ...DIRECTORY, value: 'data:', inlineDirectory: Buffer.from(KEYS)
    });
    expect(carried.isSuccess).toBe(true);
    expect(carried.fetchedAt).toBe(time.steady);
  });

  test('is by the monotonic clock where none is given', async () => {
    const { time, answer, lookUp } = elementWith(() => ({}));
    const clocks = [
      jest.spyOn(performance, 'now').mockImplementation(() => time.steady),
      jest.spyOn(Date, 'now').mockImplementation(() => time.system)
    ];
    try {
      await lookUp(DIRECTORY);
      time.system += 3 * LIFETIME;
      await lookUp(DIRECTORY);
      expect(answer.fetches).toBe(1);

      time.steady += LIFETIME;
      await lookUp(DIRECTORY);
      expect(answer.fetches).toBe(2);
    } finally {
      clocks.forEach((clock) => clock.mockRestore());
    }
  });
});
