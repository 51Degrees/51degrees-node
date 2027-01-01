/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2027 51 Degrees Mobile Experts Limited, Davidson House,
 * Forbury Square, Reading, Berkshire, United Kingdom RG1 3EU.
 *
 * This Original Work is licensed under the European Union Public Licence
 * (EUPL) v.1.2 and is subject to its terms as set out below.
 *
 * If a copy of the EUPL was not distributed with this file, You can obtain
 * one at https://opensource.org/licenses/EUPL-1.2.
 *
 * The 'Compatible Licences' set out in the Appendix to the EUPL (as may be
 * amended by the European Commission) shall be deemed incompatible for
 * the purposes of the Work and the provisions of the compatibility
 * clause in Article 5 of the EUPL shall not apply.
 *
 * If using the Work as, or as part of, a network application, by
 * including the attribution notice(s) required under Article 5 of the EUPL
 * in the end user terms of the application under an appropriate heading,
 * such notice(s) shall fulfill the requirements of that article.
 * ********************************************************************* */

const core = require('fiftyone.pipeline.core');
const engines = require('fiftyone.pipeline.engines');

const Engine = engines.Engine;
const AutoUpdateStatus = engines.AutoUpdateStatus;
const DataFile = require('./deviceDetectionDataFile');
const SwigData = require('./swigData');
const swigHelpers = require('./swigHelpers');
const errorMessages = require('./errorMessages');
const os = require('os');
const path = require('path');
const EvidenceKeyFilter = core.BasicListEvidenceKeyFilter;
const AnyEvidenceKeyFilter = core.EvidenceKeyFilter;
const fs = require('fs');
const util = require('util');
const constants = require('./constants');
const metricCategory = 'Device Metrics';
// The data files every match metric Property is available with.
const metricDataFiles = ['Lite', 'Premium', 'Enterprise', 'TAC'];
const Component = require('./component');
const Property = require('./property');
const Profile = require('./profile');

/**
 * The key with the part before its first dot in lower case.
 *
 * @param {string} key an evidence key, such as Header.User-Agent
 * @returns {string} the key with a lower case prefix
 */
const lowerCasePrefix = (key) => {
  const dot = key.indexOf('.');
  return dot === -1
    ? key
    : key.substring(0, dot).toLowerCase() + key.substring(dot);
};

/**
 * @typedef {import('fiftyone.pipeline.engines').DataKeyedCache} DataKeyedCache
 */

/**
 * @typedef {import('fiftyone.pipeline.engines').Engine} Engine
 */

/**
 * @typedef {import('fiftyone.pipeline.core').FlowData} FlowData
 */

// Determine if Windows or linux and which node version

const nodeVersion = Number(process.version.match(/^v(\d+\.)/)[1]);

// Private method to init properties.
// This should only be called by the call() method with an input for 'this'
// object.
const initProperties = function (metadata) {
  const propertiesInternal = metadata.getProperties();
  const properties = {};

  for (let i = 0; i < propertiesInternal.getSize(); i++) {
    const property = propertiesInternal.getByIndex(i);
    if (property.getAvailable()) {
      properties[property.getName().toLowerCase()] =
        new Property(property, metadata);
    }
  };
  this.properties = properties;
};

// Private method to init components
// This should only be called by the call() method with an input for 'this'
// object.
const initComponents = function (metadata) {
  // Get components list
  const componentsInternal = metadata.getComponents();

  const components = {};
  for (let i = 0; i < componentsInternal.getSize(); i++) {
    const component = componentsInternal.getByIndex(i);
    components[component.getName().toLowerCase()] =
      new Component(component, metadata);
  }
  this.components = components;
};

// The possible values of a match metric Property, read as a data file
// Property's are, each with a name and no description.
const metricValues = function (names) {
  const values = names.map((name) => ({
    getName: () => name,
    getDescription: () => ''
  }));
  return {
    getValues: function * () {
      yield * values;
    },
    getNumberOfValues: () => values.length
  };
};

