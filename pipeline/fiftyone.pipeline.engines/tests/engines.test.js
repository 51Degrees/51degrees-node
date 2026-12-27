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

const path = require('path');

const Engine = require(path.resolve(__dirname, '../engine'));
const PipelineBuilder = require(path.resolve(__dirname, '../../fiftyone.pipeline.core/pipelineBuilder'));
const AspectDataDictionary = require(path.resolve(__dirname, '../aspectDataDictionary'));
const BasicListEvidenceKeyFilter = require(path.resolve(__dirname, '../../fiftyone.pipeline.core/basicListEvidenceKeyFilter'));
const LruCache = require(path.resolve(__dirname, '../lruCache'));

const cache = new LruCache({ size: 1 });

// Flag to test cache

let hasRun = false;

const testEngine = new Engine(
  {
    dataKey: 'testEngine',
    cache,
    restrictedProperties: ['one', 'noCache'],
    evidenceKeyFilter: new BasicListEvidenceKeyFilter(['header.user-agent']),
    properties: {
      one: {
        meta: {
          type: 'int'
        }
      },
      two: {
        meta: {
          type: 'int'
        }
      }
    },
    processInternal: function (flowData) {
      const contents = { one: 1, two: 2 };

      // Check if flowData has been processed before (for cache test)

      contents.noCache = hasRun;

      const data = new AspectDataDictionary(
        { flowElement: this, contents }
      );

      flowData.setElementData(data);

      hasRun = true;
    }
  }
);

// A flow data is processed once, so each test processes one of its own.
const pipeline = new PipelineBuilder().add(testEngine).build();

test('engine process', done => {
  const flowData = pipeline.createFlowData();
  flowData.process().then(function () {
    expect(flowData.get('testEngine').get('one')).toBe(1);

    done();
  });
});

test('restricted properties', done => {
  const flowData = pipeline.createFlowData();
  flowData.process().then(function () {
    try {
      flowData.get('testEngine').get('two');
    } catch (e) {
      expect(e.message).toBe("Property 'two' not found in data for element " +
        "'testEngine'. This is because the property has been excluded when " +
        'configuring the engine.');
    }

    done();
  });
});

test('restricted properties are compared ignoring case', async () => {
  // An engine restricted to a name in the data set's own spelling still
  // gives that property under its lower case key, and still refuses one it
  // was not given.
  expect.assertions(2);
  const engine = new Engine(
    {
      dataKey: 'caseEngine',
      restrictedProperties: ['One'],
      evidenceKeyFilter: new BasicListEvidenceKeyFilter(['header.user-agent']),
      properties: {
        one: { meta: { type: 'int' } },
        two: { meta: { type: 'int' } }
      },
      processInternal: function (flowData) {
        flowData.setElementData(new AspectDataDictionary(
          { flowElement: this, contents: { one: 1, two: 2 } }));
      }
    }
  );
  const caseFlowData = new PipelineBuilder().add(engine).build()
    .createFlowData();
  await caseFlowData.process();
  expect(caseFlowData.get('caseEngine').get('one')).toBe(1);
  try {
    caseFlowData.get('caseEngine').get('two');
  } catch (e) {
    expect(e.message).toBe("Property 'two' not found in data for element " +
      "'caseEngine'. This is because the property has been excluded when " +
      'configuring the engine.');
  }
});

test('missing property service', done => {
  const flowData = pipeline.createFlowData();
  flowData.process().then(function () {
    try {
      flowData.get('testEngine').get('three');
    } catch (e) {
      expect(e.message).toBe("Property 'three' not found in data for element " +
        "'testEngine'. The reason for this is unknown. Please check that " +
        'the aspect and property name are correct.');
    }

    done();
  });
});

test('cache', done => {
  const flowData = pipeline.createFlowData();
  flowData.process().then(function () {
    expect(flowData.get('testEngine').get('noCache')).toBe(false);

    done();
  });
});

// Property names are compared ignoring case, so a key finds its value in any
// letter case, including a key stored in mixed case.
test('a dictionary of aspect data finds a key whatever its letter case', () => {
  const data = new AspectDataDictionary({
    flowElement: { dataKey: 'caseTest' },
    contents: { one: 1, noCache: false }
  });
  expect(data.get('one')).toBe(1);
  expect(data.get('One')).toBe(1);
  expect(data.get('ONE')).toBe(1);
  expect(data.get('noCache')).toBe(false);
  expect(data.get('nocache')).toBe(false);
});

// An element given restricted names without an engine's constructor makes
// its lower case set on the first read and keeps it for later reads.
test('an element restricted without an engine keeps its lower case names',
  () => {
    const flowElement = { dataKey: 'plain', restrictedProperties: ['One'] };
    const data = new AspectDataDictionary(
      { flowElement, contents: { one: 1 } });
    expect(data.get('one')).toBe(1);
    const keys = flowElement.restrictedPropertyKeys;
    expect(keys).toEqual(new Set(['one']));
    expect(data.get('one')).toBe(1);
    expect(flowElement.restrictedPropertyKeys).toBe(keys);
  });

// Counts the reads that had to look past letter case, so what the new read
// costs can be asserted exactly rather than timed.
test('a read that finds its key as given never looks at letter case', () => {
  // The count is held here and not on the dictionary because Element Data
  // hands back a proxy that answers an unknown field by reading a property of
  // that name, and a count of zero is falsy, so a field would be unreadable
  // at the only moment that matters.
  let caseLookups = 0;
  class CountsCaseLookups extends AspectDataDictionary {
    getInternalIgnoringCase (key) {
      caseLookups++;
      return super.getInternalIgnoringCase(key);
    }
  }
  const data = new CountsCaseLookups({
    flowElement: { dataKey: 'caseWork' },
    contents: { one: 1, two: 2, noCache: false }
  });
  expect(data.get('one')).toBe(1);
  expect(data.get('noCache')).toBe(false);
  expect(caseLookups).toBe(0);
  // Only a key that finds nothing as given pays for the second look, and it
  // pays for one.
  expect(data.get('One')).toBe(1);
  expect(caseLookups).toBe(1);
});

// Counts the calls that fold or compare letter case while work runs.
const letterCaseCalls = (work) => {
  let calls = 0;
  const spies = ['toLowerCase', 'toUpperCase', 'toLocaleLowerCase',
    'toLocaleUpperCase', 'localeCompare'].map((name) => {
    const original = String.prototype[name];
    return jest.spyOn(String.prototype, name)
      .mockImplementation(function (...args) {
        calls++;
        return original.apply(this, args);
      });
  });
  try {
    work();
  } finally {
    spies.forEach((spy) => spy.mockRestore());
  }
  return calls;
};

// A read made slower in a way the count above cannot see, such as letter case
// folded inside getInternal rather than in the second look, shows in what the
// read calls. That is the same on every runner, as the time of a read is not.
test('a dictionary read folds no letter case', () => {
  const data = new AspectDataDictionary({
    flowElement: { dataKey: 'work' },
    contents: { one: 1, two: 2, noCache: false }
  });
  expect(letterCaseCalls(() => data.get('one'))).toBe(0);
  expect(letterCaseCalls(() => data.get('noCache'))).toBe(0);
  // The count does see the letter case a second look folds.
  expect(letterCaseCalls(() => data.get('One'))).toBeGreaterThan(0);
});
