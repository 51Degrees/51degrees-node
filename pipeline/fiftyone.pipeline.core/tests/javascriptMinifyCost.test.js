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

// What a minified script costs each request (javascript-builder.md lines 116
// to 121). The script is minified once and not for each request. Each run
// writes what it measured to the log.

const PipelineBuilder = require('../pipelineBuilder');

// The most a request with minify on may cost, as a multiple of one with minify
// off. Both are measured in the CPU time this process uses, so the time it
// waits for a processor on a busy machine isn't counted. It is below 1 on
// Linux x64.
const LIMIT = 3;
// Rounds of requests with minify off and on. Windows counts CPU time in steps
// of about 16 ms, so the times of all the rounds are added up.
const ROUNDS = 21;
const PER_ROUND = 200;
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

test('a minified script costs a request less than the limit', async () => {
  const plain = pipelineWith(false);
  const minified = pipelineWith(true);
  await cpuMs(plain, PER_ROUND);
  await cpuMs(minified, PER_ROUND);

  // The order turns each round so that neither always runs first.
  let plainMs = 0;
  let minifiedMs = 0;
  for (let round = 0; round < ROUNDS; round++) {
    if (round % 2 === 0) {
      plainMs += await cpuMs(plain, PER_ROUND);
      minifiedMs += await cpuMs(minified, PER_ROUND);
    } else {
      minifiedMs += await cpuMs(minified, PER_ROUND);
      plainMs += await cpuMs(plain, PER_ROUND);
    }
  }
  const multiple = minifiedMs / plainMs;
  process.stdout.write('MINIFY_COST on ' +
    `${(minifiedMs / ROUNDS / PER_ROUND).toFixed(3)} ms off ` +
    `${(plainMs / ROUNDS / PER_ROUND).toFixed(3)} ms multiple ` +
    `${multiple.toFixed(2)} node ${process.version} ${process.platform} ` +
    `${process.arch}\n`);
  expect(multiple).toBeLessThan(LIMIT);
}, TIMEOUT_MS);
