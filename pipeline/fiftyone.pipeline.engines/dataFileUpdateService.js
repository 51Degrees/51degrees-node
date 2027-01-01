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
const zlib = require('zlib');
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const url = require('url');
const querystring = require('querystring');
const EventEmitter = require('events');

const AutoUpdateStatus = require('./autoUpdateStatus');
const DataUpdateError = require('./dataUpdateError');
const { LicenseKeys } = require('fiftyone.pipeline.core');

const minToMs = (min) => min * 60000;

const DayMilliseconds = 86400000;

// The caller waiting for the check of a data file, being what the check's
// promise is settled with and the errors to give it in place of logging
// them. A data file whose check nobody waits for has no entry.
const callers = new WeakMap();

// The longest delay setTimeout accepts. A longer one fires straight away.
const MaximumTimerMilliseconds = 2147483647;

// A refresh from a file that was written is tried this many times, this far
// apart, before it is reported as failed, as the .NET service does, because
// the file may not be ready straight away. The message names the tries.
const RefreshTries = 10;
const RefreshRetryMilliseconds = 200;

// The file system watcher waits this long for a changed file to open for
// reading before it refreshes, trying this often, as the .NET service does,
// because the file may still be being copied.
const WatchedFileWaitMilliseconds = minToMs(10);
const WatchedFileRetryMilliseconds = 500;

// The most that is read of a response that lists the products of a license
// key. A list is a few hundred bytes for each product.
const MaximumProductListBytes = 65536;

// The responses that send a request on to another address, which a check
// follows itself, up to this many times. A redirect from https to http is
// not followed.
const RedirectStatuses = [301, 302, 303, 307, 308];
const MaximumRedirects = 20;

// How long a request waits for the data update service to send something,
// before its first byte and between one and the next. It is .NET's own limit
// for a request.
const ResponseIdleMilliseconds = 100 * 1000;

/**
 * The products a data update service lists for license keys that hold
 * several, from the AvailableUris of its response. Each is the value of the
 * Product parameter of a URI in the list. Only that value is read from a
 * URI, and a URI that names no product, or an entry that is not a string,
 * is ignored.
 *
 * @param {string} body the body of the response
 * @param {string} updateUrl the URL that was asked
 * @returns {string[] | undefined} the products in the order listed, or
 * undefined where the body is not JSON with an AvailableUris list
 */
const offeredProducts = function (body, updateUrl) {
  let uris;
  try {
    uris = JSON.parse(body).AvailableUris;
  } catch (e) {
    return undefined;
  }
  if (!Array.isArray(uris)) {
    return undefined;
  }
  const offered = [];
  for (const uri of uris) {
    if (typeof uri !== 'string') {
      continue;
    }
    let parsed;
    try {
      parsed = new url.URL(uri, updateUrl);
    } catch (e) {
      continue;
    }
    let product;
    for (const [name, value] of parsed.searchParams) {
      if (name.toLowerCase() === 'product') {
        product = value;
      }
    }
    if (product) {
      offered.push(product);
    }
  }
  return offered;
};

/**
 * The product a URL names in its Product parameter. A data file with a
 * configured product names it in its update URL, so every request for that
 * data file carries it.
 *
 * @param {url.URL} parsed the URL of a request
 * @returns {string} the product, or an empty string where the URL names
 * none
 */
const namedProduct = function (parsed) {
  let product = '';
  for (const [name, value] of parsed.searchParams) {
    if (name.toLowerCase() === 'product') {
      product = value;
    }
  }
  return product;
};

/**
 * The URL of a request with the product to ask for added, percent-encoded,
 * as the last parameter of its query. The rest of the URL is kept as it is
 * written, apart from a Product parameter the URL already has, which is
 * taken out so the product is named once. Such a parameter is empty, as
 * one with a value is a product named already.
 *
 * @param {string} updateUrl the URL of the first request
 * @param {string} product the product to ask for
 * @returns {string} the URL of the request that names the product
 */
const urlForProduct = function (updateUrl, product) {
  const hash = updateUrl.indexOf('#');
  const end = hash < 0 ? updateUrl.length : hash;
  const start = updateUrl.indexOf('?');
  const added = 'Product=' + encodeURIComponent(product);
  if (start < 0 || start > end) {
    return updateUrl.substring(0, end) + '?' + added +
      updateUrl.substring(end);
  }
  const query = updateUrl.substring(start + 1, end);
  const kept = query === ''
    ? []
    : query.split('&').filter((parameter) => querystring.unescape(
      parameter.split('=')[0]).toLowerCase() !== 'product');
  kept.push(added);
  return updateUrl.substring(0, start) + '?' + kept.join('&') +
    updateUrl.substring(end);
};

/**
 * The name of the engine a data file belongs to, for log messages.
 *
 * @param {DataFile} dataFile the data file
 * @returns {string} the engine's class name, or its data key where it has
 * no class of its own
 */
const engineName = function (dataFile) {
  const engine = dataFile.flowElement;
  if (!engine) {
    return String(dataFile.identifier);
  }
  const name = engine.constructor && engine.constructor.name;
  return name && name !== 'Object' ? name : String(engine.dataKey);
};

/**
 * The text of an error, for log messages.
 *
 * @param {*} error the error, or whatever was thrown
 * @returns {string} the message of the error
 */
const errorDetail = function (error) {
  return error && error.message ? error.message : String(error);
};

/**
 * A message in the words .NET uses, followed by the cause. .NET logs these
 * events with the exception attached, so the log says why the update
 * failed, and this puts the cause after the text in the same way.
 *
 * @param {string} text the message .NET writes
 * @param {*} error the error, or whatever was thrown
 * @returns {string} the message to log
 */
const withCause = function (text, error) {
  return text + (text.endsWith('.') ? ' ' : '. ') + 'Error detail: ' +
    errorDetail(error);
};

/**
 * The message for an error that has a row of its own in the specification's
 * table. .NET logs it as 'Error during check for data update' with the error
 * attached, the error carrying the row's text and then its cause, so those
 * follow the text in that order.
 *
 * @param {string} rowText the row's message
 * @param {*} [cause] the error that caused it, where there is one
 * @returns {string} the message to log
 */
const checkErrorText = function (rowText, cause) {
  const text = withCause('Error during check for data update', rowText);
  return cause === undefined ? text : withCause(text, cause);
};

/**
 * The words for an error with no message of its own.
 *
 * @param {DataFile} dataFile the data file the update was for
 * @returns {string} the words
 */
const unhandledRowText = function (dataFile) {
  return 'An unhandled error occurred while checking for ' +
    "automatic updates for engine '" + engineName(dataFile) + "'";
};

/**
 * The error a failed check gives its caller, with the message of the
 * specification's table and the cause. License keys are masked, as they are
 * in the log, and a cause that names one is replaced by its masked text.
 *
 * @param {string} text the message
 * @param {string} status the AutoUpdateStatus of the check
 * @param {*} [cause] the error behind it, where there is one
 * @returns {DataUpdateError} the error for the caller
 */
const errorForCaller = function (text, status, cause) {
  if (cause !== undefined) {
    const detail = errorDetail(cause);
    const masked = LicenseKeys.mask(detail);
    // The error of a URL that cannot be read also holds the URL.
    if (masked !== detail || (Object(cause) === cause && 'input' in cause)) {
      cause = new Error(masked);
    }
  }
  return new DataUpdateError(LicenseKeys.mask(text), status, cause);
};

/**
 * The message for an error with no message of its own, such as one an
 * update complete callback throws. .NET logs it as an unhandled error, in
 * these words, with the exception attached, so the cause follows the text.
 *
 * @param {DataFile} dataFile the data file the update was for
 * @param {*} error the error, or whatever was thrown
 * @returns {string} the message to log
 */
const unhandledErrorText = function (dataFile, error) {
  return withCause(unhandledRowText(dataFile), error);
};

/**
 * The words for a refresh that failed.
 *
 * @param {DataFile} dataFile the data file that was refreshed
 * @param {number | undefined} tries the tries made, or undefined where the
 * data was held in memory
 * @returns {string} the words
 */
