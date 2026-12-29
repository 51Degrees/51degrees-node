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

// A programmatic update checks the file at the configured location where
// there is no data update URL, and the Distributor's own URL with no License
// Key counts as none. The file is loaded where it was published on a later
// day than the data in use. An application's own URL needs no key. A watched
// or downloaded file is loaded by the same rule.

const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..', '..', '..');
const DataUpdateStandIn = require(path.join(ROOT, 'pipeline',
  'fiftyone.pipeline.engines', 'tests', 'dataUpdateStandIn'));
const DataFileUpdateService = require(path.join(ROOT, 'pipeline',
  'fiftyone.pipeline.engines', 'dataFileUpdateService'));
const AutoUpdateStatus = require(path.join(ROOT, 'pipeline',
  'fiftyone.pipeline.engines', 'autoUpdateStatus'));
const DeviceDetectionOnPremisePipelineBuilder = require(path.join(__dirname,
  '..', 'deviceDetectionOnPremisePipelineBuilder'));

const DATA_FILE = path.join(ROOT, 'cxx', 'data', 'device-detection',
  '51Degrees-LiteV4.1.hash');

const DAY_MS = 24 * 60 * 60 * 1000;

// Copying and loading a data file can take longer than the usual test
// timeout on a slow runner.
jest.setTimeout(60000);

describe('a programmatic update with no License Key', () => {
  let folder;
  let file;
  let service;

  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'in-place-'));
    file = path.join(folder, 'local.hash');
    fs.copyFileSync(DATA_FILE, file);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    // No test reaches the Distributor.
    jest.spyOn(https, 'get').mockImplementation(() => {
      throw new Error('No request was expected.');
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    // A native engine keeps its data file open until the garbage collector
    // frees it, and Windows does not remove an open file.
    service = undefined;
    if (typeof global.gc === 'function') {
      global.gc();
    }
    try {
      fs.rmSync(folder, { recursive: true, force: true });
    } catch (e) {
      // Left for the system to remove with its other temporary files.
    }
  });

  // Builds an engine from the file, with nothing that checks for updates on
  // its own, and gives the data file it registers.
  const build = (dataUpdateUrl, fileSystemWatcher = false) => {
    service = new DataFileUpdateService();
    const register = jest.spyOn(service, 'registerDataFile');
    new DeviceDetectionOnPremisePipelineBuilder({
      dataFile: file,
      performanceProfile: 'LowMemory',
      shareUsage: false,
      autoUpdate: false,
      updateOnStart: false,
      fileSystemWatcher,
      dataUpdateUrl,
      dataUpdateVerifyMd5: false,
      dataUpdateUseUrlFormatter: false,
      createTempDataCopy: true,
      tempDataDir: folder,
      dataFileUpdateService: service
    }).build();
    return register.mock.calls[0][0];
  };

  const update = (dataFile) => new Promise((resolve) => {
    service.once('updateComplete', resolve);
    service.updateDataFile(dataFile);
  });

  // Puts a copy of the data file, with another published date, in place.
  const putInPlace = (date) => {
    const other = path.join(folder, 'other.hash');
    fs.copyFileSync(DATA_FILE, other);
    DataUpdateStandIn.writePublished(other, date);
    fs.copyFileSync(other, file);
  };

  const later = (days) => new Date(
    DataUpdateStandIn.readPublished(DATA_FILE).getTime() + days * DAY_MS);

  test('loads a file in place published a day later, with no request',
    async () => {
      const dataFile = build();
      putInPlace(later(1));

      expect(await update(dataFile)).toBe(AutoUpdateStatus.AUTO_UPDATE_SUCCESS);

      expect(dataFile.getDatePublished()).toEqual(later(1));
      expect(https.get).not.toHaveBeenCalled();
    });

  test.each([['on the same day', 0], ['a day earlier', -1]])(
    'does not load a file in place published %s', async (name, days) => {
      const dataFile = build();
      const refresh = jest.spyOn(dataFile, 'refresh');
      putInPlace(later(days));

      expect(await update(dataFile))
        .toBe(AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);

      expect(refresh).not.toHaveBeenCalled();
      expect(dataFile.getDatePublished()).toEqual(later(0));
    });

  test('keeps its data where the file in place is not a data file',
    async () => {
      const dataFile = build();
      fs.writeFileSync(file, 'not a data file');

      expect(await update(dataFile))
        .toBe(AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);

      expect(dataFile.getDatePublished()).toEqual(later(0));
    });

  test('requests new data from an application\'s own URL', async () => {
    const requests = [];
    const server = http.createServer((request, response) => {
      requests.push(request.headers['if-modified-since']);
      response.statusCode = 304;
      response.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const dataFile = build(
        'http://127.0.0.1:' + server.address().port + '/download');
      putInPlace(later(1));

      expect(await update(dataFile))
        .toBe(AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);

      expect(requests).toEqual([later(0).toUTCString()]);
      expect(dataFile.getDatePublished()).toEqual(later(0));
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
  // The three routes by which new data arrives compare the same dates.
  test.each([
    ['a day later', 1, AutoUpdateStatus.AUTO_UPDATE_SUCCESS],
    ['on the same day', 0, AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED],
    ['a day earlier', -1, AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED]
  ])('gives a watched file published %s the right status',
    async (name, days, expected) => {
      let changed;
      jest.spyOn(fs, 'watch').mockImplementation(
        (watched, options, listener) => {
          changed = listener;
          return { on: () => {}, close: () => {} };
        });
      const dataFile = build(undefined, true);
      putInPlace(later(days));
      const reported = new Promise((resolve) =>
        service.once('updateComplete', resolve));
      changed('change');

      expect(await reported).toBe(expected);

      expect(dataFile.getDatePublished()).toEqual(later(Math.max(days, 0)));
    });

  test.each([
    ['a day later', 1, AutoUpdateStatus.AUTO_UPDATE_SUCCESS],
    ['on the same day', 0, AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED],
    ['a day earlier', -1, AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED]
  ])('gives a download published %s the right status',
    async (name, days, expected) => {
      const served = path.join(folder, 'served');
      fs.copyFileSync(DATA_FILE, served);
      DataUpdateStandIn.writePublished(served, later(days));
      const server = http.createServer((request, response) =>
        fs.createReadStream(served).pipe(zlib.createGzip()).pipe(response));
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      try {
        const dataFile = build(
          'http://127.0.0.1:' + server.address().port + '/download');

        expect(await update(dataFile)).toBe(expected);

        // The file on disk is replaced only by a later one.
        expect(dataFile.getDatePublished()).toEqual(later(Math.max(days, 0)));
        expect(DataUpdateStandIn.readPublished(file))
          .toEqual(later(Math.max(days, 0)));
      } finally {
        server.closeAllConnections();
        server.close();
      }
    });
});
