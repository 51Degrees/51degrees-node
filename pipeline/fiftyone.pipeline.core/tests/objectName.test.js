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

// Checks that the client side object can be given a different name, from
// the builder's options and from the page request's evidence, and that a
// name which is not a valid JavaScript identifier is never written into the
// script. The rendered script is parsed, and then run against a minimal
// stand in for the browser, so no browser is needed.

const vm = require('vm');
const core = require('fiftyone.pipeline.core');

const objectNameKey = core.Constants.evidenceObjectName;

// An element whose values appear in the script's payload as device.ismobile,
// so the test can read a value back through the renamed object.
const deviceElement = new core.FlowElement({
  dataKey: 'device',
  properties: {
    ismobile: {
      type: 'bool'
    }
  },
  processInternal: function (flowData) {
    const data = new core.ElementDataDictionary({
      flowElement: this,
      contents: { ismobile: true }
    });
    flowData.setElementData(data);
  }
});

/**
 * Builds a pipeline, processes it with the evidence given and returns the
 * rendered script along with any warnings the pipeline logged.
 *
 * @param {object} builderSettings options for the JavaScript builder
 * @param {object} evidence evidence to add before processing
 * @returns {Promise<{script: string, warnings: Array}>} the script
 */
async function render (builderSettings, evidence) {
  const pipeline = new core.PipelineBuilder({
    javascriptBuilderSettings: { minify: false, ...builderSettings }
  })
    .add(deviceElement)
    .build();
  const warnings = [];
  pipeline.on('warn', message => warnings.push(message));
  const flowData = pipeline.createFlowData();
  for (const key in evidence) {
    flowData.evidence.add(key, evidence[key]);
  }
  await flowData.process();
  return { script: flowData.javascriptbuilder.javascript, warnings };
}

/**
 * Parses the script as a classic script without running it, which is how a
 * browser loads it. Throws a SyntaxError if it does not parse.
 *
 * @param {string} script the rendered script
 * @returns {vm.Script} the compiled script
 */
function parse (script) {
  return new vm.Script(script, { filename: 'JavaScriptResource.js' });
}

/**
 * Runs the script in a new context holding only a minimal window, document
 * and session storage, and returns that context, which is also the window.
 *
 * @param {string} script the rendered script
 * @returns {object} the global object the script ran in
 */
function run (script) {
  const stored = {};
  const sessionStorage = {
    get length () { return Object.keys(stored).length; },
    key: i => Object.keys(stored)[i] ?? null,
    getItem: k => (k in stored ? stored[k] : null),
    setItem: (k, v) => { stored[k] = String(v); },
    removeItem: k => { delete stored[k]; }
  };
  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    document: { cookie: '' },
    sessionStorage,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const context = vm.createContext(sandbox);
  // The script refers to the global object as window, as it is in a browser,
  // so a top level var is also a property of window.
  context.window = context;
  vm.runInContext(script, context, { filename: 'JavaScriptResource.js' });
  return context;
}

/**
 * Three of the places the script writes its object name as code, which a
 * name that was refused must not reach.
 *
 * @param {string} name the refused name
 * @returns {Array<string>} the text each place would hold
 */
function namedInCode (name) {
  return ['var ' + name, 'var sessionKey = "' + name + '"',
    'window["' + name + 'Evidence"]'];
}

/**
 * Asserts that the script uses the name given everywhere the name is
 * written, that it parses, and that the object works once the script has
 * run.
 *
 * @param {string} script the rendered script
 * @param {string} name the name the object is expected to have
 */
function expectWorkingObject (script, name) {
  expect(script).toMatch(new RegExp('var ' + name + ' = new ' +
    'fiftyoneDegreesManager\\(\\);'));
  if (name !== 'fod') {
    expect(script).not.toMatch(/var fod\b/);
  }
  expect(script).toContain('var sessionKey = "' + name + '";');
  expect(script).toContain('window["' + name + 'Evidence"]');

  expect(() => parse(script)).not.toThrow();

  const window = run(script);
  const obj = window[name];
  expect(obj).toBeDefined();
  expect(typeof obj.complete).toBe('function');
  expect(typeof obj.onChange).toBe('function');
  expect(typeof obj.refresh).toBe('function');
  expect(obj.device.ismobile).toBe(true);
}

