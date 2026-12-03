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

// The published .d.ts of a class whose constructor takes an options object
// is written by hand, so an option added to or removed from the JavaScript
// constructor can be left out of the declaration, and a TypeScript caller
// cannot then set it without a cast. This reads each constructor's
// destructured option names from the JavaScript and the member names of the
// matching constructor option type in the .d.ts, and fails when they differ,
// so the declaration has to move with the option.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

// Each class whose constructor takes a single options object and publishes a
// declaration for it. Add the four time-limit and recovery options of the
// cloud request engine, which the cloud pipeline builders forward to it.
const CONSTRUCTORS = [
  {
    name: 'CloudRequestEngine',
    js: 'pipeline/fiftyone.pipeline.cloudrequestengine/cloudRequestEngine.js',
    dts: 'pipeline/fiftyone.pipeline.cloudrequestengine/types/cloudRequestEngine.d.ts'
  },
  {
    name: 'DeviceDetectionCloudPipelineBuilder',
    js: 'device-detection/fiftyone.devicedetection.cloud/deviceDetectionCloudPipelineBuilder.js',
    dts: 'device-detection/fiftyone.devicedetection.cloud/types/deviceDetectionCloudPipelineBuilder.d.ts'
  },
  {
    name: 'IpIntelligenceCloudPipelineBuilder',
    js: 'ip-intelligence/fiftyone.ipintelligence.cloud/ipIntelligenceCloudPipelineBuilder.js',
    dts: 'ip-intelligence/fiftyone.ipintelligence.cloud/types/ipIntelligenceCloudPipelineBuilder.d.ts'
  },
  {
    name: 'GeoLocationPipelineBuilder',
    js: 'location/geoLocationPipelineBuilder.js',
    dts: 'location/types/geoLocationPipelineBuilder.d.ts'
  }
];

// The source from the first '{' to the '}' that closes it, given the index of
// that '{'. Returns the text between the braces.
const bracedBlock = (source, openBrace) => {
  let depth = 0;
  for (let i = openBrace; i < source.length; i++) {
    if (source[i] === '{') {
      depth++;
    } else if (source[i] === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(openBrace + 1, i);
      }
    }
  }
  return null;
};

// The names a constructor destructures from its first options argument, such
// as resourceKey from `constructor ({ resourceKey = null, ... })`. Defaults
// and nested patterns are ignored, so only the top-level option names return.
const jsConstructorOptions = (source) => {
  const start = source.search(/constructor\s*\(/);
  if (start < 0) {
    return null;
  }
  const open = source.indexOf('{', start);
  if (open < 0) {
    return null;
  }
  const body = bracedBlock(source, open);
  if (body === null) {
    return null;
  }
  const names = [];
  let depth = 0;
  let part = '';
  const take = (text) => {
    const match = text.match(/^\s*([A-Za-z_$][\w$]*)/);
    if (match) {
      names.push(match[1]);
    }
  };
  for (const ch of body) {
    if ('{[('.includes(ch)) {
      depth++;
    } else if ('}])'.includes(ch)) {
      depth--;
    }
    if (depth === 0 && (ch === ',' || ch === '\n')) {
      take(part);
      part = '';
    } else {
      part += ch;
    }
  }
  take(part);
  return [...new Set(names)];
};

// The member names of the constructor's options type in a .d.ts, read from
// `constructor({ ... }: { name: T; other?: U; }, ...args)`. The type is the
// braced block after the ': {' that follows the destructuring.
const dtsConstructorOptionTypeMembers = (source) => {
  const start = source.search(/constructor\s*\(/);
  if (start < 0) {
    return null;
  }
  const typeAt = source.indexOf(': {', start);
  if (typeAt < 0) {
    return null;
  }
  const open = source.indexOf('{', typeAt);
  const body = bracedBlock(source, open);
  if (body === null) {
    return null;
  }
  const names = [];
  for (const line of body.split('\n')) {
    const match = line.match(/^\s*([A-Za-z_$][\w$]*)\s*\??\s*:/);
    if (match) {
      names.push(match[1]);
    }
  }
  return [...new Set(names)];
};

const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

describe('constructor option declarations stay in sync with the code', () => {
  test.each(CONSTRUCTORS)('$name', ({ js, dts }) => {
    const options = jsConstructorOptions(read(js));
    const declared = dtsConstructorOptionTypeMembers(read(dts));

    // A null means the constructor or its options type could not be found,
    // for example after a refactor, which must fail rather than pass quietly.
    expect(options).not.toBeNull();
    expect(declared).not.toBeNull();

    expect([...declared].sort()).toEqual([...options].sort());
  });
});
