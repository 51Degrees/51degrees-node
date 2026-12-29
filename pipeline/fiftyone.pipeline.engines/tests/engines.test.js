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

// Letter case folded inside getInternal rather than in the second look isn't
// in the count above, so this counts the calls that fold it.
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

test('a dictionary read looks at its contents once', () => {
  const looks = [];
  const count = (name) => (target, ...args) => {
    looks.push(name);
    return Reflect[name](target, ...args);
  };
  const contents = new Proxy({ one: 1, two: 2 }, {
    get: count('get'),
    has: count('has'),
    ownKeys: count('ownKeys'),
    getOwnPropertyDescriptor: count('getOwnPropertyDescriptor')
  });
  const data = new AspectDataDictionary({
    flowElement: { dataKey: 'looks' },
    contents
  });
  looks.length = 0;
  expect(data.get('one')).toBe(1);
  expect(looks).toEqual(['get']);
});

// The most getInternal may cost, as a multiple of the plain read below. Both
// are measured in the CPU time this process uses, so the time it waits for a
// processor on a busy machine isn't counted. With nothing wrong the multiple
// was between 0.9 and 4.8 on Linux and macOS. It depends on what ran before in
// the process and on coverage, so the limit leaves room for both.
const READ_COST_LIMIT = 15;
// Each side reads until its CPU time has moved this far, and the time per read
// is compared. Windows counts CPU time in steps of about 16 ms, so this is
// many steps, however fast the machine is.
const READ_CPU_MS = 300;
const READS_PER_LOOK = 100000;
const READ_COST_TIMEOUT_MS = 300000;

test('a dictionary read does little more than a plain read', () => {
  const data = { _contents: { one: 1, two: 2, noCache: false } };
  const plainRead = function (key) {
    return this._contents[key];
  };
  let sum = 0;
  let reads = 0;
  const nsPerRead = (read) => {
    const start = process.cpuUsage();
    const before = reads;
    let cpuMs = 0;
    while (cpuMs < READ_CPU_MS) {
      for (let i = 0; i < READS_PER_LOOK; i++) {
        sum += read.call(data, 'one');
      }
      reads += READS_PER_LOOK;
      const used = process.cpuUsage(start);
      cpuMs = (used.user + used.system) / 1e3;
    }
    return cpuMs * 1e6 / (reads - before);
  };
  const { getInternal } = AspectDataDictionary.prototype;
  nsPerRead(plainRead);
  nsPerRead(getInternal);

  // Each side goes first once, so that neither gains from the order.
  let plainNs = nsPerRead(plainRead);
  let readNs = nsPerRead(getInternal);
  readNs += nsPerRead(getInternal);
  plainNs += nsPerRead(plainRead);
  const multiple = readNs / plainNs;
  process.stdout.write(`READ_COST read ${(readNs / 2).toFixed(1)} ns plain ` +
    `${(plainNs / 2).toFixed(1)} ns multiple ${multiple.toFixed(2)} ` +
    `node ${process.version} ${process.platform} ${process.arch}\n`);
  expect(sum).toBe(reads);
  expect(multiple).toBeLessThan(READ_COST_LIMIT);
}, READ_COST_TIMEOUT_MS);
