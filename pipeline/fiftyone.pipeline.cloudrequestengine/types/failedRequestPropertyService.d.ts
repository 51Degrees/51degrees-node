export = FailedRequestPropertyService;
declare const FailedRequestPropertyService_base: typeof import("fiftyone.pipeline.engines/types/missingPropertyService");
/**
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */
/**
 * The missing property service of the Element Data a cloud engine adds for
 * a request that failed. Whatever the engine's metadata lists, a Property is
 * missing because there was no response to read it from.
 */
declare class FailedRequestPropertyService extends FailedRequestPropertyService_base {
}
declare namespace FailedRequestPropertyService {
    export { FlowElement };
}
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
