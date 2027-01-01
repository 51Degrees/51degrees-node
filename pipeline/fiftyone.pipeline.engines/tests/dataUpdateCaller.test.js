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

// A programmatic check, an update from memory and the update on start-up of
// a Pipeline built with buildAsync pass their error to their caller instead
// of logging it, as the Errors section of the data updates page says.

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { PipelineBuilder } = require('fiftyone.pipeline.core');
const {
  AutoUpdateStatus, DataFile, DataFileUpdateService, DataUpdateError, Engine
} = require('..');

// A made-up License Key, in the form the log masks.
const KEY = 'AAAABBBBCCCCDDDDEEEE';

// A refresh that fails is tried for two seconds.
const FAILED_REFRESH_TEST_MS = 15000;

const servers = [];
let folder;
let file;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'update-caller-'));
  file = path.join(folder, 'data.dat');
  fs.writeFileSync(file, 'version 1');
});

afterEach(() => {
  jest.restoreAllMocks();
  servers.splice(0).forEach((server) => {
    server.closeAllConnections();
    server.close();
  });
  fs.rmSync(folder, { recursive: true, force: true });
});

// The address of a server that answers each request as told.
const serve = (answer) => new Promise((resolve) => {
  const server = http.createServer(answer);
  servers.push(server);
  server.listen(0, '127.0.0.1', () => resolve(
    `http://127.0.0.1:${server.address().port}/data?LicenseKeys=${KEY}`));
});

const answerWith = (status, body = '') => serve((request, response) => {
  response.statusCode = status;
  response.end(body);
});

class TestEngine {
  constructor () {
    this.dataKey = 'testEngine';
  }
}

// An update service that keeps what it logs as errors and what it reports.
const watchedService = () => {
  const errors = [];
  const reported = [];
  const service = new DataFileUpdateService({
    log: (level, message) => {
      if (level === 'error') {
        errors.push(message);
      }
    }
  });
  service.on('updateComplete', (status) => reported.push(status));
  return { service, errors, reported };
};

const standIn = (overrides) => Object.assign({
  registered: true,
  autoUpdate: false,
  updating: false,
  verifyMD5: false,
  decompress: false,
  identifier: 'test',
  path: file,
  tempDataDirectory: folder,
  flowElement: new TestEngine(),
  refresh: () => {}
}, overrides);

const rejection = (promise) => promise.then(
  (value) => { throw new Error('Not rejected, but gave ' + value); },
  (error) => error);

// The dates of a data file whose file at the path was published this many days
// after the data in use.
const dated = (days) => ({
  getDatePublished: () => new Date(Date.UTC(2026, 0, 1)),
  getDatePublishedFromFile: () => new Date(Date.UTC(2026, 0, 1 + days))
});

