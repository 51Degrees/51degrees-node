export = BasicListEvidenceKeyFilter;
/**
 * An instance of evidenceKeyFilter that uses a simple array of keys
 * Evidence not using these keys is filtered out
 */
declare class BasicListEvidenceKeyFilter extends EvidenceKeyFilter {
    /**
     * constructor for basicListEvidenceKeyFilter
     *
     * @param {Array} list items to keep when filtering
     * @param {object} [options] what the list leaves out
     * @param {string[]} [options.unlisted] more items to keep, which are part
     * of the ETag and are not published in the list
     * @param {string[]} [options.unlistedVary] those of them that the Vary
     * header names
     */
    constructor(list: any[], options?: {
        unlisted?: string[];
        unlistedVary?: string[];
    });
    list: any[];
    /**
     * Accepted keys that the list leaves out and the Vary header names. A
     * key the filter does not accept is not one of them.
     *
     * @type {string[]}
     */
    unlistedVary: string[];
    #private;
}
import EvidenceKeyFilter = require("./evidenceKeyFilter");
