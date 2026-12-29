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

const { dictionaryReader } = require('./dictionaryReader');
const { tryBuildCandidates } = require('./signatureInput');
const { AGENT_TYPE_CIMD, parseSignatureAgents } = require('./signatureAgent');
const { findKey, isValidAt, keyToJwk } = require('./keyDirectory');
const { resolveAlgorithm, verify } = require('./verify');
const {
  buildSignatureBase,
  componentResolver,
  coversAComponentTwice,
  asciiBytes
} = require('./signatureBase');
const C = require('./constants');

/**
 * The time left, in milliseconds, to the one wait budget a request is given for
 * all its fetches, or undefined where no deadline was set, in which case each
 * wait falls back to its own configured budget. Never negative, so a deadline
 * already past means no further waiting. It's a whole number, rounded up, because
 * a timer drops a part of a millisecond.
 *
 * @param {object} context The evaluation context.
 * @returns {number|undefined} The milliseconds left, or undefined.
 */
function remainingBudget (context) {
  if (context.waitDeadline === undefined) {
    return undefined;
  }
  return Math.max(0, Math.ceil(context.waitDeadline - context.monotonicClock()));
}

/**
 * Work out what one request's Web Bot Auth signature proves. Returns a plain
 * outcome object the element turns into its data. The element never fails a
 * request, so every problem is reported through the status and the reason.
 *
 * @param {object} context Everything the checks read.
 * @param {string|undefined} context.signatureText The Signature header.
 * @param {string|undefined} context.inputText The Signature-Input header.
 * @param {string|undefined} context.agentHeader The Signature-Agent header.
 * @param {Function} context.getEvidence Reads an evidence value by its key.
 * @param {object} context.source The evidence source for the signature base,
 * one of the signatureBase sources.
 * @param {string|null} context.scheme The request's scheme, or null where it is
 * not known.
 * @param {object} context.cache The directory cache, with `lookup`.
 * @param {Function} context.clock Reads the time in milliseconds since the Unix
 * epoch, which the signature's times are checked against.
 * @param {Function} [context.monotonicClock] Reads a time in milliseconds that
 * setting the system clock does not move, needed where waitDeadline is given.
 * @param {number} [context.waitDeadline] The time the request's waits end at, in
 * milliseconds of the monotonic clock.
 * @param {number} context.clockSkew The tolerance on the times, in ms.
 * @param {number} context.maxLifetime The longest a signature may be valid
 * for, in ms, where zero is no limit.
 * @param {boolean} context.allowLegacySignatureAgent Whether the bare quoted
 * string Signature-Agent form is read.
 * @param {boolean} context.allowInlineDirectory Whether an inline key set is
 * accepted.
 * @param {Function} [context.startRegistryReads] Starts the reads of the
 * registries that are due.
 * @param {Function} [context.findCardInRegistries] Finds a card describing the
 * agent at a key address in a configured registry, or null where there is none.
 * @param {function(string): string} [context.textToLog] Gives the text to log
 * for a text.
 * @param {Function} [context.reportUnsupportedAlgorithm] Given the algorithm and
 * the key id of each signature checked whose algorithm is not supported,
 * whichever signature the outcome is of.
 * @returns {Promise<object>} The outcome.
 */
