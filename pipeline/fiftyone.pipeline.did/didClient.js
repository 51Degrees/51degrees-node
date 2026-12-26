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

const FodId = require('./fodId');
const layout = require('./internal/layout');
const { trimWhiteSpace } = require('./internal/base64');
const IdType = require('./idType');
const PublicKeys = require('./publicKeys');
const packageVersion = require('./package.json').version;

/**
 * The public cloud API base, used when the endpoint option, the
 * _51DEGREES_CLOUD_ENDPOINT environment variable and FOD_CLOUD_API_URL, the
 * deprecated name of that variable, are all unset.
 */
const DEFAULT_ENDPOINT = 'https://cloud.51degrees.com/api/v4/';

/**
 * Said once when the endpoint is read from the deprecated variable name.
 */
const OLD_ENDPOINT_VARIABLE_MESSAGE = 'The FOD_CLOUD_API_URL environment ' +
  'variable is deprecated and _51DEGREES_CLOUD_ENDPOINT replaces it. The ' +
  'cloud endpoint was read from FOD_CLOUD_API_URL because ' +
  '_51DEGREES_CLOUD_ENDPOINT is not set. Set _51DEGREES_CLOUD_ENDPOINT to ' +
  'the same value.';

/**
 * Said once when a DidClient is given the License Key under its obsolete
 * option name.
 */
const OLD_LICENSE_KEY_OPTION_MESSAGE = 'The licenceKey option of DidClient ' +
  'is obsolete. Use licenseKey.';

/**
 * Sent with every request on Node so the cloud can tell which package
 * called. See {@link requestHeaders} for why a browser does not send it.
 */
const USER_AGENT = 'fiftyone.pipeline.did/' + packageVersion;

const MINUTE_MS = 60 * 1000;

/**
 * The whole key list is fetched again before use once it is older than
 * this, which bounds how long a key replaced before its `endsAt` is still
 * trusted.
 */
const KEY_LIST_MAX_AGE_MS = 24 * 60 * MINUTE_MS;

/**
 * The shortest gap between fetches made because the list held does not
 * cover an identifier's date or a signature failed with every key held, so
 * an identifier dated where no key is published yet cannot make every
 * check call the cloud. Fetches of the whole list are not counted.
 */
const REFETCH_INTERVAL_MS = MINUTE_MS;

/** The only envelope version the cloud signs and verifies. */
const SUPPORTED_VERSION = 3;

/**
 * The longest encoded identifier the client will look at. The figure is
 * arbitrary and deliberately generous, far above anything the cloud issues,
 * because its only job is to turn obviously malformed input away before the
 * client decodes it, fetches a key or calls the cloud. It says nothing about
 * how long a 51Did is, and a value under it is still left to the cloud to
 * judge.
 */
const MAXIMUM_ENCODED_LENGTH = 4096;

/**
 * What happened at a redemption, as the cloud reports it in the `status`
 * field of every redeem answer. Only `success` carries an unsealed result.
 * The other four are the reasons a sealed result was not redeemed, and the
 * cloud also writes the same word to `context`, as it did before `status`
 * was added.
 */
const RedeemStatus = Object.freeze({
  /** The sealed result was redeemed, and the unsealed result stands. */
  SUCCESS: 'success',
  /** The sealed result was genuine, but redeemed outside the freshness window. */
  EXPIRED: 'expired',
  /** The sealed result was genuine, but had already been redeemed. */
  REPLAYED: 'replayed',
  /** First use could not be confirmed (503). The caller may retry. */
  UNCONFIRMED: 'unconfirmed',
  /**
   * The sealed result could not be read for the inputs sent. Every
   * cryptographic failure, a missing licence key included, comes back as
   * this one word by design, and a status this package does not know is
   * mapped here too.
   */
  UNREADABLE: 'unreadable'
});

const KNOWN_STATUSES = new Set(Object.values(RedeemStatus));

/**
 * The Human Confidence Value a 51Did carries, as the cloud reports it in the
 * `humanConfidence` field of the verify and redeem answers. The cloud gives
 * it only to a call that presents a License Key valid for Human Confidence,
 * and gives `humanConfidenceNullReason` in its place to any other call.
 */
const HumanConfidence = Object.freeze({
  /** High confidence that a human was using the device that made the 51Did. */
  HIGH: 'High',
  /** Medium confidence that a human was using the device that made the 51Did. */
  MEDIUM: 'Medium',
  /** Low confidence that a human was using the device that made the 51Did. */
  LOW: 'Low',
  /**
   * The 51Did carries no Human Confidence Value. Every 51Did made before
   * the Value was added reads as Absent, as does one made where no Value
   * was available.
   */
  ABSENT: 'Absent'
});

const KNOWN_HUMAN_CONFIDENCE = new Map(Object.values(HumanConfidence)
  .map((value) => [value.toLowerCase(), value]));

/**
 * The creator context outcome of a redemption, as the cloud reports it in
 * the `context` field. The values are the cloud's own strings, so a result
 * can be compared to a constant or printed as received.
 *
 * The four outcomes that say a sealed result was not redeemed (EXPIRED,
 * REPLAYED, UNREADABLE and UNCONFIRMED) are obsolete. Read
 * {@link RedeemResult#status} and compare it to {@link RedeemStatus}
 * instead. They keep their values and go on working, because the cloud still
 * writes the same words to `context`. Their docs mark them deprecated.
 */
const ContextResult = Object.freeze({
  /** Every factor matched the browser and connection that created it. */
  VERIFIED: 'verified',
  /** At least one factor differed. `factors` says which. */
  MISMATCH: 'mismatch',
  /** The identifier carries no creator context. */
  NO_CONTEXT: 'nocontext',
  /** The service holds no secret covering the identifier's date. */
  NOT_CHECKABLE: 'notcheckable',
  /**
   * The service that checked the identifier could not complete the check,
   * and the reason is that service rather than the identifier. It either
   * compared nothing, or compared some factors and reports at least one as
   * `misconfigured` in `factors`. Nothing a caller sends can produce it.
   */
  MISCONFIGURED: 'misconfigured',
  /**
   * The creation date is one the scheme could not have produced, being in
   * the future or before the creator context scheme began, so the
   * identifier is fabricated rather than the service being wrong.
   */
  INVALID_DATE: 'invaliddate',
  /**
   * The sealed result was redeemed outside the freshness window.
   *
   * @deprecated Use RedeemStatus.EXPIRED, compared to RedeemResult.status.
   */
  EXPIRED: 'expired',
  /**
   * The sealed result had already been redeemed on that instance.
   *
   * @deprecated Use RedeemStatus.REPLAYED, compared to RedeemResult.status.
   */
  REPLAYED: 'replayed',
  /**
   * The sealed result could not be read. Every cryptographic failure, a
   * missing licence key included, comes back as this one word by design,
   * and a context string this package does not know is mapped here too.
   *
   * @deprecated Use RedeemStatus.UNREADABLE, compared to
   * RedeemResult.status.
   */
  UNREADABLE: 'unreadable',
  /**
   * First use could not be confirmed (503). The caller may retry.
   *
   * @deprecated Use RedeemStatus.UNCONFIRMED, compared to
   * RedeemResult.status.
   */
  UNCONFIRMED: 'unconfirmed'
});

/**
 * The verdicts the creator context check reaches. Where an answer holds no
 * `status`, only these words show that the sealed result redeemed, so
 * only these read as success. They are read here without touching the
 * obsolete members of {@link ContextResult}.
 */
const VERDICT_CONTEXTS = new Set([
  'verified', 'mismatch', 'nocontext', 'misconfigured', 'invaliddate'
]);

/**
 * Every word `context` can hold: a verdict, `notcheckable`, or the reason
 * a sealed result was not redeemed, which the cloud writes to `context` as
 * well as to `status`. `notcheckable` is a Context outcome but not a
 * verdict, so with no `status` it gives no success.
 */
const KNOWN_CONTEXTS = new Set([
  ...VERDICT_CONTEXTS,
  'notcheckable',
  ...Object.values(RedeemStatus).filter((word) => word !== RedeemStatus.SUCCESS)
]);

/**
 * The signature outcome of a redemption, as the cloud reports it in the
 * `signature` field of a redeemed result. Absent on every other outcome.
 */
const SignatureResult = Object.freeze({
  VERIFIED: 'verified',
  INVALID: 'invalid',
  /** The cloud did not report the signature, as on an expired result. */
  UNKNOWN: 'unknown'
});

/**
 * The outcome of one factor in a mismatch.
 */
