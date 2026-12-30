export = CloudRequestEngine;
declare const CloudRequestEngine_base: typeof import("fiftyone.pipeline.engines/types/engine");
declare class CloudRequestEngine extends CloudRequestEngine_base {
    /**
     * Constructor for CloudRequestEngine
     *
     * @param {object} options options object
     * @param {string} options.resourceKey resourcekey for cloud service
     * @param {string} options.licenseKey licensekey for cloud service, beside
     * a resourceKey or on its own. On its own, requestedProperties is
     * required.
     * @param {Array<string>|string} options.requestedProperties the fully
     * qualified names of the properties to ask for, such as device.ismobile,
     * as a list or one comma separated string. Beside a resourceKey the cloud
     * service adds them to the properties the resource key carries.
     * @param {string} options.baseURL url the cloud service is located at
     * if overriding default
     * @param {string} options.cloudRequestOrigin The value to set for the Origin
     * header when making requests to the cloud service.
     * This is used by the cloud service to check that the request is being
     * made from a origin matching those allowed by the resource key.
     * For more detail, see the 'Request Headers' section in the
     * <a href="https://cloud.51degrees.com/api-docs/index.html">cloud documentation</a>.
     * @param {RequestClient} options.requestClient Set predefined RequestClient.
     * @param {CloudDiscoveryState|string|object} [options.discoveryState] a
     * saved copy of discovery for the same keys, from getDiscoveryState, as
     * the copy, its JSON text or that JSON parsed. The engine then makes no
     * discovery request.
     * A blank value is the option unset, so the engine discovers for
     * itself, and text that is not the copy's JSON is refused.
     * @param {number} [options.timeoutSeconds] the longest each request to
     * the cloud service may take, from when it starts until its answer has
     * arrived in full, after which it is stopped and fails. 2 by default.
     * Zero or less means no limit.
     * @param {number} [options.recoverySeconds] the recovery period, being
     * how long the engine waits before it tries discovery again once
     * failuresToEnterRecovery requests have failed discovery within
     * failuresWindowSeconds, counting failures that would not stop the
     * build, such as no answer or a 5xx. Requests in that time fail at once.
     * 60 by default. Zero or less means there is no recovery period.
     * @param {number} [options.failuresToEnterRecovery] how many requests
     * must fail discovery within failuresWindowSeconds to start the recovery
     * period. 10 by default.
     * @param {number} [options.failuresWindowSeconds] the time within which
     * failuresToEnterRecovery requests must fail discovery to start the
     * recovery period. 100 by default.
     */
    constructor({ resourceKey, licenseKey, requestedProperties, baseURL, cloudRequestOrigin, requestClient, discoveryState, timeoutSeconds, recoverySeconds, failuresToEnterRecovery, failuresWindowSeconds }: {
        resourceKey: string;
        licenseKey: string;
        requestedProperties: Array<string> | string;
        baseURL: string;
        cloudRequestOrigin: string;
        requestClient: RequestClient;
        discoveryState?: CloudDiscoveryState | string | object;
        timeoutSeconds?: number;
        recoverySeconds?: number;
        failuresToEnterRecovery?: number;
        failuresWindowSeconds?: number;
    }, ...args: any[]);
    resourceKey: string;
    licenseKey: string;
    requestedProperties: string[];
    timeoutSeconds: number;
    recoverySeconds: number;
    failuresToEnterRecovery: number;
    failuresWindowSeconds: number;
    notCoveredReported: boolean;
    cloudRequestOrigin: string;
    requestClient: RequestClient;
    baseURL: string;
    evidenceKeys: any[];
    evidenceKeysFetched: boolean;
    flowElementProperties: {};
    /**
     * A copy of what discovery fetched, which a later engine for the same keys
     * can be given as its discoveryState so that it makes no discovery
     * request. There is a copy once both discovery requests have answered,
     * for example once ready() has resolved, or when the engine was given one.
     *
     * @returns {CloudDiscoveryState|undefined} the copy, or undefined before
     * then
     */
    getDiscoveryState(): CloudDiscoveryState | undefined;
    /**
     * Starts a page that runs the 51Degrees browser tests. The engine gives
     * the page a new transaction and keeps it, so a sealed Human Confidence
     * result the page sends back redeems only for that page, and only once.
     * Put script in the page as the address of the 51Degrees client script.
     * The page sends the sealed result back as the humanconfidence parameter
     * and page as the humanconfidencepage parameter, and the web integration
     * adds them as the Evidence query.humanconfidence and
     * query.humanconfidencepage.
     *
     * @returns {{page: string, script: string}} the page, and the address of
     * the client script for it
     * @throws {Error} when the engine has no Resource Key
     */
    newHumanConfidencePage(): {
        page: string;
        script: string;
    };
    /**
     * The one Property this engine populates, which is the raw response. It is
     * listed only under the Data Key cloud. The JSON Builder leaves that key
     * out of the page, and no other, so an engine under a Data Key of its own
     * lists only what it was given.
     *
     * @returns {object} the metadata of each Property, by name
     */
    getProperties(): object;
    /**
     * Check if the keys and properties have been fetched.
     *
     * True once the cloud service's evidence keys have arrived and its
     * properties have been read, so they are fetched once rather than for
     * every request.
     *
     * @returns {boolean} True if the keys and properties are fetched and ready; otherwise, false.
     */
    get keysAndPropertiesFetched(): boolean;
    /**
     * Fetches evidence keys and properties data.
     *
     * This method asynchronously fetches evidence keys and properties required for the operation.
     * It uses Promises to handle data retrieval and provides callback functions for success and failure scenarios.
     *
     * @param {Function} resolveCallback - A callback function to be called when the data is successfully fetched.
     * It will receive the current instance as a parameter.
     *
     * @param {Function} rejectCallback - A callback function to be called when an error occurs during data retrieval.
     * It will receive the error information as a parameter.
     */
    fetchEvidenceKeysAndProperties(resolveCallback: Function, rejectCallback: Function): void;
    /**
     * Builds the request from the Evidence, starts it, and adds Element Data
     * whose "cloud" property is the raw JSON response. That property is lazy,
     * its task being the request, so processing does not wait for the
     * response. Readers wait for it with getAsync('cloud'), and the Pipeline
     * waits for it before processing finishes.
     *
     * When an element that runs after this engine is not one that reads lazy
     * properties with getAsync (see onlyAsyncReadersFollow), such as a
     * customer's own element or an engine from an earlier release, the
     * response is waited for here, so that element can read it with get.
     *
     * @param {FlowData} flowData flowData to process
     * @returns {Promise<void>} resolves once the Element Data is set, and the
     * response has arrived where an element after this one needs it
     */
    processInternal(flowData: FlowData): Promise<void>;
    /**
     * Whether the cloud service listed any evidence keys. With none, the
     * cache key would hold no evidence and every request would share one
     * entry, so the cache is not used.
     *
     * @returns {boolean} true when the list of evidence keys is not empty
     */
    hasEvidenceKeys(): boolean;
    /**
     * Has the evidence keys and properties before processing, whatever else
     * is in the pipeline, because the cache key is built from the evidence
     * keys. A process that starts while a discovery attempt is under way,
     * such as the one made when the engine was built, shares its answer. A
     * process that starts after discovery failed tries again, and a failure
     * is the process error.
     *
     * @param {FlowData} flowData FlowData to process
     * @returns {Promise} resolved once the FlowData is processed
     */
    process(flowData: FlowData): Promise<any>;
    discovery: any;
    /**
     * Processes through the cache, except for a request that carries a
     * sealed Human Confidence result, which is neither served from the cache
     * nor stored in it, so it always goes to the cloud service.
     *
     * @param {FlowData} flowData FlowData to process
     * @returns {Promise} resolved once the FlowData is processed
     */
    processWithCache(flowData: FlowData): Promise<any>;
    /**
     * The error messages a failed answer's body gives, being each entry of
     * its errors array, or the no data message when the body is empty. A body
     * that is not JSON, or has no errors array, gives none, so that
     * getErrorsFromResponse describes the failure by its status.
     *
     * @param {string} responseBody the response data to process
     * @param {string} [url] the address the request went to
     * @returns {Array} The error messages
     */
    getErrorMessages(responseBody: string, url?: string): any[];
    /**
     * Text for a log entry or an error message, with the License Key left out
     * whole, and each key in it where the setting holds several. No part of
     * the key is kept, as human-confidence.md asks for every message the
     * engine builds from a request or a response:
     * https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#what-a-package-never-exposes
     *
     * @param {*} text the text
     * @param {Array<string|undefined>} [withheld] other values to leave out,
     * such as a sealed Human Confidence result and its transaction
     * @param {string[]} [keys] what to hide for the License Keys, being the
     * engine's own where this is not given
     * @returns {string} the text without them
     */
    hideSecrets(text: any, withheld?: Array<string | undefined>, keys?: string[]): string;
    /**
     * The text of a log entry about an error of any element. The License Key of
     * every Cloud Request Engine in the Pipeline and the value of every License
     * Key parameter are left out first, and then the sealed Human Confidence
     * result and each transaction, one the request came with included.
     *
     * @param {string} text the text of the error
     * @param {FlowData} flowData the FlowData the error is recorded on
     * @param {*} error the error
     * @param {FlowElement} [failed] the element the error is recorded for
     * @returns {string} the text to log
     */
    errorLogText(text: string, flowData: FlowData, error: any, failed?: FlowElement): string;
    /**
     * A cloud response parsed from JSON.
     *
     * @param {string} text the response
     * @returns {*} the response parsed
     * @throws {SyntaxError} where the response is not JSON
     */
    parseAnswer(text: string): any;
    /**
     * A cloud response with the License Key left out of every string in it, at
     * any depth. The value of any License Key parameter is left out of its null
     * reasons, errors, and warnings. The response is changed in place.
     *
     * @param {*} answer the response, parsed
     * @returns {*} the response without the key
     */
    hideInAnswer(answer: any): any;
    /**
     * The headers of a cloud response for an error to hold, with the License
     * Key left out of each name and value.
     *
     * @param {*} headers the headers
     * @param {string[]} [keys] what to hide for the License Keys, the engine's
     * own by default
     * @returns {*} the headers without the key
     */
    hideInHeaders(headers: any, keys?: string[]): any;
    /**
     * Logs each entry of the warnings array of a cloud response as a warning,
     * with the License Key left out, because the cloud's text can name the
     * key it was sent.
     *
     * @param {*} answer the response, parsed from JSON
     * @param {Array<object>} pipelines the pipelines to log to
     * @param {Array<string|undefined>} [withheld] for a request that carries a
     * sealed Human Confidence result, the other values the warnings must not
     * hold
     * @param {string[]} [keys] what to hide for the License Keys, being the
     * engine's own where this is not given
     */
    logWarnings(answer: any, pipelines: Array<object>, withheld?: Array<string | undefined>, keys?: string[]): void;
    /**
     * Used to handle errors from http requests
     *
     * @param {import('http').ServerResponse} response Responce to get errors from
     * @param {string} [url] the address the request went to
     * @param {Array<string|undefined>} [withheld] for a request that carries a
     * sealed Human Confidence result, the other values to leave out of errors
     * @param {string[]} [keys] what to hide for the License Keys, being the
     * engine's own where this is not given
     * @returns {Array<CloudRequestError>} Array of CloudRequestError from response
     */
    getErrorsFromResponse(response: import("http").ServerResponse, url?: string, withheld?: Array<string | undefined>, keys?: string[]): Array<CloudRequestError>;
    /**
     * The errors an answer with a success status carries, being one for each
     * entry of its errors array, with the license key left out, or one saying
     * the answer is empty. An answer that is not JSON is left to its reader.
     *
     * @param {string} body the answer
     * @param {string} url the address the request went to
     * @param {Array<string|undefined>} [withheld] for a request that carries a
     * sealed Human Confidence result, the other values to leave out of errors
     * @param {string[]} [keys] what to hide for the License Keys, being the
     * engine's own where this is not given
     * @returns {Array<CloudRequestError>} the errors, none for a good answer
     */
    answerErrors(body: string, url: string, withheld?: Array<string | undefined>, keys?: string[]): Array<CloudRequestError>;
    /**
     * Internal process to fetch all the properties available under a resourcekey
     *
     * @returns {Promise<object>} properties from the cloud server
     */
    fetchProperties(): Promise<object>;
    /**
     * Properties transform
     *
     * @param {object} properties properties to transform
     * @returns {object} transformed properties
     */
    propertiesTransform(properties: object): object;
    /**
     * Meta property transform
     *
     * @param {string} key key to check
     * @param {object} value properties to transform
     * @returns {object} transformed properties
     */
    metaPropertyTransform(key: string, value: object): object;
    /**
     * Builds the request from the Flow Data's Evidence and sends it to the
     * cloud service. The request is built before this returns, and the
     * promise that follows never reads the Flow Data.
     *
     * @param {FlowData} flowData
     * FlowData used to extract evidence and send to cloud service
     * for processing
     * @returns {Promise<string>} the raw JSON response, or the errors of a
     * failed request
     */
    getData(flowData: FlowData): Promise<string>;
    /**
     * Compares the requested properties with an answer and logs, once, the
     * names the answer left out. The cloud service drops a property the keys
     * do not cover without naming it, so only the engine can notice. A
     * property present but null counts as answered, because its nullreason
     * says why it has no value. The answer cannot change while the keys and
     * the list stay the same, so one comparison is enough.
     *
     * @param {FlowData} flowData the flow data whose pipeline is logged to
     * @param {string} body the JSON the cloud service answered with
     */
    reportPropertiesNotCovered(flowData: FlowData, body: string): void;
    /**
     * Internal function to get evidenceKeys used by cloud resourcekey
     *
     * @returns {Promise} evidence promise
     */
    getEvidenceKeys(): Promise<any>;
    /**
     * Generate the Content to send in the POST request. One name under
     * several prefixes is sent once, with the value of the prefix that
     * evidence.md ranks highest, being query, header, cookie, server,
     * fiftyone and location, then any other prefix alphabetically. The
     * groups are added lowest precedence first, so a later value replaces
     * an earlier one.
     * If there are evidence keys other than 'query.' that conflict then
     * this is unexpected so a warning will be logged.
     *
     * The engine sends the Evidence that the usage sharing specification
     * shares, or that a Flow Element in the Pipeline accepts, including
     * values the cloud service does not list, because what the cloud service
     * uses changes over time and knowing about the other Evidence is
     * important to continued optimization. The reserved names and the web
     * request view are left out.
     *
     * @param {FlowData} flowData FlowData to get evidence from
     * @returns {object} Evidence Dictionary
     */
    getContent(flowData: FlowData): object;
    /**
     * The evidence the engine sends, being each value in the Flow Data that
     * isSent allows, whether an element accepted it or not. addQueryData
     * then leaves out the reserved names. passedOnValue gives what goes of
     * each value. The accepted values come first, so where the two would give
     * the same name the accepted one is sent.
     *
     * @param {Evidence} evidence the Flow Data's evidence
     * @param {EvidenceKeyFilter} [accepted] the Evidence the Pipeline's Flow
     * Elements accept
     * @returns {object} the evidence keys and values to send
     */
    sendableEvidence(evidence: Evidence, accepted?: import("fiftyone.pipeline.core/types/evidenceKeyFilter")): object;
    /**
     * Whether an evidence key is sent to the cloud service, by the rules of
     * the Processing section of cloud-request-engine.md, with keys compared
     * in any letter case. A key goes where usage sharing shares it whatever
     * its configuration, or where a Flow Element in the Pipeline accepts it:
     * a cookie only when its name starts 51D_, a query value only when its
     * name starts 51D_ or it is accepted, id.email and id.salt only when that
     * exact key is accepted, howItArrivedKeys only when the engine itself
     * accepts that key, and every other key apart from the web request view,
     * neverSentKeys and the Evidence that usage sharing never shares. The
     * reserved names are left out later, by addQueryData.
     *
     * @param {string} key the evidence key
     * @param {EvidenceKeyFilter} [accepted] the Evidence the Pipeline's Flow
     * Elements accept
     * @returns {boolean} true where the key is sent
     */
    isSent(key: string, accepted?: import("fiftyone.pipeline.core/types/evidenceKeyFilter")): boolean;
    /**
     * Add query data to the evidence.
     *
     * @param {FlowData} flowData FlowData for logging
     * @param {object} queryData The destination dictionary to add query data to.
     * @param {Evidence} allEvidence All evidence in the flow data. This is used to
     * report which evidence keys are conflicting.
     * @param {object} evidence Evidence to add to the query Data.
     * @param {boolean} [dropTransactions] true where a transaction or
     * challenge from the request is left out, being where the request holds a
     * humanconfidence value
     */
    addQueryData(flowData: FlowData, queryData: object, allEvidence: Evidence, evidence: object, dropTransactions?: boolean): void;
    /**
     * Get evidence with specified prefix.
     *
     * @param {Evidence} evidence All evidence in the flow data.
     * @param {string} type Required evidence key prefix
     * @returns {Evidence} Selected evidence
     */
    getSelectedEvidence(evidence: Evidence, type: string): Evidence;
    /**
     * Check that the key of a KeyValuePair has the given prefix, ignoring
     * letter case as evidence keys do.
     *
     * @param {string} itemKey Key to check
     * @param {string} prefix The prefix to check for.
     * @returns {boolean} True if the key has the prefix.
     */
    hasKeyPrefix(itemKey: string, prefix: string): boolean;
}
declare namespace CloudRequestEngine {
    export { FlowData, Evidence };
}
import RequestClient = require("./requestClient");
import CloudDiscoveryState = require("./cloudDiscoveryState");
import CloudRequestError = require("./cloudRequestError");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
type Evidence = import("fiftyone.pipeline.core/types/evidence");
