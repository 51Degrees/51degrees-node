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

// The cloud service refuses a license key with an error that names the key,
// for example "Invalid license key(s) supplied: '<key>'". No part of the key
// may reach a log entry, an error kept on the flow data, a rejected error or
// the page.

const fs = require('fs');
const path = require('path');
const util = require('util');
const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudEngine = require('../cloudEngine');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');
const hiding = require('../hiding');

const KEY = 'TESTKEYNOTREALABCDEFGH1234';
// The key is left out whole, so not even its last four characters are kept.
const HIDDEN = '[hidden]';
// Every run of four characters of the key, each of which counts as a part.
const PARTS = Array.from({ length: KEY.length - 3 },
  (unused, i) => KEY.slice(i, i + 4));
const RESOURCE = 'AQTestResourceKey';

// The answers the cloud service gives for a refused license key, and one
// for a failing status whose body is not JSON.
const ANSWERS = [
  ['an errors list', {
    statusCode: 401,
    headers: {},
    content: '{ "status":"401", "errors": ["Invalid license key(s) ' +
      'supplied: \\u0027' + KEY + '\\u0027"] }'
  }],
  ['a body that is not JSON', {
    statusCode: 500,
    headers: {},
    content: 'License ' + KEY + ' refused'
  }]
];

/**
 * Everything a value shows when it is logged or printed.
 *
 * @param {*} value the value
 * @returns {string} its text
 */
function shown (value) {
  return util.inspect(value, { depth: null, showHidden: true }) + '\n' +
    String(value);
}

/**
 * A pipeline holding a cloud request engine whose requests the cloud
 * answers with the answer given, and the log entries it writes.
 *
 * @param {object} answer the answer
 * @returns {object} the engine, the pipeline and the log entries
 */
function build (answer) {
  const engine = new CloudRequestEngine({
    resourceKey: RESOURCE,
    licenseKey: KEY,
    requestClient: new MockRequestClient({ error: answer })
  });
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  }).add(engine).build();
  const logs = [];
  for (const level of ['error', 'warn', 'info', 'debug']) {
    pipeline.on(level, (message) => logs.push(message));
  }
  return { engine, pipeline, logs };
}

describe('a license key the cloud names in its answer', () => {
  test.each(ANSWERS)('is hidden whole when processing fails, for %s',
    async (name, answer) => {
      const { pipeline, logs } = build(answer);
      const flowData = pipeline.createFlowData();
      flowData.evidence.add('header.user-agent', 'iPhone');
      const rejection = await flowData.process().then(
        () => undefined, (error) => error);

      expect(rejection).toHaveProperty('name', 'AggregateError');
      expect(flowData.errors.cloud).toBeDefined();
      for (const [what, value] of [
        ['the log entries', logs],
        ['the flow data errors', flowData.errors],
        ['the rejected error', rejection]
      ]) {
        const text = shown(value);
        expect([what, PARTS.filter((part) => text.includes(part))])
          .toEqual([what, []]);
        expect([what, text.includes(HIDDEN)]).toEqual([what, true]);
      }
      expect(flowData.errors.cloud[0].errorMessage).toContain(HIDDEN);
    });

  test.each(ANSWERS)('is hidden whole when the engine is not ready, for %s',
    async (name, answer) => {
      const { engine, logs } = build(answer);
      const rejection = await engine.ready().then(
        () => undefined, (error) => error);

      expect(Array.isArray(rejection)).toBe(true);
      expect(logs.length).toBeGreaterThan(0);
      for (const [what, value] of [
        ['the log entries', logs],
        ['the rejected errors', rejection],
        ['the engine errors', engine.errors]
      ]) {
        const text = shown(value);
        expect([what, PARTS.filter((part) => text.includes(part))])
          .toEqual([what, []]);
        expect([what, text.includes(HIDDEN)]).toEqual([what, true]);
      }
    });
});