const FactorResult = Object.freeze({
  VERIFIED: 'verified',
  MISMATCH: 'mismatch',
  /**
   * The service that checked the identifier is not configured to determine
   * this factor, so it could not have checked it for any request. This is
   * NOT a mismatch and must not be read as one.
   */
  MISCONFIGURED: 'misconfigured',
  /**
   * The service that created the identifier recorded no value for this
   * factor, so the identifier says nothing about it and there was nothing
   * to compare. This is neither a mismatch nor `misconfigured`, which says
   * the checking service could not determine the factor.
   */
  NOT_RECORDED: 'notrecorded'
});

const KNOWN_FACTOR_RESULTS = new Set(Object.values(FactorResult));

/**
 * Reads a factor word from the cloud, ignoring case. Verified,
 * misconfigured and not recorded are each read only from their own word,
 * and any other value, null included, is a mismatch.
 *
 * @param {*} word the value the cloud sent for a factor
 * @returns {string} one of {@link FactorResult}
 */
function factorResult (word) {
  const lower = typeof word === 'string' ? word.toLowerCase() : null;
  return KNOWN_FACTOR_RESULTS.has(lower) ? lower : FactorResult.MISMATCH;
}

/**
 * The names of the creator context factors, as the cloud writes them as
 * keys of `factors`, in the order the cloud lists them. The operating
 * system and the browser each have a name and a version, so a version
 * mismatch beside a verified name reads as an upgrade, and a mismatched
 * name reads as a different operating system or browser. These four
 * replaced the single `browser` factor from cloud release 4.4.38.
 * {@link RedeemResult#factors} is not limited to these names, so a factor
 * the cloud adds later still reaches the caller.
 */
const Factor = Object.freeze({
  TRANSPORT: 'transport',
  DEVICE: 'device',
  BROWSER_IP: 'browserip',
  CONNECTION_IP: 'connectionip',
  ASN: 'asn',
  PLATFORM_NAME: 'platformname',
  PLATFORM_VERSION: 'platformversion',
  BROWSER_NAME: 'browsername',
  BROWSER_VERSION: 'browserversion'
});

/**
 * The reason a {@link DidClient#verifySignatureDetailed} answer was given.
 */
const SignatureReason = Object.freeze({
  /** A candidate key verified the signature. */
  VERIFIED: 'verified',
  /** The envelope version is not the one the cloud signs. */
  VERSION: 'version',
  /** The payload is shorter than the base length for its type. */
  LENGTH: 'length',
  /** No published key covers the identifier's date. */
  NO_KEY: 'nokey',
  /** Every candidate key was tried and none verified the signature. */
  SIGNATURE: 'signature'
});

/**
 * An answer from the cloud that was not the one asked for. Carries the HTTP
 * status and the response body so a caller can relay or log what the cloud
 * said. Any licence key, sealed result or transaction the call sent reads
 * as `(hidden)` in both the message and the body.
 */
class DidClientError extends Error {
  /**
   * Builds the error with the status and body the cloud answered.
   *
   * @param {string} message what went wrong
   * @param {number} [statusCode] the HTTP status, where there was one
   * @param {string} [body] the response body, where there was one
   */
  constructor (message, statusCode, body) {
    super(message);
    this.name = 'DidClientError';
    this.statusCode = statusCode;
    this.body = body;
  }
}

/**
 * The 51Did argument is invalid, either when checked locally or refused by
 * the cloud (HTTP 400 with an `errors` list).
 */
class DidArgumentError extends DidClientError {
  /**
   * Builds the error from the validation message.
   *
   * @param {string} message the validation message
   * @param {number} [statusCode] the HTTP status
   * @param {string} [body] the response body
   */
  constructor (message, statusCode, body) {
    super(message, statusCode, body);
    this.name = 'DidArgumentError';
  }
}

/**
 * The host answering does not offer the creator context (HTTP 404 from the
 * redeem endpoint). A caller can name this case rather than treat it as a
 * failed check.
 */
class DidNotSupportedError extends DidClientError {
  /**
   * Builds the error from what the host said.
   *
   * @param {string} message what the host said
   * @param {number} [statusCode] the HTTP status
   * @param {string} [body] the response body
   */
  constructor (message, statusCode, body) {
    super(message, statusCode, body);
    this.name = 'DidNotSupportedError';
  }
}

/**
 * The typed answer to a redemption. Built from the cloud's JSON body, with
 * the raw status and body kept for logging.
 */
class RedeemResult {
  /**
   * Reads the typed fields out of the fields given. Build a result with
   * {@link RedeemResult.fromResponse}, which decides what is read from the
   * body and so handles a 503.
   *
   * @param {number} statusCode the HTTP status, 200 or 503
   * @param {string} raw the response body as received
   * @param {object} parsed the fields to read
   */
  constructor (statusCode, raw, parsed) {
    /** @type {number} the HTTP status the cloud answered with */
    this.statusCode = statusCode;
    /** @type {string} the response body exactly as received */
    this.raw = raw;
    const body = parsed !== null && typeof parsed === 'object' ? parsed : {};
    const context = typeof body.context === 'string' ? body.context : '';
    /**
     * @type {string} the `context` string exactly as the cloud sent it,
     * kept so an outcome this package does not know is still visible. On an
     * HTTP 503 it is `unconfirmed`, whatever the body says.
     */
    this.contextRaw = context;
    /**
     * @type {string} one of {@link ContextResult}. A string this package
     * does not know maps to `unreadable`, so an unrecognised outcome is
     * never mistaken for a good one.
     */
    this.context = KNOWN_CONTEXTS.has(context)
      ? context
      : RedeemStatus.UNREADABLE;
    /**
     * @type {string} one of {@link RedeemStatus}, saying what happened at
     * the redemption. Read from `status`, where a word this package does not
     * know maps to `unreadable`, so an unrecognised status is never mistaken
     * for success. A cloud that sends no `status` wrote the same word to
     * `context`, so the status is then read from `context`: one of the four
     * reasons is that reason, a verdict the check reached (`verified`,
     * `mismatch`, `nocontext`, `misconfigured` or `invaliddate`) is
     * `success`, and anything else, `notcheckable` included, is
     * `unreadable`. An HTTP 503 is always
     * `unconfirmed`, whatever its body says.
     */
    this.status = readStatus(body.status, this.context);
    /**
     * @type {string | undefined} the `status` exactly as the cloud sent it,
     * so a word this package does not know is still visible beside
     * {@link RedeemResult#status}. Not present where the answer has no
     * `status`.
     */
    this.statusRaw = typeof body.status === 'string' ? body.status : undefined;
    const fields = readHumanConfidenceFields(body,
      statusCode === 200 && this.status === RedeemStatus.SUCCESS);
    /**
     * @type {string | undefined} one of {@link HumanConfidence}, the Value
     * the 51Did carries, present on `success` for a call that presented a
     * License Key valid for Human Confidence. A `humanConfidence` this
     * package does not know reads as `Absent`, and
     * {@link RedeemResult#humanConfidenceRaw} has it as sent. Not present
     * where the answer has no `humanConfidence`, or on an HTTP 503.
     */
    this.humanConfidence = fields.humanConfidence;
    /**
     * @type {string | undefined} the `humanConfidence` string exactly as
     * the cloud sent it, kept so a word this package does not know is still
     * visible. Not present where the answer has no such string.
     */
    this.humanConfidenceRaw = fields.humanConfidenceRaw;
    /**
     * @type {string | undefined} why {@link RedeemResult#humanConfidence}
     * is not present, as the cloud gives it to a call that did not present a
     * License Key valid for Human Confidence. On `success`, where the answer
     * holds neither `humanConfidence` nor `humanConfidenceNullReason`, it is
     * a message saying the remote server did not return one.
     */
    this.humanConfidenceNullReason = fields.humanConfidenceNullReason;
    /** @type {string} one of {@link SignatureResult} */
    this.signature = body.signature === SignatureResult.VERIFIED
      ? SignatureResult.VERIFIED
      : body.signature === SignatureResult.INVALID
        ? SignatureResult.INVALID
        : SignatureResult.UNKNOWN;
    const factors = body.factors && typeof body.factors === 'object'
      ? body.factors
      : undefined;
    /**
     * @type {object | undefined} {@link Factor} name to
     * {@link FactorResult} value, present only when the cloud sent
     * `factors`, which it does where there is something to diagnose, being
     * a mismatch or a misconfigured result that still compared some
     * factors. Every name is kept as the cloud sent it, including one this
     * package does not list in {@link Factor}. Each word is read ignoring
     * case, and a value this package does not know, null included, is a
     * mismatch, so an unexpected value never reads as a factor that matched
     * or one that could not be compared. {@link RedeemResult#raw} has the
     * words as sent.
     */
    this.factors = factors
      ? Object.freeze(Object.fromEntries(
        Object.entries(factors).map(
          ([name, word]) => [name, factorResult(word)])))
      : undefined;
    const verifiedAt = typeof body.verifiedAt === 'string'
      ? new Date(body.verifiedAt)
      : null;
    /**
     * @type {Date | undefined} when the verify endpoint checked the context
     * and sealed the result, present on the redeemed and expired outcomes
     */
    this.verifiedAt = verifiedAt && !isNaN(verifiedAt.getTime())
      ? verifiedAt
      : undefined;
    /**
     * @type {number | undefined} whole seconds between the sealing and this
     * redemption by the cloud's clock, present on the redeemed and expired
     * outcomes
     */
    this.secondsSinceVerified = Number.isFinite(body.secondsSinceVerified)
      ? body.secondsSinceVerified
      : undefined;
  }

