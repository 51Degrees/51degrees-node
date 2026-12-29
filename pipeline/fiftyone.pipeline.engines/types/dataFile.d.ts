export = DataFile;
/**
 * @typedef {import('fiftyone.pipeline.core').FlowElement} FlowElement
 */
/**
 * A datafile used by a FlowElement / Engine to get calculate properties values
 */
declare class DataFile {
    /**
     * Constructor for Data File
     *
     * @param {object} options the options for the data file
     * @param {FlowElement} options.flowElement
     * The FlowElement using the datafile
     * @param {string} options.identifier
     * Name of the datafile
     * @param {object} options.updateURLParams
     * Parameters used to construct the datafile update url
     * if autoupdate is set to true
     * @param {string} options.tempDataDirectory
     * temporary file location (defaults to the operating system defualt)
     * @param {boolean} options.createTempDataCopy
     * whether to copy datafile to temporary location when updating
     * @param {*} options.data data, if the file is stored in memory
     * @param {string} options.path path to the datafile
     * @param {boolean} options.autoUpdate whether to automatically
     * update the datafile when required
     * @param {boolean} options.fileSystemWatcher
     * whether to check the datafile's path for changes and
     * update the connected FlowElement's data automatically.
     * Where getDatePublishedFromFile is given, a changed or downloaded
     * file is loaded where it was published on a later day, in UTC,
     * than the data in use
     * when the file is changed in the operating system
     * @param {number} options.pollingInterval How often to poll for
     * updates to the datafile (minutes)
     * @param {number} options.updateTimeMaximumRandomisation
     * Maximum randomisation offset in seconds to polling time interval
     * @param {boolean} options.verifyMD5 whether to check a 'content-md5'
     *  header in the data file update service against the datafile
     * to verify its contents
     * @param {boolean} options.decompress is the datafile gziped
     * when returning from the update service?
     * @param {boolean} options.download should the datafile be
     * downloaded or stored in memory
     * @param {Function} options.getDatePublished function for getting
     * the published date of the data in use, or undefined where none has been
     * loaded yet
     * @param {function(string): Date} [options.getDatePublishedFromFile]
     * reads the published date in the header of the datafile at a path without
     * loading the file, and throws where it cannot
     * @param {boolean} [options.noKeyForUpdates] whether the update url is one
     * that needs a license key and there is none. Nothing is then requested
     * from it, as if there was no update url
     * @param {Function} options.getNextUpdate function for getting the
     * next available update from the datafile
     * @param {boolean} options.verifyIfModifiedSince whether to check
     * an "If-Modified-Since" header on the update service against
     * the last datafile update date
     * @param {boolean} options.updateOnStart whether to update the
     * datafile as soon as it is initialised
     * @param {boolean} options.isRegistered whether the datafile has already
     *  been registered with a datafile update service (defaults to false)
     * @param {Function} options.refresh callback to call when datafile
     * has been updated. Defaults to a refresh method on the attached FlowElement
     * @param {Function} [options.refreshAsync] callback the data file update
     * service calls in place of refresh once a new file is at the path, where
     * the refresh can go on while the Pipeline processes Flow Data. It returns
     * a promise that settles as the refresh ends, or nothing where the refresh
     * has ended already. An application can call it as well, and awaits it. The
     * on-premise engines supply it. Their refresh processes nothing until it
     * ends
     * @param {Function} options.onUpdateComplete callback to call with the
     * AutoUpdateStatus every time an update of the datafile ends, whether it
     * worked or not
     *
     */
    constructor({ flowElement, identifier, updateURLParams, tempDataDirectory, createTempDataCopy, data, path, autoUpdate, fileSystemWatcher, pollingInterval, updateTimeMaximumRandomisation, verifyMD5, decompress, download, getDatePublished, getDatePublishedFromFile, noKeyForUpdates, getNextUpdate, verifyIfModifiedSince, updateOnStart, isRegistered, refresh, refreshAsync, onUpdateComplete }: {
        flowElement: FlowElement;
        identifier: string;
        updateURLParams: object;
        tempDataDirectory: string;
        createTempDataCopy: boolean;
        data: any;
        path: string;
        autoUpdate: boolean;
        fileSystemWatcher: boolean;
        pollingInterval: number;
        updateTimeMaximumRandomisation: number;
        verifyMD5: boolean;
        decompress: boolean;
        download: boolean;
        getDatePublished: Function;
        getDatePublishedFromFile?: (arg0: string) => Date;
        noKeyForUpdates?: boolean;
        getNextUpdate: Function;
        verifyIfModifiedSince: boolean;
        updateOnStart: boolean;
        isRegistered: boolean;
        refresh: Function;
        refreshAsync?: Function;
        onUpdateComplete: Function;
    });
    flowElement: import("fiftyone.pipeline.core/types/flowElement");
    identifier: string;
    updateURLParams: object;
    tempDataDirectory: string;
    createTempDataCopy: boolean;
    data: any;
    path: string;
    autoUpdate: boolean;
    fileSystemWatcher: boolean;
    pollingInterval: number;
    updateTimeMaximumRandomisation: number;
    verifyMD5: boolean;
    decompress: boolean;
    download: boolean;
    getDatePublished: Function;
    getDatePublishedFromFile: (arg0: string) => Date;
    noKeyForUpdates: boolean;
    getNextUpdate: Function;
    verifyIfModifiedSince: boolean;
    updateOnStart: boolean;
    isRegistered: boolean;
    attemptedDownload: boolean;
    /**
     * Function called when datafile has been updated.
     * Defaults to a refresh method on the attached FlowElement
     * Can also be overriden by a refresh paramater in the
     * options of the constructor
     *
     * @param {string} identifier the identifier of the datafile
     */
    refresh(identifier: string): void;
    refreshAsync: Function;
    onUpdateComplete: Function;
    updating: boolean;
    /**
     * Getter for the update url for the datafile update service to use
     *
     * @returns {string} url
     */
    get updateUrl(): string;
    /**
     * Function that constructs the url for the datafile update service to use
     *
     * @returns {string} url
     */
    urlFormatter(): string;
    /**
     * The name the data update service gives the product of the data file the
     * engine has loaded. The update service asks for it when the license keys
     * hold several products. It is empty where no data file is loaded, or the
     * data file comes as one product.
     *
     * @returns {string} the product name
     */
    getUpdateProduct(): string;
}
declare namespace DataFile {
    export { FlowElement };
}
type FlowElement = import("fiftyone.pipeline.core/types/flowElement");
