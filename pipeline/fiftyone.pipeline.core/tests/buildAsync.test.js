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

// A builder that waits for the Flow Elements of its Pipeline to start.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FlowElement, PipelineBuilder } = require('..');

// A Flow Element that starts something when it is registered, as an Engine
// does whose data file is updated on start-up.
class StartingElement extends FlowElement {
  constructor ({ dataKey = 'starting', start } = {}) {
    super({ dataKey });
    this.registrationCallbacks.push((pipeline) => {
      this.waitedFor = pipeline.startUpTasks !== undefined;
      if (this.waitedFor && start) {
        pipeline.startUpTasks.push(start());
      }
    });
  }

  processInternal () {}
}

const builderFor = (...elements) => {
  const builder = new PipelineBuilder({
    addJavaScriptBuilder: false, useSetHeaderProperties: false
  });
  elements.forEach((element) => builder.add(element));
  return builder;
};

test.each([
  ['last', ['a', 'b']],
  ['first', ['b', 'a']]
])('waits for every Flow Element to start, with the quick one %s', async (
  position, order) => {
  const started = [];
  let bStarted;
  const afterB = new Promise((resolve) => { bStarted = resolve; });
  // This one finishes a turn after the other, however slow the computer is, so
  // a build that doesn't wait for it returns before it.
  const a = new StartingElement({
    dataKey: 'a',
    start: async () => {
      await afterB;
      await new Promise((resolve) => setImmediate(resolve));
      started.push('a');
    }
  });
  const b = new StartingElement({
    dataKey: 'b',
    start: async () => {
      started.push('b');
      bStarted();
    }
  });
  const elements = { a, b };
  const pipeline = await builderFor(...order.map((key) => elements[key]))
    .buildAsync();
  expect(started).toEqual(['b', 'a']);
  expect(Object.keys(pipeline.flowElements)).toEqual(order);
});

test('fails with the error of a Flow Element that did not start', async () => {
  const failure = new Error('did not start');
  await expect(builderFor(
    new StartingElement({ dataKey: 'a', start: () => Promise.resolve() }),
    new StartingElement({ dataKey: 'b', start: () => Promise.reject(failure) }))
    .buildAsync()).rejects.toBe(failure);
});

test('waits for what a Flow Element starts while the others start',
  async () => {
    const failure = new Error('did not start');
    const element = new FlowElement({ dataKey: 'a' });
    element.registrationCallbacks.push((pipeline) => {
      pipeline.startUpTasks.push(Promise.resolve().then(() => {
        const next = Promise.reject(failure);
        next.catch(() => {});
        pipeline.startUpTasks.push(next);
      }));
    });
    await expect(builderFor(element).buildAsync()).rejects.toBe(failure);
  });

// One Flow Element fails while the other waits to start something that fails
// too. Nothing waits for that any more, and it must not end the process.
test('a failed build leaves no failure that ends the process', () => {
  const script = `
    const { FlowElement, PipelineBuilder } = require(${
      JSON.stringify(path.join(__dirname, '..'))});
    const starting = (dataKey, start) => {
      const element = new FlowElement({ dataKey });
      element.registrationCallbacks.push(({ startUpTasks }) =>
        startUpTasks.push(start(startUpTasks)));
      return element;
    };
    // The second is started once the builder waits, and fails after the first.
    let failFirst;
    let failSecond;
    new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    }).add(starting('a', async (tasks) => {
      await new Promise((resolve) => setImmediate(resolve));
      tasks.push(new Promise((resolve, reject) => { failSecond = reject; }));
      failFirst(new Error('first'));
      await new Promise(() => {});
    })).add(starting('b', () => new Promise((resolve, reject) => {
      failFirst = reject;
    }))).buildAsync().catch((error) => {
      console.log(error.message);
      failSecond(new Error('second'));
    });`;
  const { status, stdout } = spawnSync(process.execPath,
    ['-e', script], { encoding: 'utf8' });
  expect({ status, stdout }).toEqual({ status: 0, stdout: 'first\n' });
});

