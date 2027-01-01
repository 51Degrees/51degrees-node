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

// The two Human Confidence gate examples, each started as its own process,
// as a person starts it, with _51DEGREES_CLOUD_ENDPOINT naming a stand-in
// for the cloud on this machine. No real cloud service is called.

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { nodeOptions, portVariables, portOf } =
  require('../../fiftyone.pipeline.core/tests/exampleProcess');

const EXAMPLES = path.join(__dirname, '..', 'examples');
const STEP1 = path.join(EXAMPLES, 'human-confidence-gate', 'server.js');
const JA4 = path.join(EXAMPLES, 'human-confidence-ja4-gate', 'server.js');
const LICENSE = 'AQTestLicenseKey';
const RESOURCE = 'AQTestResourceKey';
const SEALED = 'sealedResultNotReal_0123456789';

// The limit of every test in this file. Each starts an example as its own
// process, which takes long on a busy machine. It ends a test that hangs, and
// it is what fails an example that sets no limit on its request to the cloud.
jest.setTimeout(120000);

/**
 * Starts a stand-in for the cloud that records each call and answers it.
 *
 * @param {function(object): object|undefined} answer given the call,
 * returns {status, body} to send, or undefined to send nothing at all
 * @returns {Promise<object>} the stand-in, with its base address, the
 * calls made, each with a promise of its connection's end, a promise of the
 * first call, and close
 */
async function standIn (answer) {
  const calls = [];
  let gotCall;
  const called = new Promise((resolve) => { gotCall = resolve; });
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const call = {
        method: req.method,
        path: req.url,
        headers: req.headers,
        body,
        form: new URLSearchParams(body),
        ended: new Promise((resolve) => res.on('close', resolve))
      };
      calls.push(call);
      gotCall(call);
      const reply = answer(call);
      if (!reply) return; // no answer, so the caller's limit runs out
      res.writeHead(reply.status || 200,
        { 'Content-Type': 'application/json' });
      res.end(typeof reply.body === 'string'
        ? reply.body
        : JSON.stringify(reply.body));
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}/api/v4/`,
    calls,
    called,
    close: () => {
      for (const socket of sockets) socket.destroy();
      return new Promise((resolve) => server.close(resolve));
    }
  };
}

/**
 * Starts an example with the stand-in as its cloud, on a free port.
 *
 * @param {string} file the example's server file
 * @param {string} base the stand-in's API base
 * @param {object} [env] more environment variables
 * @param {string[]} [options] more options for Node.js
 * @returns {Promise<object>} the running example, with its address, what
 * it printed, send, which sends its process a message, and stop
 */
async function start (file, base, env = {}, options = []) {
  // The test's own environment, as the other example tests pass it, with
  // the gate's settings set here and no header names left from it.
  const environment = Object.assign({}, process.env);
  delete environment._51DEGREES_JA4_HEADER;
  delete environment._51DEGREES_H2_HEADER;
  const child = spawn(process.execPath, [...nodeOptions, ...options, file], {
    env: Object.assign(environment, {
      _51DEGREES_CLOUD_ENDPOINT: base,
      _51DEGREES_LICENSE_KEY: LICENSE,
      _51DEGREES_RESOURCE_KEY: RESOURCE,
      ...portVariables
    }, env),
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  const printed = { out: '', err: '' };
  child.stdout.on('data', (chunk) => { printed.out += chunk; });
  child.stderr.on('data', (chunk) => { printed.err += chunk; });
  const port = await portOf(child);
  return {
    url: `http://127.0.0.1:${port}`,
    printed,
    send: (message) => child.send(message),
    stop: () => new Promise((resolve) => {
      child.on('exit', resolve);
      child.kill();
    })
  };
}

/**
 * A browser stand-in that keeps the session cookie between requests.
 *
 * @param {string} base the example's address
 * @param {object} [headers] headers sent with every request
 * @returns {function(string, object): Promise<Response>} makes a request
 */
