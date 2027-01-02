/**
 * Work out what one request's Web Bot Auth signature proves. Returns a plain
 * outcome object the element turns into its data. The element never fails a
 * request, so every problem is reported through the status and the reason.
 *
 * @param {object} context Everything the checks read.
 * @param {string|undefined} context.signatureText The Signature header.
 * @param {string|undefined} context.inputText The Signature-Input header.
 * @param {string|undefined} context.agentHeader The Signature-Agent header.
 * @param {Function} context.getEvidence Reads an evidence value by its key.
 * @param {object} context.source The evidence source for the signature base,
 * one of the signatureBase sources.
 * @param {string|null} context.scheme The request's scheme, or null where it is
 * not known.
 * @param {object} context.cache The directory cache, with `lookup`.
 * @param {Function} context.clock Reads the time in milliseconds since the Unix
 * epoch, which the signature's times are checked against.
 * @param {Function} [context.monotonicClock] Reads a time in milliseconds that
 * setting the system clock does not move, needed where waitDeadline is given.
 * @param {number} [context.waitDeadline] The time the request's waits end at, in
 * milliseconds of the monotonic clock.
 * @param {number} context.clockSkew The tolerance on the times, in ms.
 * @param {number} context.maxLifetime The longest a signature may be valid
 * for, in ms, where zero is no limit.
 * @param {boolean} context.allowLegacySignatureAgent Whether the bare quoted
 * string Signature-Agent form is read.
 * @param {boolean} context.allowInlineDirectory Whether an inline key set is
 * accepted.
 * @param {Function} [context.startRegistryReads] Starts the reads of the
 * registries that are due.
 * @param {Function} [context.findCardInRegistries] Finds a card describing the
 * agent at a key address in a configured registry, or null where there is none.
 * @param {function(string): string} [context.textToLog] Gives the text to log
 * for a text.
 * @param {Function} [context.reportUnsupportedAlgorithm] Given the algorithm and
 * the key id of each signature checked whose algorithm is not supported,
 * whichever signature the outcome is of.
 * @returns {Promise<object>} The outcome.
 */
export function evaluate(context: {
    signatureText: string | undefined;
    inputText: string | undefined;
    agentHeader: string | undefined;
    getEvidence: Function;
    source: object;
    scheme: string | null;
    cache: object;
    clock: Function;
    monotonicClock?: Function;
    waitDeadline?: number;
    clockSkew: number;
    maxLifetime: number;
    allowLegacySignatureAgent: boolean;
    allowInlineDirectory: boolean;
    startRegistryReads?: Function;
    findCardInRegistries?: Function;
    textToLog?: (arg0: string) => string;
    reportUnsupportedAlgorithm?: Function;
}): Promise<object>;
/**
 * The outcome of a request that carries no signature at all, which nearly every
 * request is and which is never evidence against it.
 *
 * @returns {object} The outcome.
 */
export function absentOutcome(): object;
