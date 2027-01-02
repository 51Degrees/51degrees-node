export = DeviceDetectionDataFile;
declare const DeviceDetectionDataFile_base: typeof import("fiftyone.pipeline.engines/types/dataFile");
/**
 * Instance of DataFile class for the Device Detection Engine
 * Extends datafile by providing a formatter for the DataFileUpdateService
 * update url which contains the product, type and licensekeys.
 * These paramaters are passed in to the datafile constructor's
 * updateURLParams parameter
 **/
declare class DeviceDetectionDataFile extends DeviceDetectionDataFile_base {
    /**
     * Constructor for Device Detection DataFile
     *
     * @param {object} options options for the datafile
     * @param {string} options.useUrlFormatter whether to append default URL params for Data File download
     * @param {function(string): string} [options.getProductFromFile] reads
     * the product name from the header of the data file at a path without
     * loading the file, and throws where it cannot
     **/
    constructor({ useUrlFormatter, getProductFromFile, ...rest }: {
        useUrlFormatter: string;
        getProductFromFile?: (arg0: string) => string;
    });
    useUrlFormatter: string;
    getProductFromFile: (arg0: string) => string;
    /**
     * The product name in the header of the data file at the path, read
     * without loading the file.
     *
     * @returns {string} the product name, or an empty string where there is
     * no path, no way to read the header, or the header cannot be read
     */
    productInFile(): string;
}
