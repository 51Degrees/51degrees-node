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

const util = require('util');
const errorMessages = require('./errorMessages');

/**
 * @typedef {import('./flowElement')} FlowElement
 * @typedef {import('./flowData')} FlowData
 */

// Held by Element Data with no lazy property. A field must never read as
// undefined, because the proxy takes a missing field for a property name.
const noLazyProperties = Object.freeze({});

// Held by Element Data in which no flow element has set a value. The one
// instance is shared by all such data and stays empty, because the first value
// set gives the data a Map of its own. Freezing does not stop a Map being
// written to, so nothing may write to this one.
const noOverrides = Object.freeze(new Map());

// The result of looking for an override where there is none, shared so a read
// of data with no overrides allocates nothing and compares no names.
const NO_OVERRIDE = Object.freeze({ found: false, value: undefined });

// The lazy properties of the data, by name in lower case, or undefined.
const lazyProperties = (data) =>
  data._lazy === noLazyProperties ? undefined : data._lazy;

// The lazy property under a key, in any letter case, or undefined.
const lazyEntry = (data, key) => {
  const lazies = lazyProperties(data);
  return lazies === undefined || typeof key !== 'string'
    ? undefined
    : lazies.get(key.toLowerCase());
};

// The value of a lazy property whose task has finished, or the task's
// error. A JavaScript read cannot wait, so a read before the task has
// finished is an error that names getAsync.
const readLazy = (data, key, lazy) => {
  if (lazy.state === 'fulfilled') {
    return lazy.value;
  }
  if (lazy.state === 'rejected') {
    throw lazy.error;
  }
  throw new Error(util.format(errorMessages.lazyPending, key,
    data.flowElement.dataKey, key));
};

/**
 * Throws if the flow elements that write the data have finished.
 *
 * @param {object} data the element data, not its proxy
 * @param {string|symbol} key the name being written
 * @throws {Error} once they have finished
 */
function refuseFinished (data, key) {
  if (data._writes.finished) {
    throw new Error(util.format(errorMessages.elementDataFinished,
      String(key), data.flowElement.dataKey));
  }
}

// The read only view of each contents object, made the first time the
// contents are reached through the data once it has finished.
const finishedViews = new WeakMap();

/**
 * A view of the object a dictionary keeps its values in, through which
 * setting or deleting a value throws, as a write to the data itself does
 * once it has finished. It is made only when the contents are reached
 * after that, so reading a value never goes through it.
 *
 * @param {object} data the element data, not its proxy
 * @param {object} contents the values
 * @returns {object} the view
 */
function finishedView (data, contents) {
  let view = finishedViews.get(contents);
  if (view === undefined) {
    view = new Proxy(contents, {
      set: (values, key, value) => {
        refuseFinished(data, key);
        values[key] = value;
        return true;
      },
      deleteProperty: (values, key) => {
        refuseFinished(data, key);
        delete values[key];
        return true;
      }
    });
    finishedViews.set(contents, view);
  }
  return view;
}

// Read through a handle, gives the Element Data behind it. Throws once the
// handle's lease has ended, as every other read does.
const storage = Symbol('elementDataStorage');

/**
 * Throws once the lease a handle was given has ended, which happens when
 * the Flow Data that held the data is disposed and the data goes back to
 * its pool. The pool may give the same data to another request, so a
 * handle kept after that must not read or write it.
 *
 * @param {object} data the element data, not its proxy
 * @param {Handle} handle the handle being used
 * @param {string|symbol} key the name being used
 * @throws {Error} once the lease has ended
 */
function refuseDisposed (data, handle, key) {
  if (data._lease !== handle.lease) {
    throw new Error(util.format(errorMessages.elementDataDisposed,
      String(key), data.flowElement.dataKey));
  }
}

/**
 * The proxy handler behind each reference to element data. A caller is
 * given a new one each time the data is taken from a pool, holding the
 * lease the data had then. Every trap checks the lease first, so a
 * reference kept after its Flow Data is disposed throws rather than reads
 * the values of the request the pool gave the data to next. JavaScript
 * runs the check and the read in one step that no other code can come
 * between, so a reused value is never returned.
 */
class Handle {
  /**
   * Makes a handle for a reference given out now.
   *
   * @param {number} lease the lease of the data when the handle is made
   */
  constructor (lease) {
    this.lease = lease;
  }

