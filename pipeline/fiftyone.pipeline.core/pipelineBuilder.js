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

const Pipeline = require('./pipeline');
const errorMessages = require('./errorMessages');

const fs = require('fs');
const path = require('path');

/**
 * @typedef {import('./flowElement')} FlowElement
 */

// Whether a Flow Element is the usage sharing element, which marks itself
// so that the core needs no reference to its package.
const isUsageSharing = (element) => element !== null &&
  typeof element === 'object' && element.isUsageSharing === true;

/**
 * Moves the usage sharing element to the end of a list of Flow Elements,
 * out of any parallel group, because it shares the Evidence every other
 * Flow Element has added and must read it while nothing else changes it.
 * A list that puts it anywhere else still builds, with a warning.
 *
 * @param {Array} flowElements the Flow Elements, with each parallel group as
 * an array
 * @returns {Array} the Flow Elements with the usage sharing element last
 */
function moveUsageSharingLast (flowElements) {
  const sharing = [];
  const others = [];
  flowElements.forEach((slot) => {
    if (Array.isArray(slot) && slot.some(isUsageSharing)) {
      const members = slot.filter((member) => !isUsageSharing(member));
      sharing.push(...slot.filter(isUsageSharing));
      if (members.length > 0) {
        others.push(members);
      }
    } else if (Array.isArray(slot)) {
      others.push(slot);
    } else if (isUsageSharing(slot)) {
      sharing.push(slot);
    } else {
      others.push(slot);
    }
  });
  const result = others.concat(sharing);
  if (result.length !== flowElements.length ||
    result.some((slot, i) => slot !== flowElements[i])) {
    console.warn(errorMessages.usageSharingMoved);
  }
  return result;
}

// The list a builder is collecting the start-up promises of its Pipeline's
// Flow Elements in, while it builds one it waits for.
const startUpTasksOf = new WeakMap();

/**
 * Ends the wait for a Pipeline to start. What starts later reports its own
 * failure, and a failed build leaves no data file being kept up to date.
 *
 * @param {Pipeline} pipeline the Pipeline
 * @param {boolean} succeeded true where the caller is given the Pipeline
 */
function startUpEnded (pipeline, succeeded) {
  if (!succeeded && pipeline.startUpTasks) {
    // Nothing waits any more, and only push has handled what it added.
    pipeline.startUpTasks.forEach(
      (task) => Promise.resolve(task).catch(() => {}));
  }
  pipeline.startUpTasks = undefined;
  const service = pipeline.dataFileUpdateService;
  if (service && typeof service.buildEnded === 'function') {
    service.buildEnded(pipeline, succeeded);
  }
}

/**
 * Makes the list that a builder collects start-up promises in. Each promise
 * is handled as it is added, because one that nothing handles ends the
 * process, and Flow Elements may add one at any time during the build.
 *
 * @returns {{tasks: Array<Promise>, failed: Promise}} the list, and a promise
 * that is rejected with the first failure of any promise added to it
 */
function startUpList () {
  const tasks = [];
  let fail;
  const failed = new Promise((resolve, reject) => { fail = reject; });
  // Where the build itself throws, nothing waits for this one.
  failed.catch(() => {});
  tasks.push = (...added) => {
    added.forEach((task) => Promise.resolve(task).catch(fail));
    return Array.prototype.push.apply(tasks, added);
  };
  return { tasks, failed };
}

/**
 * Builds a Pipeline and waits for its Flow Elements to start.
 *
 * @param {PipelineBuilder} builder the builder
 * @param {function(): Pipeline} build builds the Pipeline
 * @returns {Promise<Pipeline>} the Pipeline, rejected where a Flow Element
 * failed to start
 */
async function whenStarted (builder, build) {
  const { tasks, failed } = startUpList();
  let pipeline;
  startUpTasksOf.set(builder, tasks);
  try {
    pipeline = build();
  } catch (e) {
    if (tasks.pipeline) {
      startUpEnded(tasks.pipeline, false);
    }
    throw e;
  } finally {
    startUpTasksOf.delete(builder);
  }
  let succeeded = false;
  try {
    // A Flow Element may start something more while the others start.
    for (let from = 0; from < tasks.length;) {
      const waiting = tasks.slice(from);
      from = tasks.length;
      await Promise.race([Promise.all(waiting), failed]);
    }
    succeeded = true;
    // Nothing waits for a promise added from here on, so its failure is left
    // to whoever adds it.
    delete tasks.push;
  } finally {
    startUpEnded(pipeline, succeeded);
  }
  return pipeline;
}

