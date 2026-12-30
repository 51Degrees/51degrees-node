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

const engines = require('fiftyone.pipeline.engines');
const core = require('fiftyone.pipeline.core');

const Engine = engines.Engine;
const BasicListEvidenceKeyFilter = core.BasicListEvidenceKeyFilter;
const Constants = core.Constants;
const ShareUsageEvidenceKeyFilter = require('./shareUsageEvidenceKeyFilter');
const ShareUsageTrackerEvidenceKeyFilter = require('./shareUsageTrackerEvidenceKeyFilter');
const ShareUsageTracker = require('./shareUsageTracker');
const ShareUsageBackOff = require('./shareUsageBackOff');
const packageVersions = require('./packageVersions');

// Usage sharing's warnings are also emitted at 'warning', a deprecated
// level, so that a listener on it still hears them until a later release
// emits them at 'warn' alone.
const DEPRECATED_WARNING_LEVEL = 'warning';

/**
 * Logs a warning from a usage sharing element at 'warn', and at the
 * deprecated 'warning' as well.
 *
 * @param {object} element the usage sharing element
 * @param {*} message the warning
 */
const warn = (element, message) => {
  element._log('warn', message);
  element._log(DEPRECATED_WARNING_LEVEL, message);
};
const zlib = require('zlib');
const url = require('url');

const os = require('os');
const { performance } = require('perf_hooks');
const crypto = require('crypto');

// The version of the Pipeline, read from the package that provides it, so
// that the usage shared names the release that is running.
const PIPELINE_VERSION =
  require('fiftyone.pipeline.core/package.json').version;

/**
 * The maximum number of code points in a piece of evidence's value which
 * can be added to the usage data being sent.
 */
const SHARE_USAGE_MAX_EVIDENCE_CODE_POINTS = 10000;

// The number of entries a message is started at.
const PACKAGE_SIZE_DEFAULT = 50;

/**
 * The default maximum number of entries waiting to be sent, unless ten times
 * the requested package size is larger.
 */
const MAX_QUEUE_SIZE_DEFAULT = 1000;

/**
 * The most characters the entries waiting to be sent hold together, or
 * QUEUE_CHARACTERS_PER_ENTRY for each entry the queue may hold where that is
 * more, up to QUEUE_CHARACTERS_LIMIT.
 */
const QUEUE_CHARACTERS_DEFAULT = 64 * 1024 * 1024;
const QUEUE_CHARACTERS_PER_ENTRY = 8 * 1024;
const QUEUE_CHARACTERS_LIMIT = 256 * 1000 * 1000;

/**
 * While the queue is full, a message is logged for the first entry dropped
 * and then once for every this many more, never one for each entry.
 */
const QUEUE_FULL_LOG_EVERY = 1000;

/**
 * The most characters of an answer's content that are logged.
 */
const LOGGED_CONTENT_LENGTH = 500;

/**
 * The default time in milliseconds to wait for the service to answer.
 */
const REQUEST_TIMEOUT_DEFAULT = 60000;

/**
 * The longest single wait during a pause. Longer pauses are waited out in
 * parts, as a timer cannot wait longer than about 24 days.
 */
const LONGEST_WAIT_MILLIS = 86400000;

/**
 * How long after the values that do not change while the element lives are
 * written that they are written again, in milliseconds.
 */
const INVARIANT_INTERVAL_MILLIS = 60 * 60 * 1000;

/**
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */

/**
 * Every element of a pipeline. One made by an earlier version of the core
 * package has them in flowElementsChain, and flowElements holds the last of
 * those that share a data key.
 *
 * @param {import('fiftyone.pipeline.core').Pipeline} pipeline the pipeline
 * @returns {ReadonlyArray<FlowElement>} the elements
 */
const allFlowElements = (pipeline) =>
  pipeline.allFlowElements || (pipeline.flowElementsChain ||
    Object.values(pipeline.flowElements || {})).flat(Infinity);

/**
 * The ShareUsage element sends usage data to 51Degrees in zipped batches
 */
