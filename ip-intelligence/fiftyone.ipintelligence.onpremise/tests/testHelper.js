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

const fs = require('fs');
const path = require('path');

const liteDataFileName = '51Degrees-LiteV41.ipi';
const enterpriseDataFileName = '51Degrees-EnterpriseIpiV41.ipi';
const evidenceFileName = 'evidence.yml';

// Data files to search for. Ordered based on priorities.
const datafiles = [enterpriseDataFileName, liteDataFileName];

// Directories to search for data files. Ordered based on priorities.
const fileDirs = [
  path.join(__dirname, '../tests/'),
  path.join(__dirname, '../../../cxx/data/ip-intelligence/')];

// The device detection data files the mixed examples can use, best first. The
// free Lite one is in the data folder of the C++ library.
const deviceDetectionDataFiles = [
  'TAC-HashV41.hash',
  '51Degrees-EnterpriseV4.1.hash',
  '51Degrees-LiteV4.1.hash'
].flatMap((name) => [
  ...fileDirs,
  path.join(__dirname, '../../../cxx/data/device-detection/')
].map((directory) => path.join(directory, name)));

/**
 * The device detection data file for the mixed examples.
 *
 * @returns {string | undefined} its path, or undefined where there is none
 */
const getDeviceDetectionDataFile = () =>
  deviceDetectionDataFiles.find((file) => fs.existsSync(file));

let testDataFile;

/**
 * This looks into specific paths for the requested data file.
 *
 * @param {string} fileName Data file name
 * @returns {string} Data file full path for testing
 */
const getDataFilePath = function (fileName) {
  for (const fileDir of fileDirs) {
    const fullPath = fileDir + fileName;
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }
  throw new Error(`No data file '${fileName}' found at
    '${fileDirs.join(', ')}'!`);
};

/**
 * Search for potential data file to be used for testing.
 * Enterprise data file first before Lite.
 *
 * @returns {string} Data file should be used for testing
 */
const getTestDataFile = function () {
  if (testDataFile === undefined) {
    for (const f of datafiles) {
      let fullPath;
      try {
        fullPath = getDataFilePath(f);
      } catch (e) {
        // try the next data file
        continue;
      }
      if (fullPath !== undefined) {
        testDataFile = fullPath;
        break;
      }
    };
    if (testDataFile === undefined) {
      throw new Error(`No data file found. Looked for
        '${datafiles.join(', ')}' at
        '${fileDirs.join(', ')}'!`);
    }
  }
  return testDataFile;
};

module.exports = {
  liteDataFileName,
  enterpriseDataFileName,
  evidenceFileName,
  dataFileDirectories: fileDirs,
  deviceDetectionDataFiles,
  getDeviceDetectionDataFile,
  getDataFilePath,
  getTestDataFile
};
