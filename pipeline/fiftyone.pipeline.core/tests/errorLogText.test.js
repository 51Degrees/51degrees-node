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

const { FlowElement, PipelineBuilder } = require('../');

const makeElement = (dataKey, members) => Object.assign(
  new FlowElement({ dataKey, processInternal: () => {} }), members);

/**
 * Processes a flow data with an element that throws, and gives what is logged
 * and recorded.
 *
 * @param {*} failure what the element throws
 * @param {Array} [others] the elements after it
 * @returns {Promise<object>} the error entry, the recorded error, the flow
 * data, and what processing rejects with
 */
async function logOf (failure, others = []) {
  const failing = makeElement('failing',
    { processInternal: () => { throw failure; } });
  const builder = new PipelineBuilder({
    addJavaScriptBuilder: false, useSetHeaderProperties: false
  }).add(failing);
  others.forEach((other) => Array.isArray(other)
    ? builder.addParallel(other)
    : builder.add(other));
  const pipeline = builder.build();
  const entries = [];
  pipeline.on('error', (entry) => entries.push(entry));
  const flowData = pipeline.createFlowData();
  const rejection = await flowData.process().catch((error) => error);
  expect(entries).toHaveLength(1);
  return {
    entry: entries[0], recorded: flowData.errors.failing, flowData, rejection
  };
}

const entryOf = (text) =>
  `Error occurred during processing of failing. '${text}'`;

test('an error is logged as its text, and recorded as it is', async () => {
  const failure = new TypeError('no route');
  const { entry, recorded } = await logOf(failure);
  expect(entry).toBe(entryOf('TypeError: no route'));
  expect(recorded).toBe(failure);
});

test('each element can change the text that is logged', async () => {
  const failure = new TypeError('no route');
  const given = [];
  const { entry, recorded, flowData } = await logOf(failure, [
    makeElement('throws', { errorLogText: () => { throw new Error('no'); } }),
    makeElement('gives nothing', { errorLogText: () => undefined }),
    makeElement('is no method', { errorLogText: 'text' }),
    [makeElement('changes', {
      errorLogText: (text, ...rest) => {
        given.push(rest);
        return text.replace('route', 'way');
      }
    }), makeElement('beside')]
  ]);
  expect(entry).toBe(entryOf('TypeError: no way'));
  expect(given).toHaveLength(1);
  expect(given[0][0]).toBe(flowData);
  expect(given[0][1]).toBe(failure);
  expect(given[0][2].dataKey).toBe('failing');
  expect(recorded).toBe(failure);
});

describe('an error that is recorded as a masked copy', () => {
  const hides = () => makeElement('hides',
    { errorLogText: (text) => text.replace(/KEY5678|SEALED/g, '[hidden]') });
  const make = () => Object.assign(
    new TypeError('no license=KEY5678 SEALED'),
    { cause: new Error('SEALED'), url: 'a?license=KEY5678 SEALED' });

  test('has its message and stack changed by each element where the error ' +
    'can\'t be changed', async () => {
    const failure = Object.freeze(make());
    const { entry, recorded } = await logOf(failure, [hides(), makeElement(
      'adds', { errorLogText: (text) => text.replace('no ', 'not ') })]);
    expect(entry).toBe(
      entryOf('TypeError: not license=[hidden] [hidden]'));
    expect(recorded).not.toBe(failure);
    expect(recorded).toBeInstanceOf(TypeError);
    expect(recorded.name).toBe('TypeError');
    expect(recorded.message).toBe('not license=[hidden] [hidden]');
    expect(recorded.stack)
      .toContain('TypeError: not license=[hidden] [hidden]\n');
    expect(recorded.stack).not.toMatch(/5678|SEALED/);
    expect(recorded.cause).toEqual(failure.cause);
    expect(recorded.cause.message).toBe('SEALED');
    expect(recorded.url).toBe('a?license=***5678 SEALED');
    expect(failure.message).toBe('no license=KEY5678 SEALED');
  });

  test('has them changed where the error can be changed, which stays as it ' +
    'is', async () => {
    const failure = make();
    const { recorded } = await logOf(failure, [hides()]);
    expect(recorded).not.toBe(failure);
    expect(recorded.message).toBe('no license=[hidden] [hidden]');
    expect(recorded.stack)
      .toContain('TypeError: no license=[hidden] [hidden]\n');
    expect(recorded.stack).not.toMatch(/5678|SEALED/);
    expect(failure.message).toBe('no license=KEY5678 SEALED');
  });

  test('is changed in the same way where it is a string', async () => {
    const { recorded } = await logOf('no license=KEY5678 SEALED', [hides()]);
    expect(recorded).toBe('no license=[hidden] [hidden]');
  });

  test('has its text as it was where an element throws or gives no text',
    async () => {
      const { entry, recorded } = await logOf(make(), [
        makeElement('throws',
          { errorLogText: () => { throw new Error('no'); } }),
        makeElement('gives nothing', { errorLogText: () => undefined })]);
      expect(entry).toBe(entryOf('TypeError: no license=***5678 SEALED'));
      expect(recorded.message).toBe('no license=***5678 SEALED');
      expect(recorded.stack)
        .toContain('TypeError: no license=***5678 SEALED\n');
    });

  test('is changed in the same way where it is a frozen object',
    async () => {
      const { recorded } = await logOf(
        Object.freeze({ message: 'no license=KEY5678 SEALED', status: 502 }),
        [hides()]);
      expect(recorded)
        .toEqual({ message: 'no license=[hidden] [hidden]', status: 502 });
    });
});

describe('an error with no key parameter whose text the elements change', () => {
  const hides = () => makeElement('hides',
    { errorLogText: (text) => text.replace(/SEALED/g, '[hidden]') });

  test('is recorded as a copy where its message can\'t be set', async () => {
    const failure = Object.freeze(Object.assign(new TypeError('no SEALED'),
      { cause: new Error('SEALED'), status: 502 }));
    const { entry, recorded, rejection } = await logOf(failure, [hides()]);
    expect(entry).toBe(entryOf('TypeError: no [hidden]'));
    expect(recorded).not.toBe(failure);
    expect(recorded).toBeInstanceOf(TypeError);
    expect(recorded.message).toBe('no [hidden]');
    expect(recorded.stack).toContain('TypeError: no [hidden]\n');
    expect(recorded.cause.message).toBe('SEALED');
    expect(recorded.status).toBe(502);
    expect(rejection.errors[0]).toBe(recorded);
    expect(failure.message).toBe('no SEALED');
  });

  test.each([
    ['its message can be set', () => new TypeError('no SEALED')],
    ['no element changes its text',
      () => Object.freeze(new TypeError('no route'))],
    ['its text can\'t be read', () => Object.freeze(
      { get message () { throw new Error('no message'); } })]
  ])('is recorded as it is where %s', async (_, make) => {
    const failure = make();
    const { recorded, rejection } = await logOf(failure, [hides()]);
    expect(recorded).toBe(failure);
    expect(rejection.errors[0]).toBe(failure);
  });
});

test.each([
  ['no prototype', Object.create(null)],
  ['a toString that throws', { toString () { throw new Error('no text'); } }]
])('an error with %s is recorded and logged', async (_, failure) => {
  const { entry, recorded } = await logOf(failure);
  expect(entry).toBe(entryOf('An error that has no text.'));
  expect(recorded).toBe(failure);
});
