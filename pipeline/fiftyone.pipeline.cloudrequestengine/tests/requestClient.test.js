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

const path = require('path');
const dns = require('dns');
const http = require('http');
const RequestClient = require('../requestClient');
const RequestClientError = require('../requestClientError');
const { default: each } = require('jest-each');

// CloudEngine does not use relative path to import module so update the module
// lookups path here via setting of NODE_PATH environment variable.
const parentDir = path.resolve(__dirname, '../..');
process.env.NODE_PATH = parentDir + path.delimiter + process.env.NODE_PATH;
require('module').Module._initPaths();

const noCheck = function () {};

let server;

afterEach(() => {
  if (server) {
    server.close();
    server = undefined;
  }
});

beforeEach(() => {
  if (!server) server = http.createServer();
});

/**
 * Starts the server on a port the system says is free.
 *
 * @returns {Promise<string>} the address to send requests to
 */
const listen = async function () {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, resolve);
  });
  return `http://localhost:${server.address().port}`;
};

/**
 * Checks a request and its response. The response is always sent, so that a
 * check that fails ends the test it belongs to.
 *
 * @param {Function} send sends a request to an address
 * @param {Function} writeResponse writes the server's response
 * @param {Function} checkRequest checks the request the server gets
 * @param {Function} checkResponse checks the response the client gets
 * @param {Function} done called at the end, with the error if a check fails
 */
const requestTest = function (send, writeResponse, checkRequest, checkResponse, done) {
  let requestChecked;
  server.addListener('request', (req, res) => {
    requestChecked = new Promise(resolve => resolve(checkRequest(req)));
    requestChecked.catch(noCheck);
    writeResponse(res);
  });
  listen()
    .then(url => checkResponse(send(url)))
    .then(() => requestChecked)
    .then(() => done(), done);
};

const getTest = function (origin, ...checks) {
  requestTest(url => new RequestClient().get(url, origin), ...checks);
};

const postTest = function (data, origin, ...checks) {
  requestTest(url => new RequestClient().post(url, data, origin), ...checks);
};

test('get - success', done => {
  const expectedResponse = 'here is the expected response.';
  getTest(
    undefined,
    res => {
      res.writeHead(200);
      res.end(expectedResponse);
    },
    noCheck,
    res => {
      return expect(res).resolves.toBe(expectedResponse);
    },
    done);
});

test('get - origin', done => {
  const origin = 'some origin';
  const expectedResponse = 'here is the expected response.';
  getTest(
    origin,
    res => {
      res.writeHead(200);
      res.end(expectedResponse);
    },
    req => {
      expect(req.headers.origin).toBe(origin);
    },
    res => {
      return expect(res).resolves.toBe(expectedResponse);
    },
    done);
});

each([[400], [404], [429], [500]])
  .test('get - failure %d', (status, done) => {
    const expectedResponse = 'here is the expected response.';
    getTest(
      undefined,
      res => {
        res.writeHead(status);
        res.end(expectedResponse);
      },
      noCheck,
      res => {
        return expect(res).rejects.toMatchObject({ content: expectedResponse, statusCode: status });
      },
      done);
  });

test('post - success', done => {
  const expectedResponse = 'here is the expected response.';
  postTest(
    {},
    undefined,
    res => {
      res.writeHead(200);
      res.end(expectedResponse);
    },
    noCheck,
    res => {
      return expect(res).resolves.toBe(expectedResponse);
    },
    done);
});

each([[400], [404], [429], [500]])
  .test('post - failure %d', (status, done) => {
    const expectedResponse = 'here is the expected response.';
    postTest(
      {},
      undefined,
      res => {
        res.writeHead(status);
        res.end(expectedResponse);
      },
      noCheck,
      res => {
        return expect(res).rejects.toMatchObject({ content: expectedResponse, statusCode: status });
      },
      done);
  });

test('post - origin', done => {
  const origin = 'some origin';
  const expectedResponse = 'here is the expected response.';
  postTest(
    {},
    origin,
    res => {
      res.writeHead(200);
      res.end(expectedResponse);
    },
    req => {
      expect(req.headers.origin).toBe(origin);
    },
    res => {
      return expect(res).resolves.toBe(expectedResponse);
    },
    done);
});

