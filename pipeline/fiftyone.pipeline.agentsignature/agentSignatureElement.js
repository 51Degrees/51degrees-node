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

const {
  FlowElement,
  ElementDataDictionary,
  BasicListEvidenceKeyFilter,
  AspectPropertyValue
} = require('fiftyone.pipeline.core');

const { tryParseDictionary, tryParseItem } = require('./structuredFieldParser');
const { tryBuildCandidates } = require('./signatureInput');

// The element's own data key, and the properties it writes under it. The names
// match the other language packages so the result is the same everywhere.
const ELEMENT_DATA_KEY = 'agent-signature';
const PROPERTY_STATUS = 'agentsignature';
const PROPERTY_REASON = 'agentsignaturereason';
const PROPERTY_AGENT = 'agentsignatureagent';
const PROPERTY_KEY_ID = 'agentsignaturekeyid';
const PROPERTY_ALGORITHM = 'agentsignaturealgorithm';
const PROPERTY_CREATED = 'agentsignaturecreated';
const PROPERTY_EXPIRES = 'agentsignatureexpires';
const PROPERTY_NONCE = 'agentsignaturenonce';

// The device data this element shares, so it can mark a signed request as a
// crawler through FlowData.setValue.
const DEVICE_DATA_KEY = 'device';
const DEVICE_IS_CRAWLER = 'IsCrawler';

// The tag Web Bot Auth requires on a signature it owns, per
// draft-ietf-webbotauth-httpsig-protocol-01 section 5.2.
const TAG_WEB_BOT_AUTH = 'web-bot-auth';

// The status a request's signature reports. The crypto verification is a later
// change: until then a present Web Bot Auth signature is Unverified.
const STATUS_ABSENT = 'Absent';
const STATUS_INVALID = 'Invalid';
const STATUS_UNVERIFIED = 'Unverified';

// Why the status is what it is.
const REASON_NO_SIGNATURE = 'NoSignature';
const REASON_MALFORMED = 'Malformed';
const REASON_TAG_MISMATCH = 'TagMismatch';

// The evidence this element reads: the two signature headers and the agent
// header, and their trusted query forms, which carry the same values when the
// evidence was forwarded by a service Edge trusts.
const EVIDENCE_KEYS = [
  'header.signature',
  'header.signature-input',
  'header.signature-agent',
  'query.signature',
  'query.signature-input',
  'query.signature-agent'
];

// A property value that holds `value`, or holds nothing when `value` is null or
// undefined so a reader gets the no-value message rather than a false reading.
function property (value) {
  if (value === null || value === undefined) {
    return new AspectPropertyValue('The signature carried no such value.');
  }
  return new AspectPropertyValue(null, value);
}

// The Signature-Agent header is a single quoted string. Read it where it parses,
// and leave the agent with no value where it does not: an unreadable agent
// header never changes whether the request counts as signed.
function readAgent (text) {
  if (text === undefined) {
    return property(null);
  }
  const parsed = tryParseItem(text);
  if (!parsed.found || typeof parsed.value.value !== 'string') {
    return property(null);
  }
  return property(parsed.value.value);
}

/**
 * The agent signature element. It runs after the device detection engine, reads
 * the Web Bot Auth headers, and where the request carries a signature tagged
 * web-bot-auth it sets `device.IsCrawler` true through the data it shares with
 * the device element. It writes no device data, and adds no error, where the
 * pipeline has no device element.
 */
