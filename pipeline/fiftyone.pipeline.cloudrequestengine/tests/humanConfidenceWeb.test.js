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
// The Human Confidence web example. Its three server routes are driven with
// a stand-in for the cloud service, given to the example's Cloud Request
// Engine, so no network is touched. The example only reads the two
// Properties from its Pipeline, and never redeems a sealed result itself.
//
// The example is then started as its own process, as a person starts it,
// to check the page it serves, the endpoint and port it reads, and what it
// prints with no resource key. Those tests call no cloud service either.

const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const humanConfidence = require('../humanConfidence');
const { nodeOptions, portVariables, portOf, outputWith } =
  require('../../fiftyone.pipeline.core/tests/exampleProcess');

const FOLDER = path.join(__dirname, '..', 'examples', 'human-confidence-web');
const SERVER = path.join(FOLDER, 'server.js');
const {
  demoRoutes, READ_FAILED, PASSIVE_NEEDS_LICENSE, NOTHING_TO_REDEEM,
  ALREADY_SENT, LOG_PREFIX
} = require('../examples/human-confidence-web/server');

/**
 * Runs a function with console.error collected rather than printed.
 *
 * @param {Function} action the function, which may return a promise
 * @returns {Promise<Array<string>>} what was logged
 */
async function errorsLoggedBy (action) {
  const logged = [];
  const spy = jest.spyOn(console, 'error')
    .mockImplementation((...items) => logged.push(items.join(' ')));
  try {
    await action();
  } finally {
    spy.mockRestore();
  }
  return logged;
}

const API = 'https://cloud.example/api/v4/';
const RESOURCE = 'AQTestResourceKey';
const LICENSE = 'AQTestLicenseKey';
const SEALED = 'sealedResultNotReal_0123456789';

// What the cloud's accessibleproperties answers for a key, with the
// properties named under one product.
const accessible = (...names) => ({
  Products: {
    derived: {
      DataTier: 'CloudV5Pro',
      Properties: names.map((name) => ({ Name: name, Type: 'String' }))
    }
  }
});

// The evidence keys the stand-in lists. Only two are headers. It lists
// query.humanconfidence, as the cloud service does.
const KEYS = [
  'header.user-agent', 'header.Sec-CH-UA', 'query.user-agent',
  'server.client-ip', 'query.humanconfidence'
];

/**
 * A stand-in for the Cloud Request Engine's HTTP client that records each
 * JSON call and answers it from a function.
 *
 * @param {object} options options
 * @param {function(object): object} [options.json] given the JSON call's
 * content, returns the answer, or throws to fail the call
 * @param {object} [options.properties] the accessible properties answer
 * @param {*} [options.failure] what every request rejects with
 * @param {string[]} [options.keys] the evidence keys answer
 * @returns {object} the stand-in, with the calls made in its calls member
 */
function cloudAnswering ({
  json = () => ({}),
  properties = accessible('HumanConfidence', 'HumanConfidenceSource'),
  failure,
  keys = KEYS
} = {}) {
  const client = {
    calls: [],
    get (url) {
      if (failure !== undefined) return Promise.reject(failure);
      return Promise.resolve(JSON.stringify(
        url.includes('evidencekeys') ? keys : properties));
    },
    post (url, content) {
      if (failure !== undefined) return Promise.reject(failure);
      if (url.includes('accessibleproperties')) {
        return Promise.resolve(JSON.stringify(properties));
      }
      client.calls.push({ url, content: Object.assign({}, content) });
      try {
        return Promise.resolve(JSON.stringify(json(content)));
      } catch (error) {
        return Promise.reject(error);
      }
    }
  };
  return client;
}

/**
 * A stand-in for an HTTP response that records the status, headers and body
 * written to it.
 *
 * @returns {object} the response stand-in
 */
function fakeResponse () {
  return {
    status: null,
    headers: null,
    body: '',
    writeHead (status, headers) {
      this.status = status;
      this.headers = headers || {};
    },
    end (body) {
      this.body = body === undefined ? '' : String(body);
    }
  };
}

// The lines the routes wrote to the server's log, from the latest test.
let serverLog = [];
beforeEach(() => { serverLog = []; });
const log = (line) => serverLog.push(line);

// What the server read on each call, in order, from its log.
const reads = () => serverLog.map((line) => {
  expect(line.startsWith(LOG_PREFIX)).toBe(true);
  return JSON.parse(line.slice(LOG_PREFIX.length));
});

/**
 * What a route read, from the server's log, having checked the page got
 * no body. The page never holds the level.
 *
 * @param {object} response the response the route wrote
 * @returns {object} the latest read, without its step
 */
const readOf = (response) => {
  expect(response.status).toBe(204);
  expect(response.body).toBe('');
  const { step, ...read } = reads().pop();
  expect(['passive', 'humanconfidence']).toContain(step);
  return read;
};

