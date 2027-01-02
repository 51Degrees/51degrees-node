export = allFlowElements;
/**
 * @typedef {import('./flowElement')} FlowElement
 * @typedef {import('./pipeline')} Pipeline
 */
/**
 * Every element of a Pipeline, each once. A Pipeline made by hand, or by an
 * earlier version of this package, can have only flowElements, which holds
 * the last of the elements that share a data key.
 *
 * @param {Pipeline} pipeline the Pipeline
 * @returns {ReadonlyArray<FlowElement>} the elements
 */
declare function allFlowElements(pipeline: Pipeline): ReadonlyArray<FlowElement>;
declare namespace allFlowElements {
    export { FlowElement, Pipeline };
}
type FlowElement = import("./flowElement");
type Pipeline = import("./pipeline");
