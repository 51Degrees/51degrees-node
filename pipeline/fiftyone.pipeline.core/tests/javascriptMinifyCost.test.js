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

// What minifying the JavaScript Builder's script adds to each request
// (javascript-builder.md lines 109 to 114). On Linux x64, with Node 20, 22,
// and 24, the multiple is between 360 and 620. Each run writes what it
// measured to the log, so check the other runners there before changing the
// limit.

const PipelineBuilder = require('../pipelineBuilder');

// The most minifying may add to a request, as a multiple of a request with
// minify off. Both are measured in the CPU time this process uses, so the time
// it waits for a processor on a busy machine isn't counted. A change to what a
// request costs with minify off moves the multiple too, so measure the limit
// again after one.
const ADDED_LIMIT = 800;
// Rounds of requests with minify off and on. Windows counts CPU time in steps
// of about 16 ms, so the times of all the rounds are added up, and each round
// has many more of the requests with minify off, as one takes well under 1 ms.
const ROUNDS = 21;
const PLAIN_PER_ROUND = 200;
const MINIFIED_PER_ROUND = 5;
const TIMEOUT_MS = 300000;

const pipelineWith = (minify) => new PipelineBuilder({
  javascriptBuilderSettings: { minify }
}).build();

// The CPU time of a number of requests, in milliseconds, script included.
const cpuMs = async (pipeline, requests) => {
  const start = process.cpuUsage();
  for (let i = 0; i < requests; i++) {
    const flowData = pipeline.createFlowData();
    await flowData.process();
    flowData.get('javascriptbuilder').get('javascript');
  }
  const used = process.cpuUsage(start);
  return (used.user + used.system) / 1e3;
};

test('minifying adds less than the limit to a request', async () => {
  const plain = pipelineWith(false);
  const minified = pipelineWith(true);
  await cpuMs(plain, PLAIN_PER_ROUND);
  await cpuMs(minified, MINIFIED_PER_ROUND);

  // The order turns each round so that neither always runs first.
  let plainMs = 0;
  let minifiedMs = 0;
  for (let round = 0; round < ROUNDS; round++) {
    if (round % 2 === 0) {
      plainMs += await cpuMs(plain, PLAIN_PER_ROUND);
      minifiedMs += await cpuMs(minified, MINIFIED_PER_ROUND);
    } else {
      minifiedMs += await cpuMs(minified, MINIFIED_PER_ROUND);
      plainMs += await cpuMs(plain, PLAIN_PER_ROUND);
    }
  }
  const off = plainMs / (ROUNDS * PLAIN_PER_ROUND);
  const added = minifiedMs / (ROUNDS * MINIFIED_PER_ROUND) - off;
  const multiple = added / off;
  process.stdout.write(`MINIFY_COST added ${added.toFixed(3)} ms with ` +
    `minify off ${off.toFixed(3)} ms multiple ${multiple.toFixed(0)} ` +
    `node ${process.version} ${process.platform} ${process.arch}\n`);
  expect(multiple).toBeLessThan(ADDED_LIMIT);
}, TIMEOUT_MS);
