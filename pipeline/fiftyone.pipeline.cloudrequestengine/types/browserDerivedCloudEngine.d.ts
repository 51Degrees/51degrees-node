export = BrowserDerivedCloudEngine;
/**
 * The cloud engine for the browserderived Element.
 *
 * The browser tests that come with HumanConfidence are Properties of
 * browserderived with the JavaScript type in their metadata. The cloud
 * service can return any number of them, under any names, and none is
 * named here.
 *
 * Like every cloud engine, this one reads its Element from the Cloud
 * Request Engine's response. Types are taken from the accessible
 * Properties. The JSON Bundler lists the JavaScript ones and the client
 * script runs them.
 *
 * @see https://github.com/51Degrees/specifications/blob/main/pipeline-specification/features/human-confidence.md#when-a-pages-results-complete
 */
declare class BrowserDerivedCloudEngine extends CloudEngine {
}
import CloudEngine = require("./cloudEngine");
