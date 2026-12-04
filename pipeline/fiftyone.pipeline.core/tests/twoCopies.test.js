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

// An application can hold two copies of this package, for example where
// one of its dependencies brings its own. An Element Data made from one copy
// and processed by a Pipeline from the other is still waited for, so a read
// after processing has the value.
const core = require('fiftyone.pipeline.core');

let other;
jest.isolateModules(() => {
  other = require('fiftyone.pipeline.core');
});

describe('A lazy property from another copy of the package', () => {
  test('is waited for before processing finishes', async () => {
    let finish;
    const task = new Promise((resolve) => { finish = resolve; });
    const element = new other.FlowElement({
      dataKey: 'lazy',
      processInternal: function (flowData) {
        const data = new other.ElementDataDictionary({
          flowElement: this,
          contents: {}
        });
        data.addLazyProperty('value', task);
        flowData.setElementData(data);
      }
    });
    expect(other.ElementData).not.toBe(core.ElementData);
    const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
      .add(element)
      .build();
    const flowData = pipeline.createFlowData();
    const processing = flowData.process();
    setTimeout(() => finish('worked out'), 10);
    await processing;
    expect(flowData.get('lazy').get('value')).toBe('worked out');
  });

  // Element Data from an earlier release is a Proxy that throws on a member
  // it doesn't have, and has none of the members this release added.
  test('from an earlier release lets processing finish', async () => {
    const element = new core.FlowElement({
      dataKey: 'earlier',
      processInternal: function (flowData) {
        flowData.setElementData(new Proxy({ flowElement: this }, {
          get (target, key) {
            if (typeof key === 'symbol' || key in target) {
              return target[key];
            }
            throw new Error(String(key) + ' not found');
          }
        }));
      }
    });
    const pipeline = new core.PipelineBuilder({ addJavaScriptBuilder: false })
      .add(element)
      .build();
    const flowData = pipeline.createFlowData();
    const timeout = new Promise((resolve, reject) =>
      setTimeout(() => reject(new Error('process() did not finish')), 2000));
    await Promise.race([flowData.process(), timeout]);
    expect(() => flowData.dispose()).not.toThrow();
  });
});
