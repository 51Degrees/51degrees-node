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

// The time limits of the tests that call the live cloud service. They check
// what the service answers, not how fast, so each request gets longer than
// the Cloud Request Engine's 2 second default. That default is the one
// customers get, and it's raised only in the process that runs the test.
//
// Used by the live tests of the Cloud Request Engine, device-detection,
// ip-intelligence, location, and the Human Confidence example.

const path = require('path');

// On 26 December 2026 the slowest of 17,880 answers, 1,490 on each entry of
// ci/options.json, took 1.73 seconds. All but 0.02 of that went on connecting,
// from macOS. Each file ran alone, where a nightly build runs one after another
// in the same process. The limit is more than eight times the slowest.
const SECONDS = 15;

/**
 * Raises the default time limit of the Cloud Request Engine in this process.
 *
 * @param {string} folder the folder whose code loads the engine
 */
const raiseDefault = (folder) => {
  const engine = require.resolve('fiftyone.pipeline.cloudrequestengine',
    { paths: [folder] });
  require(path.join(path.dirname(engine), 'sharedValues'))
    .timeoutSecondsDefault = SECONDS;
};

module.exports = {
  SECONDS,
  raiseDefault,

  /**
   * Sets the time limits of a test file. Call it before the tests.
   *
   * @param {string} folder the folder of the test file
   * @param {number} waits the most time limits one test can wait for in turn.
   * A new engine waits for one, as its two discovery requests go together,
   * each further ready() after a failure for one more, and each call for one
   * more. Jest's limit is set above them all, with time to spare for the rest
   * of the test, or it would stop a slow request before the engine does.
   */
  limitLiveRequests: (folder, waits) => {
    raiseDefault(folder);
    jest.setTimeout((waits * SECONDS + 15) * 1000);
  },

  /**
   * Adds the time limit to the environment of an example that a test starts
   * as a process of its own.
   *
   * @param {object} env the environment, which is changed
   * @returns {object} the same environment
   */
  limitChild: (env) => {
    const file = path.join(__dirname, 'liveCloudChild.js')
      .replace(/\\/g, '/');
    env.NODE_OPTIONS = `${env.NODE_OPTIONS || ''} --require "${file}"`.trim();
    return env;
  }
};
