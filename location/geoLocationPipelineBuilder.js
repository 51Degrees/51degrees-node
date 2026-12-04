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

const GeoLocationCloud = require('./geoLocationCloud');
const CloudRequestEngine = require('fiftyone.pipeline.cloudrequestengine').CloudRequestEngine;
const PipelineBuilder = require('fiftyone.pipeline.core').PipelineBuilder;
const ShareUsageElement = require('fiftyone.pipeline.engines.fiftyone').ShareUsage;

class GeoLocationPipelineBuilder extends PipelineBuilder {
  /**
     * Extension of pipelineBuilder class that allows for the quick generation of a geo-location pipeline. Adds share usage, caching with simple paramater changes
     * @param {Object} options
     * @param {Boolean} options.shareUsage // include share usage element?
     * @param {String} options.resourceKey // resourceKey for cloud
     * @param {String} options.licenceKeys // license key for cloud, beside
     * a resourceKey or on its own
     * @param {Array<string>|string} options.requestedProperties // the
     * fully qualified names of the properties to ask the cloud service for.
     * Required with a license key and no resource key.
     * @param {String} options.locationProvider // the provider to request data from. Either "fiftyonedegrees" or "digitalelement".
     * @param {string} options.cloudRequestOrigin The value to set the
     * Origin header to when making requests to the cloud service
     * @param {string} options.baseURL base URL for cloud request
     * @param {number} [options.timeoutSeconds] the longest each request to
     * the cloud service may take before it is stopped and fails. 2 by
     * default, and zero or less means no limit.
     * @param {number} [options.recoverySeconds] how long the cloud request
     * engine waits before it tries discovery again, once 10 requests within
     * 100 seconds have failed discovery with no answer or a 5xx. Requests in
     * that time fail at once. 60 by default, and zero or less means there is
     * no wait.
     *
    */
  constructor ({
    shareUsage = true,
    resourceKey = null,
    licenceKeys = null,
    requestedProperties = null,
    locationProvider = 'fiftyonedegrees',
    baseURL = null,
    cloudRequestOrigin = null,
    timeoutSeconds = null,
    recoverySeconds = null
  }) {
    super(...arguments);

    // Check if share usage enabled and add it to the pipeline if so

    if (shareUsage) {
      // Usage sharing goes after every other Flow Element when the
      // Pipeline is built.
      this.usageSharingElement = new ShareUsageElement();
    }

    // First we need the cloudRequestEngine

    const cloudRequestEngineOptions = {
      resourceKey,
      licenseKey: licenceKeys,
      requestedProperties,
      cloudRequestOrigin,
      timeoutSeconds,
      recoverySeconds
    };
    if (baseURL !== null) {
      cloudRequestEngineOptions.baseURL = baseURL;
    }

    this.flowElements.push(new CloudRequestEngine(cloudRequestEngineOptions));

    // Then add the cloud geo-location engine

    this.flowElements.push(new GeoLocationCloud({ locationProvider }));
  }
}

module.exports = GeoLocationPipelineBuilder;
