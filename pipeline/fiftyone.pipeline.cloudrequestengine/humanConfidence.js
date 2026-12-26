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

// What the Cloud Request Engine and the cloud engines share to redeem a
// sealed Human Confidence result, as human-confidence.md sets out in "When
// HumanConfidence arrives sealed" and "Redeeming through the JSON call".

const crypto = require('crypto');

/**
 * @typedef {import('fiftyone.pipeline.core').Evidence} Evidence
 */

// The Evidence that carries the sealed result.
const sealedEvidence = 'query.humanconfidence';

// The Evidence that names the page a sealed result came from. Its value is
// the page given by CloudRequestEngine.newHumanConfidencePage.
const pageEvidence = 'query.humanconfidencepage';

// The data key and the Property names the Values are given under.
const derivedKey = 'derived';
const valueProperty = 'humanconfidence';
const sourceProperty = 'humanconfidencesource';

// The Properties the call names so the response holds the Value and its
// source.
const requestedProperties = [
  'derived.HumanConfidence', 'derived.HumanConfidenceSource'
];

// The Values a sealed result redeems to.
const values = ['High', 'Medium', 'Low'];

// The sources a redeemed sealed result carries. The package reads them from
// the response and never sets either itself.
const sources = ['Passive', 'Active'];

// The Value for a sealed result that was not redeemed.
const notRedeemedValue = 'Medium';

// Why a sealed result was not redeemed, as HumanConfidenceSource's message
// gives it. Where the response holds humanconfidencesource as null, its null
// reason is given instead. Where more than one case is true, the message is
// for the first of them in this list. See
// https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#where-the-sealed-result-is-not-redeemed
const notRedeemedReasons = Object.freeze({
  nothingRedeems: 'No value: nothing in the Pipeline redeems the sealed ' +
    'result. Add a Cloud Request Engine with a License Key valid for Human ' +
    'Confidence, as the package documentation shows.',
  noLicenseKey: 'No value: the Cloud Request Engine has no License Key. ' +
    'Give it a License Key valid for Human Confidence.',
  noTransaction: 'No value: no transaction is kept for this page. Send the ' +
    'sealed result once, with its page id, to the server that served the ' +
    'page.',
  noRequest: 'No value: the Cloud Request Engine made no request, because ' +
    'it is in a recovery period. Try again later.',
  requestFailed: 'No value: the request to the remote server failed or ' +
    'timed out. Check the connection to the remote server and try again.',
  notCovered: 'No value: the License Key does not cover HumanConfidence. ' +
    'Use a License Key valid for Human Confidence.',
  noValue: 'No value: the remote server returned no HumanConfidence. Check ' +
    'that the cloud endpoint supports Human Confidence.',
  valueNotKnown: 'No value: the remote server returned a HumanConfidence ' +
    'this package does not know. Update the package.',
  noSource: 'No value: the remote server returned a HumanConfidenceSource ' +
    'this package does not know. Update the package.'
});

// For a Flow Data whose sealed result the Cloud Request Engine or a reader
// found would not be redeemed, the reason. The first reason given is kept.
const reasons = new WeakMap();

// The errors of a call whose answer's errors list named HumanConfidence.
const notCoveredFailures = new WeakSet();

// What a sealed result, a transaction or a License Key is replaced with in
// a log entry or an error message. No part of any of them is kept.
const hidden = '[hidden]';

// How long a page's transaction is kept, and how many are kept at most.
const defaultLifetimeMs = 10 * 60 * 1000;
const defaultLimit = 10000;

/**
 * The value of an Evidence key, looked for in any letter case, whether an
 * element in the Pipeline accepts the key or not.
 *
 * @param {Evidence} evidence the Flow Data's evidence
 * @param {string} key the key wanted, in lower case
 * @returns {*} the value, or undefined
 */
function evidenceValue (evidence, key) {
  // An older fiftyone.pipeline.core throws unaccepted evidence away.
  const unaccepted = typeof evidence.getUnaccepted === 'function'
    ? evidence.getUnaccepted()
    : {};
  for (const store of [evidence.getAll(), unaccepted]) {
    for (const name of Object.keys(store)) {
      if (name.toLowerCase() === key) {
        return store[name];
      }
    }
  }
  return undefined;
}

