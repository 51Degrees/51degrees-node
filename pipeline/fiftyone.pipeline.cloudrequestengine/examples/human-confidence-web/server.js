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

/**
 * Human Confidence demo server. Node's built-in http server. Run:
 *   node server.js    then open http://localhost:5151/
 *
 * Human Confidence says how likely it is that a person is looking at the
 * page. This server only reads two Properties, HumanConfidence and
 * HumanConfidenceSource, from the derived Element Data of a Pipeline whose
 * Cloud Request Engine has the License Key and requests both. It never
 * redeems a sealed result itself, and never calls the cloud any other way.
 *
 * 1. Passive. This server processes the visitor's request headers and IP
 *    address through its Pipeline. The call carries the License Key and
 *    requests HumanConfidence, so it comes through a server and its answer
 *    is never sealed. Where the cloud gives no level, the server shows why.
 *    With no License Key the server skips this step, as a call with the
 *    Resource Key alone gets a sealed result, which only a redemption can
 *    read.
 * 2. In the page. The page loads the 51Degrees client script, which runs
 *    the browser tests and sends the answers to the cloud. When the script
 *    completes, HumanConfidence holds a sealed result the browser can't
 *    read or change, whether HumanConfidenceSource is Active or Passive.
 * 3. Read on the server. The page always sends the sealed result to this
 *    server as the humanconfidence parameter, with its page id as
 *    humanconfidencepage, and never looks at HumanConfidenceSource to
 *    decide. The Pipeline's Cloud Request Engine redeems it with the
 *    License Key and the transaction it kept for the page, and the server
 *    reads the two Properties. A sealed result that is empty, comes with no
 *    page id or is not redeemed counts as Medium. The License Key stays on
 *    this server.
 * 4. Act on the server. The server decides what it would do for the level:
 *    serve the page for High, send Medium to a challenge, and send Low to a
 *    page about licensing the data. It writes what it read and the decision
 *    to its log, and answers the page with no body. The page never holds
 *    High, Medium, or Low, so no level in the browser can be changed for the
 *    server to act on. Make any decision, and send any value to analytics,
 *    from the server.
 *
 * Human Confidence uses only the HTTP/2 settings, JA4 and IP address the
 * server measured itself. This server runs over plain HTTP/1.1, so it gives
 * the IP address of the connection and has no HTTP/2 settings or JA4 to give.
 *
 * The page code a consumer writes, once the client script completes:
 *   var body = new URLSearchParams();
 *   body.set('humanconfidence', data.derived.humanconfidence || '');
 *   body.set('humanconfidencepage', PAGE);
 *   fetch('humanconfidence', { method: 'POST', body: body });
 *
 * Environment variables:
 *   _51DEGREES_RESOURCE_KEY    the Resource Key, required
 *   _51DEGREES_LICENSE_KEY     a License Key of the same account, required
 *                              to redeem
 *   _51DEGREES_CLOUD_ENDPOINT  the API base including the /api/v4/
 *                              segment, defaults to
 *                              https://cloud.51degrees.com/api/v4/
 *   _51DEGREES_EXAMPLE_HTTP_PORTS
 *                              the port to listen on, defaults to 5151
 *
 * A Flow Data must not be used by two threads at once, so this example
 * creates one for each request. Code that shares a Flow Data between tasks
 * is responsible for any locking.
 */

const { createHash } = require('crypto');
const { createServer } = require('http');
const { readFileSync } = require('fs');
const { join, resolve } = require('path');
const { PipelineBuilder } = require(
  resolve(__dirname, '../../../fiftyone.pipeline.core'));
// const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { CloudRequestEngine, DerivedCloudEngine } = require(
  resolve(__dirname, '../..'));
// const { CloudRequestEngine, DerivedCloudEngine } =
//   require('fiftyone.pipeline.cloudrequestengine');

// Read per request, so an edit to the page shows on the next load.
const readPage = () => readFileSync(join(__dirname, 'page.html'), 'utf8');
const readCss = () => readFileSync(join(__dirname, 'examples-main.min.css'));

// The most the page may send.
const MAX_FORM_LENGTH = 100000;

// The two Properties the demo reads.
const PROPERTIES = ['derived.HumanConfidence', 'derived.HumanConfidenceSource'];