class ShareUsage extends Engine {
  /**
   * Constructor for ShareUsage engine
   *
   * @param {object} options settings object for share usage.
   * @param {number} options.interval If exactly the same evidence values
   * are seen multiple times within this time limit (in milliseconds) then
   * they will only be shared once.
   * @param {number} options.requestedPackageSize The usage element
   * will group data into single requests before sending it.
   * This setting controls the minimum number of entries before
   * data is sent. The default is 50, or maximumQueueSize if that is smaller.
   * If you are sharing large amounts of data, increasing this value
   * is recommended in order to reduce the overhead of sending HTTP
   * messages.
   * For example, the 51Degrees cloud service uses a value of 2500.
   * @param {string} options.cookie The name of the cookie that holds the
   * session id. It has no effect unless trackSession is true. The cookie
   * itself is never shared unless its name starts with '51D_', as no other
   * cookie is.
   * @param {boolean} [options.shareAllQueryStringParameters] Deprecated, and
   * has no effect. A query string or HTTP form parameter is shared when its
   * name starts with '51D_' or a Flow Element of the Pipeline accepts it,
   * whatever the settings, apart from the evidence that is never shared.
   * @param {Array<string>|string|null} [options.queryWhitelist] Deprecated,
   * and has no effect, as shareAllQueryStringParameters says.
   * @param {Array<string>|string} options.headerBlacklist By default, all
   * HTTP headers except Cookie are shared. Individual headers can be
   * excluded from sharing by adding them to this list, or to one comma
   * separated string of them, as a configuration file gives a list.
   * @param {number} options.sharePercentage approximate proportion of
   * requests to be shared. 1 = 100%, 0.5 = 50%, etc..
   * @param {string} options.endpoint The target destination for usage
   * sharing data. The default is https://devices-v4.51degrees.com/new.ashx.
   * @param {boolean} options.shareAll If true, all evidence is shared apart
   * from the email address, the salt used for hashed email identifiers, the
   * request's query string and path, a sealed Human Confidence result and
   * its page id, and every cookie whose name does not start with '51D_'.
   * False by default.
   * @param {boolean} options.trackSession If true, the cookie named by
   * cookie is used to tell user sessions apart, so evidence already shared
   * is shared again when it comes from a new session. False by default. It
   * needs cookie to be set, and works the same whether or not shareAll is
   * true.
   * @param {number} options.maximumQueueSize The most entries held while
   * waiting to be sent. When the queue is full, new entries are dropped. The
   * default is 1000, or ten times requestedPackageSize if that is larger. The
   * queue is also full when its entries hold 64 Mi characters together, or
   * 8,192 for each entry it may hold if that is more, up to 256 million. An
   * entry longer than that divided by requestedPackageSize is dropped.
   * @param {number} options.requestTimeout The time in milliseconds to wait
   * for the service to answer before the send counts as failed. 60000 by
   * default.
   * @param {number} options.failuresToEnterRecovery The number of failed
   * sends within failuresWindowSeconds that pauses sending, from 1 to 100.
   * Usage data is still queued while sending is paused. 10 by default.
   * @param {number} options.failuresWindowSeconds The time in seconds over
   * which failed sends are counted. 100 by default.
   * @param {number} options.initialRecoveryDelaySeconds The length in
   * seconds of the first pause after failed sends. 2 by default.
   * @param {number} options.maxRecoveryDelaySeconds The longest a pause can
   * be, in seconds. 300 by default.
   * @param {number} options.recoveryMultiplier What the pause is multiplied
   * by each time the send tried when a pause ends fails. 2 by default.
   * @throws {RangeError} when maximumQueueSize is smaller than
   * requestedPackageSize, or a setting of the back off is out of range
   */
  constructor (
    {
      interval = 1200000,
      requestedPackageSize,
      cookie,
      shareAllQueryStringParameters = true,
      queryWhitelist,
      headerBlacklist,
      sharePercentage = 1,
      endpoint = 'https://devices-v4.51degrees.com/new.ashx',
      shareAll = false,
      trackSession = false,
      maximumQueueSize,
      requestTimeout = REQUEST_TIMEOUT_DEFAULT,
      failuresToEnterRecovery,
      failuresWindowSeconds,
      initialRecoveryDelaySeconds,
      maxRecoveryDelaySeconds,
      recoveryMultiplier
    } = {}) {
    super(...arguments);

    this.trackingCookie = cookie;

    this.shareAll = shareAll;

    this.trackSession = trackSession;

    // The session id and sequence number are kept in evidence, as the usage
    // data carries them separately. The deprecated query string settings
    // change nothing.
    const options = {
      cookie,
      keptQueryParameters: ['session-id', 'sequence'],
      headerBlacklist: core.listSetting(headerBlacklist),
      shareAll
    };

    // The element accepts no evidence, as none of what it shares changes a
    // result, so caching, the ETag and the Vary header never depend on it.
    // The flow data still keeps the evidence it would share, and, when
    // sessions are tracked, the session cookie for the tracker. The data
    // sent leaves out every cookie whose name does not start with 51D_.
    this.evidenceKeyFilter = new BasicListEvidenceKeyFilter([]);
    this.keptEvidenceKeyFilter = new ShareUsageEvidenceKeyFilter(
      { ...options, includeSession: trackSession });
    this.dataEvidenceKeyFilter = new ShareUsageEvidenceKeyFilter(
      { ...options, includeSession: false });
    this.trackerEvidenceKeyFilter = new ShareUsageTrackerEvidenceKeyFilter(
      { ...options, includeSession: trackSession });

    this.dataKey = 'shareUsage';

    this.tracker = new ShareUsageTracker({ interval });

    // A queue smaller than the default was enough for a message when the
    // default was 10, so it is still allowed and a full queue is sent.
    if (requestedPackageSize === undefined) {
      requestedPackageSize = maximumQueueSize === undefined
        ? PACKAGE_SIZE_DEFAULT
        : Math.max(1, Math.min(PACKAGE_SIZE_DEFAULT, maximumQueueSize));
    }
    this.requestedPackageSize = requestedPackageSize;

    this.sharePercentage = sharePercentage;

    // The entries waiting to be sent, oldest first.
    this.shareData = [];

    // The characters the entries waiting to be sent hold together.
    this.queuedCharacters = 0;

    // The entries dropped since any were last taken from the queue.
    this.dropped = 0;

    this.maximumQueueSize = maximumQueueSize === undefined
      ? Math.max(MAX_QUEUE_SIZE_DEFAULT, 10 * requestedPackageSize)
      : maximumQueueSize;
    if (!(this.maximumQueueSize >= requestedPackageSize)) {
      throw new RangeError(
        'maximumQueueSize cannot be smaller than requestedPackageSize.');
    }

    this.maximumQueueCharacters = Math.min(QUEUE_CHARACTERS_LIMIT,
      Math.max(QUEUE_CHARACTERS_DEFAULT,
        QUEUE_CHARACTERS_PER_ENTRY * this.maximumQueueSize));

    // The most characters in one entry, being its share of the queue when
    // the queue has just enough entries for a message.
    this.maximumEntryCharacters = Math.floor(
      this.maximumQueueCharacters / this.requestedPackageSize);

    this.requestTimeout = requestTimeout;

    // Pauses sending after repeated failed sends.
    this.backOff = new ShareUsageBackOff({
      failuresToEnterRecovery,
      failuresWindowSeconds,
      initialRecoveryDelaySeconds,
      maxRecoveryDelaySeconds,
      recoveryMultiplier
    });

    // True while a message is being sent. One is sent at a time.
    this.sending = false;

    // Starts sending again when a pause ends.
    this.resumeTimer = null;

    // A version 4 UUID that names this element in every record it writes,
    // created when it is built and never stored, so a process that starts
    // again, or a second element, has its own.
    this.processId = crypto.randomUUID();

    // When, by ShareUsage.now, the values that do not change while the
    // element lives were last written to a record, or null before the first.
    this.invariantWrittenAt = null;

    if (endpoint.includes('https://') === false &&
      endpoint.includes('http://') === false) {
      endpoint = 'https://' + endpoint;
    }
    this.endpoint = new url.URL(endpoint);
    switch (this.endpoint.protocol) {
      case 'http:':
        this.http = require('http');
        break;
      case 'https:':
        this.http = require('https');
        break;
    }
  }