const refreshRowText = function (dataFile, tries) {
  return 'An error occurred when applying a data update to ' +
    "engine '" + engineName(dataFile) + "'" +
    (tries === undefined ? '.' : ' after ' + tries + ' tries.');
};

/**
 * The message for a refresh that failed. Where the data came from a file
 * that was written it names the tries, as the .NET service does.
 *
 * @param {DataFile} dataFile the data file that was refreshed
 * @param {number | undefined} tries the tries made, or undefined where the
 * data was held in memory
 * @param {*} error the error the last try raised
 * @returns {string} the message to log
 */
const refreshErrorText = function (dataFile, tries, error) {
  return checkErrorText(refreshRowText(dataFile, tries), error);
};

/**
 * Gives a status to the listeners of 'updateComplete' and to the data
 * file's own onUpdateComplete function, if it has one. The status is
 * reported from timer, request and file system watcher callbacks, so a
 * callback that throws is logged rather than left uncaught, which would end
 * the process. The callbacks after it are not called, as the specification
 * and .NET have it. The raw listeners are called so that a 'once' listener
 * is removed as emit would remove it. Where a caller waits for the check,
 * the callback's error is the caller's.
 *
 * @param {DataFileUpdateService} service the update service
 * @param {DataFile} dataFile the data file the status is for
 * @param {string} status one of the AutoUpdateStatus values
 * @param {string} specified the status the specification gives, which is the
 * same status but for a download that could not be read or decompressed
 * @param {{callbackError: *}} [caller] the caller waiting for the check
 */
const report = function (service, dataFile, status, specified, caller) {
  try {
    for (const listener of service.eventEmitter.rawListeners('updateComplete')) {
      listener.call(service.eventEmitter, status, dataFile, specified);
    }
    if (typeof dataFile.onUpdateComplete === 'function') {
      dataFile.onUpdateComplete(status, specified);
    }
  } catch (e) {
    if (caller) {
      caller.callbackError =
        { text: unhandledRowText(dataFile), cause: e, unhandled: true };
      return;
    }
    service.log('error', unhandledErrorText(dataFile, e));
  }
};

/**
 * Settles the promise of a check once its status has been reported. A check
 * that failed gives the caller its first error. An error of a callback is
 * given where the check itself had none. The errors the caller does not get
 * are logged, so none is lost.
 *
 * @param {DataFileUpdateService} service the update service
 * @param {DataFile} dataFile the data file that was checked
 * @param {string} status the AutoUpdateStatus the check ended with
 * @param {object} caller the caller waiting for the check
 */
const settle = function (service, dataFile, status, caller) {
  const errors = caller.errors.slice();
  const succeeded = status === AutoUpdateStatus.AUTO_UPDATE_SUCCESS ||
    status === AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED;
  let given = succeeded ? undefined : errors.shift();
  if (caller.callbackError) {
    if (given === undefined) {
      given = caller.callbackError;
    } else {
      errors.push(caller.callbackError);
    }
  }
  errors.forEach((error) => service.log('error', error.unhandled
    ? unhandledErrorText(dataFile, error.cause)
    : checkErrorText(error.text, error.cause)));
  if (given === undefined) {
    caller.resolve(status);
  } else {
    caller.reject(errorForCaller(given.text, status, given.cause));
  }
};

/**
 * Refreshes the engine of a data file from the file just written to its
 * path, trying up to RefreshTries times, RefreshRetryMilliseconds apart.
 * Only the last failure is logged. A first try that works calls back before
 * this returns, unless the data file refreshes with refreshAsync, which lets
 * the Pipeline go on processing Flow Data until the refresh ends.
 *
 * @param {DataFileUpdateService} service the update service, which logs
 * @param {DataFile} dataFile the data file to refresh
 * @param {function(boolean): void} whenRefreshed given true if the refresh
 * worked
 */
const refreshFromFile = function (service, dataFile, whenRefreshed) {
  service.log('info', "Attempting to refresh Engine '" +
    engineName(dataFile) + "' with new data");
  let tries = 0;
  const attempt = function () {
    tries++;
    let refreshing;
    try {
      if (typeof dataFile.refreshAsync === 'function') {
        refreshing = dataFile.refreshAsync();
      } else {
        dataFile.refresh();
      }
    } catch (e) {
      failed(e);
      return;
    }
    if (refreshing && typeof refreshing.then === 'function') {
      refreshing.then(() => whenRefreshed(true), failed);
    } else {
      whenRefreshed(true);
    }
  };
  const failed = function (e) {
    if (tries < RefreshTries) {
      setTimeout(attempt, RefreshRetryMilliseconds);
    } else {
      service.raise(dataFile, refreshRowText(dataFile, tries), e);
      whenRefreshed(false);
    }
  };
  attempt();
};

/**
 * Calls back once the file opens for reading, trying every
 * WatchedFileRetryMilliseconds, or once WatchedFileWaitMilliseconds have
 * passed without it opening. The waits do not keep the process running, as
 * the watcher that starts them does not.
 *
 * @param {string} file the path of the file
 * @param {function(boolean): void} whenDone given true if the file opened
 */
const whenReadable = function (file, whenDone) {
  const end = Date.now() + WatchedFileWaitMilliseconds;
  const attempt = function () {
    fs.open(file, 'r', function (err, fd) {
      if (!err) {
        fs.close(fd, function () {
          whenDone(true);
        });
        return;
      }
      if (Date.now() >= end) {
        whenDone(false);
        return;
      }
      setTimeout(attempt, WatchedFileRetryMilliseconds).unref();
    });
  };
  attempt();
};

/**
 * A published date, or undefined where the value given is not one. A date
 * that is not set is at or before 1970.
 *
 * @param {*} value the value a data file gives
 * @returns {Date | undefined} the date
 */
const validDate = function (value) {
  return value instanceof Date && value.getTime() > 0 ? value : undefined;
};

/**
 * The published date of the data an engine has loaded. An engine that has
 * loaded none yet gives undefined for its date, and the date is then the
 * one in the header of the file at the path.
 *
 * @param {DataFile} dataFile the data file
 * @returns {Date | undefined} the date, or undefined where it isn't known
 */
const datePublished = function (dataFile) {
  try {
    const loaded = dataFile.getDatePublished();
    if (loaded === undefined &&
      typeof dataFile.getDatePublishedFromFile === 'function') {
      return validDate(dataFile.getDatePublishedFromFile(dataFile.path));
    }
    return validDate(loaded);
  } catch (e) {
    // No published date is known.
    return undefined;
  }
};

/**
 * The value for the If-Modified-Since header of a request for new data. It
 * is the published date of the data, as an HTTP date, as RFC 9110 section
 * 5.6.7 sets.
 *
 * @param {DataFile} dataFile the data file being updated
 * @returns {string | undefined} the header value, or undefined where the
 * published date isn't known, when the header is not sent
 */
const ifModifiedSince = function (dataFile) {
  const published = datePublished(dataFile);
  return published && published.toUTCString();
};

/**
 * A date as .NET logs it, such as 2026-05-01 00:00:00Z.
 *
 * @param {Date} date the date
 * @returns {string} the text, in UTC and to the second
 */
const utcText = (date) =>
  date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');

/**
 * Whether a file was published on a later day than the data the engine has
 * loaded. A published date has no time, so the
 * dates are compared as days. It is also true where there is nothing to
 * compare, because the engine has no way to read the date in a file, has
 * loaded no data, or has loaded data with no published date. A file that
 * isn't newer is logged with both dates, as .NET does.
 *
 * @param {DataFileUpdateService} service the update service, which logs
 * @param {DataFile} dataFile the data file
 * @param {string} file the path of the file, being the one at the path of
 * the data file or a download
 * @returns {boolean} true if the file is to be loaded
 * @throws {Error} where the date in the file cannot be read
 */
