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

/**
 * A data update that failed, given to the caller that asked for it.
 */
class DataUpdateError extends Error {
  /**
   * Constructor for DataUpdateError
   *
   * @param {string} message what failed
   * @param {string} status the AutoUpdateStatus the update ended with
   * @param {*} [cause] the error behind it, where there is one
   */
  constructor (message, status, cause) {
    super(message);
    this.name = 'DataUpdateError';
    /**
     * @type {string} one of the AutoUpdateStatus values
     */
    this.status = status;
    /**
     * @type {*} the error behind this one, where there is one
     */
    this.cause = cause;
  }
}

module.exports = DataUpdateError;
