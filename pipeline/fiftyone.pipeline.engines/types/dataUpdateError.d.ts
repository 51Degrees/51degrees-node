export = DataUpdateError;
/**
 * A data update that failed, given to the caller that asked for it.
 */
declare class DataUpdateError extends Error {
    /**
     * Constructor for DataUpdateError
     *
     * @param {string} message what failed
     * @param {string} status the AutoUpdateStatus the update ended with
     * @param {*} [cause] the error behind it, where there is one
     */
    constructor(message: string, status: string, cause?: any);
    /**
     * @type {string} one of the AutoUpdateStatus values
     */
    status: string;
    /**
     * @type {*} the error behind this one, where there is one
     */
    cause: any;
}
