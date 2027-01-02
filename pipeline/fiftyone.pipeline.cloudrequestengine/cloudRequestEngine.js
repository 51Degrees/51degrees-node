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

const util = require('util');
const Engine = require('fiftyone.pipeline.engines').Engine;
const AspectDataDictionary = require('fiftyone.pipeline.engines')
  .AspectDataDictionary;
const BasicListEvidenceKeyFilter = require('fiftyone.pipeline.core')
  .BasicListEvidenceKeyFilter;
const EvidenceKeyFilter = require('fiftyone.pipeline.core')
  .EvidenceKeyFilter;
const Constants = require('fiftyone.pipeline.core').Constants;
const passedOnValue = require('fiftyone.pipeline.core').passedOnValue;
const sharedValues = require('./sharedValues');
const errorMessages = require('./errorMessages');
const RequestClient = require('./requestClient');
const RequestClientError = require('./requestClientError');
const CloudRequestError = require('./cloudRequestError');
const CloudDiscoveryState = require('./cloudDiscoveryState');
const humanConfidence = require('./humanConfidence');
const hiding = require('./hiding');

const { fieldName } = humanConfidence;

// Names the cloud service reads its credentials, property list and sealed
// Human Confidence result from, which Evidence must not supply under any
// prefix or in any letter case. The engine sends the sealed result itself,
// and only from query.humanconfidence, so a value under a header, a cookie,
// another prefix or none is never sent. The page a sealed result came from
// is only for the engine, so it is not sent either.
const reservedFields = [
  'resource', 'license', 'licence', 'values',
  'humanconfidence', 'humanconfidencepage'
];

// The transaction and its older name challenge, which Evidence must not
// supply where the request holds a humanconfidence value. Any other request
// sends them, as the cloud service reads a transaction the caller issued on
// an ordinary call.
const transactionFields = ['transaction', 'challenge'];

// The transactions each engine has given to pages, kept where no consumer
// can read them.
const transactionStores = new WeakMap();

// For each engine, the values secretsIn gave for each Flow Data it has
// processed, kept because a page's transaction is taken once.
const messageSecrets = new WeakMap();

// For each engine, the transaction last found for the page of each Flow Data.
const pageTransactions = new WeakMap();

// Each Flow Data for which a call sent a sealed Human Confidence result, a
// transaction, or a challenge, or whose values were left out of a null reason.
// The answer is not cached.
const sentSecrets = new WeakSet();

/**
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 * @typedef {import('fiftyone.pipeline.core').Evidence} Evidence
 * @typedef {import('fiftyone.pipeline.core').Pipeline} Pipeline
 */

// Whether an object has a member of its own by that name, so that a name
// such as constructor is not found on the prototype.
const hasOwn = (object, name) =>
  Object.prototype.hasOwnProperty.call(object, name);

// Whether each element data the engine has made may be cached.
const cacheableData = new WeakMap();

// The discovery attempt each engine is making, shared by the build and every
// process that starts while it is under way.
const discoveryAttempts = new WeakMap();

// The failures to a discovery request that got no answer, a 5xx, or a 429
// (rate limiting, RFC 6585 section 4), which are treated as transient.
const transientFailures = new WeakSet();

// The engines that read their endpoint from the deprecated variable name
// and have not yet logged that they did.
const oldEndpointVariableUnreported = new WeakSet();

// For an engine in no Pipeline when its build attempt failed, what the
// first process logs.
const unloggedBuildFailures = new WeakMap();

// What each engine's discovery fetched, the evidence keys and the
// accessible properties answer as JSON text, for getDiscoveryState.
const discoveredKeys = new WeakMap();
const discoveredProperties = new WeakMap();

// For an engine in its recovery period, when discovery may next be tried,
// as a performance.now() time, and the failure, so that until then nothing
// waits for discovery.
const discoveryHeldBack = new WeakMap();

// For each engine, the performance.now() times of the requests whose
// discovery failed since the build, within the failures window.
const discoveryFailures = new WeakMap();

// The failures of the attempt made when the engine was built, which the
// specification answers with a retry on first use rather than a recovery
// period, so they are not counted.
const buildFailures = new WeakSet();

// The errors given to a request that discoveryHeldBack stopped, which made
// no request, so they are not logged as a failed discovery.
const heldBackErrors = new WeakSet();

// The errors the time limit gives, whose message is used as it is.
const timeLimitErrors = new WeakSet();

// The longest delay setTimeout accepts. A longer one fires straight away.
const LONGEST_TIMER_MILLISECONDS = 2147483647;

// A request to the cloud service that reached the time limit, given the
// address and the limit in seconds.
const REQUEST_TIMED_OUT = "The cloud service at '%s' did not complete its " +
  'answer within %s seconds, so the request was stopped. The Cloud ' +
  "Request Engine's timeoutSeconds option sets the time limit.";

// A request made while discovery is held back, given the seconds left and
// the failure.
const DISCOVERY_HELD_BACK = "The Cloud Request Engine's discovery " +
  'requests failed, so it tries them again in %s seconds and sends no ' +
  'request to the cloud service until then. %s';

// A seconds option that is not a number, given its name and value.
const SECONDS_NOT_NUMBER = "The Cloud Request Engine's %s option is '%s', " +
  'which is not a number of seconds.';

// A number option that is not a number, given its name and value.
const NOT_NUMBER = "The Cloud Request Engine's %s option is '%s', which " +
  'is not a number.';

/**
 * Counts a request whose discovery failed since the build in a way that
 * would not stop the build, such as no answer or a 5xx. Once
 * failuresToEnterRecovery requests have failed within
 * failuresWindowSeconds, discovery is held back for recoverySeconds, as
 * Recovery Mode in cloud-request-engine.md describes. Each request waiting
 * for a failed attempt counts, so a busy engine starts the recovery period
 * after one failed attempt, and a quiet one after a few.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {*} errors what the request's discovery failed with
 */
function countDiscoveryFailure (engine, errors) {
  if (!(engine.recoverySeconds > 0) ||
    transientFailures.has(errors) === false || buildFailures.has(errors)) {
    return;
  }
  const now = performance.now();
  const windowMilliseconds = engine.failuresWindowSeconds * 1000;
  const times = (discoveryFailures.get(engine) || [])
    .filter((time) => now - time < windowMilliseconds);
  times.push(now);
  if (times.length >= engine.failuresToEnterRecovery) {
    discoveryFailures.delete(engine);
    discoveryHeldBack.set(engine, {
      until: now + engine.recoverySeconds * 1000,
      failure: errors.map((error) => error.message).join(' ')
    });
  } else {
    discoveryFailures.set(engine, times);
  }
}

/**
 * The errors for a request made while discovery is held back, saying when
 * it is tried again and why it failed, or undefined when it is not held
 * back.
 *
 * @param {CloudRequestEngine} engine the engine
 * @returns {Array<CloudRequestError>|undefined} the errors, or undefined
 */
function heldBackRefusal (engine) {
  const held = discoveryHeldBack.get(engine);
  if (held === undefined) {
    return undefined;
  }
  const left = held.until - performance.now();
  if (left <= 0) {
    discoveryHeldBack.delete(engine);
    return undefined;
  }
  const errors = [new CloudRequestError(util.format(
    DISCOVERY_HELD_BACK, (left / 1000).toFixed(1),
    held.failure))];
  heldBackErrors.add(errors);
  return errors;
}

/**
 * The values left out of a request's log entries and error messages, being
 * those in its Evidence and the transaction the engine keeps for its page.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {FlowData} flowData the Flow Data
 * @returns {Array<string|undefined>} the values
 */
function secretsIn (engine, flowData) {
  const found = transactionStores.get(engine)
    .peek(humanConfidence.pageOf(flowData.evidence));
  const seen = pageTransactions.get(engine);
  if (found !== undefined) {
    seen.set(flowData, found);
  }
  return humanConfidence.secretsIn(flowData.evidence)
    .concat(seen.get(flowData));
}

/**
 * Keeps the values secretsIn gives, before a page's transaction is taken.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {FlowData} flowData the Flow Data
 * @returns {Array<string|undefined>} the values
 */
function keepSecrets (engine, flowData) {
  const secrets = secretsIn(engine, flowData);
  messageSecrets.get(engine).set(flowData, secrets);
  return secrets;
}

/**
 * The values kept for a Flow Data and those it has now.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {FlowData} flowData the Flow Data
 * @returns {Array<string|undefined>} the values
 */
function secretsOf (engine, flowData) {
  return (messageSecrets.get(engine).get(flowData) || [])
    .concat(secretsIn(engine, flowData));
}

/**
 * The values left out of a request's log entries and error messages, for
 * every Cloud Request Engine in the Pipeline. Each transaction kept for the
 * request's page is read and stays kept.
 *
 * @param {CloudRequestEngine} engine the engine asking
 * @param {FlowData} flowData the Flow Data
 * @returns {Array<string|undefined>} the values
 */
function everySecret (engine, flowData) {
  return everyEngine(engine, flowData.pipeline)
    .flatMap((element) => secretsOf(element, flowData));
}

/**
 * Gives what leaves the License Key of every Cloud Request Engine in the
 * Pipeline, the value of every License Key parameter, and the request's
 * secrets out of a text. The values are those held when this is called.
 *
 * @param {CloudRequestEngine} engine the engine asking
 * @param {FlowData} flowData the Flow Data
 * @returns {function(string): string} gives a text without them
 */
function hiderFor (engine, flowData) {
  const held = humanConfidence.licenseKeysIn(flowData.evidence);
  return hiding.hiderOf(
    everyLicenseKey(engine, flowData.pipeline).concat(held.given),
    everySecret(engine, flowData).concat(held.sent),
    humanConfidence.hidden);
}

/**
 * A cloud response with the License Keys left out of every string in it. It is
 * changed in place.
 *
 * @param {*} value the response, or a part of it
 * @param {string[]} keys what to hide for the License Keys
 * @param {boolean} [top] whether this is the whole response, whose errors and
 * warnings lists are messages
 * @param {boolean} [message] whether this is part of a message, which has the
 * value of every License Key parameter left out as well
 * @returns {*} the response, or the part, without the keys
 */
function withoutKeys (value, keys, top = true, message = false) {
  if (typeof value === 'string') {
    return hiding.hideInText(
      value, keys, [], humanConfidence.hidden, message);
  }
  if (value !== null && typeof value === 'object') {
    for (const name of Object.keys(value)) {
      value[name] = withoutKeys(value[name], keys, false, message ||
        (top && (name === 'errors' || name === 'warnings')) ||
        name.toLowerCase().endsWith('nullreason'));
    }
  }
  return value;
}

/**
 * Makes a request through the engine's request client within the engine's
 * time limit. At the limit the client gets one more pass of the event loop,
 * to finish an answer that has arrived. If it doesn't, the promise rejects
 * with an error that says so, whatever the client does, and the signal given
 * to the client is aborted, which stops the request wherever it has got to.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {string} url the address, for the error
 * @param {Function} send makes the request, given the options for the
 * client, and returns its promise
 * @param {Array<string|undefined>} [withheld] the other values to leave out of
 * an error
 * @param {string[]} [keys] what to hide for the License Keys
 * @returns {Promise<string>} the answer
 */