  /**
   * The time in milliseconds, from a clock that only goes forward, which
   * decides when the values that do not change while the element lives are
   * written again. Tests replace it to move time on.
   *
   * @returns {number} the time now in milliseconds
   */
  static now () {
    return performance.now();
  }

  /**
   * Internal process method which uses the ShareUsageTracker
   * to determine whether to add usage data to a batch and adds it if necessary.
   *
   * @param {FlowData} flowData flowData to process
   */
  processInternal (flowData) {
    // Usage sharing never stops processing, so an error is logged here
    // rather than passed to the Pipeline.
    try {
      if (Math.random() <= this.sharePercentage) {
        // The tracker compares the values that would be shared.
        const found = this.getFoundEvidence(flowData);
        const cacheKey = {};
        for (const key of Object.keys(found)) {
          if (this.shares(this.trackerEvidenceKeyFilter, key, flowData)) {
            const passedOn = core.passedOnValue(key, found[key]);
            if (passedOn !== undefined) {
              cacheKey[key] = passedOn;
            }
          }
        }

        const share = this.tracker.track(cacheKey);
        if (share) {
          this.tracker.put(cacheKey);

          this.addToShareUsage(this.getDataFromEvidence(flowData));
        }
      }
    } catch (err) {
      this._log('error', flowData.textToLog(
        'Usage sharing could not record a request. ' +
        (err && err.stack ? err.stack : err), err, this));
    }
  }

