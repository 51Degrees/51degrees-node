export = AgentSignatureElement;
declare const AgentSignatureElement_base: typeof import("fiftyone.pipeline.core/types/flowElement");
/**
 * Reads the three HTTP headers an automated agent sends when it signs its
 * request under the IETF Web Bot Auth protocol, checks the signature against
 * the public key the agent publishes, and reports what the signature proves.
 * Where the request carries a signature tagged web-bot-auth, it sets
 * `device.IsCrawler` true through the data it shares with the device element,
 * whatever the signature's outcome. It writes no device data, and adds no
 * error, where the pipeline has no device element.
 */
declare class AgentSignatureElement extends AgentSignatureElement_base {
    constructor(options?: {}, ...args: any[]);
    clock: any;
    monotonicClock: any;
    clockSkew: number;
    maxLifetime: number;
    allowLegacySignatureAgent: boolean;
    allowInlineDirectory: boolean;
    trustForwardedEvidence: boolean;
    /** @type {string|null} */
    fixedScheme: string | null;
    waitBudget: number;
    fetchTimeout: number;
    fetcher: Fetcher;
    reachabilityFetcher: Fetcher;
    cache: any;
    reachabilityCheckUrl: any;
    reachabilityCheckDone: Promise<void>;
    registries: any[];
    ignoredRegistries: any[];
    _cardsByKeyUrl: Promise<Map<string, object>>;
    _sharedSecretKeys: Set<any>;
    _sharedSecretSince: number;
    evidenceKeyFilter: import("fiftyone.pipeline.core/types/basicListEvidenceKeyFilter");
    properties: {
        [C.PROPERTY_STATUS]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_REASON]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_AGENT]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_KEY_ID]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_ALGORITHM]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_CREATED]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_EXPIRES]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_NONCE]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_PURPOSE]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_NAME]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_PRODUCT_TOKEN]: {
            type: string;
            description: string;
        };
        [C.PROPERTY_CARD_URL]: {
            type: string;
            description: string;
        };
    };
    processInternal(flowData: any): Promise<void>;
    /**
     * Give the flow data this element's properties.
     *
     * @param {FlowData} flowData The flow data being processed.
     * @param {object} properties The property values by property name.
     */
    setProperties(flowData: FlowData, properties: object): void;
    /**
     * Check the signature of a request that carries either signature header, and
     * report what it proves.
     *
     * @param {FlowData} flowData The flow data being processed.
     */
    checkSignature(flowData: FlowData): Promise<void>;
    /**
     * Set IsCrawler to true in the device data. Where the pipeline has no device
     * element there is nothing to set. A member of a parallel group may not
     * write another element's data, which the pipeline was warned of when it was
     * built, so the request goes on without it.
     *
     * @param {FlowData} flowData The flow data being processed.
     */
    setIsCrawler(flowData: FlowData): void;
    _setValueChecked: boolean;
    /**
     * Called when the element joins a pipeline. Warns where the element is
     * placed so that it cannot set IsCrawler, and starts the reachability check,
     * once, now that the element has a log to write to.
     *
     * @param {Pipeline} pipeline The pipeline the element joins.
     */
    onRegistered(pipeline: Pipeline): void;
    _registered: boolean;
    /**
     * A card describing the agent whose keys are at `keyUrl`, from a configured
     * registry, or null where there is none. The registries are read once, in
     * the background; a request that arrives before that finishes waits at most
     * the wait budget and then gets no card, because a card never changes whether
     * a signature is valid.
     *
     * @param {string} keyUrl The address the agent's keys are at.
     * @param {number} [budget] The time left to the request's shared wait budget,
     * in milliseconds; without one the configured budget stands.
     * @returns {Promise<object|null>} The card, or null where there is none.
     */
    findCardInRegistries(keyUrl: string, budget?: number): Promise<object | null>;
    /**
     * Log a signature made with a shared secret, which the protocol forbids and
     * which points at a misconfigured agent. The first time for each key id is a
     * warning, for as many key ids as are remembered, and every other time is a
     * debug message. The key ids are all forgotten an hour after the first of them
     * was warned of.
     *
     * @param {string} algorithm The algorithm the signature was made with.
     * @param {string} keyId The key id the signature named.
     * @param {function(string): string} [textToLog] Gives the text of the key id
     * to log, before it is cut. It is logged as it is without one.
     */
    reportSharedSecret(algorithm: string, keyId: string, textToLog?: (arg0: string) => string): void;
    /**
     * Read every configured registry and the cards it lists, one after another,
     * sharing one time limit, into a map from the address a card's keys are at to
     * the card. A registry or card that cannot be read is logged and skipped,
     * because a card only adds description to a result that is already decided.
     * The time limit holds for a client that never answers as well. The read of
     * a registry ends with a warning that says how many of its cards could not be
     * read, if any, and each registry the time limit left unread has a warning.
     *
     * @returns {Promise<Map<string, object>>} The cards, by key address.
     */
    loadCards(): Promise<Map<string, object>>;
    /**
     * Log how many of the cards a registry lists could not be read, if any, once
     * its read has ended.
     *
     * @param {{url: string, listed: number, unread: number}} count The registry's
     * address, how many cards it lists, and how many of them are unread.
     */
    logUnreadCards({ url, listed, unread }: {
        url: string;
        listed: number;
        unread: number;
    }): void;
    /**
     * Read the registries and their cards into `cards` until the deadline.
     *
     * @param {Map<string, object>} cards The cards read, by key address.
     * @param {number} deadline The time the reading is abandoned at, in
     * milliseconds of the monotonic clock.
     * @param {object} reading Holds the registries left to read, and is given the
     * registry being fetched, or the count of the one whose cards are being read
     * and the card being fetched. The caller sets `stopped` to end the reading,
     * and logs what it was on.
     * @returns {Promise<void>} Settles once the reading has ended.
     */
    readRegistries(cards: Map<string, object>, deadline: number, reading: object): Promise<void>;
    /**
     * Where an address to check has been configured, fetch it once in the
     * background and say in the log whether this deployment can reach an agent's
     * keys. Nothing is awaited and nothing is thrown, because an element that
     * reached the network while joining a pipeline would hold up a site starting
     * when the network was down. The check ends at the fetch timeout for a client
     * that never answers as well. The outcome changes nothing a request sees.
     */
    startReachabilityCheck(): void;
}
declare namespace AgentSignatureElement {
    export { FlowData, Pipeline };
}
import { Fetcher } from "./fetcher";
import C = require("./constants");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
type Pipeline = import("fiftyone.pipeline.core/types/pipeline");