async function evaluate (context) {
  const outcome = newOutcome();
  const readDictionary = dictionaryReader();
  // IsCrawler is set whenever the request carries a signature tagged
  // web-bot-auth, being a label in the Signature-Input header whose Signature
  // member is a byte sequence, whatever the outcome of checking it and whatever
  // the Signature-Agent header holds. So it is read first, before anything
  // below that could return early.
  outcome.webBotAuth = carriesWebBotAuthTag(
    context.signatureText, context.inputText, readDictionary);

  const candidates = buildCandidates(
    context.signatureText, context.inputText, readDictionary);
  if (candidates === null) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_MALFORMED,
      C.NO_VALUE_DETAIL_MALFORMED);
  }

  // Every signature carrying the Web Bot Auth tag is checked, because the
  // protocol draft has a verifier check each one and its reverse proxy case
  // sends two. The first that verifies answers the request, and where none
  // does the first tagged signature's outcome is reported.
  const tagged = candidates
    .filter((candidate) => candidate.tag === C.TAG_WEB_BOT_AUTH)
    .slice(0, C.MAXIMUM_SIGNATURES_CHECKED);

  let agents = null;
  if (context.agentHeader !== undefined) {
    agents = parseSignatureAgents(
      context.agentHeader, context.allowLegacySignatureAgent, readDictionary);
    if (agents === null) {
      return fail(outcome, C.STATUS_INVALID, C.REASON_MALFORMED,
        C.NO_VALUE_DETAIL_MALFORMED);
    }
    outcome.agent = agents.length > 0 ? agents[0].value : null;
  }

  const resolve = componentResolver(
    context.getEvidence, context.source, context.scheme, readDictionary);
  let firstTagged = null;
  for (const candidate of tagged) {
    const attempt = newOutcome();
    attempt.webBotAuth = outcome.webBotAuth;
    attempt.agent = outcome.agent;
    const result = await evaluateCandidate(
      context, candidate, agents, resolve, attempt);
    if (result.status === C.STATUS_VERIFIED) {
      return describeFromRegistries(context, result);
    }
    if (firstTagged === null) {
      firstTagged = result;
    }
  }
  if (firstTagged !== null) {
    return describeFromRegistries(context, firstTagged);
  }
  return fail(outcome, C.STATUS_INVALID, C.REASON_TAG_MISMATCH,
    C.NO_VALUE_DETAIL_WRONG_TAG);
}

/**
 * Fill the card properties of the request's decided outcome from a configured
 * registry, where the keys came with no card of their own. This wait comes
 * after every signature's directory wait and has only the time they left, so
 * a registry that has not answered never changes the signature status.
 *
 * @param {object} context The evaluation context.
 * @param {object} outcome The decided outcome.
 * @returns {Promise<object>} The outcome.
 */
async function describeFromRegistries (context, outcome) {
  if (outcome.registryKeyUrl !== null &&
      typeof context.findCardInRegistries === 'function') {
    const card = await context.findCardInRegistries(
      outcome.registryKeyUrl, remainingBudget(context));
    if (card !== null && card !== undefined) {
      applyCard(outcome, card);
    }
  }
  return outcome;
}

/**
 * Take one signature through the checks, from its parameters to the check
 * against the key the agent publishes. The numbers are those of the steps
 * in the specification's process, taken in its order.
 *
 * @param {object} context The evaluation context, with evidence, cache, clock
 * and settings.
 * @param {object} candidate The signature candidate to check.
 * @param {Array} agents The Signature-Agent members the request carries.
 * @param {Function} resolve Resolves a covered component to its value.
 * @param {object} outcome The outcome being filled in and returned.
 * @returns {Promise<object>} The outcome, with its status and reason set.
 */
