export = DerivedCloudEngine;
/**
 * The cloud engine for the derived product, which gives HumanConfidence and
 * HumanConfidenceSource. On a request that carries a sealed Human
 * Confidence result, the Cloud Request Engine redeems it, and this engine
 * gives the Value and source the response gives. Where it was not redeemed,
 * HumanConfidence is Medium and HumanConfidenceSource has no value, with a
 * message that says why.
 *
 * Unlike the other cloud engines, it can be added to a Pipeline with no
 * Cloud Request Engine. Nothing is redeemed there, so it gives only the two
 * Properties: on a request that carries a sealed result, Medium and no
 * source, with a message saying nothing in the Pipeline redeems it, and on
 * any other request, no value for either, with a message saying the
 * Pipeline has no Cloud Request Engine.
 */
declare class DerivedCloudEngine extends CloudEngine {
}
declare namespace DerivedCloudEngine {
    export { Pipeline, FlowElement, FlowData };
}
import CloudEngine = require("./cloudEngine");
type Pipeline = import("fiftyone.pipeline.core/types/pipeline");
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