function browser (base, headers = {}) {
  let cookie = '';
  return async (route, options = {}) => {
    const response = await fetch(base + route, {
      redirect: 'manual',
      ...options,
      headers: { ...headers, ...(options.headers || {}), cookie }
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return response;
  };
}

/**
 * Posts a sealed value to /human-check, as the holding page does.
 *
 * @param {Function} visit the browser stand-in
 * @param {string} sealed the value
 * @returns {Promise<Response>} the answer
 */
function post (visit, sealed) {
  return visit('/human-check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'humanconfidence=' + encodeURIComponent(sealed)
  });
}

const running = [];
afterEach(async () => {
  while (running.length) await running.pop()();
});

/**
 * Starts a stand-in and an example using it, both stopped after the test.
 *
 * @param {string} file the example's server file
 * @param {Function} answer the stand-in's answer function
 * @param {object} [env] more environment variables
 * @param {string[]} [options] more options for Node.js
 * @returns {Promise<object>} the stand-in and the example
 */
async function setUp (file, answer, env, options) {
  const cloud = await standIn(answer);
  running.push(cloud.close);
  if (env === GA4_ENV) {
    env = {
      _51DEGREES_GA4_MEASUREMENT_ID: 'G-TEST123',
      _51DEGREES_GA4_API_SECRET: GA4_SECRET,
      _51DEGREES_GA4_ENDPOINT: cloud.base.replace('/api/v4/', '/mp/collect')
    };
  }
  const example = await start(file, cloud.base, env, options);
  running.push(example.stop);
  return { cloud, example };
}

/**
 * Writes a script for an example to load before its own code, removed after
 * the test.
 *
 * @param {string} script the script
 * @returns {string[]} the options for Node.js that load it
 */
function preload (script) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
  running.push(() => fs.rmSync(folder, { recursive: true }));
  const file = path.join(folder, 'preload.js');
  fs.writeFileSync(file, script);
  return ['--require', file];
}

/**
 * Records each time limit an example sets with AbortSignal.timeout, and has
 * the test say when it is reached, so a busy machine changes nothing. The
 * limit is in the file before the request it is for is sent, so after an
 * answer from the example every limit set on the way to it can be read.
 *
 * @returns {object} the options for Node.js, read, which returns the limits
 * in milliseconds, and reach, which ends the limits an example has running
 */
function holdLimits () {
  const options = preload(`
    const file = require('path').join(__dirname, 'limits.txt');
    const running = [];
    AbortSignal.timeout = (milliseconds) => {
      require('fs').appendFileSync(file, milliseconds + '\\n');
      const controller = new AbortController();
      running.push(controller);
      return controller.signal;
    };
    process.on('message', (message) => {
      if (message !== 'limits reached') return;
      for (const controller of running.splice(0)) {
        controller.abort(new DOMException('Too late', 'TimeoutError'));
      }
    });`);
  const file = path.join(path.dirname(options[1]), 'limits.txt');
  fs.writeFileSync(file, '');
  return {
    options,
    read: () => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)
      .map(Number),
    reach: (example) => example.send('limits reached')
  };
}

const GA4_SECRET = 'NotARealGa4ApiSecret';
const GA4_ENV = { useTheStandInForGa4: true };
const redeemed = (status, humanConfidence) => () =>
  ({ body: { status, humanConfidence } });