const isFileNewer = function (service, dataFile, file) {
  if (typeof dataFile.getDatePublishedFromFile !== 'function') {
    return true;
  }
  const inFile = validDate(dataFile.getDatePublishedFromFile(file));
  if (!inFile) {
    throw new Error("The file at '" + file +
      "' has no published date.");
  }
  let loaded;
  try {
    loaded = validDate(dataFile.getDatePublished());
  } catch (e) {
    // The loaded data has no published date.
  }
  const day = (date) => Math.floor(date.getTime() / DayMilliseconds);
  if (!loaded || day(inFile) > day(loaded)) {
    return true;
  }
  service.log('info',
    (file === dataFile.path
      ? "The data file '" + file + "'"
      : 'The downloaded data file') +
    " for engine '" + engineName(dataFile) + "' is not loaded, because it " +
    'was published on ' + utcText(inFile) + ' and the loaded data was ' +
    'published on ' + utcText(loaded) + '.');
  return false;
};

/**
 * Finds whether a file is to be loaded, because it was published later than
 * the data in use. The file is read up to RefreshTries times,
 * RefreshRetryMilliseconds apart, as a refresh is, so a file still being
 * copied has that long to be completed. Only the last failure is logged or
 * given to the caller. A first try that works calls back before this
 * returns.
 *
 * @param {DataFileUpdateService} service the update service, which logs
 * @param {DataFile} dataFile the data file the new file is for
 * @param {string} file the path of the new file
 * @param {function(string | undefined): void} whenKnown given undefined where
 * the file is to be loaded, or the AutoUpdateStatus of the check where it
 * isn't
 */
const checkFileIsNewer = function (service, dataFile, file, whenKnown) {
  let tries = 0;
  const attempt = function () {
    tries++;
    let opened = false;
    let newer;
    try {
      fs.closeSync(fs.openSync(file, 'r'));
      opened = true;
      newer = isFileNewer(service, dataFile, file);
    } catch (e) {
      if (tries < RefreshTries) {
        setTimeout(attempt, RefreshRetryMilliseconds);
        return;
      }
      // A file that doesn't open is a refresh that failed. The date in
      // one that does open has a message and a status of its own.
      service.raise(dataFile, opened
        ? 'An error occurred when reading the header of a new data file ' +
          "for engine '" + engineName(dataFile) + "' after " + tries +
          ' tries.'
        : refreshRowText(dataFile, tries), e);
      whenKnown(opened
        ? AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR
        : AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
      return;
    }
    whenKnown(newer ? undefined : AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);
  };
  attempt();
};

// The timer and the watcher below hold the update service and the data file
// weakly. Otherwise they keep a pipeline the application no longer uses, and
// the native memory and file handles of its engine, alive until the process
// ends, because nothing stops them.

// Closes the watchers of a data file once the data file has been collected.
const watchersToClose = new FinalizationRegistry(
  (watchers) => watchers.forEach((watcher) => watcher.close()));

// What each update service keeps for its data files, by data file: the
// watchers it started, so that they can be closed before then, and the files
// they watch, the last timer it set, and whether it has stopped, so that it
// schedules and watches nothing more.
const stateOf = new WeakMap();

/**
 * What an update service keeps for a data file.
 *
 * @param {DataFileUpdateService} service the update service
 * @param {DataFile} dataFile the data file
 * @returns {{stopped: boolean, watchers: Array, watchedFiles: string,
 * timer: object}} what it keeps
 */
const stateFor = function (service, dataFile) {
  if (!stateOf.has(service)) {
    stateOf.set(service, new WeakMap());
  }
  const states = stateOf.get(service);
  if (!states.has(dataFile)) {
    states.set(dataFile, { stopped: false, watchers: [] });
  }
  return states.get(dataFile);
};

// The update services that keep each data file up to date, by data file, in
// the order they were last given it, with how many times each was. An engine
// can be in more than one Pipeline, each with a service of its own.
const servicesOf = new WeakMap();

/**
 * The entries of servicesOf for a data file whose service is still in use.
 *
 * @param {DataFile} dataFile the data file
 * @returns {Array<{service: WeakRef, times: number}>} the entries
 */
const servicesFor = (dataFile) => (servicesOf.get(dataFile) || [])
  .filter(({ service }) => service.deref());

/**
 * Updates the data file once the interval has passed, unless the update
 * service or the data file has been collected by then. The data file keeps
 * the pending timer and a new one replaces it, so a data file has one
 * polling schedule however many updates are started.
 *
 * @param {WeakRef} serviceRef the update service
 * @param {WeakRef} dataFileRef the data file to update
 * @param {number} interval milliseconds to wait
 */
const scheduleUpdate = function (serviceRef, dataFileRef, interval) {
  const scheduled = dataFileRef.deref();
  const scheduler = serviceRef.deref();
  if (!scheduled ||
    (scheduler && stateFor(scheduler, scheduled).stopped)) {
    return;
  }
  clearTimeout(scheduled.pollingTimer);
  scheduled.pollingTimer = setTimeout(function () {
    const service = serviceRef.deref();
    const dataFile = dataFileRef.deref();
    if (service && dataFile) {
      dataFile.pollingTimer = undefined;
      service.updateDataFile(dataFile, true);
    }
  }, interval);
  if (scheduler) {
    stateFor(scheduler, scheduled).timer = scheduled.pollingTimer;
  }
};

/**
 * Refreshes the engine from the file at the path of its data file where that
 * was published later than the data in use, and reports how the check ended.
 *
 * @param {DataFileUpdateService} service the update service
 * @param {DataFile} dataFile the data file, which is updating
 * @param {function(): void} [whenReported] called once the check has been
 * reported
 */
const loadIfNewer = function (
  service, dataFile, whenReported = function () {}) {
  const end = function (status) {
    dataFile.updating = false;
    service.complete(dataFile, status);
    whenReported();
  };
  checkFileIsNewer(service, dataFile, dataFile.path, function (status) {
    if (status) {
      end(status);
      return;
    }
    refreshFromFile(service, dataFile, function (refreshed) {
      end(refreshed
        ? AutoUpdateStatus.AUTO_UPDATE_SUCCESS
        : AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    });
  });
};

/**
 * Refreshes the data file from a file the watcher saw change, once the file
 * opens for reading, and reports how the change ended. A file that wasn't
 * published later than the data in use is not loaded. A failed refresh is
 * logged and reported as on the update route, because an error thrown from
 * here ends the process. The wait holds the update service and the data
 * file weakly, as the watcher does.
 *
 * @param {WeakRef} serviceRef the update service
 * @param {WeakRef} dataFileRef the data file to refresh
 * @param {string} file the path of the file that changed
 */
const applyWatchedChange = function (serviceRef, dataFileRef, file) {
  whenReadable(file, function (readable) {
    const service = serviceRef.deref();
    const dataFile = dataFileRef.deref();
    if (!service || !dataFile) {
      return;
    }
    if (!readable) {
      dataFile.updating = false;
      service.complete(dataFile, AutoUpdateStatus.AUTO_UPDATE_TIMEOUT);
      return;
    }
    loadIfNewer(service, dataFile);
  });
};

/**
 * The paths to watch for changes to the file at a path. fs.watch follows a
 * symbolic link on every system but Windows, where it watches the folder
 * that holds the path, so a change to the file a link points to raises no
 * event. Where the path is itself a link, the file it points to, through
 * any further links, is watched in its place. On Windows the link is
 * watched as well, so that pointing it at another file is seen. A path in a
 * folder that is a link is watched as it is. Each change then raises events
 * on one watcher only.
 *
 * @param {string} file the path of the data file
 * @returns {Array<string>} the paths to watch, the first of which must be
 * watched
 */
const watchedPaths = function (file) {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) {
      const target = fs.realpathSync(file);
      return process.platform === 'win32' ? [target, file] : [target];
    }
  } catch (e) {
    // A link that leads nowhere is watched as it is.
  }
  return [file];
};

/**
 * Tells the files at some paths from any others. A watcher stays with the
 * file it was started on, so a file that has been put in the place of another
 * needs a new one, even though the path is the same. A file system can give a
 * new file the number of one just deleted, so the time it was made counts too.
 *
 * @param {Array<string>} files the paths
 * @returns {string} the same text for as long as the files are the same
 */