async function evaluateCandidate (
  context, candidate, agents, resolve, outcome) {
  outcome.keyId = candidate.keyId;
  outcome.nonce = candidate.nonce;
  outcome.algorithm = candidate.algorithm;

  // 4. RFC 9421 section 2.1 has each component identifier occur only once.
  // This is checked before anything else about the signature.
  if (coversAComponentTwice(candidate)) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_MALFORMED,
      C.NO_VALUE_DETAIL_MALFORMED);
  }

  // 5. A time outside the range the element can hold is not a time at all.
  if (candidate.created !== null && fromUnixSeconds(candidate.created) === null) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_MALFORMED,
      C.NO_VALUE_DETAIL_MALFORMED);
  }
  outcome.created = candidate.created;
  if (candidate.expires !== null && fromUnixSeconds(candidate.expires) === null) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_MALFORMED,
      C.NO_VALUE_DETAIL_MALFORMED);
  }
  outcome.expires = candidate.expires;

  // 6. The created, expires and keyid parameters are all required.
  const keyId = candidate.keyId;
  if (candidate.created === null || candidate.expires === null ||
      keyId === null || keyId === '') {
    return fail(outcome, C.STATUS_INVALID, C.REASON_MISSING_PARAMETER);
  }

  // 7. The times must be within the clock skew, and no longer than the
  // configured maximum lifetime.
  const timeReason = checkTimes(context, candidate.created, candidate.expires);
  if (timeReason !== null) {
    return fail(outcome, C.STATUS_INVALID, timeReason);
  }

  // 8. The signature must cover a Signature-Agent member, or there is nowhere
  // to fetch a key from.
  const agent = findAgent(candidate, agents);
  if (agent === null) {
    return fail(outcome, C.STATUS_UNVERIFIED, C.REASON_NO_AGENT,
      C.NO_VALUE_DETAIL_NO_AGENT);
  }
  outcome.agent = agent.value;

  // A card in a registry could describe an agent whose keys are published, so
  // the registries that are due are read from here on, in the background.
  if (agent.inlineDirectory === null && agent.agentType !== AGENT_TYPE_CIMD &&
      typeof context.startRegistryReads === 'function') {
    context.startRegistryReads();
  }

  // 9. A key set carried in the header is chosen by whoever sent the request,
  // so it is accepted only where the element is set to.
  if (agent.inlineDirectory !== null && !context.allowInlineDirectory) {
    return fail(outcome, C.STATUS_UNVERIFIED, C.REASON_INLINE_DIRECTORY,
      C.NO_VALUE_DETAIL_INLINE_DIRECTORY);
  }

  // 10. A signature covering neither @authority nor @target-uri could be
  // replayed here from anywhere else.
  if (!coversTheRequest(candidate)) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_UNBOUND_SIGNATURE,
      C.NO_VALUE_DETAIL_UNBOUND);
  }

  // 11. The signature base must be rebuildable from the evidence held, and no
  // larger than the size the element checks.
  const base = buildSignatureBase(candidate, resolve);
  if (base.tooLarge) {
    return fail(outcome, C.STATUS_UNVERIFIED, C.REASON_BASE_TOO_LARGE);
  }
  if (base.text === null) {
    return fail(outcome, C.STATUS_UNVERIFIED, C.REASON_COMPONENT_UNAVAILABLE);
  }

  // 12. Fetch the key directory. A request waits for its fetches for one
  // budget in total, so each wait is bounded by the time left to the shared
  // deadline, not a fresh budget of its own.
  const lookup = await context.cache.lookup(
    agent, remainingBudget(context), context.textToLog);
  if (lookup.pending) {
    return fail(outcome, C.STATUS_TIMEOUT, C.REASON_DIRECTORY_PENDING);
  }
  const entry = lookup.resolved;
  if (!entry.isSuccess) {
    return fail(outcome, C.STATUS_UNVERIFIED, C.REASON_DIRECTORY_UNAVAILABLE);
  }
  const directory = entry.directory;
  outcome.directoryWasRead = true;
  // Once the directory has been read, what the agent publishes about itself is
  // reported whatever the later checks decide.
  outcome.purpose = directory.purpose;
  // The keys may come with an agent card, for a cimd member. Otherwise the
  // address they are at is kept, to look for a card in the registries by once
  // the request's outcome is decided.
  if (entry.card !== null) {
    applyCard(outcome, entry.card);
  } else {
    outcome.registryKeyUrl = agent.keyUrl;
  }

  // 12. The directory must hold the key the signature names.
  const key = findKey(directory, keyId);
  if (key === null) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_UNKNOWN_KEY);
  }

  // 12. The key must have been valid when the signature was created.
  if (!isValidAt(key, candidate.created)) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_KEY_EXPIRED);
  }

  // 13. The algorithm must be one the element verifies. The resolved name is
  // reported whether it is supported or not.
  const algorithm = resolveAlgorithm(key, candidate.algorithm);
  outcome.algorithm = algorithm.name;
  if (!algorithm.supported) {
    if (typeof context.reportUnsupportedAlgorithm === 'function') {
      context.reportUnsupportedAlgorithm(algorithm.name, keyId);
    }
    return fail(outcome, C.STATUS_UNVERIFIED, C.REASON_UNSUPPORTED_ALGORITHM);
  }

  // 14. The signature must check out against the key.
  if (!verify(algorithm.name, asciiBytes(base.text), candidate.signature, keyToJwk(key))) {
    return fail(outcome, C.STATUS_INVALID, C.REASON_SIGNATURE_MISMATCH);
  }

  // The signature is verified.
  outcome.status = C.STATUS_VERIFIED;
  outcome.reason = C.REASON_VERIFIED;
  return outcome;
}

