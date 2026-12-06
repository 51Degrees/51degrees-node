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

const path = require('path');

const example = require(path.join(__dirname, '/configurator.js'));

const shared = require(path.join(__dirname, '../../../../fiftyone.devicedetection.shared'));
const tc = shared.testConstants;
const keyUtils = shared.keyUtils;
const ExampleOutput = shared.exampleOutput.ExampleOutput;

// The note the example prints when the Resource Key in use does not
// include HardwareVendor.
const PAID_KEY_NOTE = 'The Resource Key in use does not include ' +
  'HardwareVendor, which needs a paid Resource Key. If yours is paid, add ' +
  'it on the configuration page. If it is free, contact us about a paid ' +
  'one at https://51degrees.com/contact-us' +
  '?utm_source=code&utm_medium=example&utm_campaign=51degrees-node' +
  '&utm_content=fiftyone.devicedetection.cloud-examples-cloud-' +
  'configurator-console-configurator.js&utm_term=paid-properties';

describe('Examples', () => {
  test('cloud configurator', async () => {
    const resourceKey = keyUtils.getResourceKey(
      tc.envVars.resourceKeyBespokeEnvVar);

    if (!resourceKey) {
      // The message names the variable that was wanted, so whoever reads
      // the run knows what to set.
      throw new Error(keyUtils.missingResourceKeyMessage(
        tc.envVars.resourceKeyBespokeEnvVar));
    }

    const output = new ExampleOutput();

    await example.run(resourceKey, output);

    // The example prints one line, which either carries the value or says
    // why the resource key does not include it.
    expect(output.text()).toContain('device.ismobile: ');
    expect(output.faults()).toEqual([]);
    expect(output.text().trim()).not.toBe('device.ismobile:');

    // HardwareVendor needs a paid Resource Key. When the key in use does
    // not include it, the example says so with the link to contact us.
    expect(output.lines()
      .find((line) => line.startsWith('device.hardwarevendor: ')))
      .toBeDefined();
    const notes = output.lines()
      .filter((line) => line.startsWith('The Resource Key in use'));
    expect(notes.filter((line) => line !== PAID_KEY_NOTE)).toEqual([]);
  });
});