class AgentSignatureElement extends FlowElement {
  constructor () {
    super(...arguments);
    this.dataKey = ELEMENT_DATA_KEY;
    this.sharedDataKeys = [DEVICE_DATA_KEY];
    this.evidenceKeyFilter = new BasicListEvidenceKeyFilter(EVIDENCE_KEYS);
    this.properties = {
      [PROPERTY_STATUS]: {
        type: 'string',
        description: 'Whether the request carried a verifiable Web Bot Auth signature.'
      },
      [PROPERTY_REASON]: {
        type: 'string',
        description: 'Why the signature has the status it has.'
      },
      [PROPERTY_AGENT]: {
        type: 'string',
        description: 'The agent the Signature-Agent header named.'
      },
      [PROPERTY_KEY_ID]: {
        type: 'string',
        description: 'The key id the signature named.'
      },
      [PROPERTY_ALGORITHM]: {
        type: 'string',
        description: 'The algorithm the signature named.'
      },
      [PROPERTY_CREATED]: {
        type: 'int',
        description: 'When the signature was created, in seconds since the Unix epoch.'
      },
      [PROPERTY_EXPIRES]: {
        type: 'int',
        description: 'When the signature expires, in seconds since the Unix epoch.'
      },
      [PROPERTY_NONCE]: {
        type: 'string',
        description: 'The nonce the signature named.'
      }
    };
  }

  processInternal (flowData) {
    // Read the headers first, and fall back to the trusted query forms only
    // where neither header was sent, so forwarded evidence stands in for a
    // header a trusted service moved into the query.
    const headerSignature = flowData.evidence.get('header.signature');
    const headerInput = flowData.evidence.get('header.signature-input');
    const fromHeaders = headerSignature !== undefined || headerInput !== undefined;
    const source = fromHeaders
      ? {
          signature: 'header.signature',
          input: 'header.signature-input',
          agent: 'header.signature-agent'
        }
      : {
          signature: 'query.signature',
          input: 'query.signature-input',
          agent: 'query.signature-agent'
        };

    const signatureText = flowData.evidence.get(source.signature);
    const inputText = flowData.evidence.get(source.input);

    const contents = {};
    let status = STATUS_ABSENT;
    let reason = REASON_NO_SIGNATURE;
    let webBotAuth = false;

    if (signatureText !== undefined || inputText !== undefined) {
      // A request carries a signature once either header is present. Both must
      // read as a dictionary, and pair into at least one candidate, or the
      // signature is malformed.
      const inputParsed = inputText !== undefined
        ? tryParseDictionary(inputText)
        : { found: false };
      const signatureParsed = signatureText !== undefined
        ? tryParseDictionary(signatureText)
        : { found: false };

      if (!inputParsed.found || !signatureParsed.found) {
        status = STATUS_INVALID;
        reason = REASON_MALFORMED;
      } else {
        const built = tryBuildCandidates(inputParsed.value, signatureParsed.value);
        if (!built.found || built.value.length === 0) {
          status = STATUS_INVALID;
          reason = REASON_MALFORMED;
        } else {
          const tagged = built.value.find(
            (candidate) => candidate.tag === TAG_WEB_BOT_AUTH);
          if (tagged === undefined) {
            // The request is signed, but no signature claims to be a Web Bot
            // Auth signature, so it is not one.
            status = STATUS_INVALID;
            reason = REASON_TAG_MISMATCH;
          } else {
            // The request carries a Web Bot Auth signature. The crypto
            // verification is a later change, so the status is Unverified until
            // then; IsCrawler is set whatever the verification outcome will be.
            webBotAuth = true;
            status = STATUS_UNVERIFIED;
            reason = null;
            contents[PROPERTY_KEY_ID] = property(tagged.keyId);
            contents[PROPERTY_ALGORITHM] = property(tagged.algorithm);
            contents[PROPERTY_CREATED] = property(tagged.created);
            contents[PROPERTY_EXPIRES] = property(tagged.expires);
            contents[PROPERTY_NONCE] = property(tagged.nonce);
            contents[PROPERTY_AGENT] = readAgent(flowData.evidence.get(source.agent));
          }
        }
      }
    }

    contents[PROPERTY_STATUS] = property(status);
    contents[PROPERTY_REASON] = property(reason);

    flowData.setElementData(new ElementDataDictionary({
      flowElement: this,
      contents
    }));

    if (webBotAuth) {
      // Where no device element added data, this is a no-op and no error, so a
      // pipeline without device detection still runs the element.
      flowData.setValue(DEVICE_DATA_KEY, DEVICE_IS_CRAWLER, true);
    }
  }
}

module.exports = {
  AgentSignatureElement
};
