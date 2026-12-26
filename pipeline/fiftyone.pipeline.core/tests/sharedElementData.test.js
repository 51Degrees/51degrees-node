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

const core = require('fiftyone.pipeline.core');

// An element under 'key' that writes one property 'value' into its own data.
const writer = (key, value) => new core.FlowElement({
  dataKey: key,
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: { value }
    }));
  }
});

// An element under 'key' that shares the keys in 'shares' and runs 'action'
// with the flow data while it processes.
const sharer = (key, shares, action) => new core.FlowElement({
  dataKey: key,
  sharedDataKeys: shares,
  processInternal: function (flowData) {
    flowData.setElementData(new core.ElementDataDictionary({
      flowElement: this,
      contents: {}
    }));
    action(flowData);
  }
});

const build = (...elements) => {
  let builder = new core.PipelineBuilder({
    addJavaScriptBuilder: false,
    suppressProcessExceptions: true
  });
  for (const element of elements) {
    builder = builder.add(element);
  }
  return builder.build();
};

// The keys of the errors recorded while the flow data processed.
const errorKeys = (flowData) => Object.keys(flowData.errors);

// The 'value' property of the data under 'key', or undefined if there is no
// data or no value.
const valueOf = (flowData, key) => {
  const data = flowData.tryGet(key);
  if (data === undefined) {
    return undefined;
  }
  try {
    return data.get('value');
  } catch (e) {
    return undefined;
  }
};

describe('An element that shares another element\'s data', () => {
  test('sets a value in the data it shares, read in place of its own', async () => {
    let returned;
    const flowData = build(
      writer('first', '1'),
      sharer('second', ['first'], (data) => {
        returned = data.setValue('first', 'value', 'shared');
      })
    ).createFlowData();
    await flowData.process();

    expect(errorKeys(flowData)).toEqual([]);
    expect(returned).toBe(true);
    expect(valueOf(flowData, 'first')).toBe('shared');
  });

  test('matches the data key ignoring letter case', async () => {
    const flowData = build(
      writer('first', '1'),
      sharer('second', ['FIRST'], (data) => {
        data.setValue('First', 'value', 'shared');
      })
    ).createFlowData();
    await flowData.process();

    expect(errorKeys(flowData)).toEqual([]);
    expect(valueOf(flowData, 'first')).toBe('shared');
  });

  test('cannot set a value in data it does not share', async () => {
    const flowData = build(
      writer('first', '1'),
      sharer('second', ['third'], (data) => {
        data.setValue('first', 'value', 'changed');
      })
    ).createFlowData();
    await flowData.process();

    expect(flowData.errors.second).toBeDefined();
    expect(String(flowData.errors.second)).toContain(
      'neither provides nor shares');
    // The data keeps the value its own element wrote.
    expect(valueOf(flowData, 'first')).toBe('1');
  });

  test('sets nothing where no element added the data it shares', async () => {
    let returned;
    const flowData = build(
      sharer('second', ['first'], (data) => {
        returned = data.setValue('first', 'value', 'shared');
      })
    ).createFlowData();
    await flowData.process();

    expect(returned).toBe(false);
    expect(flowData.errors.second).toBeUndefined();
    expect(valueOf(flowData, 'first')).toBeUndefined();
  });

  test('leaves the data readable through the shortcut and get alike',
    async () => {
      const flowData = build(
        writer('first', '1'),
        sharer('second', ['first'], (data) => {
          data.setValue('first', 'value', 'shared');
        })
      ).createFlowData();
      await flowData.process();

      expect(errorKeys(flowData)).toEqual([]);
      expect(flowData.get('first').get('value')).toBe('shared');
      expect(flowData.first.value).toBe('shared');
    });
});
