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

const path = require('path');
const needs = require(path.join(__dirname, '../../../../../pipeline/fiftyone.pipeline.engines/tests/needs'));
const require51 = (requestedPackage) => {
  try {
    return require(path.join(__dirname, '/../../../node_modules/', requestedPackage));
  } catch (e) {
    return require(requestedPackage);
  }
};

const fs = require('fs');

const example = require(path.join(__dirname, '/gettingStarted.js'));

const shared = require(path.join(__dirname, '../../../../fiftyone.ipintelligence.shared'));
const tc = shared.testConstants;
const keyUtils = shared.keyUtils;
const ExampleOutput = shared.exampleOutput.ExampleOutput;
const OptionsExtension = shared.optionsExtension;
const CloudRequestEngine =
  require51('fiftyone.pipeline.cloudrequestengine').CloudRequestEngine;
require('../../../../../pipeline/fiftyone.pipeline.cloudrequestengine/tests/liveCloud')
  .limitLiveRequests(__dirname, 7);

const resourceKeyName = tc.envVars.resourceKeyBespokeVariable;

const needsKey = needs.resourceKey(resourceKeyName, 'ip');

describe('Examples', () => {
  needs.test(needsKey, 'cloud getting started', async () => {
    const resourceKey = keyUtils.getResourceKey(resourceKeyName);
    await keyUtils.requireProduct(
      new CloudRequestEngine({ resourceKey }), 'ip');

    // Load the configuration from a config file to a JSON object.
    const options = JSON.parse(fs.readFileSync(path.join(__dirname, '/51d.json')), 'utf8');
    OptionsExtension.updateElementPath(options, __dirname);
    OptionsExtension.setResourceKey(options, resourceKey);

    const output = new ExampleOutput();

    await example.run(options, output);

    // The first three addresses are allocated in Switzerland, Belgium and
    // Austria.
    const lines = output.lines().map((line) => line.trim());
    expect(lines).toContain('Registered Country: CH');
    expect(lines).toContain('Registered Country: BE');
    expect(lines).toContain('Registered Country: AT');
    // Each value is shown again with its weighting, as
    // ip-intelligence required-examples.md lines 107 and 108 ask.
    expect(lines.some((line) =>
      /^Registered Country: CH, weighting (1|0\.\d+)$/.test(line))).toBe(true);
    expect(output.faults()).toEqual([]);
  });
});