const initMatchMetrics = function () {
  // Add a component for Device Metrics
  const metricComponent = {
    name: 'Metrics'
  };
  metricComponent.getProperties = function * (limit) {
    for (const property of metricComponent.properties) {
      yield property;
    }
  };

  // Special properties, added in the order the specification lists them
  this.properties.matchedNodes = {
    name: 'MatchedNodes',
    type: 'int',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: 0,
    description: constants.matchedNodesDescription,
    component: metricComponent,
    ...metricValues([])
  };

  this.properties.difference = {
    name: 'Difference',
    type: 'int',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: 0,
    description: constants.differenceDescription,
    component: metricComponent,
    ...metricValues([])
  };

  this.properties.drift = {
    name: 'Drift',
    type: 'int',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: 0,
    description: constants.driftDescription,
    component: metricComponent,
    ...metricValues([])
  };

  this.properties.deviceID = {
    name: 'DeviceId',
    type: 'string',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: '0-0-0-0',
    description: constants.deviceIdDescription,
    component: metricComponent,
    ...metricValues([])
  };

  this.properties.userAgents = {
    name: 'UserAgents',
    type: 'string[]',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: [],
    description: constants.userAgentsDescription,
    component: metricComponent,
    ...metricValues([])
  };

  this.properties.iterations = {
    name: 'Iterations',
    type: 'int',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: 0,
    description: constants.iterationsDescription,
    component: metricComponent,
    ...metricValues([])
  };

  this.properties.method = {
    name: 'Method',
    type: 'string',
    category: metricCategory,
    dataFiles: metricDataFiles.slice(),
    defaultValue: 'NONE',
    description: constants.methodDescription,
    component: metricComponent,
    ...metricValues(['NONE', 'PERFORMANCE', 'COMBINED', 'PREDICTIVE'])
  };

  metricComponent.properties = [
    this.properties.matchedNodes,
    this.properties.difference,
    this.properties.drift,
    this.properties.deviceID,
    this.properties.userAgents,
    this.properties.iterations,
    this.properties.method
  ];

  this.components.metrics = metricComponent;
};

// Private method to map each property key in lower case to the key itself,
// so a read can find a property whatever the letter case of the key it is
// given. The match metric keys are not all in lower case. This should only be
// called by the call() method, after the properties are made.
const initPropertyKeys = function () {
  const keys = Object.create(null);
  for (const key of Object.keys(this.properties)) {
    const lowerKey = key.toLowerCase();
    if (keys[lowerKey] === undefined) {
      keys[lowerKey] = key;
    }
  }
  this.propertyKeys = keys;
};

/**
 * On premise version of the 51Degrees Device Detection Engine
 * Uses a data file to process evidence in FlowData and create results
 * This datafile can automatically update when a new version is available
 **/