function timedRequest (engine, url, send, withheld = [],
  keys = licenseKeys(engine)) {
  // A client that throws before it has sent anything throws to the caller
  // as it would with no time limit, with the License Key and the withheld
  // values left out of the error's message and stack.
  const start = (options) => {
    try {
      return send(options);
    } catch (error) {
      throw hiding.hideInError(error, keys, withheld,
        humanConfidence.hidden);
    }
  };
  const limit = Math.min(engine.timeoutSeconds * 1000,
    LONGEST_TIMER_MILLISECONDS);
  if (!(limit > 0)) {
    return start(undefined);
  }
  const controller = new AbortController();
  const sent = start({ signal: controller.signal });
  return new Promise(function (resolve, reject) {
    let lastPass;
    const giveUp = function () {
      const message = util.format(REQUEST_TIMED_OUT, url,
        engine.timeoutSeconds);
      const error = new RequestClientError(message, { content: message });
      timeLimitErrors.add(error);
      reject(error);
      controller.abort();
    };
    // Node runs the timers that are due before it reads from the network, and
    // setImmediate callbacks after. So when other work has held the process
    // past the limit, the client gets one more pass of the event loop to
    // finish an answer that has arrived.
    const timer = setTimeout(function () {
      lastPass = setImmediate(giveUp);
    }, limit);
    const clearLimit = function () {
      clearTimeout(timer);
      clearImmediate(lastPass);
    };
    Promise.resolve(sent).then(function (body) {
      clearLimit();
      resolve(body);
    }, function (error) {
      clearLimit();
      reject(error);
    });
  });
}

/**
 * What to hide for the engine's License Key.
 *
 * @param {CloudRequestEngine} engine the engine
 * @returns {string[]} the values, none where it has no License Key
 */
function licenseKeys (engine) {
  return hiding.licenseKeysOf(
    engine.licenseKey === '' ? null : engine.licenseKey);
}

/**
 * Every Cloud Request Engine in a Pipeline, those in a parallel group
 * included.
 *
 * @param {CloudRequestEngine} engine the engine asking, which is always given
 * @param {Pipeline} [pipeline] the Pipeline
 * @returns {CloudRequestEngine[]} the engines
 */
function everyEngine (engine, pipeline) {
  const elements = (pipeline && pipeline.flowElementsChain) || [];
  return [...new Set([engine, ...elements.flat(Infinity)])]
    .filter((element) => element instanceof CloudRequestEngine);
}

/**
 * What to hide for the License Key of every Cloud Request Engine in a
 * Pipeline.
 *
 * @param {CloudRequestEngine} engine the engine asking
 * @param {Pipeline} [pipeline] the Pipeline
 * @returns {string[]} the values
 */
function everyLicenseKey (engine, pipeline) {
  return everyEngine(engine, pipeline).flatMap(licenseKeys);
}

/**
 * An answer from the cloud service as the engine reads it, with the License
 * Key left out of every value, reason and name in it. A string or a number
 * with nothing left out stays as it came.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {string} body the answer as it arrived
 * @returns {string} the answer without the key
 */
function withoutKey (engine, body) {
  return hiding.hideInJson(body, licenseKeys(engine), humanConfidence.hidden);
}

/**
 * An answer parsed for its errors and warnings lists, whose numbers are
 * given as the text the answer has for them.
 *
 * @param {string} body the answer as it arrived
 * @returns {*} the answer parsed, or undefined where it is not JSON
 */
function messagesIn (body) {
  let answer;
  try {
    answer = JSON.parse(body);
  } catch (e) {
    return undefined;
  }
  return answer !== null && typeof answer === 'object' &&
    (Array.isArray(answer.errors) || Array.isArray(answer.warnings))
    ? hiding.parseMessages(body)
    : answer;
}

/**
 * Reads a number setting.
 *
 * @param {*} value the setting
 * @param {string} name the setting's name, for the error
 * @param {number} defaultValue the value when the setting is absent
 * @param {string} [refusal] the error's text, given the name and value
 * @returns {number} the number, or the default where the setting is
 * absent, empty or only whitespace
 * @throws {TypeError} when the setting is not a number
 */
function numberSetting (value, name, defaultValue, refusal = NOT_NUMBER) {
  if (value === undefined || value === null ||
    (typeof value === 'string' && value.trim() === '')) {
    return defaultValue;
  }
  const number = typeof value === 'number' || typeof value === 'string'
    ? Number(value)
    : NaN;
  if (Number.isNaN(number)) {
    throw new TypeError(util.format(refusal, name, value));
  }
  return number;
}

/**
 * Reads a setting given in seconds.
 *
 * @param {*} value the setting
 * @param {string} name the setting's name, for the error
 * @param {number} defaultSeconds the value when the setting is absent
 * @returns {number} the seconds, or the default where the setting is
 * absent, empty or only whitespace
 * @throws {TypeError} when the setting is not a number
 */
function secondsSetting (value, name, defaultSeconds) {
  return numberSetting(value, name, defaultSeconds, SECONDS_NOT_NUMBER);
}

/**
 * The properties of each product in an accessible properties answer, as
 * flowElementProperties holds them.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {object} answer the accessible properties answer, parsed
 * @returns {object} each product's properties by name
 */
function productProperties (engine, answer) {
  const output = {};
  for (const product in answer.Products) {
    output[product] = engine.propertiesTransform(
      answer.Products[product].Properties);
  }
  return output;
}

/**
 * Whether a discoveryState option was given, a blank value being what a
 * configuration file holding the option unset gives.
 *
 * @param {CloudDiscoveryState|string|object} state the option's value
 * @returns {boolean} true when a copy was given
 */
function discoveryStateGiven (state) {
  return state !== undefined && state !== null &&
    !(typeof state === 'string' && state.trim() === '');
}

/**
 * Takes the evidence keys and properties from a saved copy of discovery,
 * as discovery would set them.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {CloudDiscoveryState} state the copy
 */
function useDiscoveryState (engine, state) {
  engine.evidenceKeyFilter = new BasicListEvidenceKeyFilter(
    state.evidenceKeys.slice());
  engine.keptEvidenceKeyFilter = undefined;
  engine.evidenceKeysFetched = true;
  engine.flowElementProperties = productProperties(
    engine, JSON.parse(state.accessibleProperties));
  discoveredKeys.set(engine, state.evidenceKeys);
  discoveredProperties.set(engine, state.accessibleProperties);
}

/**
 * Makes both discovery requests, or gives the attempt the engine is already
 * making, so that one attempt is made at a time and no caller waits for
 * longer than one attempt. An attempt that has ended is forgotten, so the
 * next one asks again.
 *
 * The first use after the build's attempt has failed tries again, as
 * cloud-request-engine.md lines 259 to 264 require. While the engine is in
 * its recovery period (see countDiscoveryFailure), no attempt is made and
 * callers other than the build are refused at once.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {boolean} [forBuild] true for the attempt made when the engine is
 * built
 * @returns {Promise<CloudRequestEngine>} the engine, once both are answered
 */
function discover (engine, forBuild = false) {
  let attempt = discoveryAttempts.get(engine);
  if (attempt === undefined) {
    if (forBuild === false) {
      const refusal = heldBackRefusal(engine);
      if (refusal !== undefined) {
        return Promise.reject(refusal);
      }
    }
    attempt = Promise.all(
      [engine.getEvidenceKeys(), engine.fetchProperties()])
      .then(() => engine)
      .finally(() => discoveryAttempts.delete(engine));
    if (forBuild) {
      attempt.catch((errors) => {
        if (errors !== null && typeof errors === 'object') {
          buildFailures.add(errors);
        }
      });
    }
    discoveryAttempts.set(engine, attempt);
  }
  return attempt;
}

/**
 * The errors for a discovery answer with a success status, marked as
 * transient when the answer is empty, being a success status whose body
 * could not be used, which "Failures that count" in cloud-request-engine.md
 * lists. An answer that carries the cloud service's errors is not.
 *
 * @param {*} body the answer
 * @param {Array<CloudRequestError>} failures the answer's errors
 * @returns {Array<CloudRequestError>} the errors
 */
function emptyAnswerIsTransient (body, failures) {
  if (typeof body !== 'string' || body.length === 0) {
    transientFailures.add(failures);
  }
  return failures;
}

/**
 * The errors for a discovery request that failed before its answer could be
 * read, marked as transient when there was no answer, a 5xx or a 429.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {*} response what the request client rejected with
 * @param {string} url the address the request went to
 * @returns {Array<CloudRequestError>} the errors
 */
function requestFailure (engine, response, url) {
  const errors = engine.getErrorsFromResponse(response, url);
  const status = response !== null && typeof response === 'object'
    ? response.statusCode
    : undefined;
  if (status === undefined || status >= 500 || status === 429) {
    transientFailures.add(errors);
  }
  return errors;
}

/**
 * Logs a failure of the discovery attempt made when the engine was built, to
 * each Pipeline the engine is in, or by the first process when it is in
 * none yet. A transient failure is a warning, because the first process
 * tries again. Any other failure is an error, as it is when a process meets
 * it.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {Array<CloudRequestError>} errors the failure
 */
function reportBuildFailure (engine, errors) {
  engine.errors = errors;
  const report = transientFailures.has(errors)
    ? {
        level: 'warn',
        message: util.format(errorMessages.discoveryTriedAgain,
          errors.map((error) => error.message).join(' '))
      }
    : {
        level: 'error',
        message: {
          source: 'CloudRequestEngine',
          message: loggable(engine, errors)
        }
      };
  if (engine.pipelines.length === 0) {
    unloggedBuildFailures.set(engine, report);
    return;
  }
  for (const pipeline of engine.pipelines) {
    // A builder that waits for the engine gives the error to its caller.
    if (report.level === 'warn' || !pipeline.startUpTasks) {
      pipeline.log(report.level, report.message);
    }
  }
}

/**
 * Waits for the discovery attempt made when the engine was built, for a
 * builder that waits for the engine to start. A transient failure does not
 * fail the build, because the first process tries again. Any other failure
 * does, such as a 4xx answer for a Resource Key the cloud service does not
 * know (cloud-request-engine.md lines 256 to 268).
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {Promise} discovery the attempt
 * @returns {Promise<void>} rejected where the build must fail
 */
async function discoveredForBuild (engine, discovery) {
  try {
    await discovery;
  } catch (errors) {
    if (transientFailures.has(errors) || engine.keysAndPropertiesFetched) {
      return;
    }
    // The caller has the error, so no later process logs it again.
    unloggedBuildFailures.delete(engine);
    const list = [].concat(loggable(engine, errors)).map((error) =>
      error instanceof Error ? error : new Error(error));
    throw new AggregateError(list,
      list.map((error) => error.message).join(' '));
  }
}

/**
 * The text of an error a request client threw.
 *
 * @param {*} error the error
 * @returns {string} its text, or a fixed one where it has none
 */
function textOf (error) {
  try {
    return String(error);
  } catch (failure) {
    return errorMessages.errorWithoutText;
  }
}

/**
 * What a log entry says of a failed discovery. The engine's own errors are
 * given as they are, and any other error as text with the License Key left
 * out.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {*} errors the failure
 * @returns {*} what to log
 */
function loggable (engine, errors) {
  const hide = hiding.hiderOf(
    licenseKeys(engine), [], humanConfidence.hidden);
  const one = (error) => error instanceof CloudRequestError
    ? error
    : hide(textOf(error));
  return Array.isArray(errors) ? errors.map(one) : one(errors);
}