describe('the step 1 gate', () => {
  test('sends an unchecked session the holding page with its transaction', async () => {
    const { example } = await setUp(STEP1, redeemed('success', 'High'));
    const visit = browser(example.url);
    const page = await visit('/products/1');
    expect(page.headers.get('cache-control')).toBe('no-store');
    const html = await page.text();
    const transaction = /\.js\?transaction=([0-9a-f]{64})"/.exec(html);
    expect(transaction).not.toBeNull();
    expect(html).toContain(`/api/v4/${RESOURCE}.js`);
    expect(html).toContain('10000');
    // A reload keeps the same transaction until it is used.
    expect(await (await visit('/products/1')).text()).toContain(transaction[1]);
  });

  test('redeems with the License Key in a header and the transaction once', async () => {
    const { cloud, example } = await setUp(STEP1, redeemed('success', 'High'));
    const visit = browser(example.url);
    const html = await (await visit('/products/1')).text();
    const transaction = /transaction=([0-9a-f]{64})/.exec(html)[1];
    expect((await post(visit, SEALED)).status).toBe(204);
    const call = cloud.calls[0];
    expect(call.path).toBe('/api/v4/hc/redeem');
    expect(call.headers['x-51d-license-key']).toBe(LICENSE);
    expect(call.form.get('sealedResult')).toBe(SEALED);
    expect(call.form.get('transaction')).toBe(transaction);
    expect(call.path).not.toContain(LICENSE);
    expect((await visit('/products/1')).status).toBe(200);
    expect(await (await visit('/api/prices/1')).json()).toEqual({ price: 19.99 });
    // The transaction was used, so a second value has none and is not sent.
    await post(visit, SEALED);
    expect(cloud.calls.length).toBe(1);
  });

  test.each([
    ['Low', '/automated-access', redeemed('success', 'Low')],
    ['Medium', '/challenge', redeemed('success', 'Medium')],
    ['a status other than success', '/challenge', redeemed('replayed', 'High')],
    ['an error status', '/challenge', () => ({ status: 500, body: { status: 'success', humanConfidence: 'High' } })],
    ['an answer that is not JSON', '/challenge', () => ({ body: 'not json' })]
  ])('sends %s to %s', async (name, location, answer) => {
    const { example } = await setUp(STEP1, answer);
    const visit = browser(example.url);
    await visit('/products/1');
    await post(visit, SEALED);
    const page = await visit('/products/1');
    expect(page.status).toBe(302);
    expect(page.headers.get('location')).toBe(location);
    expect((await visit('/api/prices/1')).status).toBe(403);
  });

  test('counts a cloud that does not answer in time as Medium', async () => {
    const limits = holdLimits();
    const { cloud, example } = await setUp(STEP1, () => undefined, {},
      limits.options);
    const visit = browser(example.url);
    await visit('/products/1');
    const posted = post(visit, SEALED);
    const call = await cloud.called;
    limits.reach(example);
    // The stand-in never answers, so only the limit can end the request and
    // let the example answer.
    await call.ended;
    expect((await posted).status).toBe(204);
    expect(cloud.calls.length).toBe(1);
    expect((await visit('/products/1')).headers.get('location')).toBe('/challenge');
    expect((await visit('/api/prices/1')).status).toBe(403);
    expect(limits.read()).toEqual([2000]);
  });

  test.each([
    ['an empty value', ''],
    ['an oversized value', 'x'.repeat(16385)]
  ])('never sends %s, and counts it as Medium', async (name, sealed) => {
    const { cloud, example } = await setUp(STEP1, redeemed('success', 'High'));
    const visit = browser(example.url);
    await visit('/products/1');
    await post(visit, sealed);
    expect(cloud.calls.length).toBe(0);
    expect((await visit('/products/1')).headers.get('location')).toBe('/challenge');
  });

  test.each([
    ['High', redeemed('success', 'High')],
    ['Medium when the cloud does not answer', () => undefined]
  ])('sends %s to GA4 as the page event with its client and session IDs', async (name, answer) => {
    const level = name.split(' ')[0];
    const limits = holdLimits();
    const { cloud, example } = await setUp(STEP1, (call) =>
      call.path.startsWith('/mp/collect') ? { status: 204, body: '' } : answer(call), GA4_ENV, limits.options);
    const visit = browser(example.url);
    const html = await (await visit('/products/1')).text();
    expect(html).toContain('googletagmanager.com/gtag/js?id=G-TEST123');
    expect(html).toContain('send_page_view: false');
    expect(html).not.toContain(GA4_SECRET);
    const posted = visit('/human-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'humanconfidence=' + SEALED +
        '&ga_client_id=1234567890.1765380000&ga_session_id=1765380000'
    });
    if (level === 'Medium') {
      await cloud.called;
      limits.reach(example);
    }
    await posted;
    const sent = cloud.calls.filter((c) => c.path.startsWith('/mp/collect'));
    expect(sent.length).toBe(1);
    const url = new URL(sent[0].path, 'http://localhost');
    expect(url.searchParams.get('measurement_id')).toBe('G-TEST123');
    expect(url.searchParams.get('api_secret')).toBe(GA4_SECRET);
    expect(sent[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(sent[0].body)).toEqual({
      client_id: '1234567890.1765380000',
      events: [{
        name: 'fod',
        params: { derived_humanconfidence: level, session_id: 1765380000 }
      }]
    });
    // One for the cloud and one for GA4.
    expect(limits.read()).toEqual([2000, 2000]);
  });

  test.each([
    ['without the GA4 settings', {}, '&ga_client_id=1.2'],
    ['without a client ID', null, ''],
    ['with a client ID that is not one', null, '&ga_client_id=' + encodeURIComponent('x"><script>')]
  ])('sends nothing to GA4 %s', async (name, env, extra) => {
    const { cloud, example } = await setUp(STEP1, (call) =>
      call.path.startsWith('/mp/collect') ? { status: 204, body: '' } : redeemed('success', 'High')(call),
    env || GA4_ENV);
    const visit = browser(example.url);
    const html = await (await visit('/products/1')).text();
    if (env) expect(html).not.toContain('googletagmanager');
    await visit('/human-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'humanconfidence=' + SEALED + extra
    });
    expect(cloud.calls.filter((c) => c.path.startsWith('/mp/collect')).length).toBe(0);
    expect((await visit('/products/1')).status).toBe(200);
  });

  test('never sends a value from a session with no transaction', async () => {
    const { cloud, example } = await setUp(STEP1, redeemed('success', 'High'));
    const visit = browser(example.url);
    await post(visit, SEALED);
    expect(cloud.calls.length).toBe(0);
  });
});

const KEYS = ['header.user-agent', 'header.accept-language', 'header.protocol',
  'header.signature', 'header.ja4', 'header.h2', 'header.client-ip',
  'query.user-agent'];
const ja4Answer = (humanconfidence) => (call) => call.path.endsWith('evidencekeys')
  ? { body: KEYS }
  : { body: { derived: { humanconfidence } } };
