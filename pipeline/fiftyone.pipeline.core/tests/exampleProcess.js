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

// For tests that start a web example in a process of its own. The example
// is given port 0, so the operating system picks a free port and no other
// process can take it first. Start it with nodeOptions, portVariables, and
// an 'ipc' entry in stdio, then wait for portOf.

const path = require('path');

const nodeOptions = ['--require', path.join(__dirname, 'sendPort.js')];

const portVariables = { _51DEGREES_EXAMPLE_HTTP_PORTS: '0' };

/**
 * The port an example listens on, once it does.
 *
 * @param {import('child_process').ChildProcess} child the example's process
 * @returns {Promise<number>} the port. Rejects if the example stops first
 */
const portOf = (child) => new Promise((resolve, reject) => {
  child.once('message', ({ port }) => resolve(port));
  child.once('error', reject);
  child.once('close', (code) =>
    reject(new Error('the example stopped with code ' + code)));
});

module.exports = { nodeOptions, portVariables, portOf };
