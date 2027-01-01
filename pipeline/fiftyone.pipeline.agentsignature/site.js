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

const net = require('net');

// The second labels that stand before a two letter country code, as 'co' does
// in 'example.co.uk', where the name one owner registers has three labels.
const SECOND_LABELS = new Set([
  'ac', 'co', 'com', 'edu', 'go', 'gob', 'gov', 'ne', 'net', 'or', 'org']);

/**
 * The site an address belongs to, being the end of its host name that one owner
 * usually registers. It is found from the shape of the name and not from a list
 * of public suffixes. Every host written as an IP address is of one site.
 *
 * @param {string} url The address.
 * @returns {string} The site, or an empty text where the address has no host.
 */
function siteOf (url) {
  let host;
  try {
    host = new URL(url).hostname.replace(/\.$/, '');
  } catch (error) {
    return '';
  }
  if (host.startsWith('[') || net.isIP(host) !== 0) {
    return 'address';
  }
  const labels = host.split('.');
  const isLonger = labels.length > 2 && labels[labels.length - 1].length === 2 &&
    SECOND_LABELS.has(labels[labels.length - 2]);
  return labels.slice(isLonger ? -3 : -2).join('.');
}

module.exports = { siteOf };
