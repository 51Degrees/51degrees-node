export = RequestClientError;
/**
 * The error a request made by the {@link RequestClient} rejects with, when
 * the cloud service answers with a failure status or does not answer.
 */
declare class RequestClientError extends Error {
    /**
     * Constructor for Request Client Error
     *
     * @param {string} message error message
     * @param {object} response what the request got back
     * @param {object} [response.headers] the HTTP headers of the response, or
     * undefined when there was no response
     * @param {number} [response.statusCode] the HTTP status code of the
     * response, or undefined when there was no response
     * @param {string} response.content the content of the response, or the
     * reason the request failed when there was no response
     * @param {Error} [cause] the error that stopped the request, when there
     * was no response
     */
    constructor(message: string, { headers, statusCode, content }: {
        headers?: object;
        statusCode?: number;
        content: string;
    }, cause?: Error);
    cause?: Error;
    headers?: object;
    statusCode?: number;
    content: string;
}