  /**
   * Builds a result from a redeem response body. This is the one place a
   * 503 is handled. A 503 means first use could not be confirmed, whatever
   * its body holds, so it is `unconfirmed` in both `status` and `context`.
   * Only a `status` word in a JSON body is read from it, into `statusRaw`,
   * and the body may be empty, not JSON, or claim another outcome. A 200
   * whose body is not a JSON object, or
   * holds neither `status` nor `context`, is `unreadable` in both, with
   * the signature `unknown`, and nothing else is read from it. The body is
   * kept in `raw`.
   *
   * @param {number} statusCode the HTTP status
   * @param {string} raw the response body
   * @returns {RedeemResult} the typed result
   */
  static fromResponse (statusCode, raw) {
    const parsed = tryParseJson(raw);
    if (statusCode === 503) {
      const result = new RedeemResult(statusCode, raw, {
        status: RedeemStatus.UNCONFIRMED,
        context: RedeemStatus.UNCONFIRMED
      });
      // The status word is kept as the cloud sent it, as for any answer.
      result.statusRaw = parsed !== null && typeof parsed === 'object' &&
        typeof parsed.status === 'string'
        ? parsed.status
        : undefined;
      return result;
    }
    const isObject = parsed !== null && typeof parsed === 'object' &&
      !Array.isArray(parsed);
    // A body that is not a JSON object, or holds neither status nor
    // context, says nothing about the redemption. Nothing is read from it,
    // so status and context are unreadable and signature is unknown. No
    // error is raised, because the cloud did answer.
    if (!isObject || (parsed.status == null && parsed.context == null)) {
      return new RedeemResult(statusCode, raw, {});
    }
    return new RedeemResult(statusCode, raw, parsed);
  }

  /**
   * The result in the cloud's own response shape (`signature`, `context`,
   * `factors` when present, `verifiedAt`, `secondsSinceVerified`), so a
   * server can answer a page with it directly. `signature` is left out when
   * the cloud did not report it, as the cloud leaves it out. `status` and
   * the Human Confidence fields are left out too, so the shape is the one a
   * page read before they were added, and the Human Confidence Value
   * reaches a page only where the server chooses to send it.
   *
   * @returns {object} the plain object for JSON.stringify
   */
  toJSON () {
    const body = {};
    if (this.signature !== SignatureResult.UNKNOWN) {
      body.signature = this.signature;
    }
    body.context = this.context;
    if (this.factors !== undefined) {
      body.factors = this.factors;
    }
    if (this.verifiedAt !== undefined) {
      // ISO 8601 UTC to the second, as the cloud writes it.
      body.verifiedAt = this.verifiedAt.toISOString().replace(/\.\d+Z$/, 'Z');
    }
    if (this.secondsSinceVerified !== undefined) {
      body.secondsSinceVerified = this.secondsSinceVerified;
    }
    return body;
  }
}

/**
 * A function with the shape of the global `fetch`, taking a URL and an
 * options object with `method`, `headers`, `body` and `redirect`, and
 * resolving to a response with `status`, `type` where it has one, and a
 * `text()` method. Every request sets `redirect` to `manual`, and a redirect
 * answer is an error. Node 18 and later and browsers provide it globally,
 * and tests inject one.
 *
 * @callback FetchFunction
 * @param {string} url the absolute URL to request
 * @param {object} init the request options
 * @returns {Promise<{status: number, text: function(): Promise<string>}>}
 * the response
 */

/**
 * A published signing key and the moment it came into force. A key stays in
 * force until its `endsAt`, or until the next key starts where the entry
 * carries no `endsAt`.
 *
 * @typedef {object} PublicKeyEntry
 * @property {Date} startsAt when the key came, or comes, into force
 * @property {Date} [endsAt] when the key stops being in force, where the
 * list gives it. A key can be replaced before then, and the list then gives
 * the earlier moment.
 * @property {string} publicKey the key in SPKI PEM form
 */

/**
 * The detailed answer to an offline signature check.
 *
 * @typedef {object} SignatureCheck
 * @property {boolean} valid whether a candidate key verified the signature
 * @property {string} reason one of {@link SignatureReason}
 */

/**
 * The detailed answer of the cloud's verify endpoint.
 *
 * @typedef {object} CloudVerification
 * @property {boolean} valid whether the cloud found the signature valid
 * @property {string} [humanConfidence] one of {@link HumanConfidence}, the
 * Value the 51Did carries, present for a 51Did whose signature verifies when
 * the call presented a License Key valid for Human Confidence. A word this
 * package does not know reads as `Absent`. Not present where the answer has
 * no `humanConfidence`.
 * @property {string} [humanConfidenceRaw] the `humanConfidence` string
 * exactly as the cloud sent it, kept so a word this package does not know is
 * still visible. Not present where the answer has no such string.
 * @property {string} [humanConfidenceNullReason] why `humanConfidence` is
 * not present, as the cloud gives it to a call that did not present such a
 * key. For a valid signature, where the answer holds neither
 * `humanConfidence` nor `humanConfidenceNullReason`, it is a message
 * saying the remote server did not return one.
 */

/**
 * Options for {@link DidClient}.
 *
 * @typedef {object} DidClientOptions
 * @property {string} [resourceKey] the page's resource key. Public by
 * nature, it travels in the route of the key and verify requests and in
 * the form body of the redeem request. Required for the public cloud. A
 * private cloud serves those routes with no resource key, so a client for
 * one is built without it.
 * @property {string} [licenseKey] a License Key of the same account. Server
 * side only. Needed to redeem where the account holds License Keys, and to
 * read the Human Confidence Value a 51Did carries, which needs one valid for
 * Human Confidence. Sent only in the body of the redeem request and of the
 * {@link DidClient#verifyDetailed} request, never in a URL.
 * @property {string} [licenceKey] deprecated, use licenseKey. The same
 * License Key under its obsolete name, used only where licenseKey is not
 * given. The first client given it raises a Node DeprecationWarning, and
 * the type definitions mark it deprecated.
 * @property {string} [endpoint] the API base including the `/api/v4/`
 * segment. Defaults to the _51DEGREES_CLOUD_ENDPOINT environment variable where
 * the runtime has environment variables, then to FOD_CLOUD_API_URL, the
 * deprecated name of the same variable, then to the public cloud. A value
 * without a trailing slash gains one.
 * @property {FetchFunction} [fetch] the HTTP transport. Defaults to the
 * global `fetch`, on Node and in a browser alike.
 * @property {function(): number} [now] the clock, as milliseconds since the
 * Unix epoch. Defaults to `Date.now`. Tests inject one.
 */

/**
 * Everything a server does with a 51Did against the 51Degrees cloud: fetch
 * the signing public keys and pick the one in force when an identifier was
 * created, verify a signature offline against it, verify a signature
 * through the cloud, and redeem a sealed creator context result with the
 * licence key.
 *
 * Creating a 51Did is not part of this client. Creation is the cloud `json`
 * endpoint through the cloud request engine and pipeline, and a page
 * creates from the browser because the identifier describes the browser's
 * own connection. The verify-context and verify-full endpoints are browser
 * calls for the same reason and are not offered here.
 *
 * The public key list is cached per instance with the time it was fetched.
 * One instance can serve a whole server. A page builds a new instance on
 * each view, and there the browser's HTTP cache can answer the key request
 * again for as long as the cloud's `Cache-Control` header allows.
 */
