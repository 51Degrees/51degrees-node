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

module.exports = {
  noElementData: 'There is no element data for "%s" against this flow ' +
    'data. Available element data keys are: %s.',
  genericMissingProperties: 'Property "%s" not found',
  noReasonUnknown: ' Please check that the element and property names ' +
  'are correct.',
  lazyPending: 'Property "%s" in data for element "%s" is worked out by a ' +
    'task that has not finished. Use getAsync("%s") to wait for it.',
  flowDataFinished: 'Cannot add %s: the flow data has finished processing.',
  flowDataProcessed: 'The flow data has already been processed. A flow ' +
    'data is processed once.',
  elementDataFinished: 'Cannot set "%s": the flow element that writes the ' +
    'data for element "%s" has finished processing.',
  elementDataDisposed: 'Cannot use "%s": the Flow Data that held the ' +
    'data for element "%s" has been disposed, and the data has gone back ' +
    'to its pool. Read the values you need before disposing of the Flow ' +
    'Data.',
  usageSharingMoved: 'The usage sharing element was moved to run last in ' +
    'the Pipeline, outside any parallel group, so that it shares the ' +
    'Evidence every other Flow Element adds. Add it after every other Flow ' +
    'Element to avoid this warning.',
  elementDataNotShared: 'Element data under key "%s" cannot be written, ' +
    'because the element now processing neither provides nor shares it.',
  cacheOnSharedData: 'The element under key "%s" has a results cache, and ' +
    'another element in the pipeline writes a value into its data. An ' +
    'element may not hold a results cache on data another element writes. ' +
    'Remove the cache from this element, or the shared write from the other.',
  // what is logged for an error that can't be written as text
  errorWithoutText: 'An error that has no text.'
};
