/**
 * Fetches and reads the key directories an agent publishes, checking every
 * response before it is used. The HTTP client is given in, so the element is
 * tested without a network and a host supplies its own client.
 *
 * A directory response that carries its own signature under the directory tag
 * is checked against the key the signature names in the body. A response with
 * no signature is accepted, because the directory draft only recommends
 * signing one. A cimd member is read as an agent card and the keys it points
 * to, and a registry of cards is read one address to a line.
 */
export class Fetcher {
    /**
     * Builds the fetcher from its HTTP client and limits.
     *
     * @param {object} options The fetcher's dependencies.
     * @param {{get: Function}} options.client The HTTP client, whose `get`
     * takes a request and resolves with a response or rejects with a reason.
     * @param {Function} [options.clock] Reads the time in milliseconds since the
     * Unix epoch.
     * @param {Function} [options.monotonicClock] Reads a time in milliseconds
     * that setting the system clock does not move, which limits each fetch.
     * @param {number} options.maxResponseBytes The most of a body that is read.
     * @param {string} [options.userAgent] The User-Agent header value.
     * @param {Function} [options.log] Writes a message at a log level.
     */
    constructor(options: {
        client: {
            get: Function;
        };
        clock?: Function;
        monotonicClock?: Function;
        maxResponseBytes: number;
        userAgent?: string;
        log?: Function;
    });
    client: {
        get: Function;
    };
    clock: Function;
    monotonicClock: Function;
    maxResponseBytes: number;
    userAgent: string;
    log: Function;
    warned: {
        keys: Set<any>;
        since: number;
    };
    warnedCards: {
        keys: Set<any>;
        since: number;
    };
    /**
     * Fetch the keys at `url` for a member of type `agentType`, abandoning the
     * fetch at `deadline`. Gives a failed entry for anything that goes wrong, and
     * rejects only where the client gives no response, or one that is not in the
     * form it should be, which the caller logs through abandoned.
     *
     * @param {string} url The address to fetch.
     * @param {string} agentType The member type.
     * @param {number} deadline The time the fetch is abandoned at, in
     * milliseconds of the monotonic clock.
     * @param {object} [attempt] Given the address the fetch is on and the kind of
     * document asked for there, for a caller that gives the fetch up to pass to
     * abandoned. Where it holds a `textToLog` function, that gives the text to log
     * for the address and for why it could not be read.
     * @returns {Promise<object>} The directory entry.
     */
    fetch(url: string, agentType: string, deadline: number, attempt?: object): Promise<object>;
    /**
     * The entry for a fetch the caller gives up, once that has been logged. The
     * fetch is not canceled, but logs no failure of its own after this.
     *
     * @param {object} attempt The attempt given to fetch.
     * @param {string} reason Why the fetch was given up.
     * @returns {object} The entry.
     */
    abandoned(attempt: object, reason: string): object;
    /**
     * Read a directory the agent carried inline in a data: URI.
     *
     * @param {string} url The data: URI.
     * @param {Buffer} content The directory bytes.
     * @returns {object} The directory entry.
     */
    readInline(url: string, content: Buffer): object;
    fetchDirectory(attempt: any, deadline: any, card: any): Promise<object>;
    /**
     * Fetch an agent card and the keys it points to, for a cimd member. The card
     * may carry its keys inline, or name an address they are fetched from, which
     * is checked as the member's own address was.
     *
     * @param {{url: string, agentType: string}} attempt The agent card's address,
     * and the member type.
     * @param {number} deadline The time the fetch is abandoned at, in
     * milliseconds of the monotonic clock.
     * @returns {Promise<object>} The directory entry, carrying the card.
     */
    fetchCardAndKeys(attempt: {
        url: string;
        agentType: string;
    }, deadline: number): Promise<object>;
    /**
     * Fetch an agent card a registry lists, or null where it cannot be read, once
     * the reason has been logged.
     *
     * @param {string} url The agent card's address.
     * @param {number} deadline The time the fetch is abandoned at, in
     * milliseconds of the monotonic clock.
     * @param {object} [attempt] Given the address, for a caller that gives the
     * fetch up to pass to cardFailed.
     * @returns {Promise<object|null>} The card, or null where it cannot be read.
     */
    fetchCard(url: string, deadline: number, attempt?: object): Promise<object | null>;
    /**
     * No card, once the reason has been logged, the first time only.
     *
     * @param {object} attempt The attempt given to fetchCard.
     * @param {string} reason Why the card could not be read.
     * @param {boolean} [tried] Whether a fetch was tried, rather than refused.
     * @returns {null} No card.
     */
    cardFailed(attempt: object, reason: string, tried?: boolean): null;
    /**
     * Fetch an agent card. A card is read only from a 200 that was not redirected
     * and is within the response limit.
     *
     * @param {string} url The agent card's address.
     * @param {number} deadline The time the fetch is abandoned at, in
     * milliseconds of the monotonic clock.
     * @param {AbortSignal} [signal] Ends the fetch sooner.
     * @returns {Promise<{card: (object|null), reason: (string|null),
     * tried: boolean}>} The card, or null and the reason it could not be read, and
     * whether a fetch of it was tried.
     */
    readCard(url: string, deadline: number, signal?: AbortSignal): Promise<{
        card: (object | null);
        reason: (string | null);
        tried: boolean;
    }>;
    /**
     * Read the addresses of the agent cards a registry lists. A registry is a
     * plain text document, one address to a line, and is read only from an
     * address that may be fetched and a 200 within the response limit. Nothing
     * is thrown: anything that goes wrong gives no addresses, because a registry
     * only adds description to a result that is already decided.
     *
     * @param {string} url The registry's address.
     * @param {number} deadline The time the fetch is abandoned at, in
     * milliseconds of the monotonic clock.
     * @param {object} [attempt] Given the address, for a caller that gives the
     * fetch up to pass to registryFailed.
     * @returns {Promise<string[]>} The card addresses, or none.
     */
    fetchRegistry(url: string, deadline: number, attempt?: object): Promise<string[]>;
    /**
     * Ask the client for a document.
     *
     * @param {string} url The address.
     * @param {string} accept The media type asked for.
     * @param {number} deadline The time the fetch is abandoned at, in
     * milliseconds of the monotonic clock.
     * @param {AbortSignal} [signal] Ends the fetch sooner, where it can be.
     * @returns {Promise<object>} The response.
     */
    send(url: string, accept: string, deadline: number, signal?: AbortSignal): Promise<object>;
    /**
     * The body, or null where it is longer than the limit, whether the response
     * declared the length or not.
     *
     * @param {object} response The response.
     * @returns {Buffer|null} The body, or null where it is too long.
     */
    readBody(response: object): Buffer | null;
    /**
     * A failed directory entry, once the reason has been logged, unless the fetch
     * was given up, which was logged then.
     *
     * @param {object} attempt The address that was asked for, the kind of document
     * it was asked for as, and whether the fetch was given up.
     * @param {string} reason Why the directory could not be read.
     * @param {boolean} [tried] Whether a fetch was tried, rather than refused.
     * @returns {object} The entry.
     */
    failed(attempt: object, reason: string, tried?: boolean): object;
    /**
     * Log a key directory or an agent card that could not be read. The first time
     * a fetch of each address was tried for each kind of document is a warning,
     * for as many of them as are remembered, and every other time is a debug
     * message. One that was refused, so was never tried, is a debug message and is
     * not remembered. They are all forgotten an hour after the first of them was
     * warned of.
     *
     * @param {string} message The message template.
     * @param {{url: string, agentType: string,
     * textToLog?: function(string): string}} attempt The address that was asked
     * for, the kind of document it was asked for as, and what gives the text to
     * log, where there is a request.
     * @param {string} reason Why it could not be read.
     * @param {boolean} tried Whether a fetch was tried.
     * @param {{keys: Set<string>, since: number}} [warned] What has been warned
     * of, and when the first of it was.
     */
    logUnread(message: string, attempt: {
        url: string;
        agentType: string;
        textToLog?: (arg0: string) => string;
    }, reason: string, tried: boolean, warned?: {
        keys: Set<string>;
        since: number;
    }): void;
    /**
     * No card addresses, once the reason has been logged, the first time only.
     *
     * @param {{url: string}} attempt The attempt given to fetchRegistry.
     * @param {string} reason Why the registry could not be read.
     * @returns {string[]} No addresses.
     */
    registryFailed(attempt: {
        url: string;
    }, reason: string): string[];
    /**
     * Log a directory whose key times were in milliseconds, which the drafts
     * give in seconds.
     *
     * @param {object} attempt The attempt, with the address the directory came
     * from.
     * @param {object} directory The directory.
     */
    logKeyTimes(attempt: object, directory: object): void;
}
/**
 * A successful directory entry holding the directory that was read.
 *
 * @param {object} directory The directory that was read.
 * @param {number} fetchedAt When the fetch finished, in milliseconds of the
 * monotonic clock.
 * @param {number|null} maxAge The response's max-age in milliseconds, or null.
 * @param {object} [card] The agent card the keys came from, for a cimd member.
 * @returns {object} The entry.
 */
export function succeeded(directory: object, fetchedAt: number, maxAge: number | null, card?: object): object;
/**
 * A failed directory entry holding the reason the fetch did not complete.
 *
 * @param {number} fetchedAt When the fetch finished, in milliseconds of the
 * monotonic clock.
 * @param {string} reason Why the fetch failed.
 * @returns {object} The entry.
 */
export function failed(fetchedAt: number, reason: string): object;
/**
 * The value of the named header, joined with ', ' where it appears more than
 * once, or null where the response does not carry it. Names are matched
 * without regard to case. The response's headers may be an array of
 * `[name, value]` pairs or a plain object.
 *
 * @param {object} response The response.
 * @param {string} name The header name.
 * @returns {string|null} The header value, or null where it is absent.
 */
export function headerValue(response: object, name: string): string | null;
/**
 * The card addresses a registry lists. A registry is a plain text document,
 * one address to a line. Everything after a '#' on a line is a comment, a line
 * with no address is skipped, and only an address that may be fetched is kept,
 * because a registry chooses the addresses the element then reads.
 *
 * @param {string} text The registry text.
 * @returns {string[]} The card addresses.
 */
export function parseRegistry(text: string): string[];
