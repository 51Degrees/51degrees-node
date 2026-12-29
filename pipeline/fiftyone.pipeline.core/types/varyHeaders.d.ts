export = varyHeaders;
/**
 * The HTTP headers the Pipeline's elements read evidence from, for the Vary
 * header, whether or not a request has them. An element names the ones in
 * its filter's list, and those its filter gives as unlistedVary, which is the
 * only way for a filter without a list to name any.
 *
 * @param {Pipeline} pipeline the Pipeline whose elements are asked
 * @returns {string[]} the header names in lower case, sorted, each once
 */
declare function varyHeaders(pipeline: Pipeline): string[];
declare namespace varyHeaders {
    export { Pipeline };
}
type Pipeline = import("./pipeline");