const identityOf = function (files) {
  return JSON.stringify(files.map((file) => {
    try {
      const { dev, ino, birthtimeNs } = fs.statSync(file, { bigint: true });
      return [file, String(dev), String(ino), String(birthtimeNs)];
    } catch (e) {
      // fs.watch gives the error of a file that can't be watched.
      return [file];
    }
  }));
};

/**
 * Refreshes the data file whenever the file at its path changes, until the
 * update service or the data file has been collected. fs.watch goes on
 * watching after a change that failed, so a later file is picked up.
 *
 * @param {WeakRef} serviceRef the update service
 * @param {WeakRef} dataFileRef the data file to refresh
 */
const watchDataFile = function (serviceRef, dataFileRef) {
  const watched = dataFileRef.deref();
  const service = serviceRef.deref();
  if (!watched) {
    return;
  }
  const state = service && stateFor(service, watched);
  if (state && state.stopped) {
    return;
  }
  const files = watchedPaths(watched.path);
  const watchedFiles = identityOf(files);
  // A data file registered again is watched already, unless its path has
  // changed or another file is there now.
  if (state && state.watchers.length > 0 &&
    state.watchedFiles === watchedFiles) {
    return;
  }
  const watchers = [];
  const changed = function () {
    const service = serviceRef.deref();
    const dataFile = dataFileRef.deref();
    if (!service || !dataFile) {
      watchers.forEach((watcher) => watcher.close());
      return;
    }
    if (dataFile.watcherPaused) {
      // The service is writing and applying a download of its own, and the
      // watcher is paused while it does, as the specification's steps for a
      // new file have it, so the events of that write are passed over.
      return;
    }
    if (!dataFile.updating) {
      // One change raises several events, so the data file is updating
      // until the change has been applied.
      dataFile.updating = true;
      applyWatchedChange(serviceRef, dataFileRef, dataFile.path);
    } else {
      // Every check is reported. An event that arrives while the data file
      // is updating has nothing left to do, and is reported as in progress
      // once the update under way has reported its own result, so that
      // result is the first status an updateComplete listener hears.
      dataFile.heldWatcherEvents = (dataFile.heldWatcherEvents || 0) + 1;
    }
  };
  // The operating system can stop watching a file, as Windows does where the
  // folder that holds it is removed. Node throws an 'error' event nothing
  // listens for, which would end the process.
  const failed = function (watcher, file, error) {
    watcher.close();
    const service = serviceRef.deref();
    const dataFile = dataFileRef.deref();
    if (!service || !dataFile) {
      return;
    }
    const state = stateFor(service, dataFile);
    const at = state.watchers.indexOf(watcher);
    if (at < 0) {
      // It has been closed already, or another has taken its place.
      return;
    }
    state.watchers.splice(at, 1);
    // The next time the data file is registered it is watched again.
    state.watchedFiles = undefined;
    if (state.watchers.length > 0) {
      // The link and the file it points to are watched for different changes,
      // so the message says which was lost.
      service.log('warn', "'" + file + "' is no longer watched for changes " +
        "to the data file of '" + dataFile.flowElement.dataKey +
        "', because watching it failed. " + error);
      return;
    }
    service.log('error', "The data file of '" + dataFile.flowElement.dataKey +
      "' is no longer watched for changes, because watching it failed. " +
      error);
  };
  files.forEach((file, index) => {
    try {
      const watcher = fs.watch(file, { persistent: false }, changed);
      watcher.on('error', (error) => failed(watcher, file, error));
      watchers.push(watcher);
    } catch (e) {
      // The link itself is only watched where the file it points to is.
      if (index === 0) {
        throw e;
      }
    }
  });
  if (service) {
    service.log('info', 'Creating file system watcher');
    state.watchers.splice(0, state.watchers.length, ...watchers)
      .forEach((watcher) => watcher.close());
    state.watchedFiles = watchedFiles;
  }
  watchersToClose.register(watched, watchers);
};

/**
 * @typedef {import('fiftyone.pipeline.core').Pipeline} Pipeline
 * @typedef {import('./dataFile')} DataFile
 */

/**
 * Datafiles attached to FlowElements register with
 * the dataFileUpdateService so the datafiles can receive
 * automatic updates
 **/
class DataFileUpdateService {
  /**
   * Constructor for a DataFileUpdateService
   *
   * @param {Pipeline} [pipeline]
   * pipeline the update service is attached to
   **/
  constructor (pipeline) {
    this.registerPipeline(pipeline);
    /**
     * @type {EventEmitter}
     */
    this.eventEmitter = new EventEmitter();

    /**
     * How long a check waits, in milliseconds, for the data update service
     * to send something before the check ends as one that failed.
     *
     * @type {number}
     */
    this.responseIdleMilliseconds = ResponseIdleMilliseconds;

    // The data files registered by each build that is still waited for.
    this._startingDataFiles = [];
  }

  /**
   * Method to register a pipeline with the update service
   *
   * @param {Pipeline} [pipeline] Pipeline to register
   */
  registerPipeline (pipeline) {
    this.pipeline = pipeline;
  }

  /**
   * EventEmitter's 'on' delegation. An 'updateComplete' listener is given
   * the status, the data file, and the status the specification gives. The
   * two are the same but for a download that could not be read or saved, whose
   * specified status is AUTO_UPDATE_UNKNOWN_ERROR.
   *
   * @param {string | symbol}  listener listener
   * @param {Function} callback callback
   */
  on (listener, callback) {
    this.eventEmitter.on(listener, callback);
  }

  /**
   * EventEmitter's 'once' delegation
   *
   * @param {string | symbol} listener listener
   * @param {Function} callback callback
   */
  once (listener, callback) {
    this.eventEmitter.once(listener, callback);
  }

  /**
   * Writes a message to the log of the pipeline the service is attached to.
   * With no pipeline, an error is written to the console, as a pipeline
   * with no error listener does, so that it is not lost.
   *
   * The service's messages name the update URL, which carries the license
   * keys, so every one of them is masked here. The pipeline's log does not
   * mask, because each detection goes through it.
   *
   * @param {string} level the log level
   * @param {*} message the message
   */
  log (level, message) {
    message = LicenseKeys.mask(message);
    if (this.pipeline) {
      this.pipeline.log(level, message);
    } else if (level === 'error') {
      console.error(message);
    }
  }

  /**
   * Reports how an update ended, to the listeners of 'updateComplete' and
   * to the data file's own onUpdateComplete function, if it has one, then
   * reports each file watcher event that arrived while the data file was
   * updating as in progress. An error thrown by any of them is logged, goes
   * no further, and the callbacks after it are not called.
   *
   * @param {DataFile} dataFile the data file the update was for
   * @param {string} status one of the AutoUpdateStatus values
   * @param {string} [specified] the status the specification gives, where it
   * is another one
   */
  complete (dataFile, status, specified = status) {
    // A check has ended once the data file is no longer updating. Its caller
    // is taken now, because a callback can start another check.
    const caller = dataFile.updating ? undefined : callers.get(dataFile);
    if (caller) {
      callers.delete(dataFile);
    }
    dataFile.reportDepth = (dataFile.reportDepth || 0) + 1;
    try {
      report(this, dataFile, status, specified, caller);
      // Watcher events held while the data file was updating follow the
      // update's own result. Only the outermost report gives them, so a
      // check a listener starts and ends within its report cannot put them
      // ahead of that result for the listeners after it. An update a
      // listener starts and leaves running holds them until it ends.
      while (dataFile.reportDepth === 1 && !dataFile.updating &&
        dataFile.heldWatcherEvents > 0) {
        dataFile.heldWatcherEvents--;
        report(this, dataFile, AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS,
          AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS);
      }
    } finally {
      dataFile.reportDepth--;
    }
    if (caller) {
      settle(this, dataFile, specified, caller);
    }
  }

  /**
   * Gives an error of a check to the caller waiting for it, or logs it where
   * nobody waits.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {string} text the error's message
   * @param {*} [cause] the error behind it, where there is one
   */
  raise (dataFile, text, cause) {
    const caller = callers.get(dataFile);
    if (caller) {
      caller.errors.push({ text, cause });
    } else {
      this.log('error', checkErrorText(text, cause));
    }
  }

