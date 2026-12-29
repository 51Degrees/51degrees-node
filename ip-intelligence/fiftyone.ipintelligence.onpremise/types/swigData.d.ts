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
     * correct type via a check of the engine's property list metadata.
     * IP intelligence properties are usually lists of weighted values
     * where the weight indicates the proportion of the result that
     * the value applies to. These are returned as JavaScript arrays of
     * objects with 'value', 'weight' and 'rawWeight' entries.
     *
     * @param {string} key the property key to retrieve
     * @returns {AspectPropertyValue} value property value
     */
    getInternal(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue");
    /**
     * Retrieves a property as a list of weighted values, whether or not get
     * gives it as one. Each is an object with 'value', 'weight' and
     * 'rawWeight' entries, as get gives a weighted property's values. A
     * property with one value has a list of one, with the weight the data
     * file gives it. These are the engine's own values, so a value another
     * flow element has set in place of one is only given by get.
     *
     * @param {string} key the property key to retrieve, in any letter case
     * @returns {AspectPropertyValue} the property's weighted values, or why
     * there are none
     * @throws {Error} when the property is not available, as get does
     */
    getWeighted(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue");
    /**
     * Reads a property from the swig results as a type.
     *
     * @private
     * @param {object} property the property's metadata
     * @param {string} type the type to read it as, in lower case
     * @returns {AspectPropertyValue} the property's value
     */
    private _read;
    /**
     * Looks for a key again in lower case, which is how the engine keys its
     * properties, so a key in any letter case finds its property.
     *
     * @param {string} key the property key to retrieve
     * @returns {AspectPropertyValue} value property value
     */
    getInternalIgnoringCase(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue");
}
declare namespace SwigData {
    export { FlowElement };
}
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
