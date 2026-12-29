export = TimedOut;
/**
 * The element's own error for a fetch whose time was up. Its text never holds
 * the address, so a log line can give it as it is.
 */
declare class TimedOut extends Error {
}