  /**
   * The message for a data update service that could not be reached.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {string} [updateUrl] the URL that was asked, where it is not the
   * update URL of the data file
   * @returns {string} the message to log
   */
  accessError (dataFile, updateUrl = dataFile.updateUrl) {
    return "Error accessing data update service at '" + updateUrl +
      "' for engine '" + engineName(dataFile) + "'";
  }

  /**
   * Reads the products the data update service lists for license keys that
   * hold several, and sends the first request again with the product of the
   * loaded data file added. Only the product is taken from the response.
   * Where the product is not listed the check fails with an error that
   * names it and the products listed. A response that lists no product is
   * any other response, and the check fails with its status code.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {string} updateUrl the URL of the first request
   * @param {string | undefined} modifiedSince the If-Modified-Since header
   * of the first request, if it had one
   * @param {import('http').IncomingMessage} response the response that
   * lists the products
   * @param {number} [redirects] the redirects the check has followed
   */
  chooseProduct (dataFile, updateUrl, modifiedSince, response,
    redirects = 0) {
    const dataFileUpdateService = this;
    const forEngine = "' for engine '" + engineName(dataFile) + "'";
    const chunks = [];
    let size = 0;
    let ended = false;

    const failed = function (message, cause) {
      dataFileUpdateService.raise(dataFile, message, cause);
      dataFileUpdateService.fail(
        dataFile, AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
    };

    response.on('data', function (chunk) {
      size += chunk.length;
      if (size <= MaximumProductListBytes) {
        chunks.push(chunk);
      }
    });
    response.on('error', function () {
      // Reported when the response closes.
    });
    response.on('end', function () {
      ended = true;
      const offered = offeredProducts(
        Buffer.concat(chunks).toString('utf8'), updateUrl);
      if (!offered || offered.length === 0) {
        // No list to choose from, or a list that gives no product, so this
        // is any other response.
        failed("HTTP status code '" + response.statusCode +
          "' from data update service at '" + updateUrl + forEngine);
        return;
      }

      // No product is known when no data file is loaded, and none is then
      // chosen.
      let wanted = '';
      try {
        if (typeof dataFile.getUpdateProduct === 'function') {
          wanted = String(dataFile.getUpdateProduct() || '');
        }
      } catch (e) {
        dataFileUpdateService.unhandled(dataFile, e);
        dataFileUpdateService.fail(
          dataFile, AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
        return;
      }
      const product = wanted === ''
        ? undefined
        : offered.find(
          (name) => name.toLowerCase() === wanted.toLowerCase());

      if (!product) {
        failed("Product '" + wanted + "' is not offered by data update " +
          "service at '" + updateUrl + forEngine + ". Products offered: '" +
          offered.join(',') + "'");
        return;
      }

      dataFileUpdateService.log('info', "Requesting product '" + product +
        "' from '" + updateUrl + "' for Engine '" + engineName(dataFile) +
        "'");
      dataFileUpdateService.requestUpdate(
        dataFile, urlForProduct(updateUrl, product),
        { modifiedSince, redirects });
    });
    response.on('close', function () {
      if (!ended) {
        failed(dataFileUpdateService.accessError(dataFile, updateUrl));
      }
    });
  }

  /**
   * Refreshes the engine of a data file with the data now in place, and
   * logs a failure. The caller reports the outcome.
   *
   * @param {DataFile} dataFile the data file to refresh
   * @param {boolean} [fromFile] true where the data came from a file that
   * was written, which is the case the message names a try count for
   * @returns {boolean} true if the refresh worked
   */
  refreshDataFile (dataFile, fromFile = true) {
    this.log('info', "Attempting to refresh Engine '" +
      engineName(dataFile) + "' with new data");
    try {
      dataFile.refresh();
    } catch (e) {
      // This tries once, which the message for a file says.
      this.log('error',
        refreshErrorText(dataFile, fromFile ? 1 : undefined, e));
      return false;
    }
    return true;
  }

  /**
   * Ends an update that failed, so that the next one can be scheduled.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {string} status the AutoUpdateStatus to report
   * @param {string} [specified] the status the specification gives, where it
   * is another one
   */
  fail (dataFile, status, specified = status) {
    dataFile.updating = false;
    this.complete(dataFile, status, specified);
    this.checkNextUpdate(dataFile);
  }

  /**
   * Checks for an update to a data file and applies it. The status is
   * reported to the 'updateComplete' listeners, as it is for every check. An
   * error is given to the caller and is not logged.
   *
   * @param {DataFile} dataFile the data file to update
   * @returns {Promise<string>} the AutoUpdateStatus the check ended with,
   * being updated, not needed, in progress where another check of the data
   * file is running, or no configuration, which is not reported, where the
   * data file is not registered with an update service
   * @throws {DataUpdateError} when the check failed, with its status
   */
  async checkForUpdate (dataFile) {
    if (!dataFile.registered) {
      return AutoUpdateStatus.AUTO_UPDATE_NO_CONFIGURATION;
    }
    return this._checkForCaller(dataFile, false);
  }

  /**
   * Makes a check whose errors go to the caller.
   *
   * @private
   * @param {DataFile} dataFile the data file to update
   * @param {boolean} automatic true for the update on start-up
   * @returns {Promise<string>} the status the check ended with
   */
  _checkForCaller (dataFile, automatic) {
    if (dataFile.updating) {
      this.updateDataFile(dataFile, automatic);
      return Promise.resolve(AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS);
    }
    return new Promise((resolve, reject) => {
      callers.set(dataFile,
        { resolve, reject, errors: [], callbackError: undefined });
      this.updateDataFile(dataFile, automatic);
    });
  }

  /**
   * Makes the update on start-up of a data file for a Pipeline whose builder
   * waits for it.
   *
   * @private
   * @param {DataFile} dataFile the data file to update
   * @returns {Promise<void>} resolved once the data file is up to date, and
   * rejected with the error where the update failed
   */
  async _updateOnStart (dataFile) {
    const status = await this._checkForCaller(dataFile, true);
    if (status !== AutoUpdateStatus.AUTO_UPDATE_SUCCESS &&
      status !== AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED) {
      throw errorForCaller('Update on startup failed for ' +
        dataFile.identifier + ' with status ' + status +
        '. See log for details', status);
    }
  }

  /**
   * Called for a Pipeline whose builder waited for it to start. Where the
   * build failed there is no Pipeline to keep up to date, so the timers and
   * the watchers this service started for it are stopped. A check still
   * running ends by itself, and no other follows it. A data file that
   * another Pipeline has too, from before this build or since, goes on being
   * checked for that one.
   *
   * @param {Pipeline} pipeline the Pipeline
   * @param {boolean} succeeded true where the caller is given the Pipeline
   */
  buildEnded (pipeline, succeeded) {
    const registered = this._startingDataFiles
      .filter((entry) => entry.pipeline === pipeline);
    this._startingDataFiles = this._startingDataFiles
      .filter((entry) => entry.pipeline !== pipeline);
    if (succeeded) {
      return;
    }
    registered.forEach(({ dataFile }) => {
      const services = servicesFor(dataFile);
      const own = services.find(({ service }) => service.deref() === this);
      own.times--;
      if (own.times > 0) {
        // Another Pipeline uses this service for the data file.
        return;
      }
      const others = services.filter((entry) => entry !== own);
      servicesOf.set(dataFile, others);
      const state = stateFor(this, dataFile);
      state.stopped = true;
      state.watchers.splice(0).forEach((watcher) => watcher.close());
      if (dataFile.pollingTimer && dataFile.pollingTimer !== state.timer) {
        // The timer is another service's.
        return;
      }
      clearTimeout(dataFile.pollingTimer);
      dataFile.pollingTimer = undefined;
      const last = others.length > 0 && others[others.length - 1].service
        .deref();
      if (last && dataFile.autoUpdate) {
        last.checkNextUpdate(dataFile);
      }
    });
  }

  /**
   * Method that updates a datafile when it is due an update. New data is
   * requested from the update URL, whatever the autoUpdate setting. Where
   * there is no update URL, or it is the Distributor's and there is no
   * License Key, an update an application asks for checks the file at the
   * data file's path instead, and loads it where it was published later than
   * the data in use.
   *
   * @param {DataFile} dataFile the datafile to update
   * @param {boolean} [automatic] true where the update is one the service
   * started itself, on start-up or when the polling interval has passed,
   * and not one an application asked for. The log messages differ, and
   * one the service started does not check the file at the path.
   * @returns {boolean | void} returns false if already updating
   * or request failed
   * @deprecated An application calls checkForUpdate, which gives it the
   * status or the error. The errors of this method are only logged.
   */
  updateDataFile (dataFile, automatic = false) {
    dataFile.attemptedDownload = true;

    if (dataFile.updating) {
      // Another check for the same data file is still running, so this one
      // has nothing left to do and is reported as in progress.
      this.complete(dataFile, AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS);
      return false;
    } else {
      dataFile.updating = true;
      dataFile.automaticUpdate = automatic === true;
    }

    this.log('info', 'Checking for update');

    const updateUrl = dataFile.noKeyForUpdates
      ? undefined
      : dataFile.updateUrl;
    if (updateUrl) {
      return this.requestUpdate(dataFile, updateUrl);
    }

    if (dataFile.path && !dataFile.automaticUpdate) {
      this.checkFileInPlace(dataFile);
      return;
    }

    // With no update URL and no file to check there is nowhere to look, so
    // there is nothing to do and the check is reported as not needed.
    this.fail(dataFile, AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);
    return false;
  }

  /**
   * Checks the file at the path of a data file, and refreshes the engine
   * from it where it was published later than the data in use.
   *
   * @param {DataFile} dataFile the data file being updated
   */
  checkFileInPlace (dataFile) {
    loadIfNewer(this, dataFile, () => this.checkNextUpdate(dataFile));
  }

  /**
   * Asks the data update service for new data and applies what it sends.
   * License keys that hold several products get a list of the products in
   * place of the data. The request is then sent again, once, with the
   * product of the loaded data file added. A request whose URL names a
   * product already, as it does when one is configured for the data file,
   * is sent once, and a list of products in answer to it is an error.
   * A response that sends the request on to another address is followed,
   * and the address that answers is then the URL of the request.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {string} updateUrl the URL to ask
   * @param {{modifiedSince: (string | undefined), chooseProduct: (boolean |
   * undefined), redirects: (number | undefined)}} [repeat] given where the
   * request is not the first of the check, with the If-Modified-Since
   * header of the first request, whether a product may still be chosen,
   * which is not the case once the request names the product chosen, and
   * the number of redirects followed
   * @returns {boolean | void} returns false if the request failed
   */
  requestUpdate (dataFile, updateUrl, repeat) {
    const dataFileUpdateService = this;

    let urlParts;
    try {
      urlParts = new url.URL(updateUrl);
    } catch (e) {
      this.raise(dataFile, this.accessError(dataFile, updateUrl), e);
      this.fail(dataFile, AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
      return false;
    }

    // A request that names a product already, because one is configured for
    // the data file, has no product to choose.
    const namesProduct = namedProduct(urlParts) !== '';
    const mayChoose = !repeat || repeat.chooseProduct === true;
    const redirects = (repeat && repeat.redirects) || 0;

    const requestOptions = urlParts;

    let request;
    let modifiedSince;
    try {
      // The request that names the product carries the same header as the
      // first request.
      if (repeat) {
        modifiedSince = repeat.modifiedSince;
      } else {
        modifiedSince = dataFile.verifyIfModifiedSince
          ? ifModifiedSince(dataFile)
          : undefined;
      }
      if (modifiedSince) {
        requestOptions.headers = { 'If-Modified-Since': modifiedSince };
      }
      requestOptions.timeout = this.responseIdleMilliseconds;

      // The request that names the product is logged as the first one is,
      // with its own URL. The log masks the license keys in it.
      this.log('info', "Checking for update from '" + updateUrl +
        "' for Engine '" + engineName(dataFile) + "'");

      // The requests are made with the http and https modules of Node.js,
      // which do not follow a Location header. A redirect is followed
      // below, but the Location header of a 300 never is, so the product is
      // the one chosen and not the first one listed.
      if (urlParts.protocol === 'https:') {
        request = https.get(requestOptions);
      } else {
        request = http.get(requestOptions);
      }
    } catch (e) {
      // An error here has no row of its own, so it is reported as the
      // unhandled one rather than being lost.
      this.unhandled(dataFile, e);
      this.fail(dataFile, AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
      return false;
    }

    // Each update reports one status. Once the response has arrived its
    // handlers report how the update ended. A connection reset part way
    // through the download raises an error on the request and then closes
    // the response, so that error is kept as the cause they report.
    let responded = false;
    let failed = false;
    let cause;

    // Without an error listener a connection failure (for example a
    // refused or reset connection) emits an unhandled 'error' event,
    // which crashes the whole process.
    request.on('error', function (err) {
      if (responded) {
        cause = cause || err;
        return;
      }
      failed = true;
      dataFileUpdateService.raise(
        dataFile, dataFileUpdateService.accessError(dataFile, updateUrl), err);

      dataFileUpdateService.fail(
        dataFile,
        AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
    });

    // Node.js only says that nothing has arrived for that long. Ending the
    // request ends the check as any connection that is lost does.
    request.on('timeout', function () {
      cause = cause || new Error('No data arrived for ' +
        dataFileUpdateService.responseIdleMilliseconds + ' milliseconds');
      request.destroy(cause);
    });

    request.on('close', function () {
      if (responded || failed) {
        return;
      }
      failed = true;
      dataFileUpdateService.raise(dataFile,
        "No response from data update service at '" + updateUrl +
        "' for engine '" + engineName(dataFile) + "'");
      dataFileUpdateService.fail(
        dataFile,
        AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
    });

    request.on('response', function (response) {
      responded = true;
      // A 300 response to a request that names a product is not followed,
      // whether the product was configured or read from an earlier 300. It
      // is any other response.
      if (response.statusCode === 300 && mayChoose && !namesProduct) {
        dataFileUpdateService.chooseProduct(
          dataFile, updateUrl, modifiedSince, response, redirects);
        return false;
      }
      // A request sent on to another address is sent there with the same
      // If-Modified-Since header, and is logged as a request is. A 300
      // from there is read as it would be from the first address.
      if (RedirectStatuses.includes(response.statusCode) &&
        response.headers.location && redirects < MaximumRedirects) {
        let next;
        try {
          next = new url.URL(response.headers.location, updateUrl);
        } catch (e) {
          next = undefined;
        }
        // A redirect from https to http is not followed, so the license
        // keys in the URL stay on https.
        if (next && !(urlParts.protocol === 'https:' &&
          next.protocol !== 'https:')) {
          next = next.href;
          response.resume();
          dataFileUpdateService.requestUpdate(dataFile, next, {
            modifiedSince,
            chooseProduct: mayChoose,
            redirects: redirects + 1
          });
          return false;
        }
      }
      if (response.statusCode !== 200) {
        response.resume();

        const downloadFailed = function (message, status) {
          dataFileUpdateService.raise(dataFile, message);
          dataFileUpdateService.fail(dataFile, status);
        };

        const forEngine = "' for engine '" + engineName(dataFile) + "'";

        switch (response.statusCode) {
          case (429):
            downloadFailed(
              "Too many requests to '" + updateUrl + forEngine,
              AutoUpdateStatus.AUTO_UPDATE_ERR_429_TOO_MANY_ATTEMPTS);
            break;
          case (304):
            dataFileUpdateService.log(
              'info',
              'No data newer than ' + (modifiedSince || 'the current data') +
              " found at '" + updateUrl +
              "' for Engine '" + engineName(dataFile) + "'");
            dataFileUpdateService.fail(
              dataFile,
              AutoUpdateStatus.AUTO_UPDATE_NOT_NEEDED);
            break;
          case (403):
            downloadFailed(
              "Access denied to data update service at '" +
              updateUrl + forEngine,
              AutoUpdateStatus.AUTO_UPDATE_ERR_403_FORBIDDEN);
            break;
          default:
            downloadFailed(
              "HTTP status code '" + response.statusCode +
              "' from data update service at '" + updateUrl +
              forEngine,
              AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
            break;
        }

        return false;
      };

      if (!dataFile.tempDataDirectory) {
        response.resume();
        dataFileUpdateService.raise(dataFile,
          "The data file '" + dataFile.identifier + "' is checking for " +
          'updates but does not have a temporary file path configured.');
        dataFileUpdateService.fail(
          dataFile,
          AutoUpdateStatus.AUTO_UPDATE_TEMP_PATH_NOT_SET);
        return false;
      }

      const filename = dataFile.tempDataDirectory +
        '/' + dataFile.identifier +
        Date.now();
      let written = true;
      const output = fs.createWriteStream(filename);
      // A failed write and a download cut short are each the end of the
      // update, so whichever comes first reports it.
      output.on('error', function (err) {
        response.resume();
        if (!written) {
          return;
        }
        written = false;
        // Nothing has been copied over the existing data file, as in
        // processFile.
        dataFileUpdateService.unhandled(dataFile, err);
        dataFileUpdateService.fail(
          dataFile,
          AutoUpdateStatus.AUTO_UPDATE_NEW_FILE_CANT_RENAME,
          AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
      });
      response.pipe(output);

      // A download that ends before the whole file has arrived never
      // finishes writing, so it is reported when the response closes. .NET
      // reads the whole response before its request returns, so it reports
      // this as a service that could not be reached, with the cause.
      response.on('error', function (err) {
        cause = cause || err;
      });
      response.on('close', function () {
        if (response.complete || !written) {
          return;
        }
        written = false;
        // A stream still opening its part file closes only once the file is
        // open, so the file is removed after the stream closes, and the
        // update is reported once the file has gone.
        output.once('close', function () {
          fs.unlink(filename, function () {
            dataFileUpdateService.raise(dataFile,
              dataFileUpdateService.accessError(dataFile, updateUrl), cause);
            dataFileUpdateService.fail(
              dataFile,
              AutoUpdateStatus.AUTO_UPDATE_HTTPS_ERR);
          });
        });
        output.destroy();
      });

      output.on('finish', function () {
        if (!written) {
          return;
        }

        dataFileUpdateService.log(
          'info',
          "Downloaded new data from '" + updateUrl +
          "' for Engine '" + engineName(dataFile) + "'");

        // Open file
        if (dataFile.verifyMD5) {
          const headerMD5 = response.headers['content-md5'];

          // A response that carries no hash cannot be checked, which is a
          // warning rather than a failure, and the update goes on.
          if (!headerMD5) {
            dataFileUpdateService.log(
              'warn',
              'No MD5 hash included in data update response for ' +
              "'" + updateUrl + "'. Unable to verify data " +
              'integrity');
            dataFileUpdateService.processFile(dataFile, filename);
            return;
          }

          const fd = fs.createReadStream(filename);

          const hash = crypto.createHash('md5');
          hash.setEncoding('hex');

          // A failed read is reported once, and the check is not made.
          let checked = false;
          fd.on('error', function (err) {
            if (checked) {
              return;
            }
            checked = true;
            dataFileUpdateService.unhandled(dataFile, err);
            fs.unlink(filename, function () {
              dataFileUpdateService.fail(
                dataFile,
                AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
            });
          });

          fd.on('end', function () {
            if (checked) {
              return;
            }
            checked = true;
            hash.end();
            const downloadHash = hash.read();
            if (downloadHash !== headerMD5) {
              dataFileUpdateService.integrityFailed(
                dataFile, headerMD5, downloadHash);
              fs.unlink(filename, function () {
                dataFileUpdateService.fail(
                  dataFile,
                  AutoUpdateStatus.AUTO_UPDATE_ERR_MD5_VALIDATION_FAILED);
              });
            } else {
              dataFileUpdateService.processFile(dataFile, filename);
            }
          });

          fd.pipe(hash);
        } else {
          dataFileUpdateService.processFile(dataFile, filename);
        }
      });
    });
  }

  /**
   * Gives the caller waiting for the check an error that has no message of
   * its own, with its cause, or logs it where nobody waits.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {*} error the error, or whatever was thrown
   */
  unhandled (dataFile, error) {
    const caller = callers.get(dataFile);
    if (caller) {
      caller.errors.push(
        { text: unhandledRowText(dataFile), cause: error, unhandled: true });
    } else {
      this.log('error', unhandledErrorText(dataFile, error));
    }
  }

  /**
   * Raises the error of a download whose MD5 hash does not match the one the
   * response carried.
   *
   * @param {DataFile} dataFile the data file being updated
   * @param {string} serverHash the hash the response carried
   * @param {string} downloadHash the hash of the data that arrived
   */
  integrityFailed (dataFile, serverHash, downloadHash) {
    this.raise(dataFile,
      "Integrity check failed. MD5 hash in HTTP response '" + serverHash +
      "' for '" + engineName(dataFile) + "'data update does not match " +
      "calculated hash for the downloaded file '" + downloadHash + "'.");
  }

  /**
   * Internal method called when the datafile has
   * been downloaded and is ready after an update. A download that wasn't
   * published later than the data in use is removed, and the data file is
   * left as it is.
   *
   * @param {DataFile} dataFile the datafile that is ready
   * @param {string} filename the filename of the updated datafile
   * @returns {void}
   */
  fileReady (dataFile, filename) {
    const dataFileUpdateService = this;

    // The download is removed whether the update worked or not.
    const removeDownload = function (done) {
      fs.unlink(filename, function (err) {
        if (err) {
          dataFileUpdateService.unhandled(dataFile, err);
        }
        done();
      });
    };

    fs.readFile(filename, function (err, data) {
      if (err) {
        // The download could not be read. The specification has no row for
        // it, so it is any other error there. The first status is the one
        // 4.5 gives.
        dataFileUpdateService.unhandled(dataFile, err);
        dataFileUpdateService.fail(
          dataFile,
          AutoUpdateStatus.AUTO_UPDATE_MASTER_FILE_CANT_RENAME,
          AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
        return;
      }

      checkFileIsNewer(dataFileUpdateService, dataFile, filename, function (
        status) {
        if (status) {
          // The data file is left as it is.
          removeDownload(function () {
            dataFileUpdateService.fail(dataFile, status);
          });
          return;
        }

        dataFile.watcherPaused = true;
        fs.writeFile(dataFile.path, data, function (err) {
          if (err) {
            // A locked file and any other write failure are the same row,
            // so the message names the copy rather than the cause.
            dataFileUpdateService.raise(dataFile,
              'An error occurred when copying a data file to replace the ' +
              "existing one at '" + dataFile.path + "'.", err);
            removeDownload(function () {
              dataFile.watcherPaused = false;
              dataFileUpdateService.fail(
                dataFile,
                AutoUpdateStatus.AUTO_UPDATE_NEW_FILE_CANT_RENAME);
            });
            return;
          }

          refreshFromFile(dataFileUpdateService, dataFile, function (refreshed) {
            if (!refreshed) {
              dataFile.watcherPaused = false;
              dataFile.updating = false;
              dataFileUpdateService.complete(
                dataFile,
                AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
            }
            dataFileUpdateService.checkNextUpdate(dataFile);

            // Delete the temp file. The watcher stays paused and the data
            // file updating until the success is reported.
            removeDownload(function () {
              // A failed refresh has been reported already.
              if (refreshed) {
                dataFile.watcherPaused = false;
                dataFile.updating = false;
                dataFileUpdateService.complete(
                  dataFile,
                  AutoUpdateStatus.AUTO_UPDATE_SUCCESS);
              }
            });
          });
        });
      });
    });
  }

  /**
   * Internal method to process the datafile has been downloaded
   * Including unzipping if needed
   *
   * @param {DataFile} dataFile the datafile to processs
   * @param {string} filename the filename of the downloaded data
   */
  processFile (dataFile, filename) {
    const dataFileUpdateService = this;

    if (dataFile.decompress) {
      fs.readFile(filename, function (err, buffer) {
        if (err) {
          // The download could not be read, as in fileReady.
          dataFileUpdateService.unhandled(dataFile, err);
          dataFileUpdateService.fail(
            dataFile,
            AutoUpdateStatus.AUTO_UPDATE_ERR_READING_STREAM,
            AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
          return;
        }

        zlib.gunzip(buffer, function (err, data) {
          if (err) {
            // Data that will not decompress has no row of its own.
            dataFileUpdateService.unhandled(dataFile, err);
            fs.unlink(filename, function () {
              dataFileUpdateService.fail(
                dataFile,
                AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
            });
            return;
          }

          const doneFileName = filename + '_done';

          fs.writeFile(doneFileName, data, function (err) {
            if (err) {
              // Nothing has been copied over the existing data file yet, so
              // it is any other error in the specification too.
              dataFileUpdateService.unhandled(dataFile, err);
              dataFileUpdateService.fail(
                dataFile,
                AutoUpdateStatus.AUTO_UPDATE_NEW_FILE_CANT_RENAME,
                AutoUpdateStatus.AUTO_UPDATE_UNKNOWN_ERROR);
              return;
            }
            dataFileUpdateService.fileReady(dataFile, doneFileName);
            fs.unlink(filename, function (err) {
              if (err) {
                dataFileUpdateService.unhandled(dataFile, err);
              }
            });
          });
        });
      });
    } else {
      dataFileUpdateService.fileReady(dataFile, filename);
    }
  }

  /**
   * Refreshes a data file that is held in memory with the bytes given. The
   * data file keeps the data it has if the refresh fails. Nothing is
   * downloaded and no file is written.
   *
   * @param {DataFile} dataFile the memory data file to refresh
   * @param {Buffer | Uint8Array} buffer the new data
   * @returns {boolean} false if the data file is already updating or the
   * refresh failed, which is also logged and reported through the
   * 'updateComplete' event
   * @deprecated Use refreshFromMemory, which throws the error of a refresh
   * that failed.
   */
  updateFromMemory (dataFile, buffer) {
    this._requireMemory(dataFile, buffer, 'updateDataFile');

    if (dataFile.updating) {
      return false;
    }
    dataFile.updating = true;

    const previous = dataFile.data;
    dataFile.data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

    // The data came from memory, not a file that was written, so the
    // message carries no try count.
    const refreshed = this.refreshDataFile(dataFile, false);
    if (!refreshed) {
      dataFile.data = previous;
    }
    dataFile.updating = false;
    this.complete(
      dataFile,
      refreshed
        ? AutoUpdateStatus.AUTO_UPDATE_SUCCESS
        : AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED);
    return refreshed;
  }

  /**
   * Refreshes a data file that is held in memory with the bytes given. The
   * data file keeps the data it has if the refresh fails. Nothing is
   * downloaded and no file is written. The result is for the caller alone,
   * so nothing is reported through the 'updateComplete' event and a failure
   * is not logged.
   *
   * @param {DataFile} dataFile the memory data file to refresh
   * @param {Buffer | Uint8Array} buffer the new data
   * @returns {string} AUTO_UPDATE_SUCCESS
   * @throws {DataUpdateError} when the data file is already updating or the
   * refresh failed
   */
  refreshFromMemory (dataFile, buffer) {
    this._requireMemory(dataFile, buffer, 'checkForUpdate');

    if (dataFile.updating) {
      throw errorForCaller("The data file '" + dataFile.identifier +
        "' is already updating.", AutoUpdateStatus.AUTO_UPDATE_IN_PROGRESS);
    }
    this.log('info', "Attempting to refresh Engine '" +
      engineName(dataFile) + "' with new data");
    const previous = dataFile.data;
    dataFile.updating = true;
    dataFile.data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    try {
      dataFile.refresh();
    } catch (e) {
      dataFile.data = previous;
      throw errorForCaller(refreshRowText(dataFile),
        AutoUpdateStatus.AUTO_UPDATE_REFRESH_FAILED, e);
    } finally {
      dataFile.updating = false;
    }
    return AutoUpdateStatus.AUTO_UPDATE_SUCCESS;
  }

  /**
   * Refuses new data that is not bytes, or a data file that is not held in
   * memory.
   *
   * @private
   * @param {DataFile} dataFile the data file to refresh
   * @param {*} buffer the new data
   * @param {string} instead the method for a data file read from a path
   */
  _requireMemory (dataFile, buffer, instead) {
    if (!(buffer instanceof Uint8Array)) {
      throw new TypeError('The new data must be a Buffer or a Uint8Array.');
    }
    if (dataFile.path) {
      throw new Error(
        "The data file '" + dataFile.identifier + "' is read from '" +
        dataFile.path + "', not held in memory. Use " + instead + '.');
    }
  }

  /**
   * Internal method to check the next update of a
   * datafile at a polling interval set on the datafile
   *
   * @param {DataFile} dataFile the datafile to check updates for
   */
  checkNextUpdate (dataFile) {
    try {
      const dataFileUpdateService = this;

      // Run update on start if specified to do so
      if (dataFile.updateOnStart && !dataFile.attemptedDownload) {
        dataFileUpdateService.updateDataFile(dataFile, true);
        return;
      }

      if (dataFile.autoUpdate) {
        const offset = minToMs(
          Math.floor(Math.random() *
            dataFile.updateTimeMaximumRandomisation) +
          1);

        // Each check waits for the polling interval, or until the
        // data says newer data is expected where that is later. Either way
        // the random offset is added, so that servers started together do
        // not all ask at once.
        let interval = offset + minToMs(dataFile.pollingInterval);
        const nextUpdate = dataFile.getNextUpdate().getTime() - Date.now();
        if (nextUpdate > 0) {
          interval = nextUpdate + offset;
        }

        scheduleUpdate(
          new WeakRef(this),
          new WeakRef(dataFile),
          Math.min(interval, MaximumTimerMilliseconds));
      }
    } catch (e) {
      // An error here has no row of its own, so it is logged as the
      // unhandled one, with its cause.
      this.log('error', unhandledErrorText(dataFile, e));
    }
  }

  /**
   * Method that registers a datafile with the update service
   *
   * @param {DataFile} dataFile the datafile to register
   */
  registerDataFile (dataFile) {
    dataFile.registered = true;
    const services = servicesFor(dataFile);
    const own = services.find(({ service }) => service.deref() === this) ||
      { service: new WeakRef(this), times: 0 };
    own.times++;
    servicesOf.set(dataFile,
      services.filter((entry) => entry !== own).concat(own));
    stateFor(this, dataFile).stopped = false;
    const startUpTasks = this.pipeline && this.pipeline.startUpTasks;
    if (startUpTasks) {
      this._startingDataFiles.push({ pipeline: this.pipeline, dataFile });
    }
    if (dataFile.updateOnStart) {
      this.log('info', 'Updating on start-up');
      if (startUpTasks) {
        // The builder waits for the update and gives its error to its caller.
        const task = this._updateOnStart(dataFile);
        task.catch(() => {});
        startUpTasks.push(task);
      } else {
        this.updateDataFile(dataFile, true);
      }
    } else {
      if (dataFile.autoUpdate) {
        this.checkNextUpdate(dataFile);
      }
    }

    // The file system watcher runs on its own setting, whatever autoUpdate
    // is, because watching a file downloads nothing.
    if (dataFile.fileSystemWatcher) {
      const serviceRef = new WeakRef(this);
      const dataFileRef = new WeakRef(dataFile);

      if (fs.existsSync(dataFile.path)) {
        watchDataFile(serviceRef, dataFileRef);
      } else {
        const checkWatcherCanStart = setInterval(function () {
          try {
            watchDataFile(serviceRef, dataFileRef);

            clearInterval(checkWatcherCanStart);
          } catch (e) {

          }
        }, 500);
      }
    }
  }
}

module.exports = DataFileUpdateService;