const MEASURED = {
  'x-ja4': 't13d1516h2_8daaf6152771_02713d6af862',
  'x-h2': '1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p'
};
const JA4_ENV = { _51DEGREES_JA4_HEADER: 'x-ja4', _51DEGREES_H2_HEADER: 'x-h2' };

describe('the JA4 gate', () => {
  test('sends only the listed headers, the measured values and client-ip last', async () => {
    const { cloud, example } = await setUp(JA4, ja4Answer('High'), JA4_ENV);
    const visit = browser(example.url, {
      ...MEASURED,
      'user-agent': 'A browser',
      'accept-language': 'en-GB',
      protocol: 'forged',
      signature: 'forged',
      ja4: 'forged',
      authorization: 'secret',
      'client-ip': '203.0.113.9'
    });
    expect((await visit('/products/1')).status).toBe(200);
    const call = cloud.calls.find((c) => c.path.endsWith('/json'));
    const keys = [...call.form.keys()];
    expect(call.form.get('user-agent')).toBe('A browser');
    expect(call.form.get('accept-language')).toBe('en-GB');
    expect(call.form.get('ja4')).toBe(MEASURED['x-ja4']);
    expect(call.form.get('h2')).toBe(MEASURED['x-h2']);
    expect(call.form.get('license')).toBe(LICENSE);
    expect(call.form.get('values'))
      .toBe('derived.humanconfidence,derived.humanconfidencesource');
    for (const name of ['protocol', 'signature', 'authorization']) {
      expect(call.form.has(name)).toBe(false);
    }
    // Sent once, last, as the connection's address, never the visitor's.
    expect(keys[keys.length - 1]).toBe('client-ip');
    expect(call.form.getAll('client-ip')).toEqual(['127.0.0.1']);
    expect(call.path).not.toContain(LICENSE);
  });

  test('keeps the answer for the same visitor and asks again for another', async () => {
    const { cloud, example } = await setUp(JA4, ja4Answer('High'), JA4_ENV);
    const visit = browser(example.url, MEASURED);
    await visit('/products/1');
    await visit('/products/1');
    expect((await visit('/api/prices/1')).status).toBe(200);
    const asked = () => cloud.calls.filter((c) => c.path.endsWith('/json')).length;
    expect(asked()).toBe(1);
    await visit('/products/1', { headers: { 'x-ja4': 'another' } });
    expect(asked()).toBe(2);
  });

  test.each([
    ['Low', '/automated-access', ja4Answer('Low')],
    ['no value', '/challenge', ja4Answer(null)],
    ['an error status', '/challenge', (call) => call.path.endsWith('evidencekeys')
      ? { body: KEYS }
      : { status: 500, body: {} }]
  ])('sends %s to %s', async (name, location, answer) => {
    const { example } = await setUp(JA4, answer, JA4_ENV);
    const visit = browser(example.url, MEASURED);
    const page = await visit('/products/1');
    expect(page.headers.get('location')).toBe(location);
    expect((await visit('/api/prices/1')).status).toBe(403);
  });

  test('counts a cloud that does not answer in time as Medium', async () => {
    const limits = holdLimits();
    const { cloud, example } = await setUp(JA4, () => undefined, JA4_ENV,
      limits.options);
    const visit = browser(example.url, MEASURED);
    const page = visit('/products/1');
    await cloud.called;
    limits.reach(example);
    expect((await page).headers.get('location')).toBe('/challenge');
    expect((await visit('/api/prices/1')).status).toBe(403);
    expect(limits.read()).toEqual([2000]);
  });
});

describe.each([
  ['the step 1 gate', STEP1],
  ['the JA4 gate', JA4]
])('%s, for a request it cannot process', (name, file) => {
  // The status of a request whose path is sent as it's given here, which
  // fetch would change.
  const statusOf = (base, route) => new Promise((resolve, reject) => {
    const { hostname, port } = new URL(base);
    http.get({ hostname, port, path: route }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    }).on('error', reject);
  });

  test('answers 400 to an address that is not a URL', async () => {
    const { example } = await setUp(file, redeemed('success', 'High'));
    expect(await statusOf(example.url, '//')).toBe(400);
  });

  test('logs the error and answers 500 when processing fails', async () => {
    // Loaded before the example, so the first session it makes fails.
    const failing = preload(`
      const crypto = require('crypto');
      const { randomBytes } = crypto;
      let failed = false;
      crypto.randomBytes = (size) => {
        if (failed) return randomBytes(size);
        failed = true;
        throw new Error('no random bytes');
      };`);
    const { example } = await setUp(file, redeemed('success', 'High'),
      {}, failing);
    expect(await statusOf(example.url, '/challenge')).toBe(500);
    // Its output can arrive after the answer does.
    while (!example.printed.err.includes('no random bytes')) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  });
});