describe('a key the cloud names alone where the setting holds several', () => {
  test.each([', ', ' | '])(
    'is hidden whole when processing fails, for keys separated by "%s"',
    async (separator) => {
      const second = 'SECONDKEYNOTREAL0987654321';
      const parts = Array.from({ length: second.length - 3 },
        (unused, i) => second.slice(i, i + 4));
      const engine = new CloudRequestEngine({
        resourceKey: RESOURCE,
        licenseKey: KEY + separator + second,
        requestClient: new MockRequestClient({
          error: {
            statusCode: 401,
            headers: {},
            content: '{ "status":"401", "errors": ["Invalid license ' +
              'key(s) supplied: \\u0027' + second + '\\u0027"] }'
          }
        })
      });
      const pipeline = new PipelineBuilder({
        addJavaScriptBuilder: false,
        useSetHeaderProperties: false
      }).add(engine).build();
      const logs = [];
      for (const level of ['error', 'warn', 'info', 'debug']) {
        pipeline.on(level, (message) => logs.push(message));
      }
      const flowData = pipeline.createFlowData();
      flowData.evidence.add('header.user-agent', 'iPhone');
      const rejection = await flowData.process().then(
        () => undefined, (error) => error);

      expect(flowData.errors.cloud).toBeDefined();
      for (const [what, value] of [
        ['the log entries', logs],
        ['the flow data errors', flowData.errors],
        ['the rejected error', rejection]
      ]) {
        const text = shown(value);
        expect([what, parts.filter((part) => text.includes(part))])
          .toEqual([what, []]);
        expect([what, text.includes(HIDDEN)]).toEqual([what, true]);
      }
    });
});

describe('a license key in an answer the engine reads', () => {
  // A pipeline with a device engine after the cloud request engine, whose
  // data requests are answered with the text given, and all that one request
  // logs and gives.
  const process = async (text, names = ['IsMobile']) => {
    const client = new MockRequestClient({
      properties: { Products: { device: { Properties: names.map((Name) => ({ Name, Type: 'String' })) } } }
    });
    client.post = async (url) => url.includes('accessibleproperties')
      ? JSON.stringify(client.properties)
      : text;
    const device = new CloudEngine();
    device.dataKey = 'device';
    const pipeline = new PipelineBuilder({
      addJavaScriptBuilder: true,
      useSetHeaderProperties: false,
      suppressProcessExceptions: true
    }).add(new CloudRequestEngine({
      resourceKey: RESOURCE, licenseKey: KEY, requestClient: client
    })).add(device).build();
    const logs = [];
    for (const level of ['error', 'warn', 'info', 'debug']) {
      pipeline.on(level, (message) => logs.push(message));
    }
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', 'iPhone');
    await flowData.process();
    return { flowData, logs };
  };
  const partsIn = (value) => PARTS.filter((part) => shown(value).includes(part));

  test('is hidden in the reason a product is null', async () => {
    const { logs } = await process(JSON.stringify({
      device: null, devicenullreason: `The key ${KEY} has no device.`
    }));
    expect(logs).toContain(
      `device not populated. The key ${HIDDEN} has no device.`);
    expect(partsIn(logs)).toEqual([]);
  });

  test('is hidden in the reason a property has no value', async () => {
    const { flowData } = await process(JSON.stringify({
      device: { ismobile: null, ismobilenullreason: `Not with the key ${KEY}.` }
    }));
    expect(flowData.device.ismobile.noValueMessage)
      .toBe(`Not with the key ${HIDDEN}.`);
  });

  test.each([['as written', KEY], ['in lower case', KEY.toLowerCase()]])(
    'is not in the JSON for the page, %s', async (name, sent) => {
      const { flowData, logs } = await process(JSON.stringify({
        device: {
          ismobile: `Value ${sent}`,
          names: [`Name ${sent}`, { inner: sent }],
          model: null,
          modelnullreason: `Not with the key ${sent}.`,
          vendor: null,
          vendornullreason: [`Not with the key ${sent}.`]
        }
      }), ['IsMobile', 'Names', 'Model', 'Vendor']);
      expect(JSON.parse(JSON.stringify(flowData.jsonbundler.json)).device)
        .toEqual({
          ismobile: `Value ${HIDDEN}`,
          names: [`Name ${HIDDEN}`, { inner: HIDDEN }],
          model: null,
          modelnullreason: `Not with the key ${HIDDEN}.`,
          vendor: null,
          vendornullreason: `Not with the key ${HIDDEN}.`
        });
      expect(shown([flowData.device, logs]).toLowerCase())
        .not.toContain(`not with the key ${sent}`.toLowerCase());
      expect(flowData.device.get('modelnullreason').value)
        .toBe(`Not with the key ${HIDDEN}.`);
    });

  test('is in no error for an answer that is not JSON', async () => {
    const { flowData, logs } = await process(KEY);
    expect(shown(flowData.errors.device)).toContain('is not JSON');
    expect(logs.length).toBeGreaterThan(0);
    expect(partsIn([flowData.errors, logs])).toEqual([]);
  });

  test.each([401, 302])('is hidden in the headers an error holds, for a %d',
    async (statusCode) => {
      const { engine, logs } = build({
        statusCode,
        headers: { 'x-refused': KEY, 'set-cookie': ['a=1', `key=${KEY}`], age: 5 },
        content: ''
      });
      const [error] = await engine.ready().then(() => [], (errors) => errors);
      expect(error.responseHeaders).toEqual({
        'x-refused': HIDDEN, 'set-cookie': ['a=1', `key=${HIDDEN}`], age: 5
      });
      expect(partsIn([logs, engine.errors])).toEqual([]);
    });
});