class DidClient {
  /**
   * Builds a client for one cloud endpoint.
   *
   * @param {DidClientOptions} options the resource key, where the cloud
   * takes one, and optionally the licence key, endpoint, transport and
   * clock
   */
  constructor (options) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('options are required');
    }
    const resourceKey = options.resourceKey === undefined ||
      options.resourceKey === null
      ? null
      : options.resourceKey;
    if (resourceKey !== null &&
      (typeof resourceKey !== 'string' || resourceKey.length === 0)) {
      throw new TypeError('resourceKey must be a non-empty string');
    }
    const endpoint = options.endpoint || environmentEndpoint() ||
      DEFAULT_ENDPOINT;
    // Normalised to end in exactly one slash so every URL is the base plus
    // a relative path, as the cloud request engine treats the same value.
    this._endpoint = endpoint.replace(/\/*$/, '/');
    if (resourceKey === null && this._endpoint === DEFAULT_ENDPOINT) {
      throw new TypeError('resourceKey is required for the public cloud');
    }
    /**
     * @type {string | null} the resource key the requests carry, or null
     * for a private cloud, whose routes take none
     */
    this._resourceKey = resourceKey;
    // licenceKey is the obsolete name, kept so older callers still work,
    // with a warning the first time it is given.
    if (options.licenceKey !== undefined && oldLicenseKeyOptionReported ===
      false) {
      oldLicenseKeyOptionReported = true;
      if (typeof process !== 'undefined' &&
        typeof process.emitWarning === 'function') {
        process.emitWarning(OLD_LICENSE_KEY_OPTION_MESSAGE,
          'DeprecationWarning');
      }
    }
    const licenseKey = [options.licenseKey, options.licenceKey].find(
      (key) => typeof key === 'string' && key.length > 0);
    this._licenceKey = licenseKey === undefined ? null : licenseKey;
    const fetchFunction = options.fetch || globalThis.fetch;
    if (typeof fetchFunction !== 'function') {
      throw new TypeError('No fetch function is available. Run on Node 18 ' +
        'or later or in a browser, or pass one as options.fetch.');
    }
    /**
     * The transport, called as a plain function and never as a method of
     * the client, because a browser's fetch refuses to run as a method of
     * anything but the window.
     *
     * @type {FetchFunction}
     */
    this._fetch = (url, init) => fetchFunction(url, init);
    this._now = typeof options.now === 'function'
      ? options.now
      : () => Date.now();
    /** @type {PublicKeyEntry[] | null} */
    this._keys = null;
    /** @type {number | null} when the whole list was last fetched */
    this._fetchedAt = null;
    /** @type {number | null} when the last limited fetch started */
    this._refetchedAt = null;
    /** @type {Promise<PublicKeyEntry[]> | null} */
    this._pending = null;
  }

  /** @returns {string} the API base every request is built on */
  get endpoint () {
    return this._endpoint;
  }

  /**
   * The resource key the requests carry.
   *
   * @returns {string | null} the resource key the requests carry, or null
   * where the cloud takes none
   */
  get resourceKey () {
    return this._resourceKey;
  }

  /**
   * The published signing keys, oldest first. The whole list is fetched on
   * first use and again once it is a day old. The cloud publishes a key
   * only from shortly before its period starts, so the keys from the newest
   * start held onwards are also fetched when an identifier's date reaches
   * the end of the list held (see {@link DidClient#publicKeyFor}). Every
   * answer is merged in by start, so no older key is dropped.
   *
   * @returns {Promise<PublicKeyEntry[]>} the keys, oldest start first
   */
  publicKeys () {
    if (this._keys !== null && !this._stale()) {
      return Promise.resolve(this._keys);
    }
    return this._refresh(null);
  }

  /**
   * The key in force when the identifier was created, being the entry whose
   * start is latest on or before the identifier's date, unless that entry
   * has ended. Before answering, the whole list is fetched when it is more
   * than a day old, or else the keys from the newest start held onwards
   * when {@link PublicKeys.covers} says the list does not answer for the
   * date, at most once a minute.
   *
   * @param {FodId | string} fodId the identifier, or its base64
   * @returns {Promise<PublicKeyEntry | null>} the key, or null when no key
   * held covers the date
   */
  async publicKeyFor (fodId) {
    const id = asFodId(fodId);
    const date = PublicKeys.createdAt(id);
    const keys = await this._keysFor(date);
    return PublicKeys.inForceAt(keys, date);
  }

  /**
   * Verifies the identifier's signature offline against the published keys,
   * as the cloud's own verify endpoint does. The envelope version must be
   * the one the cloud signs, the payload must be at least the base length
   * for its type (a longer payload carries a creator context and is
   * accepted), and the signature must verify against the key in force at
   * the identifier's date or, near a period boundary, the neighbouring key.
   * No earlier key is tried. Keys are fetched as
   * {@link DidClient#publicKeyFor} says. A key can be replaced before its
   * `endsAt`, so where no key held verifies the signature and nothing was
   * fetched for this check, the keys from the start of the one in force at
   * the identifier's date onwards are fetched, at most once a minute, and
   * the check made once more.
   *
   * @param {FodId | string} fodId the identifier, or its base64
   * @returns {Promise<boolean>} true when a candidate key verifies it
   */
  async verifySignature (fodId) {
    return (await this.verifySignatureDetailed(fodId)).valid;
  }

  /**
   * As {@link DidClient#verifySignature}, with the reason alongside the
   * answer, so a caller can tell an identifier no key covers from one whose
   * signature failed.
   *
   * @param {FodId | string} fodId the identifier, or its base64
   * @returns {Promise<SignatureCheck>} the answer and its reason
   */
  async verifySignatureDetailed (fodId) {
    const id = asFodId(fodId);
    if (id.version !== SUPPORTED_VERSION) {
      return { valid: false, reason: SignatureReason.VERSION };
    }
    if (!payloadLengthValid(id)) {
      return { valid: false, reason: SignatureReason.LENGTH };
    }
    const date = PublicKeys.createdAt(id);
    const fetch = this._fetchFor(date);
    if (fetch !== null) {
      return checkAgainst(id, await fetch);
    }
    const held = this._keys;
    const check = await checkAgainst(id, held);
    if (check.reason !== SignatureReason.SIGNATURE) {
      return check;
    }
    const retry = this._refetch(startInForce(held, date));
    if (retry !== null) {
      return checkAgainst(id, await retry);
    }
    // The limit held the fetch back. Where another caller's fetch has
    // changed the list since the first check, check once more against it.
    return this._keys === held ? check : checkAgainst(id, this._keys);
  }

  /**
   * Verifies the identifier's signature through the cloud's verify
   * endpoint, the open endpoint that needs no licence key. One use against
   * the resource key. The identifier is sent under both parameter names,
   * `51did` and `owid`, so the request works with hosts that read either
   * parameter. Hosts that recognise both prefer `51did` and keep `owid` as
   * a compatibility alias.
   *
   * @param {FodId | string} fodId the identifier, or its base64 in either
   * alphabet
   * @returns {Promise<boolean>} whether the cloud found the signature valid
   * @throws {DidArgumentError} when the value is not a 51Did, refused here
   * with the reader's status before any request is made, or when the cloud
   * refuses it (HTTP 400), with the cloud's message
   * @throws {DidClientError} on any other answer than valid or invalid
   */
  async verify (fodId) {
    return (await this._verify(fodId, false)).valid;
  }

  /**
   * As {@link DidClient#verify}, with the Human Confidence Value the 51Did
   * carries alongside the answer. The cloud gives the Value for a 51Did
   * whose signature verifies, and only to a call that presents a License
   * Key valid for Human Confidence, so a client built with a licence key
   * sends the request as a POST with the resource key, the 51Did and the
   * licence key in the form body, and the licence key never reaches a URL.
   * A client without one sends the same GET as {@link DidClient#verify},
   * and the answer to a valid signature then carries
   * `humanConfidenceNullReason`. One use against the resource key either
   * way. The licence key reads as `(hidden)` in the message and body of
   * each error.
   *
   * @param {FodId | string} fodId the identifier, or its base64 in either
   * alphabet
   * @returns {Promise<CloudVerification>} whether the cloud found the
   * signature valid, with the Value or the reason it is not present
   * @throws {DidArgumentError} when the value is not a 51Did, refused here
   * with the reader's status before any request is made, or when the cloud
   * refuses it (HTTP 400), with the cloud's message
   * @throws {DidClientError} on any other answer than valid or invalid. Only
   * an HTTP 200 can say valid, and a 400 can only say invalid.
   */
  async verifyDetailed (fodId) {
    const parsed = await this._verify(fodId, this._licenceKey !== null);
    /** @type {CloudVerification} */
    const answer = { valid: parsed.valid };
    const fields = readHumanConfidenceFields(parsed, parsed.valid === true);
    for (const name of Object.keys(fields)) {
      if (fields[name] !== undefined) {
        answer[name] = fields[name];
      }
    }
    return answer;
  }

  /**
   * Calls the verify endpoint, as a GET with the resource key in the route
   * or, with the licence key, as a POST with everything in the form body,
   * and answers the parsed body once it holds `valid`.
   *
   * @param {FodId | string} fodId the identifier, or its base64
   * @param {boolean} withLicence whether to send the licence key
   * @returns {Promise<{valid: boolean, humanConfidence?: any,
   * humanConfidenceNullReason?: any}>} the parsed body
   * @private
   */
  async _verify (fodId, withLicence) {
    const id = identifierText(fodId);
    let response;
    if (withLicence) {
      const form = new URLSearchParams();
      if (this._resourceKey !== null) {
        form.set('resource', this._resourceKey);
      }
      form.set('51did', id);
      form.set('owid', id);
      form.set('license', this._licenceKey);
      response = await this._fetch(this._endpoint + 'id/verify', {
        method: 'POST',
        headers: requestHeaders({
          'Content-Type': 'application/x-www-form-urlencoded'
        }),
        body: form.toString(),
        redirect: 'manual'
      });
    } else {
      const url = this._endpoint + this._route('id/verify') +
        '?51did=' + encodeURIComponent(id) +
        '&owid=' + encodeURIComponent(id);
      response = await this._fetch(url, {
        method: 'GET',
        headers: requestHeaders(),
        redirect: 'manual'
      });
    }
    refuseRedirect(this._endpoint + 'id/verify', response);
    const hidden = licenseKeysOf(withLicence ? this._licenceKey : null);
    const body = await response.text();
    const shown = hideValues(body, hidden);
    const parsed = tryParseJson(body);
    if (parsed && typeof parsed === 'object') {
      // Only a 200 answers whether the signature is valid. The cloud
      // answers a signature that fails with a 400 holding valid false, so a
      // 400 holding valid is read as invalid whatever valid says, and
      // nothing else is read from it. Any other status is an error,
      // whatever its body holds.
      if (response.status === 200 && typeof parsed.valid === 'boolean') {
        return parsed;
      }
      if (response.status === 400 &&
        Object.prototype.hasOwnProperty.call(parsed, 'valid')) {
        return { valid: false };
      }
      if (response.status === 400 && Array.isArray(parsed.errors)) {
        throw new DidArgumentError(
          hideValues(parsed.errors.join(' '), hidden),
          response.status, shown);
      }
    }
    throw new DidClientError(
      `Verify answered HTTP ${response.status}: ${shown}`,
      response.status, shown);
  }

  /**
   * Redeems a sealed creator context result against the identifier, on the
   * server, with the licence key. The resource key, the 51Did, the sealed
   * result, the transaction and the licence key all travel in the body of a
   * POST to id/redeem, so none of them reaches an access log. (The redeem
   * endpoint takes the resource key in the form on a POST, where the key
   * and verify endpoints take it in the route on a GET, and a private
   * cloud takes none anywhere.) One use against the resource key, the
   * second of the two a browser context check costs.
   *
   * A 200 and a 503 both produce a result, the 503 being the `unconfirmed`
   * outcome the caller may retry. Every cryptographic failure comes back as
   * the one word `unreadable` by design, so the client does not try to
   * tell them apart either. The licence key, the sealed result and the
   * transaction read as `(hidden)` in the message and body of each error.
   *
   * The sealed result and the transaction are sent as `sealedResult` and
   * `transaction`, and with the same values under `result` and `challenge`,
   * the cloud's obsolete names for them, so the call works with a cloud
   * that reads only those. A cloud that reads both takes the current names,
   * and the `obsolete` list it then adds to its answer is ignored. The
   * answer's
   * {@link RedeemResult#status} says what happened, and on success, with a
   * licence key valid for Human Confidence,
   * {@link RedeemResult#humanConfidence} holds the Value the 51Did carries.
   *
   * @param {FodId | string} fodId the identifier the caller knows
   * independently, or its base64 in either alphabet
   * @param {string} sealedResult the sealed result exactly as the verify
   * endpoint returned it to the page, in `sealedResult` or, from a cloud
   * that predates that name, in `result`
   * @param {string} [transaction] the single-use transaction given to the
   * verify endpoint, where one was
   * @returns {Promise<RedeemResult>} the typed outcome
   * @throws {DidArgumentError} when the value is not a 51Did, refused here
   * with the reader's status before any request is made, or when the cloud
   * refuses it (HTTP 400), with the cloud's message
   * @throws {DidNotSupportedError} when the host does not offer the creator
   * context (HTTP 404)
   * @throws {DidClientError} on any other status
   */
  async redeem (fodId, sealedResult, transaction) {
    const id = identifierText(fodId);
    const form = new URLSearchParams();
    if (this._resourceKey !== null) {
      form.set('resource', this._resourceKey);
    }
    form.set('51did', id);
    const sealed = typeof sealedResult === 'string' ? sealedResult : '';
    const bound = typeof transaction === 'string' ? transaction : '';
    form.set('sealedResult', sealed);
    form.set('transaction', bound);
    // The same values under the obsolete names too, so a cloud that reads
    // only those still redeems. A cloud that reads both takes the current
    // names and adds an `obsolete` list to its answer, which is ignored.
    form.set('result', sealed);
    form.set('challenge', bound);
    if (this._licenceKey !== null) {
      form.set('license', this._licenceKey);
    }
    const url = this._endpoint + 'id/redeem';
    const response = await this._fetch(url, {
      method: 'POST',
      headers: requestHeaders({
        'Content-Type': 'application/x-www-form-urlencoded'
      }),
      body: form.toString(),
      redirect: 'manual'
    });
    refuseRedirect(url, response);
    const body = await response.text();
    if (response.status === 200 || response.status === 503) {
      return RedeemResult.fromResponse(response.status, body);
    }
    // The cloud's answer can repeat the licence key, the sealed result or
    // the transaction the request sent, for example when it refuses the
    // key, so each is left out of the message and the body of each error
    // made from the answer.
    const hidden = [...licenseKeysOf(this._licenceKey), sealed, bound];
    const shown = hideValues(body, hidden);
    if (response.status === 400) {
      const parsed = tryParseJson(body);
      const message = parsed && Array.isArray(parsed.errors)
        ? hideValues(parsed.errors.join(' '), hidden)
        : shown;
      throw new DidArgumentError(message, response.status, shown);
    }
    if (response.status === 404) {
      throw new DidNotSupportedError(
        'The host does not offer the creator context: ' + shown,
        response.status, shown);
    }
    throw new DidClientError(
      `Redeem answered HTTP ${response.status}: ${shown}`,
      response.status, shown);
  }

  /**
   * The key list to select from for the given date, after the fetch
   * {@link DidClient#_fetchFor} calls for, where it calls for one.
   *
   * @param {Date} date the identifier's date
   * @returns {Promise<PublicKeyEntry[]>} the keys to select from
   * @private
   */
  async _keysFor (date) {
    const fetch = this._fetchFor(date);
    return fetch === null ? this._keys : fetch;
  }

  /**
   * The fetch a question about the date needs first, or null where the list
   * held answers it. With nothing held, or a list more than a day old, that
   * is the whole list. Where {@link PublicKeys.covers} says the list does
   * not answer for the date, it is the keys from the newest start held
   * onwards, within the limit {@link DidClient#_refetch} applies.
   *
   * @param {Date} date the identifier's date
   * @returns {Promise<PublicKeyEntry[]> | null} the fetch, or null
   * @private
   */
  _fetchFor (date) {
    if (this._keys === null || this._stale()) {
      return this._refresh(null);
    }
    if (PublicKeys.covers(this._keys, date)) {
      return null;
    }
    const keys = this._keys;
    return this._refetch(
      keys.length === 0 ? null : keys[keys.length - 1].startsAt);
  }

  /**
   * A fetch of the keys from the given start onwards, made because the list
   * held may lack a key a check needs. It shares a fetch already under way,
   * and otherwise starts at most once a minute, answering null where that
   * limit stops it.
   *
   * @param {Date | null} since the start to fetch from, or null for the
   * whole list
   * @returns {Promise<PublicKeyEntry[]> | null} the fetch, or null
   * @private
   */
  _refetch (since) {
    if (this._pending !== null) {
      return this._pending;
    }
    const now = this._now();
    const elapsed = this._refetchedAt === null
      ? null
      : now - this._refetchedAt;
    // A clock set back is no reason to stop fetching.
    if (elapsed !== null && elapsed >= 0 && elapsed < REFETCH_INTERVAL_MS) {
      return null;
    }
    this._refetchedAt = now;
    return this._refresh(since);
  }

  /**
   * Whether the public key list needs a full fetch.
   *
   * @returns {boolean} whether the list is missing or the whole list was
   * last fetched over a day ago
   * @private
   */
  _stale () {
    return this._fetchedAt === null ||
      this._now() - this._fetchedAt > KEY_LIST_MAX_AGE_MS;
  }

  /**
   * Fetches keys and merges the answer into the list held, sharing one
   * request between concurrent callers. Only a fetch of the whole list
   * resets the list's age.
   *
   * @param {Date | null} since the start to fetch from, or null for the
   * whole list
   * @returns {Promise<PublicKeyEntry[]>} the list held after the merge
   * @private
   */
  _refresh (since) {
    if (this._pending === null) {
      this._pending = this._fetchKeys(since)
        .then((answer) => {
          this._keys = this._keys === null
            ? answer
            : PublicKeys.merge(this._keys, answer);
          if (since === null) {
            this._fetchedAt = this._now();
          }
          return this._keys;
        })
        .finally(() => {
          this._pending = null;
        });
    }
    return this._pending;
  }

  /**
   * GET id/key/{resource}, or id/key where the cloud takes no resource
   * key, and read each entry through {@link PublicKeys.fromList}, so
   * `startsAt` is read where present and `created` otherwise, `endsAt` is
   * kept, and `weekStart` is ignored. A start given is sent as `datetime`,
   * so the cloud answers with the keys that start then or later only.
   *
   * @param {Date | null} since the start to fetch from, or null for the
   * whole list
   * @returns {Promise<PublicKeyEntry[]>} the answer, oldest start first
   * @private
   */
  async _fetchKeys (since) {
    let url = this._endpoint + this._route('id/key');
    if (since !== null) {
      // ISO 8601 UTC to the second, as the cloud writes it.
      url += '?datetime=' + encodeURIComponent(
        since.toISOString().replace(/\.\d+Z$/, 'Z'));
    }
    const response = await this._fetch(url, {
      method: 'GET',
      headers: requestHeaders(),
      redirect: 'manual'
    });
    refuseRedirect(this._endpoint + 'id/key', response);
    const body = await response.text();
    if (response.status !== 200) {
      throw new DidClientError(
        `Public keys answered HTTP ${response.status}: ${body}`,
        response.status, body);
    }
    const parsed = tryParseJson(body);
    if (!Array.isArray(parsed)) {
      throw new DidClientError(
        'Public keys answered with a body that is not a JSON array: ' +
        body, response.status, body);
    }
    try {
      return PublicKeys.fromList(parsed);
    } catch (error) {
      throw new DidClientError(error.message, response.status, body);
    }
  }

  /**
   * A GET route with the resource key as its last segment, where the
   * client has one. A private cloud's routes carry none.
   *
   * @param {string} route the route without the resource key
   * @returns {string} the route to put after the endpoint
   * @private
   */
  _route (route) {
    return this._resourceKey === null
      ? route
      : route + '/' + encodeURIComponent(this._resourceKey);
  }
}

