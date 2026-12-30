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
const http2 = require('http2');
const core = require('fiftyone.pipeline.core');
const AgentSignatureElement = require('../agentSignatureElement');
const { parseDirectory } = require('../keyDirectory');
const { succeeded } = require('../fetcher');

const SIGNED_HOST = 'example.com';
const PATH = '/articles/rust';
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const DIRECTORY = JSON.stringify({
  keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }]
});

// The headers of a request signed for http://example.com/articles/rust.
const signedHeaders = () => {
  const params = '("@authority" "@target-uri" "signature-agent";key="agent1");' +
    'created=1735689600;expires=4889289600;keyid="k1";tag="web-bot-auth"';
  const base = [
    `"@authority": ${SIGNED_HOST}`,
    `"@target-uri": http://${SIGNED_HOST}${PATH}`,
    '"signature-agent";key="agent1": "https://agent.example"',
    `"@signature-params": ${params}`
  ].join('\n');
  return {
    'signature-agent': 'agent1="https://agent.example"',
    'signature-input': `sig1=${params}`,
    signature: `sig1=:${crypto.sign(null, Buffer.from(base), privateKey).toString('base64')}:`
  };
};

describe('Agent signature element over HTTP/2', () => {
  let server;
  let client;
  // The names of the host that reached the server, and what the request gave.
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
    server = http2.createServer(async (request, response) => {
      const flowData = pipeline.createFlowData();
      flowData.evidence.addFromRequest(request);
      await flowData.process();
      received = {
        authority: request.headers[':authority'],
        host: request.headers.host,
        given: flowData.evidence.get('header.host'),
        reason: flowData.get('agent-signature').get('agentsignaturereason').value
      };
      response.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    client = http2.connect(`http://127.0.0.1:${server.address().port}`);
  });

  afterAll(async () => {
    await new Promise((resolve) => client.close(resolve));
    await new Promise((resolve) => server.close(resolve));
  });

  const send = (headers) => new Promise((resolve, reject) => {
    const request = client.request({ ':path': PATH, ...signedHeaders(), ...headers });
    request.on('error', reject);
    request.on('end', () => resolve(received));
    request.resume();
    request.end();
  });

  // RFC 9113 section 8.3.1 has :authority name the host. A request that was
  // HTTP/1.1 first can have only a Host header.
  test.each([
    ['only :authority', SIGNED_HOST, undefined, SIGNED_HOST, 'Verified'],
    ['both', SIGNED_HOST, SIGNED_HOST, SIGNED_HOST, 'Verified'],
    ['a port in :authority', `${SIGNED_HOST}:80`, undefined, `${SIGNED_HOST}:80`, 'Verified'],
    ['a port in :authority that was not signed', `${SIGNED_HOST}:81`, undefined,
      `${SIGNED_HOST}:81`, 'SignatureMismatch'],
    ['only Host', undefined, SIGNED_HOST, SIGNED_HOST, 'Verified'],
    ['an empty port', `${SIGNED_HOST}:`, undefined, `${SIGNED_HOST}:`, 'Verified']
  ])('a signed request with %s', async (name, authority, host, given, reason) => {
    expect(await send({
      ...(authority === undefined ? {} : { ':authority': authority }),
      ...(host === undefined ? {} : { host })
    })).toEqual({ authority, host, given, reason });
  });
});