// Text that is empty or only white space, as .NET's String.IsNullOrWhiteSpace
// has it, which the cloud service uses: U+0009 to U+000D, U+0085 and the Zs,
// Zl and Zp categories, which hold U+0020 and U+00A0. JavaScript's \s and
// trim() also count U+FEFF, which .NET does not.
const blank = /^[\t-\r\u0085\p{Zs}\p{Zl}\p{Zp}]*$/u;

/**
 * The sealed result a request carries, being the value of
 * query.humanconfidence where it is not empty or only white space.
 *
 * @param {Evidence} evidence the Flow Data's evidence
 * @returns {string|undefined} the sealed result, or undefined for none
 */
function sealedResult (evidence) {
  const value = evidenceValue(evidence, sealedEvidence);
  if (value === undefined || value === null) {
    return undefined;
  }
  const text = String(value);
  return blank.test(text) ? undefined : text;
}

/**
 * The page a request names, from query.humanconfidencepage.
 *
 * @param {Evidence} evidence the Flow Data's evidence
 * @returns {string|undefined} the page, or undefined for none
 */
function pageOf (evidence) {
  const value = evidenceValue(evidence, pageEvidence);
  return value === undefined || value === null || value === ''
    ? undefined
    : String(value);
}

/**
 * The transactions given to pages and not yet used. Each page gets a new
 * random transaction, kept here on the server, and a request redeeming a
 * sealed result takes the transaction of the page it names, which removes
 * it, so a transaction is used once. A transaction is kept for a limited
 * time, and the oldest is dropped once the limit is reached.
 */
class Transactions {
  /**
   * Makes an empty set of transactions.
   *
   * @param {object} [options] options
   * @param {number} [options.lifetimeMs] how long a transaction is kept
   * @param {number} [options.limit] how many transactions are kept at most
   */
  constructor ({ lifetimeMs = defaultLifetimeMs, limit = defaultLimit } = {}) {
    this.lifetimeMs = lifetimeMs;
    this.limit = limit;
    this.kept = new Map();
  }

  /**
   * Gives a new page and its new transaction, and keeps the transaction.
   *
   * @returns {{page: string, transaction: string}} the page and its
   * transaction
   */
  issue () {
    const now = Date.now();
    this.dropExpired(now);
    while (this.kept.size >= this.limit) {
      this.kept.delete(this.kept.keys().next().value);
    }
    const page = crypto.randomBytes(16).toString('base64url');
    const transaction = crypto.randomBytes(16).toString('base64url');
    this.kept.set(page, { transaction, expires: now + this.lifetimeMs });
    return { page, transaction };
  }

  /**
   * Whether a transaction is kept for a page and has not expired, leaving
   * it kept.
   *
   * @param {string|undefined} page the page
   * @returns {boolean} true where a transaction is kept for the page
   */
  holds (page) {
    if (page === undefined) {
      return false;
    }
    const entry = this.kept.get(page);
    return entry !== undefined && entry.expires >= Date.now();
  }

  /**
   * Takes the transaction kept for a page, so it cannot be taken again.
   *
   * @param {string|undefined} page the page
   * @returns {string|undefined} the transaction, or undefined where none is
   * kept for the page
   */
  take (page) {
    if (page === undefined) {
      return undefined;
    }
    const entry = this.kept.get(page);
    if (entry === undefined) {
      return undefined;
    }
    this.kept.delete(page);
    return entry.expires < Date.now() ? undefined : entry.transaction;
  }

  /**
   * Drops the transactions that have been kept too long. They were added
   * in time order, so the oldest come first.
   *
   * @param {number} now the time now
   */
  dropExpired (now) {
    for (const [page, entry] of this.kept) {
      if (entry.expires >= now) {
        return;
      }
      this.kept.delete(page);
    }
  }
}

/**
 * Replaces each secret in a text, as written and URL encoded, in upper or
 * lower case, so a log entry or an error message holds none of it.
 *
 * @param {string} text the text
 * @param {Array<string|undefined>} withheld the values to leave out
 * @returns {string} the text without them
 */
function hide (text, withheld) {
  const forms = new Set();
  for (const secret of withheld) {
    if (typeof secret === 'string' && secret !== '') {
      forms.add(secret).add(encodeURIComponent(secret));
    }
  }
  return replaceForms(String(text), [...forms], hidden);
}

/**
 * The text with every match of every form replaced at once, in upper or
 * lower case. Each form is looked for in the text as it came, and matches
 * that overlap or touch are replaced as one, so hiding one value can't leave
 * part of another.
 *
 * @param {string} text the text
 * @param {string[]} forms the forms to find, none of them empty
 * @param {string} replacement what to write in place of each match
 * @returns {string} the text without them
 */
