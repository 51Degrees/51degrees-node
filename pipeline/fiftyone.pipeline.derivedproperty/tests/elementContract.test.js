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

// What each element of this package declares. A derived property element
// accepts no Evidence and lists one Property for each script
// (derived-property-element.md, Accepted evidence and Logging and exposed
// metadata).

const exported = require('..');
const { bandScript } = require('./helpers');
const { elementNames, expectContract } =
  require('../../fiftyone.pipeline.engines/tests/elementContract');

test('every element this package exports is covered', () => {
  expect(elementNames(exported)).toEqual(['DerivedPropertyElement']);
});

test('DerivedPropertyElement', () => {
  expectContract(new exported.DerivedPropertyElementBuilder()
    .addScript('First', bandScript('First', 'src.N'))
    .addScript('Second', bandScript('Second', 'src.N'))
    .build(), {
    dataKey: 'derived',
    accepts: [],
    populates: ['first', 'second']
  });
});
