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

// The string values of the status and reason the element reports, which match
// the .NET reference so a request reads the same in every language.
module.exports = {
  // The element data key, and the device data it shares.
  ELEMENT_DATA_KEY: 'agent-signature',
  DEVICE_DATA_KEY: 'device',
  DEVICE_IS_CRAWLER: 'IsCrawler',

  // The property names, which match the other language packages.
  PROPERTY_STATUS: 'agentsignature',
  PROPERTY_REASON: 'agentsignaturereason',
  PROPERTY_AGENT: 'agentsignatureagent',
  PROPERTY_KEY_ID: 'agentsignaturekeyid',
  PROPERTY_ALGORITHM: 'agentsignaturealgorithm',
  PROPERTY_CREATED: 'agentsignaturecreated',
  PROPERTY_EXPIRES: 'agentsignatureexpires',
  PROPERTY_NONCE: 'agentsignaturenonce',
  PROPERTY_PURPOSE: 'agentsignaturepurpose',
  PROPERTY_NAME: 'agentsignaturename',
  PROPERTY_PRODUCT_TOKEN: 'agentsignatureproducttoken',
  PROPERTY_CARD_URL: 'agentsignaturecardurl',

  // The status a request's signature reports.
  STATUS_ABSENT: 'Absent',
  STATUS_INVALID: 'Invalid',
  STATUS_UNVERIFIED: 'Unverified',
  STATUS_TIMEOUT: 'Timeout',
  STATUS_VERIFIED: 'Verified',

  // Why the status is what it is.
  REASON_NO_SIGNATURE: 'NoSignature',
  REASON_FORWARDED_NOT_TRUSTED: 'ForwardedNotTrusted',
  REASON_MALFORMED: 'Malformed',
  REASON_TAG_MISMATCH: 'TagMismatch',
  REASON_MISSING_PARAMETER: 'MissingParameter',
  REASON_EXPIRED: 'Expired',
  REASON_NOT_YET_VALID: 'NotYetValid',
  REASON_NO_AGENT: 'NoAgent',
  REASON_INLINE_DIRECTORY: 'InlineDirectory',
  REASON_UNBOUND_SIGNATURE: 'UnboundSignature',
  REASON_COMPONENT_UNAVAILABLE: 'ComponentUnavailable',
  REASON_DIRECTORY_PENDING: 'DirectoryPending',
  REASON_DIRECTORY_UNAVAILABLE: 'DirectoryUnavailable',
  REASON_UNKNOWN_KEY: 'UnknownKey',
  REASON_KEY_EXPIRED: 'KeyExpired',
  REASON_UNSUPPORTED_ALGORITHM: 'UnsupportedAlgorithm',
  REASON_SIGNATURE_MISMATCH: 'SignatureMismatch',
  REASON_BASE_TOO_LARGE: 'BaseTooLarge',
  REASON_VERIFIED: 'Verified',

  // The most of a signature base the element builds and checks, in bytes. A
  // base larger than this is not checked, so the signature is Unverified.
  MAX_SIGNATURE_BASE_BYTES: 64 * 1024,

  // The tag a Web Bot Auth request signature carries, and the covered
  // component that names the agent.
  TAG_WEB_BOT_AUTH: 'web-bot-auth',
  // The tag the signature over a key directory response carries.
  TAG_DIRECTORY: 'http-message-signatures-directory',
  COMPONENT_SIGNATURE_AGENT: 'signature-agent',

  // The number of signatures carrying the Web Bot Auth tag one request checks.
  // The protocol draft's reverse proxy case sends two, so three leaves room
  // for a longer chain while holding the worst case to a few wait budgets.
  MAXIMUM_SIGNATURES_CHECKED: 3,

  // The most key ids a shared secret warning is written for. Any after them are
  // logged at debug level, until the key ids warned of are forgotten.
  MAXIMUM_LOGGED_KEYS: 1000,

  // The most key directory and agent card addresses a warning is written for
  // when they cannot be read, an address counting once for each kind of document
  // fetched from it. The agent cards registries list have as many again. Any
  // after them are logged at debug level, until the addresses warned of are
  // forgotten.
  MAXIMUM_LOGGED_ADDRESSES: 1000,

  // How long a registry and each agent card it lists are kept for, in minutes,
  // each from the end of its own fetch.
  REGISTRY_LIFETIME_MINUTES: 60,

  // How long the client has to end the fetch of a registry or a card after its
  // time limit, in milliseconds, before it counts as still running.
  FETCH_END_MS: 1000,

  // How long what was warned of is remembered, in minutes from the first of it.
  WARNINGS_RESET_MINUTES: 60,

  // The most characters of a text from a request or a response a log line has.
  MAXIMUM_LOGGED_CHARACTERS: 200,

  // The range the created and expires times must fall in, being the seconds a
  // four-digit year allows.
  EARLIEST_UNIX_SECONDS: -62135596800,
  LATEST_UNIX_SECONDS: 253402300799,

  // The messages a property with no value carries, which say why it has none
  // and match the other language packages.
  NO_VALUE_DETAIL_ABSENT: 'No signature headers were present in the request',
  NO_VALUE_DETAIL_NOT_SENT: 'The signature did not carry this information',
  NO_VALUE_DETAIL_MALFORMED: 'The signature headers could not be read',
  NO_VALUE_DETAIL_WRONG_TAG: 'No signature in the request was made for automated agent traffic',
  NO_VALUE_DETAIL_NO_AGENT: 'The signature named no agent, so there was nowhere to fetch a key from',
  NO_VALUE_DETAIL_UNBOUND: 'The signature covered nothing that ties it to this request, so it was not checked.',
  NO_VALUE_DETAIL_INLINE_DIRECTORY: 'The agent sent its key with the request rather than publishing it, which this element does not accept.',
  NO_VALUE_DETAIL_PASSED_ON: 'The signature was not in the request headers, so this element did not check it.',
  NO_VALUE_PURPOSE_NOT_READ: 'The signature was not verified so the directory was not read',
  NO_VALUE_PURPOSE_NOT_STATED: 'The agent does not say what its keys are for',
  NO_VALUE_NO_CARD: 'No agent card available',

  // The log messages, which match the other language packages. The numbered
  // placeholders are filled in when the message is logged.
  MESSAGE_REACHABILITY_GOOD: "Agent signature verification reached the key directory at '{0}' at start up, so this deployment can fetch the keys agents publish.",
  MESSAGE_REACHABILITY_BAD: "Agent signature verification could NOT reach the key directory at '{0}' at start up because {1}. Unless outbound HTTPS is opened for this deployment, every signed request will report the Unverified status with the DirectoryUnavailable reason, because no agent's keys can be fetched. Signature checking is effectively switched off until this is fixed.",
  MESSAGE_REGISTRY_IGNORED: "The agent card registry at '{0}' is ignored. The element reads a registry only at an HTTPS address that carries no user information and is globally reachable. The signature status is unaffected.",
  MESSAGE_DIRECTORY_FETCH_FAILED: "The key directory at '{0}' could not be read because {1}. The request reports the Unverified status, which is not evidence against the agent.",
  MESSAGE_CARD_FETCH_FAILED: "The agent card at '{0}' could not be read because {1}. The signature status is unaffected.",
  MESSAGE_MILLISECOND_KEY_TIMES: "The key directory at '{0}' carried key times in milliseconds where the standard uses seconds, so the times were divided by 1,000.",
  MESSAGE_SHARED_SECRET: "A request was signed with the shared secret algorithm '{0}' using key id '{1}'. The Web Bot Auth protocol forbids shared secrets, so the signature was not verified. This points at a misconfigured agent and is worth an operator's attention.",
  MESSAGE_REGISTRY_CARDS_UNREAD: "{0} of the {1} agent cards in the registry at '{2}' could not be read.",
  MESSAGE_REGISTRY_READ_ENDED: "The read of the registry at '{0}' ended early because {1}.",
  MESSAGE_CARD_IGNORED: "The agent card at '{0}' is ignored, because the agent card at '{1}' names the same keys and was read first.",
  MESSAGE_REGISTRY_FETCH_FAILED: "The agent card registry at '{0}' could not be read because {1}. The signature status is unaffected.",
  MESSAGE_DEVICE_AFTER: "The agent signature element sets IsCrawler in Device Detection's data, so it has to come after Device Detection and outside any parallel group. In this Pipeline Device Detection comes after it, so a signed request keeps the IsCrawler value Device Detection gives it.",
  MESSAGE_IN_PARALLEL_GROUP: "The agent signature element sets IsCrawler in Device Detection's data, so it has to come after Device Detection and outside any parallel group. In this Pipeline it is in a parallel group, so a signed request keeps the IsCrawler value Device Detection gives it.",
  MESSAGE_SET_VALUE_NOT_READ: "The agent signature element set IsCrawler in Device Detection's data, but reading the property does not give the value set. Every fiftyone.pipeline and fiftyone.devicedetection package has to come from the same release. The signature status is unaffected.",

  // The errors a setting that cannot be used is refused with.
  ERROR_PERIOD: "The agent signature setting '{0}' is '{1}'. A period must be a number of milliseconds that is not negative and is not longer than {2}, which is a year.",
  ERROR_SIZE: "The agent signature setting '{0}' is '{1}'. A size must be a number that is at least 1.",
  ERROR_SCHEME: "The agent signature setting '{0}' is '{1}'. A scheme must be http or https, in lower case.",
  ERROR_CORE_VERSION: 'The agent signature element needs the fiftyone.pipeline.core package of the same release, or a fixed scheme without trusted forwarded evidence.',

  // The longest any period may be set to, being 365 days, and the longest a
  // Node timer can run for, both in milliseconds.
  MAXIMUM_PERIOD_MS: 365 * 24 * 60 * 60 * 1000,
  MAXIMUM_TIMER_MS: 2 ** 31 - 1,

  // The default periods, in milliseconds, and sizes.
  DEFAULT_CACHE_SIZE: 1000,
  DEFAULT_CACHE_LIFETIME: 24 * 60 * 60 * 1000,
  DEFAULT_NEGATIVE_CACHE_LIFETIME: 5 * 60 * 1000,
  DEFAULT_WAIT_BUDGET: 350,
  DEFAULT_FETCH_TIMEOUT: 5000,
  DEFAULT_CLOCK_SKEW: 60 * 1000,
  DEFAULT_MAX_LIFETIME: 0,
  DEFAULT_MAX_RESPONSE_BYTES: 256 * 1024
};
