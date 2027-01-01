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

// Tests that need a Resource Key, or a data file that comes with a license,
// are skipped where there is none, as in a fresh clone. The name of the
// skipped test and a warning say what to set. CI has the keys and the data
// files, and ci/run-integration-tests.ps1 fails if one of them is missing, so
// nothing is skipped there by mistake.

const fs = require('fs');
const path = require('path');

// Written into the example configuration files where the key goes.
const PLACEHOLDER = '!!YOUR_RESOURCE_KEY!!';

const isSet = (name) => {
  const value = (process.env[name] || '').trim();
  return value !== '' && value !== PLACEHOLDER;
};

// Calls test or describe, or its skip where the need isn't met.
const register = (run, need, name, fn, ...rest) => {
  if (!need.missing) {
    run(name, fn, ...rest);
    return;
  }
  console.warn(`Skipping '${name}': ${need.fix} to run it.`);
  run.skip(`${name} (skipped: ${need.missing})`, fn, ...rest);
};

const needs = {
  /**
   * The need for a Resource Key.
   *
   * @param {string} name the environment variable that holds it
   * @param {...string} products the products the key has to have
   * @returns {{missing: string, fix: string}} what is missing, which is
   * empty where nothing is, and how to put it right
   */
  resourceKey: (name, ...products) => ({
    missing: isSet(name) ? '' : `'${name}' is not set`,
    fix: `set the environment variable '${name}' to a Resource Key with ` +
      `the ${products.join(' and ')} product${products.length > 1 ? 's' : ''}`
  }),

  /**
   * The need for a file.
   *
   * @param {...string} files each path the file can be at
   * @returns {{missing: string, fix: string}} what is missing, which is
   * empty where nothing is, and how to put it right
   */
  file: (...files) => ({
    missing: files.some((file) => fs.existsSync(file))
      ? ''
      : `no ${[...new Set(files.map((file) => path.basename(file)))]
        .join(' or ')}`,
    fix: `put the file at ${files.join(' or ')}`
  }),

  /**
   * More than one need. The first that isn't met is the one given.
   *
   * @param {...{missing: string, fix: string}} all the needs
   * @returns {{missing: string, fix: string}} the first need not met
   */
  all: (...all) => all.find((need) => need.missing) || all[0],

  /**
   * As test, for a test that has a need.
   *
   * @param {{missing: string, fix: string}} need what the test needs
   * @param {string} name the name of the test
   * @param {Function} fn the test
   * @param {number} [timeout] the time limit of the test
   * @returns {void}
   */
  test: (need, name, fn, ...timeout) =>
    register(global.test, need, name, fn, ...timeout),

  /**
   * As describe, for tests that all have a need.
   *
   * @param {{missing: string, fix: string}} need what the tests need
   * @param {string} name the name of the group
   * @param {Function} fn the tests
   * @returns {void}
   */
  describe: (need, name, fn) => register(global.describe, need, name, fn),

  /**
   * As test.each, for rows that start with a name and the path of a data
   * file. A row whose file isn't there is skipped.
   *
   * @param {Array<Array>} rows the rows
   * @returns {Function} takes the name of the test, where %s is the first
   * value of the row, and the test, which is given the whole row
   */
  testEachFile: (rows) => (name, fn, ...timeout) => {
    for (const row of rows) {
      needs.test(needs.file(row[1]), name.replace('%s', row[0]),
        () => fn(...row), ...timeout);
    }
  }
};

module.exports = needs;
