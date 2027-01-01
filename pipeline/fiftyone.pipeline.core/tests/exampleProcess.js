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

// For tests that start a web example in a process of its own. The example
// is given port 0, so the operating system picks a free port and no other
// process can take it first. Start it with nodeOptions, portVariables, and
// an 'ipc' entry in stdio, then wait for portOf. Pipe its stderr, so that a
// failure shows what the example wrote there.

const path = require('path');

const nodeOptions = ['--require', path.join(__dirname, 'sendPort.js')];

const portVariables = { _51DEGREES_EXAMPLE_HTTP_PORTS: '0' };

// The examples that haven't started yet, each with a function that gives
// what it wrote to stderr.
const starting = new Map();

// A test that runs out of time never reaches its own finally, so an example
// that neither listens nor stops is stopped here.
afterEach(() => {
  for (const [child, written] of starting) {
    child.kill();
    console.error('The example did not start.\n' + written());
  }
  starting.clear();
});

/**
 * Waits for an example to start.
 *
 * @param {import('child_process').ChildProcess} child the example's process
 * @param {function(function(*): void): void} watch is given the function to
 * call with the result once the example has started
 * @returns {Promise<*>} the result. Rejects if the example stops first
 */
const started = (child, watch) => new Promise((resolve, reject) => {
  let stderr = '';
  if (child.stderr) {
    child.stderr.on('data', (chunk) => { stderr += chunk; });
  }
  starting.set(child, () => stderr);
  const ended = (settle, value) => {
    starting.delete(child);
    settle(value);
  };
  watch((result) => ended(resolve, result));
  child.once('error', (error) => ended(reject, error));
  child.once('close', (code) => ended(reject,
    new Error('the example stopped with code ' + code + '\n' + stderr)));
});

/**
 * The port of the first server an example starts, once it listens.
 *
 * @param {import('child_process').ChildProcess} child the example's process
 * @returns {Promise<number>} the port. Rejects if the example stops first
 */
const portOf = (child) => started(child, (done) =>
  child.once('message', ({ port }) => done(port)));

/**
 * What an example has written to stdout, once that has some text in it. It
 * needs no nodeOptions and no 'ipc' entry, only its stdout piped.
 *
 * @param {import('child_process').ChildProcess} child the example's process
 * @param {string} text the text to wait for
 * @returns {Promise<string>} the output. Rejects if the example stops first
 */
const outputWith = (child, text) => started(child, (done) => {
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
    if (output.includes(text)) {
      done(output);
    }
  });
});

module.exports = { nodeOptions, portVariables, portOf, outputWith };
