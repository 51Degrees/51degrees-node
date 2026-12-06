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

// Helpers the location examples share.

// The paid properties, of those given, that the Resource Key in use leaves
// out of the product's property list. The list comes from the cloud
// service when the pipeline starts. When it could not be read, nothing is
// known about the key, so none is given.
const getMissingPaidProperties = function (pipeline, product, paidProperties) {
  const cloud = pipeline.flowElements.cloud;
  const products = cloud ? cloud.flowElementProperties : undefined;
  if (!products || Object.keys(products).length === 0) {
    return [];
  }
  const name = Object.keys(products)
    .find((key) => key.toLowerCase() === product.toLowerCase());
  const properties = name === undefined ? {} : products[name];
  return paidProperties.filter(
    (property) => !(property.toLowerCase() in properties));
};

// The names joined as a list, with a comma before "and" when there are
// three or more.
const joinNames = function (names) {
  if (names.length < 3) {
    return names.join(' and ');
  }
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
};

// The note for paid properties the Resource Key in use leaves out, up to
// the link to contact us, which follows it. A web page shows the link as a
// link. It is right for a free key, and for a paid key set up without the
// properties.
const getPaidKeyNoteText = function (missing) {
  const one = missing.length === 1;
  return `The Resource Key in use does not include ${joinNames(missing)}, ` +
    `which ${one ? 'needs' : 'need'} a paid Resource Key. If yours is ` +
    `paid, add ${one ? 'it' : 'them'} on the configuration page. If it is ` +
    'free, contact us about a paid one at';
};

// The whole note, with the link to contact us last, or an empty string
// when no paid property is missing.
const getPaidKeyNote = function (missing, contactUs) {
  return missing.length === 0
    ? ''
    : `${getPaidKeyNoteText(missing)} ${contactUs}`;
};

// The property's value, or why there is none. A Resource Key without the
// property may leave it out of the results, and reading it then throws.
const describeValue = function (elementData, propertyName) {
  let property;
  try {
    property = elementData[propertyName];
  } catch (e) {
    return 'Unknown';
  }
  if (!property) {
    return 'Unknown';
  }
  return property.hasValue ? property.value : property.noValueMessage;
};

module.exports = {
  describeValue,
  getMissingPaidProperties,
  getPaidKeyNote,
  getPaidKeyNoteText
};