// The names the specification refuses that are not reserved words of the
// language, being eval, arguments, and the properties of the browser's
// Window object that a top level var cannot replace or that navigate the
// page away.
const refusedNames = [
  'eval', 'arguments', 'window', 'document', 'top', 'name', 'status',
  'history', 'navigator', 'closed', 'location', 'frameElement',
  'isSecureContext', 'crossOriginIsolated', 'trustedTypes', 'crypto',
  'indexedDB', 'localStorage', 'sessionStorage', 'caches', 'cookieStore',
  'speechSynthesis', 'styleMedia', 'crashReport', 'credentialless',
  'customElements', 'documentPictureInPicture', 'fence', 'launchQueue',
  'originAgentCluster'
];

// Window properties that a top level var can replace, so the names stay
// allowed, and near misses of refused names.
const allowedNames = [
  'self', 'frames', 'parent', 'opener', 'length', 'windows', 'Window',
  'cachesX'
];

describe('JavaScript builder object name', () => {
  test('a name set in the options is used throughout the script',
    async () => {
      const { script } = await render({ objName: 'myFod' }, {});
      expectWorkingObject(script, 'myFod');
    });

  test('a name given in evidence is used throughout the script',
    async () => {
      const { script, warnings } = await render({}, {
        [objectNameKey]: 'myFod'
      });
      expectWorkingObject(script, 'myFod');
      expect(warnings).toEqual([]);
    });

  // The last argument is text that would only be in the script if the
  // requested name had been written into it as code. Mustache escapes quotes
  // and slashes, so the escaped forms are listed as well as the raw ones.
  // The query evidence, the requested name with it, is also in the script's
  // parameters as an encoded string, which is data and not code.
  test.each([
    ['a separator', 'a;b//', ['a;b', 'var a;']],
    ['a leading digit', '9bad', namedInCode('9bad')],
    ['a quote', 'x"y', ['x"y', 'x&quot;y', 'var x&', 'var x"']],
    ['nothing', '', ['var  =']],
    ['a reserved word', 'class', ['var class']],
    ['the script\'s constructor name', 'fiftyoneDegreesManager',
      ['var fiftyoneDegreesManager']]
  ])('a name in evidence with %s is ignored with a warning',
    async (description, name, absent) => {
      const { script, warnings } = await render({}, {
        [objectNameKey]: name
      });
      expectWorkingObject(script, 'fod');
      for (const text of absent) {
        expect(script).not.toContain(text);
      }
      expect(script.match(/new fiftyoneDegreesManager\(\)/g).length)
        .toBe(1);
      expect(warnings.length).toBe(1);
      expect(warnings[0]).toContain('not a valid JavaScript identifier');
    });

  test('an invalid name in evidence falls back to the configured name',
    async () => {
      const { script } = await render({ objName: 'myFod' }, {
        [objectNameKey]: '9bad'
      });
      expectWorkingObject(script, 'myFod');
      for (const text of namedInCode('9bad')) {
        expect(script).not.toContain(text);
      }
    });

  test.each([
    ['nothing at all', {}],
    ['null', { objName: null }]
  ])('a name of %s means the default name', async (description, settings) => {
    const { script } = await render(settings, {});
    expectWorkingObject(script, 'fod');
  });

  test.each([
    ['a separator', 'a;b'],
    ['a leading digit', '9bad'],
    ['a quote', 'x"y'],
    ['nothing', ''],
    ['a reserved word', 'var'],
    ['the script\'s constructor name', 'fiftyoneDegreesManager'],
    ['a value that is not a string', 5]
  ])('a configured name with %s is refused', (description, name) => {
    expect(() => new core.JavascriptBuilder({ objName: name }))
      .toThrow('objName is invalid');
  });

  test.each(refusedNames)(
    'the name %s in evidence is ignored with a warning',
    async (name) => {
      const { script, warnings } = await render({}, {
        [objectNameKey]: name
      });
      expectWorkingObject(script, 'fod');
      expect(script).not.toMatch(new RegExp('var ' + name +
        ' = new fiftyoneDegreesManager\\(\\);'));
      expect(script.match(/new fiftyoneDegreesManager\(\)/g).length)
        .toBe(1);
      expect(warnings.length).toBe(1);
      expect(warnings[0]).toContain('not a valid JavaScript identifier');
    });

  test.each(refusedNames)('the configured name %s is refused', (name) => {
    expect(() => new core.JavascriptBuilder({ objName: name }))
      .toThrow('objName is invalid');
  });

  test.each(allowedNames)('the name %s is allowed', async (name) => {
    const { script, warnings } = await render({}, {
      [objectNameKey]: name
    });
    expectWorkingObject(script, name);
    expect(warnings).toEqual([]);
    expect(() => new core.JavascriptBuilder({ objName: name }))
      .not.toThrow();
  });
});
