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

const path = require('path');

const needs = require('./needs');

const NAME = '_51DEGREES_NEEDS_TEST';
const MISSING_FILE = path.join(__dirname, 'no-such-file.hash');

describe('a test that has a need', () => {
  const realTest = global.test;
  let warn;

  beforeEach(() => {
    global.test = Object.assign(jest.fn(), { skip: jest.fn() });
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    global.test = realTest;
    warn.mockRestore();
    delete process.env[NAME];
  });

  realTest('runs where the key is set', () => {
    process.env[NAME] = 'a key';
    const fn = () => {};

    needs.test(needs.resourceKey(NAME, 'ip'), 'reads', fn, 5);

    expect(global.test).toHaveBeenCalledWith('reads', fn, 5);
    expect(global.test.skip).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  realTest.each([undefined, '', ' ', '!!YOUR_RESOURCE_KEY!!'])(
    'is skipped, and says which key to set, where it is %p', (value) => {
      if (value !== undefined) {
        process.env[NAME] = value;
      }
      const fn = () => {};

      needs.test(needs.resourceKey(NAME, 'ip', 'device'), 'reads', fn);

      expect(global.test).not.toHaveBeenCalled();
      expect(global.test.skip).toHaveBeenCalledWith(
        `reads (skipped: '${NAME}' is not set)`, fn);
      expect(warn).toHaveBeenCalledWith('Skipping \'reads\': set the ' +
        `environment variable '${NAME}' to a Resource Key with the ip and ` +
        'device products to run it.');
    });

  realTest('runs where the file is at one of the paths', () => {
    needs.test(needs.file(MISSING_FILE, __filename), 'reads', () => {});

    expect(global.test).toHaveBeenCalledTimes(1);
  });

  realTest('is skipped, and names each file it can use once', () => {
    const other = path.join(__dirname, 'nor-this-one.hash');
    const copy = path.join(__dirname, 'data', 'no-such-file.hash');

    needs.test(needs.file(MISSING_FILE, copy, other), 'reads', () => {});

    expect(global.test.skip.mock.calls[0][0]).toBe(
      'reads (skipped: no no-such-file.hash or nor-this-one.hash)');
  });

  realTest('is skipped, and says where to put it, with no file', () => {
    needs.test(needs.file(MISSING_FILE), 'reads', () => {});

    expect(global.test.skip.mock.calls[0][0])
      .toBe('reads (skipped: no no-such-file.hash)');
    expect(warn.mock.calls[0][0]).toContain(MISSING_FILE);
  });

  realTest('gives the first of more than one need that is not met', () => {
    process.env[NAME] = 'a key';

    expect(needs.all(needs.resourceKey(NAME, 'ip'), needs.file(MISSING_FILE))
      .missing).toBe('no no-such-file.hash');
    expect(needs.all(needs.resourceKey(NAME, 'ip'), needs.file(__filename))
      .missing).toBe('');
  });

  realTest('is skipped only for the rows whose file is not there', () => {
    const fn = jest.fn();

    needs.testEachFile([
      ['Lite', __filename, 'V4Lite'],
      ['TAC', MISSING_FILE, 'V4TAC']
    ])('is %s\'s own', fn);

    expect(global.test).toHaveBeenCalledTimes(1);
    expect(global.test.mock.calls[0][0]).toBe('is Lite\'s own');
    global.test.mock.calls[0][1]();
    expect(fn).toHaveBeenCalledWith('Lite', __filename, 'V4Lite');
    expect(global.test.skip.mock.calls[0][0])
      .toBe('is TAC\'s own (skipped: no no-such-file.hash)');
  });
});