/**
 * Build the candidates from the two headers, or null where either header is
 * absent or unreadable, or no candidate is found.
 *
 * @param {string} signatureText The Signature header text.
 * @param {string} inputText The Signature-Input header text.
 * @param {Function} readDictionary The request's dictionary reader.
 * @returns {Array|null} The candidates, or null where none can be built.
 */
function buildCandidates (signatureText, inputText, readDictionary) {
  if (signatureText === undefined || inputText === undefined) {
    return null;
  }
  const input = readDictionary(inputText);
  const signature = readDictionary(signatureText);
  if (!input.found || !signature.found) {
    return null;
  }
  const built = tryBuildCandidates(input.value, signature.value);
  if (!built.found || built.value.length === 0) {
    return null;
  }
  return built.value;
}

/**
 * Whether the two headers carry a signature tagged web-bot-auth whose label is
 * in the Signature header. This is a lighter test than building the candidates
 * to verify, because the request is a crawler's whenever such a tag is present,
 * even where the headers as a whole cannot be built, such as where a reverse
 * proxy has added a signature the Signature header does not match.
 *
 * @param {string|undefined} signatureText The Signature header text.
 * @param {string|undefined} inputText The Signature-Input header text.
 * @param {Function} readDictionary The request's dictionary reader.
 * @returns {boolean} Whether a web-bot-auth signature is present.
 */
function carriesWebBotAuthTag (signatureText, inputText, readDictionary) {
  if (typeof signatureText !== 'string' || typeof inputText !== 'string') {
    return false;
  }
  const input = readDictionary(inputText);
  const signature = readDictionary(signatureText);
  if (!input.found || !signature.found) {
    return false;
  }
  for (const entry of input.value.members) {
    if (!entry.value.isInnerList ||
        entry.value.getStringOnlyParameter('tag') !== C.TAG_WEB_BOT_AUTH) {
      continue;
    }
    // The label's Signature member must be a Byte Sequence to be a signature
    // (RFC 9421 section 4.2); a member of any other type is not web-bot-auth.
    const member = signature.value.tryGetValue(entry.key);
    if (member.found && !member.value.isInnerList &&
        Buffer.isBuffer(member.value.item.value)) {
      return true;
    }
  }
  return false;
}

/**
 * The reason the times rule a signature out, if they do.
 *
 * @param {object} context The evaluation context, with the clock and settings.
 * @param {number} created The created time in Unix seconds.
 * @param {number} expires The expires time in Unix seconds.
 * @returns {string|null} The reason the times rule the signature out, or null.
 */
function checkTimes (context, created, expires) {
  const now = context.clock();
  const skew = context.clockSkew;
  if (created * 1000 - skew > now) {
    return C.REASON_NOT_YET_VALID;
  }
  if (expires * 1000 + skew < now) {
    return C.REASON_EXPIRED;
  }
  if (context.maxLifetime > 0 &&
      (expires - created) * 1000 > context.maxLifetime) {
    return C.REASON_EXPIRED;
  }
  return null;
}

/**
 * Whether the signature covers something that ties it to the request.
 *
 * @param {object} candidate The signature candidate.
 * @returns {boolean} True where the signature is tied to the request.
 */
