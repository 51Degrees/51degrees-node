export = Evidence;
/**
 * @typedef {import('./flowData')} FlowData
 */
/**
 * Storage of evidence on a flowData object
 */
declare class Evidence {
    /**
     * Constructor for evidence
     *
     * @param {FlowData} flowData FlowData to add the evidence to
     */
    constructor(flowData: FlowData);
    flowData: import("./flowData");
    evidenceStore: {};
    keys: any;
    unacceptedStore: {};
    /**
     * The web request as server.http-request holds it, being every value
     * addFromRequest read from the request, under its evidence key and
     * before any is filtered out, or undefined when evidence was not added
     * from a request.
     *
     * @type {Readonly<object>|undefined}
     */
    httpRequest: Readonly<object> | undefined;
    /**
     * Add a piece of evidence to flowData. Keys ignore letter case, so a key
     * that differs from one already added only in its letters replaces that
     * value under the letters it was first added with. A key is kept when an
     * element accepts it or keeps it. server.http-request is always kept,
     * apart from the other evidence, because it is the web request rather
     * than a value to process.
     *
     * @param {string} key evidence key to add
     * @param {*} value value of evidence key
     * @throws {Error} once the flow data has finished processing
     */
    add(key: string, value: any): void;
    /**
     * Add a piece of evidence to flowData as an object
     *
     * @param {object} evidenceObject key value map of evidence
     * @param {string} evidenceObject.key evidencekey
     * @param {*} evidenceObject.value evidence value
     */
    addObject(evidenceObject: {
        key: string;
        value: any;
    }): void;
    /**
     * Add evidence to flowData from an HTTP request
     * This helper automatically adds evidence:
     * headers, cookies, session values, protocol, the scheme of the connection,
     * IP, query params and, for a POST with a form body, the form values. The
     * pseudo-headers of an HTTP/2 request, such as :path, are not headers, so
     * they are not added.
     *
     * The host is the :authority of an HTTP/2 request, or the one in the request
     * line's target where that is a full URL, and otherwise the Host header. An
     * http or https URL that names no host gives none.
     *
     * Form values are added as query evidence after the query string, so a
     * form value replaces a query string value of the same name. They are
     * read from request.body, which a framework's form parser sets, either as
     * an object or as the body text. A plain Node request has no request.body,
     * so use addFromRequestAsync to read the body from the request instead.
     * The 51Degrees client script sends its values in a form body, so without
     * one or the other they never reach the pipeline.
     *
     * A cookie that cannot be decoded, or a Referer header that is not a URL,
     * is ignored with a warning, and the rest of the request is still added.
     *
     * The web request is also added as server.http-request, whether or not an
     * element accepts it, as a frozen object holding every value read from
     * the request under the key it has as evidence, with the request line as
     * server.request-method, server.request-path and server.request-query, and
     * the scheme of the connection as server.request-scheme. Each of these four
     * is evidence as well where an element accepts it. The path and query are
     * those of request.originalUrl where a framework gives it, as Express does,
     * so they have the path a router is mounted at. The object is there for
     * elements that read the request without accepting evidence, such as the
     * usage sharing element, and so that what the request carried can be used
     * once processing is done, when the request's socket may have closed.
     *
     * @param {object} request an HTTP request object
     * @returns {Evidence} return updated evidence
     */
    addFromRequest(request: object): Evidence;
    /**
     * Add evidence to flowData from an HTTP request, first reading a form
     * body from the request when it is a POST with a form body and nothing
     * has read the body already. The body text is kept in request.body, and
     * then addFromRequest adds the evidence. A body larger than
     * maxFormBytes is not read and no form values are added.
     *
     * @param {object} request an HTTP request object
     * @param {number} [maxFormBytes] the largest form body read, one
     * mebibyte unless given
     * @returns {Promise<Evidence>} the updated evidence
     */
    addFromRequestAsync(request: object, maxFormBytes?: number): Promise<Evidence>;
    /**
     * Get a piece of evidence by key, in any letter case
     *
     * @param {string} key evidence key to retreive
     * @returns {*} the evidence value, or undefined where there is none
     */
    get(key: string): any;
    /**
     * Get all evidence. server.http-request is left out, because it is the web
     * request rather than a value to process, so get it with get.
     *
     * @returns {object} all evidence
     */
    getAll(): object;
    /**
     * Get the evidence no element in the pipeline accepts, which add set
     * aside rather than throwing away. The Cloud Request Engine sends it
     * along with the accepted evidence, because what the cloud service uses
     * changes over time.
     *
     * @returns {object} the evidence set aside, empty where every key was
     * accepted
     */
    getUnaccepted(): object;
}
declare namespace Evidence {
    export { FlowData };
}
type FlowData = import("./flowData");
