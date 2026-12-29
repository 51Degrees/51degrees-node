export = DeviceDetectionOnPremise;
declare const DeviceDetectionOnPremise_base: typeof import("fiftyone.pipeline.engines/types/engine");
/**
 * On premise version of the 51Degrees Device Detection Engine
 * Uses a data file to process evidence in FlowData and create results
 * This datafile can automatically update when a new version is available
 **/
declare class DeviceDetectionOnPremise extends DeviceDetectionOnPremise_base {
    /**
     * Constructor for Device Detection On Premise engine
     *
     * @param {object} options options for the engine
     * @param {string} options.dataFilePath path to the datafile
     * @param {boolean} options.autoUpdate whether the datafile
     * should be registered with the data file update service
     * @param {number} options.pollingInterval How often to poll for
     * updates to the datafile (minutes)
     * @param {number} options.updateTimeMaximumRandomisation
     * Maximum randomisation offset in seconds to polling time interval
     * @param {DataKeyedCache} options.cache an instance of the Cache class from
     * Fiftyone.Pipeline.Engines. NOTE: This is no longer supported for
     * on-premise engine.
     * @param {string} options.dataUpdateUrl base url for the datafile
     * update service
     * @param {boolean} options.dataUpdateVerifyMd5 whether to check MD5 of datafile
     * @param {boolean} options.dataUpdateUseUrlFormatter whether to append default URL params for Data File download
     * @param {string} [options.dataUpdateProduct] the product to ask the data
     * update service for, such as V4TAC or V4Enterprise. When it is set,
     * every request for a data file carries it in a Product parameter. With
     * none set, the first request names no product.
     * @param {Array<string>|string} options.restrictedProperties list of
     * properties the engine will be restricted to, or one comma separated
     * string of them, as a configuration file gives a list
     * @param {Array<string>|string} [options.indexedProperties] list of
     * Properties, such as TAC and NativeModel, whose values the native code
     * indexes to the profiles holding them when the data file loads, or one
     * comma separated string of them. profileIdsForPropertyValue then finds
     * the profiles for a value of one of them without reading every profile.
     * Names are matched exactly. None by default.
     * @param {string} options.licenceKeys license key(s) used by the
     * data file update service. A key can be obtained from the
     * 51Degrees website: https://51degrees.com/pricing?utm_source=code&utm_medium=comment&utm_campaign=51degrees-node&utm_content=fiftyone.devicedetection.onpremise-devicedetectiononpremise.js&utm_term=constructor.
     * A key is needed only when autoUpdate or updateOnStart is on with the
     * default dataUpdateUrl. Without one those options are turned off with
     * a warning. The file system watcher needs no key.
     * @param {boolean} options.download whether to download the datafile
     * or store it in memory
     * @param {string} options.performanceProfile options are:
     * LowMemory, MaxPerformance, Balanced, BalancedTemp, HighPerformance.
     * LowMemory by default.
     * @param {boolean} options.fileSystemWatcher whether to monitor the datafile
     * path for changes. A changed file is loaded where it was published on a
     * later day, in UTC, than the data in use
     * @param {number} options.concurrency defaults to the number of cpus
     * in the machine
     * @param {boolean} options.reuseTempFile Indicates that an existing temp
     * file may be used. This should be selected if multiple instances wish to
     * use the same file to prevent high disk usage.
     * @param {boolean} [options.updateMatchedUserAgent] True if the detection
     * should record the matched characters from the target User-Agent, which
     * the UserAgents property returns. Off by default. Set it to true where
     * UserAgents is needed.
     * @param {number} options.maxMatchedUserAgentLength Number of characters to
     * consider in the matched User-Agent. Ignored if updateMatchedUserAgent
     * is false
     * @param {number} options.drift Set maximum drift in hash position to
     * allow when processing HTTP headers.
     * @param {number} options.difference Set the maximum difference to allow
     * when processing HTTP headers. The difference is the difference
     * in hash value between the hash that was found, and the hash
     * that is being searched for. By default this is 0.
     * @param {boolean} options.allowUnmatched True if there should be at least
     * one matched node in order for the results to be
     * considered valid. By default, this is false
     * @param {boolean} options.createTempDataCopy If true, the engine will
     * create a copy of the data file in a temporary location
     * rather than using the file provided directly. If not
     * loading all data into memory, this is required for
     * automatic data updates to occur. It is also needed, if not
     * loading all data into memory, where a file is copied over
     * the one in use, as the engine would otherwise be reading
     * from it.
     * @param {string} options.tempDataDir The directory to use for the
     * temporary data copy if 'createTempDataCopy' is set to true.
     * @param {boolean} options.updateOnStart whether to download / update
     * the datafile on initialisation. If there is no file at dataFilePath it
     * is downloaded, and processing fails if the download does not work.
     * @throws {Error} when a cache is given, because the engine has none, or no
     * data file path is given
     * @throws {Error} when the data file isn't there and won't be downloaded, or
     * its name has the wrong ending
     * @throws {Error} when there is no native module for this platform and version
     * of Node.js, or the engine has no such performance profile
     */
    constructor({ dataFilePath, autoUpdate, cache, dataUpdateUrl, dataUpdateVerifyMd5, dataUpdateUseUrlFormatter, dataUpdateProduct, restrictedProperties, indexedProperties, licenceKeys, download, performanceProfile, reuseTempFile, updateMatchedUserAgent, maxMatchedUserAgentLength, drift, difference, concurrency, allowUnmatched, fileSystemWatcher, pollingInterval, updateTimeMaximumRandomisation, createTempDataCopy, tempDataDir, updateOnStart }: {
        dataFilePath: string;
        autoUpdate: boolean;
        pollingInterval: number;
        updateTimeMaximumRandomisation: number;
        cache: DataKeyedCache;
        dataUpdateUrl: string;
        dataUpdateVerifyMd5: boolean;
        dataUpdateUseUrlFormatter: boolean;
        dataUpdateProduct?: string;
        restrictedProperties: Array<string> | string;
        indexedProperties?: Array<string> | string;
        licenceKeys: string;
        download: boolean;
        performanceProfile: string;
        fileSystemWatcher: boolean;
        concurrency: number;
        reuseTempFile: boolean;
        updateMatchedUserAgent?: boolean;
        maxMatchedUserAgentLength: number;
        drift: number;
        difference: number;
        allowUnmatched: boolean;
        createTempDataCopy: boolean;
        tempDataDir: string;
        updateOnStart: boolean;
    }, ...args: any[]);
    /**
     * Function for initialising the engine, wrapped like this so
     * that an engine can be initialised once the datafile is
     * retrieved if updateOnStart is set to true
     *
     * @returns {void}
     */
    initEngine: () => void;
    /**
     * The profiles of the data file, one at a time.
     *
     * @yields {Profile} the next profile
     * @throws {Error} when a profile can't be read
     */
    profiles(): Generator<Profile, void, unknown>;
    /**
     * The ids of the profiles that hold a value of a Property, from the
     * native code, in ascending order with each id once. The name and the
     * value are matched exactly, as the data file holds them. A Property
     * named in the indexedProperties option is found through the native
     * index, and any other by reading every profile, which gives the same
     * ids more slowly.
     *
     * @param {string} propertyName the name of the Property
     * @param {string} value the value of the Property
     * @returns {Array<number>} the ids of the profiles holding the value
     */
    profileIdsForPropertyValue(propertyName: string, value: string): Array<number>;
    /**
     * Internal process method for Device Detection On Premise engine
     * Fetches the results from the SWIG wrapper into an instance of
     * the SwigData class which can be used to retrieve results from
     * the FlowData.
     *
     * @param {FlowData} flowData FlowData to process
     * @returns {Promise<void>} the result of processing
     **/
    processInternal(flowData: FlowData): Promise<void>;
}
declare namespace DeviceDetectionOnPremise {
    export { DataKeyedCache, Engine, FlowData };
}
import Profile = require("./profile");
type DataKeyedCache = import("fiftyone.pipeline.engines/types/dataKeyedCache");
type Engine = import("fiftyone.pipeline.engines/types/engine");
type FlowData = import("fiftyone.pipeline.core/types/flowData");
