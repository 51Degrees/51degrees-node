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
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const net = require('net');

const DataFileUpdateService = require(
  path.resolve(__dirname, '..', 'dataFileUpdateService'));
const AutoUpdateStatus = require(
  path.resolve(__dirname, '..', 'autoUpdateStatus'));
const Pipeline = require(
  path.resolve(__dirname, '..', '..', 'fiftyone.pipeline.core', 'pipeline'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A refresh from a file that was written is tried 10 times 200 ms apart
// before it fails, so a test of a failed refresh takes about two seconds
// longer than the five Jest allows by default.
const FailedRefreshTestMilliseconds = 15000;

// How long a test waits for the file watcher to see a change, and how often
// it looks.
const WatcherEventMilliseconds = 10000;
const WatcherPollMilliseconds = 50;
const WatcherTestMilliseconds = WatcherEventMilliseconds + 5000;

// A new folder holding a data file at version 1.
const newDataFile = (prefix) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const file = path.join(folder, 'data.dat');
  fs.writeFileSync(file, 'version 1');
  return { folder, file };
};

// The services whose events the running test waits for. A watcher holds its
// service weakly, as the Pipeline keeps it for as long as it's in use. Without
// one, a service could be collected before the event came.
const inUse = new Set();
const hold = (updateService) => {
  inUse.add(updateService);
  return updateService;
};
afterEach(() => inUse.clear());

// Stands in for an engine that keeps the data it has when a refresh fails.
// The refresh fails if the file does not start with 'version'.
const standInDataFile = (file) => ({
  path: file,
  autoUpdate: false,
  updateOnStart: false,
  attemptedDownload: false,
  updating: false,
  flowElement: { dataKey: 'testEngine' },
  data: fs.readFileSync(file, 'utf8'),
  finished: false,
  refresh: function () {
    if (this.finished) {
      return;
    }
    const content = fs.readFileSync(file, 'utf8');
    if (!content.startsWith('version')) {
      throw new Error('The data file cannot be used.');
    }
    this.data = content;
  }
});

// Resolves at the first updateComplete event with the status given.
const next = (updateService, status) => new Promise((resolve) => {
  hold(updateService).on('updateComplete', function (completed) {
    if (completed === status) {
      resolve();
    }
  });
});

// Keeps each updateComplete status in the order it was emitted.
const recordStatuses = (updateService) => {
  const statuses = [];
  hold(updateService).on('updateComplete', (status) => statuses.push(status));
  return statuses;
};

// Answers every request with the status and body given. The response ends a
// moment after its body, because the update route reads the download when
// the response ends rather than when the file is written.
const serve = (status, body) => new Promise((resolve) => {
  const server = http.createServer((request, response) => {
    response.statusCode = status;
    response.write(body);
    setTimeout(() => response.end(), 100);
  });
  server.listen(0, '127.0.0.1', () => resolve(server));
});

const stop = (server) => {
  server.closeAllConnections();
  server.close();
};

// Points the data file's update route at the server given.
const downloadFrom = (dataFile, server, folder) => Object.assign(dataFile, {
  updateUrl: 'http://127.0.0.1:' + server.address().port + '/datafile',
  verifyIfModifiedSince: false,
  verifyMD5: false,
  decompress: false,
  tempDataDirectory: folder,
  identifier: 'download'
});

// Resolves once the update route has removed its download, which is the last
// step of the route, and the callback of that removal has run. To be called
// before the update starts.
const downloadRemoved = () => new Promise((resolve) => {
  const unlink = fs.unlink;
  const spy = jest.spyOn(fs, 'unlink').mockImplementation((name, callback) =>
    unlink.call(fs, name, (err) => {
      spy.mockRestore();
      callback(err);
      resolve();
    }));
});

// Keeps the listener that fs.watch is given, so that a test raises the event
// of a change itself. fs.watch can miss a change made straight after it
// starts, on macOS in particular, and doesn't say when it's ready.
const holdWatcher = () => {
  const listeners = [];
  const spy = jest.spyOn(fs, 'watch').mockImplementation(
    (watchedPath, options, listener) => {
      listeners.push(listener);
      return { on: () => {}, close: () => {} };
    });
  return {
    changed: () => listeners.forEach((listener) => listener('change')),
    restore: () => spy.mockRestore()
  };
};

/**
 * A request that fails at the connection level (for example reset by
 * the server) must report the failure through the updateComplete event
 * rather than crashing the process with an unhandled 'error' event.
 */
test('data file update connection failure emits updateComplete', done => {
  // A server that accepts the connection and immediately destroys the
  // socket, so the client receives a reset instead of a response.
  const server = net.createServer(function (socket) {
    socket.destroy();
  });

  server.listen(0, '127.0.0.1', function () {
    const port = server.address().port;

    const updateService = new DataFileUpdateService({
      log: function () {}
    });

    // Minimal stand-in for a DataFile. autoUpdate false keeps
    // checkNextUpdate from scheduling a retry timer after the failure.
    const dataFile = {
      updateUrl: 'http://127.0.0.1:' + port + '/datafile',
      verifyIfModifiedSince: false,
      autoUpdate: false,
      updateOnStart: false,
      attemptedDownload: false,
      updating: false,
      flowElement: { dataKey: 'testEngine' }
    };

    updateService.once('updateComplete', function (status, file) {
      server.close(function () {
        expect(status).toBe(AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
        expect(file).toBe(dataFile);
        expect(file.updating).toBe(false);
        done();
      });
    });

    updateService.updateDataFile(dataFile);
  });
});

/**
 * A refresh that fails on the file watcher route must be logged and reported
 * through the updateComplete event, as on the update route, rather than
 * thrown, which ends the process. The watcher must then pick up a later good
 * file.
 */
test('file watcher keeps watching after a failed refresh', async () => {
  const watcher = holdWatcher();
  const { folder, file } = newDataFile('watcher-');
  const logs = [];
  const updateService = new DataFileUpdateService({
    log: function (level, message) {
      logs.push({ level, message });
    }
  });
  const dataFile = Object.assign(standInDataFile(file),
    { fileSystemWatcher: true });

  try {
    updateService.registerDataFile(dataFile);

    const failed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    fs.writeFileSync(file, 'unusable');
    watcher.changed();
    await failed;
    expect(dataFile.data).toBe('version 1');
    const error = logs.find((log) => log.level === 'error');
    expect(error.message).toBe('Error during check for data update. Error detail: ' +
      'An error occurred when applying a data ' +
      "update to engine 'testEngine' after 10 tries. Error detail: The data " +
      'file cannot be used.');

    const refreshed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    fs.writeFileSync(file, 'version 2');
    watcher.changed();
    await refreshed;
    expect(dataFile.data).toBe('version 2');
  } finally {
    watcher.restore();
    dataFile.finished = true;
    fs.rmSync(folder, { recursive: true, force: true });
  }
}, FailedRefreshTestMilliseconds);

/**
 * Every check is reported, and a file watcher event that arrives while the
 * data file is being updated finds nothing left to do. It does not refresh
 * the data file, and it is reported as in progress once the update under
 * way has reported its own result to every listener. A report made while
 * the data file is still updating leaves it held.
 */
test('file watcher reports an event that arrives during an update after ' +
  'the update', async () => {
  const { file } = newDataFile('watcher-busy-');
  const updateService = new DataFileUpdateService({ log: () => {} });
  const dataFile = Object.assign(standInDataFile(file),
    { fileSystemWatcher: true });
  const statuses = recordStatuses(updateService);

  try {
    updateService.registerDataFile(dataFile);

    // The file is written again at each look, because fs.watch can miss a
    // change made straight after it starts, on macOS in particular.
    dataFile.updating = true;
    for (let waited = 0; !(dataFile.heldWatcherEvents > 0);
      waited += WatcherPollMilliseconds) {
      if (waited > WatcherEventMilliseconds) {
        throw new Error('The file watcher saw no change');
      }
      fs.writeFileSync(file, 'version 2');
      await sleep(WatcherPollMilliseconds);
    }
    expect(statuses).toEqual([]);
    expect(dataFile.data).toBe('version 1');

    // A second check while the update is under way is reported straight
    // away, and the watcher event stays held.
    expect(updateService.updateDataFile(dataFile)).toBe(false);
    expect(statuses).toEqual([AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS]);
    const held = dataFile.heldWatcherEvents;
    expect(held).toBeGreaterThan(0);

    dataFile.updating = false;
    updateService.complete(dataFile, AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    expect(statuses).toEqual([
      AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS,
      AutoUpdateStatus.AUTO_UPDATE_SUCCESS
    ].concat(Array(held).fill(AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS)));
    expect(dataFile.heldWatcherEvents).toBe(0);
    expect(dataFile.data).toBe('version 1');
  } finally {
    dataFile.updating = false;
    dataFile.finished = true;
    fs.unlinkSync(file);
  }
}, WatcherTestMilliseconds);

/**
 * A listener that starts another check from an update's result, which ends
 * within its report, does not put the held watcher events ahead of that
 * result for the listeners after it. Every listener hears the result before
 * the held events.
 */
test('held watcher events follow the result for every listener when one ' +
  'starts a check that ends at once', () => {
  const updateService = new DataFileUpdateService({ log: () => {} });
  const dataFile = {
    autoUpdate: false,
    updating: false,
    heldWatcherEvents: 1,
    flowElement: { dataKey: 'testEngine' }
  };
  const first = [];
  const second = [];
  updateService.on('updateComplete', (status) => {
    first.push(status);
    if (status === AutoUpdateStatus.AUTO_UPDATE_SUCCESS) {
      // No update URL, so the check ends as not needed within this call.
      updateService.updateDataFile(dataFile);
    }
  });
  updateService.on('updateComplete', (status) => second.push(status));

  updateService.complete(dataFile, AutoUpdateStatus.AUTO_UPDATE_SUCCESS);

  expect(first).toEqual([
    AutoUpdateStatus.AUTO_UPDATE_SUCCESS,
    AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED,
    AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS
  ]);
  expect(second).toEqual([
    AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED,
    AutoUpdateStatus.AUTO_UPDATE_SUCCESS,
    AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS
  ]);
  expect(dataFile.heldWatcherEvents).toBe(0);
});

/**
 * With a pipeline that has no 'error' listener, a refresh that fails on the
 * file watcher route is written to the console rather than thrown, and the
 * watcher picks up a later good file.
 */
test('file watcher with no error listener writes a failed refresh to the ' +
  'console', async () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const watcher = holdWatcher();
  const { folder, file } = newDataFile('watcher-');
  const updateService = new DataFileUpdateService(new Pipeline([]));
  const dataFile = Object.assign(standInDataFile(file),
    { fileSystemWatcher: true });

  try {
    updateService.registerDataFile(dataFile);

    const failed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    fs.writeFileSync(file, 'unusable');
    watcher.changed();
    await failed;
    expect(dataFile.data).toBe('version 1');
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Error detail: The data file cannot be used.'));

    const refreshed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    fs.writeFileSync(file, 'version 2');
    watcher.changed();
    await refreshed;
    expect(dataFile.data).toBe('version 2');
  } finally {
    watcher.restore();
    dataFile.finished = true;
    fs.rmSync(folder, { recursive: true, force: true });
    consoleError.mockRestore();
  }
}, FailedRefreshTestMilliseconds);

/**
 * With an 'error' listener, a refresh that fails on the file watcher route
 * goes to the listener and nothing is written to the console.
 */
test('file watcher with an error listener reports a failed refresh to it',
  async () => {
    const consoleError = jest.spyOn(console, 'error')
      .mockImplementation(() => {});
    const watcher = holdWatcher();
    const { folder, file } = newDataFile('watcher-');
    const pipeline = new Pipeline([]);
    const heard = [];
    pipeline.on('error', (message) => heard.push(message));
    const updateService = new DataFileUpdateService(pipeline);
    const dataFile = Object.assign(standInDataFile(file),
      { fileSystemWatcher: true });

    try {
      updateService.registerDataFile(dataFile);

      const failed = next(updateService,
        AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
      fs.writeFileSync(file, 'unusable');
      watcher.changed();
      await failed;
      expect(heard[0]).toContain(
        'Error detail: The data file cannot be used.');
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      watcher.restore();
      dataFile.finished = true;
      fs.rmSync(folder, { recursive: true, force: true });
      consoleError.mockRestore();
    }
  }, FailedRefreshTestMilliseconds);

/**
 * A download the server refuses is logged as an error, in the words the
 * Errors table of the data update page of the specification gives, and
 * nothing is thrown.
 */
test('update route reports a refused download as an error', async () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { folder, file } = newDataFile('update-');
  const server = await serve(403, 'refused');
  const pipeline = new Pipeline([]);
  const errors = [];
  pipeline.on('error', (message) => errors.push(message));
  const updateService = new DataFileUpdateService(pipeline);
  const dataFile = downloadFrom(standInDataFile(file), server, folder);

  try {
    const refused = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_ERR_403_FORBIDDEN);
    updateService.updateDataFile(dataFile);
    await refused;
    expect(errors.some((message) => message.includes(
      "Access denied to data update service at '" + dataFile.updateUrl +
      "' for engine 'testEngine'"))).toBe(true);
    expect(consoleError).not.toHaveBeenCalled();
    expect(dataFile.updating).toBe(false);
  } finally {
    stop(server);
    fs.rmSync(folder, { recursive: true, force: true });
    consoleError.mockRestore();
  }
});

/**
 * With a pipeline that has no 'error' listener, a refresh that fails on the
 * update route is written to the console rather than thrown, the data in use
 * is kept, and no success is reported after the failure.
 */
test('update route with no error listener writes a failed refresh to the ' +
  'console', async () => {
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  const { folder, file } = newDataFile('update-');
  const server = await serve(200, 'unusable');
  const updateService = new DataFileUpdateService(new Pipeline([]));
  const statuses = recordStatuses(updateService);
  const dataFile = downloadFrom(standInDataFile(file), server, folder);

  try {
    const failed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    const removed = downloadRemoved();
    updateService.updateDataFile(dataFile);
    await failed;
    await removed;
    expect(statuses).toEqual([AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED]);
    expect(dataFile.data).toBe('version 1');
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Error detail: The data file cannot be used.'));
  } finally {
    stop(server);
    fs.rmSync(folder, { recursive: true, force: true });
    consoleError.mockRestore();
  }
}, FailedRefreshTestMilliseconds);

/**
 * A refresh that fails on the update route is reported to an 'error'
 * listener, and no success is reported after it.
 */
test('update route reports a failed refresh with no success after it',
  async () => {
    const consoleError = jest.spyOn(console, 'error')
      .mockImplementation(() => {});
    const { folder, file } = newDataFile('update-');
    const server = await serve(200, 'unusable');
    const pipeline = new Pipeline([]);
    const heard = [];
    pipeline.on('error', (message) => heard.push(message));
    const updateService = new DataFileUpdateService(pipeline);
    const statuses = recordStatuses(updateService);
    const dataFile = downloadFrom(standInDataFile(file), server, folder);

    try {
      const failed = next(updateService,
        AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
      const removed = downloadRemoved();
      updateService.updateDataFile(dataFile);
      await failed;
      await removed;
      expect(statuses).toEqual([AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED]);
      expect(heard[0]).toContain(
        'Error detail: The data file cannot be used.');
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      stop(server);
      fs.rmSync(folder, { recursive: true, force: true });
      consoleError.mockRestore();
    }
  }, FailedRefreshTestMilliseconds);

/**
 * A good file on the update route is loaded and reported as a success.
 */
test('update route reports a good file as a success', async () => {
  const { folder, file } = newDataFile('update-');
  const server = await serve(200, 'version 2');
  const updateService = new DataFileUpdateService(new Pipeline([]));
  const statuses = recordStatuses(updateService);
  const dataFile = downloadFrom(standInDataFile(file), server, folder);

  try {
    const refreshed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    updateService.updateDataFile(dataFile);
    await refreshed;
    expect(statuses).toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
    expect(dataFile.data).toBe('version 2');
  } finally {
    stop(server);
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

// Registers, with a new update service, a data file that is watched for
// changes and one that waits about an hour for its next update, and keeps
// none of them. The wait is on fake timers, so that it never runs and does not
// keep the process alive.
const registerAndDrop = (file) => {
  const updateService = new DataFileUpdateService({ log: function () {} });
  const watched = Object.assign(standInDataFile(file),
    { fileSystemWatcher: true });
  const scheduled = Object.assign(standInDataFile(file), {
    autoUpdate: true,
    pollingInterval: 60,
    updateTimeMaximumRandomisation: 1,
    getNextUpdate: () => new Date()
  });
  jest.useFakeTimers();
  try {
    updateService.registerDataFile(watched);
    updateService.registerDataFile(scheduled);
  } finally {
    jest.useRealTimers();
  }
  return [new WeakRef(watched), new WeakRef(scheduled)];
};

/**
 * Neither the file watcher nor the timer for the next update keeps a data file
 * alive once the application has dropped it and its update service, because
 * a data file keeps its engine, and so the engine's native memory, alive.
 * Needs node --expose-gc, which the unit-test script passes. A WeakRef tells,
 * because in Node.js 22 and 24 a FinalizationRegistry of another suite can stop
 * the callbacks of every one in the process.
 */
test('watched and scheduled data files can be collected once dropped',
  async () => {
    const { file } = newDataFile('collected-');
    const dropped = registerAndDrop(file);
    const collected = () =>
      dropped.filter((reference) => reference.deref() === undefined).length;

    for (let i = 0; i < 20 && collected() < 2; i++) {
      // An object a WeakRef was asked for is kept until the task ends.
      await sleep(1);
      global.gc();
      await sleep(50);
    }

    // The folder is left in place, as in the watcher tests above.
    expect(collected()).toBe(2);
  });

// True where a watcher of the path sees a change to the file. fs.watch
// follows a symbolic link on every system but Windows, where a watcher of a
// link sees only the link.
const sees = (watchedPath, changed) =>
  (process.platform !== 'win32' ||
    !fs.lstatSync(watchedPath).isSymbolicLink()) &&
  fs.realpathSync(watchedPath) === fs.realpathSync(changed);

// Keeps the paths fs.watch is given and the listener for each, while the
// watchers still work, so that a test can raise an event on every watcher
// that sees a change to a file, as the change does.
const spyOnWatch = () => {
  const watched = [];
  const watch = fs.watch;
  const spy = jest.spyOn(fs, 'watch').mockImplementation(
    (watchedPath, options, listener) => {
      watched.push({ path: watchedPath, listener });
      return watch(watchedPath, options, listener);
    });
  return {
    spy,
    paths: () => watched.map((watcher) => watcher.path),
    raise: (changed) => watched
      .filter((watcher) => sees(watcher.path, changed))
      .forEach((watcher) => watcher.listener('change'))
  };
};

// Raises one event on every watcher that sees a change to the file, and
// resolves with the statuses reported once the refresh it starts has ended.
const reportsOfOneChange = async (updateService, watch, changed) => {
  const statuses = recordStatuses(updateService);
  const refreshed = next(updateService, AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
  watch.raise(changed);
  await refreshed;
  // Any report still to come from the same change arrives by then.
  await sleep(500);
  return statuses;
};

/**
 * A data file in a folder that is a symbolic link, as the temporary folder
 * is on macOS, is not a link itself, so it has one watcher, and one change
 * is reported once.
 */
test('file watcher watches a data file in a linked folder once', async () => {
  const { folder, file } = newDataFile('watcher-folder-');
  const linkedFolder = folder + '-link';
  fs.symlinkSync(folder, linkedFolder, 'dir');
  const linked = path.join(linkedFolder, path.basename(file));
  const watch = spyOnWatch();
  const updateService = new DataFileUpdateService({ log: () => {} });
  const dataFile = Object.assign(standInDataFile(linked),
    { fileSystemWatcher: true });
  // The file changes before it is watched, so that only the events the
  // test raises report it.
  fs.writeFileSync(file, 'version 2');

  try {
    updateService.registerDataFile(dataFile);
    expect(watch.paths()).toEqual([linked]);

    expect(await reportsOfOneChange(updateService, watch, linked))
      .toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
    expect(dataFile.data).toBe('version 2');
  } finally {
    watch.spy.mockRestore();
    // The folders are left in place, as in the watcher tests above.
    dataFile.finished = true;
  }
});

/**
 * A data file whose path is a symbolic link, here to another link, has the
 * file at the end of the links watched, because on Windows fs.watch watches
 * the folder of the path and so misses a change to the file. There the
 * link is watched as well. One change is reported once, and a change to
 * the file is applied.
 */
test('file watcher watches the file a symbolic link points to', async () => {
  const { folder, file } = newDataFile('watcher-link-');
  const middle = path.join(folder, 'middle.dat');
  fs.symlinkSync(file, middle, 'file');
  const link = path.join(folder, 'link.dat');
  fs.symlinkSync(middle, link, 'file');
  const watch = spyOnWatch();
  const updateService = new DataFileUpdateService({ log: () => {} });
  const dataFile = Object.assign(standInDataFile(link),
    { fileSystemWatcher: true });
  // The file changes before it is watched, so that only the events the
  // test raises report it.
  fs.writeFileSync(file, 'version 2');

  try {
    updateService.registerDataFile(dataFile);
    const target = fs.realpathSync(file);
    expect(watch.paths()).toEqual(
      process.platform === 'win32' ? [target, link] : [target]);

    expect(await reportsOfOneChange(updateService, watch, file))
      .toEqual([AutoUpdateStatus.AUTO_UPDATE_SUCCESS]);
    expect(dataFile.data).toBe('version 2');

    // On macOS fs.watch can miss a change made straight after it starts, so
    // the file is written again at each look until the watcher sees it, the
    // way the busy watcher test waits for a change.
    const refreshed = next(updateService,
      AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
    for (let waited = 0; dataFile.data !== 'version 3';
      waited += WatcherPollMilliseconds) {
      if (waited > WatcherEventMilliseconds) {
        throw new Error('The file watcher saw no change');
      }
      fs.writeFileSync(file, 'version 3');
      await sleep(WatcherPollMilliseconds);
    }
    await refreshed;
    expect(dataFile.data).toBe('version 3');
  } finally {
    watch.spy.mockRestore();
    // The folder is left in place, as in the watcher tests above.
    dataFile.finished = true;
  }
}, WatcherTestMilliseconds);
