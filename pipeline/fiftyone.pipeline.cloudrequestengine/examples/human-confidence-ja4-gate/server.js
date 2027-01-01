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

// A Human Confidence gate for a host whose TLS terminator or load balancer
// reports the visitor's JA4 and HTTP/2 settings, using only Node.js. There
// is no holding page. The server sends what it measures to the cloud, and
// Human Confidence comes straight back. Run it, then open
// http://localhost:5151/products/1
//
//   _51DEGREES_LICENSE_KEY=... _51DEGREES_JA4_HEADER=x-ja4 \
//     _51DEGREES_H2_HEADER=x-h2 node server.js
//
// Environment variables:
//   _51DEGREES_LICENSE_KEY         stays on the server
//   _51DEGREES_JA4_HEADER          the request header holding the JA4
//   _51DEGREES_H2_HEADER           the request header holding the HTTP/2
//                                  settings
//   _51DEGREES_CLOUD_ENDPOINT      the API base, ending /api/v4/
//   _51DEGREES_EXAMPLE_HTTP_PORTS  the port, 5151 unless set
const { randomBytes } = require('crypto');
const { createServer } = require('http');

const CLOUD = (process.env._51DEGREES_CLOUD_ENDPOINT ||
  'https://cloud.51degrees.com/api/v4/').replace(/\/*$/, '/');
const LICENSE = process.env._51DEGREES_LICENSE_KEY; // stays on the server
// The request headers your TLS terminator or load balancer puts the
// visitor's JA4 and HTTP/2 settings in. Without them the answer has no
// value.
const JA4_HEADER = (process.env._51DEGREES_JA4_HEADER || '').toLowerCase();
const H2_HEADER = (process.env._51DEGREES_H2_HEADER || '').toLowerCase();
const PORT = Number(
  (process.env._51DEGREES_EXAMPLE_HTTP_PORTS || '5151').split(',')[0]);
const VALUES = 'derived.humanconfidence,derived.humanconfidencesource';
const KEEP_MS = 30 * 60 * 1000; // ask the cloud again after 30 minutes
const TIMEOUT_MS = 2000; // a slow cloud can't hold up the website longer
const MAX_BODY = 16384; // larger than any browser sends, never forwarded
// Headers on the cloud's list that a visitor can set to anything. They are
// never sent. protocol describes the connection, which only the server
// knows. Send the signature headers only if your server verifies Web Bot
// Auth.
const DROPPED = ['protocol', 'id.usage', 'id.email', 'id.salt',
  'signature', 'signature-input', 'signature-agent'];

/**
 * Calls the cloud.
 *
 * @param {string} path the path after the API base
 * @param {object} [options] the fetch options
 * @returns {Promise<object|undefined>} the JSON answer, or undefined for an
 * error status or an answer that isn't JSON. Throws only when the cloud
 * can't be reached or doesn't answer in 2 seconds.
 */
async function cloud (path, options = {}) {
  const response = await fetch(CLOUD + path,
    { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await response.text();
  if (!response.ok) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The request headers the cloud uses, read on the first check and kept.
let headerNames;

/**
 * The names of the request headers the cloud uses. Only these are sent.
 *
 * @returns {Promise<Set<string>|undefined>} the names, or undefined when
 * the cloud gave no list
 */
async function cloudHeaders () {
  if (!headerNames) {
    const keys = await cloud('evidencekeys');
    if (!Array.isArray(keys)) return undefined;
    headerNames = new Set(keys
      .filter((key) => typeof key === 'string' && key.startsWith('header.'))
      .map((key) => key.slice(7).toLowerCase()));
  }
  return headerNames;
}

/**
 * The visitor's IP address, JA4 and HTTP/2 settings, as your server sees
 * them. Behind a load balancer or CDN, take the address from the header
 * yours sets instead.
 *
 * @param {import('http').IncomingMessage} req the request
 * @returns {{ip: string, ja4: string|null, h2: string|null}} what was seen
 */
function visitor (req) {
  return {
    // Node writes IPv4 addresses as ::ffff:a.b.c.d
    ip: req.socket.remoteAddress.replace(/^::ffff:/, ''),
    ja4: (JA4_HEADER && req.headers[JA4_HEADER]) || null,
    h2: (H2_HEADER && req.headers[H2_HEADER]) || null
  };
}

/**
 * Asks the cloud for the visitor's Human Confidence.
 *
 * @param {import('http').IncomingMessage} req the request
 * @returns {Promise<object>} the answer to keep in the session. Medium
 * when the cloud can't be reached or doesn't answer in time
 */
async function humanCheck (req) {
  const { ip, ja4, h2 } = visitor(req);
  let answer = 'Medium'; // for an error status or an answer that isn't JSON
  try {
    const headers = await cloudHeaders();
    if (headers) {
      const evidence = new URLSearchParams();
      for (const [name, value] of Object.entries(req.headers)) {
        if (headers.has(name)) evidence.set(name, value);
      }
      for (const name of DROPPED) evidence.delete(name);
      // Only your TLS terminator's values count, never ones the visitor
      // sends.
      evidence.delete('ja4');
      evidence.delete('h2');
      if (ja4) evidence.set('ja4', ja4);
      if (h2) evidence.set('h2', h2);
      // The License Key goes in the body, never the URL.
      evidence.set('license', LICENSE);
      evidence.set('values', VALUES);
      // The connection's address, never one the visitor sends, set last.
      evidence.delete('client-ip');
      evidence.set('client-ip', ip);
      // Larger than any browser sends. Never forwarded, treated as Medium.
      const json = evidence.toString().length <= MAX_BODY
        ? await cloud('json', { method: 'POST', body: evidence })
        : undefined;
      answer = json?.derived?.humanconfidence ?? 'Medium';
    }
  } catch (error) {
    // The cloud couldn't be reached in time, so the value is Medium.
    console.error('51Degrees:', error.message);
    answer = 'Medium';
  }
  if (answer === 'Low') console.log('Low:', ip, req.headers['user-agent']);
  return { answer, until: Date.now() + KEEP_MS, ip, ja4, h2 };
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
 * The session's answer, if it's still fresh and was given for this IP
 * address, JA4 and HTTP/2 settings. Otherwise undefined, and the session
 * counts as unchecked.
 *
 * @param {object} session the session
 * @param {import('http').IncomingMessage} req the request
 * @returns {object|undefined} the answer
 */
function checked (session, req) {
  const human = session.human;
  const { ip, ja4, h2 } = visitor(req);
  return human && human.until > Date.now() && human.ip === ip &&
    human.ja4 === ja4 && human.h2 === h2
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

// Printed when the server starts, with links to follow up.
const FIND_OUT_MORE = [
  'Find out more:',
  '\tThe Pipeline API: https://github.com/51Degrees/51degrees-node/tree/main/pipeline',
  '\tThis gate, explained: https://51degrees.com/documentation/_services__cloud__human_confidence.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-ja4-gate-server.js&utm_term=find-out-more-guide',
  '\tHuman Confidence quick start: https://51degrees.com/documentation/_human_confidence__quickstart.html?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-ja4-gate-server.js&utm_term=find-out-more-quickstart',
  '\tContact us: https://51degrees.com/contact-us?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&utm_content=fiftyone.pipeline.cloudrequestengine-examples-human-confidence-ja4-gate-server.js&utm_term=find-out-more-contact'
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

  // Pages for people. Unchecked sessions are checked first.
  if (req.method === 'GET' && /^\/products\/[^/]+$/.test(path)) {
    let human = checked(session, req);
    if (!human) {
      human = await humanCheck(req);
      session.human = human;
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