const routesWith = (requestClient, license = LICENSE) =>
  demoRoutes({ resource: RESOURCE, license, api: API, requestClient, log });

// What the server decides to do for each level.
const ACTIONS = {
  High: 'serve the page',
  Medium: 'send to a challenge',
  Low: 'send to a page about licensing the data'
};

/**
 * What a route answers for the two Properties: each value, and the reason
 * where there is none, and what the server decides to do for the level.
 *
 * @param {string|null} source HumanConfidenceSource
 * @param {string|null} level HumanConfidence
 * @param {object} [reasons] the reasons
 * @param {string} [reasons.source] why HumanConfidenceSource has no value
 * @param {string} [reasons.humanConfidence] why HumanConfidence has none
 * @returns {object} the answer
 */
const answerOf = (source, level, reasons = {}) => ({
  source,
  humanConfidence: level,
  humanConfidenceNullReason: reasons.humanConfidence || null,
  humanConfidenceSourceNullReason: reasons.source || null,
  action: ACTIONS[level] || null
});

// The package's own messages for a sealed result that was not redeemed.
const REASONS = humanConfidence.notRedeemedReasons;

// A failure with no answer from the cloud service.
const UNREACHABLE = { headers: {}, content: 'connect ECONNREFUSED' };

const visitor = (remoteAddress = '203.0.113.7') => ({
  headers: {
    'user-agent': 'Mozilla/5.0 (test)',
    'sec-ch-ua': '"Chromium";v="140"',
    authorization: 'Bearer secret',
    cookie: 'session=1',
    'client-ip': '198.51.100.1'
  },
  socket: { remoteAddress }
});

describe('Human Confidence example /check route', () => {
  test('a key that carries HumanConfidence is reported as carrying it',
    async () => {
      const response = fakeResponse();
      await routesWith(cloudAnswering()).check(response);

      expect(response.status).toBe(200);
      expect(response.headers['Content-Type']).toBe('application/json');
      expect(JSON.parse(response.body)).toEqual({ humanConfidence: true });
    });

  test('a key that does not carry it is reported as not carrying it',
    async () => {
      const response = fakeResponse();
      await routesWith(cloudAnswering({ properties: accessible('IsMobile') }))
        .check(response);
      expect(JSON.parse(response.body)).toEqual({ humanConfidence: false });
    });

  test('an unreachable cloud is logged, and the page is told to look there',
    async () => {
      const response = fakeResponse();
      const logged = await errorsLoggedBy(() =>
        routesWith(cloudAnswering({ failure: UNREACHABLE })).check(response));
      expect(JSON.parse(response.body)).toEqual({ error: READ_FAILED });
      expect(logged.join('\n')).toContain('ECONNREFUSED');
    });
});