/**
 * Logs, on the first process, a build attempt's failure that arrived while
 * the engine was in no Pipeline.
 *
 * @param {CloudRequestEngine} engine the engine processing
 * @param {FlowData} flowData the flow data whose pipeline is logged to
 */
function reportUnloggedBuildFailure (engine, flowData) {
  const report = unloggedBuildFailures.get(engine);
  if (report !== undefined) {
    unloggedBuildFailures.delete(engine);
    flowData.pipeline.log(report.level, report.message);
  }
}

/**
 * Notes why a request's sealed Human Confidence result was not redeemed
 * where discovery failed before the call. A missing License Key or page
 * transaction comes first, as it would have stopped the redemption anyway.
 * In a recovery period no request was made, so the page's transaction is
 * left for a later request. Otherwise the request failed, and the page's
 * transaction is taken, as the call would have taken it.
 *
 * @param {CloudRequestEngine} engine the engine processing
 * @param {FlowData} flowData the flow data being processed
 * @param {*} errors what discovery failed with
 */
function noteDiscoveryFailed (engine, flowData, errors) {
  if (humanConfidence.sealedResult(flowData.evidence) === undefined) {
    return;
  }
  const store = transactionStores.get(engine);
  const page = humanConfidence.pageOf(flowData.evidence);
  const reasons = humanConfidence.notRedeemedReasons;
  if (heldBackErrors.has(errors)) {
    humanConfidence.noteNotRedeemed(flowData, engine.licenseKey === ''
      ? reasons.noLicenseKey
      : store.holds(page)
        ? reasons.noRequest
        : reasons.noTransaction);
    return;
  }
  keepSecrets(engine, flowData);
  const transaction = store.take(page);
  humanConfidence.noteNotRedeemed(flowData, engine.licenseKey === ''
    ? reasons.noLicenseKey
    : transaction === undefined
      ? reasons.noTransaction
      : reasons.requestFailed);
}

// For each Pipeline, whether only elements that read lazy properties with
// getAsync run after each Cloud Request Engine in it.
const asyncReadersFollow = new WeakMap();

/**
 * Whether every element that runs after the engine in the Pipeline, or
 * alongside it in a parallel group, reads lazy properties only with
 * getAsync. Such an element marks its own class with
 * readsLazyPropertiesAsync. A subclass, or an element made from a plain
 * FlowElement, does not inherit the mark, so the engine waits for its
 * response before such an element runs.
 *
 * @param {CloudRequestEngine} engine the engine processing
 * @param {Pipeline} pipeline the Pipeline it is processing in
 * @returns {boolean} true when the engine need not wait for its response
 */
function onlyAsyncReadersFollow (engine, pipeline) {
  if (!pipeline || !Array.isArray(pipeline.flowElementsChain)) {
    return true;
  }
  let engines = asyncReadersFollow.get(pipeline);
  if (engines === undefined) {
    engines = new WeakMap();
    asyncReadersFollow.set(pipeline, engines);
  }
  let only = engines.get(engine);
  if (only === undefined) {
    const groups = pipeline.flowElementsChain.map((item) =>
      Array.isArray(item) ? item : [item]);
    const at = groups.findIndex((group) => group.includes(engine));
    const followers = at < 0
      ? []
      : groups.slice(at).flat().filter((element) => element !== engine);
    only = followers.every((element) => {
      const own = element === null || typeof element !== 'object'
        ? null
        : Object.getPrototypeOf(element);
      return own !== null &&
        Object.prototype.hasOwnProperty.call(own, 'readsLazyPropertiesAsync');
    });
    engines.set(engine, only);
  }
  return only;
}

/**
 * Whether the engine is a subclass that does not mark its own class with
 * readsLazyPropertiesAsync. Such a subclass, such as one written for an
 * earlier release, may read the response with get once this engine's
 * processInternal has finished, so the engine waits for the response.
 *
 * @param {CloudRequestEngine} engine the engine processing
 * @returns {boolean} true when the engine is such a subclass
 */
function isUnmarkedSubclass (engine) {
  return !Object.prototype.hasOwnProperty.call(
    Object.getPrototypeOf(engine), 'readsLazyPropertiesAsync');
}

/**
 * Logs, once for an engine, that its endpoint came from the deprecated
 * variable name. An engine has no Pipeline to log to when it is built, so
 * the first FlowData it processes carries the message.
 *
 * @param {CloudRequestEngine} engine the engine processing
 * @param {FlowData} flowData the flow data whose pipeline is logged to
 */
function reportOldEndpointVariable (engine, flowData) {
  if (oldEndpointVariableUnreported.delete(engine)) {
    flowData.pipeline.log('warn', errorMessages.oldEndpointVariable);
  }
}

// The key a web integration gives the web request itself. It is a view of
// the whole request and not a value to send, so it is left out.
const webRequestKey = 'server.http-request';

// Evidence that usage sharing never shares, whatever its configuration,
// matched in any letter case as the whole key or after a dot. The request
// to the cloud service leaves it out too, as the Processing section of
// cloud-request-engine.md sets out.
const neverSharedKeys = ['header.cookie', 'request-query', 'request-path'];

// Evidence the request carries only where a Flow Element in the Pipeline
// accepts that exact key, matched in the same way. The cloud service needs
// these values to create a 51Did from a hashed email.
const acceptedOnlyKeys = ['id.email', 'id.salt'];

// Evidence that says how the request reached this Pipeline, which the
// request carries only where the cloud service's own list of evidence keys
// has it.
const howItArrivedKeys = ['server.request-scheme', 'header.forwarded',
  'header.x-origin-proto', 'header.x-forwarded-proto'];

// Evidence the request never carries, matched as the whole key only. Every
// value is sent without its prefix, and request-method is always the method of
// the request line, from server.request-method.
const neverSentKeys = [
  ...Constants.evidenceNeverPassedOn, 'header.request-method'
];

// The start of a cookie or query name that usage sharing always shares, in
// lower case.
const sharedNamePrefix = '51d_';

/**
 * Whether a key in lower case is one of the names given, as the whole key
 * or after a dot.
 *
 * @param {string} lowerKey the evidence key in lower case
 * @param {Array<string>} names the names in lower case
 * @returns {boolean} true where the key is one of the names
 */
function isNamed (lowerKey, names) {
  return names.some((name) =>
    lowerKey === name || lowerKey.endsWith('.' + name));
}

/**
 * Whether a Flow Element in the Pipeline accepts the sealed Human
 * Confidence result, so the request can carry it, as it can any other
 * query value a Flow Element accepts.
 *
 * @param {FlowData} flowData the flow data being processed
 * @returns {boolean} true where the Pipeline accepts query.humanconfidence
 */
function acceptsSealedResult (flowData) {
  const accepted = flowData.pipeline && flowData.pipeline.evidenceKeyFilter;
  return accepted !== undefined &&
    Boolean(accepted.filterEvidenceKey(humanConfidence.sealedEvidence));
}

// The HumanConfidence Values, in lowercase, which the cloud gives when it
// does not seal the Value. Any other text that is not blank, Unknown
// included, is a sealed result.
const humanConfidenceValues = ['high', 'medium', 'low'];

/**
 * Whether a character is white space as .NET's Char.IsWhiteSpace decides,
 * which is how the cloud decides that a value is blank. Written out so it
 * stays the cloud's test whatever Unicode version Node.js moves to.
 *
 * @param {number} code the character's code point
 * @returns {boolean} true if the character is white space
 */
function isWhiteSpace (code) {
  return (code >= 0x09 && code <= 0x0D) || code === 0x20 ||
    code === 0x85 || code === 0xA0 || code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200A) || code === 0x2028 ||
    code === 0x2029 || code === 0x202F || code === 0x205F ||
    code === 0x3000;
}

/**
 * Whether a HumanConfidence Value from a response is a sealed result, being
 * text that is not blank and is not High, Medium or Low in any letter
 * case. The route a call takes decides whether the cloud seals the
 * Value, so a sealed result can be Passive or Active, and
 * HumanConfidenceSource says nothing about it.
 *
 * @param {*} value the derived member's humanconfidence
 * @returns {boolean} true if the Value is a sealed result
 */
function isSealedHumanConfidence (value) {
  if (typeof value !== 'string' ||
    humanConfidenceValues.includes(value.toLowerCase())) {
    return false;
  }
  for (const character of value) {
    if (!isWhiteSpace(character.codePointAt(0))) {
      return true;
    }
  }
  return false;
}

/**
 * Finds a member of an object by name, in any letter case.
 *
 * @param {object} owner the object
 * @param {string} name the member's name
 * @returns {*} the member, or undefined if there is none
 */
function memberInAnyCase (owner, name) {
  if (owner === null || typeof owner !== 'object') {
    return undefined;
  }
  const lower = name.toLowerCase();
  const key = Object.keys(owner).find((k) => k.toLowerCase() === lower);
  return key === undefined ? undefined : owner[key];
}

/**
 * Checks that a value in a response is not empty, meaning it is neither
 * null nor empty text.
 *
 * @param {*} value the value
 * @returns {boolean} true if the value is not empty
 */
function isNotEmpty (value) {
  return value !== null && value !== undefined && value !== '';
}

/**
 * Tells whether a response's browserderived member holds a JavaScript
 * Property that is not empty. The caching rule says how to tell one.
 *
 * A Property is JavaScript if the response's javascriptProperties lists it
 * as "browserderived." followed by its name, or if the accessible
 * Properties give it the JavaScript type. Letter case is ignored in both.
 * If the accessible Properties have no type for it and the response has no
 * javascriptProperties, any Property that is not empty counts. Entries
 * that give null reasons are not Properties.
 *
 * @see https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/caching.md
 * @param {object} tests the browserderived member
 * @param {*} listed the response's javascriptProperties
 * @param {object} accessible the accessible Properties by product, as
 * flowElementProperties holds them
 * @returns {boolean} true if such a Property is there
 */
function holdsBrowserTest (tests, listed, accessible) {
  const list = Array.isArray(listed)
    ? listed.filter((entry) => typeof entry === 'string')
      .map((entry) => entry.toLowerCase())
    : undefined;
  const typed = memberInAnyCase(accessible, 'browserderived');
  return Object.entries(tests).some(([name, held]) => {
    const lower = name.toLowerCase();
    if (lower.endsWith('nullreason') || !isNotEmpty(held)) {
      return false;
    }
    const meta = memberInAnyCase(typed, lower);
    const type = meta && typeof meta.type === 'string' && meta.type !== ''
      ? meta.type
      : undefined;
    return (list !== undefined && list.includes('browserderived.' + lower)) ||
      (type !== undefined && type.toLowerCase() === 'javascript') ||
      (type === undefined && list === undefined);
  });
}

/**
 * Whether the response in an element data holds a value made for the one
 * visitor that asked for it, which no other request may be given. That is
 * a top level fodid member, which holds a 51Did, a browserderived member
 * with a browser test in it (see holdsBrowserTest), or any element whose
 * HumanConfidence is a sealed result. Names are matched in any case.
 * A response that cannot be read is cached.
 *
 * @param {object} data the element data of a response
 * @param {object} accessible the accessible Properties by product, as
 * flowElementProperties holds them
 * @returns {boolean} true if the response holds such a value
 */
