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

// A request client that fails, for tests of what follows a failed request.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../../cloudRequestEngine');
const MockRequestClient = require('./mockRequestClient');

const FAILURE = { statusCode: 500, headers: {}, content: '' };

// Answers discovery, or fails it, and fails or answers each request for a
// result.
class FailingClient extends MockRequestClient {
  constructor ({ discovery = true, result = false } = {}) {
    super();
    this.discovery = discovery;
    this.result = result;
  }

  get (...args) {
    return this.discovery ? super.get(...args) : Promise.reject(FAILURE);
  }

  post (...args) {
    return this.result ? super.post(...args) : Promise.reject(FAILURE);
  }
}

// The Flow Data of a request that some engines processed, with the errors
// kept in it.
const processed = async (client, engines, evidence = {}) => {
  const builder = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(new CloudRequestEngine({
      resourceKey: 'AAAAAAAAAAAA',
      requestClient: client
    }));
  engines.forEach((engine) => builder.add(engine));
  const pipeline = builder.build();
  pipeline.suppressProcessExceptions = true;
  pipeline.on('error', () => {});
  const flowData = pipeline.createFlowData();
  flowData.evidence.addObject({ 'header.user-agent': 'iPhone', ...evidence });
  await flowData.process();
  return flowData;
};

// What a read of a Property says after the request failed.
const reason = (name, dataKey) => `Property '${name}' not found in data ` +
  `for element '${dataKey}'. This is because an upstream cloud request ` +
  'failed, so no data was available to populate the property.';

module.exports = { FailingClient, processed, reason };
