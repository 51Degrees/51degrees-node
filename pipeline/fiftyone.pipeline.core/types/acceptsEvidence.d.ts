export = acceptsEvidence;
/**
 * Whether any element of a Pipeline accepts the evidence. A Pipeline made by
 * hand can have no filter of its own, so its elements are asked.
 *
 * @param {Pipeline} pipeline the Pipeline
 * @param {string} key the evidence key to check
 * @returns {boolean} whether any element accepts the key
 */
declare function acceptsEvidence(pipeline: Pipeline, key: string): boolean;
declare namespace acceptsEvidence {
    export { Pipeline };
}
type Pipeline = import("./pipeline");