/**
 * The identifier as a FodId, parsing a base64 string where one was given. A
 * string the reader cannot parse is reported as a DidArgumentError, the same
 * type the length guard and the cloud's own refusal use, so a caller
 * matching on DidClientError catches every bad argument in one place.
 *
 * @param {FodId | string} value an identifier or its base64
 * @returns {FodId} the identifier
 */
function asFodId (value) {
  if (value instanceof FodId) {
    return value;
  }
  if (typeof value === 'string') {
    ensureEncodedLength(value);
    return parseOrRefuse(value);
  }
  throw new TypeError('fodId must be a FodId or a base64 string');
}

/**
 * The text sent to the cloud for an identifier. A parsed identifier goes in
 * the URL-safe alphabet, which needs no further encoding. A string is read
 * here first, so a value that is not a 51Did is refused before any request
 * is made, and then goes as given so the cloud sees what the page sent.
 *
 * @param {FodId | string} value an identifier or its base64
 * @returns {string} the text to send
 */
function identifierText (value) {
  if (value instanceof FodId) {
    return value.asBase64Url();
  }
  if (typeof value === 'string' && value.length > 0) {
    ensureEncodedLength(value);
    parseOrRefuse(value);
    return value;
  }
  throw new TypeError('fodId must be a FodId or a non-empty base64 string');
}

