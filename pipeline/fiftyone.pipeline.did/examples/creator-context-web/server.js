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

/**
 * 51Did creator context demo server.
 *
 * Serves page.html with a fresh transaction per load, keeps that
 * transaction on this server, and redeems the encrypted result server
 * side with the DidClient from this package, adding the License Key the
 * browser never sees and the transaction this server kept. The page runs
 * the 51Did flow the way production does.
 *
 * 1. Create. The browser loads the 51Degrees client script, which runs
 *    the snippets the service asks for, sends what they collected, and
 *    hands the page the answer with the 51Did in it, created for the
 *    browser's own connection. The service issues an identifier only
 *    once those values are in, so a page asking for one by itself is
 *    told the page has not finished and is given nothing.
 * 2. Verify. The browser calls verify-full, the first verification
 *    step, so the cloud observes the browser's live connection, and
 *    sends what the snippets collected with the call so that this
 *    browser can be compared with the creator. Both
 *    the signature outcome and the creator context verdict return only
 *    as an encrypted result that the browser cannot read or forge. (A
 *    deployment holding no context secret answers in the open instead.)
 *    The page then hands the encrypted result to this server.
 * 3. Redeem. This server parses the 51Did, checks its signature offline
 *    against the published public keys, then calls redeem with the
 *    51Did, the encrypted result and the account's licence key as the
 *    second step, and receives the signature outcome, the true creator
 *    context verdict, when the verification happened (verifiedAt) and
 *    how long ago that was (secondsSinceVerified). It then decides what
 *    to do, trusting the 51Did only when both the signature and the
 *    creator context are verified, and logs that decision before it
 *    answers the page.
 *
 * A fresh transaction is made per page load and kept by this server
 * against a cookie, and the page is served with Cache-Control no-store
 * so every load has its own. The page uses the transaction for its
 * verification call. The redemption always uses the transaction this
 * server kept.
 *
 * What a run costs: every call to the cloud is one use against the
 * subscription behind the resource key. A browser check of a 51Did makes
 * two, verify-full from the page and redeem from this server, so a
 * browser-based context check is two uses every time, on top of the
 * one use that created the identifiers. The public key list the offline
 * signature check needs is one use each time it is fetched, which is on
 * first use, when the list is a day old, and at most once a minute when a
 * 51Did is dated close to the end of the list or past it, or fails its
 * signature check.
 *
 * Environment variables:
 *   _51DEGREES_RESOURCE_KEY. Required.
 *   _51DEGREES_LICENSE_KEY. Optional, see below.
 *   _51DEGREES_CLOUD_ENDPOINT. Optional. The cloud API base including the
 *     /api/v4/ segment, defaulting to https://cloud.51degrees.com/api/v4/.
 *     This is the same variable the cloud request engine honours.
 *   _51DEGREES_EXAMPLE_HTTP_PORTS. Optional. The port to listen on,
 *     defaulting to 5151.
 *
 * Node 18 or later (built-in fetch). Depends only on this package, which
 * is reached by path so the demo runs against the code beside it. Run:
 *   node server.js    then open http://localhost:5151/
 */

const { createServer } = require('http');
const { readFileSync } = require('fs');
const { createHash, randomBytes } = require('crypto');
const { join } = require('path');
const {
  FodId, DidClient, DidClientError, DidNotSupportedError
} = require('../../index');

// Both are read PER REQUEST, not once at start-up. A demo left running
// while its page is edited would otherwise keep serving the version it
// started with, which looks exactly like an edit that did not work. The
// cost is one small file read per request, which is nothing at demo
// scale. The stylesheet is the design system build, vendored beside this
// server exactly as the other 51Degrees web examples vendor it.
const readPage = () => readFileSync(join(__dirname, 'page.html'), 'utf8');
const readCss = () => readFileSync(join(__dirname, 'examples-main.min.css'));

// Where to go next, printed when the demo ends with no resource key. The
// page holds the same links when the server runs.
const FIND_OUT_MORE = [
  '',
  '='.repeat(79),
  'Find out more:',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tThe specifications: https://github.com/51Degrees/specifications',
  '\tWhat a 51Did is: https://51degrees.com/documentation/_identifiers__index.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.did-examples-creator-context-web-server.js&utm_term=find-out-more-documentation',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.did-examples-creator-context-web-server.js&utm_term=find-out-more-contact'
].join('\n');

/**
 * The text of an error, whatever was thrown. fetch wraps the cause of a
 * transport failure, and the cause is the useful part since fetch itself
 * only says that it failed, and anything else that is not an Error is
 * printed as it is.
 *
 * @param {any} error whatever was thrown
 * @returns {string} the message
 */
