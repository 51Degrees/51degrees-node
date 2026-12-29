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

// Watching a file can stop with an error of the operating system. Windows
// gives one where the folder that holds the file is removed. The error is
// logged, and never ends the process.

const fs = require('fs');
const os = require('os');
const path = require('path');

const DataFileUpdateService = require('../dataFileUpdateService');

let folder;
let file;
let watchers;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-error-'));
  file = path.join(folder, 'data.dat');
  fs.writeFileSync(file, 'version 1');
  watchers = [];
  const watch = fs.watch;
  jest.spyOn(fs, 'watch').mockImplementation((...args) => {
    const watcher = watch(...args);
    jest.spyOn(watcher, 'close');
    watchers.push(watcher);
    return watcher;
  });
});

afterEach(() => {
  watchers.forEach((watcher) => watcher.close());
  jest.restoreAllMocks();
  fs.rmSync(folder, { recursive: true, force: true });
});

const register = () => {
  const errors = [];
  const warnings = [];
  const service = new DataFileUpdateService({
    log: (level, message) => {
      if (level === 'error') {
        errors.push(message);
      } else if (level === 'warn') {
        warnings.push(message);
      }
    }
  });
  const dataFile = {
    autoUpdate: false,
    updateOnStart: false,
    fileSystemWatcher: true,
    updating: false,
    identifier: 'test',
    flowElement: { dataKey: 'testEngine' },
    path: file
  };
  service.registerDataFile(dataFile);
  return { service, dataFile, errors, warnings };
};

const removed = () => Object.assign(
  new Error('EPERM: operation not permitted, watch'), { code: 'EPERM' });

test('an error of the watcher is logged and its watcher closed', () => {
  const { errors } = register();
  expect(watchers).toHaveLength(1);
  // An error event that nothing listens for is thrown.
  expect(() => watchers[0].emit('error', removed())).not.toThrow();
  expect(watchers[0].close).toHaveBeenCalled();
  expect(errors).toHaveLength(1);
  expect(errors[0]).toContain('testEngine');
  expect(errors[0]).toContain('EPERM');
});

test('the file is watched again when it is next registered', () => {
  const { service, dataFile, errors } = register();
  watchers[0].emit('error', removed());
  service.registerDataFile(dataFile);
  expect(watchers).toHaveLength(2);
  expect(watchers[1].close).not.toHaveBeenCalled();
  expect(errors).toHaveLength(1);
});

// Windows lets an account make links only where it's been given the right.
const canLink = (() => {
  const trial = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-link-'));
  try {
    fs.symlinkSync(path.join(trial, 'target'), path.join(trial, 'link'));
    return true;
  } catch (e) {
    // Any other error is for the tests that make a link to report.
    return e.code !== 'EPERM';
  } finally {
    fs.rmSync(trial, { recursive: true, force: true });
  }
})();
const linkTest = canLink ? test : test.skip;

// Puts a link in the place of the file, and runs the body as Windows, the only
// system that needs a watcher for the link and one for the file it points to.
// The body is given the paths in the order they are watched.
const withLink = (body) => {
  const target = path.join(folder, 'target.dat');
  fs.renameSync(file, target);
  fs.symlinkSync(target, file);
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  try {
    body([fs.realpathSync(target), file]);
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
};

linkTest.each([
  ['the file a link points to', 0],
  ['the link itself', 1]
])('the other is still watched when watching %s fails', (name, lost) => {
  withLink((paths) => {
    const { errors, warnings } = register();
    expect(watchers).toHaveLength(2);
    watchers[lost].emit('error', removed());
    expect(watchers[1 - lost].close).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('EPERM');
    expect(warnings[0]).toContain(`'${paths[lost]}'`);
    expect(warnings[0]).not.toContain(paths[1 - lost]);
    // Only when nothing is left is the file no longer watched.
    watchers[1 - lost].emit('error', removed());
    expect(errors).toHaveLength(1);
    expect(warnings).toHaveLength(1);
  });
});

linkTest('the lost one is watched again when the file is next registered', () => {
  withLink(() => {
    const { service, dataFile, errors, warnings } = register();
    watchers[0].emit('error', removed());
    service.registerDataFile(dataFile);
    expect(watchers).toHaveLength(4);
    expect(watchers[1].close).toHaveBeenCalled();
    expect(watchers[2].close).not.toHaveBeenCalled();
    expect(watchers[3].close).not.toHaveBeenCalled();
    // An error of a watcher that has been replaced says nothing.
    watchers[1].emit('error', removed());
    expect(errors).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
});
