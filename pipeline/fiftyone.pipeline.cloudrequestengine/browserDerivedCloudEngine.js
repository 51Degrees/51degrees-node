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

const CloudEngine = require('./cloudEngine');

/**
 * The cloud engine for the browserderived Element.
 *
 * The browser tests that come with HumanConfidence are Properties of
 * browserderived with the JavaScript type in their metadata. The cloud
 * service can return any number of them, under any names, and none is
 * named here.
 *
 * Like every cloud engine, this one reads its Element from the Cloud
 * Request Engine's response. Types are taken from the accessible
 * Properties. The JSON Bundler lists the JavaScript ones and the client
 * script runs them.
 *
 * @see https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#when-a-pages-results-complete
 */
class BrowserDerivedCloudEngine extends CloudEngine {
  constructor () {
    super(...arguments);

    this.dataKey = 'browserderived';

    // Only a request that names HumanConfidence gets the browser tests. An
    // answer without them is not a fault and gets no warning.
    this.warnsOnMissingElement = false;
  }
}

module.exports = BrowserDerivedCloudEngine;