function holdsPerRequestValue (data, accessible) {
  try {
    const text = data.get('cloud');
    if (typeof text !== 'string' ||
      !/fodid|browserderived|humanconfidence/i.test(text)) {
      return false;
    }
    const response = JSON.parse(text);
    if (response === null || typeof response !== 'object') {
      return false;
    }
    const listed = memberInAnyCase(response, 'javascriptProperties');
    return Object.entries(response).some(([name, value]) => {
      const lower = name.toLowerCase();
      if (lower === 'fodid') {
        return true;
      }
      if (value === null || typeof value !== 'object') {
        return false;
      }
      if (lower === 'browserderived' &&
        holdsBrowserTest(value, listed, accessible)) {
        return true;
      }
      return Object.entries(value).some(([property, held]) =>
        property.toLowerCase() === 'humanconfidence' &&
        isSealedHumanConfidence(held));
    });
  } catch (e) {
    return false;
  }
}

// The element data made for a request carrying per request evidence, which
// is never stored in the cache.
const madeForOneRequest = new WeakSet();

// The evidence names that make a request one of its own, being the session
// id and sequence of a page's iterations, and the JA4 and HTTP/2 settings a
// server supplies for its visitor. The cloud's evidence keys list none of
// them, so the cache key can't tell apart two requests that differ only in
// these.
const perRequestEvidenceNames = ['session-id', 'sequence', 'ja4', 'h2'];

/**
 * Whether a request carries any of perRequestEvidenceNames, under any
 * prefix and in any case. A Pipeline with the Sequence element adds a
 * session id and sequence to every request, so there the cache serves only
 * requests made outside it.
 *
 * @param {FlowData} flowData the request
 * @returns {boolean} true where the request carries such a value
 */
