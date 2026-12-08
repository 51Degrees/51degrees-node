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
 * The scripts built into the package, which are the scripts folder of the
 * derived-properties submodule.
 */

const fs = require('fs');
const path = require('path');
const pkg = require('..');
const { SUBMODULE, SourceElement, pipelineOf } = require('./helpers');

const SCRIPTS = path.join(SUBMODULE, 'scripts');

test('the built in scripts are the scripts of the submodule', () => {
  const files = fs.readdirSync(SCRIPTS)
    .filter(file => /\.(ya?ml|json)$/i.test(file))
    .map(file => path.basename(file, path.extname(file)))
    .sort();
  expect(files.length).toBeGreaterThan(0);
  expect(pkg.builtInScriptNames()).toEqual(files);
});

test('the package carries the scripts and only the scripts', () => {
  const manifest = require('../package.json');
  expect(manifest.files).toContain('derived-properties/scripts/');
  expect(manifest.files.filter(file => file.startsWith('derived-properties')))
    .toEqual(['derived-properties/scripts/']);
});

test('every built in script has the shared cases', () => {
  for (const name of pkg.builtInScriptNames()) {
    expect(fs.existsSync(path.join(SUBMODULE, 'tests', `${name}.cases.yaml`)))
      .toBe(true);
  }
});

test('one element runs every built in script', () => {
  const builder = new pkg.DerivedPropertyElementBuilder();
  for (const name of pkg.builtInScriptNames()) {
    builder.addBuiltInScript(name);
  }
  const element = builder.build();
  expect(element.scripts.map(script => script.name))
    .toEqual(pkg.builtInScriptNames());
  expect(element.scripts.map(script => script.source))
    .toEqual(pkg.builtInScriptNames().map(name => `built in ${name}`));
});

test('built in names ignore case', () => {
  const element = new pkg.DerivedPropertyElementBuilder()
    .addBuiltInScript('humanCONFIDENCE')
    .build();
  expect(element.scripts[0].name).toBe('HumanConfidence');
});

test('an unknown built in script names the ones there are', () => {
  expect(() => new pkg.DerivedPropertyElementBuilder()
    .addBuiltInScript('Nope')
    .build())
    .toThrow("there is no script called 'Nope' in this package. The " +
      `scripts in this package are ${pkg.builtInScriptNames().join(', ')}. ` +
      'A script from your own environment is added with scriptFiles ' +
      'rather than scripts');
});

