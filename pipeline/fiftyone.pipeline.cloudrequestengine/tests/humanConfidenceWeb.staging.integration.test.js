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

// The Human Confidence web example's read on the server, run against the
// staging cloud service with a Bespoke resource key the staging cloud
// resolves, no License Key, and text that is no sealed result. A call with
// the Resource Key alone gets HumanConfidence as a sealed result, whatever
// the source, so the cloud's own answer has to hold one. The example redeems
// nothing and counts it as Medium. The
// production cloud does not serve HumanConfidenceSource yet, so the test
// reads the service from CLOUD_STAGING_ENDPOINT and the key from
// RESOURCE_KEY_BESPOKE_STAGING. It fails rather than skips when either is
// not set, because a cloud test that passes without calling the cloud has
// proved nothing. The key is never printed.

const {
  demoRoutes, LOG_PREFIX
} = require('../examples/human-confidence-web/server');
const keys = require('./liveCloudKeys');
const live = require('./humanConfidenceLive');
const { limitLiveRequests } = require('./liveCloud');

const resource = keys.findKey(live.BESPOKE_KEY_NAME);

// Every value the level has. A HumanConfidence that is none of them is a
// sealed result.
const LEVELS = ['High', 'Medium', 'Low', 'Unknown'];

describe('Human Confidence example against the staging cloud service', () => {
  limitLiveRequests(__dirname, 2);

  test('a call with the Resource Key alone gets a sealed result',
    async () => {
      const api = live.stagingApi();
      if (!resource) {
        throw new Error(live.noKeyMessage(live.BESPOKE_KEY_NAME,
          'Bespoke', 'HumanConfidence and HumanConfidenceSource'));
      }
      const cloud = live.keepingAnswers();
      const response = live.fakeResponse();
      const logged = [];
      await demoRoutes({
        resource,
        license: '',
        api,
        requestClient: cloud.requestClient,
        log: (line) => logged.push(line)
      }).humanConfidence(live.visitor, 'notASealedResult', 'notAPage',
        response);

      // The page gets no body, and what the server read is in its log.
      expect(response.status).toBe(204);
      expect(response.body).toBe('');
      expect(logged).toHaveLength(1);
      const answer = JSON.parse(logged[0].slice(LOG_PREFIX.length));
      expect(answer.error).toBeUndefined();
      // Nothing was redeemed, so the server counts it as Medium.
      expect(answer.humanConfidence).toBe('Medium');

      expect(cloud.bodies).toHaveLength(1);
      const sealed = JSON.parse(cloud.bodies[0]).derived.humanconfidence;
      expect(sealed).toEqual(expect.stringMatching(/\S/));
      expect(LEVELS).not.toContain(sealed);
    });
});