describe('Human Confidence example /passive route', () => {
  test('passes on the headers the cloud lists and the address, and ' +
    'answers with the two Properties', async () => {
    const cloud = cloudAnswering({
      json: () => ({
        derived: { humanconfidence: 'Medium', humanconfidencesource: 'Passive' }
      })
    });
    const response = fakeResponse();
    await routesWith(cloud).passive(visitor(), response);

    expect(readOf(response)).toEqual(answerOf('Passive', 'Medium'));
    expect(cloud.calls).toHaveLength(1);
    expect(cloud.calls[0].url).toBe(API + RESOURCE + '.json');
    const content = cloud.calls[0].content;
    // The call carries the License Key and requests HumanConfidence, so it
    // comes through a server and its answer is never sealed.
    expect(content.license).toBe(LICENSE);
    expect(content.values.split(',')).toEqual(
      expect.arrayContaining(['derived.HumanConfidence']));
    expect(content['user-agent']).toBe('Mozilla/5.0 (test)');
    expect(content['sec-ch-ua']).toBe('"Chromium";v="140"');
    expect(content['client-ip']).toBe('203.0.113.7');
    expect(JSON.stringify(content)).not.toContain('Bearer secret');
    expect(JSON.stringify(content)).not.toContain('session=1');
    expect(content.humanconfidence).toBeUndefined();
  });

  // The cloud lists headers that only the server may supply. A visitor's
  // request never supplies them, and the address is the connection's.
  test('the server alone supplies the headers the cloud lists for it', async () => {
    const serverOnly = ['ja4', 'h2', 'client-ip', 'protocol', 'signature',
      'signature-input', 'signature-agent', 'id.usage', 'id.email', 'id.salt'];
    const cloud = cloudAnswering({
      json: () => ({ derived: {} }),
      keys: KEYS.concat(serverOnly.map((name) => 'header.' + name),
        ['header.x-forwarded-for'])
    });
    const request = visitor();
    for (const name of serverOnly.concat(['x-forwarded-for'])) {
      request.headers[name] = 'from-the-visitor';
    }
    request.headers['client-ip'] = '198.51.100.1';
    await routesWith(cloud).passive(request, fakeResponse());
    await routesWith(cloud).humanConfidence(request, SEALED, 'aPage',
      fakeResponse());
    expect(cloud.calls).toHaveLength(2);
    for (const call of cloud.calls) {
      for (const name of serverOnly.filter((name) => name !== 'client-ip')) {
        expect([name, call.content[name]]).toEqual([name, undefined]);
      }
      expect(call.content['client-ip']).toBe('203.0.113.7');
      expect(call.content['user-agent']).toBe('Mozilla/5.0 (test)');
    }
  });

  test('sends an IPv4 address mapped to IPv6 as IPv4', async () => {
    const cloud = cloudAnswering({ json: () => ({ derived: {} }) });
    await routesWith(cloud)
      .passive(visitor('::ffff:203.0.113.7'), fakeResponse());
    expect(cloud.calls[0].content['client-ip']).toBe('203.0.113.7');
  });

  test('an answer without the properties gives neither, and says why',
    async () => {
      const cloud = cloudAnswering({ json: () => ({ derived: {} }) });
      const response = fakeResponse();
      await routesWith(cloud).passive(visitor(), response);
      expect(readOf(response)).toEqual({
        source: null,
        humanConfidence: null,
        humanConfidenceNullReason: expect.stringMatching(/'humanconfidence'/i),
        humanConfidenceSourceNullReason:
          expect.stringMatching(/'humanconfidencesource'/i),
        action: null
      });
    });

  // Without a redemption the cloud can give HumanConfidence sealed, which is
  // no level, so the log says why there is none and holds none of it.
  test('a sealed result in the answer is no level', async () => {
    const cloud = cloudAnswering({
      json: () => ({
        derived: { humanconfidence: SEALED, humanconfidencesource: 'Passive' }
      })
    });
    const response = fakeResponse();
    await routesWith(cloud).passive(visitor(), response);
    expect(readOf(response)).toEqual(answerOf('Passive', null, {
      humanConfidence: 'No value: the cloud gave a sealed result, which ' +
        'only a redemption can read.'
    }));
    expect(serverLog.join('\n')).not.toContain(SEALED);
  });

  // A key outside the Bespoke product is answered with no source, with or
  // without a level. The route gives what the Pipeline gave, with its
  // reasons, and makes up neither.
  test.each([null, 'Medium'])(
    'an answer for a key outside Bespoke gives no source (level %p)',
    async (level) => {
      const reason = 'The key does not give this property a value.';
      const derived = {
        humanconfidence: level,
        humanconfidencesource: null,
        humanconfidencesourcenullreason: reason
      };
      if (level === null) {
        derived.humanconfidencenullreason = reason;
      }
      const cloud = cloudAnswering({ json: () => ({ derived }) });
      const response = fakeResponse();
      await routesWith(cloud).passive(visitor(), response);
      expect(readOf(response)).toEqual(answerOf(null, level,
        { source: reason, humanConfidence: level === null ? reason : null }));
    });

  // A call with the Resource Key alone gets a sealed result, so with no
  // License Key the route makes no call and reads no level.
  test('with no License Key makes no call, and says why', async () => {
    const cloud = cloudAnswering({
      json: () => ({
        derived: { humanconfidence: 'High', humanconfidencesource: 'Passive' }
      })
    });
    const response = fakeResponse();
    await routesWith(cloud, '').passive(visitor(), response);
    expect(PASSIVE_NEEDS_LICENSE).toEqual(expect.any(String));
    expect(readOf(response)).toEqual(answerOf(null, null, {
      source: PASSIVE_NEEDS_LICENSE, humanConfidence: PASSIVE_NEEDS_LICENSE
    }));
    expect(cloud.calls).toHaveLength(0);
  });

  test('a cloud failure is logged, and the page is told to look there',
    async () => {
      const cloud = cloudAnswering({
        json: () => {
          throw Object.assign(new Error('Forbidden'),
            { statusCode: 403, headers: {}, content: 'Forbidden' });
        }
      });
      const response = fakeResponse();
      const logged = await errorsLoggedBy(() =>
        routesWith(cloud).passive(visitor(), response));
      expect(readOf(response)).toEqual({ error: READ_FAILED });
      expect(logged.join('\n')).toContain('403');
    });

  test.each(['check', 'passive', 'humanconfidence'])(
    'no part of a License Key the cloud names reaches the page or the log, ' +
    'on %s', async (route) => {
      const key = 'LK0123456789WXYZ';
      const parts = Array.from({ length: key.length - 3 },
        (unused, i) => key.slice(i, i + 4));
      const refusal = {
        statusCode: 403,
        headers: {},
        content: JSON.stringify({ errors: [`The key ${key} is not valid.`] })
      };
      const routes = routesWith(cloudAnswering({ failure: refusal }), key);
      const response = fakeResponse();
      const logged = await errorsLoggedBy(() => route === 'check'
        ? routes.check(response)
        : route === 'passive'
          ? routes.passive(visitor(), response)
          : routes.humanConfidence(visitor(), SEALED, 'aPage', response));

      expect(route === 'check' ? JSON.parse(response.body) : readOf(response))
        .toEqual(route === 'humanconfidence'
          ? { error: READ_FAILED, humanConfidence: 'Medium', action: ACTIONS.Medium }
          : { error: READ_FAILED });
      expect(logged.length).toBeGreaterThan(0);
      const text = [response.body].concat(logged, serverLog).join('\n');
      expect(parts.filter((part) => text.includes(part))).toEqual([]);
    });
});