// human-confidence.md, "Where the sealed result is not redeemed": nothing in
// a Pipeline of this element redeems a sealed result, with or without a
// Cloud Request Engine, so a request that carries one gives Medium and no
// source, never a High or Low.
describe('HumanConfidence on a request that carries a sealed result', () => {
  const NOTHING_REDEEMS = 'No value: nothing in the Pipeline redeems the ' +
    'sealed result. Add a Cloud Request Engine with a License Key valid for ' +
    'Human Confidence, as the package documentation shows.';

  /**
   * Checks HumanConfidence is Medium and HumanConfidenceSource has no value,
   * with the message that nothing in the Pipeline redeems.
   *
   * @param {object} flowData the processed Flow Data
   */
  const expectNotRedeemed = (flowData) => {
    expect(flowData.derived.humanconfidence.value).toBe('Medium');
    const source = flowData.derived.humanconfidencesource;
    expect(source.hasValue).toBe(false);
    expect(source.noValueMessage).toBe(NOTHING_REDEEMS);
  };

  const run = async (evidence, before = [], settings = {}) => {
    const pipeline = pipelineOf([
      ...before,
      // A crawler, so the request alone gives Low.
      new SourceElement('device', {
        IsCrawler: true,
        HasWebDriver: 'False',
        IsHeadless: false,
        IsVisible: 'True',
        BrowserReleaseYear: 2026,
        BrowserReleaseAge: 1,
        BrowserPreviewYear: 0,
        BrowserPreviewAge: 0
      }),
      new SourceElement('ip', {
        HumanProbability: 9, ConnectionType: 'Broadband'
      }),
      new pkg.DerivedPropertyElementBuilder()
        .addBuiltInScript('HumanConfidence')
        .build()
    ], settings);
    const flowData = pipeline.createFlowData();
    for (const [key, value] of Object.entries(evidence)) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();
    return flowData;
  };

  test('is Medium, with no source and the reason', async () => {
    const flowData = await run({ 'Query.HumanConfidence': 'aSealedResult' });
    expectNotRedeemed(flowData);
    expect(flowData.errors).toEqual({});
  });

  // An element under 'cloud' stands in for the Cloud Request Engine. With
  // one in the Pipeline, nothing here asks it to redeem the sealed result.
  test('is Medium, with no source and the reason, in a Pipeline with a ' +
    'Cloud Request Engine', async () => {
    const flowData = await run({ 'query.humanconfidence': 'aSealedResult' },
      [new SourceElement('cloud', { cloud: '{}' }, { wrap: false })]);
    expectNotRedeemed(flowData);
    expect(flowData.errors).toEqual({});
  });

  // The JSON for the page holds the source's reason where it has no value,
  // and never a level or a source with a value, as the page only ever
  // holds a sealed result and never acts on the source.
  const JSON_SETTINGS = {
    addJavaScriptBuilder: true,
    addJavaScriptBuilderElement: false
  };

  test('gives no source and the reason in the JSON', async () => {
    const flowData = await run({ 'query.humanconfidence': 'aSealedResult' },
      [], JSON_SETTINGS);
    const json = flowData.get('jsonbundler').get('json');
    expect(json.derived).not.toHaveProperty('humanconfidence');
    expect(json.derived).toEqual(expect.objectContaining({
      humanconfidencesource: null,
      humanconfidencesourcenullreason: NOTHING_REDEEMS
    }));
    expect(flowData.errors).toEqual({});
  });

  test('gives no level in the JSON with no sealed result', async () => {
    const flowData = await run({}, [], JSON_SETTINGS);
    expect(flowData.derived.humanconfidence.value).toBe('Low');
    const json = flowData.get('jsonbundler').get('json');
    expect(json.derived).not.toHaveProperty('humanconfidence');
    expect(json.derived).not.toHaveProperty('humanconfidencesource');
    expect(json.derived)
      .not.toHaveProperty('humanconfidencesourcenullreason');
  });

  test.each([
    ['no sealed result', {}],
    ['an empty one', { 'query.humanconfidence': '' }],
    ['one under a header', { 'header.humanconfidence': 'aSealedResult' }]
  ])('is worked out as before with %s', async (name, evidence) => {
    const flowData = await run(evidence);
    expect(flowData.derived.humanconfidence.value).toBe('Low');
  });

  // Empty or only white space, as .NET's String.IsNullOrWhiteSpace has it,
  // is not a sealed result.
  test.each([
    ['one space', ' '],
    ['a tab and a space', '\t '],
    ['.NET white space only',
      String.fromCharCode(0x85, 0xA0, 0x2028, 0x3000)]
  ])('is worked out as with no sealed result for %s', async (name, blank) => {
    const shown = (flowData) => Object.fromEntries(
      ['humanconfidence', 'humanconfidencesource'].map((key) => {
        try {
          return [key, flowData.derived[key].value];
        } catch (error) {
          return [key, { error: error.message }];
        }
      }));
    const none = await run({});
    const flowData = await run({ 'query.humanconfidence': blank });
    expect(shown(flowData)).toEqual(shown(none));
    expect(flowData.derived.humanconfidence.value).toBe('Low');
  });

  test('is Medium with no source for a value .NET does not count as white ' +
    'space', async () => {
    const flowData = await run(
      { 'query.humanconfidence': String.fromCharCode(0xFEFF) });
    expectNotRedeemed(flowData);
  });
});
