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

// Runs a rendered client script against a minimal stand in for a browser
// and returns every request the script sends back to the server. The reply
// to each request is a payload with no JavaScript Property in it, which
// lets the script complete after one round.

const vm = require('vm');

/**
 * Session storage, limited to the members the script reads.
 *
 * @returns {object} the storage
 */
function makeStorage () {
  const data = {};
  const methods = {
    getItem: (k) => Object.prototype.hasOwnProperty.call(data, String(k))
      ? data[String(k)]
      : null,
    setItem: (k, v) => { data[String(k)] = String(v); },
    removeItem: (k) => { delete data[String(k)]; },
    key: (i) => Object.keys(data)[i] === undefined
      ? null
      : Object.keys(data)[i],
    clear: () => Object.keys(data).forEach((k) => delete data[k])
  };
  return new Proxy(data, {
    get (t, p) {
      if (p === 'length') {
        return Object.keys(data).length;
      }
      if (Object.prototype.hasOwnProperty.call(methods, p)) {
        return methods[p];
      }
      return typeof p === 'string' ? data[p] : undefined;
    },
    set (t, p, v) {
      data[String(p)] = String(v);
      return true;
    }
  });
}

/**
 * Runs script, then waits for its complete handler or for half a second.
 * Gives what the script did.
 *
 * @param {string} script the rendered client script
 * @param {string} objectName the name of the object the script makes
 * @returns {Promise<object>} the error it threw, whether it completed, and
 * the url and form body of each request it sent
 */
function runClientScript (script, objectName = 'fod') {
  const jar = {};
  const documentStub = {};
  Object.defineProperty(documentStub, 'cookie', {
    get: () => Object.keys(jar).map((k) => k + '=' + jar[k]).join('; '),
    set: (v) => {
      const pair = String(v).split(';')[0];
      const at = pair.indexOf('=');
      if (at > 0) {
        jar[pair.substring(0, at).trim()] = pair.substring(at + 1);
      }
    }
  });
  const requests = [];
  const answer = '{"javascriptProperties":[]}';
  /**
   * XMLHttpRequest, limited to the members the script uses.
   */
  function XMLHttpRequestStub () {
    this.withCredentials = false;
    this.status = 0;
    this.responseText = '';
  }
  XMLHttpRequestStub.prototype.open = function (method, url) {
    this.url = url;
  };
  XMLHttpRequestStub.prototype.setRequestHeader = function () {};
  XMLHttpRequestStub.prototype.send = function (body) {
    requests.push({ url: this.url, body: body === undefined ? null : body });
    setTimeout(() => {
      this.status = 200;
      this.responseText = answer;
      if (typeof this.onload === 'function') {
        this.onload();
      }
    }, 0);
  };
  const fetchStub = (url, init) => {
    requests.push({
      url,
      body: init && init.body !== undefined ? init.body : null
    });
    return Promise.resolve({
      ok: true,
      status: 200,
      text: () => Promise.resolve(answer),
      json: () => Promise.resolve(JSON.parse(answer))
    });
  };
  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    document: documentStub,
    sessionStorage: makeStorage(),
    localStorage: makeStorage(),
    navigator: { userAgent: 'node' },
    location: { href: 'https://publisher.example/', protocol: 'https:' },
    XMLHttpRequest: XMLHttpRequestStub,
    fetch: fetchStub,
    Promise,
    setTimeout,
    clearTimeout,
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const context = vm.createContext(sandbox);
  vm.runInContext('var window = this;', context);
  return new Promise((resolve) => {
    let error = null;
    let completed = false;
    const done = setTimeout(() =>
      resolve({ error, completed, requests }), 500);
    try {
      vm.runInContext(script, context, { filename: 'rendered.js' });
      vm.runInContext(objectName, context).complete(() => {
        completed = true;
        clearTimeout(done);
        setTimeout(() => resolve({ error, completed, requests }), 0);
      });
    } catch (err) {
      error = String(err && err.message);
    }
  });
}

module.exports = runClientScript;
