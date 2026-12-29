export = IpIntelligenceCloudData;
declare const IpIntelligenceCloudData_base: typeof import("fiftyone.pipeline.engines/types/aspectDataDictionary");
/**
 * The Element Data of the IP Intelligence cloud engine, which gives any of its
 * Properties as weighted values.
 */
declare class IpIntelligenceCloudData extends IpIntelligenceCloudData_base {
    /**
     * Retrieves a property as a list of weighted values, whether or not get
     * gives it as one. The list is in the form get gives a weighted property
     * in. A property with one value has a list of one with a weight of 1, as the
     * cloud gives none. A value another flow element has set is given, as get
     * gives it.
     *
     * @param {string} key the property key to retrieve, in any letter case
     * @returns {AspectPropertyValue} the property's weighted values, or why
     * there are none
     * @throws {Error} when the property is not available, as get does
     */
    getWeighted(key: string): typeof import("fiftyone.pipeline.core/types/aspectPropertyValue");
}
