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

const util = require('util');
const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudEngine = require('../cloudEngine');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');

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

// A sealed result comes from the browser, so it can be anything. Each of these
// takes about 0.2 seconds, and the limit leaves room for a busy machine.
describe('a license key beside a sealed result of a million characters', () => {
  const HALF = 500000;
  test.each([
    ['letters', 'Ab1.'.repeat(HALF / 2)],
    ['characters an expression escapes', '+'.repeat(2 * HALF)],
    ['one that nearly matches everywhere',
      'a'.repeat(HALF) + 'b' + 'a'.repeat(HALF - 1)]
  ])('is hidden with it, in good time: %s', (_, sealed) => {
    const { engine } = build(ANSWERS[0][1]);
    const almost = 'a'.repeat(2 * HALF);
    const started = Date.now();

    const text = engine.hideSecrets(
      `${KEY.toLowerCase()} ${sealed} ${almost}`, [sealed]);

    expect(Date.now() - started).toBeLessThan(5000);
    // Compared first, so a failure does not print the whole text.
    expect(text === `${HIDDEN} ${HIDDEN} ${almost}`).toBe(true);
  }, 30000);
});

// A page can guess the words around the key in the cloud's answer, and send
// them with part of the key as its sealed result.
describe('a sealed result that overlaps the license key in an answer', () => {
  const AFTER = ' for this account of yours, sorry';
  test.each([
    ['its end', KEY.slice(-1) + AFTER, 'The license key ' + HIDDEN],
    ['its start', 'The license key ' + KEY.slice(0, 1), HIDDEN + AFTER],
    ['its middle', KEY.slice(4, 12), 'The license key ' + HIDDEN + AFTER],
    ['nothing, but touches it', AFTER, 'The license key ' + HIDDEN]
  ])('leaves no part of the key: %s', (_, sealed, shown) => {
    const { engine } = build(ANSWERS[0][1]);
    expect(engine.hideSecrets('The license key ' + KEY + AFTER, [sealed]))
      .toBe(shown);
  });

  test('hides a key that overlaps itself', () => {
    const { engine } = build(ANSWERS[0][1]);
    expect(engine.hideSecrets('is abcabcabc.', ['abcabc']))
      .toBe('is ' + HIDDEN + '.');
  });
});