function coversTheRequest (candidate) {
  return candidate.coveredComponents.some((component) =>
    component.value === '@authority' || component.value === '@target-uri');
}

/**
 * The Signature-Agent member the signature covers, or null. A member the
 * signature does not cover says nothing about the agent, because anyone can
 * add a header to a request.
 *
 * @param {object} candidate The signature candidate.
 * @param {Array} agents The Signature-Agent members the request carries.
 * @returns {object|null} The matching agent, or null where none is covered.
 */
function findAgent (candidate, agents) {
  if (agents === null || agents.length === 0) {
    return null;
  }
  const component = candidate.coveredComponents.find((item) =>
    item.value === C.COMPONENT_SIGNATURE_AGENT);
  if (component === undefined) {
    return null;
  }
  // RFC 9421 section 2.1.2 makes the key a String, so a key of another type
  // names no member.
  const label = component.getStringOnlyParameter('key');
  if (label === null && component.tryGetParameter('key').found) {
    return null;
  }
  if (label === null) {
    // The whole header is covered, so it has to name exactly one agent for
    // there to be no doubt which one signed.
    return agents.length === 1 ? agents[0] : null;
  }
  const match = agents.find((agent) => agent.label === label);
  return match === undefined ? null : match;
}

/**
 * A signature time, or null where it names a time outside the years 1 to 9999.
 *
 * @param {number} seconds The signature time in Unix seconds.
 * @returns {number|null} The time, or null where it is out of range.
 */
function fromUnixSeconds (seconds) {
  if (seconds < C.EARLIEST_UNIX_SECONDS || seconds > C.LATEST_UNIX_SECONDS) {
    return null;
  }
  return seconds;
}

/**
 * A fresh outcome, starting as Invalid and malformed until a check sets it.
 *
 * @returns {object} The initial outcome.
 */
function newOutcome () {
  return {
    status: C.STATUS_INVALID,
    reason: C.REASON_MALFORMED,
    webBotAuth: false,
    agent: null,
    keyId: null,
    algorithm: null,
    created: null,
    expires: null,
    nonce: null,
    purpose: null,
    name: null,
    productToken: null,
    cardUrl: null,
    // The address to look for a card in the registries by, or null.
    registryKeyUrl: null,
    // Whether the key directory was read, and the message a detail with no
    // value carries, which between them say why a property has no value.
    directoryWasRead: false,
    missingMessage: C.NO_VALUE_DETAIL_NOT_SENT
  };
}

/**
 * Fill the card properties from the agent card the keys came from, and the
 * purpose where the directory did not give one.
 *
 * @param {object} outcome The outcome to fill.
 * @param {object} card The agent card.
 */
function applyCard (outcome, card) {
  outcome.name = card.clientName;
  outcome.productToken = card.productToken;
  outcome.cardUrl = card.clientId;
  if (!outcome.purpose) {
    outcome.purpose = card.purpose;
  }
}

/**
 * Set the outcome's status and reason, and the message its details with no
 * value carry, and return it.
 *
 * @param {object} outcome The outcome to set.
 * @param {string} status The status to record.
 * @param {string} reason The reason to record.
 * @param {string} [missingMessage] Why a detail has no value, which without it
 * is that the signature did not carry the detail.
 * @returns {object} The outcome.
 */
function fail (outcome, status, reason, missingMessage) {
  outcome.status = status;
  outcome.reason = reason;
  outcome.missingMessage = missingMessage || C.NO_VALUE_DETAIL_NOT_SENT;
  return outcome;
}

/**
 * The outcome of a request that carries no signature at all, which nearly every
 * request is and which is never evidence against it.
 *
 * @returns {object} The outcome.
 */
function absentOutcome () {
  return fail(newOutcome(), C.STATUS_ABSENT, C.REASON_NO_SIGNATURE,
    C.NO_VALUE_DETAIL_ABSENT);
}

module.exports = {
  evaluate,
  absentOutcome
};
