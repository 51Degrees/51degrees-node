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

// A Human Confidence gate in front of a retailer's product pages and price
// API, using only Node.js. Run it, then open
// http://localhost:5151/products/1
//
//   _51DEGREES_RESOURCE_KEY=... _51DEGREES_LICENSE_KEY=... node server.js
//
// Environment variables:
//   _51DEGREES_RESOURCE_KEY        goes in the holding page
//   _51DEGREES_LICENSE_KEY         stays on the server, and redeems
//   _51DEGREES_CLOUD_ENDPOINT      the API base, ending /api/v4/
//   _51DEGREES_EXAMPLE_HTTP_PORTS  the port, 5151 unless set
//   _51DEGREES_GA4_MEASUREMENT_ID  your GA4 measurement ID, G-..., to send
//                                  Human Confidence to Google Analytics
//   _51DEGREES_GA4_API_SECRET      a Measurement Protocol API secret for
//                                  that stream, which stays on the server
//   _51DEGREES_GA4_ENDPOINT        GA4's collect address, unless set
const { randomBytes } = require('crypto');
const { createServer } = require('http');

const CLOUD = (process.env._51DEGREES_CLOUD_ENDPOINT ||
  'https://cloud.51degrees.com/api/v4/').replace(/\/*$/, '/');
const LICENSE = process.env._51DEGREES_LICENSE_KEY; // stays on the server
const RESOURCE = process.env._51DEGREES_RESOURCE_KEY || ''; // goes in the page
const PORT = Number(
  (process.env._51DEGREES_EXAMPLE_HTTP_PORTS || '5151').split(',')[0]);
const KEEP_MS = 30 * 60 * 1000; // check again after 30 minutes
const TIMEOUT_MS = 2000; // a slow cloud can't hold up the website longer
const MAX_SEALED = 16384; // larger than any sealed value, never sent
const GA4_ID = process.env._51DEGREES_GA4_MEASUREMENT_ID || '';
const GA4_SECRET = process.env._51DEGREES_GA4_API_SECRET || ''; // server only
// Google's validation server, /debug/mp/collect, answers with what is wrong
// with an event and collects nothing.
const GA4_ENDPOINT = process.env._51DEGREES_GA4_ENDPOINT ||
  'https://www.google-analytics.com/mp/collect';

/**
 * Redeems a sealed value with the cloud, for the session's transaction.
 *
 * @param {string} sealed the sealed value the page sent
 * @param {string|undefined} transaction the session's transaction value
 * @returns {Promise<string>} High, Medium or Low. Medium when the cloud
 * can't be reached or doesn't answer in 2 seconds
 */
async function redeem (sealed, transaction) {
  // An empty or oversized value is never sent, and counts as Medium. So is
  // a value from a session with no transaction, which can't be tied to it.
  if (!sealed || Buffer.byteLength(sealed) > MAX_SEALED || !transaction) {
    return 'Medium';
  }
  let response;
  try {
    response = await fetch(CLOUD + 'hc/redeem', {
      method: 'POST',
      // The License Key goes in a header, never the URL or the page.
      headers: { 'X-51D-License-Key': LICENSE },
      // The cloud redeems the value only for the transaction it was made for.
      body: new URLSearchParams({ sealedResult: sealed, transaction }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch {
    // The cloud couldn't be reached in time, so the value is Medium.
    return 'Medium';
  }
  // An error status counts as Medium.
  if (!response.ok) return 'Medium';
  try {
    const json = await response.json();
    // Any status other than success counts as Medium.
    return json.status === 'success' &&
      ['High', 'Medium', 'Low'].includes(json.humanConfidence)
      ? json.humanConfidence
      : 'Medium';
  } catch {
    // An answer that isn't JSON counts as Medium.
    return 'Medium';
  }
}

/**
 * Sends the level to GA4 as the page's own event, fod, through the
 * Measurement Protocol, so it joins the visitor's visit. It sends only when
 * both GA4 settings are set and the page sent its GA4 client ID.
 *
 * @param {string} answer High, Medium or Low
 * @param {string|null} clientId the page's GA4 client ID
 * @param {string|null} sessionId the page's GA4 session ID
 */
async function sendToGa4 (answer, clientId, sessionId) {
  if (!GA4_ID || !GA4_SECRET || !/^[\w.-]{1,100}$/.test(clientId || '')) {
    return;
  }
  const params = { derived_humanconfidence: answer };
  // The session ID joins the event to the visit the page's tag started.
  if (/^\d{1,15}$/.test(sessionId || '')) params.session_id = Number(sessionId);
  try {
    const response = await fetch(GA4_ENDPOINT +
      '?measurement_id=' + encodeURIComponent(GA4_ID) +
      '&api_secret=' + encodeURIComponent(GA4_SECRET), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        events: [{ name: 'fod', params }]
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    // GA4 answers with no body. Its validation server answers with what is
    // wrong with the event, if anything.
    const text = await response.text();
    if (!response.ok || text) console.log('GA4:', response.status, text);
  } catch (error) {
    console.error('GA4:', error.message);
  }
}

/**
 * The page an unchecked session gets. It loads the 51Degrees script with
 * the Resource Key and the session's transaction value, posts the sealed
 * value to /human-check, with the page's GA4 client ID and session ID when
 * GA4 is set up, and reloads.
 *
 * @param {string} transaction the session's transaction value
 * @returns {string} the page
 */
function holdingPage (transaction) {
  // Your Google tag, with no page view for this holding page.
  const tag = GA4_ID
    ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}"></script>
<script>
window.dataLayer = window.dataLayer || [];
function gtag() { dataLayer.push(arguments); }
gtag('js', new Date());
gtag('config', ${JSON.stringify(GA4_ID)}, { send_page_view: false });
</script>
`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>One moment</title></head>
<body><p>One moment, please.</p>
${tag}<script src="${CLOUD}${encodeURIComponent(RESOURCE)}.js?transaction=${encodeURIComponent(transaction)}"></script>
<script>
var GA4 = ${JSON.stringify(GA4_ID)};
var sent = false;
function send(value) {
  if (sent) return;
  sent = true;
  var body = 'humanconfidence=' + encodeURIComponent(value || '');
  var posted = false;
  function post() {
    if (posted) return;
    posted = true;
    fetch('/human-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).finally(function () { location.reload(); });
  }
  if (!GA4 || typeof gtag === 'undefined') return post();
  // The GA4 client ID and session ID go with the sealed value, so the
  // server's event joins this visit. A blocked tag never answers, so the
  // page posts without them after a second.
  var asked = 0;
  function got(name) {
    return function (id) {
      if (id) body += '&' + name + '=' + encodeURIComponent(id);
      if (++asked === 2) post();
    };
  }
  gtag('get', GA4, 'client_id', got('ga_client_id'));
  gtag('get', GA4, 'session_id', got('ga_session_id'));
  setTimeout(post, 1000);
}
// If the script hasn't completed after 10 seconds, carry on without it.
setTimeout(function () { send(''); }, 10000);
if (typeof fod !== 'undefined') {
  fod.complete(function (data) {
    send(data.derived && data.derived.humanconfidence);
  });
}
</script></body></html>`;
}

// Each session is kept on the server, under a random id in its cookie.
const sessions = new Map();

/**
 * The request's session, or a new one with a cookie set on the response.
 *
 * @param {import('http').IncomingMessage} req the request
 * @param {import('http').ServerResponse} res the response
 * @returns {object} the session
 */
function sessionOf (req, res) {
  const id = /(?:^|;\s*)sid=([0-9a-f]{64})/.exec(req.headers.cookie || '');
  if (id && sessions.has(id[1])) return sessions.get(id[1]);
  const fresh = randomBytes(32).toString('hex');
  const session = {};
  sessions.set(fresh, session);
  res.setHeader('Set-Cookie',
    `sid=${fresh}; Path=/; HttpOnly; SameSite=Lax`);
  return session;
}

/**
 * The visitor's IP address. Behind a load balancer or CDN, take it from the
 * header yours sets instead.
 *
 * @param {import('http').IncomingMessage} req the request
 * @returns {string} the address
 */
function ipOf (req) {
  return req.socket.remoteAddress;
}

/**
 * The session's answer, if it's still fresh and was given for this IP
 * address. Otherwise undefined, and the session counts as unchecked.
 *
 * @param {object} session the session
 * @param {import('http').IncomingMessage} req the request
 * @returns {object|undefined} the answer
 */
function checked (session, req) {
  const human = session.human;
  return human && human.until > Date.now() && human.ip === ipOf(req)
    ? human
    : undefined;
}

/**
 * Sends an answer.
 *
 * @param {import('http').ServerResponse} res the response
 * @param {number} status the status code
 * @param {string} body the body
 * @param {object} [headers] more headers
 */
function send (res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
  res.end(body);
}

/**
 * Reads a form body of up to 64 KB.
 *
 * @param {import('http').IncomingMessage} req the request
 * @returns {Promise<URLSearchParams>} the form
 */
function formOf (req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 65536) req.destroy();
    });
    req.on('end', () => resolve(new URLSearchParams(body)));
    req.on('error', reject);
  });
}