// Where to go next, printed when the demo ends with no Resource Key. The
// page holds the same links when the server runs.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tBots and humans: https://51degrees.com/bots-and-humans?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-web-server.js&utm_term=find-out-more-bots-and-humans',
  '\tThe cloud service: https://51degrees.com/documentation/_services__cloud__index.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-web-server.js&utm_term=find-out-more-cloud',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-web-server.js&utm_term=find-out-more-contact'
].join('\n');

// What is read when the Properties can't be read. The details go
// to this server's log instead, because an error's text can name a
// credential, and no page may receive any part of the License Key.
const READ_FAILED = 'The Properties could not be read. See the log on the server.';

// The request headers the cloud lists that only the server may supply, as
// it measures or sets them itself.
const SERVER_ONLY_HEADERS = [
  'header.ja4', 'header.h2', 'header.client-ip', 'header.protocol',
  'header.signature', 'header.signature-input', 'header.signature-agent',
  'header.id.usage', 'header.id.email', 'header.id.salt'
];

// What the server does for each level, decided before the page is answered.
const ACTIONS = {
  High: 'serve the page',
  Medium: 'send to a challenge',
  Low: 'send to a page about licensing the data'
};

// The level for any sealed result that is not redeemed.
const NOT_REDEEMED = 'Medium';

// Why there is no source where the page sent no sealed result or no page id.
const NOTHING_TO_REDEEM = 'No value: the page sent no sealed result or no ' +
  'page id, so nothing was redeemed.';

// Why there is no source for a sealed result whose hash this server holds.
const ALREADY_SENT = 'No value: this sealed result was not redeemed.';

// How long the hash of a sealed result sent to the cloud is kept, and how
// many are kept at most.
const SENT_LIFETIME_MS = 10 * 60 * 1000;
const SENT_LIMIT = 10000;

// Starts the line this server writes to its log with what it read.
const LOG_PREFIX = 'Read on the server: ';

// The HumanConfidence levels. Any other text is a sealed result, which only
// a redemption can read, so it is never shown as a level.
const LEVELS = ['High', 'Medium', 'Low'];

// Why HumanConfidence has no value where the cloud gave a sealed result that
// nothing redeemed.
const SEALED_NOT_A_LEVEL = 'No value: the cloud gave a sealed result, ' +
  'which only a redemption can read.';

// Why the passive step has no value where there is no License Key. A call
// with the Resource Key alone gets a sealed result, so the server makes no
// call for this step.
const PASSIVE_NEEDS_LICENSE = 'No value: the server reads a passive level ' +
  'only with a License Key, as a call with the Resource Key alone gets a ' +
  'sealed result. Set _51DEGREES_LICENSE_KEY.';

/**
 * The text of an error, whatever was thrown. A Pipeline that fails gives
 * an AggregateError, whose errors say what went wrong.
 *
 * @param {any} error whatever was thrown
 * @returns {string} the message
 */
function messageOf (error) {
  if (error && Array.isArray(error.errors) && error.errors.length > 0) {
    return error.errors.map(messageOf).join(' ');
  }
  if (error && error.message) {
    return error.message;
  }
  return String(error);
}

/**
 * Logs an error on this server, with the License Key left out, and gives
 * what is read in its place.
 *
 * @param {any} error whatever was thrown
 * @param {string} license the License Key, or an empty string
 * @returns {{error: string}} the answer for the page
 */
function failed (error, license) {
  const text = messageOf(error);
  console.error('Human Confidence demo: ' +
    (license ? text.split(license).join('[hidden]') : text));
  return { error: READ_FAILED };
}

/**
 * Writes a JSON body with the given status.
 *
 * @param {import('http').ServerResponse} response the response to write
 * @param {number} status the HTTP status
 * @param {object} body the JSON body
 */