test('post - data', done => {
  const expectedResponse = 'here is the expected response.';
  const data = { one: 'some evidence', two: 'some more evidence' };
  const encodedData = 'one=some%20evidence&two=some%20more%20evidence';
  postTest(
    data,
    undefined,
    res => {
      res.writeHead(200);
      res.end(expectedResponse);
    },
    async req => {
      let recieved = '';
      for await (const chunk of req) {
        recieved += chunk;
      }
      expect(req.headers['content-type']).toBe('application/x-www-form-urlencoded');
      expect(req.headers['content-length']).toBe(encodedData.length.toString());
      expect(recieved).toBe(encodedData);
    },
    res => {
      return expect(res).resolves.toBe(expectedResponse);
    },
    done);
});

// The cloud service treats a request whose own User-Agent header names a
// browser as a browser page, and such a page gets no 51Did until it has run
// its snippets. The end user's User-Agent must therefore only travel as the
// user-agent parameter in the body and never as the HTTP User-Agent header.
each([
  ['post', (client, url, data) => client.post(url, data)],
  ['get', (client, url) => client.get(url)]
])
  .test('%s - end user User-Agent is not sent as the header', (name, send, done) => {
    const browserUserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
      'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 ' +
      'Safari/537.36';
    let header;
    server.addListener('request', (req, res) => {
      header = req.headers['user-agent'];
      res.writeHead(200);
      res.end('{}');
    });
    listen()
      .then(url => send(
        new RequestClient(),
        url,
        { 'user-agent': browserUserAgent }))
      .then(() => {
        expect(header === undefined || !header.includes('Mozilla'))
          .toBe(true);
      })
      .then(() => done(), done);
  });

/**
 * Sends a request with the client and gives back what it rejects with.
 *
 * @param {string} method get or post
 * @param {string} url the address to send the request to
 * @returns {Promise<*>} the value the request rejects with, or undefined
 * if it resolves
 */
const rejection = function (method, url) {
  const client = new RequestClient();
  const request = method === 'get'
    ? client.get(url)
    : client.post(url, {});
  return request.then(() => undefined, (reason) => reason);
};

// A caller reads the status, headers and content of a failed request from
// an Error, so it can handle it as it handles any other error.
each([['get'], ['post']])
  .test('%s - a failure status rejects with an Error', async (method) => {
    server.addListener('request', (req, res) => {
      res.writeHead(503, { 'x-reason': 'down' });
      res.end('service down');
    });
    const error = await rejection(method, await listen());
    expect(error).toBeInstanceOf(RequestClientError);
    expect(error).toBeInstanceOf(Error);
    expect(error.statusCode).toBe(503);
    expect(error.headers['x-reason']).toBe('down');
    expect(error.content).toBe('service down');
    expect(error.message).toBe('The request failed with status 503');
  });

// A request that gets no answer has no status or headers, and its content
// is the reason it failed.
each([['get'], ['post']])
  .test('%s - a request with no answer rejects with an Error', async (method) => {
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    server = undefined;
    const error = await rejection(method, `http://localhost:${port}`);
    expect(error).toBeInstanceOf(RequestClientError);
    expect(error.statusCode).toBeUndefined();
    expect(error.headers).toBeUndefined();
    expect(error.content).toContain('ECONNREFUSED');
    expect(error.message).toBe(error.content);
    expect(error.cause.code).toBe('ECONNREFUSED');
  });

// A host with an IPv6 and an IPv4 address is tried at both, and the error
// Node gives when both refuse has no message of its own. The content is
// still the reason, taken from the error for each address.
each([['get'], ['post']])
  .test('%s - a request refused at every address gives the reasons', async (method) => {
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    server = undefined;
    const addresses = [
      { address: '::1', family: 6 },
      { address: '127.0.0.1', family: 4 }
    ];
    const lookup = jest.spyOn(dns, 'lookup').mockImplementation(
      (hostname, options, callback) => {
        if (options.all) {
          callback(null, addresses);
        } else {
          callback(null, addresses[1].address, addresses[1].family);
        }
      });
    try {
      const error = await rejection(method, `http://two-addresses.test:${port}`);
      expect(error).toBeInstanceOf(RequestClientError);
      expect(error.content).toContain('ECONNREFUSED');
      expect(error.content).toContain('127.0.0.1');
      expect(error.message).toBe(error.content);
    } finally {
      lookup.mockRestore();
    }
  });
