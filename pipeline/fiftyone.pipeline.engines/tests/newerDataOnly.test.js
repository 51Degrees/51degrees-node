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

// The Data update page of the pipeline specification says that a watched or
// downloaded file that is not newer than the current data is not loaded, and
// that the check is reported as not needed. The dates compared are the
// published dates, as UTC days.

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const DataFileUpdateService = require(
  path.resolve(__dirname, '..', 'dataFileUpdateService'));
const AutoUpdateStatus = require(
  path.resolve(__dirname, '..', 'autoUpdateStatus'));

const DayMilliseconds = 24 * 60 * 60 * 1000;

// Midday, so that a later time on the same UTC day can be tried.
const Loaded = Date.UTC(2026, 4, 1, 12);

// The header is tried 10 times, 200 milliseconds apart.
const HeaderTries = 10;

class TestEngine {}

let folder;
let file;
let server;
let url;

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'newer-only-'));
  file = path.join(folder, 'data.dat');
  fs.writeFileSync(file, 'old');
  server = http.createServer((request, response) => response.end('new'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = 'http://127.0.0.1:' + server.address().port + '/';
});

// The services of the running test. A watcher holds its service weakly, as the
// Pipeline keeps it for as long as it's in use. Without one, a service could be
// collected before a change was seen.
const inUse = new Set();

afterEach(() => {
  inUse.clear();
  server.closeAllConnections();
  server.close();
  fs.rmSync(folder, { recursive: true, force: true });
});

// Checks one new file by the route named, and gives what came of it. The
// watcher's event is raised here, as the operating system's can be late.
const check = async (route, getDatePublishedFromFile) => {
  const logs = [];
  const statuses = [];
  const refresh = jest.fn();
  const service = new DataFileUpdateService({
    log: (level, message) => logs.push({ level, message })
  });
  inUse.add(service);
  const dataFile = {
    autoUpdate: false,
    updateOnStart: false,
    fileSystemWatcher: route === 'watched',
    updating: false,
    verifyIfModifiedSince: false,
    verifyMD5: false,
    decompress: false,
    identifier: 'test',
    flowElement: new TestEngine(),
    path: file,
    updateUrl: url,
    tempDataDirectory: folder,
    getDatePublished: () => new Date(Loaded),
    getDatePublishedFromFile,
    refresh
  };
  const ended = new Promise((resolve) =>
    service.on('updateComplete', (status) => {
      statuses.push(status);
      resolve();
    }));
  if (route === 'watched') {
    let changed;
    const watch = jest.spyOn(fs, 'watch').mockImplementation(
      (watchedPath, options, listener) => {
        changed = listener;
        return { on: () => {}, close: () => {} };
      });
    try {
      service.registerDataFile(dataFile);
    } finally {
      watch.mockRestore();
    }
    fs.writeFileSync(file, 'new');
    changed('change');
  } else {
    service.updateDataFile(dataFile);
  }
  await ended;
  return {
    statuses,
    refreshes: refresh.mock.calls.length,
    errors: logs.filter((log) => log.level === 'error')
      .map((log) => log.message),
    notLoaded: logs.filter((log) => log.message.includes('is not loaded'))
      .map((log) => log.level + ': ' + log.message),
    updating: dataFile.updating
  };
};

describe.each(['watched', 'downloaded'])('a %s file', (route) => {
  test('is loaded where it was published on a later day', async () => {
    const read = jest.fn(() => new Date(Loaded + DayMilliseconds));
    expect(await check(route, read)).toEqual({
      statuses: [AutoUpdateStatus.AUTO_UPDATE_SUCCESS],
      refreshes: 1,
      errors: [],
      notLoaded: [],
      updating: false
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
  });

  test.each([
    ['later on the same day', 60 * 60 * 1000, '2026-05-01 13:00:00Z'],
    ['on an earlier day', -DayMilliseconds, '2026-04-30 12:00:00Z']
  ])('is not loaded where it was published %s', async (name, offset, date) => {
    expect(await check(route, () => new Date(Loaded + offset))).toEqual({
      statuses: [AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED],
      refreshes: 0,
      errors: [],
      notLoaded: ['info: ' + (route === 'watched'
        ? "The data file '" + file + "'"
        : 'The downloaded data file') +
        " for engine 'TestEngine' is not loaded, because it was published " +
        'on ' + date + ' and the loaded data was published on ' +
        '2026-05-01 12:00:00Z.'],
      updating: false
    });
  });

  test('is not loaded where its header cannot be read in 10 tries',
    async () => {
      const read = jest.fn(() => {
        throw new Error('The file is not a data file.');
      });
      const result = await check(route, read);
      expect(result.statuses)
        .toEqual([AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR]);
      expect(result.refreshes).toBe(0);
      expect(read).toHaveBeenCalledTimes(HeaderTries);
      expect(result.errors.length).toBe(1);
      expect(result.errors[0]).toContain('An error occurred when reading ' +
        "the header of a new data file for engine 'TestEngine' after 10 " +
        'tries.');
      expect(result.updating).toBe(false);
    }, 15000);

  test('is loaded where its header can be read on a later try', async () => {
    let tries = 0;
    const result = await check(route, () => {
      if (++tries < 3) {
        throw new Error('The file is shorter than its header.');
      }
      return new Date(Loaded + DayMilliseconds);
    });
    expect(result.statuses).toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
    expect(result.refreshes).toBe(1);
    expect(result.errors).toEqual([]);
  });

  test('is loaded where the engine cannot read a date from a file',
    async () => {
      const result = await check(route, undefined);
      expect(result.statuses).toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
      expect(result.refreshes).toBe(1);
    });
});

test.each([
  ['is not newer', () => new Date(Loaded)],
  ['has a header that cannot be read', () => {
    throw new Error('The file is not a data file.');
  }]
])('a download that %s is removed and leaves the data file as it is',
  async (name, read) => {
    await check('downloaded', read);
    expect(fs.readFileSync(file, 'utf8')).toBe('old');
    expect(fs.readdirSync(folder)).toEqual(['data.dat']);
  }, 15000);
