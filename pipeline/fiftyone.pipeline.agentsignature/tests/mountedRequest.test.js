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

const crypto = require('crypto');
const http = require('http');
const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const { parseDirectory } = require('../keyDirectory');
const { succeeded } = require('../fetcher');

const HOST = 'example.com';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const DIRECTORY = JSON.stringify({
  keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }]
});

// The headers of a request signed for a path, without a query, on
// http://example.com.
const signedHeaders = (path) => {
  const params =
    '("@authority" "@path" "@target-uri" "signature-agent";key="agent1");' +
    'created=1735689600;expires=4889289600;keyid="k1";tag="web-bot-auth"';
  const base = [
    `"@authority": ${HOST}`,
    `"@path": ${path}`,
    `"@target-uri": http://${HOST}${path}`,
    '"signature-agent";key="agent1": "https://agent.example"',
    `"@signature-params": ${params}`
  ].join('\n');
  return {
    host: HOST,
    'signature-agent': 'agent1="https://agent.example"',
    'signature-input': `sig1=${params}`,
    signature: `sig1=:${crypto.sign(null, Buffer.from(base), privateKey).toString('base64')}:`
  };
};

// Hands a request to a handler as Express does where it is mounted at a path,
// with that path taken off request.url and the target sent in
// request.originalUrl.
const mount = (path, handler) => (request, response) => {
  request.originalUrl = request.originalUrl || request.url;
  request.url = request.url.substring(path.length) || '/';
  return handler(request, response);
};

describe('Agent signature element in a router mounted at a path', () => {
  let server;
  let received;

  beforeAll(async () => {
    const pipeline = new core.PipelineBuilder({
      addJavaScriptBuilder: false,
      suppressProcessExceptions: true
    }).add(new AgentSignatureElement({
      cache: {
        lookup: async () => ({ resolved: succeeded(parseDirectory(DIRECTORY), 0, null) })
      },
      clock: () => 1735689600000 + 1000
    })).build();
    const check = async (request, response) => {
      const flowData = pipeline.createFlowData();
      flowData.evidence.addFromRequest(request);
      await flowData.process();
      received = {
        url: request.url,
        reason: flowData.get('agent-signature').get('agentsignaturereason').value
      };
      response.end();
    };
    const mounted = mount('/app', check);
    const nested = mount('/outer', mount('/inner', check));
    server = http.createServer((request, response) =>
      (request.url.startsWith('/app')
        ? mounted
        : request.url.startsWith('/outer') ? nested : check)(request, response));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const send = (path, signed) => new Promise((resolve, reject) => {
    http.get({
      host: '127.0.0.1',
      port: server.address().port,
      path,
      headers: signedHeaders(signed),
      agent: false
    }, (response) => {
      response.on('end', () => resolve(received));
      response.resume();
    }).on('error', reject);
  });

  test.each([
    ['a router', '/app/articles/rust', '/articles/rust'],
    ['the root of a router', '/app', '/'],
    ['a router in a router', '/outer/inner/rust', '/rust'],
    ['no router', '/articles/rust', '/articles/rust']
  ])('checks the path that was sent, with %s', async (name, path, url) => {
    expect(await send(path, path)).toEqual({ url, reason: 'Verified' });
  });

  test('does not check the path without the one the router is mounted at',
    async () => {
      expect(await send('/app/articles/rust', '/articles/rust'))
        .toEqual({ url: '/articles/rust', reason: 'SignatureMismatch' });
    });
});
