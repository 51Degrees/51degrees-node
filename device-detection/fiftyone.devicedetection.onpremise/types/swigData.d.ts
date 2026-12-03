export = SwigData;
declare const SwigData_base: typeof import("fiftyone.pipeline.engines/types/aspectData");
/**
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */
/**
 * Extension of aspectData which stores the results created by the SWIG wrapper
 */
declare class SwigData extends SwigData_base {
    /**
     * Constructor for SwigData
     *
     * @param {object} options options object
     * @param {FlowElement} options.flowElement the FlowElement the
     * data is part of
     * @param {object} options.swigResults the results from the
     * swig engine
     */
    constructor({ flowElement, swigResults }: {
        flowElement: FlowElement;
        swigResults: object;
    }, ...args: any[]);
    swigResults: object;
    /**
     * Retrieves elementData via the swigWrapper but also casts it to the
     * correct type via a check of the engine's property list metadata
     *
     * @param {string} key the property key to retrieve
     * @returns {AspectPropertyValue} value property value
     */
    getInternal(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue");
    /**
     * Looks for a key again as the engine's own key for that name, ignoring
     * letter case. The engine maps each key in lower case to its own key when
     * the data file loads, because the match metric keys are not all in lower
     * case.
     *
     * @param {string} key the property key to retrieve
     * @returns {AspectPropertyValue} value property value
     */
    getInternalIgnoringCase(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue");
    /**
     * The text the data file stores for a property, whatever the property's
     * type. The typed boolean accessor is true only for the stored text
     * True, so it reads Unknown, which a property measured by the 51Degrees
     * JavaScript holds until that has run, as false. This gives the stored
     * text instead, for a reader that has to tell the two apart.
     *
     * @param {string} key the property key, in any letter case
     * @returns {AspectPropertyValue|undefined} the stored text, or the
     * reason there is none, or undefined where the engine has no such
     * single valued property
     */
    getStoredValueAsString(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue") | undefined;
}
declare namespace SwigData {
    export { FlowElement };
}
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
