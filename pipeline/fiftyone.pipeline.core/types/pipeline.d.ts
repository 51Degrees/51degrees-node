export = Pipeline;
/**
 * Pipeline holding a list of flowElements for processing, can create
 * flowData that will be passed through these, collecting elementData
 * Should be constructed through the PipelineBuilder class
 */
declare class Pipeline {
    /**
     * Constructor for Pipeline
     *
     * @param {FlowElement[]} flowElements list of FlowElements to
     * add to the Pipeline
     * @param {boolean} suppressProcessExceptions If true then pipeline
     * will suppress exceptions added to FlowData.
     * @param {DataFileUpdateService} dataFileUpdateService Service that registers FlowElements
     * @param {Promise[]} [startUpTasks] given by a builder that waits for the
     * Flow Elements to start. Each Flow Element that starts something adds its
     * promise as it is registered, and rejects it where the build must fail.
     * It is given the Pipeline as its pipeline property
     */
    constructor(flowElements?: FlowElement[], suppressProcessExceptions?: boolean, dataFileUpdateService?: DataFileUpdateService, startUpTasks?: Promise<any>[]);
    /**
     * What the Flow Elements have started, where a builder waits for it, and
     * undefined where none does, so that each reports its own failure.
     *
     * @type {Promise[] | undefined}
     */
    startUpTasks: Promise<any>[] | undefined;
    flowElementsChain: import("./flowElement")[];
    suppressProcessExceptions: boolean;
    /**
     * A logger for emitting messages
     *
     * @type {EventEmitter}
     */
    eventEmitter: EventEmitter;
    /**
     * Every element the pipeline contains, in order, each once. Elements can
     * share a data key, and flowElements has only the last of those.
     *
     * @type {ReadonlyArray<FlowElement>}
     */
    allFlowElements: ReadonlyArray<FlowElement>;
    /**
     * @type {object}
     */
    flowElements: object;
    dataFileUpdateService: any;
    /**
     * @type {Map<string, number>}
     */
    dataKeyOrder: Map<string, number>;
    /**
     * @type {EvidenceKeyFilter}
     */
    evidenceKeyFilter: EvidenceKeyFilter;
    /**
     * @type {object}
     */
    propertyDatabase: object;
    processMethod: (flowData: any) => any;
    /**
     * get a FlowElement by its dataKey
     *
     * @param {string} key the datakey of the FlowElement
     * @returns {FlowElement} the FlowElement for the datakey
     */
    getElement(key: string): FlowElement;
    /**
     * The Properties each element of the Pipeline can populate, with their
     * metadata. An element that gets its list from a data file or the cloud
     * service can have an empty one until that has arrived.
     *
     * Elements that share a Data Key are listed together under it, and where two
     * of them have a Property of one name, the metadata is that of the first in
     * the Pipeline. Keys and names are in the letter case the element gives.
     *
     * @returns {Promise<object>} the metadata by the Data Key of the element and
     * then by the name of the Property. It rejects with the error of an element
     * that can't give its list.
     */
    getElementAvailableProperties(): Promise<{
        [dataKey: string]: {
            [propertyName: string]: any;
        };
    }>;
    /**
     * The names of the HTTP headers the Pipeline's elements read, for the Vary
     * header of a response that depends on its results. The response helpers
     * set Vary themselves, so this is for a web integration that writes its
     * own responses. The names can change once an element's data or the cloud
     * service's answer arrives, so ask for them with each response.
     *
     * @returns {string[]} the names in lower case, sorted, each once
     */
    getVaryHeaders(): string[];
    /**
     * Method to attach listeners to the logger
     * Shorthand access to the enclosed event emitter
     *
     * @param {string} listener type of message to listen to
     * @param {Function} callback a callback to react to the log
     */
    on(listener: string, callback: Function): void;
    /**
     * Shorthand to trigger a message on the pipeline's eventEmitter.
     *
     * Every detection goes through here several times, so an emitted message
     * is passed on as it is. A license key is masked where it can reach a
     * message, which is the cloud request engine, the data update service
     * and the 51Did client.
     *
     * @param {string} type type of message
     * @param {*} message message to store in the log
     */
    log(type: string, message: any): void;
    /**
     * Create a FlowData element from the pipeline
     *
     * @returns {FlowData} a FlowData object for the Pipeline
     * containing methods for adding evidence and processing via
     * the FlowElements in the Pipleine.
     */
    createFlowData(): FlowData;
    /**
     *  Update pipeline's property database for FlowElement
     *
     * @param {FlowElement} flowElement FlowElement to update
     * @returns {void}
     */
    updatePropertyDataBaseForElement(flowElement: FlowElement): void;
}
declare namespace Pipeline {
    export { FlowElement, DataFileUpdateService };
}
import EventEmitter = require("events");
import EvidenceKeyFilter = require("./evidenceKeyFilter");
import FlowData = require("./flowData");
type FlowElement = import("./flowElement");
type DataFileUpdateService = any;