class DeviceDetectionOnPremise extends Engine {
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
   * none set, the first request names no product, which is all that license
   * keys holding one product need. License keys that hold several products
   * are then asked again for the product of the loaded data file, which
   * cannot be done before a data file is loaded, so set the product when
   * such keys download the data file on start-up.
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
  constructor (
    {
      dataFilePath,
      autoUpdate,
      cache,
      dataUpdateUrl = constants.dataUpdateUrl,
      dataUpdateVerifyMd5 = true,
      dataUpdateUseUrlFormatter = true,
      dataUpdateProduct,
      restrictedProperties,
      indexedProperties,
      licenceKeys,
      download,
      performanceProfile = 'LowMemory',
      reuseTempFile = false,
      updateMatchedUserAgent = false,
      maxMatchedUserAgentLength,
      drift,
      difference,
      concurrency = os.cpus().length,
      allowUnmatched,
      fileSystemWatcher,
      pollingInterval,
      updateTimeMaximumRandomisation,
      createTempDataCopy,
      tempDataDir = os.tmpdir(),
      updateOnStart = false
    }) {
    let swigWrapper;
    let swigWrapperType;
    let dataFileType;

    const deprecatedOptions = ['usePredictiveGraph', 'usePerformanceGraph'];
    for (const option of deprecatedOptions) {
      if (Object.prototype.hasOwnProperty.call(arguments[0], option)) {
        console.warn(`{${option}} option is deprecated and has no effect on the configuration`);
      }
    }

    if (typeof cache !== 'undefined') {
      throw new Error(errorMessages.cacheNotSupport);
    }

    if (typeof dataFilePath === 'undefined') {
      throw new Error(errorMessages.dataFilePathRequired);
    }
    // Only polling and the update on start-up download from the
    // Distributor, so only they need a license key. The file system
    // watcher needs none. Without a key they are turned off, with a
    // warning naming each one that was asked for, and the engine still
    // builds. An unset autoUpdate is left for DataFile's default (on).
    const noKeyForUpdates = dataUpdateUrl === constants.dataUpdateUrl &&
      !(licenceKeys && licenceKeys.length > 0);
    if (noKeyForUpdates) {
      const needKey = [];
      if (autoUpdate) {
        needKey.push('autoUpdate');
      }
      if (updateOnStart) {
        needKey.push('updateOnStart');
      }
      if (needKey.length > 0) {
        console.warn(util.format(
          errorMessages.licenseKeyRequiredForUpdates,
          needKey.join(', '), needKey.join(' and ')));
      }
    }
    // A file that is not there is downloaded when the engine updates on
    // start-up, so only an engine that cannot do so needs the file.
    const downloadsOnStart = updateOnStart && (
      dataUpdateUrl !== constants.dataUpdateUrl ||
      (licenceKeys && licenceKeys.length > 0));
    const fileMissing = fs.existsSync(dataFilePath) === false;
    if (fileMissing && !downloadsOnStart) {
      throw new Error(util.format(errorMessages.fileNotFound, dataFilePath));
    }
    // look at dataFile extension to detect type
    const ext = path.parse(dataFilePath).ext;

    if (ext === '.hash') {
      // Hash
      swigWrapperType = 'Hash';
      const moduleDir = path.join(__dirname, 'build');
      const moduleName = path.join(moduleDir, `FiftyOneDeviceDetectionHashV4-${os.platform()}-${process.arch}-${nodeVersion}.node`);

      // Check if the directory containing the native modules exists.
      if (fs.existsSync(moduleDir) === false) {
        throw new Error(util.format(
          errorMessages.moduleDirNotFound, moduleDir, moduleName));
      } else {
        // Try to load the native module for the current platform
        // and node version.
        try {
          swigWrapper = require(moduleName);
        } catch (err) {
          // Couldn't load the native module so we need to give the
          // user some information.
          const modules = {};
          // Go through all the available modules to build a list of
          // supported platform/Node version combinations.
          fs.readdirSync(moduleDir).forEach(file => {
            const parts = file.split(/-|\./);
            const plat = parts[1] === 'win32' ? 'windows' : parts[1];
            if (Object.prototype.hasOwnProperty.call(modules, plat)) {
              modules[plat].push(parts[2]);
            } else {
              modules[plat] = [parts[2]];
            }
          });

          let availableModules = '';
          for (const platform in modules) {
            if (availableModules.length > 0) {
              availableModules = availableModules.concat(', ');
            }
            availableModules = availableModules.concat(platform +
              ' with Node versions: [' + modules[platform].sort().join(', ') + ']');
          }

          // Let the user know what's gone wrong.
          throw new Error(util.format(
            errorMessages.nativeModuleNotFound,
            moduleName,
            availableModules,
            err));
        }
      }
      dataFileType = 'HashV41';
    } else {
      throw new Error(errorMessages.invalidFileExtension);
    }

    // Create vector for restricted properties
    const propertiesList = new swigWrapper.VectorStringSwig();

    const restricted = core.listSetting(restrictedProperties);
    if (restricted) {
      restricted.forEach(function (property) {
        propertiesList.add(property);
      });
    }

    const requiredProperties = new swigWrapper.RequiredPropertiesConfigSwig(propertiesList);

    const config = new swigWrapper['Config' + swigWrapperType + 'Swig']();

    switch (performanceProfile) {
      case 'LowMemory':
        config.setLowMemory();
        break;
      case 'MaxPerformance':
        config.setMaxPerformance();
        break;
      case 'Balanced':
        config.setBalanced();
        break;
      case 'BalancedTemp':
        config.setBalancedTemp();
        break;
      case 'HighPerformance':
        config.setHighPerformance();
        break;
      default:
        throw new Error(util.format(
          errorMessages.invalidPerformanceProfile,
          performanceProfile));
    }

    // If auto update is enabled then we must use a temporary copy of the file

    if (autoUpdate === true) {
      config.setUseTempFile(true);
    }

    if (createTempDataCopy === true) {
      config.setUseTempFile(true);
    }

    if (typeof tempDataDir === 'string') {
      const tempDirs = new swigWrapper.VectorStringSwig();
      tempDirs.add(tempDataDir);
      config.setTempDirectories(tempDirs);
    }

    config.setReuseTempFile(reuseTempFile);

    // Off unless set.
    config.setUpdateMatchedUserAgent(updateMatchedUserAgent);

    if (typeof allowUnmatched === 'boolean') {
      config.setAllowUnmatched(allowUnmatched);
    };

    if (maxMatchedUserAgentLength) {
      config.setMaxMatchedUserAgentLength(maxMatchedUserAgentLength);
    }

    if (swigWrapperType === 'Hash') {
      if (drift) {
        config.setDrift(drift);
      }
    }

    if (difference) {
      config.setDifference(difference);
    }

    config.setConcurrency(concurrency);

    // This should always be set to 'false' for on-premise
    config.setUseUpperPrefixHeaders(false);

    // The Properties whose values the native code indexes to their
    // profiles.
    const indexed = core.listSetting(indexedProperties);
    if (indexed && indexed.length > 0) {
      const indexedList = new swigWrapper.VectorStringSwig();
      indexed.forEach(function (property) {
        indexedList.add(property);
      });
      config.setIndexedProperties(indexedList);
    }

    super(...arguments);

    this.dataKey = 'device';

    // The data file's keys are read when the engine is initialised,
    // which waits for the download when updateOnStart is set and there
    // is no file yet. Until then the engine accepts no Evidence, as
    // nothing can change its results, and keeps every key, so evidence
    // set before then is not lost. initEngine replaces both with the keys
    // the file lists.
    this.evidenceKeyFilter = /** @type {import('fiftyone.pipeline.core').EvidenceKeyFilter} */ (
      new EvidenceKeyFilter([]));
    this.keptEvidenceKeyFilter = new AnyEvidenceKeyFilter();

    const current = this;

    /**
     * The accepted Evidence keys the native engine gives for the data it
     * holds, read at start-up and after each refresh, because a new data
     * file can accept other keys.
     *
     * @param {object} engine the native engine
     * @returns {EvidenceKeyFilter} a filter of those keys
     */
    const readEvidenceKeyFilter = function (engine) {
      const evidenceKeys = engine.getKeys();
      const evidenceKeyArray = [];
      for (let i = 0; i < evidenceKeys.size(); i += 1) {
        evidenceKeyArray.push(evidenceKeys.get(i).toLowerCase());
      }
      return new EvidenceKeyFilter(evidenceKeyArray);
    };

    /**
     * Function for initialising the engine, wrapped like this so
     * that an engine can be initialised once the datafile is
     * retrieved if updateOnStart is set to true
     *
     * @returns {void}
     */
    this.initEngine = function () {
      const engine = new swigWrapper['Engine' + swigWrapperType + 'Swig'](dataFilePath, config, requiredProperties);

      current.evidenceKeyFilter = readEvidenceKeyFilter(engine);
      current.keptEvidenceKeyFilter = undefined;

      current.engine = engine;
      current.swigWrapper = swigWrapper;
      current.swigWrapperType = swigWrapperType;

      // Get properties list

      const metadata = engine.getMetaData();
      initProperties.call(current, metadata);
      initComponents.call(current, metadata);
      initMatchMetrics.call(current);
      initPropertyKeys.call(current);
    };

    if (noKeyForUpdates) {
      autoUpdate = false;
      updateOnStart = false;
    }

    // Construct datafile
    const dataFileSettings = {
      flowElement: this,
      verifyMD5: dataUpdateVerifyMd5,
      autoUpdate,
      updateOnStart,
      decompress: true,
      path: dataFilePath,
      download,
      fileSystemWatcher,
      pollingInterval,
      updateTimeMaximumRandomisation,
      tempDataDirectory: tempDataDir,
      useUrlFormatter: dataUpdateUseUrlFormatter,
      noKeyForUpdates
    };

    // Until the engine has loaded a data file, the product to ask the data
    // update service for is read from the header of the file at the path.
    // A native module without the function gives no product.
    dataFileSettings.getProductFromFile = function (filePath) {
      const nativeEngine = swigWrapper['Engine' + swigWrapperType + 'Swig'];
      if (typeof nativeEngine.getProductFromFile !== 'function') {
        return '';
      }
      return nativeEngine.getProductFromFile(filePath);
    };

    // The date in a file's header is compared with the date of the data in
    // use. A native module without the function gives no way to read it.
    const nativeEngine = swigWrapper['Engine' + swigWrapperType + 'Swig'];
    if (typeof nativeEngine.getPublishedTimeFromFile === 'function') {
      dataFileSettings.getDatePublishedFromFile = function (filePath) {
        return swigHelpers.swigDateToPublished(
          nativeEngine.getPublishedTimeFromFile(filePath));
      };
    }

    // An engine with no data file yet has no published date, so the update
    // service reads the one in the header of the file, if there is one.
    dataFileSettings.getDatePublished = function () {
      if (current.engine) {
        return swigHelpers.swigDateToDate(current.engine.getPublishedTime());
      }
      return undefined;
    };

    dataFileSettings.getNextUpdate = function () {
      if (current.engine) {
        return swigHelpers.swigDateToDate(current.engine.getUpdateAvailableTime());
      } else {
        return new Date();
      }
    };

    // The first refresh of an engine started without its data file
    // creates the engine from the file just downloaded.
    dataFileSettings.refresh = function () {
      if (current.engine) {
        current.engine.refreshData();
        current.evidenceKeyFilter = readEvidenceKeyFilter(current.engine);
      } else {
        current.initEngine();
        current.startUpError = undefined;
        current.updateProperties();
      }
    };

    // The refresh the data update service makes, and the one for an
    // application to await. The new data is loaded on another thread, so the Pipeline goes on processing Flow Data with the
    // data it has until then. An engine started without its data file has
    // none, and a native module can be without the function.
    dataFileSettings.refreshAsync = function () {
      if (!current.engine ||
        typeof swigWrapper.refreshDataAsync !== 'function') {
        this.refresh();
        return undefined;
      }
      return swigWrapper.refreshDataAsync(current.engine).then(function () {
        current.evidenceKeyFilter = readEvidenceKeyFilter(current.engine);
      });
    };

    // An engine with no data file at all has nothing to process with if the
    // download fails.
    dataFileSettings.onUpdateComplete = function (status) {
      if (!current.engine && status !== AutoUpdateStatus.AUTO_UPDATE_SUCCESS) {
        current.startUpError = util.format(
          errorMessages.fileNotFoundNotDownloaded, dataFilePath, status);
      }
    };

    const params = {
      Type: dataFileType,
      Download: 'True'
    };

    if (licenceKeys) {
      params.licenseKeys = licenceKeys;
    }

    // A configured product is named in every request. With none, no request
    // names a product until the data update service lists several.
    if (dataUpdateProduct) {
      params.product = dataUpdateProduct;
    }

    params.baseURL = dataUpdateUrl;

    dataFileSettings.updateURLParams = params;

    dataFileSettings.identifier = dataFileType;

    const ddDatafile = new DataFile(dataFileSettings);

    if (!fileMissing) {
      this.initEngine();
    }

    this.registerDataFile(ddDatafile);
  }