// Sealed results that have much in common with the text beside them.
const SIMILAR_TEXTS = [
  ['one other letter in the middle',
    'a'.repeat(100) + 'b' + 'a'.repeat(100), 'a'.repeat(800)],
  ['one other letter second', 'ab' + 'a'.repeat(200), 'a'.repeat(800)],
  ['one other letter last', 'a'.repeat(200) + 'b', 'a'.repeat(800)],
  ['one that repeats, but not a whole number of times',
    'ab'.repeat(100) + 'a', 'ab'.repeat(100)]
];

describe('a license key beside a sealed result', () => {
  test.each([
    ['letters', 'Ab1.'.repeat(250)],
    ['characters an expression escapes', '+'.repeat(1000)]
  ])('are both hidden, for a sealed result of %s', (_, sealed) => {
    const { engine } = build(ANSWERS[0][1]);
    const text = engine.hideSecrets(
      `${KEY.toLowerCase()} ${sealed} end`, [sealed]);
    expect(text).toBe(`${HIDDEN} ${HIDDEN} end`);
  });

  test.each(SIMILAR_TEXTS)('are both hidden beside a similar text, with %s',
    (_, sealed, almost) => {
      const { engine } = build(ANSWERS[0][1]);
      const text = engine.hideSecrets(
        `${KEY.toLowerCase()} ${sealed} ${almost}`, [sealed]);
      expect(text).toBe(`${HIDDEN} ${HIDDEN} ${almost}`);
    });
});

// The license key's places are found first. A match of another value that
// overlaps one is left out.
describe('a license key and a sealed result in the same place', () => {
  const BEFORE = 'Sorry, but this call was refused. The key is ';
  const AFTER = ' for this account of yours, sorry';
  test.each([
    ['its end', KEY.slice(-1) + AFTER, BEFORE + HIDDEN + AFTER],
    ['its start', BEFORE + KEY.slice(0, 1), BEFORE + HIDDEN + AFTER],
    ['its middle', KEY.slice(4, 12), BEFORE + HIDDEN + AFTER],
    ['nothing, but touches it', AFTER, BEFORE + HIDDEN + HIDDEN]
  ])('hide the key alone: %s', (_, sealed, shown) => {
    const { engine } = build(ANSWERS[0][1]);
    const text = engine.hideSecrets(BEFORE + KEY + AFTER, [sealed]);
    expect(PARTS.filter((part) => text.includes(part))).toEqual([]);
    expect(text).toBe(shown);
  });

  test('give the same text for every value that overlaps the key', () => {
    const { engine } = build(ANSWERS[0][1]);
    for (const sent of [KEY, encodeURIComponent(KEY), '\\u0054' + KEY.slice(1)]) {
      const shown = overlappingValues(BEFORE, KEY, AFTER).map((value) =>
        engine.hideSecrets(BEFORE + sent + AFTER, [value]));
      expect([...new Set(shown)]).toEqual([BEFORE + HIDDEN + AFTER]);
    }
  });

  test('hide the matches clear of the key where a value overlaps itself',
    () => {
      for (const key of ['aBcDeFgH12a', 'zBcDeFgH12z']) {
        const engine = new CloudRequestEngine({
          resourceKey: RESOURCE,
          licenseKey: key,
          requestClient: new MockRequestClient()
        });
        expect(engine.hideSecrets(`x aaaa${key}aaaa y`, ['aa']))
          .toBe(`x ${HIDDEN}${HIDDEN}${HIDDEN} y`);
        expect(engine.hideSecrets(`x aaa${key}aaa y`, ['aa']))
          .toBe(`x ${HIDDEN}${HIDDEN}${HIDDEN} y`);
      }
    });

  test('hide a value that overlaps itself', () => {
    const { engine } = build(ANSWERS[0][1]);
    expect(engine.hideSecrets('is abcabcabc.', ['abcabc']))
      .toBe('is ' + HIDDEN + '.');
  });
});