  /**
   * The values the element finds to share, before its rules leave any out.
   * They are every value of the web request the web integration supplied
   * as server.http-request, under the key each has as evidence, and every
   * evidence value. Keys ignore letter case, so a key in both places is
   * one value, under the evidence spelling. The web request itself is not
   * one of them.
   *
   * @param {FlowData} flowData the flow data to look in
   * @returns {object} the values, keyed as evidence is
   */
  getFoundEvidence (flowData) {
    const found = {};
    // The name each value is held under in found, by that name folded.
    const names = {};
    const put = (key, value) => {
      const folded = String(key).toLowerCase();
      if (Object.prototype.hasOwnProperty.call(names, folded)) {
        delete found[names[folded]];
      }
      names[folded] = key;
      found[key] = value;
    };
    const httpRequest = flowData.evidence.get(Constants.evidenceHttpRequest);
    if (httpRequest !== null && typeof httpRequest === 'object') {
      for (const [key, value] of Object.entries(httpRequest)) {
        if (value !== undefined && value !== null) {
          put(key, value);
        }
      }
    }
    for (const [key, value] of Object.entries(flowData.evidence.getAll())) {
      put(key, value);
    }
    return found;
  }

  /**
   * Creates a ShareUsageData instance populated from the evidence
   * within the flow data provided.
   *
   * @param {FlowData} flowData the flow data containing the evidence to use
   * @returns {ShareUsageData} New ShareUsageData instance, populated from the evidence
   * provided
   */
  getDataFromEvidence (flowData) {
    const data = new ShareUsageData();
    const found = this.getFoundEvidence(flowData);

    Object.keys(found).forEach(key => {
      const value = found[key];
      // Evidence keys are compared ignoring case, and the evidence keeps the
      // letters of the key that first arrived.
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'server.client-ip') {
        // The client IP is dealt with separately for backwards
        // compatibility purposes.
        data.clientIP = value;
      } else if (lowerKey === 'query.session-id') {
        // The SessionID is dealt with separately.
        data.sessionId = value;
      } else if (lowerKey === 'query.sequence') {
        // The Sequence is dealt with separately.
        // Text that only starts with digits is not a number.
        const sequence = /^\s*[+-]?\d+\s*$/.test(value)
          ? Number(value)
          : NaN;

        if (Number.isSafeInteger(sequence)) {
          data.sequence = sequence;
        } else {
          const text =
            `The value '${value}' could not be parsed to an integer.`;
          this._log('error', flowData.textToLog(text, undefined, this));
        }
      } else {
        // Check if we can send this piece of evidence
        if (this.shares(this.dataEvidenceKeyFilter, key, flowData)) {
          const passedOn = core.passedOnValue(key, value);
          if (passedOn !== undefined) {
            data.tryAddToData(key, passedOn);
          }
        }
      }
    });
    return data;
  }

  /**
   * Whether a key is shared. A query string or form parameter the filter
   * leaves out is still shared when a Flow Element of the Pipeline accepts
   * it, being Evidence the Pipeline uses, as the element's specification
   * lists it where the element gives that list. Evidence that is never shared
   * stays left out.
   *
   * @param {ShareUsageEvidenceKeyFilter} filter the filter to ask first
   * @param {string} key the evidence key
   * @param {FlowData} flowData the flow data being processed
   * @returns {boolean} true if the key is shared
   */
  shares (filter, key, flowData) {
    if (filter.filterEvidenceKey(key)) {
      return true;
    }
    // The session id and sequence are carried separately, never as values.
    const lowerKey = key.toLowerCase();
    if (lowerKey === 'query.session-id' || lowerKey === 'query.sequence') {
      return false;
    }
    return ShareUsageEvidenceKeyFilter.isParameter(key) &&
      allFlowElements(flowData.pipeline).some((element) => {
        // An element whose filter accepts more than its specification
        // lists, as the JavaScript Builder's does, is asked about the
        // keys its specification lists.
        const filter = element.specifiedEvidenceKeyFilter ||
          element.evidenceKeyFilter;
        return filter !== undefined && filter.filterEvidenceKey(key);
      });
  }

  /**
   * Marks the usage sharing element, which a Pipeline builder puts after
   * every other Flow Element, outside any parallel group, and refuses
   * anywhere else.
   *
   * @returns {boolean} true
   */
  get isUsageSharing () {
    return true;
  }

  getConstantXml () {
    if (!this.constantXml) {
      const osVersion = `${new ReplacedString(process.platform).result} ${new ReplacedString(os.release()).result}`;
      const nodeVersion = new ReplacedString(process.versions.node).result;

      let xml = '';

      // The version number of the Pipeline API
      xml += `<Version>${new ReplacedString(PIPELINE_VERSION).result}</Version>`;
      // Write Pipeline information
      // The product name
      xml += '<Product>Pipeline</Product>';
      // The flow elements in the current pipeline
      this.getFlowElements().forEach(element => {
        xml += `<FlowElement>${element}</FlowElement>`;
      });
      // Every 51Degrees package in use, with its version, so that the
      // spread of each package's releases can be measured
      const elements = this.pipelines.length === 1
        ? allFlowElements(this.pipelines[0])
        : [];
      packageVersions(elements).forEach(({ name, version }) => {
        xml += `<Package Name="${new ReplacedString(name).result}">` +
          `${new ReplacedString(version).result}</Package>`;
      });
      xml += '<Language>Node.JS</Language>';
      // The software language version
      xml += `<LanguageVersion>${nodeVersion}</LanguageVersion>`;
      // The IP address of this server
      xml += '<ServerIP>' + new ReplacedString(serverAddress()).result +
        '</ServerIP>';
      // The OS name and version
      xml += `<Platform>${osVersion}</Platform>`;
      this.constantXml = xml;
    }
    return this.constantXml;
  }

  /**
   * Internal method which adds to the share usage bundle (generating XML)
   *
   * @param {object} data key value store of current
   * evidence in FlowData (filtered by the ShareUsageEvidenceKeyFilter)
   */
  addToShareUsage (data) {
    // When the queue is full, the newest entries are dropped.
    if (this.shareData.length >= this.maximumQueueSize) {
      this.drop();
      return;
    }

    let xml = '';

    xml += '<Device>';

    // The process identifier, in every record, which ties a record that
    // leaves out the invariant data to the record that carries it
    xml += `<ProcessId>${this.processId}</ProcessId>`;
    // The SessionID used to track a series of requests
    xml += '<SessionId>' + new ReplacedString(data.sessionId).result +
      '</SessionId>';
    // The sequence number of the request in a series of requests.
    xml += '<Sequence>' + new ReplacedString(data.sequence).result +
      '</Sequence>';
    // The UTC date and time this entry was written, to the second
    const date = new Date().toISOString().substring(0, 19);
    xml += `<DateSent>${date}</DateSent>`;

    // The invariant data, in the first record and again in the first once an
    // hour has passed since it was last written. The client IP goes between
    // two parts of it.
    let invariant = '';
    const now = ShareUsage.now();
    if (this.invariantWrittenAt === null ||
      now - this.invariantWrittenAt >= INVARIANT_INTERVAL_MILLIS) {
      invariant = this.getConstantXml();
    }
    const server = invariant.indexOf('<ServerIP>');
    const split = server < 0 ? invariant.length : server;
    xml += invariant.substring(0, split);
    // The client IP of the request, empty where there is none
    xml += '<ClientIP>' + new ReplacedString(data.clientIP).result +
      '</ClientIP>';
    xml += invariant.substring(split);

    // Write all other evidence data that has been included.
    Object.keys(data.evidenceData).forEach(categoryKey => {
      const categoryValue = data.evidenceData[categoryKey];
      fieldsInOrder(data, categoryKey).forEach(entryKey => {
        const entryValue = categoryValue[entryKey];
        const replacedString = new ReplacedString(entryValue);
        // Write start element
        if (categoryKey.length > 0) {
          const name = new ReplacedString(entryKey).result;
          xml += `<${categoryKey} Name="${name}"`;
        } else {
          xml += `<${entryKey}`;
        }
        // Write any attributes
        if (replacedString.escaped) {
          xml += ' escaped="true"';
        }
        if (replacedString.truncated) {
          xml += ' truncated="true"';
        }
        // End the start element
        xml += '>';
        // Write the value
        xml += replacedString.result;
        // Write end element
        if (categoryKey.length > 0) {
          xml += `</${categoryKey}>`;
        } else {
          xml += `</${entryKey}>`;
        }
      });
    });

    xml += '</Device>';

    if (this.shareData.length === 0) {
      this.queuedCharacters = 0;
    }
    if (xml.length > this.maximumEntryCharacters) {
      this.drop('A usage sharing entry is longer than the ' +
        `${this.maximumEntryCharacters} characters allowed`);
      return;
    }
    if (this.queuedCharacters + xml.length > this.maximumQueueCharacters) {
      this.drop();
      return;
    }
    this.queuedCharacters += xml.length;
    // Held as one piece of text, not the pieces it was built from.
    this.shareData.push(Buffer.from(xml, 'utf8').toString('utf8'));
    if (invariant !== '') {
      this.invariantWrittenAt = now;
    }

    this.sendShareUsage();
  }

  /**
   * Counts an entry that is dropped, and logs the first and then one in every
   * QUEUE_FULL_LOG_EVERY.
   *
   * @param {string} reason why the entry is dropped
   */
  drop (reason = 'The usage sharing queue is full at ' +
    `${this.shareData.length} entries`) {
    this.dropped++;
    if (this.dropped === 1 || this.dropped % QUEUE_FULL_LOG_EVERY === 0) {
      warn(this, `${reason}, so usage data is being dropped. ` +
        `${this.dropped} entries have been dropped since a message was last ` +
        'taken from the queue.');
    }
  }

  /**
   * Internal method to start sending the share usage bundle to the 51Degrees
   * servers. Nothing starts if a message is already being sent, if fewer
   * than requestedPackageSize entries are queued, or while sending is paused
   * after failed sends, in which case a timer starts sending when the pause
   * ends.
   */
  sendShareUsage () {
    if (this.sending) {
      return;
    }
    const pause = this.backOff.remaining(ShareUsageBackOff.now());
    if (pause > 0) {
      this.scheduleResume(pause);
      return;
    }
    if (this.shareData.length < this.requestedPackageSize) {
      return;
    }
    this.sending = true;
    this.sendNext();
  }

  /**
   * Start sending when the pause ends.
   *
   * @param {number} pause the milliseconds until the pause ends
   */
  scheduleResume (pause) {
    if (this.resumeTimer) {
      return;
    }
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      this.sendShareUsage();
    }, Math.min(pause, LONGEST_WAIT_MILLIS));
    // The timer does not keep the process running.
    this.resumeTimer.unref();
  }

  /**
   * Send one message of at most twice requestedPackageSize entries, then the
   * next until fewer than requestedPackageSize are queued or a failed send
   * pauses sending.
   */
  sendNext () {
    const shareData = this.shareData.splice(0, 2 * this.requestedPackageSize);
    for (const entry of shareData) {
      this.queuedCharacters -= entry.length;
    }
    this.dropped = 0;
    const done = accepted => {
      let pause = 0;
      if (accepted) {
        if (this.backOff.succeeded()) {
          this._log('info', 'Usage sharing resumed after a send succeeded.');
        }
      } else {
        pause = this.backOff.failed(ShareUsageBackOff.now());
        if (pause > 0) {
          warn(this, `Usage sharing paused for ${pause / 1000} ` +
            'seconds after failed sends. Usage data is still queued, up to ' +
            'the maximum queue size, and sending starts again when the pause ' +
            'ends.');
          this.scheduleResume(pause);
        }
      }
      if (pause > 0 || this.shareData.length < this.requestedPackageSize) {
        this.sending = false;
        return;
      }
      this.sendNext();
    };
    // An error here counts as a failed send.
    let data;
    try {
      data = `<Devices>${shareData.join('')}</Devices>`;
    } catch (e) {
      warn(this, e);
      done(false);
      return;
    }
    this.post(data, done);
  }

  /**
   * Post one message to the 51Degrees servers.
   *
   * @param {string} data the XML to send
   * @param {Function} done called once with true if the service accepted the
   * message, or false if the send failed
   */
  post (data, done) {
    const usageEngine = this;
    let finished = false;
    const finish = accepted => {
      if (finished === false) {
        finished = true;
        done(accepted);
      }
    };

    const options = {
      hostname: this.endpoint.hostname,
      path: this.endpoint.pathname + this.endpoint.search,
      port: this.endpoint.port,
      method: 'POST',
      headers: { 'Content-Encoding': 'gzip', 'Content-Type': 'text/xml' },
      timeout: this.requestTimeout
    };

    const send = function (err, buffer) {
      if (err) {
        warn(usageEngine, err);
        finish(false);
        return;
      }
      try {
        const req = usageEngine.http.request(options, function (res) {
          usageEngine._log('debug', `Usage data sent. Response code ${res.statusCode}`);
          if (res.statusCode === 200) {
            // Reads the answer so the connection can be used again.
            res.resume();
            finish(true);
            return;
          }
          let content = '';
          res.setEncoding('utf8');
          res.on('data', chunk => {
            if (content.length < LOGGED_CONTENT_LENGTH) {
              content += chunk;
            }
          });
          res.on('end', function () {
            warn(usageEngine, 'Usage sharing sent a message and ' +
              `the service answered ${res.statusCode} with content ` +
              `'${content.substring(0, LOGGED_CONTENT_LENGTH)}'.`);
            finish(false);
          });
          res.on('error', function () {
            finish(false);
          });
          res.on('close', function () {
            finish(false);
          });
        });
        req.on('timeout', function () {
          req.destroy(new Error(
            `Usage sharing had no answer within ${usageEngine.requestTimeout} ms`));
        });
        req.on('error', function (e) {
          warn(usageEngine, e);
          finish(false);
        });
        req.write(buffer);
        req.end();
      } catch (e) {
        warn(usageEngine, e);
        finish(false);
      }
    };
    try {
      zlib.gzip(data, send);
    } catch (e) {
      warn(this, e);
      finish(false);
    }
  }

  /**
   * Return a list of FlowElements in the pipeline.
   * If the list is null then populate from the pipeline.
   * If there are multiple or no pipelines then log an error.
   *
   * @returns {Array<FlowElement>} list of flow elements
   */
  getFlowElements () {
    if (!this.flowElements) {
      /**
       * @type {Array<FlowElement>}
       */
      this.flowElements = [];
      if (this.pipelines.length === 1) {
        const list = [];
        for (const value of allFlowElements(this.pipelines[0])) {
          list.push(value.constructor.name);
        }
        this.flowElements = list;
      } else {
        // This element has somehow been registered to too
        // many (or zero) pipelines.
        // This means we cannot know the flow elements that
        // make up the pipeline so a warning is logged
        // but otherwise, the system can continue as normal.
        this._log('warn', 'Share usage element registered ' +
          `to ${this.pipelines.length > 0 ? 'too many' : 'no'}` +
          ' pipelines. Unable to send share usage information.');
      }
    }
    return this.flowElements;
  }
}