describe('Human Confidence example /humanconfidence route', () => {
  // The remote server's null reason for a sealed result that expired, as
  // recorded from it.
  const EXPIRED = 'No value: the sealed result expired. Redeem it within 10 ' +
    'seconds of it being made.';

  // The answer the cloud service gives a JSON call, High with the source
  // given where the call holds the sealed result with the transaction the
  // page was given, and otherwise Medium with a null source and its null
  // reason.
  const redeeming = (transaction, source = 'Active') => (content) => {
    const redeems = content.humanconfidence === SEALED &&
      content.transaction === transaction();
    return {
      derived: redeems
        ? { humanconfidence: 'High', humanconfidencesource: source }
        : {
            humanconfidence: 'Medium',
            humanconfidencesource: null,
            humanconfidencesourcenullreason: EXPIRED
          }
    };
  };

  // What the route answers for a sealed result that was not redeemed.
  const notRedeemed = (reason) =>
    answerOf(null, 'Medium', { source: reason });

  /**
   * A new page from the routes, with the transaction its script address
   * carries.
   *
   * @param {object} routes the routes
   * @returns {{page: string, script: string, transaction: string}} the page
   */
  const newPage = (routes) => {
    const page = routes.page();
    return Object.assign(page,
      { transaction: new URL(page.script).searchParams.get('transaction') });
  };

  test('gives each page an id and a script address with its transaction',
    () => {
      const routes = routesWith(cloudAnswering());
      const first = newPage(routes);
      const second = newPage(routes);
      expect(first.script.startsWith(API + RESOURCE + '.js?transaction='))
        .toBe(true);
      expect(first.page).not.toBe(second.page);
      expect(first.transaction).not.toBe(second.transaction);
      expect(first.script).not.toContain(first.page);
    });

  test.each(['Active', 'Passive'])('gives the sealed result and the page ' +
    'id to its Pipeline and answers with the two Properties the Pipeline ' +
    'gives, %s', async (source) => {
    const page = {};
    const cloud = cloudAnswering({
      json: redeeming(() => page.transaction, source)
    });
    const routes = routesWith(cloud);
    Object.assign(page, newPage(routes));
    const response = fakeResponse();
    await routes.humanConfidence(visitor(), SEALED, page.page, response);

    expect(readOf(response)).toEqual(answerOf(source, 'High'));
    // Redeemed in the Pipeline's own JSON call, with the License Key and
    // the page's transaction, and through nothing else.
    expect(cloud.calls).toHaveLength(1);
    expect(cloud.calls[0].url).toBe(API + RESOURCE + '.json');
    expect(cloud.calls[0].content).toMatchObject({
      humanconfidence: SEALED, transaction: page.transaction, license: LICENSE
    });
    expect(cloud.calls[0].content.humanconfidencepage).toBeUndefined();
  });

  test('a sealed result sent again for the same page is Medium with no ' +
    'source, and is not sent to the cloud again', async () => {
    const page = {};
    const cloud = cloudAnswering({ json: redeeming(() => page.transaction) });
    const routes = routesWith(cloud);
    Object.assign(page, newPage(routes));
    await routes.humanConfidence(visitor(), SEALED, page.page, fakeResponse());
    const second = fakeResponse();
    await routes.humanConfidence(visitor(), SEALED, page.page, second);
    expect(readOf(second)).toEqual(notRedeemed(ALREADY_SENT));
    expect(cloud.calls).toHaveLength(1);
  });

  test.each([
    ['an empty sealed result', '', true],
    ['a sealed result of white space', ' \t', true],
    ['no page id', SEALED, false]
  ])('%s is Medium with no source, and nothing is sent to the cloud',
    async (name, sealed, withPage) => {
      const cloud = cloudAnswering({
        json: () => ({
          derived: { humanconfidence: 'High', humanconfidencesource: 'Passive' }
        })
      });
      const routes = routesWith(cloud);
      const response = fakeResponse();
      await routes.humanConfidence(visitor(), sealed,
        withPage ? newPage(routes).page : '', response);
      expect(readOf(response)).toEqual(notRedeemed(NOTHING_TO_REDEEM));
      expect(cloud.calls).toHaveLength(0);
    });

  test.each(['High', 'Medium', 'Low'])('logs what it would do for %s, and ' +
    'the page gets neither', async (level) => {
    const cloud = cloudAnswering({
      json: () => ({
        derived: { humanconfidence: level, humanconfidencesource: 'Active' }
      })
    });
    const routes = routesWith(cloud);
    const response = fakeResponse();
    await routes.humanConfidence(visitor(), SEALED, newPage(routes).page,
      response);
    expect(readOf(response)).toEqual(answerOf('Active', level));
    expect(readOf(response).action).toBe(ACTIONS[level]);
  });

  test('a sealed result the cloud does not redeem is Medium with no source',
    async () => {
      const cloud = cloudAnswering({ json: redeeming(() => 'another') });
      const routes = routesWith(cloud);
      const response = fakeResponse();
      await routes.humanConfidence(visitor(), SEALED, newPage(routes).page,
        response);
      expect(readOf(response)).toEqual(notRedeemed(EXPIRED));
      expect(cloud.calls[0].content.humanconfidence).toBe(SEALED);
    });

  test('a page id the server did not give is Medium with no source, and ' +
    'the sealed result is not sent', async () => {
    const cloud = cloudAnswering({ json: redeeming(() => undefined) });
    const response = fakeResponse();
    await routesWith(cloud).humanConfidence(visitor(), SEALED, 'notAPage',
      response);
    expect(readOf(response))
      .toEqual(notRedeemed(REASONS.noTransaction));
    expect(cloud.calls[0].content.humanconfidence).toBeUndefined();
  });

  // The call carries the Resource Key alone, and the High in its answer is
  // never read as a plain level.
  test('with no license key the sealed result is not redeemed, and the ' +
    'level is Medium with no source', async () => {
    const cloud = cloudAnswering({
      json: () => ({
        derived: { humanconfidence: 'High', humanconfidencesource: 'Passive' }
      })
    });
    const routes = routesWith(cloud, '');
    const response = fakeResponse();
    await routes.humanConfidence(visitor(), SEALED, newPage(routes).page,
      response);
    expect(readOf(response))
      .toEqual(notRedeemed(REASONS.noLicenseKey));
    expect(cloud.calls[0].content.humanconfidence).toBeUndefined();
    expect(cloud.calls[0].content.license).toBeUndefined();
  });

  // An answer that gives a sealed result in place of a level is never
  // shown as a level, and counts as Medium.
  test('a sealed result in the answer is never shown as a level, and ' +
    'counts as Medium', async () => {
    const cloud = cloudAnswering({
      json: () => ({
        derived: {
          humanconfidence: 'ALF85FXasItF6HlojiKyGM-aaZ-XumVUdoLJl0tEkJQUeY',
          humanconfidencesource: 'Passive'
        }
      })
    });
    const routes = routesWith(cloud);
    const response = fakeResponse();
    await routes.humanConfidence(visitor(), SEALED, 'notAPage', response);
    const answer = readOf(response);
    expect(answer.humanConfidence).toBe('Medium');
    expect(answer.action).toBe(ACTIONS.Medium);
    expect(JSON.stringify(answer)).not.toContain('ALF85FX');
  });

  test('a cloud that fails gives Medium with no source', async () => {
    const cloud = cloudAnswering({
      json: () => {
        throw Object.assign(new Error('down'),
          { statusCode: 500, headers: {}, content: 'down' });
      }
    });
    const routes = routesWith(cloud);
    const response = fakeResponse();
    await errorsLoggedBy(() => routes.humanConfidence(visitor(), SEALED,
      newPage(routes).page, response));
    expect(readOf(response))
      .toEqual(notRedeemed(REASONS.requestFailed));
  });
});