/**
 * Values that share characters with a key, or with the words beside it in a
 * text, as written, escaped, and percent-encoded.
 *
 * @param {string} before the words before the key
 * @param {string} key the key
 * @param {string} after the words after it
 * @returns {string[]} the values
 */
function overlappingValues (before, key, after) {
  const values = [];
  for (let n = 1; n <= key.length; n++) {
    values.push(before + key.slice(0, n), before + key.slice(0, n - 1) + '~',
      key.slice(-n) + after, '~' + key.slice(key.length - n + 1) + after);
  }
  return values.flatMap((value) => [value, encodeURIComponent(value),
    Array.from(value, (character) => '\\u' +
      character.charCodeAt(0).toString(16).padStart(4, '0')).join('')]);
}

// A made-up key with the characters JSON and a URL escape, and the key written
// with escapes.
const ESCAPED_KEY = 'Sx+9/Kq=Tz7Wm4Rb';
const ESCAPED_FORMS = [
  ['with \\u002B', 'Sx\\u002B9/Kq=Tz7Wm4Rb'],
  ['with a letter escaped', '\\u0053x+9/Kq=Tz7Wm4Rb'],
  ['with \\/ and \\u002B', 'Sx\\u002B9\\/Kq=Tz7Wm4Rb'],
  ['with %2f and \\u003d', 'Sx+9%2fKq\\u003dTz7Wm4Rb'],
  ['with its percent sign escaped', 'Sx\\u00252B9/Kq=Tz7Wm4Rb'],
  ['in JSON quoted in a string', 'Sx\\\\u002B9/Kq=Tz7Wm4Rb'],
  ['with every character escaped', Array.from(ESCAPED_KEY, (character) =>
    '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0')).join('')]
];

// A client that answers discovery, and answers or fails data requests with
// what the function gives.
const clientOf = (post) => {
  const client = new MockRequestClient();
  client.post = (url, ...rest) => url.includes('accessibleproperties')
    ? Promise.resolve(JSON.stringify(client.properties))
    : post(url, ...rest);
  return client;
};

// The errors, log entries, and raw JSON of one request with the key given.
const processWith = async (licenseKey, requestClient, options = {}) => {
  const engine = new CloudRequestEngine(Object.assign(
    { resourceKey: RESOURCE, licenseKey, requestClient }, options));
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false,
    suppressProcessExceptions: true
  }).add(engine).build();
  const logs = [];
  for (const level of ['error', 'warn', 'info', 'debug']) {
    pipeline.on(level, (message) => logs.push(message));
  }
  const flowData = pipeline.createFlowData();
  flowData.evidence.add('header.user-agent', 'iPhone');
  await flowData.process();
  // An error the client throws before it sends is recorded on its own.
  const errors = [].concat(flowData.errors.cloud || []);
  const raw = errors.length === 0 ? await flowData.cloud.getAsync('cloud') : undefined;
  return { engine, errors, logs, raw };
};

