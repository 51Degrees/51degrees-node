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

module.exports = {
  evidenceEnableCookies: 'query.fod-js-enable-cookies',
  evidenceObjectName: 'query.fod-js-object-name',
  // The web request, which the web integration adds whether or not any
  // element accepts it.
  evidenceHttpRequest: 'server.http-request',
  // Keys that are never passed on, whichever Flow Element accepts them, in
  // lower case and matched as whole keys. A service that trusts forwarded
  // evidence reads these names as what a front server received. The Cloud
  // Request Engine, usage sharing and the JavaScript Builder leave them out.
  evidenceNeverPassedOn: Object.freeze([
    'query.signature', 'query.signature-input', 'query.signature-agent',
    'query.host', 'query.protocol', 'query.request-method',
    'query.request-path', 'query.request-query'
  ])
};