function messageOf (error) {
  if (error && error.cause && error.cause.message) {
    return error.cause.message;
  }
  if (error && error.message) {
    return error.message;
  }
  return String(error);
}

/**
 * Whether a body is JSON, which decides the content type it is relayed with.
 *
 * @param {string} text a response body
 * @returns {boolean} whether the text parses as JSON
 */
function isJson (text) {
  try {
    JSON.parse(text);
    return true;
  } catch (error) {
    return false;
  }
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

// How long a kept value is held and how many are held at most, so the
// two stores below stay small whatever a visitor sends.
const KEEP_MS = 10 * 60 * 1000;
const KEEP_MAX = 10000;

/**
 * Keeps a value under a key, first dropping entries older than KEEP_MS
 * and then the oldest ones while the store is full. A Map iterates in
 * insertion order, so the oldest entry is always first.
 *
 * @param {Map<string, {value: any, at: number}>} store the store
 * @param {string} key the key
 * @param {any} value the value to keep
 */
function keep (store, key, value) {
  const now = Date.now();
  for (const [oldKey, entry] of store) {
    if (now - entry.at < KEEP_MS && store.size < KEEP_MAX) {
      break;
    }
    store.delete(oldKey);
  }
  store.set(key, { value, at: now });
}

/**
 * Takes the value kept under a key. The entry is removed whether or not
 * it is still in date.
 *
 * @param {Map<string, {value: any, at: number}>} store the store
 * @param {string} key the key
 * @returns {any} the value, or undefined when none is kept or it is out
 * of date
 */
function take (store, key) {
  const entry = key ? store.get(key) : undefined;
  if (!entry) {
    return undefined;
  }
  store.delete(key);
  return Date.now() - entry.at < KEEP_MS ? entry.value : undefined;
}

/**
 * Builds the /redeem route, the server-side step, for one client. The
 * licence key is inside the client and is added here and only here, so
 * the browser never sees it.
 *
 * The route answers the page with the cloud's status and a body in the
 * cloud's own shape (signature, context, factors when present, verifiedAt,
 * secondsSinceVerified) built from the typed result, plus serverSignature,
 * which is this server's own offline check of the identifier's signature
 * against the published public keys, and trusted, the decision this
 * server acted on. The page ignores fields it does not know, so
 * page.html is the same for every language.
 *
 * @param {DidClient} client the client holding the resource key, the
 * licence key and the endpoint
 * @returns {function(URL, import('http').ServerResponse, string):
 * Promise<void>} the route, taking the request URL carrying 51did and
 * sealedResult, the response, and the transaction this server kept for
 * the page
 */
function redeemRoute (client) {
  // Hashes of the encrypted results this server has sent to the cloud.
  const sent = new Map();
  return async function redeem (url, response, transaction) {
    // The identifier arrives in the URL-safe alphabet from the page, which
    // tryParse accepts alongside the standard one. A value that is not a
    // 51Did is an ordinary outcome on a public route rather than an error,
    // so the reader answers with a status and nothing is thrown.
    const read = FodId.tryParse(url.searchParams.get('51did'));
    if (!read.ok) {
      // The caller's own identifier, so naming the fault costs nothing,
      // which is the same 400 with an errors list the cloud gives.
      sendJson(response, 400, {
        errors: ['51did is not a valid 51Did (' + read.status + ').']
      });
      return;
    }
    const fodId = read.value;
    const sealed = url.searchParams.get('sealedResult') || '';
    const hash = createHash('sha256').update(sealed).digest('hex');
    if (sealed === '' || sent.has(hash)) {
      console.log('51Did not trusted, signature unavailable, ' +
        'creator context unreadable');
      sendJson(response, 200, { context: 'unreadable', trusted: false });
      return;
    }
    keep(sent, hash, true);
    try {
      // The signature checked here, offline, before the cloud is asked to
      // redeem anything, so a forged envelope is named by this server
      // rather than only by the cloud.
      const signatureValid = await client.verifySignature(fodId);
      const redeemed = await client.redeem(fodId, sealed, transaction);
      const body = redeemed.toJSON();
      body.serverSignature = signatureValid ? 'verified' : 'invalid';
      // The server acts first. A real site would let the visitor through
      // with a trusted 51Did and ask for more otherwise. The demo logs the
      // decision and adds it to the answer the page receives.
      body.trusted = signatureValid &&
        body.signature === 'verified' && body.context === 'verified';
      console.log('51Did ' + (body.trusted ? 'trusted' : 'not trusted') +
        ', signature ' + (body.signature || 'unavailable') +
        ', creator context ' + (body.context || 'unavailable'));
      sendJson(response, redeemed.statusCode, body);
    } catch (error) {
      if (error instanceof DidNotSupportedError) {
        // A host without the creator context answers 404 with a text
        // body, which the page reports as not supported by this host.
        response.writeHead(404, { 'Content-Type': 'text/plain' });
        response.end(error.body || error.message);
        return;
      }
      if (error instanceof DidClientError && error.statusCode) {
        // Relayed as the cloud said it, status and body, so a failure
        // reads on the page as what the cloud said.
        response.writeHead(error.statusCode, {
          'Content-Type': error.body && isJson(error.body)
            ? 'application/json'
            : 'text/plain'
        });
        response.end(error.body || error.message);
        return;
      }
      // An unreachable cloud must answer the page, not crash the demo
      // server with an unhandled rejection.
      sendJson(response, 502, { error: messageOf(error) });
    }
  };
}

/**
 * Reads the environment, builds the client and starts the server.
 */
function main () {
  const resource = process.env._51DEGREES_RESOURCE_KEY;
  const licence = process.env._51DEGREES_LICENSE_KEY || '';
  const port = Number(process.env._51DEGREES_EXAMPLE_HTTP_PORTS || 5151);
  if (!resource) {
    // With no resource key the demo has nothing to serve, so it says how
    // to get one and ends.
    console.log('Set _51DEGREES_RESOURCE_KEY to the resource key of the ' +
      'page. Resource keys are created at ' +
      'https://51degrees.com/configure?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.did-examples-creator-context-web-server.js&utm_term=resource-key-required');
    console.log(FIND_OUT_MORE);
    return;
  }
  if (!licence) {
    // Only an account that holds licence keys needs one to redeem,
    // because the licence key is what keeps redemption to the acting
    // party's own servers. An account holding none has nothing to check
    // against, so the demo runs without it. Saying so here means an
    // account that DOES hold licence keys, run without one, is diagnosed
    // at start-up rather than by an unreadable verdict three steps later
    // that looks like a cryptographic failure.
    console.log('No _51DEGREES_LICENSE_KEY set. Redemption will work where ' +
      'the account holds no License Keys, and will report the context ' +
      'unreadable where it holds some. Contact us for a License Key at ' +
      'https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.did-examples-creator-context-web-server.js&utm_term=license-key-required');
  }

  // One client for the whole server. It caches the public key list, and
  // it holds the licence key so no route handles the key itself. No
  // endpoint is given, so the client reads the cloud API base from the
  // environment, as it does for any caller.
  const client = new DidClient({
    resourceKey: resource,
    licenseKey: licence
  });

  // The cloud API base the client settled on, which ends in exactly one
  // slash so every URL is base plus a relative path. The page builds its
  // own two cloud calls from the same base once it is substituted in. A
  // host other than cloud.51degrees.com would be used to (a) use an on
  // premise web server, or (b) use a privately hosted version of the
  // 51Degrees cloud for performance reasons. This is the private hosting
  // option of the 51Degrees cloud service. Both run the same service, so
  // the demo works unchanged.
  const base = client.endpoint;
  const redeem = redeemRoute(client);
  // The transaction made for each page load, kept against the page's
  // cookie.
  const pages = new Map();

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
    const cookie = /(?:^|;\s*)page=([0-9a-f]{32})(?:;|$)/
      .exec(request.headers.cookie || '');
    if (url.pathname === '/') {
      const html = readPage();
      const page = randomBytes(16).toString('hex');
      const transaction = randomBytes(16).toString('hex');
      keep(pages, page, transaction);
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': `page=${page}; Path=/; HttpOnly; SameSite=Lax`
      });
      response.end(html
        .replaceAll('__RESOURCE__', resource)
        .replaceAll('__CHALLENGE__', transaction)
        .replaceAll('__API__', base));
      return;
    }
    if (url.pathname === '/examples-main.min.css') {
      const css = readCss();
      response.writeHead(200, { 'Content-Type': 'text/css' });
      response.end(css);
      return;
    }
    if (url.pathname === '/redeem') {
      const transaction = take(pages, cookie && cookie[1]);
      if (!transaction) {
        // No page load is waiting for this redemption, so there is
        // nothing to redeem with and the cloud is not called.
        sendJson(response, 400, {
          errors: ['No page is waiting for this result. Load the page again.']
        });
        return;
      }
      await redeem(url, response, transaction);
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
    console.log(`51Did demo on http://localhost:${port}/`));
}

module.exports = { redeemRoute };

if (require.main === module) {
  main();
}