describe('a license key written with escapes', () => {
  test.each(ESCAPED_FORMS)('is hidden whole in every message, %s',
    async (_, sent) => {
      for (const content of [`{"errors":["Not ${sent}."]}`,
        `{"message":"Not ${sent}."}`, `Not ${sent}.`]) {
        const { errors, logs } = await processWith(ESCAPED_KEY, clientOf(
          () => Promise.reject(Object.assign(new Error('failed'),
            { statusCode: 500, headers: {}, content }))));
        expect(errors).toHaveLength(1);
        expect(errors[0].message).toContain(`Not ${HIDDEN}.`);
        expect(shown([errors, logs])).not.toMatch(/Tz7W|m4Rb/);
      }
      const { errors, logs } = await processWith(ESCAPED_KEY, clientOf(
        async () => `{"warnings":["Not ${sent}."],"errors":["Not ${sent}."]}`));
      expect(errors[0].message).toBe(`Not ${HIDDEN}.`);
      expect(logs).toContain(`Not ${HIDDEN}.`);
    });

  test.each(ESCAPED_FORMS)('is not in the raw JSON, its names or its ' +
    'values, %s', async (_, sent) => {
    const { raw } = await processWith(ESCAPED_KEY, clientOf(
      async () => `{"device":{"a":"is ${sent}.", "b" : 1.50,` +
        `"${sent}":[null,"${sent}"]}}`));
    expect(raw).toBe(`{"device":{"a":"is ${HIDDEN}.", "b" : 1.50,` +
      `"${HIDDEN}":[null,"${HIDDEN}"]}}`);
  });

  test('is not in the properties or the evidence keys discovery gives',
    async () => {
      const [, sent] = ESCAPED_FORMS[1];
      const client = new MockRequestClient();
      client.post = async () => '{"Products":{"device":{"Properties":[' +
        `{"Name":"IsMobile","Type":"${sent}"}]}}}`;
      client.get = async () => `["header.user-agent","query.${sent}"]`;
      const engine = new CloudRequestEngine({
        resourceKey: RESOURCE, licenseKey: ESCAPED_KEY, requestClient: client
      });
      await engine.ready();
      expect(engine.flowElementProperties.device.ismobile.type).toBe(HIDDEN);
      expect(engine.evidenceKeyFilter.list).toContain(`query.${HIDDEN}`);
      expect(shown(engine.getDiscoveryState())).not.toContain('Tz7W');
    });

  test('is found with a space written as a plus', async () => {
    const { errors } = await processWith('AB CD/EF GH12', clientOf(
      async () => '{"errors":["Not AB+CD%2FEF%20GH12."]}'));
    expect(errors[0].message).toBe(`Not ${HIDDEN}.`);
  });
});

test('a license key in member names is hidden', async () => {
  const names = (key) => '{' + Array.from({ length: 20 },
    (_, i) => `"${key} ${i}":${i}`).join() + '}';
  const { raw } = await processWith(ESCAPED_KEY, clientOf(
    async () => names(ESCAPED_FORMS[1][1])));
  expect(raw).toBe(names(HIDDEN));
});

test('what is written in place of the license key stays as it is', () => {
  const { engine } = build(ANSWERS[0][1]);
  for (const sealed of ['hidden', '[', 'd]']) {
    expect(engine.hideSecrets(`Refused ${KEY}.`, [sealed]))
      .toBe(`Refused ${HIDDEN}.`);
  }
});

describe('a license key of digits', () => {
  const DIGITS = '90071992547409931234';

  test('is hidden where it is written as a number', async () => {
    const { raw } = await processWith(DIGITS, clientOf(
      async () => `{"device":{"a":${DIGITS},"b":[ 12.0,${DIGITS}]}}`));
    expect(raw).toBe(
      `{"device":{"a":"${HIDDEN}","b":[ 12.0,"${HIDDEN}"]}}`);
  });

  test('is hidden where an error or a warning is a number, and another ' +
    'number keeps its digits', async () => {
    const other = '12345678901234567890123';
    const { errors, logs } = await processWith(DIGITS, clientOf(
      async () => `{"warnings":[${DIGITS}],"errors":[${DIGITS},${other}]}`));
    expect(errors.map((error) => error.message)).toEqual([HIDDEN, other]);
    expect(logs).toContain(HIDDEN);
    expect(shown([errors, logs])).not.toContain('9007');
  });
});

test('an answer with nothing to hide keeps every byte', async () => {
  const body = '{ "device" : {"a":"x\\u002By\\/z","b":1.50e3,\n' +
    '"n":12345678901234567890,"c":"%41+ é \\ud83d\\ude00","c":null} }';
  const { raw } = await processWith(ESCAPED_KEY, clientOf(async () => body));
  expect(raw).toBe(body);
});