/**
 * Reads a string as a 51Did, or refuses it as a DidArgumentError naming the
 * reason. The reason is the reader's own status, so a caller sees why the
 * value was refused without any key being fetched or any request made.
 *
 * @param {string} value the encoded identifier, already within the length
 * guard
 * @returns {FodId} the identifier
 */
function parseOrRefuse (value) {
  const read = FodId.tryParse(value);
  if (!read.ok) {
    throw new DidArgumentError(
      'The value could not be read as a 51Did (' + read.status + ').');
  }
  return read.value;
}

/**
 * Turns away an encoded value too long to be worth decoding, before any
 * work is done on it. White space at either end is ignored, as the reader
 * ignores it.
 *
 * @param {string} value the encoded identifier as the caller gave it
 */
function ensureEncodedLength (value) {
  if (trimWhiteSpace(value).length > MAXIMUM_ENCODED_LENGTH) {
    throw new DidArgumentError(
      'The value is longer than this client will read as a 51Did.');
  }
}

/**
 * Whether the payload is at least the base length for its type, being five
 * header bytes plus a 32 byte match key, or 16 for a Random identifier.
 * Anything beyond the base is a creator context section, whose exact
 * lengths belong to the cloud, so any longer payload is accepted here. The
 * reader already refuses a Probabilistic, HashedEmail or Random payload
 * shorter than its base, so in practice only a Reserved identifier, which
 * the reader accepts at any length from the header up, reaches this check
 * with too few bytes.
 *
 * @param {FodId} fodId the identifier
 * @returns {boolean} whether the length is acceptable
 */
function payloadLengthValid (fodId) {
  const matchKeyLength = fodId.type === IdType.RANDOM
    ? layout.GUID_LENGTH
    : layout.MATCH_KEY_LENGTH;
  return fodId.payload.length >= layout.HEADER_LENGTH + matchKeyLength;
}

/**
 * The start to fetch from after a signature fails with every key held,
 * being the start of the newest key held that starts on or before the
 * identifier's date, so the answer carries that key's entry with any
 * earlier end and any replacement that starts in its period. Where no key
 * held starts that early, the oldest start held.
 *
 * @param {PublicKeyEntry[]} keys the list held, oldest first
 * @param {Date} date the identifier's date
 * @returns {Date | null} the start, or null for an empty list
 */
function startInForce (keys, date) {
  let since = keys.length === 0 ? null : keys[0].startsAt;
  for (const key of keys) {
    if (key.startsAt.getTime() <= date.getTime()) {
      since = key.startsAt;
    }
  }
  return since;
}

/**
 * Checks the signature against the entries that may have signed the
 * identifier, chosen from the list by {@link PublicKeys.candidatesFor}.
 *
 * @param {FodId} fodId the identifier
 * @param {PublicKeyEntry[]} keys the list to choose from
 * @returns {Promise<SignatureCheck>} the answer and its reason
 */
async function checkAgainst (fodId, keys) {
  const candidates = PublicKeys.candidatesFor(keys, fodId);
  if (candidates.length === 0) {
    return { valid: false, reason: SignatureReason.NO_KEY };
  }
  for (const key of candidates) {
    if (await fodId.verify(key.publicKey)) {
      return { valid: true, reason: SignatureReason.VERIFIED };
    }
  }
  return { valid: false, reason: SignatureReason.SIGNATURE };
}

// Whether the deprecated variable name has been reported in this process.
let oldEndpointVariableReported = false;

// Whether the obsolete licenceKey option has been reported in this process.
let oldLicenseKeyOptionReported = false;

/**
 * The API base the _51DEGREES_CLOUD_ENDPOINT environment variable names,
 * where the runtime has environment variables. A browser has none. When
 * that variable is unset or empty, FOD_CLOUD_API_URL is read, the
 * deprecated name of the same variable, and the first read that finds a
 * value there raises a Node DeprecationWarning.
 *
 * @returns {string | undefined} the API base, or undefined where there is
 * no variable to read
 */
