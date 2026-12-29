export = CloudEngine;
declare const CloudEngine_base: typeof import("fiftyone.pipeline.engines/types/engine");
/**
 * @typedef {import('fiftyone.pipeline.core').Pipeline} Pipeline
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 * @typedef {import('fiftyone.pipeline.core').ElementData} ElementData
 * @typedef {import('./cloudRequestEngine')} CloudRequestEngine
 * @typedef {import('fiftyone.pipeline.engines').MissingPropertyService} MissingPropertyService
 */
/**
 * This is a template for all 51Degrees cloud engines.
 * It requires the 51Degrees cloudRequestEngine to be placed in a
 *  pipeline before it. It takes that raw JSON response and
 * parses it to extract the part under its data key.
 * It also uses this data to generate a list of properties and an evidence key filter
 *
 * A cloud engine has no cache of its own, because it takes its results from
 * the Cloud Request Engine, so the cache goes on the Cloud Request Engine.
 *
 * @see {@link https://github.com/51Degrees/specifications/blob/main/pipeline-specification/pipeline-elements/cloud-aspect-engine.md#configuration-options|Specification}
 **/
declare class CloudEngine extends CloudEngine_base {
    constructor(...args: any[]);
    /**
     * Whether the warning that a given cache is ignored has been logged.
     *
     * @type {boolean}
     */
    _cacheIgnoredLogged: boolean;
    /**
     * Whether an answer without this engine's element has been logged.
     *
     * @type {boolean}
     */
    _missingElementReported: boolean;
    /**
     * Whether to log an answer that lacks this engine's element. Set it
     * false in an engine whose element only comes with some requests.
     *
     * @type {boolean}
     */
    warnsOnMissingElement: boolean;
    /**
     * Handles the registration of the Cloud Engine in a pipeline.
     * This method is called when a pipeline is registered,
     * and it ensures that the CloudRequestEngine is present in the pipeline.
     *
     * @param {Pipeline} pipeline - The pipeline being registered.
     * @param {FlowElement} flowElement - The flow element associated with the Cloud Engine.
     * @throws {Error} If no CloudRequestEngine comes before the Cloud Engine in the pipeline.
     */
    handlePipelineRegistration(pipeline: Pipeline, flowElement: FlowElement): void;
    /**
     * @type {CloudRequestEngine}
     */
    _cloudRequestEngine: CloudRequestEngine;
    _flowElement: import("fiftyone.pipeline.core/types/flowElement");
    /**
     * Updates the Cloud Engine when the CloudRequestEngine is ready.
     * This method fetches properties and evidence keys from the CloudRequestEngine,
     * updating the Cloud Engine accordingly.
     *
     * @param {Function} resolve - Callback to be called on successful completion.
     * @param {Function} reject - Callback to be called if there is an error.
     */
    updateEngineWhenCloudRequestEngineReady(resolve: Function, reject: Function): void;
    errors: any;
    /**
     * Drops a cache given to the engine, logging the warning once for the
     * engine. The engine uses no evidence, so a cache would have no key to
     * tell one request from another.
     *
     * @param {Function} warn logs the warning's text
     * @returns {void}
     */
    ignoreCache(warn: Function): void;
    /**
     * Waits for the Cloud Request Engine's raw JSON response. A failed
     * request is recorded once, as the Cloud Request Engine's error, and
     * gives undefined, so the cloud engine adds no values and no error of its
     * own.
     *
     * @param {FlowData} flowData the Flow Data being processed
     * @returns {Promise<string|undefined>} the response, or undefined
     */
    readResponse(flowData: FlowData): Promise<string | undefined>;
    /**
     * A cloud response parsed from JSON, with the License Key left out of its
     * values, its reasons and any error, because the cloud's text can name the
     * key it was sent.
     *
     * @param {string} text the response
     * @returns {*} the response parsed
     */
    parseAnswer(text: string): any;
    /**
     * Internal process method for all cloud engines
     *
     * @param {FlowData} flowData FlowData to process
     * @returns {Promise<void> | void} Completion promise
     */
    processInternal(flowData: FlowData): Promise<void> | void;
    /**
     * Makes the Element Data for a request. An engine whose data can be read in
     * more ways gives a class of its own.
     *
     * @protected
     * @param {object} contents the values, by Property key
     * @param {MissingPropertyService} [missingPropertyService] says why a
     * Property is missing, where the default isn't right
     * @returns {ElementData} the Element Data
     */
    protected _newElementData(contents: object, missingPropertyService?: MissingPropertyService): ElementData;
    /**
     * Processes every request without a cache. A cache set on the engine
     * since it was made is dropped, with the warning logged to the Pipeline,
     * and never read from or stored in. A failed request is recorded once, as
     * the Cloud Request Engine's error, and this engine adds no error of its
     * own. Its Element Data then holds no values, and a read of a Property says
     * that the cloud request failed. For the derived element on a request that
     * carries a sealed Human Confidence result, that data gives HumanConfidence
     * Medium and HumanConfidenceSource no value, with a message that says why,
     * as it does wherever there is no response to read.
     *
     * @param {FlowData} flowData FlowData to process
     * @returns {Promise<void>} Completion promise
     */
    process(flowData: FlowData): Promise<void>;
    /**
     * Adds Element Data that holds no values where the Cloud Request Engine's
     * request failed and this engine has added none, so that a read of a
     * Property says why there is no value.
     *
     * @param {FlowData} flowData the flow data being processed
     */
    addFailedRequestData(flowData: FlowData): void;
    readonly readsLazyPropertiesAsync: boolean;
}
declare namespace CloudEngine {
    export { Pipeline, FlowElement, FlowData, ElementData, CloudRequestEngine, MissingPropertyService };
}
type Pipeline = import("fiftyone.pipeline.core/types/pipeline");
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
type ElementData = import("fiftyone.pipeline.core/types/elementData");
type CloudRequestEngine = import("./cloudRequestEngine");
type MissingPropertyService = import("fiftyone.pipeline.engines/types/missingPropertyService");