describe('the headers of a CloudRequestError', () => {
  test.each([500, 302])('have the license key hidden in each part, for a %d',
    async (statusCode) => {
      const { errors } = await processWith(ESCAPED_KEY, clientOf(
        () => Promise.reject(Object.assign(new Error('failed'), {
          statusCode,
          headers: {
            ['x-' + ESCAPED_KEY.toLowerCase()]: '1',
            'x-escaped': ESCAPED_FORMS[1][1],
            'x-list': ['a', encodeURIComponent(ESCAPED_KEY)],
            age: 5
          },
          content: ''
        }))));
      expect(errors[0].httpStatusCode).toBe(statusCode);
      expect(errors[0].responseHeaders).toEqual({
        ['x-' + HIDDEN]: '1', 'x-escaped': HIDDEN, 'x-list': ['a', HIDDEN], age: 5
      });
    });
});

describe('a request client that throws', () => {
  const failure = () => {
    const held = {
      cause: new Error(`with ${ESCAPED_KEY}`),
      config: { data: ESCAPED_KEY }
    };
    return [Object.assign(
      new TypeError(`Refused ${encodeURIComponent(ESCAPED_KEY)}`), held), held];
  };

  test('before it sends gives its own error, with the key left out of the ' +
    'message and the stack', async () => {
    for (const timeoutSeconds of [2, 0]) {
      const [thrown, held] = failure();
      const { errors } = await processWith(ESCAPED_KEY,
        clientOf(() => { throw thrown; }), { timeoutSeconds });
      expect(errors).toHaveLength(1);
      expect(errors[0]).toBe(thrown);
      expect(thrown.message).toBe(`Refused ${HIDDEN}`);
      expect(thrown.stack).toContain(`TypeError: Refused ${HIDDEN}\n`);
      expect(thrown.cause).toBe(held.cause);
      expect(held.cause.message).toBe(`with ${ESCAPED_KEY}`);
      expect(thrown.config).toBe(held.config);
      expect(held.config).toEqual({ data: ESCAPED_KEY });
    }
  });

  test('later gives an error of the engine, with no key in it',
    async () => {
      const { errors, logs } = await processWith(ESCAPED_KEY,
        clientOf(() => Promise.reject(failure()[0])));
      expect(errors[0]).toHaveProperty('name', 'CloudRequestError');
      expect(shown([errors, logs])).not.toMatch(/Tz7W|m4Rb/);
    });

  test('gives its own error as it was where there is no key in it',
    async () => {
      const thrown = Object.assign(new TypeError('Refused'),
        { cause: new Error('no route'), config: { url: 'x' } });
      const before = Object.getOwnPropertyDescriptors(thrown);
      const { errors } = await processWith(ESCAPED_KEY,
        clientOf(() => { throw thrown; }));
      expect(errors[0]).toBe(thrown);
      expect(Object.getOwnPropertyDescriptors(thrown)).toEqual(before);
    });
});

test.each([
  ['an error', (text) => new TypeError(text)],
  ['a frozen error', (text) => Object.freeze(new TypeError(text))],
  ['a DOMException', (text) => new DOMException(text, 'AbortError')],
  ['a string', (text) => text]
])('a failed discovery is logged as text without the key, for %s',
  async (_, make) => {
    const failure = make(`Refused ${ESCAPED_KEY}`);
    if (Object.isExtensible(failure)) {
      failure.config = { data: ESCAPED_KEY };
    }
    const refuse = () => { throw failure; };
    const engine = new CloudRequestEngine({
      resourceKey: RESOURCE,
      licenseKey: ESCAPED_KEY,
      requestClient: { get: refuse, post: refuse }
    });
    // A second engine, which adds no error of its own for the first's.
    const device = new CloudEngine();
    device.dataKey = 'device';
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(engine).add(device).build();
    const entries = [];
    pipeline.on('error', (entry) => entries.push(entry));
    await engine.ready().catch(() => {});
    await pipeline.createFlowData().process().catch(() => {});

    expect(entries.length).toBeGreaterThan(1);
    for (const entry of entries) {
      const text = typeof entry === 'string' ? entry : entry.message;
      expect(typeof text).toBe('string');
      expect(text).toContain(`Refused ${HIDDEN}`);
    }
    expect(entries.filter((entry) => /processing of cloud/.test(entry)))
      .toHaveLength(1);
    expect(entries.filter((entry) => /processing of device/.test(entry)))
      .toEqual([]);
    expect(shown(entries)).not.toMatch(/Tz7W|m4Rb/);
  });

