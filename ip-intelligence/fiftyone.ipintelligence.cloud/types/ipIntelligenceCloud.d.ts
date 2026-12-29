export = IpIntelligenceCloud;
declare const IpIntelligenceCloud_base: typeof import("fiftyone.pipeline.cloudrequestengine/types/cloudEngine");
/**
 * The IP intelligence cloud engine requires the 51Degrees
 * cloudRequestEngine to be placed in a pipeline before it.
 * It takes that raw JSON response and parses it to extract the
 * IP intelligence part. It also uses this data to generate a list
 * of properties. Properties that have weighted values are returned
 * as arrays of objects with 'value', 'weight' and 'rawWeight' entries, as
 * the on-premise engine returns them, each keeping 'rawweighting', which is
 * deprecated in favour of 'rawWeight'. A WKT value, which the service sends
 * as an object whose one member 'value' is the WKT text, is read into that
 * text, which is what the on-premise engine gives. The Element Data's
 * getWeighted gives any property as weighted values.
 **/
declare class IpIntelligenceCloud extends IpIntelligenceCloud_base {
    /**
     * Makes the Element Data, whose getWeighted gives any property as weighted
     * values.
     *
     * @protected
     * @param {object} contents the values, by property key
     * @param {MissingPropertyService} [missingPropertyService] says why a
     * property is missing, where the default isn't right
     * @returns {IpIntelligenceCloudData} the Element Data
     */
    protected _newElementData(contents: object, missingPropertyService?: MissingPropertyService): IpIntelligenceCloudData;
}
declare namespace IpIntelligenceCloud {
    export { FlowData, MissingPropertyService };
}
import IpIntelligenceCloudData = require("./ipIntelligenceCloudData");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
type MissingPropertyService = import("fiftyone.pipeline.engines/types/missingPropertyService");