/**
 * Runs the page's own script for a new page from the routes, as a browser
 * would, with each request it makes answered by the routes. The 51Degrees
 * client script completes with the derived data given.
 *
 * @param {object} routes the routes
 * @param {object} derived the derived data the client script completes with
 * @returns {Promise<object>} the page id, the forms the page posted, and
 * the text of each element the page wrote to
 */
async function runPage (routes, derived) {
  const { page, script } = routes.page();
  const html = fs.readFileSync(path.join(FOLDER, 'page.html'), 'utf8')
    .replaceAll('__SCRIPT__', script)
    .replaceAll('__PAGE__', page);
  const code = html.slice(html.lastIndexOf('<script>') + '<script>'.length,
    html.lastIndexOf('</script>'));

  const shown = {};
  const elements = {};
  const element = (id) => elements[id] || (elements[id] = {
    style: {},
    set textContent (text) { shown[id] = text; },
    get textContent () { return shown[id]; }
  });

  const pending = new Set();
  const track = (promise) => {
    pending.add(promise);
    const done = () => pending.delete(promise);
    promise.then(done, done);
    return promise;
  };

  const posted = [];
  const fetch = (url, options = {}) => track((async () => {
    const response = fakeResponse();
    if (url === 'check') {
      await routes.check(response);
    } else if (url === 'passive') {
      await routes.passive(visitor(), response);
    } else if (url === 'humanconfidence' && options.method === 'POST') {
      const form = new URLSearchParams(String(options.body));
      posted.push(form);
      await routes.humanConfidence(visitor(),
        form.get('humanconfidence') || '',
        form.get('humanconfidencepage') || '', response);
    } else {
      throw new Error('the page asked for ' + url);
    }
    return url === 'check'
      ? { json: () => Promise.resolve(JSON.parse(response.body)) }
      : { ok: response.status < 300, status: response.status };
  })());

  const window = {};
  const document = {
    getElementById: element,
    createElement: () => ({}),
    head: {
      appendChild (loaded) {
        window.fod = {
          complete (completed) {
            const data = { derived };
            track(Promise.resolve().then(() => completed(data)));
          }
        };
        track(Promise.resolve().then(() => loaded.onload()));
      }
    }
  };
  vm.runInNewContext(code, { window, document, fetch, URLSearchParams });
  do {
    await Promise.allSettled([...pending]);
    await new Promise((resolve) => setImmediate(resolve));
  } while (pending.size > 0);
  return { page, posted, shown };
}