function environmentEndpoint () {
  if (typeof process === 'undefined' || !process.env) {
    return undefined;
  }
  if (process.env._51DEGREES_CLOUD_ENDPOINT) {
    return process.env._51DEGREES_CLOUD_ENDPOINT;
  }
  const oldEndpoint = process.env.FOD_CLOUD_API_URL;
  if (oldEndpoint && oldEndpointVariableReported === false) {
    oldEndpointVariableReported = true;
    if (typeof process.emitWarning === 'function') {
      process.emitWarning(OLD_ENDPOINT_VARIABLE_MESSAGE, 'DeprecationWarning');
    }
  }
  return oldEndpoint || undefined;
}

/**
 * The headers a request carries. On Node the package names itself in
 * `User-Agent` so the cloud can tell which package called. A browser sends
 * its own `User-Agent`, and one set by a page can make the browser ask the
 * cloud's permission with a preflight request first, so the header is left
 * out there and every request a page makes is a simple one.
 *
 * @param {object} [headers] the headers the request needs besides
 * @returns {object} the headers to send
 */
function requestHeaders (headers) {
  return Object.assign(
    isNode() ? { 'User-Agent': USER_AGENT } : {}, headers);
}

/**
 * Whether the runtime is Node, which has environment variables and lets
 * a request name its sender.
 *
 * @returns {boolean} true on Node
 */
function isNode () {
  return typeof process !== 'undefined' && !!process.versions &&
    typeof process.versions.node === 'string';
}

/**
 * Throws where the answer is a redirect, which the client does not follow.
 * Every request is made with `redirect: 'manual'`, so on Node a redirect
 * arrives as its 3xx status, and in a browser as a response of type
 * `opaqueredirect` with status 0. The message names the endpoint without
 * the resource key, the query or the body, and the status.
 *
 * @param {string} endpoint the endpoint called, without any key
 * @param {{status: number, type?: string}} response the answer
 */
function refuseRedirect (endpoint, response) {
  const opaque = response.type === 'opaqueredirect' || response.status === 0;
  if (!opaque && (response.status < 300 || response.status > 399)) {
    return;
  }
  const status = opaque ? 0 : response.status;
  throw new DidClientError(
    `${endpoint} answered with a redirect (HTTP ${status}` +
    `${opaque ? ', opaqueredirect' : ''}), which is not followed.`,
    status);
}

/** What a value the client never shows reads as in an error. */
const HIDDEN = '(hidden)';

/**
 * The text with each of the values left out whole. Used for every message
 * and body the client puts into an error, so no licence key, sealed result
 * or transaction reaches one, as the specification asks:
 * https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#what-a-package-never-exposes
 *
 * A JSON body can hold a value escaped, so a body that changes once decoded
 * is written again from the decoded form. A value is also found in its URL
 * encoded forms, and in any letter case.
 *
 * @param {string} text the text
 * @param {Array<string|null>} values the values the call sent, null where
 * one was not sent
 * @returns {string} the text with the values left out
 */
function hideValues (text, values) {
  const forms = new Set();
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) {
      forms.add(value);
      forms.add(encodeURIComponent(value));
      forms.add(new URLSearchParams({ v: value }).toString().slice(2));
    }
  }
  if (typeof text !== 'string' || forms.size === 0) {
    return text;
  }
  const hidden = [...forms];
  let result = text;
  const parsed = tryParseJson(result);
  if (parsed !== null && typeof parsed === 'object') {
    const cleaned = hideInJson(parsed, hidden);
    if (JSON.stringify(cleaned) !== JSON.stringify(parsed)) {
      result = JSON.stringify(cleaned);
    }
  } else if (typeof parsed === 'string') {
    const cleaned = hideInJson(parsed, hidden);
    if (cleaned !== parsed) {
      result = JSON.stringify(cleaned);
    }
  }
  return replaceForms(result, hidden, HIDDEN);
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
 * What to hide for a License Key setting, being the setting whole and, where
 * it joins several keys with a comma or a pipe, each of them, because an
 * answer can repeat just one.
 *
 * @param {string|null} setting the setting, or null where there is none
 * @returns {string[]} the values to hide
 */
function licenseKeysOf (setting) {
  return setting === null
    ? []
    : [setting].concat(setting.split(/[,|]/).map((key) => key.trim()));
}

/**
 * Decoded JSON with each value left out of every string in it, names
 * included.
 *
 * @param {*} parsed the decoded JSON
 * @param {string[]} hidden the forms to find
 * @returns {*} the decoded JSON with the values left out
 */
function hideInJson (parsed, hidden) {
  if (typeof parsed === 'string') {
    return replaceForms(parsed, hidden, HIDDEN);
  }
  if (Array.isArray(parsed)) {
    return parsed.map((item) => hideInJson(item, hidden));
  }
  if (parsed !== null && typeof parsed === 'object') {
    return Object.fromEntries(Object.entries(parsed).map(
      ([name, item]) => [hideInJson(name, hidden), hideInJson(item, hidden)]));
  }
  return parsed;
}

/**
 * Reads the `status` of a redeem answer. A word this package does not know
 * is `unreadable`. Where the cloud sent no `status`, it wrote the reason to
 * `context`, so the status is read from the context already read: a reason
 * is that reason, a verdict the check reached is `success`, and anything
 * else, `notcheckable` included, is `unreadable`.
 *
 * @param {*} word the value the cloud sent for `status`
 * @param {string} context the context already read, one of
 * {@link ContextResult}
 * @returns {string} one of {@link RedeemStatus}
 */
function readStatus (word, context) {
  if (word !== undefined && word !== null) {
    return KNOWN_STATUSES.has(word) ? word : RedeemStatus.UNREADABLE;
  }
  if (KNOWN_STATUSES.has(context)) {
    return context;
  }
  return VERDICT_CONTEXTS.has(context)
    ? RedeemStatus.SUCCESS
    : RedeemStatus.UNREADABLE;
}

/**
 * Reads a Human Confidence Value, ignoring case. A field that is present
 * with a word this package does not know reads as Absent, so an
 * unfamiliar word is never mistaken for an answer without the field.
 *
 * @param {*} word the value the cloud sent for `humanConfidence`
 * @returns {string | undefined} one of {@link HumanConfidence}, or
 * undefined where the cloud sent no `humanConfidence` or sent it as null
 */
function readHumanConfidence (word) {
  if (word === undefined || word === null) {
    return undefined;
  }
  return (typeof word === 'string' &&
    KNOWN_HUMAN_CONFIDENCE.get(word.toLowerCase())) ||
    HumanConfidence.ABSENT;
}

/**
 * The message given in place of a Human Confidence Value where one is
 * expected and the answer holds neither `humanConfidence` nor
 * `humanConfidenceNullReason`, as from a remote server that does not
 * return the Value.
 */
const HUMAN_CONFIDENCE_NOT_RETURNED = 'No value: the remote server ' +
  'returned no Human Confidence Value. Check that the cloud endpoint ' +
  'supports Human Confidence.';

/**
 * Reads the Human Confidence fields of a verify or redeem answer. Both
 * answers read them here, so they always read the same way.
 *
 * @param {object} body the answer body
 * @param {boolean} expected whether the answer is one that carries the
 * Value or the reason it is not present, being a valid signature or a
 * redeemed sealed result
 * @returns {{humanConfidence: (string | undefined),
 * humanConfidenceRaw: (string | undefined),
 * humanConfidenceNullReason: (string | undefined)}} the Value, the
 * `humanConfidence` word as sent where it is a string, and the reason the
 * Value is not present. Where the Value is expected and the answer holds
 * neither member, the reason is {@link HUMAN_CONFIDENCE_NOT_RETURNED}.
 * Otherwise each is undefined where the answer did not send it.
 */
function readHumanConfidenceFields (body, expected) {
  const humanConfidence = readHumanConfidence(body.humanConfidence);
  const reason = optionalString(body.humanConfidenceNullReason);
  return {
    humanConfidence,
    humanConfidenceRaw: typeof body.humanConfidence === 'string'
      ? body.humanConfidence
      : undefined,
    humanConfidenceNullReason: reason === undefined &&
      humanConfidence === undefined && expected
      ? HUMAN_CONFIDENCE_NOT_RETURNED
      : reason
  };
}

/**
 * Reads a value from a response body as a string, where it is one.
 *
 * @param {*} value a value from a response body
 * @returns {string | undefined} the value where it is a non-empty string
 */
