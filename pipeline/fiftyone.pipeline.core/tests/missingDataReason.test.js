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

// A Flow Element can say why it added no Element Data, and the error a read
// gives then has the reason after its message.

const { PipelineBuilder, FlowElement } = require('fiftyone.pipeline.core');

const read = async (element, key = 'example') => {
  const flowData = new PipelineBuilder({ addJavaScriptBuilder: false })
    .add(element).build().createFlowData();
  await flowData.process();
  try {
    return flowData.get(key);
  } catch (error) {
    return error.message;
  }
};

const MESSAGE = 'There is no element data for "example" against this flow ' +
  'data. Available element data keys are: set-headers.';

const elementWith = (missingDataReason) => {
  const element = new FlowElement({ dataKey: 'example' });
  element.processInternal = () => {};
  if (missingDataReason !== false) {
    element.missingDataReason = missingDataReason;
  }
  return element;
};

test('the reason follows the message, and is given the Flow Data',
  async () => {
    const message = await read(elementWith(
      (flowData) => `Errors: ${Object.keys(flowData.errors).length}.`));
    expect(message).toBe(MESSAGE + ' Errors: 0.');
  });

test.each([
  ['gives no reason', false],
  ['is from a version without the method', undefined]
])('the message is as before where the element %s', async (_, method) => {
  expect(await read(elementWith(method))).toBe(MESSAGE);
});

test('a member of a parallel group gives its reason', async () => {
  const other = new FlowElement({ dataKey: 'other' });
  other.processInternal = () => {};
  expect(await read([other, elementWith(() => 'The reason.')]))
    .toBe(MESSAGE + ' The reason.');
});