// Printed when the server starts, with links to follow up.
const FIND_OUT_MORE = [
  'Find out more:',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tThis gate, explained: https://51degrees.com/documentation/_services__cloud__human_confidence.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-gate-server.js&utm_term=find-out-more-guide',
  '\tHuman Confidence quick start: https://51degrees.com/documentation/_human_confidence__quickstart.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-gate-server.js&utm_term=find-out-more-quickstart',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-gate-server.js&utm_term=find-out-more-contact'
].join('\n');

/**
 * Answers one request.
 *
 * @param {import('http').IncomingMessage} req the request
 * @param {import('http').ServerResponse} res the response
 */
async function respond (req, res) {
  let path;
  try {
    path = new URL(req.url, 'http://localhost').pathname;
  } catch (error) {
    return send(res, 400, '');
  }
  const session = sessionOf(req, res);

  // The holding page posts the sealed value here.
  if (req.method === 'POST' && path === '/human-check') {
    const form = await formOf(req);
    const sealed = form.get('humanconfidence') || '';
    // Take the transaction value out of the session, so it's used once.
    const transaction = session.transaction;
    delete session.transaction;
    const answer = await redeem(sealed, transaction);
    if (answer === 'Low') {
      console.log('Low:', ipOf(req), req.headers['user-agent']);
    }
    session.human = { answer, until: Date.now() + KEEP_MS, ip: ipOf(req) };
    await sendToGa4(answer, form.get('ga_client_id'), form.get('ga_session_id'));
    return send(res, 204, '');
  }

  // Pages for people. Unchecked sessions get the holding page first.
  if (req.method === 'GET' && /^\/products\/[^/]+$/.test(path)) {
    const human = checked(session, req);
    if (!human) {
      // A random value ties the sealed value the page gets to this session.
      session.transaction ??= randomBytes(32).toString('hex');
      return send(res, 200, holdingPage(session.transaction),
        { 'Cache-Control': 'no-store' });
    }
    if (human.answer === 'High') {
      return send(res, 200, 'Product page with prices');
    }
    return send(res, 302, '', {
      Location: human.answer === 'Low' ? '/automated-access' : '/challenge'
    });
  }

  // APIs answer only sessions the gate has let in.
  if (req.method === 'GET' && /^\/api\/prices\/[^/]+$/.test(path)) {
    if (checked(session, req)?.answer !== 'High') return send(res, 403, '');
    return send(res, 200, JSON.stringify({ price: 19.99 }),
      { 'Content-Type': 'application/json' });
  }
  if (req.method === 'GET' && path === '/challenge') {
    return send(res, 200, 'Your CAPTCHA, sign-in, or notice goes here.');
  }
  if (req.method === 'GET' && path === '/automated-access') {
    return send(res, 200, 'This page is for people. To use our prices in ' +
      'software, ask us about a data license.');
  }
  send(res, 404, 'Not found');
}

const server = createServer((req, res) => {
  respond(req, res).catch((error) => {
    console.error(error);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
});

// Only the machine the example runs on, at 127.0.0.1 rather than localhost,
// which can resolve to the IPv6 loopback alone.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Open http://localhost:${PORT}/products/1`);
  console.log(FIND_OUT_MORE);
});
