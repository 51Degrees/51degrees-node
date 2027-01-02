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

// The IP Intelligence data model says each Property is also exposed as a
// weighted value, whether or not the data file stores it as one.

const path = require('path');
const SwigData = require(path.resolve(__dirname, '..', 'swigData'));
const IpIntelligenceOnPremisePipelineBuilder = require(
  path.resolve(__dirname, '..', 'ipIntelligenceOnPremisePipelineBuilder'));
const testHelper = require('./testHelper');

const TIMEOUT_MS = 60000;
const FULL_RAW_WEIGHT = 65535;

// Stands in for a swig vector of weighted values.
const vectorOf = (values) => ({
  size: () => values.length,
  get: (i) => ({
    getValue: () => values[i],
    getWeight: () => 1 / values.length,
    getShortRawWeight: () => FULL_RAW_WEIGHT / values.length
  })
});

// Stands in for the native results, with one read of weighted values.
const dataFor = (type, read, values) => new SwigData({
  flowElement: {
    dataKey: 'ip',
    properties: { example: { name: 'Example', type } }
  },
  swigResults: {
    [read]: (name) => ({
      hasValue: () => values !== undefined,
      getValue: () => vectorOf(values),
      getNoValueMessage: () => 'no ' + name
    })
  }
});

const STRINGS = 'getValuesAsWeightedStringList';

describe('getWeighted', () => {
  test.each([
    ['string', STRINGS, 'US'],
    ['javascript', STRINGS, 'run()'],
    ['ipaddress', STRINGS, '192.0.2.1'],
    ['bool', 'getValuesAsWeightedBoolList', true],
    ['int', 'getValuesAsWeightedIntegerList', 64500],
    ['single', 'getValuesAsWeightedDoubleList', 1.5],
    ['double', 'getValuesAsWeightedDoubleList', 1.5],
    ['wkb', 'getValuesAsWeightedWKTStringList', 'POINT(2 4)'],
    ['wkbr', 'getValuesAsWeightedWKTStringList', 'POINT(2 4)'],
    ['weightedstring', STRINGS, 'US'],
    ['weightedbool', 'getValuesAsWeightedBoolList', false],
    ['weightedint', 'getValuesAsWeightedIntegerList', 64500],
    ['weightedwkb', 'getValuesAsWeightedWKTStringList', 'POINT(2 4)']
  ])('gives a Property of type %s as weighted values', (type, read, value) => {
    expect(dataFor(type, read, [value]).getWeighted('example').value)
      .toEqual([{ value, weight: 1, rawWeight: FULL_RAW_WEIGHT }]);
  });

  test('gives each value of a list with its own weight', () => {
    expect(dataFor('string[]', STRINGS, ['a', 'b', 'c'])
      .getWeighted('example').value.map((item) => item.value))
      .toEqual(['a', 'b', 'c']);
  });

  test('finds a Property whatever the letter case of its name', () => {
    const data = dataFor('string', STRINGS, ['US']);
    expect(data.getWeighted('EXAMPLE').value[0].value).toBe('US');
  });

  // Every object has these names, and no Property does.
  test.each(['constructor', 'CONSTRUCTOR', '__proto__', 'toString'])(
    'gives the reason %s is missing, as for any other name', (name) => {
      const message = (key) => {
        try {
          dataFor('string', STRINGS, ['US']).getWeighted(key);
        } catch (e) {
          return e.message.split(key).join('<name>');
        }
        return undefined;
      };

      expect(message('notaproperty')).toContain('<name>');
      expect(message(name)).toBe(message('notaproperty'));
    });

  test('says why there is no value', () => {
    const read = dataFor('string', STRINGS, undefined).getWeighted('example');
    expect(read.hasValue).toBe(false);
    expect(read.noValueMessage).toBe('no Example');
  });
});

describe('getWeighted on a data file', () => {
  let pipeline;
  let data;

  beforeAll(async () => {
    pipeline = new IpIntelligenceOnPremisePipelineBuilder({
      performanceProfile: 'LowMemory',
      dataFile: testHelper.getTestDataFile(),
      autoUpdate: false,
      shareUsage: false
    }).build();
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('query.client-ip', '8.8.8.8');
    await flowData.process();
    data = flowData.ip;
  }, TIMEOUT_MS);

  test('gives every Property, with the value get gives', () => {
    const names = Object.keys(data.flowElement.properties);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) {
      const single = data.get(name);
      const weighted = data.getWeighted(name);
      expect([name, weighted.hasValue]).toEqual([name, single.hasValue]);
      if (single.hasValue === false) {
        expect(weighted.noValueMessage).toBe(single.noValueMessage);
      } else if (Array.isArray(single.value)) {
        expect(weighted.value).toEqual(single.value);
      } else {
        expect([name, weighted.value]).toEqual([name, [{
          value: single.value, weight: 1, rawWeight: FULL_RAW_WEIGHT
        }]]);
      }
    }
  });

  test('gives a missing Property the reason get gives', () => {
    const message = (read) => {
      try {
        read();
      } catch (e) {
        return e.message;
      }
      return undefined;
    };
    const expected = message(() => data.get('notaproperty'));
    expect(expected).toEqual(expect.any(String));
    expect(message(() => data.getWeighted('notaproperty'))).toBe(expected);
  });
});
