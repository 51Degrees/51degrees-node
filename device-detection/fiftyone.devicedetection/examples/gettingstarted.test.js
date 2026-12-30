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

// Runs the getting started example in its own process, from its own
// folder, as a person runs it. With a resource key it must give whether each User-Agent is a mobile,
// and with none it must say how to create a key.

const childProcess = require('child_process');
const { limitChild } =
  require('../../../pipeline/fiftyone.pipeline.cloudrequestengine/tests/liveCloud');

const TIMEOUT_MS = 60000;
// The name the example reads its resource key from, and the name the test
// takes the key to run it with from.
const EXAMPLE_KEY_NAME = '_51DEGREES_RESOURCE_KEY';
const TEST_KEY_NAME = '_51DEGREES_RESOURCE_KEY_BESPOKE';

// The links to contact us for a paid Resource Key that the example prints,
// with no resource key and when hardwarevendor has no value.
const CONTACT_US = 'https://51degrees.com/contact-us?utm_source=code' +
  '&utm_medium=example&utm_campaign=51degrees-node' +
  '&utm_content=fiftyone.devicedetection-examples-gettingstarted.js';
const PAID_RESOURCE_KEY_LINK = `${CONTACT_US}&utm_term=paid-resource-key`;
// The link to the configuration page, where a new Resource Key is created.
const CONFIGURE_LINK = 'https://51degrees.com/configure/?utm_source=code' +
  '&utm_medium=example&utm_campaign=51degrees-node' +
  '&utm_content=fiftyone.devicedetection-examples-gettingstarted.js' +
  '&utm_term=paid-resource-key';
// The note the example prints when the Resource Key in use does not include
// HardwareVendor. A Resource Key's properties cannot be changed after it is
// created, so the note says to create a new Resource Key, not to change the
// one in use.
const PAID_KEY_NOTE = 'Some of these properties need a paid Resource Key. A ' +
  'Resource Key\'s properties are chosen when it is created and cannot be ' +
  'changed, so create a new Resource Key that includes them at ' +
  `${CONFIGURE_LINK}\n` +
  'A paid Resource Key needs a paid License Key. If you do not have one, ' +
  `contact us at ${CONTACT_US}&utm_term=paid-properties`;

// The line the example writes after the first line that starts with the
// text given.
const answerTo = (output, question) => {
  const lines = output.split('\n').map((line) => line.trim());
  const index = lines.findIndex((line) => line.startsWith(question));
  return index === -1 ? undefined : lines[index + 1];
};

describe('Examples', () => {
  test('cloud getting started', () => {
    const env = limitChild(Object.assign({}, process.env));
    delete env.JEST_WORKER_ID;
    const key = process.env[TEST_KEY_NAME];
    delete env[EXAMPLE_KEY_NAME];
    if (key) {
      env[EXAMPLE_KEY_NAME] = key;
    }
    const result = childProcess.spawnSync(
      process.execPath, ['gettingStarted.js'], {
        cwd: __dirname,
        env,
        encoding: 'utf8',
        timeout: TIMEOUT_MS
      });

    // What the example wrote to its error output is shown when it failed.
    expect({
      status: result.status,
      stderr: result.status === 0 ? '' : result.stderr
    }).toEqual({ status: 0, stderr: '' });
    if (key) {
      expect(answerTo(result.stdout,
        "Is user agent 'Mozilla/5.0 (iPhone")).toBe('true');
      expect(answerTo(result.stdout,
        "Is user agent 'Mozilla/5.0 (Windows NT")).toBe('false');
      // HardwareVendor needs a paid Resource Key. Each User-Agent gets its
      // value or the reason for none, and when the key in use does not
      // include it the example prints the paid key note once, which says to
      // create a new Resource Key and where to contact us.
      const lines = result.stdout.split('\n').map((line) => line.trim());
      expect(lines.filter((line) => line === 'Hardware vendor:').length)
        .toBe(2);
      expect(result.stdout.split(PAID_KEY_NOTE).length - 1)
        .toBeLessThanOrEqual(1);
      expect(result.stdout).not.toContain('If yours is paid');
    } else {
      expect(result.stdout).toContain('You need to create a resource key');
      expect(result.stdout).toContain(PAID_RESOURCE_KEY_LINK);
    }
  }, TIMEOUT_MS);
});
