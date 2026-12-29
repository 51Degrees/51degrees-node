/**
 * The key directory cache. It is bounded, because a sender chooses the
 * Signature-Agent value and could otherwise fill memory, and it ages entries
 * itself so a stale directory keeps answering whilst a fresh copy is fetched.
 * A failed fetch is remembered for the shorter negative lifetime, and keys
 * already held answer for at most one further lifetime, whether refreshes keep
 * failing or none was asked for, because taking a directory offline is how an
 * agent withdraws a key.
 */
export class DirectoryCache {
    /**
     * Builds the cache from its dependencies and cache periods.
     *
     * @param {object} options The cache's dependencies.
     * @param {object} options.fetcher The fetcher, with `fetch`, `abandoned`,
     * `logUnread` and `readInline`.
     * @param {Function} [options.clock] Reads the time in milliseconds since the
     * Unix epoch.
     * @param {Function} [options.monotonicClock] Reads a time in milliseconds
     * that setting the system clock does not move, which limits each fetch
     * and gives the age of what is held.
     * @param {number} options.size The most directories held.
     * @param {object} options.times The cache periods, all in milliseconds:
     * `lifetime`, `negativeLifetime`, `waitBudget` and `fetchTimeout`.
     * @param {number} [options.maxFetchesRunning] The most fetches run at once.
     */
    constructor(options: {
        fetcher: object;
        clock?: Function;
        monotonicClock?: Function;
        size: number;
        times: object;
        maxFetchesRunning?: number;
    });
    fetcher: object;
    clock: Function;
    monotonicClock: Function;
    size: number;
    times: object;
    maxFetchesRunning: number;
    slots: Map<any, any>;
    running: number;
    /**
     * Find the directory for an agent.
     *
     * @param {object} agent A Signature-Agent entry.
     * @param {number} [budget] The time left to the request's shared wait budget,
     * in milliseconds; without one the configured budget stands.
     * @param {function(string): string} [textToLog] Gives the text to log for a
     * text, for a fetch this request starts.
     * @returns {Promise<{resolved: object}|{pending: true}>} The directory
     * entry, or that the fetch had not finished when the wait budget ran out.
     */
    lookup(agent: object, budget?: number, textToLog?: (arg0: string) => string): Promise<{
        resolved: object;
    } | {
        pending: true;
    }>;
    /**
     * The slot for an address. The key carries the member type as well as the
     * address, because what a fetch does with the address depends on the type,
     * so a request naming another agent's address under the wrong type must not
     * cache a failure that answers the real agent.
     *
     * @param {string} url The address.
     * @param {string} agentType The member type.
     * @returns {Slot} The slot.
     */
    slot(url: string, agentType: string): Slot;
    /**
     * Fetch one directory, taking one of the places among the fetches allowed to
     * run at once. A fetch that cannot start is a failure dated the earliest
     * time there is, so the next request tries again.
     *
     * @param {string} url The address.
     * @param {string} agentType The member type.
     * @param {function(string): string} [textToLog] Gives the text to log for a
     * text.
     * @returns {Promise<object>} The directory entry.
     */
    load(url: string, agentType: string, textToLog?: (arg0: string) => string): Promise<object>;
}
/**
 * A fetch of one directory that any number of requests can wait on for a
 * limited time. The fetch carries on whether a waiter gives up or not, so the
 * next request reads back the finished result.
 */
export class Pending {
    /**
     * Wraps a fetch and records its result the first time it settles.
     *
     * @param {Promise<object>} promise The fetch, resolving with a directory
     * entry.
     */
    constructor(promise: Promise<object>);
    settled: boolean;
    value: object;
    promise: Promise<object>;
    /**
     * Reads the settled result without waiting.
     *
     * @returns {object|null} The result where it has settled, else null.
     */
    get(): object | null;
    /**
     * Wait for the result for at most `budget` milliseconds, returning null
     * where it is still being worked out after that. A budget longer than a Node
     * timer can run for is held to that, about 24.8 days.
     *
     * @param {number} budget The wait budget in milliseconds.
     * @returns {Promise<object|null>} The result, or null where it is not ready.
     */
    wait(budget: number): Promise<object | null>;
}
/**
 * The entry the fetch resolves to, or a failed entry where it does not settle
 * within the limit. The fetch is not canceled, but its slot is freed, so a
 * client that never settles cannot hold a fetch slot for ever.
 *
 * @param {Promise<object>} promise The fetch.
 * @param {number} limitMs The longest to wait, in milliseconds.
 * @param {Function} abandoned Gives the entry for a fetch that did not settle
 * within the limit, or that threw, from the reason.
 * @returns {Promise<object>} The directory entry.
 */
export function fetchWithLimit(promise: Promise<object>, limitMs: number, abandoned: Function): Promise<object>;
export const MAXIMUM_FETCHES_RUNNING: 64;
/**
 * What the cache holds for one address: the latest fetch, and the last fetch
 * that read the directory, which answers whilst a refresh runs or keeps
 * failing.
 */
declare class Slot {
    /**
     * Holds the loader used to start a fetch for this address.
     *
     * @param {Function} load Starts a fetch, resolving with a directory entry,
     * given what the request it is for logs its text with.
     */
    constructor(load: Function);
    load: Function;
    current: Pending;
    lastSuccess: any;
    resolve(clock: any, times: any, budget: any, textToLog: any): Promise<{
        pending: boolean;
        resolved?: undefined;
    } | {
        resolved: any;
        pending?: undefined;
    }>;
    wait(pending: any, clock: any, times: any, budget: any): Promise<{
        pending: boolean;
        resolved?: undefined;
    } | {
        resolved: any;
        pending?: undefined;
    }>;
    answer(entry: any, clock: any, times: any): any;
    /**
     * The keys last read, where they are less than two lifetimes old.
     *
     * @param {Function} clock Reads a time in milliseconds that setting the
     * system clock does not move.
     * @param {object} times The cache periods.
     * @returns {object|null} The last directory read, or null.
     */
    usableKnown(clock: Function, times: object): object | null;
    remember(entry: any): void;
    /**
     * The current fetch, starting the first one where there is none.
     *
     * @param {function(string): string} [textToLog] Given to a fetch it starts.
     * @returns {Pending} The current fetch.
     */
    currentOrStart(textToLog?: (arg0: string) => string): Pending;
    /**
     * Start a fresh fetch in place of `observed`, unless another request already
     * has.
     *
     * @param {Pending} observed The fetch seen to be stale.
     * @param {function(string): string} [textToLog] Given to a fetch it starts.
     */
    startRefresh(observed: Pending, textToLog?: (arg0: string) => string): void;
}
export {};