test('a discovery failing with an error without text is logged', async () => {
  const refuse = () => { throw Object.create(null); };
  const engine = new CloudRequestEngine({
    resourceKey: RESOURCE,
    licenseKey: KEY,
    requestClient: { get: refuse, post: refuse }
  });
  const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(engine).build();
  const entries = [];
  pipeline.on('error', (entry) => entries.push(entry));
  await expect(engine.ready()).rejects.toBeDefined();
  for (let i = 0; i < 2; i++) {
    await expect(pipeline.createFlowData().process())
      .rejects.toHaveProperty('name', 'AggregateError');
  }
  expect(shown(entries)).toContain('An error that has no text.');
});

test('the license key of an engine is not enumerable, and can be read',
  () => {
    const engine = new CloudRequestEngine({
      resourceKey: RESOURCE,
      licenseKey: KEY,
      requestClient: new MockRequestClient()
    });
    expect(engine.licenseKey).toBe(KEY);
    expect(util.inspect(engine, { depth: null })).not.toContain(KEY);
    expect(Object.keys(engine)).not.toContain('licenseKey');
  });

// The two packages do not depend on each other, so each has its own copy.
test('hiding.js is the same as the copy in the 51Did package', () => {
  const read = (...names) => fs.readFileSync(
    path.join(__dirname, '..', ...names), 'utf8');
  expect(read('hiding.js') ===
    read('..', 'fiftyone.pipeline.did', 'internal', 'hiding.js')).toBe(true);
});

test('the value of a License Key parameter is left out of a text with no ' +
  'other value in it, and hideInJson looks for the keys given', () => {
  const text = 'no license=ABCD9876, licenceKeys=EF-GH. there';
  for (const others of [[], ['another value, one that is not in this text.']]) {
    expect(hiding.hiderOf([], others, '[hidden]')(text))
      .toBe('no license=[hidden], licenceKeys=[hidden]. there');
  }
  const answer = JSON.stringify({ text, key: 'aKey' });
  expect(hiding.hideInJson(answer, ['aKey'], '[hidden]'))
    .toBe(answer.replace('aKey', '[hidden]'));
});

test('a License Key parameter left out already stays as it is', () => {
  const text = 'no license=(hidden), licenseKeys=[hidden] (license=(hidden))';
  for (const [hidden, other] of [
    ['[hidden]', '(hidden)'], ['(hidden)', '[hidden]']
  ]) {
    expect(hiding.hiderOf([], ['e value'], hidden)(text)).toBe(text);
    // A value that only starts with one is a value.
    expect(hiding.hiderOf([], [], hidden)(`license=${other}more`))
      .toBe(`license=${hidden}`);
  }
});

test.each([
  ['[hidden]', '[hidden]'], ['[hidden]', '(hidden)'],
  ['(hidden)', '[hidden]'], ['(hidden)', '(hidden)']
])('a License Key parameter that goes on after a part left out is left out ' +
  'whole (%s, %s)', (hidden, before) => {
  for (const others of [[], ['zz']]) {
    const hide = hiding.hiderOf([], others, hidden);
    const name = 'license=';
    for (const more of [
      ',more', '.more', 'more', ')more', ',a' + before + 'b', ',' + before + 'b'
    ]) {
      const shown = hide(`license=${before}${more}&y=1`);
      expect(shown.startsWith(name)).toBe(true);
      expect(shown.slice(name.length).split(hidden).join(''))
        .toMatch(/^,?&y=1$/);
    }
    for (const end of ['', '.', ', and', ')', '}', '"', '&a=b']) {
      expect(hide(`license=${before}${end}`)).toBe(name + before + end);
    }
  }
  expect(hiding.hiderOf([], [], hidden)(`license=${before},more x`))
    .toBe(`license=${hidden} x`);
  expect(hiding.hideInText(`license=${before}.more x`, [], [], hidden))
    .toBe(`license=${hidden} x`);
});

test('parseMessages throws a SyntaxError for text that is not JSON', () => {
  expect(() => hiding.parseMessages('{"a":1,"b')).toThrow(SyntaxError);
});