function optionalString (value) {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Parses JSON without throwing.
 *
 * @param {string} text a response body
 * @returns {any} the parsed JSON, or null when the text is not JSON
 */
function tryParseJson (text) {
  try {
    return JSON.parse(text);
  } catch (error) {
    return null;
  }
}

/**
 * The Values a sealed Human Confidence result redeems to, and the sources
 * it carries, exactly as `hc/redeem` writes them.
 */
const HUMAN_CONFIDENCE_VALUES = [
  HumanConfidence.HIGH, HumanConfidence.MEDIUM, HumanConfidence.LOW
];
const HUMAN_CONFIDENCE_SOURCES = ['Passive', 'Active'];

/**
 * The License Key each {@link HumanConfidenceClient} was given, kept where
 * nothing that shows the client can reach it.
 */
const humanConfidenceLicenseKeys = new WeakMap();

/**
 * The typed answer to a redemption of a sealed Human Confidence result, as
 * the Human Confidence class library gives it. See
 * https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#the-human-confidence-class-library
 */
class HumanConfidenceRedeemResult {
  /**
   * Reads the answer. Build a result with
   * {@link HumanConfidenceRedeemResult.fromResponse}.
   *
   * @param {number} statusCode the HTTP status, 200 or 503
   * @param {string} raw the response body as received
   */
  constructor (statusCode, raw) {
    const parsed = tryParseJson(raw);
    const body = parsed !== null && typeof parsed === 'object' &&
      !Array.isArray(parsed)
      ? parsed
      : {};
    const word = typeof body.status === 'string' ? body.status : undefined;
    /** @type {number} the HTTP status the cloud answered with */
    this.statusCode = statusCode;
    /** @type {string} the response body exactly as received */
    this.raw = raw;
    /**
     * @type {string | undefined} the `status` exactly as the cloud sent it,
     * so a word this package does not know is still visible
     */
    this.statusRaw = word;
    let status;
    if (statusCode === 503) {
      status = RedeemStatus.UNCONFIRMED;
    } else if (KNOWN_STATUSES.has(word)) {
      status = word;
    } else {
      status = RedeemStatus.UNREADABLE;
    }
    // A success whose Value or source this package does not know is never
    // read as a pass.
    if (status === RedeemStatus.SUCCESS &&
      (!HUMAN_CONFIDENCE_VALUES.includes(body.humanConfidence) ||
        !HUMAN_CONFIDENCE_SOURCES.includes(body.humanConfidenceSource))) {
      status = RedeemStatus.UNREADABLE;
    }
    /**
     * @type {string} one of {@link RedeemStatus}. An HTTP 503 is always
     * `unconfirmed`. A 200 whose body is not a JSON object, holds no
     * `status`, holds a word this package does not know, or is a `success`
     * whose Value or source this package does not know, is `unreadable`.
     * Where it is not `success`, HumanConfidence is `Medium` and
     * HumanConfidenceSource has no value.
     */
    this.status = status;
    const success = status === RedeemStatus.SUCCESS;
    /**
     * @type {string} `High`, `Medium` or `Low`
     */
    this.humanConfidence = success
      ? body.humanConfidence
      : HumanConfidence.MEDIUM;
    /**
     * @type {string | undefined} `Passive` or `Active`
     */
    this.humanConfidenceSource = success
      ? body.humanConfidenceSource
      : undefined;
    const verifiedAt = typeof body.verifiedAt === 'string'
      ? new Date(body.verifiedAt)
      : null;
    /**
     * @type {Date | undefined} when the cloud made the check, where the
     * answer gives it
     */
    this.verifiedAt = verifiedAt && !isNaN(verifiedAt.getTime())
      ? verifiedAt
      : undefined;
    /**
     * @type {number | undefined} the seconds since the check, where the
     * answer gives them
     */
    this.secondsSinceVerified = Number.isFinite(body.secondsSinceVerified)
      ? body.secondsSinceVerified
      : undefined;
  }

  /**
   * Builds a result from an `hc/redeem` answer with the status 200 or 503.
   *
   * @param {number} statusCode the HTTP status
   * @param {string} raw the response body
   * @returns {HumanConfidenceRedeemResult} the typed result
   */
  static fromResponse (statusCode, raw) {
    return new HumanConfidenceRedeemResult(statusCode, raw);
  }
}

/**
 * Options for {@link HumanConfidenceClient}.
 *
 * @typedef {object} HumanConfidenceClientOptions
 * @property {string} [licenseKey] a License Key of the account the sealed
 * result was made for. Server side only, and sent only in the form body.
 * @property {string} [endpoint] the API base including the `/api/v4/`
 * segment. Defaults to the _51DEGREES_CLOUD_ENDPOINT environment variable
 * where the runtime has environment variables, then to the public cloud. A
 * value without a trailing slash gains one.
 * @property {FetchFunction} [fetch] the HTTP transport. Defaults to the
 * global `fetch`.
 */

/**
 * The Human Confidence class library. Redeems a sealed Human Confidence
 * result outside a Pipeline, as {@link DidClient#redeem} redeems a sealed
 * creator context result, with the same Redemption outcome, transport and
 * errors. A server that uses a Pipeline doesn't need it, as the Cloud
 * Request Engine in that Pipeline redeems in its own call. See
 * https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#the-human-confidence-class-library
 */
class HumanConfidenceClient {
  /**
   * Builds a client for one cloud endpoint.
   *
   * @param {HumanConfidenceClientOptions} [options] the License Key, and
   * optionally the endpoint and transport
   */
  constructor (options = {}) {
    const endpoint = options.endpoint || environmentEndpoint() ||
      DEFAULT_ENDPOINT;
    this._endpoint = endpoint.replace(/\/*$/, '/');
    humanConfidenceLicenseKeys.set(this,
      typeof options.licenseKey === 'string' && options.licenseKey.length > 0
        ? options.licenseKey
        : null);
    const fetchFunction = options.fetch || globalThis.fetch;
    if (typeof fetchFunction !== 'function') {
      throw new TypeError('No fetch function is available. Run on Node 18 ' +
        'or later or in a browser, or pass one as options.fetch.');
    }
    this._fetch = (url, init) => fetchFunction(url, init);
  }

  /** @returns {string} the API base the request is built on */
  get endpoint () {
    return this._endpoint;
  }

  /**
   * Redeems a sealed result with one POST to `hc/redeem`, with the sealed
   * result, the transaction and the License Key in the form body and
   * nothing in the URL. It never repeats the request, as a sealed result
   * redeems once, and never follows a redirect. A 200 and a 503 give a
   * result, a 503 being `unconfirmed` whatever its body holds. The sealed
   * result, the transaction and the License Key read as `(hidden)` in the
   * message and body of each error.
   *
   * @param {string} sealedResult the sealed result exactly as the page
   * received it
   * @param {string} [transaction] the transaction the page was given, or
   * none, which sends it empty
   * @returns {Promise<HumanConfidenceRedeemResult>} the typed outcome
   * @throws {DidClientError} for any other status, a redirect included, or
   * where the request does not complete
   */
  async redeem (sealedResult, transaction) {
    const sealed = typeof sealedResult === 'string' ? sealedResult : '';
    const bound = typeof transaction === 'string' ? transaction : '';
    const license = humanConfidenceLicenseKeys.get(this);
    const form = new URLSearchParams();
    form.set('sealedResult', sealed);
    form.set('transaction', bound);
    if (license !== null) {
      form.set('license', license);
    }
    const url = this._endpoint + 'hc/redeem';
    const hidden = [...licenseKeysOf(license), sealed, bound];
    let response;
    try {
      response = await this._fetch(url, {
        method: 'POST',
        headers: requestHeaders({
          'Content-Type': 'application/x-www-form-urlencoded'
        }),
        body: form.toString(),
        redirect: 'manual'
      });
    } catch (error) {
      const reason = error && error.cause && error.cause.message
        ? error.cause.message
        : error && error.message ? error.message : String(error);
      throw new DidClientError(hideValues(
        `${url} could not be reached: ${reason}`, hidden));
    }
    refuseRedirect(url, response);
    const body = await response.text();
    if (response.status === 200 || response.status === 503) {
      return HumanConfidenceRedeemResult.fromResponse(response.status, body);
    }
    const shown = hideValues(body, hidden);
    throw new DidClientError(
      `${url} answered HTTP ${response.status}: ${shown}`,
      response.status, shown);
  }
}

module.exports = {
  DidClient,
  HumanConfidenceClient,
  HumanConfidenceRedeemResult,
  RedeemResult,
  RedeemStatus,
  HumanConfidence,
  ContextResult,
  SignatureResult,
  FactorResult,
  Factor,
  SignatureReason,
  DidClientError,
  DidArgumentError,
  DidNotSupportedError,
  DEFAULT_ENDPOINT
};
