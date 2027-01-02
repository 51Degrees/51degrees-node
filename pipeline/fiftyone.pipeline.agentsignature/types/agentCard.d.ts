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
export function parseAgentCard(json: string, cardUrl: string): {
    clientId: string;
    clientName: (string | null);
    jwksUri: (string | null);
    jwks: (object | null);
    productToken: (string | null);
    purpose: (string | null);
} | null;