  get (data, key) {
    refuseDisposed(data, this, key);
    if (key === storage) {
      return data;
    }
    // A dictionary reads its own values with no view in between.
    if (key === '_contents') {
      return data._contents;
    }
    // This proxy can end up getting called by anything that tries
    // to access methods & properties on the object.
    // This can include things like the inspector if you do something like
    // console.log(flowData.location)
    // In future, this mechanism will be superseded by a less problematic
    // approach. For now, we work around this by only passing string keys
    // to the data getters.
    if (typeof (key) === 'string' || key === Symbol.iterator) {
      try {
        return data[key] || data.get(key);
      } catch (e) {
        // If the key was 'inspect' and an error was thrown then we
        // can ignore it. Otherwise, throw the error back up the stack.
        if (key !== 'inspect') {
          throw (e);
        }
      }
    }
  }

  // Element data is written only by the flow elements that write it,
  // while they process, so a write once they have finished throws. A
  // write into a dictionary's contents is checked by the view the
  // contents give once the data has finished.
  set (data, key, value) {
    refuseDisposed(data, this, key);
    if (!(typeof key === 'string' && key.startsWith('_'))) {
      refuseFinished(data, key);
    }
    data[key] = value;
    return true;
  }

  // The traps below only check the lease, so names, descriptors and
  // definitions are not reached through a handle kept after dispose.
  has (data, key) {
    refuseDisposed(data, this, key);
    return key in data;
  }

  ownKeys (data) {
    refuseDisposed(data, this, 'keys');
    return Reflect.ownKeys(data);
  }

  getOwnPropertyDescriptor (data, key) {
    refuseDisposed(data, this, key);
    return Reflect.getOwnPropertyDescriptor(data, key);
  }

  defineProperty (data, key, descriptor) {
    refuseDisposed(data, this, key);
    return Reflect.defineProperty(data, key, descriptor);
  }

  deleteProperty (data, key) {
    refuseDisposed(data, this, key);
    return Reflect.deleteProperty(data, key);
  }
}

/**
 * Stores information created by a flowElement based on flowData.
 * Stored in flowData. Element data is written only by the flow element that
 * provides it, or the flow elements that share it, and only while they
 * process. Once they have finished, a write through the element data, or
 * into the contents object a dictionary keeps its values in, throws.
 *
 * Element data may come from a pool, and go back to it when the flow data
 * that holds it is disposed. The pool may then give the same storage to
 * another request, behind a new reference. A reference kept after its flow
 * data is disposed throws on every read and write, so it never gives
 * another request's values. Read the values you need before dispose.
 */
class ElementData {
  /**
   * Constructor for elementData
   *
   * @param {object} options the options object
   * @param {FlowElement} options.flowElement the FlowElement this data
   * is part of
   * @throws {Error} 'flowElement dataKey not found', when the FlowElement
   * has no data key
   */
  constructor ({ flowElement }) {
    if (!flowElement.dataKey) {
      throw new Error('flowElement dataKey not found');
    }

    this.flowElement = flowElement;

    // Whether the flow elements that write the data have finished
    // processing, when a write through the data throws. An object, as the
    // proxy takes a field that reads as false for a property name. Names
    // starting with an underscore hold the data's own state and are not
    // writes.
    this._writes = { finished: false };

    // The pool the data came from, if any, and whether it is shared with
    // other requests, as data a cache holds is, so it never goes back.
    this._pooling = { pool: null, shared: false };

    // Counts the times the data has gone back to a pool. A reference holds
    // the count it was given with, and stops working once they differ.
    this._lease = 0;

    // Returns a proxy so that we can use flowData.flowElementDataKey
    // As a shortcut to flowData.get("flowElementDataKey")
    return ElementData.open(this);
  }

  /**
   * A new reference to element data, for the request it is given to now.
   * A reference made earlier stops working once the data's lease ends.
   *
   * @param {ElementData} data the element data, not a reference to it
   * @returns {ElementData} the reference
   */
  static open (data) {
    return new Proxy(data, new Handle(data._lease));
  }

  /**
   * The element data behind a reference, ending the reference's lease so
   * that it, and every other reference to the data, throws when used. A
   * pool calls this as it takes the data back.
   *
   * @param {ElementData} reference a reference to element data
   * @returns {ElementData} the element data
   * @throws {Error} if the lease has already ended
   */
  static close (reference) {
    const data = reference[storage];
    data._lease += 1;
    return data;
  }

  /**
   * Shows the values to util.inspect and console.log, which read the data
   * behind a proxy without its traps. Reached through the proxy, so a
   * reference kept after dispose throws here too.
   *
   * @param {number} depth how deep to show nested objects
   * @param {object} options the options util.inspect was given
   * @param {Function} inspect util.inspect
   * @returns {string} the data as util.inspect shows it
   */
  [util.inspect.custom] (depth, options, inspect) {
    const data = this[storage];
    return data.constructor.name + ' ' + inspect({ ...data }, options);
  }

