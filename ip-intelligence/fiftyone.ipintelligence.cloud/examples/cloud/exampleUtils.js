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

const fs = require('fs');

const path = require('path');

const dataExtension =
  require(path.join(__dirname, '../../../fiftyone.ipintelligence.shared')).dataExtension;

// The environment variable used to get the resource key to use when
// running examples.
const RESOURCE_KEY_VARIABLE = '_51DEGREES_RESOURCE_KEY';

// Get the resource key from the environment.
const getResourceKeyFromEnv = function () {
  return process.env[RESOURCE_KEY_VARIABLE] || undefined;
};

// A value for a page's map, which shows no place where it is empty. The
// reason there is no value is for a person to read, not for the map, so it
// is left out. Reading a Property the Resource Key lacks throws.
const getMapValue = function (elementData, propertyName) {
  try {
    return elementData[propertyName].hasValue
      ? dataExtension.getValueHelper(elementData, propertyName)
      : '';
  } catch (e) {
    return '';
  }
};

// The Properties a free Resource Key includes. A missing one of these does
// not mean a paid Resource Key is needed, so the note never counts it.
const FREE_PROPERTIES = ['Country'];

// The Properties, of those the example shows, that the Resource Key in use
// leaves out and that need a paid Resource Key. The free Properties are
// never counted, because a free Resource Key includes them. The product's
// property list comes from the cloud service when the pipeline starts. When
// it could not be read, nothing is known about the key, so none is given.
const getMissingPaidProperties = function (pipeline, product, shown) {
  const cloud = pipeline.flowElements.cloud;
  const products = cloud ? cloud.flowElementProperties : undefined;
  if (!products || Object.keys(products).length === 0) {
    return [];
  }
  const name = Object.keys(products)
    .find((key) => key.toLowerCase() === product.toLowerCase());
  const properties = name === undefined ? {} : products[name];
  const free = FREE_PROPERTIES.map((property) => property.toLowerCase());
  return shown.filter((property) =>
    !free.includes(property.toLowerCase()) &&
    !(property.toLowerCase() in properties));
};

// The IP Intelligence Properties that are only in the Pro and Bespoke
// Resource Keys, in lower case. The Essentials Resource Key does not have
// them, so the note names the Pro and Bespoke keys only when one of these is
// missing. Any other paid Property, such as Town, is in every paid key.
const PRO_ONLY_PROPERTIES = [
  'accuracyradiusmax', 'address', 'areas', 'asn', 'asnname', 'building',
  'connectiontype', 'continentcode2', 'continentgeonameid', 'countrycode',
  'countrygeonameid', 'county', 'countygeonameid', 'currencycode', 'dialcode',
  'humanprobability', 'iprangeend', 'iprangestart', 'isbroadband',
  'iscellular', 'ishosted', 'isproxy', 'ispublicrouter', 'istor', 'isvpn',
  'languagecode', 'mcc', 'region', 'registeredcountry',
  'registeredcountrygeonameid', 'registeredname', 'registeredowner', 'road',
  'state', 'stategeonameid', 'stategeonameidsgeographical', 'streetnumber',
  'suburb', 'timezoneiana', 'towngeonameid'];

// Whether the note should name the Pro and Bespoke Resource Keys, which is
// when one of the missing Properties is only in those keys.
const needsProKey = function (missing) {
  return missing.some((property) =>
    PRO_ONLY_PROPERTIES.includes(property.toLowerCase()));
};

// The two lines of the note the examples show when the Resource Key in use
// leaves out a Property that needs a paid Resource Key. A Resource Key's
// Properties cannot be changed after it is created, so the note says to
// create a new Resource Key, not to change the one in use. The create line
// ends with the link to the configuration page and the contact line with
// the link to contact us, each of which a web page shows as a link.
const PAID_KEY_NOTE = {
  create: 'Some of these properties are not in your Resource Key, and a ' +
    'Resource Key\'s properties cannot be changed after it is created. ' +
    'Create a new Resource Key that includes the ones you need at',
  contact: 'Several of them are only in the Pro and Bespoke Resource Keys, ' +
    'so contact us about one at'
};

// The two lines of the note when every Property missing is in every paid
// Resource Key, so no Pro or Bespoke Resource Key is named.
const PAID_KEY_NOTE_ANY = {
  create: 'Some of these properties need a paid Resource Key. A Resource ' +
    'Key\'s properties are chosen when it is created and cannot be changed, ' +
    'so create a new Resource Key that includes them at',
  contact: 'A paid Resource Key needs a paid License Key. If you do not ' +
    'have one, contact us at'
};

// The two lines of the paid key note, which a web page shows with each
// link after its line. proOnly is as for getPaidKeyNote.
const getPaidKeyNoteText = function (proOnly = true) {
  return proOnly ? PAID_KEY_NOTE : PAID_KEY_NOTE_ANY;
};

// The whole note, the create line with the link to the configuration page
// and the contact line with the link to contact us, or an empty string when
// no paid Property is missing. proOnly is false when every Property missing
// is in every paid Resource Key, so the note names no Pro or Bespoke one.
const getPaidKeyNote = function (missing, configureUrl, contactUs,
  proOnly = true) {
  const note = proOnly ? PAID_KEY_NOTE : PAID_KEY_NOTE_ANY;
  return missing.length === 0
    ? ''
    : `${note.create} ${configureUrl}\n` +
      `${note.contact} ${contactUs}`;
};

// Content types for the small set of static assets served by the web
// examples. The shared pattern-library CSS and JS live under each
// example's 'public' directory.
const STATIC_CONTENT_TYPES = {
  '.css': 'text/css',
  '.js': 'text/javascript'
};

// Serve a file from the example's 'public' directory when the request
// path matches one of the static assets. The web examples use a plain
// Node http server rather than a framework, so this stands in for the
// 'static file' middleware found in the equivalent .NET examples. Returns
// true when a response was sent, false when the request should fall
// through to the example handler.
const serveStaticAsset = (req, res, publicDir) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return false;
  }

  const requestPath = (req.url || '').split('?')[0];
  const ext = path.extname(requestPath).toLowerCase();
  const contentType = STATIC_CONTENT_TYPES[ext];
  if (!contentType) {
    return false;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(requestPath);
  } catch (error) {
    // A path that can't be decoded isn't one of the files.
    return false;
  }

  // Resolve the path within 'public' and guard against directory
  // traversal by rejecting anything that escapes the public directory.
  const normalised = path
    .normalize(decodedPath)
    .replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(publicDir, normalised);
  if (!filePath.startsWith(path.resolve(publicDir))) {
    return false;
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return false;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  if (req.method === 'HEAD') {
    res.end();
  } else {
    res.end(fs.readFileSync(filePath));
  }
  return true;
};

module.exports = {
  RESOURCE_KEY_VARIABLE,
  getMapValue,
  getMissingPaidProperties,
  getPaidKeyNote,
  getPaidKeyNoteText,
  getResourceKeyFromEnv,
  needsProKey,
  serveStaticAsset
};
