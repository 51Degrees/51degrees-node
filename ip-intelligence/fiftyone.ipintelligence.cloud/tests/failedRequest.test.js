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

// Where the cloud request fails, the engine's data still has getWeighted, and
// both ways to read a property say why it's missing.

const { IpIntelligenceCloud } = require('..');
const { FailingClient, processed, reason } = require(
  '../../../pipeline/fiftyone.pipeline.cloudrequestengine/tests/classes/failingClient');

test.each([
  ['the request for the result', true],
  ['discovery', false]
])('a read says that the request failed, where it was %s',
  async (what, discovery) => {
    const { ip, errors } = await processed(
      new FailingClient({ discovery }), [new IpIntelligenceCloud()]);
    const missing = new Error(reason('registeredname', 'ip'));
    expect(() => ip.get('registeredname')).toThrow(missing);
    expect(() => ip.getWeighted('registeredname')).toThrow(missing);
    expect(Object.keys(errors)).toEqual(['cloud']);
  });