/**
 * A PipelineBuilder generates a Pipeline object
 * Before construction of the Pipeline, FlowElements are added to it
 * There are also options for how JavaScript is output from the Pipeline
 */
class PipelineBuilder {
  /**
   * Constructor for pipeline builder
   *
   * @param {object} settings settings for the pipeline being
   * constructed
   * @param {boolean} settings.addJavaScriptBuilder Whether to
   * automatically add the JSONBundler, JavaScriptBuilder
   * and Sequence elements needed to output JavaScript
   * from the system and generate an endpoint for fetching the properties
   * generated by a pipeline from the client side. This is
   * true by default. False leaves out all three, whatever their own
   * settings below say.
   * @param {boolean} settings.addSequenceElement Whether to
   * automatically add the Sequence element, as the first element. This is
   * true by default.
   * @param {boolean} settings.addJsonBuilderElement Whether to
   * automatically add the JSON Builder (JSONBundler) element. This is
   * true by default.
   * @param {boolean} settings.addJavaScriptBuilderElement Whether to
   * automatically add the JavaScript Builder element. This is true by
   * default.
   * @param {boolean} settings.useSetHeaderProperties Whether to
   * automatically add the SetHeadersElement needed to request additional
   * HTTP headers from the client side. This is true by default. False
   * leaves out the element, whatever addSetHeadersElement says.
   * @param {boolean} settings.addSetHeadersElement Whether to
   * automatically add the Set Headers element. This is true by default.
   * @param {typeof import('./javascriptbuilder').prototype.settings} settings.javascriptBuilderSettings
   * The settings to pass to the JavaScriptBuilder.
   * See JavaScriptBuilder class for details.
   * @param {boolean} settings.suppressProcessExceptions Whether errors
   * thrown while processing should be suppressed. When false (the
   * default) the first error is re-thrown from flowData.process(); when
   * true errors are stored on flowData.errors and emitted via the
   * pipeline 'error' event instead, and process() resolves normally.
   * Recommended true for web apps so a processing failure degrades
   * gracefully instead of failing the request.
   */
  constructor (settings = {}) {
    /**
     * @type {FlowElement[]}
     */
    this.flowElements = [];

    /**
     * A usage sharing element the builder adds after every other Flow
     * Element when it builds, as the product builders do.
     *
     * @type {FlowElement|undefined}
     */
    this.usageSharingElement = undefined;

    if (settings.dataFileUpdateService) {
      this.dataFileUpdateService = settings.dataFileUpdateService;
    }

    if (typeof settings.addJavaScriptBuilder !== 'undefined') {
      this.addJavaScriptBuilder = settings.addJavaScriptBuilder;
    } else {
      this.addJavaScriptBuilder = true;
    }

    this.addSequenceElement = settings.addSequenceElement !== false;
    this.addJsonBuilderElement = settings.addJsonBuilderElement !== false;
    this.addJavaScriptBuilderElement =
      settings.addJavaScriptBuilderElement !== false;
    this.addSetHeadersElement = settings.addSetHeadersElement !== false;

    if (settings.javascriptBuilderSettings) {
      this.javascriptBuilderSettings = settings.javascriptBuilderSettings;
    }

    if (typeof settings.useSetHeaderProperties !== 'undefined') {
      this.useSetHeaderProperties = settings.useSetHeaderProperties;
    } else {
      this.useSetHeaderProperties = true;
    }

    if (typeof settings.suppressProcessExceptions !== 'undefined') {
      this.suppressProcessExceptions = settings.suppressProcessExceptions;
    } else {
      this.suppressProcessExceptions = false;
    }
  }

  /**
   * Helper that loads a JSON configuration file from
   * the filesystem and calls pipelineBuilder.buildFromConfiguration
   *
   * @param {string} configPath path to a JSON configuration file
   * @returns {Pipeline} the constructed pipeline
   * @throws {Error|string} an Error when the file cannot be read or does not
   * hold JSON, and whatever buildFromConfiguration throws
   */
  buildFromConfigurationFile (configPath) {
    const file = fs.readFileSync(configPath, 'utf8');

    const parsedFile = JSON.parse(file);

    return this.buildFromConfiguration(parsedFile);
  }

