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

// With minify on, which is the default, the JavaScript Builder gives its
// script minified (javascript-builder.md lines 112 to 114 and 357). It is
// shorter than the script with minify off and does the same.

const vm = require('vm');
const core = require('..');

const SEALED = 'text</script><!-- \u2028 end';

// An element whose Property has the characters that end a script element.
class Example extends core.FlowElement {
  constructor () {
    super({
      dataKey: 'example',
      properties: { text: { name: 'text', type: 'string' } },
      evidenceKeyFilter: new core.BasicListEvidenceKeyFilter(['query.colour'])
    });
  }

  processInternal (flowData) {
    flowData.setElementData(new core.ElementDataDictionary(
      { flowElement: this, contents: { text: SEALED } }));
  }
}

/**
 * The script the JavaScript Builder gives for one Flow Data.
 *
 * @param {object} [settings] the JavaScript Builder's settings
 * @param {object} [evidence] the evidence
 * @returns {Promise<string>} the script
 */
const scriptFor = async (settings = {}, evidence = {}) => {
  const pipeline = new core.PipelineBuilder({
    javascriptBuilderSettings: settings
  }).add(new Example()).build();
  const flowData = pipeline.createFlowData();
  for (const [key, value] of Object.entries(evidence)) {
    flowData.evidence.add(key, value);
  }
  await flowData.process();
  return flowData.get('javascriptbuilder').get('javascript');
};

/**
 * Runs a script in a page that has the least it needs, and gives what the
 * page can see of it.
 *
 * @param {string} script the script
 * @param {string} name the name of the script's object
 * @returns {object} what the object holds and the requests it made
 */
const run = (script, name) => {
  const requests = [];
  const storage = () => {
    const items = {};
    return {
      getItem: (key) => key in items ? items[key] : null,
      setItem: (key, value) => { items[key] = String(value); },
      removeItem: (key) => { delete items[key]; }
    };
  };
  class XMLHttpRequest {
    open (method, url) { this.request = { method, url }; }
    setRequestHeader () {}
    send (body) { requests.push({ ...this.request, body }); }
  }
  XMLHttpRequest.prototype.withCredentials = true;
  const page = {
    // Without an endpoint a refresh only logs that it does nothing.
    console: { log: () => {}, warn: () => {}, error: () => {} },
    XMLHttpRequest,
    sessionStorage: storage(),
    localStorage: storage(),
    document: { cookie: '', addEventListener: () => {}, readyState: 'complete' },
    navigator: {},
    location: { protocol: 'https:' },
    setTimeout: () => {},
    addEventListener: () => {}
  };
  page.window = page;
  vm.runInNewContext(script, page);
  const object = page[name];
  // Asks the endpoint for new values, where there is one.
  object.refresh();
  return {
    text: object.example.text,
    id: object.sessionId,
    sequence: object.sequence.sequence,
    requests: JSON.parse(JSON.stringify(requests))
  };
};

afterEach(() => {
  jest.restoreAllMocks();
});

test('the script is minified unless minify is off', async () => {
  const plain = await scriptFor({ minify: false });
  const minified = await scriptFor();
  expect(minified.length).toBeLessThan(plain.length / 2);
  expect(await scriptFor({ minify: true })).toHaveLength(minified.length);
});

test.each([
  ['with no endpoint', {}, {}, 'fod'],
  ['with an endpoint', { endPoint: '/json', host: 'a.example' }, {}, 'fod'],
  ['with cookies off', { enableCookies: false }, {}, 'fod'],
  ['with a name a minified variable could have', { objName: 'e' }, {}, 'e'],
  ['with evidence', { endPoint: '/json', host: 'a.example' }, {
    'query.colour': 'blue & "green"',
    'query.session-id': 'abc-123',
    'query.sequence': '4',
    'query.fod-js-object-name': '$named'
  }, '$named']
])('the minified script does what the script does, %s',
  async (name, settings, evidence, object) => {
    const session = { 'query.session-id': 'same', ...evidence };
    const plain = run(
      await scriptFor({ ...settings, minify: false }, session), object);
    const minified = run(await scriptFor(settings, session), object);
    expect(minified).toEqual(plain);
    expect(minified.text).toBe(SEALED);
    expect(minified.id).toBe(session['query.session-id']);
    // A script with an endpoint sends the evidence to it.
    expect(minified.requests).toHaveLength(settings.endPoint ? 1 : 0);
    minified.requests.forEach((request) => {
      expect(request.url).toBe('https://a.example/json');
      expect(new URLSearchParams(request.body).get('colour'))
        .toBe(evidence['query.colour'] || null);
    });
  });

test('one request has nothing of another', async () => {
  const settings = { endPoint: '/json', host: 'a.example' };
  const first = await scriptFor(settings, {
    'query.session-id': 'first-id', 'query.colour': 'crimson'
  });
  const second = await scriptFor(settings, { 'query.session-id': 'second-id' });
  expect(first).toContain('first-id');
  expect(first).toContain('crimson');
  expect(second).not.toMatch(/first-id|crimson/);
  expect(second).toContain('second-id');
  expect(first + second).not.toContain('Placeholder');
});

test('the minified script can be put in a script element', async () => {
  const script = await scriptFor();
  expect(script).not.toMatch(/<\/script|<!--|[\u2028\u2029]/i);
});

test('a script is minified once, and given as it is where that fails',
  async () => {
    jest.resetModules();
    const minify = jest.spyOn(require('uglify-js'), 'minify');
    const fresh = require('..');
    const pipeline = new fresh.PipelineBuilder().build();
    const log = [];
    pipeline.on('warn', (message) => log.push(message));
    const give = async () => {
      const flowData = pipeline.createFlowData();
      await flowData.process();
      return flowData.get('javascriptbuilder').get('javascript');
    };
    const minified = await give();
    await give();
    expect(minify).toHaveBeenCalledTimes(1);

    jest.resetModules();
    jest.spyOn(require('uglify-js'), 'minify')
      .mockReturnValue({ error: new Error('cannot minify') });
    const failing = new (require('..').PipelineBuilder)().build();
    failing.on('warn', (message) => log.push(message));
    const flowData = failing.createFlowData();
    await flowData.process();
    expect(flowData.get('javascriptbuilder').get('javascript').length)
      .toBeGreaterThan(minified.length);
    expect(log.join()).toContain('cannot minify');
  });