function replaceForms (text, forms, replacement) {
  const within = lowerCase(text);
  const matches = forms.flatMap((form) => matchesOf(within, lowerCase(form)))
    .sort((a, b) => a.start - b.start);
  let kept = '';
  let from = 0;
  for (let i = 0; i < matches.length;) {
    const { start } = matches[i];
    let { end } = matches[i];
    for (i++; i < matches.length && matches[i].start <= end; i++) {
      end = Math.max(end, matches[i].end);
    }
    kept += text.slice(from, start) + replacement;
    from = end;
  }
  return kept + text.slice(from);
}

/**
 * The text with A to Z alone in lower case, so each character stays at the
 * same place.
 *
 * @param {string} text the text
 * @returns {string} the text in lower case
 */
function lowerCase (text) {
  return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/**
 * Where the value is in the text. A sealed result comes from the browser and
 * can be any length, so no expression is made from a value, because the
 * error for one that is too long quotes all of it. The text is read once and
 * never gone back over, as indexOf does after a part match, so no value can
 * make this slow (the Knuth-Morris-Pratt search).
 *
 * @param {string} text the text to look in
 * @param {string} value the value to look for, not empty
 * @returns {Array<{start: number, end: number}>} every match, the ones that
 * overlap included
 */
function matchesOf (text, value) {
  const matches = [];
  if (value.length > text.length) {
    return matches;
  }
  // For each part match, the longest shorter one that ends at the same place.
  const shorter = new Int32Array(value.length);
  const next = (matched, code) => {
    while (matched > 0 && value.charCodeAt(matched) !== code) {
      matched = shorter[matched - 1];
    }
    return value.charCodeAt(matched) === code ? matched + 1 : matched;
  };
  for (let i = 1, matched = 0; i < value.length; i++) {
    matched = next(matched, value.charCodeAt(i));
    shorter[i] = matched;
  }
  for (let i = 0, matched = 0; i < text.length; i++) {
    matched = next(matched, text.charCodeAt(i));
    if (matched === value.length) {
      matches.push({ start: i + 1 - value.length, end: i + 1 });
      matched = shorter[matched - 1];
    }
  }
  return matches;
}

/**
 * Notes why a Flow Data's sealed result was not redeemed, unless a reason
 * was noted already.
 *
 * @param {object} flowData the Flow Data
 * @param {string} reason one of notRedeemedReasons
 */
function noteNotRedeemed (flowData, reason) {
  if (reasons.has(flowData) === false) {
    reasons.set(flowData, reason);
  }
}

/**
 * Why a Flow Data's sealed result was not redeemed, being the reason noted,
 * or that nothing in the Pipeline redeems it where none was noted.
 *
 * @param {object} flowData the Flow Data
 * @returns {string} the reason
 */
function notRedeemedReason (flowData) {
  return reasons.get(flowData) || notRedeemedReasons.nothingRedeems;
}

/**
 * Whether an answer's errors list names HumanConfidence, as it does where
 * the credential does not cover it.
 *
 * @param {*} answer the answer, parsed from JSON
 * @returns {boolean} true where an entry names HumanConfidence
 */
function errorsNameValue (answer) {
  return answer !== null && typeof answer === 'object' &&
    Array.isArray(answer.errors) &&
    answer.errors.some((entry) => /humanconfidence/i.test(String(entry)));
}

/**
 * Marks the errors of a failed call as saying the credential does not
 * cover HumanConfidence.
 *
 * @param {Array} failures the errors the call rejects with
 */
function markNotCovered (failures) {
  notCoveredFailures.add(failures);
}

/**
 * Why a sealed result was not redeemed, for the failure a call rejected
 * with.
 *
 * @param {*} failure what the call rejected with
 * @returns {string} the reason
 */
function failureReason (failure) {
  return notCoveredFailures.has(failure)
    ? notRedeemedReasons.notCovered
    : notRedeemedReasons.requestFailed;
}

/**
 * Why the response to a call that carried a sealed result did not redeem
 * it, or undefined where it did.
 *
 * @param {object} derived the response's derived member, or an empty object
 * @returns {string|undefined} the reason, or undefined where redeemed
 */
function reasonIn (derived) {
  if (derived[valueProperty] === undefined) {
    return notRedeemedReasons.noValue;
  }
  if (values.includes(derived[valueProperty]) === false) {
    return notRedeemedReasons.valueNotKnown;
  }
  const source = derived[sourceProperty];
  if (sources.includes(source)) {
    return undefined;
  }
  const nullReason = derived[sourceProperty + 'nullreason'];
  if ((source === null || source === undefined) &&
    typeof nullReason === 'string' && nullReason !== '') {
    return nullReason;
  }
  return notRedeemedReasons.noSource;
}

/**
 * Sets the two Properties in a response to a call made for a request that
 * carries a sealed result. Where the sealed result was redeemed, both are
 * as the response gives them. Otherwise HumanConfidence is Medium and
 * HumanConfidenceSource is null, with a null reason that says why.
 *
 * @param {object} answer the response, parsed from JSON, which is changed
 * @param {string} [reason] why the sealed result was not redeemed, where
 * the call could not redeem it
 * @returns {string|undefined} the reason it was not redeemed, or undefined
 * where it was
 */
function setValues (answer, reason) {
  const existing = answer[derivedKey];
  const derived = existing !== null && typeof existing === 'object' &&
    Array.isArray(existing) === false
    ? existing
    : {};
  const why = reason !== undefined ? reason : reasonIn(derived);
  delete derived[valueProperty + 'nullreason'];
  if (why === undefined) {
    delete derived[sourceProperty + 'nullreason'];
  } else {
    derived[valueProperty] = notRedeemedValue;
    derived[sourceProperty] = null;
    derived[sourceProperty + 'nullreason'] = why;
  }
  answer[derivedKey] = derived;
  return why;
}

/**
 * The two Properties for a request that carries a sealed result that was
 * not redeemed.
 *
 * @param {Function} AspectPropertyValue the class of the values
 * @param {string} reason why it was not redeemed
 * @returns {object} the AspectPropertyValues by key
 */
function notRedeemedContents (AspectPropertyValue, reason) {
  return {
    [valueProperty]: new AspectPropertyValue(null, notRedeemedValue),
    [sourceProperty]: new AspectPropertyValue(reason)
  };
}

/**
 * Keeps the HumanConfidence a cloud engine copies from a response to the
 * Property's Values. On a request that carries a sealed result, a
 * HumanConfidence other than exactly High, Medium or Low, or a
 * HumanConfidenceSource other than Passive or Active with no message, gives
 * Medium and no source, with a message that says why. A source with no
 * value and a message keeps the message, with HumanConfidence Medium. On any
 * other request the values are left as the response gives them, a sealed
 * result for the page included, except that Unknown, in any letter case,
 * is never a value: it gives no value and the reason a read gives for a
 * Property the response leaves out.
 *
 * @param {object} contents the AspectPropertyValues by key, which are
 * changed
 * @param {boolean} sealed whether the request carries a sealed result
 * @param {Function} AspectPropertyValue the class of the values
 * @param {Function} missingReason gives the reason for a key
 */
function keepValues (contents, sealed, AspectPropertyValue, missingReason) {
  const property = contents[valueProperty];
  if (sealed) {
    const source = contents[sourceProperty];
    let reason;
    if (property === undefined) {
      reason = notRedeemedReasons.noValue;
    } else if (property.hasValue === false ||
      values.includes(property.value) === false) {
      reason = notRedeemedReasons.valueNotKnown;
    } else if (source !== undefined && source.hasValue &&
      sources.includes(source.value)) {
      return;
    } else if (source !== undefined && source.hasValue === false &&
      typeof source.noValueMessage === 'string' &&
      source.noValueMessage !== '') {
      reason = source.noValueMessage;
    } else {
      reason = notRedeemedReasons.noSource;
    }
    Object.assign(contents, notRedeemedContents(AspectPropertyValue, reason));
    return;
  }
  if (property !== undefined && property.hasValue &&
    String(property.value).trim().toLowerCase() === 'unknown') {
    contents[valueProperty] = new AspectPropertyValue(
      missingReason(valueProperty));
  }
}

module.exports = {
  sealedEvidence,
  pageEvidence,
  derivedKey,
  valueProperty,
  sourceProperty,
  requestedProperties,
  notRedeemedValue,
  notRedeemedReasons,
  hidden,
  sealedResult,
  pageOf,
  Transactions,
  hide,
  noteNotRedeemed,
  notRedeemedReason,
  errorsNameValue,
  markNotCovered,
  failureReason,
  setValues,
  notRedeemedContents,
  keepValues
};