// The page's own script, run against the routes and a stand-in for the
// cloud service.
describe('Human Confidence example page', () => {
  // Redeems a sealed result sent with a transaction, with the source
  // given, and answers any other call with Low and Passive.
  const cloudFor = (source) => cloudAnswering({
    json: (content) => ({
      derived: content.humanconfidence === SEALED &&
        typeof content.transaction === 'string'
        ? { humanconfidence: 'High', humanconfidencesource: source }
        : { humanconfidence: 'Low', humanconfidencesource: 'Passive' }
    })
  });

  test.each([
    ['Active', 'Active'],
    ['Passive', 'Passive'],
    ['not given', undefined]
  ])('sends the sealed result and its page id when the source is %s, ' +
    'and shows what the Pipeline read', async (name, source) => {
    const cloud = cloudFor('Active');
    const routes = routesWith(cloud);
    const { page, posted, shown } = await runPage(routes,
      { humanconfidence: SEALED, humanconfidencesource: source });

    expect(posted.map((form) => Object.fromEntries(form))).toEqual([
      { humanconfidence: SEALED, humanconfidencepage: page }
    ]);
    const redeeming = cloud.calls.filter((call) =>
      call.content.humanconfidence === SEALED);
    expect(redeeming).toHaveLength(1);
    expect(redeeming[0].content).toMatchObject({ license: LICENSE });
    expect(reads()).toEqual(expect.arrayContaining([
      { step: 'humanconfidence', ...answerOf('Active', 'High') },
      { step: 'passive', ...answerOf('Passive', 'Low') }
    ]));
    // The page shows only that the server read them, and never a level.
    expect(shown['server-source']).toBe('read on the server');
    expect(shown['server-level']).toBe('in the server log');
    expect(shown['passive-level']).toBe('in the server log');
    expect(Object.values(shown).join(' ')).not.toMatch(/High|Low|Medium/);
    for (const action of Object.values(ACTIONS)) {
      expect(Object.values(shown).join(' ')).not.toContain(action);
    }
  });

  test('sends an empty humanconfidence and its page id when the client ' +
    'script gives none', async () => {
    const { page, posted } = await runPage(routesWith(cloudFor('Active')),
      {});
    expect(posted.map((form) => Object.fromEntries(form))).toEqual([
      { humanconfidence: '', humanconfidencepage: page }
    ]);
  });

  test('with no License Key logs why for each step, and reads no level ' +
    'from a call with the Resource Key alone', async () => {
    const cloud = cloudFor('Active');
    const { posted, shown } = await runPage(routesWith(cloud, ''),
      { humanconfidence: SEALED, humanconfidencesource: 'Active' });

    expect(posted).toHaveLength(1);
    expect(reads()).toEqual(expect.arrayContaining([
      {
        step: 'passive',
        ...answerOf(null, null, {
          source: PASSIVE_NEEDS_LICENSE, humanConfidence: PASSIVE_NEEDS_LICENSE
        })
      },
      {
        step: 'humanconfidence',
        ...answerOf(null, 'Medium', { source: REASONS.noLicenseKey })
      }
    ]));
    expect(Object.values(shown).join(' ')).not.toMatch(/High|Low|Medium/);
    expect(cloud.calls.every((call) =>
      call.content.humanconfidence === undefined)).toBe(true);
  });
});