  /**
   * Create a pipeline from a JSON configuration
   *
   * @param {object} config a JSON configuration object
   * @returns {Pipeline} the constructed pipeline
   * @throws {Error} "Can't find" and the name, when an element the
   * configuration names cannot be required by that name or as a path from
   * the working folder, and the error an element's constructor throws
   */
  buildFromConfiguration (config) {
    let flowElements = [];

    config.PipelineOptions.Elements.forEach(function (element) {
      let FlowElement;

      try {
        FlowElement = require(element.elementName);
      } catch (e) {
        try {
          const localPath = path.resolve(process.cwd(), element.elementName);

          FlowElement = require(localPath);
        } catch (e) {
          throw new Error("Can't find " + element.elementName);
        }
      }

      if (!element.elementParameters) {
        element.elementParameters = {};
      }

      flowElements.push(new FlowElement(element.elementParameters));
    });

    flowElements = this.addRequiredElements(flowElements);

    return new Pipeline(
      flowElements,
      this.getSuppressProcessExceptions(config),
      this.dataFileUpdateService,
      startUpTasksOf.get(this));
  }

  /**
   * Create a pipeline from a JSON configuration, as buildFromConfiguration
   * does, and wait for it to start, as buildAsync does.
   *
   * @param {object} config a JSON configuration object
   * @returns {Promise<Pipeline>} the constructed pipeline, once started
   * @throws {Error} what buildFromConfiguration and buildAsync throw
   */
  async buildFromConfigurationAsync (config) {
    return whenStarted(this, () => this.buildFromConfiguration(config));
  }

  /**
   * Create a pipeline from a JSON configuration file, as
   * buildFromConfigurationFile does, and wait for it to start, as buildAsync
   * does.
   *
   * @param {string} configPath path to a JSON configuration file
   * @returns {Promise<Pipeline>} the constructed pipeline, once started
   * @throws {Error} what buildFromConfigurationFile and buildAsync throw
   */
  async buildFromConfigurationFileAsync (configPath) {
    return whenStarted(this, () => this.buildFromConfigurationFile(configPath));
  }

  /**
   * Resolve the suppressProcessExceptions setting for a configuration.
   * Looks for it under 'PipelineOptions.BuildParameters' (mirrors the
   * .NET/Java config layout for cross-language consistency), falling
   * back to a 'PipelineOptions.suppressProcessExceptions' key and then
   * to the value supplied to the builder constructor (default false).
   *
   * @param {object} config a JSON configuration object
   * @returns {boolean} whether processing exceptions should be suppressed
   */
  getSuppressProcessExceptions (config) {
    const options = config.PipelineOptions || {};

    if (options.BuildParameters &&
      typeof options.BuildParameters.suppressProcessExceptions !== 'undefined') {
      return options.BuildParameters.suppressProcessExceptions;
    }

    if (typeof options.suppressProcessExceptions !== 'undefined') {
      return options.suppressProcessExceptions;
    }

    return this.suppressProcessExceptions;
  }

  /**
   * Add required elements to an existing FlowElement array. Each web
   * integration element is added only where the array has no element with
   * its key, compared ignoring case, so one the caller added is the one
   * used and building twice adds nothing more. A JSON Builder goes
   * immediately before a JavaScript Builder the caller added, which reads
   * what it writes. The usage sharing element is always last, so it shares
   * the Evidence every other element has added. One placed anywhere else,
   * or in a parallel group, is moved there with a warning.
   *
   * @param {FlowElement[]} flowElements array of elements to add to
   * @returns {FlowElement[]} resulting array with required elements
   */
  addRequiredElements (flowElements) {
    const keyOf = (element) => String(element.dataKey).toLowerCase();
    const present = new Set(flowElements.flat().map(keyOf));
    const absent = (element) => !present.has(keyOf(element));

    // A usage sharing element that ends the list stays last, after the
    // elements added here, and one this builder adds itself goes last.
    const last = [];
    if (flowElements.length > 0 &&
      isUsageSharing(flowElements[flowElements.length - 1])) {
      last.push(flowElements[flowElements.length - 1]);
      flowElements = flowElements.slice(0, -1);
    }
    if (this.usageSharingElement &&
      !last.includes(this.usageSharingElement) &&
      !flowElements.flat().includes(this.usageSharingElement)) {
      last.push(this.usageSharingElement);
    }

    const elements = this.getSequenceElements().filter(absent)
      .concat(flowElements);
    for (const element of this.getJavaScriptElements().filter(absent)) {
      const javascriptBuilder = elements.findIndex(
        (added) => keyOf(added) === 'javascriptbuilder');
      if (element.dataKey === 'jsonbundler' && javascriptBuilder !== -1) {
        elements.splice(javascriptBuilder, 0, element);
      } else {
        elements.push(element);
      }
    }
    const all = elements.concat(this.getHttpElements().filter(absent), last);
    return moveUsageSharingLast(all);
  }