  /**
   * The object a dictionary keeps its values in. Once the flow elements
   * that write the data have finished, it is a view through which a write
   * throws.
   *
   * @returns {object|undefined} the values
   */
  get contents () {
    const contents = this._contents;
    if (!this._writes.finished || contents === null ||
      typeof contents !== 'object') {
      return contents;
    }
    return finishedView(this, contents);
  }

  /**
   * Sets the object a dictionary keeps its values in.
   *
   * @param {object} contents the values
   */
  set contents (contents) {
    this._contents = contents;
  }

  /**
   * Returns the data to the state of a new instance, with no values and
   * open for writing, before a pool gives it to another request. Classes
   * inheriting from elementData that hold values override this and call
   * it.
   */
  reset () {
    this._writes.finished = false;
    // A lazy property of the last request is dropped. A task of it that
    // has not finished keeps its own record, so it writes nothing here.
    this._lazy = noLazyProperties;
    // A value another flow element set in the data is dropped too.
    this._overrides = noOverrides;
  }

  /**
   * Sets a named property of the data, for a flow element that shares it, so
   * that a later read of the property gives this value in place of the one
   * the data would otherwise give. A flow element that provides the data, or
   * shares it by naming it in sharedDataKeys, sets a value this way through
   * FlowData.setValue while it processes. The names are compared ignoring
   * case, as property names are. Classes that cannot hold a value set this
   * way override this and return false.
   *
   * @param {string} name the property name
   * @param {*} value the value to give the property
   * @returns {boolean} true once the value is set
   * @throws {Error} once the flow elements that write the data have finished
   */
  setValue (name, value) {
    refuseFinished(this, name);
    let overrides = this._overrides;
    if (overrides === noOverrides) {
      overrides = new Map();
      this._overrides = overrides;
    }
    overrides.set(name.toLowerCase(), value);
    return true;
  }

  /**
   * The value a sharing flow element has set for the key through setValue, if
   * there is one, with the names compared ignoring case. Classes that override
   * get, such as AspectData, call this first so a shared value is read in place
   * of their own. Where no value has been set this returns a shared result and
   * allocates nothing, so a read of data with no overrides is unchanged.
   *
   * @param {string} key the property key
   * @returns {{found: boolean, value: *}} whether a value is set, and the value
   */
  overrideEntry (key) {
    const overrides = this._overrides;
    if (overrides !== noOverrides && typeof key === 'string') {
      const lower = key.toLowerCase();
      if (overrides.has(lower)) {
        return { found: true, value: overrides.get(lower) };
      }
    }
    return NO_OVERRIDE;
  }

  /**
   * Internal get method for elementData to retrieve an element from it
   * called via the elementData's get method
   * This method is overriden by classes inheriting from elementData
   *
   * @param {string} key the key to retrieve a property value for
   */
  getInternal (key) {

  }

  /**
   * Looks for a key again ignoring its letter case, after getInternal found
   * nothing for the key as given, because property names are compared
   * ignoring case. Classes inheriting from elementData override this, and
   * this one finds nothing.
   *
   * @param {string} key the key to retrieve a property value for
   * @returns {*} the value, or undefined if there is none
   */
  getInternalIgnoringCase (key) {
    return undefined;
  }

  /**
   * A wrapper that performs actions before passing on processing
   * (or skipping) the getInternal method. A key that finds nothing as given
   * is looked for again ignoring its letter case, so a read that found its
   * value before costs no more.
   *
   * @param {string} key the key to retrieve a property value for
   * @returns {FlowData} value
   * @throws {Error} a message naming the property and the element, when
   * the data has no value for the key in any case
   */
  get (key) {
    // A value a flow element that shares this data has set, such as
    // IsCrawler from the agent signature element, is read in place of the
    // value this data would otherwise give.
    const override = this.overrideEntry(key);
    if (override.found) {
      return override.value;
    }
    const lazy = lazyEntry(this, key);
    if (lazy !== undefined) {
      return readLazy(this, key, lazy);
    }
    let value = this.getInternal(key);
    if (typeof value === 'undefined') {
      value = this.getInternalIgnoringCase(key);
      if (typeof value === 'undefined') {
        throw new Error(util.format(errorMessages.genericMissingProperties, key) +
          (typeof this.flowElement === 'undefined'
            ? ''
            : ' in data for element "' +
            this.flowElement.dataKey) + '".' +
          util.format(errorMessages.noReasonUnknown));
      }
    }
    return value;
  }

