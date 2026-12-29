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

// Keeps every thread of Node's pool busy until they are released, so that a
// test can look at what happens before work given to the pool has started.
// Each thread waits to open a named pipe that nothing writes to yet. Windows
// has no such file, so there nothing is held.

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

/**
 * Holds the pool.
 *
 * @param {string} folder a folder for the named pipe
 * @returns {{held: boolean, release: Function}} whether the pool is held, and
 * the function that lets it go
 */
module.exports = (folder) => {
  if (process.platform === 'win32') {
    return { held: false, release: () => {} };
  }
  const pipe = path.join(folder, 'hold-pool');
  execFileSync('mkfifo', [pipe]);
  let waiting = Number(process.env.UV_THREADPOOL_SIZE) || 4;
  let writer;
  for (let i = waiting; i > 0; i--) {
    fs.open(pipe, 'r', (error, reader) => {
      if (!error) {
        fs.closeSync(reader);
      }
      waiting--;
      if (waiting === 0) {
        fs.closeSync(writer);
      }
    });
  }
  return {
    held: true,
    // Opening it to write lets every reader go, now or as it gets there.
    release: () => { writer = fs.openSync(pipe, 'w'); }
  };
};