  /**
   * The profiles of the data file, one at a time.
   *
   * @yields {Profile} the next profile
   * @throws {Error} when a profile can't be read
   */
  * profiles () {
    const engineMetadata = this.engine.getMetaData();
    const profilesInternal = engineMetadata.getProfiles();
    for (let i = 0; i < profilesInternal.getSize(); i++) {
      const profile = profilesInternal.getByIndex(i);
      // The native collection gives null for a profile it could not
      // load, which the native metadata must never be given.
      if (profile === null || profile === undefined) {
        throw new Error(util.format(constants.profileNotRead, i));
      }
      yield new Profile(profile, engineMetadata);
    }
  }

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
  profileIdsForPropertyValue (propertyName, value) {
    const ids = this.engine.getProfileIdsForPropertyValue(
      propertyName, value);
    const result = [];
    for (let i = 0; i < ids.size(); i++) {
      result.push(ids.get(i));
    }
    return result;
  }

  /**
   * Internal process method for Device Detection On Premise engine
   * Fetches the results from the SWIG wrapper into an instance of
   * the SwigData class which can be used to retrieve results from
   * the FlowData.
   *
   * @param {FlowData} flowData FlowData to process
   * @returns {Promise<void>} the result of processing
   **/
  processInternal (flowData) {
    const dd = this;

    const process = function () {
      // set evidence

      const evidence = new dd.swigWrapper.EvidenceDeviceDetectionSwig();

      // Only the evidence the native engine reads is passed to it, as
      // the native evidence takes strings and other evidence may not be.
      const accepted = dd.evidenceKeyFilter.filterEvidence(
        flowData.evidence.getAll());

      // Evidence keys ignore case, but the native evidence matches a key's
      // prefix with case, so the prefix is given in lower case.
      Object.entries(accepted).forEach(function ([key, value]) {
        evidence.set(lowerCasePrefix(key), value);
      });

      const result = dd.engine.process(evidence);

      const data = new SwigData({ flowElement: dd, swigResults: result });

      flowData.setElementData(data);
    };

    // Check if engine is initialised already

    if (this.engine) {
      process();
    } else {
      // wait until initialised

      return new Promise(function (resolve, reject) {
        const dataFileChecker = setInterval(function () {
          if (dd.engine) {
            clearInterval(dataFileChecker);

            try {
              process();
              resolve();
            } catch (e) {
              reject(e);
            }
          } else if (dd.startUpError) {
            clearInterval(dataFileChecker);

            reject(new Error(dd.startUpError));
          }
        }, 500);
      });
    }
  }
}

// Reads another element's lazy properties only with getAsync, so a Cloud
// Request Engine before it need not wait for its response.
Object.defineProperty(DeviceDetectionOnPremise.prototype, 'readsLazyPropertiesAsync', {
  value: true
});

module.exports = DeviceDetectionOnPremise;
