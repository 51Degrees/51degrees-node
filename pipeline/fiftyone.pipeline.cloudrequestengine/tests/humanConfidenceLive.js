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

// What the live Human Confidence tests share. They call the staging cloud
// service, because the production cloud does not serve
// HumanConfidenceSource yet. They share the names they read, the staging
// API base, a visitor's request, a response to write to, and an HTTP
// client for the example's Cloud Request Engine that keeps the cloud's
// answer to each JSON call, for a test that has to see the answer as the
// cloud sent it. The example names the two properties itself, so the
// answer carries both whatever the key's own list of properties holds.
//
// Only CI sets the staging names, in the Cloud Human Confidence workflow,
// so the integration-test script leaves out these tests, whose files end
// .staging.integration.test.js.

const RequestClient = require('../requestClient');

// These tests check what the service answers, not how fast, so each request
// gets longer than the engine's 2 second default, which stays as it is for
// customers. On 26 December 2026 the slowest of 60 answers from the staging
// cloud took 0.64 seconds, on the runner the workflow uses.
require('./liveCloud').raiseDefault(__dirname);

// The CI-only name of the staging cloud's API base, ending /api/v4/.
const ENDPOINT_NAME = 'CLOUD_STAGING_ENDPOINT';

// The CI-only name of a Bespoke resource key the staging cloud resolves.
const BESPOKE_KEY_NAME = 'RESOURCE_KEY_BESPOKE_STAGING';

const visitor = {
  headers: {
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
      'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 ' +
      'Safari/537.36'
  },
  socket: {}
};

/**
 * The staging cloud's API base, ending in one slash. There is no default,
 * so a test never calls another cloud service by mistake.
 *
 * @returns {string} the API base
 * @throws {Error} when the name is not set
 */
function stagingApi () {
  const endpoint = (process.env[ENDPOINT_NAME] || '').trim();
  if (!endpoint) {
    throw new Error('This test calls the staging cloud service, because ' +
      'the production cloud does not serve HumanConfidenceSource yet, and ' +
      `there is nothing to fall back on. ${ENDPOINT_NAME} is not set. Set ` +
      'it to the staging cloud\'s API base, ending /api/v4/.');
  }
  return endpoint.replace(/\/+$/, '') + '/';
}

/**
 * The message a staging test fails with when no resource key is set.
 *
 * @param {string} name the environment variable name
 * @param {string} product the product the key has to carry
 * @param {string} asksFor what the test asks the cloud service for
 * @returns {string} the message
 */
function noKeyMessage (name, product, asksFor) {
  return 'This test calls the staging cloud service, so it needs a ' +
    'resource key the staging cloud resolves, and there is nothing to ' +
    `fall back on. ${name} is not set. The key has to carry the ` +
    `${product} product, because the test asks the service for ` +
    `${asksFor}. To see the products a key carries, open ` +
    `accessibleproperties?resource=<key> under ${ENDPOINT_NAME}.`;
}

/**
 * A response for a route to write to, keeping the status and the body.
 *
 * @returns {object} the response
 */
function fakeResponse () {
  return {
    status: null,
    body: '',
    writeHead (status) { this.status = status; },
    end (body) { this.body = body === undefined ? '' : String(body); }
  };
}

/**
 * An HTTP client for the Cloud Request Engine that keeps the body of each
 * answer to a JSON call, so a test can read the cloud's answer as well as
 * the route's.
 *
 * @returns {{requestClient: RequestClient, bodies: string[]}} the client,
 * and the bodies it has kept
 */
function keepingAnswers () {
  const bodies = [];
  const requestClient = new RequestClient();
  const post = requestClient.post.bind(requestClient);
  requestClient.post = async (url, data, origin) => {
    const body = await post(url, data, origin);
    if (String(url).endsWith('.json')) {
      bodies.push(body);
    }
    return body;
  };
  return { requestClient, bodies };
}

module.exports = {
  BESPOKE_KEY_NAME,
  stagingApi,
  noKeyMessage,
  visitor,
  fakeResponse,
  keepingAnswers
};
