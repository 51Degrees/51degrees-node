export = FlowElement;
/**
 * @typedef {import('./elementData')} ElementData
 * @typedef {import('./flowData')} FlowData
 * @typedef {import('./pipeline')} Pipeline
 * @typedef {import('./evidenceKeyFilter')} EvidenceKeyFilter
 */
/**
 * A FlowElement is placed inside a pipeline
 * It receives Evidence via a FlowData object
 * It uses this to optionally create ElementData on the Flowdata
 * It has a unique dataKey which is used to extract data from the FlowData
 * Any errors in processing are caught in the FlowData's errors object
 **/
declare class FlowElement {
    /**
     * Constructor for flowElement class
     *
     * @param {object} options options for the FlowElement
     * @param {string} options.dataKey the dataKey the flowElement's
     * elementData will be stored under
     * @param {Function} options.processInternal callback to act on flowData
     * @param {object} options.properties list of properties including metadata
     * @param {EvidenceKeyFilter} options.evidenceKeyFilter the evidence the
     * element accepts, being the keys that can change its results. An element
     * that gives none accepts no evidence, so it never widens what the
     * Pipeline keeps
     * @param {EvidenceKeyFilter} [options.keptEvidenceKeyFilter] the evidence
     * the element reads without it changing its results, which the flow data
     * keeps but which is not accepted evidence
     * @param {string[]} [options.sharedDataKeys] the data keys of other
     * elements' data this element shares, so it may set named properties in
     * that data while it processes, through FlowData.setValue
     */
    constructor({ processInternal, dataKey, properties, evidenceKeyFilter, keptEvidenceKeyFilter, sharedDataKeys }?: {
        dataKey: string;
        processInternal: Function;
        properties: object;
        evidenceKeyFilter: EvidenceKeyFilter;
        keptEvidenceKeyFilter?: EvidenceKeyFilter;
        sharedDataKeys?: string[];
    });
    dataKey: string;
    /**
     * Internal process function for a particular flowElement called
     * (via the flowElement.process() method) when flowData generated
     * by a pipleline is processsed. Overriden by instances of this base class
     *
     * @param {FlowData} flowData FlowData being processed
     * @returns {*} result of processing
     */
    processInternal(flowData: FlowData): any;
    properties: object;
    sharedDataKeys: string[];
    evidenceKeyFilter: import("./evidenceKeyFilter");
    /**
     * Evidence the flow data keeps for the element, though it is not
     * accepted, such as the evidence the usage sharing element shares.
     *
     * @type {EvidenceKeyFilter|undefined}
     */
    keptEvidenceKeyFilter: EvidenceKeyFilter | undefined;
    /**
     * @type {Function[]}
     */
    registrationCallbacks: Function[];
    /**
     * @type {Pipeline[]}
     */
    pipelines: Pipeline[];
    /**
     * Internal function to be called when a FlowElement is added
     * to pipeline, runs through any registrationCallbacks on the FlowElement
     *
     * @param {Pipeline} pipeline the Pipeline the FlowElement is registered with
     * @param {FlowElement} flowElement The FlowElement the
     * registration callback is called on
     */
    onRegistration(pipeline: Pipeline, flowElement: FlowElement): void;
    /**
     * Function called to check if a FlowElement is ready
     * Used when there are asynchronous initialisation steps
     *
     * @returns {Promise} returns Promise
     * */
    ready(): Promise<any>;
    /**
     * Element data for this flow element from its pool, with no values and
     * open for writing, or a new instance from create when the pool has none.
     * The instance goes back to the pool when the flow data that holds it is
     * disposed, unless a cache holds it. A reference kept after that throws
     * when read.
     *
     * @param {function(): ElementData} create makes a new instance
     * @returns {ElementData} the instance
     */
    pooledElementData(create: () => ElementData): ElementData;
    /**
     * The pool of this flow element's element data, made on first use.
     *
     * @type {ElementDataPool|undefined}
     */
    elementDataPool: ElementDataPool | undefined;
    /**
     * To allow actions to take place before and after a
     * FlowElement's processInternal function runs, a process
     * wrapper is run first
     *
     * @param {FlowData} flowData FlowData being processed
     * @returns {Promise} FlowData after processing
     */
    process(flowData: FlowData): Promise<any>;
    /**
     * Call this function to update the properties meta database
     * in all the pipelines this flowElement has been added to
     *
     * @returns {Promise} notification of complete updates
     */
    updateProperties(): Promise<any>;
    /**
     * Get a flowElement's properties. By default returns a
     * promise wrapped version of the object's properties list
     * Can return standard value or promise
     *
     * @returns {object} dictionary of properties
     */
    getProperties(): object;
    /**
     * The text of a log entry about an error of any element of the Pipeline. An
     * element can change the text here.
     *
     * @param {string} text the text of the error
     * @param {FlowData} flowData the FlowData the error is recorded on
     * @param {*} error the error
     * @param {FlowElement} [failed] the element the error is recorded for
     * @returns {string} the text to log
     */
    errorLogText(text: string, flowData: FlowData, error: any, failed?: FlowElement): string;
    /**
     * Why this element has no Element Data in a Flow Data, for the error a
     * read of it gives. An element that knows the reason says it here.
     *
     * @param {FlowData} flowData the FlowData that was read
     * @returns {string | undefined} a sentence with the reason, or undefined
     * where the element has none to give
     */
    missingDataReason(flowData: FlowData): string | undefined;
    /**
     * Internal log
     *
     * @param {string} type log type
     * @param {*} message message to log
     */
    _log(type: string, message: any): void;
}
declare namespace FlowElement {
    export { ElementData, FlowData, Pipeline, EvidenceKeyFilter };
}
import ElementDataPool = require("./elementDataPool");
type ElementData = import("./elementData");
type FlowData = import("./flowData");
type Pipeline = import("./pipeline");
type EvidenceKeyFilter = import("./evidenceKeyFilter");
