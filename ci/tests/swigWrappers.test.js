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

// The generated wrappers have what the changed SWIG files in the swig folder
// give them. A wrapper generated without -I../../swig, or from newer SWIG
// files, would lose it.

const fs = require('fs');
const path = require('path');

const REPOSITORY_ROOT = path.join(__dirname, '..', '..');

describe.each([
  'device-detection/fiftyone.devicedetection.onpremise/hash_node_wrap.cxx',
  'ip-intelligence/fiftyone.ipintelligence.onpremise/ipi_node_wrap.cxx'
])('%s', (wrapper) => {
  const text = fs.readFileSync(path.join(REPOSITORY_ROOT, wrapper), 'utf8');

  test('keeps its types to itself', () => {
    // The name SWIG shares a table of types under.
    expect(text).not.toContain('swig_module_info_data');
  });

  test('has class templates for each thread', () => {
    expect(text).toContain('SWIGV8_ClassTemplate class_templ;');
    expect(text).not.toContain(
      'v8::Persistent<v8::FunctionTemplate> class_templ;');
  });

  test('can be loaded again once every thread that used it has ended', () => {
    expect(text).toContain(
      'extern "C" NODE_MODULE_EXPORT void NODE_MODULE_INITIALIZER(');
    // This one casts the function to another type, which newer Clang refuses.
    expect(text).not.toContain('NODE_MODULE_INIT()');
    expect(text).not.toContain('NODE_MODULE_CONTEXT_AWARE(');
  });

  test('includes uv.h before the C++ library, as Windows needs', () => {
    // uv.h includes winsock2.h, which has to come before windows.h.
    const uv = text.indexOf('#include <uv.h>');
    const library = text.indexOf('#include "cxx/src/');
    expect(uv).toBeGreaterThan(-1);
    expect(library).toBeGreaterThan(uv);
    expect(text.indexOf('#include <uv.h>', uv + 1)).toBe(-1);
  });
});
