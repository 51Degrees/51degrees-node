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

const core = require('fiftyone.pipeline.core');
const DeviceDetectionCloud = require('./deviceDetectionCloud');
const {
  CloudRequestEngine, BrowserDerivedCloudEngine
} = require('fiftyone.pipeline.cloudrequestengine');
const PipelineBuilder = core.PipelineBuilder;
const LruCache = require('fiftyone.pipeline.engines').LruCache;

/**
 * Extension of pipelineBuilder class that allows for the quick
 * generation of a device detection cloud pipeline. Adds share usage,
 * caching. The pipeline holds three engines: the cloud request engine, the
 * browserderived cloud engine and the device detection cloud engine. The
 * browserderived one adds the browser tests to the Flow Data as JavaScript
 * Properties for the client script to run.
 */
class DeviceDetectionCloudPipelineBuilder extends PipelineBuilder {
  /**
   * Constructor for DeviceDetectionCloudPipelineBuilder
   *
   * @param {object} options the options for the pipeline builder
   * @param {string} options.licenceKeys license key(s) used by the
   * data file update service. A key can be obtained from the
   * 51Degrees website: https://51degrees.com/pricing?utm_source=code&utm_medium=comment&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.cloud-devicedetectioncloudpipelinebuilder.js&utm_term=constructor.
   * This parameter MUST be set when using a data file.
   * If you do not wish to use a key then you can specify
   * an empty string, but this will cause automatic updates
   * to be disabled.
   * @param {Array<string>|string} options.requestedProperties the fully
   * qualified names of the properties to ask the cloud service for, such
   * as device.ismobile. Required with a license key and no resource key.
   * @param {string} options.resourceKey resourceKey
   * @param {number} options.cacheSize size of the default cache
   * (includes cache if set). The cache serves no request that carries a
   * session id, which the Sequence element adds to every request while
   * addJavaScriptBuilder is true, the default.
   * @param {string} options.cloudEndPoint Choose a non default endpoint
   * for the cloud request engine
   * @param {string} options.cloudRequestOrigin The value to set the
   * Origin header to when making requests to the cloud service
   * @param {number} [options.timeoutSeconds] the longest each request to
   * the cloud service may take before it is stopped and fails. 2 by
   * default, and zero or less means no limit.
   * @param {number} [options.recoverySeconds] how long the cloud request
   * engine waits before it tries discovery again, once 10 requests within
   * 100 seconds have failed discovery with no answer or a 5xx. Requests in
   * that time fail at once. 60 by default, and zero or less means there is
   * no wait.
   * @param {boolean} [options.suppressProcessExceptions] If false (the
   * default) the first error thrown while processing is re-thrown from
   * flowData.process(); if true, errors are stored on flowData.errors and
   * emitted via the pipeline 'error' event instead, and process() resolves
   * normally. Recommended true for web apps so a device-detection failure
   * degrades gracefully instead of failing the request.
   */
  constructor (
    {
      licenceKeys = null,
      resourceKey = null,
      requestedProperties = null,
      cacheSize = null,
      cloudEndPoint = null,
      cloudRequestOrigin = null,
      timeoutSeconds = null,
      recoverySeconds = null,
      suppressProcessExceptions
    }) {
    super(...arguments);

    let cache;

    if (cacheSize) {
      cache = new LruCache({ size: cacheSize });
    }

    // First we need the cloudRequestEngine

    this.flowElements.push(new CloudRequestEngine(
      {
        resourceKey,
        licenseKey: licenceKeys,
        requestedProperties,
        baseURL: cloudEndPoint,
        cloudRequestOrigin,
        cache,
        timeoutSeconds,
        recoverySeconds
      }));

    // Next the browserderived engine. The browser tests that come with
    // HumanConfidence are its JavaScript Properties, which the client
    // script runs.

    this.flowElements.push(new BrowserDerivedCloudEngine());

    // Then add the cloud device detection engine

    this.flowElements.push(new DeviceDetectionCloud());
  }
}

module.exports = DeviceDetectionCloudPipelineBuilder;
