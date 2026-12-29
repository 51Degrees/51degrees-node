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

// What each element of this package declares. The Evidence keys and the
// Properties are the ones translation-engine.md gives.

const exported = require('..');
const { elementNames, expectContract } =
  require('../../fiftyone.pipeline.engines/tests/elementContract');

const options = {
  sourceElementDataKey: 'ip',
  translations: [{ source: 'Country', destination: 'CountryTranslated' }],
  sources: { 'countries.fr_FR.yml': 'Germany: Allemagne' }
};

test('every element this package exports is covered', () => {
  expect(elementNames(exported)).toEqual(['TranslationEngine']);
});

test('TranslationEngine', () => {
  expectContract(new exported.TranslationEngine(options), {
    dataKey: 'translation',
    accepts: ['query.translation', 'query.accept-language',
      'header.accept-language'],
    populates: ['countrytranslated']
  });
});

test('TranslationEngine with a fixed language', () => {
  expectContract(
    new exported.TranslationEngine({ ...options, fixedLanguage: 'fr' }), {
      dataKey: 'translation',
      accepts: [],
      populates: ['countrytranslated']
    });
});