describe('Human Confidence example source', () => {
  const read = (name) => fs.readFileSync(path.join(FOLDER, name), 'utf8');

  test('never calls a redeem endpoint or sends a value field', () => {
    for (const name of ['server.js', 'page.html']) {
      const text = read(name);
      expect([name, /hc\/redeem/.test(text)]).toEqual([name, false]);
      expect([name, /set\("value"|form\.get\('value'\)/.test(text)])
        .toEqual([name, false]);
    }
  });
});

// Each route calls the cloud through the example's own Cloud Request Engine
// and its own HTTP client, against a local server that answers one endpoint
// with a redirect to a second local server. The call stops at the redirect,
// so the second server is never asked.
describe('Human Confidence example redirects', () => {
  let target;
  let targetRequests;
  let redirecting;
  let redirectStatus;
  let redirectedPath;

  const listen = (server) => new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  const close = (server) => new Promise((resolve) => server.close(resolve));

  beforeAll(async () => {
    targetRequests = 0;
    target = http.createServer((request, response) => {
      targetRequests++;
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end('{"derived":{"humanconfidence":"High",' +
        '"humanconfidencesource":"Active"}}');
    });
    const targetPort = await listen(target);
    // Answers the endpoint under test with the redirect, and the others as
    // the cloud would.
    redirecting = http.createServer((request, response) => {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (url.pathname.endsWith(redirectedPath)) {
        response.writeHead(redirectStatus, {
          Location: 'http://127.0.0.1:' + targetPort + request.url
        });
        response.end();
        return;
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(url.pathname.endsWith('evidencekeys')
        ? KEYS
        : accessible('HumanConfidence', 'HumanConfidenceSource')));
    });
    await listen(redirecting);
  });

  afterAll(async () => {
    await close(redirecting);
    await close(target);
  });

  beforeEach(() => {
    targetRequests = 0;
  });

  const routes = () => demoRoutes({
    resource: RESOURCE,
    license: LICENSE,
    api: 'http://127.0.0.1:' + redirecting.address().port + '/api/v4/',
    log
  });

  /**
   * Checks the page was told only to look at the log, the log names the
   * endpoint and the status, neither holds a key, and the second server
   * was never asked.
   *
   * @param {object} read what the route read
   * @param {Array<string>} logged what the server logged
   * @param {string} endpoint the endpoint that redirected
   * @param {number} status the redirect's status code
   */
  const expectRefused = (read, logged, endpoint, status) => {
    expect(read).toEqual({ error: READ_FAILED });
    const text = logged.concat(serverLog).join('\n');
    expect(text).toContain(endpoint);
    expect(text).toContain(String(status));
    for (const key of [LICENSE, RESOURCE]) {
      expect(text).not.toContain(key);
    }
    expect(targetRequests).toBe(0);
  };

  test.each([302, 307])('/check stops at a %i', async (status) => {
    redirectStatus = status;
    redirectedPath = 'accessibleproperties';
    const response = fakeResponse();
    const logged = await errorsLoggedBy(() => routes().check(response));
    expectRefused(JSON.parse(response.body), logged, 'accessibleproperties',
      status);
  });

  test.each([302, 307])('/passive stops at a %i', async (status) => {
    redirectStatus = status;
    redirectedPath = '.json';
    const response = fakeResponse();
    const logged = await errorsLoggedBy(() =>
      routes().passive(visitor(), response));
    expectRefused(readOf(response), logged, '.json', status);
  });

  test.each([302, 307])('/humanconfidence stops at a %i', async (status) => {
    redirectStatus = status;
    redirectedPath = '.json';
    const demo = routes();
    const response = fakeResponse();
    const logged = await errorsLoggedBy(() => demo.humanConfidence(visitor(),
      SEALED, demo.page().page, response));
    expect(readOf(response)).toEqual(answerOf(null, 'Medium',
      { source: REASONS.requestFailed }));
    const text = logged.concat(serverLog).join('\n');
    expect(text).toContain('.json');
    expect(text).toContain(String(status));
    for (const secret of [LICENSE, RESOURCE, SEALED]) {
      expect(response.body + text).not.toContain(secret);
    }
    expect(targetRequests).toBe(0);
  });
});

// The example reads its settings from the environment when it starts, so
// each case starts it as its own process.
describe('Human Confidence example as a process', () => {
  /**
   * The body of one GET request.
   *
   * @param {string} url the URL to get
   * @returns {Promise<string>} the body
   */
  const get = (url) => new Promise((resolve, reject) => {
    http.get(url, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve(body));
    }).once('error', reject);
  });

  /**
   * Starts the example with the endpoint variables given and no others,
   * and returns the page it serves.
   *
   * @param {object} endpointVariables the endpoint variables to set
   * @returns {Promise<string>} the page
   */
  const pageServedWith = async (endpointVariables) => {
    const environment = Object.assign({}, process.env);
    delete environment._51DEGREES_CLOUD_ENDPOINT;
    const child = spawn(process.execPath, [...nodeOptions, SERVER], {
      env: Object.assign(environment, endpointVariables, {
        _51DEGREES_RESOURCE_KEY: RESOURCE,
        _51DEGREES_LICENSE_KEY: LICENSE,
        ...portVariables
      }),
      stdio: ['ignore', 'ignore', 'pipe', 'ipc']
    });
    try {
      return await get('http://127.0.0.1:' + await portOf(child) + '/');
    } finally {
      child.kill();
    }
  };

  // The start of the line of the page that carries the script address.
  const scriptLine = (base) =>
    'var SCRIPT = "' + base + RESOURCE + '.js?transaction=';

  test('the endpoint variable set gives its endpoint', async () => {
    const page = await pageServedWith({
      _51DEGREES_CLOUD_ENDPOINT: 'https://cloud.example/api/v4'
    });
    expect(page).toContain(scriptLine('https://cloud.example/api/v4/'));
  }, 30000);

  test('the endpoint variable not set gives the public cloud', async () => {
    const page = await pageServedWith({});
    expect(page).toContain(scriptLine('https://cloud.51degrees.com/api/v4/'));
  }, 30000);

  test('the page carries the resource key and never the license key',
    async () => {
      const page = await pageServedWith({});
      expect(page).toContain(RESOURCE);
      expect(page).toMatch(/var PAGE = "[\w-]{16,}";/);
      expect(page).not.toContain(LICENSE);
    }, 30000);

  test('with no License Key it says where to ask for one', async () => {
    const environment = Object.assign({}, process.env);
    delete environment._51DEGREES_CLOUD_ENDPOINT;
    delete environment._51DEGREES_LICENSE_KEY;
    const child = spawn(process.execPath, [SERVER], {
      env: Object.assign(environment, {
        _51DEGREES_RESOURCE_KEY: RESOURCE,
        ...portVariables
      }),
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output;
    try {
      output = await outputWith(child, 'Human Confidence demo on');
    } finally {
      child.kill();
    }
    const line = output.split(/\r?\n/)
      .find((text) => text.startsWith('No _51DEGREES_LICENSE_KEY set.'));
    expect(line).toMatch(new RegExp(
      'Contact us for a License Key at https://51degrees\\.com/contact-us' +
      '\\?utm_source=code&utm_medium=example&utm_campaign=51degrees-node' +
      '&utm_content=fiftyone\\.pipeline\\.cloudrequestengine-examples-' +
      'human-confidence-web-server\\.js&utm_term=license-key-required$'));
  }, 30000);

  test('with no resource key it ends cleanly and says how to get one',
    () => {
      const env = {};
      for (const [name, value] of Object.entries(process.env)) {
        if (!name.toUpperCase().endsWith('RESOURCE_KEY')) {
          env[name] = value;
        }
      }
      env._51DEGREES_EXAMPLE_HTTP_PORTS = '0';
      const result = spawnSync(process.execPath, [path.basename(SERVER)], {
        cwd: FOLDER,
        env,
        encoding: 'utf8',
        timeout: 30000
      });
      const printed = `${result.stdout || ''}\n${result.stderr || ''}`;
      expect({
        status: result.status,
        signal: result.signal,
        printed: result.status === 0 ? '' : printed
      }).toEqual({ status: 0, signal: null, printed: '' });
      expect(printed).toContain('_51DEGREES_RESOURCE_KEY');
      expect(printed).toMatch(new RegExp(
        'https://51degrees\\.com/configure[^\\s\'"<>]*' +
        '\\?utm_source=code&utm_medium=example&utm_campaign=51degrees-node&'));
      const lines = (result.stdout || '').split(/\r?\n/)
        .filter((line) => line.trim() !== '');
      const links = lines.slice(lines.lastIndexOf('Find out more:') + 1);
      expect(lines).toContain('Find out more:');
      expect(links.length).toBeGreaterThan(0);
      for (const line of links) {
        expect(line).toMatch(/^\t[A-Z][^:]*: https:\/\/\S+$/);
      }
    }, 35000);
});

describe('Human Confidence example files', () => {
  const read = (name) => fs.readFileSync(path.join(FOLDER, name), 'utf8');

  test('the server listens on port 5151 unless the variable says otherwise', () => {
    const match =
      /\bconst\s+port\s*=\s*Number\(\s*(process\.env\._51DEGREES_EXAMPLE_HTTP_PORTS\s*\|\|\s*)(\d+)/
        .exec(read('server.js'));
    expect(match).not.toBeNull();
    expect(Number(match[2])).toBe(5151);
  });

  // The page hands every sealed result to the server, Passive or Active, so
  // nothing in it decides by the source.
  test('the page sends the sealed result whatever the source', () => {
    const page = read('page.html');
    const script = page.slice(page.lastIndexOf('<script>'));
    expect(script).toContain('body.set("humanconfidence"');
    expect(script).toContain('body.set("humanconfidencepage", PAGE)');
    expect(script).not.toMatch(/["'](Active|Passive)["']/);
  });
});