/**
 * The first address of this server that is not a loopback address, an IPv4
 * address before an IPv6 one, or an empty string where there is none.
 *
 * @returns {string} the address
 */
function serverAddress () {
  let interfaces = {};
  try {
    interfaces = os.networkInterfaces();
  } catch (e) {
    // The addresses of this server cannot be read.
  }
  const addresses = [];
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (!entry.internal) {
        addresses.push(entry);
      }
    }
  }
  const address = addresses.find(
    (entry) => entry.family === 'IPv4' || entry.family === 4) ||
    addresses[0];
  return address ? address.address : '';
}

/**
 * The characters that are written another way, being the special characters
 * of XML and every one that XML 1.0 does not allow. It allows tab, line feed,
 * carriage return, and the ranges U+0020 to U+D7FF, U+E000 to U+FFFD and
 * U+10000 to U+10FFFF.
 */
const REPLACED_CHARS =
  /[&"'<>]|[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

/**
 * Prepares a value for the XML. A value that is not a string is written as
 * its text, and undefined and null as nothing. A value over the maximum
 * number of code points is cut, special XML characters are escaped, and a
 * character XML 1.0 does not allow is written as \x and four lower case
 * hexadecimal digits of its code. A surrogate pair is one valid character
 * and is kept whole.
 */
class ReplacedString {
  constructor (text) {
    this.result = '';
    this.escaped = false;
    this.truncated = false;
    if (text !== undefined && text !== null) {
      // The limit counts code points, so a character is never cut in two.
      let value = String(text);
      const points = Array.from(value);
      if (points.length > SHARE_USAGE_MAX_EVIDENCE_CODE_POINTS) {
        this.truncated = true;
        value = points.slice(0, SHARE_USAGE_MAX_EVIDENCE_CODE_POINTS)
          .join('');
      }
      this.result = value.replace(REPLACED_CHARS, (char) => {
        const known = ESCAPED_CHARS[char];
        if (known !== undefined) {
          return known;
        }
        this.escaped = true;
        return '\\x' + char.charCodeAt(0).toString(16).padStart(4, '0');
      });
    }
  }
}

const ESCAPED_CHARS = {
  '&': '&amp;',
  '"': '&quot;',
  "'": '&apos;',
  '<': '&lt;',
  '>': '&gt;'
};

/**
 * Internal class that is used to store details of data in memory
 * prior to it being sent to 51Degrees.
 */
class ShareUsageData {
  constructor () {
    this.evidenceData = {};
    // The fields of each category, in the order they were added.
    this.fieldOrder = new Map();
    this.sessionId = '';
    this.clientIP = '';
    this.sequence = '';
  }

  /**
   * Try to add data to shared usage
   *
   * @param {string} key key to add by
   * @param {*} value value to add
   */
  tryAddToData (key, value) {
    // Get the category and field names from the evidence key.
    let category = '';
    let field = key;

    const firstSeparator = key.indexOf('.');
    if (firstSeparator > 0) {
      category = key.substring(0, firstSeparator);
      field = key.substring(firstSeparator + 1);
    }

    // Add the evidence to the dictionary.
    let categoryDict = this.fieldOrder.has(category)
      ? this.evidenceData[category]
      : undefined;
    if (!categoryDict) {
      categoryDict = {};
      this.evidenceData[category] = categoryDict;
      this.fieldOrder.set(category, new Set());
    }
    categoryDict[field] = value.toString();
    this.fieldOrder.get(category).add(field);
  }
}

/**
 * The fields of a category in the order they were added. An object lists the
 * names that are whole numbers before the others.
 *
 * @param {ShareUsageData} data the data that has the category
 * @param {string} category the category
 * @returns {Array<string>} the fields
 */
function fieldsInOrder (data, category) {
  const fields = Object.keys(data.evidenceData[category]);
  const added = data.fieldOrder && data.fieldOrder.get(category);
  if (!added || !/^\d+$/.test(fields[0])) {
    return fields;
  }
  // A field put in the data some other way goes last.
  const present = new Set(fields);
  return [...new Set([...added, ...fields])]
    .filter((field) => present.has(field));
}

// Reads another element's lazy properties only with getAsync, so a Cloud
// Request Engine before it need not wait for its response.
Object.defineProperty(ShareUsage.prototype, 'readsLazyPropertiesAsync', {
  value: true
});

module.exports = ShareUsage;
