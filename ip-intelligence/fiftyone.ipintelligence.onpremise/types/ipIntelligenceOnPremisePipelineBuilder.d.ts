export = IpIntelligenceOnPremisePipelineBuilder;
declare const IpIntelligenceOnPremisePipelineBuilder_base: typeof import("fiftyone.pipeline.core/types/pipelineBuilder");
/**
 * @typedef {import('fiftyone.pipeline.engines').DataFileUpdateService} DataFileUpdateService
 */
declare class IpIntelligenceOnPremisePipelineBuilder extends IpIntelligenceOnPremisePipelineBuilder_base {
    /**
     * Extension of pipelineBuilder class that allows for the quick
     * generation of an IP intelligence pipeline. Adds share usage and
     * an on-premise IP intelligence engine with simple parameter changes
     *
     * @param {object} options the options for the pipeline builder
     * @param {string} [options.licenceKeys] license key(s) used by the
     * data file update service. A key can be obtained from the
     * 51Degrees website: https://51degrees.com/pricing?utm_source=code&utm_medium=comment&utm_campaign=51degrees-node&utm_content=fiftyone.ipintelligence.onpremise-ipintelligenceonpremisepipelinebuilder.js&utm_term=constructor.
     * A key is needed only when autoUpdate or updateOnStart is on with the
     * default dataUpdateUrl. Without one those options are turned off with
     * a warning. The file system watcher needs no key.
     * @param {string} options.dataFile dataFile path for the on premise engine
     * @param {boolean} [options.dataUpdateVerifyMd5] whether to check MD5 of datafile
     * @param {boolean} [options.dataUpdateUseUrlFormatter] whether to append default URL params for Data File download
     * @param {string} [options.dataUpdateProduct] the product to ask the data
     * update service for, such as IPIV4Enterprise. When it is set, every
     * request for a data file carries it in a Product parameter. With none
     * set, the first request names no product.
     * @param {boolean} [options.autoUpdate] whether to autoUpdate the dataFile
     * @param {string} [options.dataUpdateUrl] base url for the datafile
     * update service
     * @param {number} [options.pollingInterval] How often to poll for
     * updates to the datafile (minutes)
     * @param {number} [options.updateTimeMaximumRandomisation]
     * Maximum randomisation offset in seconds to polling time interval
     * @param {boolean} [options.shareUsage] whether to include the share
     * usage element
     * @param {boolean} [options.fileSystemWatcher] whether to monitor the datafile
     * path for changes. A changed file is loaded where it was published on a
     * later day, in UTC, than the data in use
     * @param {boolean} [options.updateOnStart] whether to download / update a
     * dataFile to the path specified in options.dataFile on start
     * @param {number} [options.cacheSize] size of the default cache
     * (includes cache if set). NOTE: This is not supported for on-premise
     * engine.
     * @param {Array<string>} [options.restrictedProperties] list of properties the engine
     * will be restricted to
     * @param {string} [options.performanceProfile] used to control the tradeoff
     * between performance and system memory usage (Only applies to on-premise,
     * not cloud) options are: LowMemory, MaxPerformance, Balanced,
     * BalancedTemp, HighPerformance
     * @param {number} [options.concurrency] defaults to the number of cpus
     * in the machine
     * @param {boolean} [options.createTempDataCopy] If true, the engine will
     * create a copy of the data file in a temporary location
     * rather than using the file provided directly. If not
     * loading all data into memory, this is required for
     * automatic data updates to occur. It is also needed, if not
     * loading all data into memory, where a file is copied over
     * the one in use, as the engine would otherwise be reading
     * from it.
     * @param {string} [options.tempDataDir] The directory to use for the
     * temporary data copy if 'createTempDataCopy' is set to true.
     * @param {DataFileUpdateService} [options.dataFileUpdateService] Set
     * DataFileUpdateService so the datafiles can receive
     * automatic updates
     * @throws {Error} when a cache size is given, as the on-premise engine has no
     * cache
     */
    constructor({ dataFileUpdateService, licenceKeys, dataFile, dataUpdateVerifyMd5, dataUpdateUseUrlFormatter, dataUpdateProduct, autoUpdate, dataUpdateUrl, pollingInterval, updateTimeMaximumRandomisation, shareUsage, fileSystemWatcher, updateOnStart, cacheSize, restrictedProperties, performanceProfile, concurrency, createTempDataCopy, tempDataDir }: {
        licenceKeys?: string;
        dataFile: string;
        dataUpdateVerifyMd5?: boolean;
        dataUpdateUseUrlFormatter?: boolean;
        dataUpdateProduct?: string;
        autoUpdate?: boolean;
        dataUpdateUrl?: string;
        pollingInterval?: number;
        updateTimeMaximumRandomisation?: number;
        shareUsage?: boolean;
        fileSystemWatcher?: boolean;
        updateOnStart?: boolean;
        cacheSize?: number;
        restrictedProperties?: Array<string>;
        performanceProfile?: string;
        concurrency?: number;
        createTempDataCopy?: boolean;
        tempDataDir?: string;
        dataFileUpdateService?: DataFileUpdateService;
    }, ...args: any[]);
}
declare namespace IpIntelligenceOnPremisePipelineBuilder {
    export { DataFileUpdateService };
}
type DataFileUpdateService = import("fiftyone.pipeline.engines/types/dataFileUpdateService");