function carriesPerRequestEvidence (flowData) {
  const evidence = flowData.evidence;
  const unaccepted = typeof evidence.getUnaccepted === 'function'
    ? evidence.getUnaccepted()
    : {};
  for (const source of [evidence.getAll(), unaccepted]) {
    for (const key of Object.keys(source)) {
      const dot = key.indexOf('.');
      const name = (dot === -1 ? key : key.substring(dot + 1)).toLowerCase();
      if (perRequestEvidenceNames.includes(name)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * What leaves the values of a request, and every License Key, out of the null
 * reasons of an answer, as a log entry of the request leaves them out.
 *
 * @param {Array<string|undefined>} values the request's values
 * @param {string[]} keys what to hide for the License Keys
 * @returns {function(string): string} gives an answer, which must be JSON,
 * without them. Where the request has no values the answer is as it came
 */
function nullReasonsWithout (values, keys) {
  const own = values.filter((value) => value !== undefined);
  return (body) => own.length === 0
    ? body
    : hiding.hideInNullReasons(body, hiding.hiderOf(
      keys, own, humanConfidence.hidden));
}

/**
 * Whether a request carries a value its log entries leave out, or has one
 * kept for its page, so the cache is not used for it.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {FlowData} flowData the request
 * @returns {boolean} true where it does
 */
function carriesOwnValue (engine, flowData) {
  return everySecret(engine, flowData).some((value) => value !== undefined);
}

/**
 * Whether a cache key can be written for a request. Evidence your code adds
 * can hold a value JSON has no form for, such as a BigInt.
 *
 * @param {CloudRequestEngine} engine the engine
 * @param {object} flowData the request
 * @returns {boolean} false if there is a cache and no key can be written
 */
function canWriteCacheKey (engine, flowData) {
  if (!engine.cache || !Object.values(engine.sendableEvidence(
    flowData.evidence, flowData.pipeline.evidenceKeyFilter))
    .some((value) => typeof value === 'bigint' || typeof value === 'object')) {
    return true;
  }
  try {
    engine.cacheKey(flowData);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether an evidence key names a value whose name, after its prefix,
 * starts 51D_, in any case, including the name 51D_ alone. The page sends
 * the browser's answers under such names, which no list of evidence keys
 * can hold, and the engine sends them to the cloud whatever their prefix,
 * so they are added to the cache key on their own.
 *
 * @param {string} key the evidence key
 * @returns {boolean} true for a 51D_ value under any prefix
 */
function isPageValueKey (key) {
  const lower = String(key).toLowerCase();
  return lower.slice(lower.indexOf('.') + 1).startsWith('51d_');
}

/**
 * The names of a list of evidence keys, without their prefixes.
 *
 * @param {string[]} [list] the evidence keys
 * @returns {Set<string>} the names, in lower case
 */
function namesIn (list) {
  return new Set((Array.isArray(list) ? list : []).map((key) => {
    const lower = String(key).toLowerCase();
    return lower.slice(lower.indexOf('.') + 1);
  }));
}

// The metadata of the raw response. It is the same for every engine, so it
// can't be changed.
const responseProperty = Object.freeze({
  cloud: Object.freeze({
    name: 'cloud',
    type: 'string',
    description: 'The raw JSON response body from the cloud service.'
  })
});

// Engine that makes a call to the 51Degrees cloud service
// Returns raw JSON as a "cloud" property under "cloud" dataKey
class CloudRequestEngine extends Engine {
  /**
   * Constructor for CloudRequestEngine
   *
   * @param {object} options options object
   * @param {string} options.resourceKey resourcekey for cloud service
   * @param {string} options.licenseKey licensekey for cloud service, beside
   * a resourceKey or on its own. On its own, requestedProperties is
   * required.
   * @param {Array<string>|string} options.requestedProperties the fully
   * qualified names of the properties to ask for, such as device.ismobile,
   * as a list or one comma separated string. Beside a resourceKey the cloud
   * service adds them to the properties the resource key carries.
   * @param {string} options.baseURL url the cloud service is located at
   * if overriding default
   * @param {string} options.cloudRequestOrigin The value to set for the Origin
   * header when making requests to the cloud service.
   * This is used by the cloud service to check that the request is being
   * made from a origin matching those allowed by the resource key.
   * For more detail, see the 'Request Headers' section in the
   * <a href="https://cloud.51degrees.com/api-docs/index.html">cloud documentation</a>.
   * @param {RequestClient} options.requestClient Set predefined RequestClient.
   * @param {CloudDiscoveryState|string|object} [options.discoveryState] a
   * saved copy of discovery for the same keys, from getDiscoveryState, as
   * the copy, its JSON text or that JSON parsed. The engine then makes no
   * discovery request.
   * A blank value is the option unset, so the engine discovers for
   * itself, and text that is not the copy's JSON is refused.
   * @param {number} [options.timeoutSeconds] the longest each request to
   * the cloud service may take, from when it starts until its answer has
   * arrived in full, after which it is stopped and fails. 2 by default.
   * Zero or less means no limit.
   * @param {number} [options.recoverySeconds] the recovery period, being
   * how long the engine waits before it tries discovery again once
   * failuresToEnterRecovery requests have failed discovery within
   * failuresWindowSeconds, counting failures that would not stop the
   * build, such as no answer or a 5xx. Requests in that time fail at once.
   * 60 by default. Zero or less means there is no recovery period.
   * @param {number} [options.failuresToEnterRecovery] how many requests
   * must fail discovery within failuresWindowSeconds to start the recovery
   * period. 10 by default.
   * @param {number} [options.failuresWindowSeconds] the time within which
   * failuresToEnterRecovery requests must fail discovery to start the
   * recovery period. 100 by default.
   */
  constructor (
    {
      resourceKey,
      licenseKey,
      requestedProperties,
      baseURL,
      cloudRequestOrigin,
      requestClient,
      discoveryState,
      timeoutSeconds,
      recoverySeconds,
      failuresToEnterRecovery,
      failuresWindowSeconds
    }) {
    super(...arguments);

    this.dataKey = 'cloud';

    // A key that is empty or only whitespace counts as absent. Any other
    // key is sent as it is given.
    this.resourceKey = keyText(resourceKey);
    this.licenseKey = keyText(licenseKey);
    // The License Key is not enumerable.
    Object.defineProperty(this, 'licenseKey', { enumerable: false });
    this.requestedProperties = propertyNames(requestedProperties);
    refuseInvalidCredentials(this);

    // TimeoutSeconds, RecoverySeconds, FailuresToEnterRecovery and
    // FailuresWindowSeconds in cloud-request-engine.md.
    this.timeoutSeconds = secondsSetting(
      timeoutSeconds, 'timeoutSeconds', sharedValues.timeoutSecondsDefault);
    this.recoverySeconds = secondsSetting(
      recoverySeconds, 'recoverySeconds',
      sharedValues.recoverySecondsDefault);
    this.failuresToEnterRecovery = numberSetting(
      failuresToEnterRecovery, 'failuresToEnterRecovery',
      sharedValues.failuresToEnterRecoveryDefault);
    this.failuresWindowSeconds = secondsSetting(
      failuresWindowSeconds, 'failuresWindowSeconds',
      sharedValues.failuresWindowSecondsDefault);

    // Set once the requested properties have been compared with an answer.
    this.notCoveredReported = false;

    this.cloudRequestOrigin = cloudRequestOrigin;
    if (requestClient !== undefined) {
      this.requestClient = requestClient;
    } else {
      this.requestClient = new RequestClient();
    }

    // Check if baseURL is set. If not try to set it the environment variable
    // if presents, else set to default value.
    //
    // A host other than cloud.51degrees.com would be used to (a) use an
    // on premise web server, or (b) use a privately hosted version of the
    // 51Degrees cloud for performance reasons. This is the private hosting
    // option of the 51Degrees cloud service. Both run the same service, so
    // everything built on this engine works unchanged once
    // _51DEGREES_CLOUD_ENDPOINT names the other host's API base including the
    // /api/v4/ segment.
    //
    // FOD_CLOUD_API_URL is the deprecated name of the same variable. It is
    // read only when _51DEGREES_CLOUD_ENDPOINT is unset or empty, and the
    // first process logs that it was.
    if (!baseURL) {
      baseURL = process.env._51DEGREES_CLOUD_ENDPOINT;
      if (!baseURL) {
        baseURL = process.env.FOD_CLOUD_API_URL;
        if (baseURL) {
          oldEndpointVariableUnreported.add(this);
        }
      }
      if (!baseURL) {
        baseURL = sharedValues.baseURLDefault;
      }
    }

    // Check if the set baseURL ends with '/'
    if (baseURL && baseURL.endsWith('/') === false) {
      baseURL = baseURL + '/';
    }
    this.baseURL = baseURL;
    this.evidenceKeys = [];

    // Until discovery gives the keys the cloud service accepts, the engine
    // accepts none, as nothing can change its results
    // (cloud-request-engine.md lines 296 and 297), and keeps every key, so
    // evidence set before then is still sent and in the cache key. The
    // request line and the scheme of a request are only added where an
    // element accepts them, so before then they are not. getEvidenceKeys
    // replaces both filters.
    this.evidenceKeyFilter = /** @type {import('fiftyone.pipeline.core').EvidenceKeyFilter} */ (
      new BasicListEvidenceKeyFilter([]));
    this.keptEvidenceKeyFilter = new EvidenceKeyFilter();

    // Set once the cloud service's evidence keys have arrived.
    this.evidenceKeysFetched = false;

    // Properties of connected FlowElements
    this.flowElementProperties = {};

    transactionStores.set(this, new humanConfidence.Transactions());
    messageSecrets.set(this, new WeakMap());
    pageTransactions.set(this, new WeakMap());

    if (discoveryStateGiven(discoveryState)) {
      // A saved copy is used in place of the discovery requests
      // (cloud-request-engine.md lines 307 to 314).
      useDiscoveryState(this, discoveryState instanceof CloudDiscoveryState
        ? discoveryState
        : CloudDiscoveryState.fromJson(discoveryState));
    } else {
      // Both discovery requests are made now, so that in the normal case
      // the engine is ready to process once it is built
      // (cloud-request-engine.md line 241).
      const discovery = discover(this, true);
      discovery.catch((errors) => reportBuildFailure(this, errors));
      this.registrationCallbacks.push((pipeline) => {
        if (pipeline.startUpTasks) {
          const task = discoveredForBuild(this, discovery);
          task.catch(() => {});
          pipeline.startUpTasks.push(task);
        }
      });
    }
  }

  /**
   * A copy of what discovery fetched, which a later engine for the same keys
   * can be given as its discoveryState so that it makes no discovery
   * request. There is a copy once both discovery requests have answered,
   * for example once ready() has resolved, or when the engine was given one.
   *
   * @returns {CloudDiscoveryState|undefined} the copy, or undefined before
   * then
   */
  getDiscoveryState () {
    const keys = discoveredKeys.get(this);
    const properties = discoveredProperties.get(this);
    return keys === undefined || properties === undefined
      ? undefined
      : new CloudDiscoveryState(keys, properties);
  }

  /**
   * Starts a page that runs the 51Degrees browser tests. The engine gives
   * the page a new transaction and keeps it, so a sealed Human Confidence
   * result the page sends back redeems only for that page, and only once.
   * Put script in the page as the address of the 51Degrees client script.
   * The page sends the sealed result back as the humanconfidence parameter
   * and page as the humanconfidencepage parameter, and the web integration
   * adds them as the Evidence query.humanconfidence and
   * query.humanconfidencepage.
   *
   * @returns {{page: string, script: string}} the page, and the address of
   * the client script for it
   * @throws {Error} when the engine has no Resource Key
   */
  newHumanConfidencePage () {
    if (this.resourceKey === '') {
      throw new Error(errorMessages.humanConfidencePageNeedsResourceKey);
    }
    const { page, transaction } = transactionStores.get(this).issue();
    return {
      page,
      script: this.baseURL + encodeURIComponent(this.resourceKey) +
        '.js?transaction=' + encodeURIComponent(transaction)
    };
  }

  /**
   * The one Property this engine populates, which is the raw response. It is
   * listed only under the Data Key cloud. The JSON Builder leaves that key
   * out of the page, and no other, so an engine under a Data Key of its own
   * lists only what it was given.
   *
   * @returns {object} the metadata of each Property, by name
   */
  getProperties () {
    const listed = this.properties !== undefined &&
      Object.keys(this.properties).length > 0;
    return listed || this.dataKey !== 'cloud'
      ? this.properties
      : responseProperty;
  }

  /**
   * Check if the keys and properties have been fetched.
   *
   * True once the cloud service's evidence keys have arrived and its
   * properties have been read, so they are fetched once rather than for
   * every request.
   *
   * @returns {boolean} True if the keys and properties are fetched and ready; otherwise, false.
   */
  get keysAndPropertiesFetched () {
    return Object.keys(this.flowElementProperties).length > 0 &&
      this.evidenceKeysFetched;
  }

  /**
   * Fetches evidence keys and properties data.
   *
   * This method asynchronously fetches evidence keys and properties required for the operation.
   * It uses Promises to handle data retrieval and provides callback functions for success and failure scenarios.
   *
   * @param {Function} resolveCallback - A callback function to be called when the data is successfully fetched.
   * It will receive the current instance as a parameter.
   *
   * @param {Function} rejectCallback - A callback function to be called when an error occurs during data retrieval.
   * It will receive the error information as a parameter.
   */
  fetchEvidenceKeysAndProperties (resolveCallback, rejectCallback) {
    const self = this;
    discover(this).then(function () {
      resolveCallback(self);
    }).catch(function (errors) {
      if (heldBackErrors.has(errors)) {
        // No request was made, so there is no failure to log.
        rejectCallback(errors);
        return;
      }
      self.errors = errors;
      if (self.pipelines) {
        // Log error on all pipelines engine is attached to
        self.pipelines.forEach(function (pipeline) {
          pipeline.log('error', {
            source: 'CloudRequestEngine',
            message: loggable(self, self.errors)
          });
        });
        rejectCallback(self.errors);
      }
    });
  }

  /**
   * Function for testing if the cloud engine is ready
   * Checks to see if properties and evidence keys have been fetched
   *
   * @returns {Promise} whether ready
   */
  ready () {
    const self = this;
    return new Promise(function (resolve, reject) {
      if (self.keysAndPropertiesFetched) {
        resolve(self);
      } else {
        self.fetchEvidenceKeysAndProperties(resolve, reject);
      }
    });
  }

  /**
   * Builds the request from the Evidence, starts it, and adds Element Data
   * whose "cloud" property is the raw JSON response. That property is lazy,
   * its task being the request, so processing does not wait for the
   * response. Readers wait for it with getAsync('cloud'), and the Pipeline
   * waits for it before processing finishes.
   *
   * When an element that runs after this engine is not one that reads lazy
   * properties with getAsync (see onlyAsyncReadersFollow), such as a
   * customer's own element or an engine from an earlier release, the
   * response is waited for here, so that element can read it with get. So
   * it is when this engine is a subclass that is not marked (see
   * isUnmarkedSubclass), which may read it with get once this returns.
   *
   * @param {FlowData} flowData flowData to process
   * @returns {Promise<void>} resolves once the Element Data is set, and the
   * response has arrived where an element after this one needs it
   */
  processInternal (flowData) {
    const data = new AspectDataDictionary({
      flowElement: this,
      contents: { properties: this.properties }
    });
    if (humanConfidence.sealedResult(flowData.evidence) !== undefined) {
      // A sealed result redeems once, so its answer is for this request
      // alone (caching.md, "Values created for one request").
      cacheableData.set(data, false);
    }
    data.addLazyProperty('cloud', this.getData(flowData).then((body) => {
      if (sentSecrets.has(flowData)) {
        cacheableData.set(data, false);
      }
      return body;
    }));
    if (this.cache && carriesPerRequestEvidence(flowData)) {
      madeForOneRequest.add(data);
    }
    flowData.setElementData(data);
    if (onlyAsyncReadersFollow(this, flowData.pipeline) &&
      !isUnmarkedSubclass(this)) {
      return Promise.resolve();
    }
    // A failed request is recorded once, by the Pipeline, as this engine's
    // error, so it is not raised here.
    return data.getAsync('cloud').then(() => undefined, () => undefined);
  }

  /**
   * A request carrying per request evidence (see carriesPerRequestEvidence)
   * is never answered from the cache, so each iteration of a page reaches
   * the cloud. Nor is a request with a value of its own (see
   * carriesOwnValue).
   *
   * @param {FlowData} flowData the request
   * @param {string} [key] its cache key
   * @returns {boolean} whether it was answered from the cache
   */
  inCache (flowData, key) {
    if (carriesPerRequestEvidence(flowData) || !this.hasEvidenceKeys() ||
      carriesOwnValue(this, flowData)) {
      return false;
    }
    return super.inCache(flowData, key);
  }

  /**
   * Whether the cloud service listed any evidence keys. With none, the
   * cache key would hold no evidence and every request would share one
   * entry, so the cache is not used.
   *
   * @returns {boolean} true when the list of evidence keys is not empty
   */
  hasEvidenceKeys () {
    const list = this.evidenceKeyFilter && this.evidenceKeyFilter.list;
    return Array.isArray(list) && list.length > 0;
  }

  /**
   * The cache key, made from the evidence the engine sends, being each value
   * whose name the cloud service lists or starts 51D_, under any prefix (see
   * isPageValueKey), accepted or not, and each value whose key the engine's
   * filter accepts. A listed value that is never sent, such as the request
   * path, takes no part. Keys are in lower case and in order, and values keep
   * their letters.
   *
   * @param {FlowData} flowData the request
   * @returns {string} the cache key
   */
  cacheKey (flowData) {
    const sent = this.sendableEvidence(flowData.evidence,
      flowData.pipeline.evidenceKeyFilter);
    const listed = namesIn(this.evidenceKeyFilter?.list);
    const entries = new Map();
    for (const [key, value] of Object.entries(sent)) {
      const lower = key.toLowerCase();
      const name = lower.slice(lower.indexOf('.') + 1);
      if (!entries.has(lower) && !reservedFields.includes(name) &&
        (isPageValueKey(lower) || listed.has(name) ||
          this.evidenceKeyFilter.filterEvidenceKey(key))) {
        entries.set(lower, value);
      }
    }
    const sorted = Array.from(entries.entries());
    sorted.sort((a, b) => (a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0)));
    return JSON.stringify(sorted);
  }

  /**
   * Has the evidence keys and properties before processing, whatever else
   * is in the pipeline, because the cache key is built from the evidence
   * keys. A process that starts while a discovery attempt is under way,
   * such as the one made when the engine was built, shares its answer. A
   * process that starts after discovery failed tries again, unless the
   * engine is waiting out its recovery period, and a failure is the process
   * error.
   *
   * @param {FlowData} flowData FlowData to process
   * @returns {Promise} resolved once the FlowData is processed
   */
  process (flowData) {
    reportUnloggedBuildFailure(this, flowData);
    reportOldEndpointVariable(this, flowData);
    if (this.keysAndPropertiesFetched) {
      return this.processWithCache(flowData);
    }
    // One fetch at a time, shared by the requests that wait on it.
    if (this.discovery === undefined) {
      this.discovery = this.ready().finally(() => {
        this.discovery = undefined;
      });
    }
    return this.discovery.then(() => this.processWithCache(flowData),
      (errors) => {
        countDiscoveryFailure(this, errors);
        noteDiscoveryFailed(this, flowData, errors);
        throw errors;
      });
  }

  /**
   * Processes through the cache, except for a request that carries a
   * sealed Human Confidence result or another value of its own (see
   * carriesOwnValue), or one no cache key can be written for, which is
   * neither served from the cache nor stored in it, so it always goes to the
   * cloud service.
   *
   * @param {FlowData} flowData FlowData to process
   * @returns {Promise} resolved once the FlowData is processed
   */
  processWithCache (flowData) {
    if (humanConfidence.sealedResult(flowData.evidence) !== undefined ||
      carriesOwnValue(this, flowData) || !canWriteCacheKey(this, flowData)) {
      return Promise.resolve(this.processInternal(flowData));
    }
    return super.process(flowData);
  }

  /**
   * A response made for one visitor, meaning it holds a 51Did, a browser
   * test or a sealed Human Confidence result (see
   * holdsPerRequestValue), or one made for a request carrying per request
   * evidence (see carriesPerRequestEvidence), is neither stored in the cache
   * nor served from it. The answer is worked out once for each element
   * data, so a cache hit does not parse the response again.
   *
   * @param {object} data the element data of a response
   * @returns {boolean} false if the response holds such a value
   */
  isCacheable (data) {
    if (data === null || typeof data !== 'object') {
      return true;
    }
    if (madeForOneRequest.has(data) || !this.hasEvidenceKeys()) {
      return false;
    }
    let cacheable = cacheableData.get(data);
    if (cacheable === undefined) {
      cacheable = !holdsPerRequestValue(data, this.flowElementProperties);
      cacheableData.set(data, cacheable);
    }
    return cacheable;
  }

  /**
   * The error messages a failed answer's body gives, being each entry of
   * its errors array, or the no data message when the body is empty. A body
   * that is not JSON, or has no errors array, gives none, so that
   * getErrorsFromResponse describes the failure by its status.
   *
   * @param {string} responseBody the response data to process
   * @param {string} [url] the address the request went to
   * @returns {Array} The error messages
   */
  getErrorMessages (responseBody, url) {
    if (typeof responseBody !== 'string' || responseBody.length === 0) {
      return [`No data in response from cloud service at '${url}'`];
    }
    const parsed = messagesIn(responseBody);
    return parsed !== undefined && parsed !== null &&
      typeof parsed === 'object' &&
      Array.isArray(parsed.errors)
      ? parsed.errors
      : [];
  }

  /**
   * Text for a log entry or an error message, with the License Key left out
   * whole, and each key in it where the setting holds several. No part of
   * the key is kept, as human-confidence.md asks for every message the
   * engine builds from a request or a response:
   * https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#what-a-package-never-exposes
   *
   * @param {*} text the text
   * @param {Array<string|undefined>} [withheld] other values to leave out,
   * such as a sealed Human Confidence result and its transaction
   * @param {string[]} [keys] what to hide for the License Keys, being the
   * engine's own where this is not given
   * @returns {string} the text without them
   */
  hideSecrets (text, withheld = [], keys = licenseKeys(this)) {
    return hiding.hideInText(String(text), keys, withheld,
      humanConfidence.hidden);
  }

  /**
   * The text of a log entry about an error of any element. The License Key of
   * every Cloud Request Engine in the Pipeline and the value of every License
   * Key parameter are left out first, and then the sealed Human Confidence
   * result and each transaction, one the request came with included.
   *
   * @param {string} text the text of the error
   * @param {FlowData} flowData the FlowData the error is recorded on
   * @param {*} error the error
   * @param {FlowElement} [failed] the element the error is recorded for
   * @returns {string} the text to log
   */
  errorLogText (text, flowData, error, failed) {
    return hiderFor(this, flowData)(text);
  }

  /**
   * A cloud response parsed from JSON.
   *
   * @param {string} text the response
   * @returns {*} the response parsed
   * @throws {SyntaxError} where the response is not JSON
   */
  parseAnswer (text) {
    try {
      return JSON.parse(text);
    } catch (error) {
      throw new SyntaxError(errorMessages.answerNotJson);
    }
  }

  /**
   * A cloud response with the License Key left out of every string in it, at
   * any depth. The value of any License Key parameter is left out of its null
   * reasons, errors, and warnings. The response is changed in place.
   *
   * @param {*} answer the response, parsed
   * @returns {*} the response without the key
   */
  hideInAnswer (answer) {
    return this.licenseKey === ''
      ? answer
      : withoutKeys(answer, licenseKeys(this));
  }

  /**
   * The headers of a cloud response for an error to hold, with the License
   * Key left out of each name and value.
   *
   * @param {*} headers the headers
   * @param {string[]} [keys] what to hide for the License Keys, the engine's
   * own by default
   * @returns {*} the headers without the key
   */
  hideInHeaders (headers, keys = licenseKeys(this)) {
    if (keys.length === 0 || headers === null ||
      typeof headers !== 'object') {
      return headers;
    }
    // A value that is not text, such as a number, stays as it is where
    // nothing in it is hidden.
    const hide = (value) => {
      const text = String(value);
      const shown = this.hideSecrets(text, [], keys);
      return shown === text ? value : shown;
    };
    return Object.fromEntries(Object.entries(headers).map(
      ([name, value]) => [hide(name),
        Array.isArray(value) ? value.map(hide) : hide(value)]));
  }

  /**
   * Logs each entry of the warnings array of a cloud response as a warning,
   * with the License Key left out, because the cloud's text can name the
   * key it was sent.
   *
   * @param {*} answer the response, parsed from JSON
   * @param {Array<object>} pipelines the pipelines to log to
   * @param {Array<string|undefined>} [withheld] for a request that carries a
   * sealed Human Confidence result, the other values the warnings must not
   * hold
   * @param {string[]} [keys] what to hide for the License Keys, being the
   * engine's own where this is not given
   */
  logWarnings (answer, pipelines, withheld = [], keys = undefined) {
    if (answer === null || typeof answer !== 'object' ||
      Array.isArray(answer.warnings) === false) {
      return;
    }
    for (const warning of answer.warnings) {
      const text = this.hideSecrets(warning, withheld, keys);
      for (const pipeline of pipelines || []) {
        pipeline.log('warn', text);
      }
    }
  }

  /**
   * Used to handle errors from http requests
   *
   * @param {import('http').ServerResponse} response Responce to get errors from
   * @param {string} [url] the address the request went to
   * @param {Array<string|undefined>} [withheld] for a request that carries a
   * sealed Human Confidence result, the other values to leave out of errors
   * @param {string[]} [keys] what to hide for the License Keys, being the
   * engine's own where this is not given
   * @returns {Array<CloudRequestError>} Array of CloudRequestError from response
   */
  getErrorsFromResponse (response, url, withheld = [], keys = undefined) {
    let content = response;
    if (response !== null && typeof response === 'object' &&
      Object.prototype.hasOwnProperty.call(response, 'content')) {
      content = response.content;
    }
    // A request client given in the options can reject with no value.
    const answer = response !== null && typeof response === 'object'
      ? response
      : {};

    // A redirect is never followed, whatever credential the request
    // carries. Its error names the endpoint and the status code, with the
    // Resource Key in the route left out as the License Key is. Its headers
    // leave out the Location, as the request never goes there:
    // https://github.com/51Degrees/specifications/blob/main/pipeline-specification/pipeline-elements/cloud-request-engine.md#http-requests
    if (response !== null && typeof response === 'object' &&
      [301, 302, 303, 307, 308].includes(response.statusCode)) {
      const headers = Object.assign({}, response.headers);
      for (const name of Object.keys(headers)) {
        if (name.toLowerCase() === 'location') {
          delete headers[name];
        }
      }
      return [new CloudRequestError(
        this.hideSecrets(`Cloud service at '${url}' returned status code ` +
          `'${response.statusCode}', a redirect, which is not followed.`,
        withheld.concat(this.resourceKey), keys),
        this.hideInHeaders(headers, keys),
        response.statusCode)];
    }

    // The cloud's errors can name the license key it was sent, so the key
    // is left out before the text goes into an error.
    const errors = this.getErrorMessages(content, url);
    const cloudErrors = [];
    errors.forEach((errorText) => {
      cloudErrors.push(new CloudRequestError(
        this.hideSecrets(errorText, withheld, keys),
        this.hideInHeaders(answer.headers, keys),
        answer.statusCode));
    });

    // With no entry to give, a failed answer is described by its status,
    // and a request that got no answer by the reason it failed. A request
    // stopped at the time limit says so in its own words.
    if (cloudErrors.length === 0) {
      let message;
      if (answer.statusCode > 299) {
        message = `Cloud service at '${url}' returned status code ` +
          `'${answer.statusCode}' with content ${content}`;
      } else if (timeLimitErrors.has(response)) {
        message = content;
      } else {
        message = 'Error parsing response - ' + content;
      }
      cloudErrors.push(new CloudRequestError(
        this.hideSecrets(message, withheld, keys),
        this.hideInHeaders(answer.headers, keys),
        answer.statusCode));
    }

    return cloudErrors;
  }

  /**
   * The errors an answer with a success status carries, being one for each
   * entry of its errors array, with the license key left out, or one saying
   * the answer is empty. An answer that is not JSON is left to its reader.
   *
   * @param {string} body the answer
   * @param {string} url the address the request went to
   * @param {Array<string|undefined>} [withheld] for a request that carries a
   * sealed Human Confidence result, the other values to leave out of errors
   * @param {string[]} [keys] what to hide for the License Keys, being the
   * engine's own where this is not given
   * @returns {Array<CloudRequestError>} the errors, none for a good answer
   */
  answerErrors (body, url, withheld = [], keys = undefined) {
    if (typeof body !== 'string' || body.length === 0) {
      return [new CloudRequestError(
        `No data in response from cloud service at '${url}'`)];
    }
    const answer = messagesIn(body);
    if (answer === undefined || answer === null ||
      typeof answer !== 'object' || Array.isArray(answer.errors) === false) {
      return [];
    }
    return answer.errors.map((text) => new CloudRequestError(
      this.hideSecrets(text, withheld, keys)));
  }

  /**
   * Internal process to fetch all the properties available under a resourcekey
   *
   * @returns {Promise<object>} properties from the cloud server
   */
  fetchProperties () {
    const engine = this;

    return new Promise(function (resolve, reject) {
      // A license key goes in the body of a POST rather than in the URL, so
      // it stays out of anything that logs the URL. A resource key on its
      // own goes in the query string.
      const url = engine.baseURL + 'accessibleproperties';
      let request;
      if (engine.licenseKey === '') {
        request = timedRequest(engine, url, (options) =>
          engine.requestClient.get(
            url + '?resource=' + engine.resourceKey,
            engine.cloudRequestOrigin,
            options));
      } else {
        const credentials = {};
        if (engine.resourceKey !== '') {
          credentials.resource = engine.resourceKey;
        }
        credentials.license = engine.licenseKey;
        request = timedRequest(engine, url, (options) =>
          engine.requestClient.post(
            url,
            credentials,
            engine.cloudRequestOrigin,
            options));
      }

      request
        .then(function (properties) {
          const failures = engine.answerErrors(properties, url);
          if (failures.length > 0) {
            reject(emptyAnswerIsTransient(properties, failures));
            return;
          }
          engine.logWarnings(messagesIn(properties), engine.pipelines);
          properties = engine.parseAnswer(withoutKey(engine, properties));

          const propertiesOutput = productProperties(engine, properties);

          engine.flowElementProperties = propertiesOutput;
          if (properties !== null && properties.Products !== null &&
            typeof properties.Products === 'object') {
            discoveredProperties.set(engine, JSON.stringify(properties));
          }
          resolve(propertiesOutput);
        }).catch(function (response) {
          reject(requestFailure(engine, response, url));
        });
    });
  }

  /**
   * Properties transform
   *
   * @param {object} properties properties to transform
   * @returns {object} transformed properties
   */
  propertiesTransform (properties) {
    const result = {};
    const self = this;
    properties
      .forEach(function (property) {
        result[property
          .Name
          .toLowerCase()
        ] = {};
        for (const metaKey in property) {
          result[property.Name.toLowerCase()][metaKey.toLowerCase()] =
            self.metaPropertyTransform(
              metaKey.toLowerCase(),
              property[metaKey]);
        }
      });
    return result;
  }

  /**
   * Meta property transform
   *
   * @param {string} key key to check
   * @param {object} value properties to transform
   * @returns {object} transformed properties
   */
  metaPropertyTransform (key, value) {
    switch (key) {
      case 'itemproperties':
        return this.propertiesTransform(value);
      default:
        return value;
    }
  }

  /**
   * Builds the request from the Flow Data's Evidence and sends it to the
   * cloud service. The request is built before this returns, and the
   * promise that follows never reads the Flow Data.
   *
   * @param {FlowData} flowData
   * FlowData used to extract evidence and send to cloud service
   * for processing
   * @returns {Promise<string>} the raw JSON response, or the errors of a
   * failed request
   */
  getData (flowData) {
    const engine = this;
    // Only the Pipeline is kept, to log to once the response arrives.
    const logTo = { pipeline: flowData.pipeline };

    // A sealed Human Confidence result is redeemed in this call, with the
    // transaction kept for its page and the configured License Key. The call
    // carries it only where a Flow Element in the Pipeline accepts it, and
    // the page's transaction is taken only for a call that carries it.
    const sealed = humanConfidence.sealedResult(flowData.evidence);
    const accepted = sealed !== undefined && acceptsSealedResult(flowData);
    // These are left out of every message, as the License Key is.
    keepSecrets(this, flowData);
    const held = humanConfidence.licenseKeysIn(flowData.evidence);
    const own = everySecret(this, flowData);
    const withheld = own.concat(held.sent);
    const everyKey = everyLicenseKey(this, flowData.pipeline);
    const keys = everyKey.concat(held.given);
    let transaction;
    if (accepted && this.licenseKey !== '') {
      transaction = transactionStores.get(this)
        .take(humanConfidence.pageOf(flowData.evidence));
    }
    const redeems = transaction !== undefined;
    // Where the call can't redeem the sealed result, the reason is known
    // now, and it stands whatever the call gives.
    let notRedeemed;
    if (sealed !== undefined && redeems === false) {
      notRedeemed = accepted === false
        ? humanConfidence.notRedeemedReasons.nothingRedeems
        : this.licenseKey === ''
          ? humanConfidence.notRedeemedReasons.noLicenseKey
          : humanConfidence.notRedeemedReasons.noTransaction;
      humanConfidence.noteNotRedeemed(flowData, notRedeemed);
    }

    // A resource key names the route. A license key on its own has no
    // resource key to put there, so it uses the route that takes none.
    const url = this.resourceKey !== ''
      ? this.baseURL + this.resourceKey + '.json'
      : this.baseURL + sharedValues.licenseDataPath;

    const self = this;

    return new Promise(function (resolve, reject) {
      // The keys go in the body, the license key never in the URL. They and
      // the list are set after the evidence, so evidence cannot replace them.
      const content = engine.getContent(flowData);
      if (engine.resourceKey !== '') {
        content.resource = engine.resourceKey;
      }
      if (engine.licenseKey !== '') {
        content.license = engine.licenseKey;
      }
      const values = engine.requestedProperties.slice();
      if (redeems) {
        // The sealed result is sent as it arrived, and only where it can be
        // redeemed, with the one transaction the engine kept. getContent
        // leaves out every other value under these names.
        content.humanconfidence = sealed;
        content.transaction = transaction;
        // The added names are not in the configured list, so the report of
        // the properties the answer left out does not change.
        for (const added of humanConfidence.requestedProperties) {
          const wanted = added.toLowerCase();
          if (values.every((name) => name.toLowerCase() !== wanted)) {
            values.push(added);
          }
        }
      }
      if (values.length > 0) {
        content.values = values.join(',');
      }

      const sent = humanConfidence.secretsAmong(content);
      if (sent.length > 0) {
        sentSecrets.add(flowData);
      }

      timedRequest(engine, url, (options) => engine.requestClient.post(
        url,
        content,
        engine.cloudRequestOrigin,
        options), withheld, keys)
        .then(function (arrived) {
          // The answer's warnings are logged, and its errors read.
          engine.logWarnings(messagesIn(arrived), [logTo.pipeline], withheld,
            keys);
          const failures = engine.answerErrors(arrived, url, withheld,
            keys);
          let body = withoutKey(engine, arrived);
          let answer;
          try {
            answer = JSON.parse(body);
          } catch (e) {
            answer = undefined;
          }
          if (failures.length > 0) {
            if (redeems && humanConfidence.errorsNameValue(answer)) {
              humanConfidence.markNotCovered(failures);
            }
            self.errors = failures;
            reject(failures);
            return;
          }

          engine.reportPropertiesNotCovered(logTo, body);

          // For a request with any of these values, a null reason has the
          // same left out as a log entry of that request.
          if (answer !== undefined) {
            // The keys your code gave as Evidence are left out first, and
            // the answer can still be stored.
            const hidden = nullReasonsWithout(held.given, [])(body);
            if (hidden !== body) {
              body = hidden;
              answer = JSON.parse(body);
            }
            const shown = nullReasonsWithout(own.concat(sent), everyKey)(body);
            if (shown !== body) {
              sentSecrets.add(flowData);
              body = shown;
              answer = JSON.parse(body);
            }
          }

          if (sealed !== undefined) {
            // An answer that is not a JSON object, such as text, null or a
            // list, answers nothing, so the Values are set in an empty one.
            const answered = answer !== null && typeof answer === 'object' &&
              Array.isArray(answer) === false
              ? answer
              : {};
            humanConfidence.setValues(answered, notRedeemed);
            body = JSON.stringify(answered);
          }

          resolve(body);
        }).catch(function (response) {
          const failures = engine.getErrorsFromResponse(response, url,
            withheld, keys);
          if (redeems && response !== null && typeof response === 'object' &&
            typeof response.content === 'string') {
            let answer;
            try {
              answer = JSON.parse(response.content);
            } catch (e) {
              answer = undefined;
            }
            if (humanConfidence.errorsNameValue(answer)) {
              humanConfidence.markNotCovered(failures);
            }
          }
          self.errors = failures;
          reject(failures);
        });
    });
  }

  /**
   * Compares the requested properties with an answer and logs, once, the
   * names the answer left out. The cloud service drops a property the keys
   * do not cover without naming it, so only the engine can notice. A
   * property present but null counts as answered, because its nullreason
   * says why it has no value. The answer cannot change while the keys and
   * the list stay the same, so one comparison is enough.
   *
   * @param {FlowData} flowData the flow data whose pipeline is logged to
   * @param {string} body the JSON the cloud service answered with
   */
  reportPropertiesNotCovered (flowData, body) {
    if (this.notCoveredReported || this.requestedProperties.length === 0) {
      return;
    }
    let answer;
    try {
      answer = JSON.parse(body);
    } catch (e) {
      return;
    }
    if (answer === null || typeof answer !== 'object') {
      return;
    }
    this.notCoveredReported = true;
    const notCovered = this.requestedProperties.filter(
      (name) => answerHolds(answer, name) === false);
    if (notCovered.length > 0) {
      // With no license key, the resource key's licence answers a property
      // it does not grant as null, so a name left out is not a property.
      const message = this.licenseKey === ''
        ? errorMessages.propertiesNotProperties
        : errorMessages.propertiesNotCovered;
      flowData.pipeline.log('warn', util.format(
        message, notCovered.join(', ')));
    }
  }

  /**
   * Internal function to get evidenceKeys used by cloud resourcekey
   *
   * @returns {Promise} evidence promise
   */
  getEvidenceKeys () {
    const engine = this;
    const url = this.baseURL + 'evidencekeys';
    return new Promise(function (resolve, reject) {
      timedRequest(engine, url, (options) =>
        engine.requestClient.get(url, engine.cloudRequestOrigin, options))
        .then(function (body) {
          const failures = engine.answerErrors(body, url);
          if (failures.length > 0) {
            reject(emptyAnswerIsTransient(body, failures));
            return;
          }
          const keys = engine.parseAnswer(withoutKey(engine, body));
          engine.evidenceKeyFilter = new BasicListEvidenceKeyFilter(keys);
          engine.keptEvidenceKeyFilter = undefined;
          engine.evidenceKeysFetched = true;
          if (Array.isArray(keys)) {
            discoveredKeys.set(engine, keys.slice());
          }

          resolve();
        }).catch(function (response) {
          reject(requestFailure(engine, response, url));
        });
    });
  }

  /**
   * Generate the Content to send in the POST request. One name under
   * several prefixes is sent once, with the value of the prefix that
   * evidence.md ranks highest, being query, header, cookie, server,
   * fiftyone and location, then any other prefix alphabetically. The
   * groups are added lowest precedence first, so a later value replaces
   * an earlier one.
   * If there are evidence keys other than 'query.' that conflict then
   * this is unexpected so a warning will be logged.
   *
   * The engine sends the Evidence that the usage sharing specification
   * shares, or that a Flow Element in the Pipeline accepts, including
   * values the cloud service does not list, because what the cloud service
   * uses changes over time and knowing about the other Evidence is
   * important to continued optimization. The reserved names and the web
   * request view are left out.
   *
   * @param {FlowData} flowData FlowData to get evidence from
   * @returns {object} Evidence Dictionary
   */
  getContent (flowData) {
    const queryData = {};

    const evidence = this.sendableEvidence(flowData.evidence,
      flowData.pipeline.evidenceKeyFilter);

    // A transaction or challenge from the request is left out only where
    // the request carries a sealed result, or a value named humanconfidence
    // under another key, whether or not that value is sent.
    const unaccepted = typeof flowData.evidence.getUnaccepted === 'function'
      ? flowData.evidence.getUnaccepted()
      : {};
    const everyKey = Object.keys(flowData.evidence.getAll())
      .concat(Object.keys(unaccepted));
    const dropTransactions =
      humanConfidence.sealedResult(flowData.evidence) !== undefined ||
      everyKey.some((key) =>
        fieldName(key) === 'humanconfidence' &&
        key.toLowerCase() !== 'query.humanconfidence');

    // Add the other evidence lowest precedence first.
    this.addQueryData(flowData, queryData, evidence, this.getSelectedEvidence(evidence, 'other'), dropTransactions);
    // Add cookie evidence.
    this.addQueryData(flowData, queryData, evidence, this.getSelectedEvidence(evidence, 'cookie'), dropTransactions);
    // Add header evidence.
    this.addQueryData(flowData, queryData, evidence, this.getSelectedEvidence(evidence, 'header'), dropTransactions);
    // Add query evidence.
    this.addQueryData(flowData, queryData, evidence, this.getSelectedEvidence(evidence, 'query'), dropTransactions);

    return queryData;
  }

  /**
   * The evidence the engine sends, being each value in the Flow Data that
   * isSent allows, whether an element accepted it or not. addQueryData
   * then leaves out the reserved names. passedOnValue gives what goes of
   * each value. The accepted values come first, so where the two would give
   * the same name the accepted one is sent.
   *
   * @param {Evidence} evidence the Flow Data's evidence
   * @param {EvidenceKeyFilter} [accepted] the Evidence the Pipeline's Flow
   * Elements accept
   * @returns {object} the evidence keys and values to send
   */
  sendableEvidence (evidence, accepted) {
    const sendable = {};
    // An older fiftyone.pipeline.core throws unaccepted evidence away.
    const unaccepted = typeof evidence.getUnaccepted === 'function'
      ? evidence.getUnaccepted()
      : {};

    for (const source of [evidence.getAll(), unaccepted]) {
      for (const [key, value] of Object.entries(source)) {
        if (this.isSent(key, accepted) &&
          hasOwn(sendable, key) === false) {
          const passedOn = passedOnValue(key, value);
          if (passedOn !== undefined) {
            sendable[key] = passedOn;
          }
        }
      }
    }

    return sendable;
  }

  /**
   * Whether an evidence key is sent to the cloud service, by the rules of
   * the Processing section of cloud-request-engine.md, with keys compared
   * in any letter case. A key goes where usage sharing shares it whatever
   * its configuration, or where a Flow Element in the Pipeline accepts it:
   * a cookie only when its name starts 51D_, a query value only when its
   * name starts 51D_ or it is accepted, id.email and id.salt only when that
   * exact key is accepted, howItArrivedKeys only when the engine itself
   * accepts that key, and every other key apart from the web request view,
   * neverSentKeys and the Evidence that usage sharing never shares. The
   * reserved names are left out later, by addQueryData.
   *
   * @param {string} key the evidence key
   * @param {EvidenceKeyFilter} [accepted] the Evidence the Pipeline's Flow
   * Elements accept
   * @returns {boolean} true where the key is sent
   */
  isSent (key, accepted) {
    const lower = String(key).toLowerCase();
    if (lower === webRequestKey || isNamed(lower, neverSharedKeys) ||
      neverSentKeys.includes(lower)) {
      return false;
    }
    const isAccepted = () => accepted !== undefined &&
      Boolean(accepted.filterEvidenceKey(key));
    if (isNamed(lower, acceptedOnlyKeys)) {
      return isAccepted();
    }
    if (howItArrivedKeys.includes(lower)) {
      return Boolean(this.evidenceKeyFilter.filterEvidenceKey(key));
    }
    const separatorIndex = lower.indexOf('.');
    const prefix = separatorIndex >= 0
      ? lower.substring(0, separatorIndex)
      : '';
    const name = lower.substring(separatorIndex + 1);
    if (prefix === 'cookie') {
      return name.startsWith(sharedNamePrefix);
    }
    if (prefix === 'query') {
      return name.startsWith(sharedNamePrefix) || isAccepted();
    }
    return true;
  }

  /**
   * Add query data to the evidence.
   *
   * @param {FlowData} flowData FlowData for logging
   * @param {object} queryData The destination dictionary to add query data to.
   * @param {Evidence} allEvidence All evidence in the flow data. This is used to
   * report which evidence keys are conflicting.
   * @param {object} evidence Evidence to add to the query Data.
   * @param {boolean} [dropTransactions] true where a transaction or
   * challenge from the request is left out, being where the request holds a
   * humanconfidence value
   */
  addQueryData (flowData, queryData, allEvidence, evidence,
    dropTransactions = false) {
    // The names already added, by their lower case form, so a name in other
    // letters is found with one read.
    const added = new Map();
    for (const name of Object.keys(queryData)) {
      added.set(name.toLowerCase(), name);
    }
    // The evidence keys of each name, in lower case, and what hides values
    // in a warning, which are worked out for the first warning.
    let keysOf;
    let hide;

    for (const [evidenceKey, evidenceValue] of Object.entries(evidence)) {
      // Split the key at its first dot only. The prefix is the part before
      // it and the name sent to the cloud is everything after it, so a name
      // that itself contains a dot, such as id.usage, is sent whole.
      const separatorIndex = evidenceKey.indexOf('.');
      const prefix = separatorIndex >= 0
        ? evidenceKey.substring(0, separatorIndex)
        : evidenceKey;
      const suffix = separatorIndex >= 0
        ? evidenceKey.substring(separatorIndex + 1)
        : evidenceKey;

      // Evidence never supplies the request's own fields.
      if (reservedFields.includes(suffix.toLowerCase()) ||
        (dropTransactions &&
          transactionFields.includes(suffix.toLowerCase()))) {
        continue;
      }

      // Evidence keys ignore letter case, so a name already added in other
      // letters is the same name, and the later, higher precedence value
      // replaces it under its own spelling.
      const lowerSuffix = suffix.toLowerCase();
      const existing = added.get(lowerSuffix);

      // Check and add the evidence to the query parameters.
      if (existing === undefined) {
        queryData[suffix] = evidenceValue;
      } else {
        // If the queryParameter exists already.
        // Get the keys of the conflicting pieces of evidence and then log
        // a warning that names them, if the evidence prefix is not query.
        // Otherwise a warning is not needed as query evidence is expected
        // to overwrite any existing evidence with the same suffix.
        if (prefix.toLowerCase() !== 'query') {
          if (keysOf === undefined) {
            keysOf = new Map();
            for (const key of Object.keys(allEvidence)) {
              const name = fieldName(key);
              if (keysOf.has(name)) {
                keysOf.get(name).push(key);
              } else {
                keysOf.set(name, [key]);
              }
            }
            hide = hiderFor(this, flowData);
          }
          const lowerKey = evidenceKey.toLowerCase();
          const conflicts = (keysOf.get(lowerSuffix) || [])
            .filter((key) => key.toLowerCase() !== lowerKey);

          const warningMessage = util.format(
            errorMessages.evidenceConflict,
            evidenceKey,
            conflicts.join(', '));
          flowData.pipeline.log('warn', hide(warningMessage));
        }
        // Replace the existing field, name and value, so the name sent is
        // the winning key's.
        delete queryData[existing];
        queryData[suffix] = evidenceValue;
      }
      added.set(lowerSuffix, suffix);
    }
  }

  /**
   * Get evidence with specified prefix.
   *
   * @param {Evidence} evidence All evidence in the flow data.
   * @param {string} type Required evidence key prefix
   * @returns {Evidence} Selected evidence
   */
  getSelectedEvidence (evidence, type) {
    let selectedEvidence = {};

    if (type === 'other') {
      for (const [key, value] of Object.entries(evidence)) {
        if (this.hasKeyPrefix(key, 'query') === false &&
          this.hasKeyPrefix(key, 'header') === false &&
          this.hasKeyPrefix(key, 'cookie') === false) {
          selectedEvidence[key] = value;
        }
      }
      // Lowest precedence first, so the value added last wins.
      selectedEvidence = Object.keys(selectedEvidence)
        .sort((a, b) => compareOtherKeys(b, a))
        .reduce((obj, key) => {
          obj[key] = selectedEvidence[key];
          return obj;
        }, {});
    } else {
      for (const [key, value] of Object.entries(evidence)) {
        if (this.hasKeyPrefix(key, type)) {
          selectedEvidence[key] = value;
        }
      }
    }
    return selectedEvidence;
  }

  /**
   * Check that the key of a KeyValuePair has the given prefix, ignoring
   * letter case as evidence keys do.
   *
   * @param {string} itemKey Key to check
   * @param {string} prefix The prefix to check for.
   * @returns {boolean} True if the key has the prefix.
   */
  hasKeyPrefix (itemKey, prefix) {
    return itemKey.toLowerCase().startsWith(prefix.toLowerCase() + '.');
  }
}

/**
 * Reads a key setting.
 *
 * @param {*} value a key setting
 * @returns {string} the key as given, or an empty string where it is
 * absent, empty or only whitespace
 */
function keyText (value) {
  if (value === undefined || value === null) {
    return '';
  }
  const text = String(value);
  return text.trim() === '' ? '' : text;
}

/**
 * Reads the requested properties setting.
 *
 * @param {Array<string>|string|undefined} value property names as a list
 * or one comma separated string
 * @returns {Array<string>} the names, trimmed, leaving out empty ones
 */
function propertyNames (value) {
  if (value === undefined || value === null) {
    return [];
  }
  const names = typeof value === 'string' ? value.split(',') : value;
  return names
    .map((name) => String(name).trim())
    .filter((name) => name !== '');
}

/**
 * Finds a key of an object, ignoring case, because the cloud service
 * lower-cases the names in its answer.
 *
 * @param {object} object the object to search
 * @param {string} name the name wanted
 * @returns {string|undefined} the key as the object spells it
 */
function findKey (object, name) {
  const lower = name.toLowerCase();
  return Object.keys(object).find((key) => key.toLowerCase() === lower);
}

/**
 * Whether an answer holds a property.
 *
 * @param {object} answer the parsed answer from the cloud service
 * @param {string} name a fully qualified name such as device.ismobile
 * @returns {boolean} true when the property is present, even as null
 */
function answerHolds (answer, name) {
  const separator = name.indexOf('.');
  if (separator < 0) {
    return false;
  }
  const sectionKey = findKey(answer, name.substring(0, separator));
  if (sectionKey === undefined) {
    return false;
  }
  const section = answer[sectionKey];
  return section !== null && typeof section === 'object' &&
    findKey(section, name.substring(separator + 1)) !== undefined;
}

/**
 * Refuses the two combinations the cloud service refuses on every request,
 * so a deployment sees one error when the engine is built rather than a
 * failure on each request.
 *
 * @param {CloudRequestEngine} engine the engine being built
 */
function refuseInvalidCredentials (engine) {
  if (engine.resourceKey === '' && engine.licenseKey === '') {
    throw new Error(errorMessages.noCredential);
  }
  if (engine.resourceKey === '' && engine.requestedProperties.length === 0) {
    throw new Error(errorMessages.licenseKeyNeedsProperties);
  }
}

// The prefixes after query, header and cookie, highest precedence first, as
// evidence.md lists them. Any other prefix ranks after these, alphabetically.
const OTHER_PREFIX_PRECEDENCE = ['server', 'fiftyone', 'location'];

/**
 * The prefix of an evidence key in lower case, being the text before the
 * first dot, or the whole key where there is no dot.
 *
 * @param {string} key the evidence key
 * @returns {string} the prefix
 */
function keyPrefix (key) {
  const separatorIndex = key.indexOf('.');
  return (separatorIndex >= 0 ? key.substring(0, separatorIndex) : key)
    .toLowerCase();
}

/**
 * Compares two evidence keys that are not query, header or cookie evidence
 * by precedence. server, fiftyone and location come first, in the order
 * evidence.md lists them, then any other prefix alphabetically, all
 * ignoring letter case.
 *
 * @param {string} a the first evidence key
 * @param {string} b the second evidence key
 * @returns {number} negative where a has the higher precedence
 */
function compareOtherKeys (a, b) {
  const prefixA = keyPrefix(a);
  const prefixB = keyPrefix(b);
  const rank = prefix => {
    const index = OTHER_PREFIX_PRECEDENCE.indexOf(prefix);
    return index >= 0 ? index : OTHER_PREFIX_PRECEDENCE.length;
  };
  const byRank = rank(prefixA) - rank(prefixB);
  if (byRank !== 0) {
    return byRank;
  }
  if (prefixA !== prefixB) {
    return prefixA < prefixB ? -1 : 1;
  }
  const lowerA = a.toLowerCase();
  const lowerB = b.toLowerCase();
  return lowerA < lowerB ? -1 : (lowerA > lowerB ? 1 : 0);
}

// Reads another element's lazy properties only with getAsync, so a Cloud
// Request Engine before it need not wait for its response.
Object.defineProperty(CloudRequestEngine.prototype, 'readsLazyPropertiesAsync', {
  value: true
});

module.exports = CloudRequestEngine;
