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
  /**
   * Helper to convert a swig vector into a standard JavaScript array
   *
   * @param {object} vector vector object from swig
   * @returns {Array} converted array
   */
  vectorToArray: function (vector) {
    const output = [];

    for (let i = 0; i < vector.size(); i++) {
      output.push(vector.get(i));
    }

    return output;
  },

  /**
   * Helper to convert a swig vector of weighted values into a standard
   * JavaScript array of objects with 'value', 'weight' and 'rawWeight'
   * entries. The weight is a number between 0 and 1 indicating the
   * proportion of the result that the value applies to. The raw weight
   * is the integer form of the weight where 65535 indicates a weight
   * of 1.
   *
   * @param {object} vector vector of weighted values from swig
   * @returns {Array} converted array of plain weighted value objects
   */
  weightedVectorToArray: function (vector) {
    const output = [];

    for (let i = 0; i < vector.size(); i++) {
      const item = vector.get(i);
      output.push({
        value: item.getValue(),
        weight: item.getWeight(),
        rawWeight: item.getShortRawWeight()
      });
    }

    return output;
  },

  /**
   * Helper to convert a Swig date to a JavaScript one, at midnight UTC
   *
   * @param {object} swigDate date
   * @returns {Date} converted date object
   */
  swigDateToDate: function (swigDate) {
    // The engine reports whole days, so the date is midnight UTC on that
    // day and does not depend on when it is converted. Months start at 1.
    const date = new Date(0);
    const month = swigDate.getMonth();
    const day = swigDate.getDay();

    date.setUTCFullYear(
      swigDate.getYear(),
      month > 0 ? month - 1 : 0,
      day > 0 ? day : 1);

    return date;
  },

  /**
   * Helper to convert the published date in the header of a data file to a
   * JavaScript one, at midnight UTC
   *
   * @param {object} swigDate date
   * @returns {Date} converted date object
   * @throws {Error} where the date is not a day of the calendar
   */
  swigDateToPublished: function (swigDate) {
    const date = module.exports.swigDateToDate(swigDate);
    if (date.getUTCFullYear() !== swigDate.getYear() ||
      date.getUTCMonth() + 1 !== swigDate.getMonth() ||
      date.getUTCDate() !== swigDate.getDay()) {
      throw new Error('The published date in the data file is not a date.');
    }
    return date;
  }
};
