export = ShareUsageTrackerEvidenceKeyFilter;
/**
 * The evidence the ShareUsageTracker compares to decide whether a request
 * repeats one already shared. The session id and sequence number are left
 * out, because they make every request different. The evidence that is never
 * shared is left out too, so two requests that differ only in it are the same.
 */
declare class ShareUsageTrackerEvidenceKeyFilter extends ShareUsageEvidenceKeyFilter {
}
import ShareUsageEvidenceKeyFilter = require("./shareUsageEvidenceKeyFilter");