  /**
   * Internal function used to first check if the Sequence element
   * should be added to the pipeline and add it if requested. It goes
   * before every other element so that the session id and sequence it
   * writes to the evidence are there for all of them.
   *
   * @returns {FlowElement[]} list holding the Sequence element, or
   * nothing
   */
  getSequenceElements () {
    if (this.addJavaScriptBuilder && this.addSequenceElement) {
      const SequenceElement = require('./sequenceElement');

      return [new SequenceElement()];
    }

    return [];
  }

  /**
   * Internal function used to first check if the
   * JSON Builder and JavaScript Builder elements should be added to
   * the pipeline and add them if requested.
   *
   * @returns {FlowElement[]} list of JavaScript related
   * FlowElements
   */
  getJavaScriptElements () {
    const flowElements = [];

    if (this.addJavaScriptBuilder) {
      // Add JavaScript elements

      const JavascriptBuilder = require('./javascriptbuilder');
      const JsonBundler = require('./jsonbundler');

      if (this.addJsonBuilderElement) {
        flowElements.push(new JsonBundler());
      }

      if (this.addJavaScriptBuilderElement) {
        if (this.javascriptBuilderSettings) {
          flowElements.push(
            new JavascriptBuilder(this.javascriptBuilderSettings)
          );
        } else {
          flowElements.push(new JavascriptBuilder({}));
        }
      }
    }

    return flowElements;
  }

  /**
   * Internal function used to first check if the
   * HTTP elements should be added to the pipeline
   * and add them if requested.
   *
   * @returns {FlowElement[]} list of HTTP related
   * FlowElements
   */
  getHttpElements () {
    const flowElements = [];

    if (this.useSetHeaderProperties && this.addSetHeadersElement) {
      // Add HTTP elements

      const SetHeadersElement = require('./setHeadersElement');

      flowElements.push(new SetHeadersElement());
    }

    return flowElements;
  }

  /**
   * Add a single flowElement to be executed in series
   *
   * @param {FlowElement} flowElement flowElement to add to the
   * Pipeline
   * @returns {PipelineBuilder} Pipeline builder for easy chaining
   */
  add (flowElement) {
    this.flowElements.push(flowElement);

    return this;
  }

  /**
   * Add an array of flowElements to be executed in parallel
   *
   * @param {FlowElement[]} flowElements array of FlowElements
   * to add to the Pipeline (to be exeuted in parallel)
   * @returns {PipelineBuilder} Pipeline builder for easy chaining
   */
  addParallel (flowElements) {
    this.flowElements.push(flowElements);

    return this;
  }

  /**
   * Build the pipeline from the flowElements that have been added. It is
   * returned before its Flow Elements have finished starting, so a failure
   * to start is only logged. Use buildAsync to get it as an error.
   *
   * @returns {Pipeline} The constructed Pipeline
   */
  build () {
    this.flowElements = this.addRequiredElements(this.flowElements);
    return new Pipeline(
      this.flowElements,
      this.suppressProcessExceptions,
      this.dataFileUpdateService,
      startUpTasksOf.get(this));
  }

  /**
   * Build the pipeline as build does, and wait for its Flow Elements to
   * start. The build fails where the cloud service refuses the Cloud Request
   * Engine's discovery, for example for a Resource Key it does not know, and
   * where the update of a data file on start-up fails. A cloud service that
   * cannot be reached does not fail it, because the first request tries
   * again.
   *
   * @returns {Promise<Pipeline>} the constructed Pipeline, once started
   * @throws {Error} the error of the first Flow Element that failed to start,
   * which is not logged, and any error build throws
   */
  async buildAsync () {
    return whenStarted(this, () => this.build());
  }
}

module.exports = PipelineBuilder;