// The list is an array, so a Flow Element can add to it without push. Once the
// build has failed, what is in it must not end the process either.
test.each([
  ['push', 'tasks.push(task)'],
  ['unshift', 'tasks.unshift(task)'],
  ['splice', 'tasks.splice(0, 0, task)'],
  ['an index', 'tasks[tasks.length] = task']
])('a failed build handles a promise added by %s', (name, add) => {
  const script = `
    const { FlowElement, PipelineBuilder } = require(${
      JSON.stringify(path.join(__dirname, '..'))});
    const failing = async (register) => {
      const element = new FlowElement({ dataKey: 'a' });
      let failLater;
      element.registrationCallbacks.push(({ startUpTasks: tasks }) =>
        register(tasks, () => {
          const task = new Promise((resolve, reject) => { failLater = reject; });
          ${add};
        }));
      await new PipelineBuilder({
        addJavaScriptBuilder: false, useSetHeaderProperties: false
      }).add(element).buildAsync().catch((error) => {
        console.log(error.message);
        failLater(new Error('later'));
      });
      await new Promise((resolve) => setImmediate(resolve));
    };
    (async () => {
      await failing((tasks, add) => {
        add();
        throw new Error('while registering');
      });
      await failing((tasks, add) => {
        tasks.push(new Promise((resolve, reject) => setImmediate(() => {
          add();
          reject(new Error('while waiting'));
        })));
      });
    })();`;
  const { status, stdout } = spawnSync(process.execPath,
    ['-e', script], { encoding: 'utf8' });
  expect({ status, stdout }).toEqual(
    { status: 0, stdout: 'while registering\nwhile waiting\n' });
});

// What is added later fails while the first is still starting.
test('gives the failure of what is started later without waiting for the rest',
  () => {
    const script = `
    const { FlowElement, PipelineBuilder } = require(${
      JSON.stringify(path.join(__dirname, '..'))});
    const element = new FlowElement({ dataKey: 'a' });
    element.registrationCallbacks.push(({ startUpTasks }) => {
      startUpTasks.push(new Promise(() => {}));
      setImmediate(() =>
        startUpTasks.push(Promise.reject(new Error('later'))));
    });
    new PipelineBuilder({
      addJavaScriptBuilder: false, useSetHeaderProperties: false
    }).add(element).buildAsync().catch((error) =>
      console.log(error.message));`;
    const { status, stdout } = spawnSync(process.execPath,
      ['-e', script], { encoding: 'utf8' });
    expect({ status, stdout }).toEqual({ status: 0, stdout: 'later\n' });
  });

test('leaves a failure added after the build to whoever adds it', async () => {
  let list;
  const element = new FlowElement({ dataKey: 'a' });
  element.registrationCallbacks.push(({ startUpTasks }) => {
    list = startUpTasks;
  });
  await builderFor(element).buildAsync();
  const late = { then: jest.fn() };
  list.push(late);
  await new Promise((resolve) => setImmediate(resolve));
  expect(late.then).not.toHaveBeenCalled();
});

test('gives a Pipeline that no longer waits for anything', async () => {
  const pipeline = await builderFor(new StartingElement()).buildAsync();
  expect(pipeline.startUpTasks).toBeUndefined();
});

test('rejects with an error the build itself throws', async () => {
  const start = () => Promise.reject(new Error('did not start'));
  const refuses = new FlowElement({ dataKey: 'refuses' });
  refuses.registrationCallbacks.push(() => { throw new Error('refused'); });
  await expect(builderFor(new StartingElement({ start }), refuses)
    .buildAsync()).rejects.toThrow('refused');
});

test('build does not wait, and tells the Flow Elements so', async () => {
  const element = new StartingElement();
  const builder = builderFor(element);
  builder.build();
  expect(element.waitedFor).toBe(false);
  await builder.buildAsync();
  expect(element.waitedFor).toBe(true);
  builder.build();
  expect(element.waitedFor).toBe(false);
});

test('waits for a Pipeline built from a configuration or its file',
  async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'build-async-'));
    try {
      const element = path.join(folder, 'element.js');
      fs.writeFileSync(element, `
        const { FlowElement } = require(${JSON.stringify(path.resolve(__dirname, '..'))});
        module.exports = class extends FlowElement {
          constructor () {
            super({ dataKey: 'configured' });
            this.registrationCallbacks.push((pipeline) =>
              pipeline.startUpTasks.push(Promise.reject(new Error('not started'))));
          }
        };`);
      const config = { PipelineOptions: { Elements: [{ elementName: element }] } };
      const file = path.join(folder, 'config.json');
      fs.writeFileSync(file, JSON.stringify(config));
      await expect(builderFor().buildFromConfigurationAsync(config))
        .rejects.toThrow('not started');
      await expect(builderFor().buildFromConfigurationFileAsync(file))
        .rejects.toThrow('not started');
      await expect(builderFor()
        .buildFromConfigurationFileAsync(path.join(folder, 'missing.json')))
        .rejects.toThrow('ENOENT');
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