describe('checkForUpdate', () => {
  test('gives success once the new data is in place', async () => {
    const { service, errors, reported } = watchedService();
    const updateUrl = await answerWith(200, 'version 2');
    expect(await service.checkForUpdate(standIn({ updateUrl })))
      .toBe(AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    expect(fs.readFileSync(file, 'utf8')).toBe('version 2');
    expect(reported).toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
    expect(errors).toEqual([]);
  });

  test('gives not needed where there is nothing newer', async () => {
    const { service, reported } = watchedService();
    expect(await service.checkForUpdate(
      standIn({ updateUrl: await answerWith(304) })))
      .toBe(AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);
    // With no update URL the file at the path is checked.
    expect(await service.checkForUpdate(standIn(dated(0))))
      .toBe(AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);
    expect(reported).toEqual([AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED,
      AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED]);
  });

  test('loads a later file at the path where there is no update URL',
    async () => {
      const { service, reported } = watchedService();
      const refresh = jest.fn();
      expect(await service.checkForUpdate(
        standIn({ ...dated(1), refresh })))
        .toBe(AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
      expect(refresh).toHaveBeenCalledTimes(1);
      expect(reported).toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
    });

  test.each([
    ['does not open', () => ({ path: path.join(folder, 'missing') }),
      'AUTO_UPDATE_REFRESH_FAILED', /^An error occurred when applying a data /],
    ['has no date to read', () => ({
      getDatePublishedFromFile: () => { throw new Error('no header'); }
    }), 'AUTO_UPDATE_UNKNOWN_ERROR',
    /^An error occurred when reading the header of a new data file for /]
  ])('rejects where the file at the path %s, and logs nothing',
    async (name, options, status, message) => {
      const { service, errors, reported } = watchedService();
      const error = await rejection(service.checkForUpdate(
        standIn({ ...dated(1), ...options() })));
      expect(error).toBeInstanceOf(DataUpdateError);
      expect(error.status).toBe(AutoUpdateStatus[status]);
      expect(error.message).toMatch(message);
      expect(error.cause.message).toEqual(expect.any(String));
      expect(reported).toEqual([AutoUpdateStatus[status]]);
      expect(errors).toEqual([]);
    }, FAILED_REFRESH_TEST_MS);

  test('gives no configuration, and reports nothing, for a data file that ' +
    'is not registered', async () => {
    const { service, reported } = watchedService();
    expect(await service.checkForUpdate(standIn({ registered: undefined })))
      .toBe(AutoUpdateStatus.AUTO_UPDATE_NO_CONFIGURATION);
    expect(reported).toEqual([]);
  });

  test.each([
    [429, 'AUTO_UPDATE_ERR_429_TOO_MANY_ATTEMPTS', /^Too many requests to '/],
    [403, 'AUTO_UPDATE_ERR_403_FORBIDDEN', /^Access denied to data update /],
    [500, 'AUTO_UPDATE_HTTPS_ERR', /^HTTP status code '500' from data update /]
  ])('rejects on a %i answer, reports it and logs nothing',
    async (code, status, message) => {
      const { service, errors, reported } = watchedService();
      const error = await rejection(service.checkForUpdate(
        standIn({ updateUrl: await answerWith(code) })));
      expect(error).toBeInstanceOf(DataUpdateError);
      expect(error.status).toBe(AutoUpdateStatus[status]);
      expect(error.message).toMatch(message);
      expect(error.message).not.toContain(KEY);
      expect(reported).toEqual([AutoUpdateStatus[status]]);
      expect(errors).toEqual([]);
    });

  test('rejects with the cause where the service cannot be reached',
    async () => {
      const { service, errors } = watchedService();
      const updateUrl = await serve((request) => request.socket.destroy());
      const error = await rejection(
        service.checkForUpdate(standIn({ updateUrl })));
      expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
      expect(error.message).toMatch(/^Error accessing data update service at '/);
      expect(error.cause.message).toEqual(expect.any(String));
      expect(errors).toEqual([]);
    });

  test('gives the error of a request that ends with no answer and no error',
    async () => {
      const { service, errors } = watchedService();
      jest.spyOn(http, 'get').mockImplementation(() => {
        const request = new (require('events'))();
        setImmediate(() => request.emit('close'));
        return request;
      });
      const error = await rejection(service.checkForUpdate(
        standIn({ updateUrl: 'http://192.0.2.1/data' })));
      expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
      expect(error.message).toBe('No response from data update service at ' +
        "'http://192.0.2.1/data' for engine 'TestEngine'");
      expect(errors).toEqual([]);
    });

  test.each([
    ['sends nothing', () => {}],
    ['stops part way through the data', (request, response) => {
      response.writeHead(200, { 'Content-Length': 100 });
      response.write('part');
    }],
    ['stops part way through a list of products', (request, response) => {
      response.writeHead(300, { 'Content-Length': 100 });
      response.write('part');
    }]
  ])('ends where the service %s', async (what, answer) => {
    const { service, errors, reported } = watchedService();
    service.responseIdleMilliseconds = 50;
    const dataFile = standIn({ updateUrl: await serve(answer) });
    const error = await rejection(service.checkForUpdate(dataFile));
    expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
    expect(error.message).toMatch(/^Error accessing data update service at '/);
    expect(dataFile.updating).toBe(false);
    expect(reported).toEqual([AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR]);
    expect(errors).toEqual([]);
  });

  test('gives any other error where the download cannot be written',
    async () => {
      const { service } = watchedService();
      const given = [];
      service.on('updateComplete', (status, dataFile, specified) =>
        given.push([status, specified]));
      const error = await rejection(service.checkForUpdate(standIn({
        updateUrl: await answerWith(200, 'version 2'),
        tempDataDirectory: path.join(folder, 'missing')
      })));
      expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
      expect(given).toEqual([[
        AutoUpdateStatus.AUTO_UPDATE_NEW_FILE_CANT_RENAME,
        AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR]]);
    });

  test('gives the error of a URL that is not one',
    async () => {
      const { service } = watchedService();
      const error = await rejection(service.checkForUpdate(
        standIn({ updateUrl: `not a url?LicenseKeys=${KEY}` })));
      const shown = require('util').inspect(error, { depth: null });
      expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
      expect(shown).not.toContain(KEY);
    });

  test.each([
    ['refresh', (cause) => ({ refresh: () => { throw cause; } })],
    ['refreshAsync',
      (cause) => ({ refreshAsync: () => Promise.reject(cause) })]
  ])('rejects with the cause of a %s that failed', async (name, failing) => {
    const { service, errors, reported } = watchedService();
    const cause = new Error('bad data');
    const error = await rejection(service.checkForUpdate(standIn({
      updateUrl: await answerWith(200, 'version 2'),
      ...failing(cause)
    })));
    expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    expect(error.message).toBe('An error occurred when applying a data ' +
      "update to engine 'TestEngine' after 10 tries.");
    expect(error.cause).toBe(cause);
    expect(reported).toEqual([AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED]);
    expect(errors).toEqual([]);
  }, FAILED_REFRESH_TEST_MS);

  test('rejects with the error of data that cannot be decompressed',
    async () => {
      const { service, errors } = watchedService();
      const error = await rejection(service.checkForUpdate(standIn({
        updateUrl: await answerWith(200, 'not compressed'), decompress: true
      })));
      expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
      expect(error.message).toBe('An unhandled error occurred while checking ' +
        "for automatic updates for engine 'TestEngine'");
      expect(error.cause.code).toBe('Z_DATA_ERROR');
      expect(errors).toEqual([]);
    });

  // The specification has no row for these, so they are any other error. A
  // listener is given the status 4.5 gives first, and the specified one after
  // the data file.
  test.each([
    ['cannot be read', false, 'readFile', '', 'MASTER_FILE_CANT_RENAME'],
    ['cannot be read, compressed', true, 'readFile', '', 'ERR_READING_STREAM'],
    ['cannot be written once decompressed', true, 'writeFile', '_done',
      'NEW_FILE_CANT_RENAME']
  ])('gives the specified status of a download that %s, and a listener both',
    async (name, decompress, method, ending, status) => {
      const { service } = watchedService();
      const real = fs[method];
      jest.spyOn(fs, method).mockImplementation((target, ...rest) => {
        if (target !== file && String(target).startsWith(folder) &&
          String(target).endsWith(ending)) {
          rest[rest.length - 1](new Error('refused'));
        } else {
          real(target, ...rest);
        }
      });
      const given = [];
      service.on('updateComplete', (...args) => given.push(args));
      const own = [];
      const dataFile = standIn({
        updateUrl: await answerWith(200, zlib.gzipSync('version 2')),
        decompress,
        onUpdateComplete: (...args) => own.push(args)
      });
      const error = await rejection(service.checkForUpdate(dataFile));
      const former = AutoUpdateStatus['AUTO_UPDATE_' + status];
      const specified = AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR;
      expect(error.status).toBe(specified);
      expect(error.cause.message).toBe('refused');
      expect(given).toEqual([[former, dataFile, specified]]);
      expect(own).toEqual([[former, specified]]);
    });

  test('gives the caller the error of a callback', async () => {
    const { service, errors } = watchedService();
    const cause = new Error('callback failed');
    const error = await rejection(service.checkForUpdate(standIn({
      onUpdateComplete: () => { throw cause; }
    })));
    expect(error.cause).toBe(cause);
    expect(errors).toEqual([]);
  });

  test('logs an error it does not give the caller', async () => {
    const { service, errors } = watchedService();
    const unlink = fs.unlink;
    jest.spyOn(fs, 'unlink').mockImplementation((name, callback) =>
      unlink(name, () => callback(new Error('cannot remove'))));
    expect(await service.checkForUpdate(standIn({
      updateUrl: await answerWith(200, zlib.gzipSync('version 2')),
      decompress: true
    }))).toBe(AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    expect(errors.length).toBeGreaterThan(0);
    errors.forEach((message) => expect(message).toContain('cannot remove'));
  });

  test('gives in progress while another check runs, and a check a callback ' +
    'starts has its own result', async () => {
    const { service } = watchedService();
    const dataFile = standIn(
      { ...dated(0), updateUrl: await answerWith(403) });
    let second;
    service.once('updateComplete', () => {
      dataFile.updateUrl = undefined;
      second = service.checkForUpdate(dataFile);
    });
    // The first report is of the check that found the other one running.
    const first = service.checkForUpdate(dataFile);
    service.once('updateComplete', () => {});
    const error = await rejection(first);
    expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_ERR_403_FORBIDDEN);
    expect(await second).toBe(AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);

    dataFile.updateUrl = await answerWith(304);
    const running = service.checkForUpdate(dataFile);
    expect(await service.checkForUpdate(dataFile))
      .toBe(AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS);
    expect(await running).toBe(AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);
  });

  test('leaves the errors of updateDataFile in the log', async () => {
    const { service, errors } = watchedService();
    const done = new Promise((resolve) =>
      service.once('updateComplete', resolve));
    service.updateDataFile(standIn({ updateUrl: await answerWith(403) }));
    expect(await done).toBe(AutoUpdateStatus.AUTO_UPDATE_ERR_403_FORBIDDEN);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Error during check for data update\. /);
  });
});

describe('refreshFromMemory', () => {
  const inMemory = (overrides) => standIn(Object.assign(
    { path: undefined, data: Buffer.from('version 1') }, overrides));

  test('gives success, and reports and logs nothing', () => {
    const { service, errors, reported } = watchedService();
    const dataFile = inMemory();
    expect(service.refreshFromMemory(dataFile, Buffer.from('version 2')))
      .toBe(AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    expect(dataFile.data.toString()).toBe('version 2');
    expect(dataFile.updating).toBe(false);
    expect([errors, reported]).toEqual([[], []]);
  });

  test('throws the error of a refresh that failed and keeps the data', () => {
    const { service, errors, reported } = watchedService();
    const cause = new Error('bad data');
    const dataFile = inMemory({ refresh: () => { throw cause; } });
    let thrown;
    try {
      service.refreshFromMemory(dataFile, Buffer.from('version 2'));
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(DataUpdateError);
    expect(thrown.status).toBe(AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    expect(thrown.message).toBe('An error occurred when applying a data ' +
      "update to engine 'TestEngine'.");
    expect(thrown.cause).toBe(cause);
    expect(dataFile.data.toString()).toBe('version 1');
    expect(dataFile.updating).toBe(false);
    expect([errors, reported]).toEqual([[], []]);
  });

  test('refuses text, a data file with a path and one already updating',
    () => {
      const { service } = watchedService();
      const bytes = Buffer.from('version 2');
      expect(() => service.refreshFromMemory(inMemory(), 'text'))
        .toThrow(TypeError);
      expect(() => service.refreshFromMemory(standIn({}), bytes))
        .toThrow('Use checkForUpdate.');
      expect(() => service.refreshFromMemory(
        inMemory({ updating: true }), bytes)).toThrow(DataUpdateError);
    });
});

describe('the update on start-up', () => {
  // An Engine with a data file that is updated when the Pipeline starts.
  const engineFor = (updateUrl, options = {}) => {
    const dataFile = new DataFile(Object.assign({
      identifier: 'start-up',
      updateURLParams: { baseURL: updateUrl },
      tempDataDirectory: folder,
      dataFilePath: file,
      path: file,
      updateOnStart: true,
      autoUpdate: false,
      verifyMD5: false,
      decompress: false
    }, options));
    // The stand-in's address is the whole of the URL.
    Object.defineProperty(dataFile, 'updateUrl', { get: () => updateUrl });
    const engine = new Engine({ dataFile });
    engine.dataKey = 'started';
    engine.refresh = () => {};
    dataFile.flowElement = engine;
    engine.dataFile = dataFile;
    dataFile.refresh = () => {};
    dataFile.getNextUpdate = () => new Date();
    return engine;
  };

  const builderFor = (engine) => new PipelineBuilder({
    addJavaScriptBuilder: false, useSetHeaderProperties: false
  }).add(engine);

  test('has ended once buildAsync gives the Pipeline', async () => {
    await builderFor(engineFor(await answerWith(200, 'version 2')))
      .buildAsync();
    expect(fs.readFileSync(file, 'utf8')).toBe('version 2');
  });

  test('fails buildAsync with its error', async () => {
    const error = await rejection(
      builderFor(engineFor(await answerWith(403))).buildAsync());
    expect(error).toBeInstanceOf(DataUpdateError);
    expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_ERR_403_FORBIDDEN);
  });

  test('fails buildAsync where another check of the data file is running',
    async () => {
      const engine = engineFor(await answerWith(304));
      const service = new DataFileUpdateService();
      const register = service.registerDataFile;
      service.registerDataFile = function (dataFile) {
        dataFile.updating = true;
        return register.call(this, dataFile);
      };
      const error = await rejection(new PipelineBuilder({
        addJavaScriptBuilder: false,
        useSetHeaderProperties: false,
        dataFileUpdateService: service
      }).add(engine).buildAsync());
      expect(error.message).toBe('Update on startup failed for start-up ' +
        'with status In Progress. See log for details');
    });

  test('is logged for a data file registered after buildAsync', async () => {
    const pipeline = await builderFor(engineFor(await answerWith(304)))
      .buildAsync();
    const logged = new Promise((resolve) => pipeline.on('error', resolve));
    const later = engineFor(await answerWith(403)).dataFile;
    pipeline.dataFileUpdateService.registerDataFile(later);
    expect(await logged).toContain('Access denied');
  });

  test('leaves no timer and no watcher where buildAsync fails', async () => {
    // One data file fails. The other is watched, and its own check ends
    // after the build has failed.
    let answerOther;
    const asked = new Promise((resolve) => { answerOther = resolve; });
    const watched = [];
    const watch = fs.watch;
    jest.spyOn(fs, 'watch').mockImplementation((...args) => {
      const watcher = watch(...args);
      jest.spyOn(watcher, 'close');
      watched.push(watcher);
      return watcher;
    });
    const options = { autoUpdate: true, fileSystemWatcher: true };
    const refused = engineFor(await answerWith(403), options);
    const other = engineFor(await serve((request, response) =>
      answerOther(response)), options);
    other.dataKey = 'other';
    const polled = engineFor('http://192.0.2.1/data',
      { autoUpdate: true, updateOnStart: false, fileSystemWatcher: false });
    polled.dataKey = 'polled';
    const missing = engineFor(await answerWith(304), {
      ...options, updateOnStart: false, path: path.join(folder, 'missing')
    });
    missing.dataKey = 'missing';
    const engines = [refused, other, polled, missing];

    const error = await rejection(engines.slice(1)
      .reduce((builder, engine) => builder.add(engine), builderFor(refused))
      .buildAsync());
    expect(error.status).toBe(AutoUpdateStatus.AUTO_UPDATE_ERR_403_FORBIDDEN);
    expect(watched).toHaveLength(2);
    watched.forEach((watcher) => expect(watcher.close).toHaveBeenCalled());

    const response = await asked;
    response.statusCode = 304;
    response.end();
    while (other.dataFile.updating) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(engines.map(({ dataFile }) => dataFile.pollingTimer))
      .toEqual([undefined, undefined, undefined, undefined]);
  });

  test('goes on for a Pipeline that shares the engine with a failed build',
    async () => {
      const watch = fs.watch;
      const watched = [];
      jest.spyOn(fs, 'watch').mockImplementation((...args) => {
        const watcher = watch(...args);
        jest.spyOn(watcher, 'close');
        watched.push(watcher);
        return watcher;
      });
      const engine = engineFor(await answerWith(304),
        { autoUpdate: true, fileSystemWatcher: true });
      const running = await builderFor(engine).buildAsync();
      const refused = engineFor(await answerWith(403),
        { fileSystemWatcher: false });
      refused.dataKey = 'refused';
      await rejection(builderFor(engine).add(refused).buildAsync());

      expect(watched.map((watcher) => watcher.close.mock.calls.length > 0))
        .toEqual([false, true]);
      // The next check is one of the running Pipeline's own.
      const { dataFile } = engine;
      const checks = [];
      jest.spyOn(running.dataFileUpdateService, 'updateDataFile')
        .mockImplementation((checked) => checks.push(checked));
      expect(dataFile.pollingTimer).toBeDefined();
      dataFile.pollingTimer._onTimeout();
      clearTimeout(dataFile.pollingTimer);
      expect(checks).toEqual([dataFile]);
      watched.forEach((watcher) => watcher.close());
    });

  test('goes on where the failed build uses the same update service',
    async () => {
      const service = new DataFileUpdateService();
      const builder = (engine) => new PipelineBuilder({
        addJavaScriptBuilder: false,
        useSetHeaderProperties: false,
        dataFileUpdateService: service
      }).add(engine);
      const engine = engineFor(await answerWith(304), { autoUpdate: true });
      await builder(engine).buildAsync();
      const refused = engineFor(await answerWith(403));
      refused.dataKey = 'refused';
      await rejection(builder(engine).add(refused).buildAsync());
      expect(engine.dataFile.pollingTimer).toBeDefined();
      clearTimeout(engine.dataFile.pollingTimer);
    });

  describe('of an engine in two builds at once', () => {
    // Starts two builds with the same engine. Each has an engine of its own
    // too, and fails when that one is refused.
    const shared = () => engineFor('http://192.0.2.1/data',
      { autoUpdate: true, updateOnStart: false });
    const twoBuilds = async (settings = {}, engine = shared()) => {
      const builds = [];
      for (const dataKey of ['earlier', 'later']) {
        const build = {};
        const answer = new Promise((resolve) => { build.end = resolve; });
        const own = engineFor(await serve((request, response) => {
          answer.then((status) => {
            response.statusCode = status;
            response.end();
          });
        }));
        own.dataKey = dataKey;
        const pipelines = new PipelineBuilder({
          addJavaScriptBuilder: false,
          useSetHeaderProperties: false,
          ...settings
        });
        build.ended = pipelines.add(engine).add(own).buildAsync();
        build.ended.catch(() => {});
        builds.push(build);
      }
      return { dataFile: engine.dataFile, builds };
    };

    // Runs the timer now, and gives the services that made a check for it.
    const checkedBy = (dataFile, pipelines) => {
      const services = pipelines.map((pipeline) =>
        pipeline.dataFileUpdateService);
      const checks = [];
      services.forEach((service, index) =>
        jest.spyOn(service, 'updateDataFile')
          .mockImplementation(() => checks.push(index)));
      const timer = dataFile.pollingTimer;
      expect(timer).toBeDefined();
      timer._onTimeout();
      clearTimeout(timer);
      return checks;
    };

    test.each([['earlier', 0], ['later', 1]])(
      'goes on for the other where the %s fails', async (name, fails) => {
        const { dataFile, builds } = await twoBuilds();
        builds[fails].end(403);
        await rejection(builds[fails].ended);
        builds[1 - fails].end(304);
        const pipeline = await builds[1 - fails].ended;
        expect(checkedBy(dataFile, [pipeline])).toEqual([0]);
      });

    test.each([['earlier', 0], ['later', 1]])(
      'goes on where both use one update service and the %s fails',
      async (name, fails) => {
        const dataFileUpdateService = new DataFileUpdateService();
        const { dataFile, builds } = await twoBuilds(
          { dataFileUpdateService });
        builds[fails].end(403);
        await rejection(builds[fails].ended);
        builds[1 - fails].end(304);
        const pipeline = await builds[1 - fails].ended;
        expect(checkedBy(dataFile, [pipeline])).toEqual([0]);
      });

    test.each([['earlier', 0], ['later', 1]])(
      'ends where both fail, the %s first', async (name, first) => {
        const { dataFile, builds } = await twoBuilds();
        for (const build of [builds[first], builds[1 - first]]) {
          build.end(403);
          await rejection(build.ended);
        }
        expect(dataFile.pollingTimer).toBeUndefined();
      });

    test.each([['earlier', 0], ['later', 1]])(
      'goes back to a running Pipeline where both fail, the %s first',
      async (name, first) => {
        const engine = shared();
        const running = await builderFor(engine).buildAsync();
        const { dataFile, builds } = await twoBuilds({}, engine);
        for (const build of [builds[first], builds[1 - first]]) {
          build.end(403);
          await rejection(build.ended);
        }
        expect(checkedBy(dataFile, [running])).toEqual([0]);
      });

    test('leaves the timer of the later where the earlier fails',
      async () => {
        const { dataFile, builds } = await twoBuilds();
        const timer = dataFile.pollingTimer;
        builds[0].end(403);
        await rejection(builds[0].ended);
        expect(dataFile.pollingTimer).toBe(timer);
        builds[1].end(304);
        await builds[1].ended;
        clearTimeout(timer);
      });
  });

  // The build that fails sets the timer again for the running Pipeline.
  test('goes on where a build fails while the shared data file is checked',
    async () => {
      // The first check is answered, and the second waits.
      const notModified = (response) => {
        response.statusCode = 304;
        response.end();
      };
      let answer = notModified;
      const engine = engineFor(
        await serve((request, response) => answer(response)),
        { autoUpdate: true });
      const running = await builderFor(engine).buildAsync();
      const { dataFile } = engine;
      clearTimeout(dataFile.pollingTimer);
      dataFile.pollingTimer = undefined;
      const asked = new Promise((resolve) => { answer = resolve; });
      const refused = engineFor(await answerWith(403));
      refused.dataKey = 'refused';
      await rejection(builderFor(engine).add(refused).buildAsync());

      notModified(await asked);
      while (dataFile.updating) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      const checks = jest.spyOn(running.dataFileUpdateService,
        'updateDataFile').mockImplementation(() => {});
      const timer = dataFile.pollingTimer;
      expect(timer).toBeDefined();
      timer._onTimeout();
      clearTimeout(timer);
      expect(checks).toHaveBeenCalledTimes(1);
    });

  test('watches a data file once however often it is registered', async () => {
    const watch = jest.spyOn(fs, 'watch');
    const engine = engineFor('http://192.0.2.1/data',
      { updateOnStart: false, fileSystemWatcher: true });
    const service = new DataFileUpdateService();
    const { dataFile } = engine;
    service.registerDataFile(dataFile);
    service.registerDataFile(dataFile);
    expect(watch).toHaveBeenCalledTimes(1);
    watch.mock.results.forEach(({ value }) => value.close());
  });

  test.each([
    ['its path has changed', (dataFile) => {
      dataFile.path = path.join(folder, 'other.dat');
      fs.writeFileSync(dataFile.path, 'version 1');
    }],
    ['another file is at its path', (dataFile) => {
      const other = path.join(folder, 'other.dat');
      fs.writeFileSync(other, 'version 1');
      fs.renameSync(other, dataFile.path);
    }],
    ['the file is deleted and written again', (dataFile) => {
      // The new file can have the number of the old, and times move in steps,
      // so it is written until one of them has changed. Where neither does,
      // the test fails rather than going on for ever.
      const made = () => {
        const { ino, birthtimeNs } =
          fs.statSync(dataFile.path, { bigint: true });
        return `${ino} ${birthtimeNs}`;
      };
      const before = made();
      for (let i = 0; i < 10000 && made() === before; i++) {
        fs.unlinkSync(dataFile.path);
        fs.writeFileSync(dataFile.path, 'version 1');
      }
    }]
  ])('watches a data file anew where %s', (name, change) => {
    const watch = jest.spyOn(fs, 'watch');
    const engine = engineFor('http://192.0.2.1/data',
      { updateOnStart: false, fileSystemWatcher: true });
    const service = new DataFileUpdateService();
    const { dataFile } = engine;
    service.registerDataFile(dataFile);
    const [{ value: first }] = watch.mock.results;
    const closed = jest.spyOn(first, 'close');
    change(dataFile);
    service.registerDataFile(dataFile);
    expect(watch.mock.calls.map(([file]) => file).slice(1))
      .toEqual([dataFile.path]);
    expect(closed).toHaveBeenCalledTimes(1);
    watch.mock.results[1].value.close();
  });

  test('leaves no timer where the build itself throws', async () => {
    const engine = engineFor('http://192.0.2.1/data',
      { autoUpdate: true, updateOnStart: false });
    const refuses = engineFor('http://192.0.2.1/data',
      { updateOnStart: false });
    refuses.dataKey = 'refuses';
    refuses.registrationCallbacks.push(() => {
      expect(engine.dataFile.pollingTimer).toBeDefined();
      throw new Error('refused');
    });
    const error = await rejection(
      builderFor(engine).add(refuses).buildAsync());
    expect(error.message).toBe('refused');
    expect(engine.dataFile.pollingTimer).toBeUndefined();
  });

  test('is made again where the engine is used in a later build', async () => {
    let status = 403;
    const engine = engineFor(await serve((request, response) => {
      response.statusCode = status;
      response.end();
    }), { autoUpdate: true });
    await rejection(builderFor(engine).buildAsync());
    status = 304;
    await builderFor(engine).buildAsync();
    expect(engine.dataFile.pollingTimer).toBeDefined();
    clearTimeout(engine.dataFile.pollingTimer);
  });

  test('is logged where the Pipeline was built with build', async () => {
    const pipeline = builderFor(engineFor(await answerWith(403))).build();
    const logged = await new Promise((resolve) =>
      pipeline.on('error', resolve));
    expect(logged).toMatch(/^Error during check for data update\. /);
    expect(logged).toContain('Access denied');
  });
});