  /**
   * Adds a lazy property, whose value is the result of a task the Flow
   * Element starts while it processes, such as a call to another resource.
   * The task never reads the Flow Data. Readers wait for it with getAsync,
   * and the Pipeline waits for every task before processing finishes, so a
   * read once processing has finished has the value or the task's error.
   *
   * @param {string} key the property name
   * @param {Promise} task the work that gives the value
   * @throws {Error} once the flow elements that write the data have finished
   */
  addLazyProperty (key, task) {
    refuseFinished(this, key);
    let lazies = lazyProperties(this);
    if (lazies === undefined) {
      lazies = new Map();
      this._lazy = lazies;
    }
    const lazy = { state: 'pending', recorded: false };
    lazy.settled = Promise.resolve(task).then((value) => {
      lazy.state = 'fulfilled';
      lazy.value = value;
    }, (error) => {
      lazy.state = 'rejected';
      lazy.error = error;
    });
    lazies.set(key.toLowerCase(), lazy);
  }

  /**
   * Whether the property is lazy, in any letter case.
   *
   * @param {string} key the property name
   * @returns {boolean} true if addLazyProperty added it
   */
  isLazyProperty (key) {
    return lazyEntry(this, key) !== undefined;
  }

  /**
   * Waits for the property's lazy task, where it has one, then gets the
   * value as get does. Every reader of a lazy property waits for the same
   * task, which runs once.
   *
   * @param {string} key the property name
   * @returns {Promise<*>} the value, or the task's error
   */
  getAsync (key) {
    const lazy = lazyEntry(this, key);
    const wait = lazy === undefined ? Promise.resolve() : lazy.settled;
    return wait.then(() => this.get(key));
  }

  /**
   * Waits for the tasks of every lazy property.
   *
   * @returns {Promise<boolean>} true once every task has given its value,
   * false once every task has finished and one or more failed
   */
  lazySettled () {
    const map = lazyProperties(this);
    if (map === undefined) {
      return Promise.resolve(true);
    }
    const lazies = [...map.values()];
    return Promise.all(lazies.map((lazy) => lazy.settled))
      .then(() => lazies.every((lazy) => lazy.state === 'fulfilled'));
  }

  /**
   * Whether the data has a lazy property, whether or not its task has
   * finished.
   *
   * @returns {boolean} true once addLazyProperty has added a property
   */
  hasLazyProperties () {
    return lazyProperties(this) !== undefined;
  }

  /**
   * Whether a lazy property's task has not yet finished.
   *
   * @returns {boolean} true while a task is running
   */
  hasPendingLazyProperties () {
    const lazies = lazyProperties(this);
    return lazies !== undefined &&
      [...lazies.values()].some((lazy) => lazy.state === 'pending');
  }

  /**
   * Records the failure of each lazy property's task in the Flow Data's
   * errors, as an error of the Flow Element that provides this data, once
   * however many readers meet it. A reader that meets a failure while the
   * Flow Data is processed calls this, and the Pipeline calls it before
   * processing finishes.
   *
   * @param {FlowData} flowData the Flow Data being processed
   */
  recordLazyFailures (flowData) {
    const lazies = lazyProperties(this);
    if (lazies === undefined) {
      return;
    }
    for (const lazy of lazies.values()) {
      if (lazy.state === 'rejected' && lazy.recorded === false) {
        lazy.recorded = true;
        flowData.setError(lazy.error, this.flowElement);
      }
    }
  }

  /**
   * Return string value of property
   *
   * @param {string} key the key to retreive a property value for
   * @returns {string} value
   */
  getAsString (key) {
    const result = this.get(key);

    if (typeof result !== 'undefined') {
      return result.toString();
    }
  }

  /**
   * Return float value of property
   *
   * @param {string} key the key to retreive a property value for
   * @returns {number} float value
   */
  getAsFloat (key) {
    const result = this.get(key);

    if (typeof result !== 'undefined') {
      return parseFloat(result);
    }
  }

  /**
   * Return int value of property
   *
   * @param {string} key the key to retreive a property value for
   * @returns {number} int value
   */
  getAsInteger (key) {
    const result = this.get(key);

    if (typeof result !== 'undefined') {
      return parseInt(result);
    }
  }
}

// Every Element Data starts with no lazy property, so the default is kept
// once here rather than on each.
ElementData.prototype._lazy = noLazyProperties;

// Every Element Data starts with no value set by another element.
ElementData.prototype._overrides = noOverrides;

module.exports = ElementData;
