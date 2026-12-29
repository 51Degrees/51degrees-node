/* *********************************************************************
 * This Original Work is copyright of 51 Degrees Mobile Experts Limited.
 * Copyright 2026 51 Degrees Mobile Experts Limited, Davidson House,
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

const BasicListEvidenceKeyFilter = require('./basicListEvidenceKeyFilter');
const ElementDataPool = require('./elementDataPool');

/**
 * @typedef {import('./elementData')} ElementData
 * @typedef {import('./flowData')} FlowData
 * @typedef {import('./pipeline')} Pipeline
 * @typedef {import('./evidenceKeyFilter')} EvidenceKeyFilter
 */

/**
 * A FlowElement is placed inside a pipeline
 * It receives Evidence via a FlowData object
 * It uses this to optionally create ElementData on the Flowdata
 * It has a unique dataKey which is used to extract data from the FlowData
 * Any errors in processing are caught in the FlowData's errors object
 **/
class FlowElement {
  /**
   * Constructor for flowElement class
   *
   * @param {object} options options for the FlowElement
   * @param {string} options.dataKey the dataKey the flowElement's
   * elementData will be stored under
   * @param {Function} options.processInternal callback to act on flowData
   * @param {object} options.properties list of properties including metadata
   * @param {EvidenceKeyFilter} options.evidenceKeyFilter the evidence the
   * element accepts, being the keys that can change its results. An element
   * that gives none accepts no evidence, so it never widens what the
   * Pipeline keeps
   * @param {EvidenceKeyFilter} [options.keptEvidenceKeyFilter] the evidence
   * the element reads without it changing its results, which the flow data
   * keeps but which is not accepted evidence
   * @param {string[]} [options.sharedDataKeys] the data keys of other
   * elements' data this element shares, so it may set named properties in
   * that data while it processes, through FlowData.setValue
   */
  constructor ({
    processInternal,
    dataKey,
    properties = {},
    evidenceKeyFilter,
    keptEvidenceKeyFilter,
    sharedDataKeys = []
  } = {}) {
    this.dataKey = dataKey;

    if (processInternal) {
      this.processInternal = processInternal;
    }

    this.properties = properties;

    // The data keys of other elements' data this element shares, so it may
    // set named properties in that data while it processes, through
    // FlowData.setValue. The default shares nothing. A Flow Element whose
    // specification says it writes named Properties of another's Element
    // Data lists those data keys here, and writes only those Properties.
    this.sharedDataKeys = sharedDataKeys;

    // The evidence the element accepts, being the evidence that can change
    // its results. Caching, the ETag and the Vary header are built from it.
    if (evidenceKeyFilter) {
      this.evidenceKeyFilter = evidenceKeyFilter;
    } else {
      this.evidenceKeyFilter = new BasicListEvidenceKeyFilter([]);
    }

    /**
     * Evidence the flow data keeps for the element, though it is not
     * accepted, such as the evidence the usage sharing element shares.
     *
     * @type {EvidenceKeyFilter|undefined}
     */
    this.keptEvidenceKeyFilter = keptEvidenceKeyFilter;

    /**
     * @type {Function[]}
     */
    this.registrationCallbacks = [];

    // List of pipelines the flowElement has been added to
    /**
     * @type {Pipeline[]}
     */
    this.pipelines = [];
  }

  /**
   * Internal function to be called when a FlowElement is added
   * to pipeline, runs through any registrationCallbacks on the FlowElement
   *
   * @param {Pipeline} pipeline the Pipeline the FlowElement is registered with
   * @param {FlowElement} flowElement The FlowElement the
   * registration callback is called on
   */
  onRegistration (pipeline, flowElement) {
    this.registrationCallbacks.forEach(function (registrationCallback) {
      registrationCallback(pipeline, flowElement);
    });
  }

  /**
   * Function called to check if a FlowElement is ready
   * Used when there are asynchronous initialisation steps
   *
   * @returns {Promise} returns Promise
   * */
  ready () {
    return Promise.resolve(this);
  }

  /**
   * Internal process function for a particular flowElement called
   * (via the flowElement.process() method) when flowData generated
   * by a pipleline is processsed. Overriden by instances of this base class
   *
   * @param {FlowData} flowData FlowData being processed
   * @returns {*} result of processing
   */
  processInternal (flowData) {
    return true;
  }

  /**
   * Element data for this flow element from its pool, with no values and
   * open for writing, or a new instance from create when the pool has none.
   * The instance goes back to the pool when the flow data that holds it is
   * disposed, unless a cache holds it. A reference kept after that throws
   * when read.
   *
   * @param {function(): ElementData} create makes a new instance
   * @returns {ElementData} the instance
   */
  pooledElementData (create) {
    if (this.elementDataPool === undefined) {
      /**
       * The pool of this flow element's element data, made on first use.
       *
       * @type {ElementDataPool|undefined}
       */
      this.elementDataPool = new ElementDataPool();
    }
    return this.elementDataPool.take(create);
  }

  /**
   * To allow actions to take place before and after a
   * FlowElement's processInternal function runs, a process
   * wrapper is run first
   *
   * @param {FlowData} flowData FlowData being processed
   * @returns {Promise} FlowData after processing
   */
  process (flowData) {
    return Promise.resolve(this.processInternal(flowData));
  }

  /**
   * Call this function to update the properties meta database
   * in all the pipelines this flowElement has been added to
   *
   * @returns {Promise} notification of complete updates
   */
  updateProperties () {
    const flowElement = this;

    const updates = [];

    this.pipelines.forEach(function (pipeline) {
      updates.push(pipeline.updatePropertyDataBaseForElement(flowElement));
    });

    return Promise.all(updates);
  }

  /**
   * Get a flowElement's properties. By default returns a
   * promise wrapped version of the object's properties list
   * Can return standard value or promise
   *
   * @returns {object} dictionary of properties
   */
  getProperties () {
    return this.properties;
  }

  /**
   * The text of a log entry about an error of any element of the Pipeline. An
   * element can change the text here.
   *
   * @param {string} text the text of the error
   * @param {FlowData} flowData the FlowData the error is recorded on
   * @param {*} error the error
   * @param {FlowElement} [failed] the element the error is recorded for
   * @returns {string} the text to log
   */
  errorLogText (text, flowData, error, failed) {
    return text;
  }

  /**
   * Why this element has no Element Data in a Flow Data, for the error a
   * read of it gives. An element that knows the reason says it here.
   *
   * @param {FlowData} flowData the FlowData that was read
   * @returns {string | undefined} a sentence with the reason, or undefined
   * where the element has none to give
   */
  missingDataReason (flowData) {
    return undefined;
  }

  /**
   * Internal log
   *
   * @param {string} type log type
   * @param {*} message message to log
   */
  _log (type, message) {
    if (this.pipelines) {
      this.pipelines.forEach(pipeline => {
        pipeline.log(type, message);
      });
    }
  }
}

module.exports = FlowElement;