function sendJson (response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

/**
 * Writes what a route read to this server's log, and answers the page
 * with no body. What is read stays on the server, where a deployment acts
 * on it, as a page that held the level could be made to act on any level.
 *
 * @param {import('http').ServerResponse} response the response to write
 * @param {function(string): void} log writes a line to the log
 * @param {string} step the route
 * @param {object} read what the route read
 */
function readOnServer (response, log, step, read) {
  log(LOG_PREFIX + JSON.stringify(Object.assign({ step }, read)));
  response.writeHead(204);
  response.end();
}

/**
 * A Property of the derived Element Data, as its value and the reason it
 * has none, one of them null. A Property the answer left out throws when
 * read, and its message is the reason.
 *
 * @param {object} derived the derived Element Data
 * @param {string} name the Property's name
 * @param {string} license the License Key, left out of any reason
 * @returns {{value: (string|null), reason: (string|null)}} the value, or
 * the reason there is none
 */
function propertyOf (derived, name, license) {
  let reason;
  try {
    const property = derived[name];
    if (property && property.hasValue) {
      return { value: property.value, reason: null };
    }
    reason = (property && property.noValueMessage) || null;
  } catch (error) {
    reason = messageOf(error);
  }
  return {
    value: null,
    reason: license && reason ? reason.split(license).join('[hidden]') : reason
  };
}

/**
 * What is read for the two Properties.
 *
 * @param {{value: (string|null), reason: (string|null)}} source
 * HumanConfidenceSource
 * @param {{value: (string|null), reason: (string|null)}} level
 * HumanConfidence
 * @returns {object} the answer for the page
 */
function answerOf (source, level) {
  return {
    source: source.value,
    humanConfidence: level.value,
    humanConfidenceNullReason: level.reason,
    humanConfidenceSourceNullReason: source.reason
  };
}

/**
 * Decides what the server does for the level it read, and adds that to what
 * was read as action, for the log. No level gives no action, and an error
 * with no level stays as it is.
 *
 * @param {object} read what the route read
 * @returns {object} what the route read, with its action
 */
function act (read) {
  if (!read.error || read.humanConfidence) {
    read.action = ACTIONS[read.humanConfidence] || null;
  }
  return read;
}

/**
 * The hashes of the sealed results this server has sent to the cloud, each
 * kept for a limited time, and at most a limited number.
 */
class SentResults {
  constructor () {
    this.sent = new Map();
  }

  /**
   * Adds the hash of a sealed result to the ones kept.
   *
   * @param {string} sealed the sealed result
   * @returns {boolean} true where it was added, false where it was kept
   * already
   */
  add (sealed) {
    const now = Date.now();
    for (const [hash, expires] of this.sent) {
      if (expires > now && this.sent.size < SENT_LIMIT) {
        break;
      }
      this.sent.delete(hash);
    }
    const hash = createHash('sha256').update(sealed).digest('base64');
    if (this.sent.has(hash)) {
      return false;
    }
    this.sent.set(hash, now + SENT_LIFETIME_MS);
    return true;
  }
}

/**
 * Builds the routes. The License Key is held by the Pipeline here and only
 * here, so the browser never sees it.
 *
 * @param {object} settings the settings
 * @param {string} settings.resource the Resource Key
 * @param {string} settings.license a License Key of the same account, or
 * an empty string
 * @param {string} settings.api the API base, ending in one slash
 * @param {object} [settings.requestClient] the Cloud Request Engine's HTTP
 * client. Tests give one.
 * @param {function(string): void} [settings.log] writes a line to the
 * server's log, console.log unless given. Tests give one.
 * @returns {{page: Function, check: Function, passive: Function,
 * humanConfidence: Function}} the routes
 */
function demoRoutes ({
  resource, license, api, requestClient, log = (line) => console.log(line)
}) {
  const engine = new CloudRequestEngine({
    resourceKey: resource,
    licenseKey: license,
    requestedProperties: PROPERTIES,
    baseURL: api,
    requestClient
  });
  const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(engine)
    .add(new DerivedCloudEngine())
    .build();

  /**
   * Processes a Flow Data with the visitor's request headers the cloud
   * reads, the visitor's address and any more evidence, and reads the two
   * Properties.
   *
   * @param {import('http').IncomingMessage} request the visitor's request
   * @param {object} more more evidence
   * @returns {Promise<object>} the two Properties, or the error
   */
  const read = async (request, more) => {
    await engine.ready();
    const flowData = pipeline.createFlowData();
    // Only the headers the cloud reads are passed on, so headers such as
    // Authorization stay here. The visitor's JA4, HTTP/2 settings, and
    // address are values only this server can supply, so headers of those
    // names, which the visitor's browser can set to anything, are never
    // passed on. A server that measures the JA4 and HTTP/2 settings adds
    // them itself as server.ja4 and server.h2, as it adds server.client-ip
    // below.
    for (const [name, value] of Object.entries(request.headers)) {
      const key = 'header.' + name.toLowerCase();
      if (engine.evidenceKeyFilter.filterEvidenceKey(key) &&
        !SERVER_ONLY_HEADERS.includes(key)) {
        flowData.evidence.add(key, String(value));
      }
    }
    // Behind a load balancer or CDN, use the visitor's address it passes
    // on.
    const ip = request.socket && request.socket.remoteAddress;
    if (ip) {
      flowData.evidence.add('server.client-ip',
        ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, ''));
    }
    for (const [key, value] of Object.entries(more)) {
      flowData.evidence.add(key, value);
    }
    let failure;
    await flowData.process().catch((error) => { failure = error; });
    const derived = flowData.tryGet('derived');
    if (derived === undefined) {
      return failed(failure, license);
    }
    const level = propertyOf(derived, 'humanconfidence', license);
    if (level.value !== null && !LEVELS.includes(level.value)) {
      level.value = null;
      level.reason = SEALED_NOT_A_LEVEL;
    }
    return answerOf(propertyOf(derived, 'humanconfidencesource', license),
      level);
  };

  const sent = new SentResults();

  return {
    /**
     * A new page: the engine gives it a page id and the address of the
     * client script, which carries the transaction it keeps for the page.
     *
     * @returns {{page: string, script: string}} the page id and the script
     * address
     */
    page () {
      return engine.newHumanConfidencePage();
    },

    /**
     * Before the flow: this server tells the page whether the Resource Key
     * includes HumanConfidence, from the properties the engine found.
     *
     * @param {import('http').ServerResponse} response the response to
     * write
     */
    async check (response) {
      try {
        await engine.ready();
        const derived = engine.flowElementProperties.derived || {};
        sendJson(response, 200, {
          humanConfidence: Object.keys(derived).includes('humanconfidence')
        });
      } catch (error) {
        sendJson(response, 200, failed(error, license));
      }
    },

    /**
     * Passive: the Pipeline processes the visitor's request, with the
     * License Key, and this server reads the two Properties. With no
     * License Key it makes no call, as a call with the Resource Key alone
     * gets a sealed result.
     *
     * @param {import('http').IncomingMessage} request the visitor's
     * request
     * @param {import('http').ServerResponse} response the response to
     * write
     */
    async passive (request, response) {
      if (!license) {
        const none = { value: null, reason: PASSIVE_NEEDS_LICENSE };
        readOnServer(response, log, 'passive', act(answerOf(none, none)));
        return;
      }
      try {
        readOnServer(response, log, 'passive', act(await read(request, {})));
      } catch (error) {
        readOnServer(response, log, 'passive', failed(error, license));
      }
    },

    /**
     * Read on the server: the page sends the sealed result and its page
     * id, whatever the source, the Pipeline processes them as the Evidence
     * query.humanconfidence and query.humanconfidencepage, and this server
     * reads the two Properties. Any answer that is not a level counts as
     * Medium. An empty sealed result, a missing page id and a sealed result
     * whose hash this server holds are Medium with no call.
     *
     * @param {import('http').IncomingMessage} request the visitor's
     * request
     * @param {string} sealed the sealed result the page sent
     * @param {string} page the page id the page sent
     * @param {import('http').ServerResponse} response the response to
     * write
     */
    async humanConfidence (request, sealed, page, response) {
      const notRedeemed = (reason) => answerOf({ value: null, reason },
        { value: NOT_REDEEMED, reason: null });
      let answer;
      sealed = sealed.trim();
      if (sealed === '' || page === '') {
        answer = notRedeemed(NOTHING_TO_REDEEM);
      } else if (!sent.add(sealed)) {
        answer = notRedeemed(ALREADY_SENT);
      } else {
        try {
          answer = await read(request, {
            'query.humanconfidence': sealed,
            'query.humanconfidencepage': page
          });
        } catch (error) {
          answer = failed(error, license);
        }
        if (!LEVELS.includes(answer.humanConfidence)) {
          answer.humanConfidence = NOT_REDEEMED;
          if (answer.humanConfidenceNullReason) {
            answer.humanConfidenceNullReason = null;
          }
        }
      }
      readOnServer(response, log, 'humanconfidence', act(answer));
    }
  };
}

