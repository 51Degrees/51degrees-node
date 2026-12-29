/**
 * The agent cards the configured registries list. Each registry is read on its
 * own, in the background, and is kept for an hour from the end of its fetch. A
 * signature that a card could match starts the reads that are due, so nothing
 * is fetched while none arrives. A registry and its cards are fetched one after
 * another, and take none of the places of the key directory fetches.
 */
export class RegistryCards {
    /**
     * Nothing is read until a read is started.
     *
     * @param {object} options What the cards are read with.
     * @param {string[]} options.registries The addresses of the registries.
     * @param {object} options.fetcher Fetches the registries and the cards.
     * @param {Function} options.monotonicClock Reads a time in milliseconds that
     * setting the system clock does not move.
     * @param {number} options.fetchTimeout The longest one fetch may take, in
     * milliseconds.
     * @param {Function} options.log Writes a message at a log level.
     */
    constructor({ registries, fetcher, monotonicClock, fetchTimeout, log }: {
        registries: string[];
        fetcher: object;
        monotonicClock: Function;
        fetchTimeout: number;
        log: Function;
    });
    fetcher: object;
    monotonicClock: Function;
    fetchTimeout: number;
    log: Function;
    registries: {
        url: string;
        fetched: any;
        waitEnd: any;
        cards: Map<any, any>;
        before: Map<any, any>;
        fetching: boolean;
        read: Promise<void>;
    }[];
    waiting: Set<any>;
    /**
     * Start a read of every registry that was never read, or whose last fetch
     * ended an hour ago, unless one runs already.
     */
    startDue(): void;
    /**
     * The card whose keys are at an address, from the first registry that has one
     * in its hour, waiting for it where none has and one may still be read. A
     * request waits no longer than its budget, and only within the first fetch
     * timeout of the read that started last.
     *
     * @param {string} keyUrl The address the keys are at.
     * @param {number} budget The longest to wait, in milliseconds.
     * @returns {Promise<object|null>} The card, or null where there is none.
     */
    find(keyUrl: string, budget: number): Promise<object | null>;
    /**
     * The card to use now for the keys at an address.
     *
     * @param {string} keyUrl The address the keys are at.
     * @returns {object|null} The card, or null where there is none.
     */
    held(keyUrl: string): object | null;
    /**
     * Wait for a card, or for a read to end.
     *
     * @param {string} keyUrl The address the keys of the card are at.
     * @param {number} limit The longest to wait, in milliseconds.
     * @returns {Promise<boolean>} Whether there is something new to look at.
     */
    isWoken(keyUrl: string, limit: number): Promise<boolean>;
    /**
     * Read a registry, and wake every request that waits once that has ended.
     *
     * @param {object} registry The registry.
     * @returns {Promise<void>} Settles once the read has ended.
     */
    run(registry: object): Promise<void>;
    /**
     * Read a registry and each card it lists, to the end of the list, however
     * long that takes. It ends early only where the client does not end a fetch.
     *
     * @param {object} registry The registry.
     * @returns {Promise<void>} Settles once the read has ended.
     */
    readAll(registry: object): Promise<void>;
    /**
     * Have a card used, whose fetch ended now. Where a card the registry lists
     * before it names the same keys that one stays, so every request is given the
     * same card.
     *
     * @param {object} registry The registry that lists the card.
     * @param {object} card The card.
     * @param {string} cardUrl The address of the card.
     */
    add(registry: object, card: object, cardUrl: string): void;
    /**
     * Fetch one registry or card within a fetch timeout of its own. A client that
     * has not ended it by then has a second more, and after that it counts as
     * still running, so no more than one is ever left with the client.
     *
     * @param {object} registry The registry.
     * @param {Function} start Starts the fetch, given the time it is abandoned at
     * and the attempt, and never rejects.
     * @param {Function} failed Logs the attempt as failed, for a reason.
     * @returns {Promise<*>} What the fetch gave, or null where it ran out of time.
     */
    fetch(registry: object, start: Function, failed: Function): Promise<any>;
}
