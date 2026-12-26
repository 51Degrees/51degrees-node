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

const { parseDirectory } = require('./keyDirectory');

const stringOrNull = (value) => (typeof value === 'string' ? value : null);

const objectOrNull = (value) =>
  (value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null);

/**
 * Read an agent card fetched from `cardUrl`, as a `cimd` member points to. The
 * card names where the agent's keys are, and what the agent says about itself.
 * A card whose `client_id` is not the address it was fetched from, or that
 * carries both an inline key set and an address to fetch one from, is refused,
 * because either is a card describing some other agent.
 *
 * @param {string} json The card's JSON text.
 * @param {string} cardUrl The address the card was fetched from.
 * @returns {{clientId: string, clientName: (string|null),
 * jwksUri: (string|null), jwks: (object|null), productToken: (string|null),
 * purpose: (string|null)}|null} The card, or null where it cannot be read.
 */
function parseAgentCard (json, cardUrl) {
  let root;
  try {
    root = JSON.parse(json);
  } catch (error) {
    return null;
  }
  if (objectOrNull(root) === null) {
    return null;
  }
  const clientId = stringOrNull(root.client_id);
  if (clientId === null || clientId === '' || clientId !== cardUrl) {
    return null;
  }
  const jwksUri = stringOrNull(root.jwks_uri);
  const jwksObject = objectOrNull(root.jwks);
  // A card may name its keys inline or by address, but not both, because a
  // card with both says two different things about where the keys are.
  if (jwksUri !== null && jwksUri !== '' && jwksObject !== null) {
    return null;
  }
  let jwks = null;
  if (jwksObject !== null) {
    jwks = parseDirectory(JSON.stringify(jwksObject));
    if (jwks === null) {
      return null;
    }
  }
  const webBotAuth = objectOrNull(root.web_bot_auth);
  return {
    clientId,
    clientName: stringOrNull(root.client_name),
    jwksUri,
    jwks,
    productToken: webBotAuth === null
      ? null
      : stringOrNull(webBotAuth['rfc9309-product-token']),
    purpose: webBotAuth === null ? null : stringOrNull(webBotAuth.purpose)
  };
}

module.exports = {
  parseAgentCard
};