/**
 * The form a request posted.
 *
 * @param {import('http').IncomingMessage} request the request
 * @returns {Promise<URLSearchParams|null>} the form's fields, or null for
 * a form that is too long or could not be read
 */
function readForm (request) {
  return new Promise((resolve) => {
    let body = '';
    let tooLong = false;
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      // A form that is too long isn't kept.
      tooLong = tooLong || body.length + chunk.length > MAX_FORM_LENGTH;
      if (tooLong) {
        body = '';
        resolve(null);
      } else {
        body += chunk;
      }
    });
    request.on('end', () => resolve(new URLSearchParams(body)));
    request.on('error', () => resolve(null));
  });
}

/**
 * Reads the environment and starts the server.
 */
function main () {
  const resource = (process.env._51DEGREES_RESOURCE_KEY || '').trim();
  const license = (process.env._51DEGREES_LICENSE_KEY || '').trim();
  const endpoint = (process.env._51DEGREES_CLOUD_ENDPOINT || '').trim();
  const port = Number(process.env._51DEGREES_EXAMPLE_HTTP_PORTS || 5151);
  if (!resource) {
    // With no Resource Key the demo has nothing to serve, so it says how
    // to get one and ends.
    console.log('Set _51DEGREES_RESOURCE_KEY to the Resource Key of the ' +
      'page. Resource Keys are created at ' +
      'https://51degrees.com/configure?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-web-server.js&utm_term=resource-key-required');
    console.log(FIND_OUT_MORE);
    return;
  }
  if (!license) {
    console.log('No _51DEGREES_LICENSE_KEY set. The server skips the ' +
      'passive step, and the Cloud Request Engine needs a License Key to ' +
      'redeem a ' +
      'sealed result, so after the browser tests HumanConfidence will be ' +
      'Medium with no source. Contact us for a License Key at ' +
      'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-web-server.js&utm_term=license-key-required');
  }

  // The API base ends in exactly one slash, so every URL is the base plus
  // a relative path.
  const api = (endpoint || 'https://cloud.51degrees.com/api/v4/')
    .replace(/\/+$/, '') + '/';
  const routes = demoRoutes({ resource, license, api });

  // Answers one request.
  const answer = async (request, response) => {
    let url;
    try {
      url = new URL(request.url, `http://${request.headers.host}`);
    } catch (error) {
      response.writeHead(400);
      response.end();
      return;
    }
    if (url.pathname === '/') {
      const html = readPage();
      // The page must never come from a cache, as each load runs the
      // tests.
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      // Each load is a new page, with its own page id and transaction.
      const { page, script } = routes.page();
      response.end(html
        .replaceAll('__SCRIPT__', script)
        .replaceAll('__PAGE__', page));
      return;
    }
    if (url.pathname === '/examples-main.min.css') {
      const css = readCss();
      response.writeHead(200, { 'Content-Type': 'text/css' });
      response.end(css);
      return;
    }
    if (url.pathname === '/check') {
      await routes.check(response);
      return;
    }
    if (url.pathname === '/passive') {
      await routes.passive(request, response);
      return;
    }
    if (url.pathname === '/humanconfidence' && request.method === 'POST') {
      const form = await readForm(request);
      if (form === null) {
        response.writeHead(413, { Connection: 'close' });
        response.end();
        return;
      }
      await routes.humanConfidence(request, form.get('humanconfidence') || '',
        form.get('humanconfidencepage') || '', response);
      return;
    }
    response.writeHead(404);
    response.end();
  };

  createServer((request, response) => {
    answer(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) {
        response.statusCode = 500;
      }
      response.end();
    });
  // Only the machine the example runs on, at 127.0.0.1 rather than
  // localhost, which can resolve to the IPv6 loopback alone.
  }).listen(port, '127.0.0.1', () =>
    console.log(
      `Human Confidence demo on http://localhost:${port}/, using ${api}`));
}

module.exports = {
  demoRoutes,
  READ_FAILED,
  PASSIVE_NEEDS_LICENSE,
  NOTHING_TO_REDEEM,
  ALREADY_SENT,
  ACTIONS,
  LOG_PREFIX
};

if (require.main === module) {
  main();
}
