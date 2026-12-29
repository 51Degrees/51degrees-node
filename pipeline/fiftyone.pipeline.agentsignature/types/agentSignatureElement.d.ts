export = AgentSignatureElement;
declare const AgentSignatureElement_base: typeof import("fiftyone.pipeline.core/types/flowElement");
/**
 * Reads the three HTTP headers an automated agent sends when it signs its
 * request under the IETF Web Bot Auth protocol, checks the signature against
 * the public key the agent publishes, and reports what the signature proves.
 * It gives its own properties, and changes no other element's data.
 */
declare class AgentSignatureElement extends AgentSignatureElement_base {
    /**
     * Makes the element. readme.md describes each option.
     *
     * @param {object} [options] the options
     * @throws {Error} when the options need a fiftyone.pipeline.core package newer
     * than the one installed
     * @throws {RangeError} when a period, a size, or the fixed scheme is out of
     * range
     */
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
    registryCards: RegistryCards;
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
     * Called when the element joins a pipeline. Starts the reachability check,
     * once, now that the element has a log to write to.
     *
     * @param {Pipeline} pipeline The pipeline the element joins.
     */
    onRegistered(pipeline: Pipeline): void;
    _registered: boolean;
    /**
     * A card describing the agent whose keys are at `keyUrl`, from a configured
     * registry, or null where there is none. The registries are read in the
     * background, and a request that arrives before its card was read waits at
     * most the wait budget and then gets no card, because a card never changes
     * whether a signature is valid.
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
import { RegistryCards } from "./registries";
import C = require("./constants");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
type Pipeline = import("fiftyone.pipeline.core/types/pipeline");
