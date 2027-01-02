export = ShareUsage;
declare const ShareUsage_base: typeof import("fiftyone.pipeline.engines/types/engine");
/**
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */
/**
 * The ShareUsage element sends usage data to 51Degrees in zipped batches
 */
declare class ShareUsage extends ShareUsage_base {
    /**
     * The time in milliseconds, from a clock that only goes forward, which
     * decides when the values that do not change while the element lives are
     * written again. Tests replace it to move time on.
     *
     * @returns {number} the time now in milliseconds
     */
    static now(): number;
    /**
     * Constructor for ShareUsage engine
     *
     * @param {object} options settings object for share usage.
     * @param {number} options.interval If exactly the same evidence values
     * are seen multiple times within this time limit (in milliseconds) then
     * they will only be shared once.
     * @param {number} options.requestedPackageSize The usage element
     * will group data into single requests before sending it.
     * This setting controls the minimum number of entries before
     * data is sent. The default is 50, or maximumQueueSize if that is smaller.
     * If you are sharing large amounts of data, increasing this value
     * is recommended in order to reduce the overhead of sending HTTP
     * messages.
     * For example, the 51Degrees cloud service uses a value of 2500.
     * @param {string} options.cookie The name of the cookie that holds the
     * session id. It has no effect unless trackSession is true. The cookie
     * itself is never shared unless its name starts with '51D_', as no other
     * cookie is.
     * @param {boolean} [options.shareAllQueryStringParameters] Deprecated, and
     * has no effect. A query string or HTTP form parameter is shared when its
     * name starts with '51D_' or a Flow Element of the Pipeline accepts it,
     * whatever the settings, apart from the evidence that is never shared.
     * @param {Array<string>|string|null} [options.queryWhitelist] Deprecated,
     * and has no effect, as shareAllQueryStringParameters says.
     * @param {Array<string>|string} options.headerBlacklist By default, all
     * HTTP headers except Cookie are shared. Individual headers can be
     * excluded from sharing by adding them to this list, or to one comma
     * separated string of them, as a configuration file gives a list.
     * @param {number} options.sharePercentage approximate proportion of
     * requests to be shared. 1 = 100%, 0.5 = 50%, etc..
     * @param {string} options.endpoint The target destination for usage
     * sharing data. The default is https://devices-v4.51degrees.com/new.ashx.
     * @param {boolean} options.shareAll If true, all evidence is shared apart
     * from the email address, the salt used for hashed email identifiers, the
     * request's query string and path, a sealed Human Confidence result and
     * its page id, and every cookie whose name does not start with '51D_'.
     * False by default.
     * @param {boolean} options.trackSession If true, the cookie named by
     * cookie is used to tell user sessions apart, so evidence already shared
     * is shared again when it comes from a new session. False by default. It
     * needs cookie to be set, and works the same whether or not shareAll is
     * true.
     * @param {number} options.maximumQueueSize The most entries held while
     * waiting to be sent. When the queue is full, new entries are dropped. The
     * default is 1000, or ten times requestedPackageSize if that is larger. The
     * queue is also full when its entries hold 64 Mi characters together, or
     * 8,192 for each entry it may hold if that is more, up to 256 million. An
     * entry longer than that divided by requestedPackageSize is dropped.
     * @param {number} options.requestTimeout The time in milliseconds to wait
     * for the service to answer before the send counts as failed. 60000 by
     * default.
     * @param {number} options.failuresToEnterRecovery The number of failed
     * sends within failuresWindowSeconds that pauses sending, from 1 to 100.
     * Usage data is still queued while sending is paused. 10 by default.
     * @param {number} options.failuresWindowSeconds The time in seconds over
     * which failed sends are counted. 100 by default.
     * @param {number} options.initialRecoveryDelaySeconds The length in
     * seconds of the first pause after failed sends. 2 by default.
     * @param {number} options.maxRecoveryDelaySeconds The longest a pause can
     * be, in seconds. 300 by default.
     * @param {number} options.recoveryMultiplier What the pause is multiplied
     * by each time the send tried when a pause ends fails. 2 by default.
     * @throws {RangeError} when maximumQueueSize is smaller than
     * requestedPackageSize, or a setting of the back off is out of range
     */
    constructor({ interval, requestedPackageSize, cookie, shareAllQueryStringParameters, queryWhitelist, headerBlacklist, sharePercentage, endpoint, shareAll, trackSession, maximumQueueSize, requestTimeout, failuresToEnterRecovery, failuresWindowSeconds, initialRecoveryDelaySeconds, maxRecoveryDelaySeconds, recoveryMultiplier }?: {
        interval: number;
        requestedPackageSize: number;
        cookie: string;
        shareAllQueryStringParameters?: boolean;
        queryWhitelist?: Array<string> | string | null;
        headerBlacklist: Array<string> | string;
        sharePercentage: number;
        endpoint: string;
        shareAll: boolean;
        trackSession: boolean;
        maximumQueueSize: number;
        requestTimeout: number;
        failuresToEnterRecovery: number;
        failuresWindowSeconds: number;
        initialRecoveryDelaySeconds: number;
        maxRecoveryDelaySeconds: number;
        recoveryMultiplier: number;
    }, ...args: any[]);
    trackingCookie: string;
    shareAll: boolean;
    trackSession: boolean;
    evidenceKeyFilter: import("fiftyone.pipeline.core/types/basicListEvidenceKeyFilter");
    keptEvidenceKeyFilter: ShareUsageEvidenceKeyFilter;
    dataEvidenceKeyFilter: ShareUsageEvidenceKeyFilter;
    trackerEvidenceKeyFilter: ShareUsageTrackerEvidenceKeyFilter;
    tracker: ShareUsageTracker;
    requestedPackageSize: number;
    sharePercentage: number;
    shareData: any[];
    queuedCharacters: number;
    dropped: number;
    maximumQueueSize: number;
    maximumQueueCharacters: number;
    maximumEntryCharacters: number;
    requestTimeout: number;
    backOff: ShareUsageBackOff;
    sending: boolean;
    resumeTimer: any;
    processId: `${string}-${string}-${string}-${string}-${string}`;
    invariantWrittenAt: number;
    endpoint: url.URL;
    http: typeof import("http") | typeof import("https");
    /**
     * Internal process method which uses the ShareUsageTracker
     * to determine whether to add usage data to a batch and adds it if necessary.
     *
     * @param {FlowData} flowData flowData to process
     */
    processInternal(flowData: FlowData): void;
    /**
     * The values the element finds to share, before its rules leave any out.
     * They are every value of the web request the web integration supplied
     * as server.http-request, under the key each has as evidence, and every
     * evidence value. Keys ignore letter case, so a key in both places is
     * one value, under the evidence spelling. The web request itself is not
     * one of them.
     *
     * @param {FlowData} flowData the flow data to look in
     * @returns {object} the values, keyed as evidence is
     */
    getFoundEvidence(flowData: FlowData): object;
    /**
     * Creates a ShareUsageData instance populated from the evidence
     * within the flow data provided.
     *
     * @param {FlowData} flowData the flow data containing the evidence to use
     * @returns {ShareUsageData} New ShareUsageData instance, populated from the evidence
     * provided
     */
    getDataFromEvidence(flowData: FlowData): ShareUsageData;
    /**
     * Whether a key is shared. A query string or form parameter the filter
     * leaves out is still shared when a Flow Element of the Pipeline accepts
     * it, being Evidence the Pipeline uses, as the element's specification
     * lists it where the element gives that list. Evidence that is never shared
     * stays left out.
     *
     * @param {ShareUsageEvidenceKeyFilter} filter the filter to ask first
     * @param {string} key the evidence key
     * @param {FlowData} flowData the flow data being processed
     * @returns {boolean} true if the key is shared
     */
    shares(filter: ShareUsageEvidenceKeyFilter, key: string, flowData: FlowData): boolean;
    /**
     * Marks the usage sharing element, which a Pipeline builder puts after
     * every other Flow Element, outside any parallel group, and refuses
     * anywhere else.
     *
     * @returns {boolean} true
     */
    get isUsageSharing(): boolean;
    getConstantXml(): string;
    constantXml: string;
    /**
     * Internal method which adds to the share usage bundle (generating XML)
     *
     * @param {object} data key value store of current
     * evidence in FlowData (filtered by the ShareUsageEvidenceKeyFilter)
     */
    addToShareUsage(data: object): void;
    /**
     * Counts an entry that is dropped, and logs the first and then one in every
     * QUEUE_FULL_LOG_EVERY.
     *
     * @param {string} reason why the entry is dropped
     */
    drop(reason?: string): void;
    /**
     * Internal method to start sending the share usage bundle to the 51Degrees
     * servers. Nothing starts if a message is already being sent, if fewer
     * than requestedPackageSize entries are queued, or while sending is paused
     * after failed sends, in which case a timer starts sending when the pause
     * ends.
     */
    sendShareUsage(): void;
    /**
     * Start sending when the pause ends.
     *
     * @param {number} pause the milliseconds until the pause ends
     */
    scheduleResume(pause: number): void;
    /**
     * Send one message of at most twice requestedPackageSize entries, then the
     * next until fewer than requestedPackageSize are queued or a failed send
     * pauses sending.
     */
    sendNext(): void;
    /**
     * Post one message to the 51Degrees servers.
     *
     * @param {string} data the XML to send
     * @param {Function} done called once with true if the service accepted the
     * message, or false if the send failed
     */
    post(data: string, done: Function): void;
    /**
     * Return a list of FlowElements in the pipeline.
     * If the list is null then populate from the pipeline.
     * If there are multiple or no pipelines then log an error.
     *
     * @returns {Array<FlowElement>} list of flow elements
     */
    getFlowElements(): Array<FlowElement>;
    /**
     * @type {Array<FlowElement>}
     */
    flowElements: Array<FlowElement>;
}
declare namespace ShareUsage {
    export { FlowData, FlowElement };
}
import ShareUsageEvidenceKeyFilter = require("./shareUsageEvidenceKeyFilter");
import ShareUsageTrackerEvidenceKeyFilter = require("./shareUsageTrackerEvidenceKeyFilter");
import ShareUsageTracker = require("./shareUsageTracker");
import ShareUsageBackOff = require("./shareUsageBackOff");
import url = require("url");
/**
 * Internal class that is used to store details of data in memory
 * prior to it being sent to 51Degrees.
 */
declare class ShareUsageData {
    evidenceData: {};
    fieldOrder: Map<any, any>;
    sessionId: string;
    clientIP: string;
    sequence: string;
    /**
     * Try to add data to shared usage
     *
     * @param {string} key key to add by
     * @param {*} value value to add
     */
    tryAddToData(key: string, value: any): void;
}
type FlowData = import("fiftyone.pipeline.core/types/flowData");
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
