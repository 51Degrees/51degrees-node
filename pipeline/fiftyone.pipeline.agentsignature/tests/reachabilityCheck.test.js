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

const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');

// A directory the reachability client answers with, under the directory media
// type, so a fetch of it succeeds.
const DIRECTORY =
  '{"keys":[{"kty":"OKP","crv":"Ed25519","kid":"test-key-ed25519",' +
  '"x":"JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs"}]}';
const DIRECTORY_MEDIA_TYPE =
  'application/http-message-signatures-directory+json';
const CHECK_URL =
  'https://agent.example/.well-known/http-message-signatures-directory';

// A client that answers the reachability address with a good directory.
const reachableClient = () => ({
  get: async (request) => ({
    status: 200,
    url: request.url,
    headers: [['Content-Type', DIRECTORY_MEDIA_TYPE]],
    body: Buffer.from(DIRECTORY)
  })
});

// A client whose every request fails, as a deployment with no outbound access.
const unreachableClient = () => ({
  get: async () => {
    throw new Error('the network is unreachable');
  }
});

// Build a one-element pipeline and collect the messages it logs by level.
const buildWithLog = (element) => {
  const logs = { info: [], error: [], warn: [] };
  const pipeline = new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    suppressProcessExceptions: true
  }).add(element).build();
  pipeline.on('info', (message) => logs.info.push(message));
  pipeline.on('error', (message) => logs.error.push(message));
  pipeline.on('warn', (message) => logs.warn.push(message));
  return { pipeline, logs };
};

describe('Agent signature reachability check', () => {
  test('a reachable key directory is reported good at start up', async () => {
    const element = new AgentSignatureElement({
      reachabilityCheckUrl: CHECK_URL,
      httpClient: reachableClient()
    });
    const { logs } = buildWithLog(element);
    await element.reachabilityCheckDone;
    expect(logs.error).toEqual([]);
    expect(logs.info.some((message) =>
      message.includes(CHECK_URL) &&
      message.includes('fetch the keys'))).toBe(true);
  });

  test('an unreachable key directory is reported bad at start up', async () => {
    const element = new AgentSignatureElement({
      reachabilityCheckUrl: CHECK_URL,
      httpClient: unreachableClient(),
      fetchTimeout: 50
    });
    const { logs } = buildWithLog(element);
    await element.reachabilityCheckDone;
    expect(logs.info).toEqual([]);
    expect(logs.error.some((message) =>
      message.includes(CHECK_URL) &&
      message.includes('could NOT reach'))).toBe(true);
  });

  test('a check ends where the log listener throws', async () => {
    const element = new AgentSignatureElement({
      reachabilityCheckUrl: CHECK_URL,
      httpClient: unreachableClient()
    });
    const { pipeline } = buildWithLog(element);
    pipeline.on('error', () => { throw new Error('the listener failed'); });
    await expect(element.reachabilityCheckDone).resolves.toBeUndefined();
  });

  test('a client that never answers is reported bad at the fetch timeout',
    async () => {
      const element = new AgentSignatureElement({
        reachabilityCheckUrl: CHECK_URL,
        httpClient: { get: () => new Promise(() => {}) },
        fetchTimeout: 40
      });
      const { logs } = buildWithLog(element);
      let timer;
      await Promise.race([element.reachabilityCheckDone,
        new Promise((resolve) => { timer = setTimeout(resolve, 2000); })]);
      clearTimeout(timer);
      expect(logs.error).toEqual([expect.stringMatching(/timed out/)]);
      expect(logs.error[0]).toContain(CHECK_URL);
    });

  test('a client that answers at the time limit is reported bad', async () => {
    let now = 5000;
    const element = new AgentSignatureElement({
      reachabilityCheckUrl: CHECK_URL,
      httpClient: {
        // Holds the thread, so no timer runs before the answer.
        get: async (request) => {
          now += 1000;
          return reachableClient().get(request);
        }
      },
      monotonicClock: () => now,
      fetchTimeout: 1000
    });
    const { logs } = buildWithLog(element);
    await element.reachabilityCheckDone;
    expect(logs.info).toEqual([]);
    expect(logs.error).toEqual([expect.stringMatching(/the fetch timed out/)]);
  });

  test.each([-3000, 3000])(
    'a check has the same time limit where the system clock moves by %i', async (step) => {
      const LIMIT = 1000;
      for (const [taken, level] of [[LIMIT - 1, 'info'], [LIMIT, 'error']]) {
        let now = 5000;
        let system = 1735689600000;
        const element = new AgentSignatureElement({
          reachabilityCheckUrl: CHECK_URL,
          httpClient: {
            get: async (request) => {
              now += taken;
              system += step;
              return reachableClient().get(request);
            }
          },
          clock: () => system,
          monotonicClock: () => now,
          fetchTimeout: LIMIT
        });
        const { logs } = buildWithLog(element);
        await element.reachabilityCheckDone;
        expect({ info: logs.info.length, error: logs.error.length })
          .toEqual({ info: 0, error: 0, [level]: 1 });
      }
    });

  test('an answer with no status is reported bad', async () => {
    const element = new AgentSignatureElement({
      reachabilityCheckUrl: CHECK_URL,
      httpClient: { get: async () => ({ status: null }) }
    });
    const { logs } = buildWithLog(element);
    await element.reachabilityCheckDone;
    expect(logs.info).toEqual([]);
    expect(logs.error).toEqual([
      expect.stringMatching(/the fetch did not complete/)]);
  });

  test('a failed check leaves the warning for its address to a request', async () => {
    const element = new AgentSignatureElement({
      reachabilityCheckUrl: CHECK_URL,
      httpClient: unreachableClient(),
      clock: () => 1735689601000
    });
    const { pipeline, logs } = buildWithLog(element);
    await element.reachabilityCheckDone;
    expect(logs.error).toHaveLength(1);
    expect(logs.warn).toEqual([]);
    const flowData = pipeline.createFlowData();
    for (const [key, value] of Object.entries({
      'header.host': 'example.com',
      'header.protocol': 'https',
      'header.signature-agent': 'agent1="https://agent.example"',
      'header.signature-input':
        'sig1=("@authority" "signature-agent";key="agent1");created=1735689600;' +
        'expires=4889289600;keyid="k1";tag="web-bot-auth"',
      'header.signature': 'sig1=:AAAA:'
    })) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();
    expect(flowData.get('agent-signature').get('agentsignaturereason').value)
      .toBe('DirectoryUnavailable');
    expect(logs.warn).toEqual([expect.stringContaining(`'${CHECK_URL}'`)]);
  });

  test('with no address configured nothing is fetched and nothing is logged',
    async () => {
      const element = new AgentSignatureElement({
        httpClient: reachableClient()
      });
      const { logs } = buildWithLog(element);
      await element.reachabilityCheckDone;
      expect(logs.info).toEqual([]);
      expect(logs.error).toEqual([]);
    });

  test('the check does not stop the element reporting on a request',
    async () => {
      const element = new AgentSignatureElement({
        reachabilityCheckUrl: CHECK_URL,
        httpClient: unreachableClient(),
        fetchTimeout: 50
      });
      const { pipeline } = buildWithLog(element);
      const flowData = pipeline.createFlowData();
      await flowData.process();
      expect(Object.keys(flowData.errors)).toEqual([]);
      expect(flowData.get('agent-signature').get('agentsignature').value)
        .toBe('Absent');
      await element.reachabilityCheckDone;
    });
});
