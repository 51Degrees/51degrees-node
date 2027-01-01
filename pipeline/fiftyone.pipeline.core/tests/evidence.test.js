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
const path = require('path');

const setup = require(path.resolve(__dirname, 'coreTestSetup.js'));
const PipelineBuilder = require('../pipelineBuilder');

const syncPipeline = new PipelineBuilder()
  .add(setup.async)
  .add(setup.sync)
  .build();

const syncFlowData = syncPipeline.createFlowData();

syncFlowData.evidence.add('header.user_agent', 'test');
syncFlowData.evidence.add('header.other', 'no');
syncFlowData.evidence.addObject({ test: 'testing' });

/**
 * Check that a value that has been added to the evidence
 * collection can be retrieved.
 */
test('evidence add', () => {
  expect(syncFlowData.evidence.get('header.user_agent')).toBe('test');
});

/**
 * Check that a value that has been added to the evidence
 * collection using the 'addObject' function can be retrieved.
 */
test('evidence addObject', () => {
  expect(syncFlowData.evidence.get('test')).toBe('testing');
});

/**
 * Check that a value that the evidenceKeyFilter works
 * as expected.
 * In this case, the element only wants header.user_agent
 * so this is the only key that is returned, even though
 * other evidence values are present.
 */
test('evidenceKeyFilter', () => {
  const allEvidence = syncFlowData.evidence.getAll();

  expect(Object.keys(
    setup.sync.evidenceKeyFilter.filterEvidence(allEvidence))[0]
  )
    .toBe('header.user_agent');
});

/**
 * Check that evidence addFromRequest
 * can correctly handle Incoming Request object */

test('evidence addFromRequest partial url', () => {
  const { EventEmitter } = require('events');

  // Mock request object
  const mockRequest = new EventEmitter();
  mockRequest.method = 'POST'; // Example HTTP method
  mockRequest.url = '/?some-value=some'; // Example request URL
  mockRequest.httpVersion = '1.1'; // Example HTTP version
  mockRequest.hostname = 'test.url';
  mockRequest.headers = {
    'Content-Type': 'application/json',
    'Content-Length': 18
  }; // Example request headers

  // Simulating request body data
  const mockBodyData = JSON.stringify({ evidence: 'sample' });
  mockRequest.emit('data', mockBodyData);
  mockRequest.emit('end');

  // Simulating connection object
  mockRequest.connection = {
    remoteAddress: '127.0.0.1',
    localAddress: '127.0.0.1'
  };

  expect(() => syncFlowData.evidence.addFromRequest(mockRequest)).not.toThrow();
  expect(syncFlowData.evidence.get('query.some-value')).toBe('some');
});

test('evidence addFromRequest full url', () => {
  const { EventEmitter } = require('events');

  // Mock request object
  const mockRequest = new EventEmitter();
  mockRequest.method = 'POST'; // Example HTTP method
  mockRequest.url = 'http://test.com/path?some-value=some'; // Example request URL
  mockRequest.httpVersion = '1.1'; // Example HTTP version
  mockRequest.hostname = 'test.url';
  mockRequest.headers = {
    'Content-Type': 'application/json',
    'Content-Length': 18
  }; // Example request headers

  // Simulating request body data
  const mockBodyData = JSON.stringify({ evidence: 'sample' });
  mockRequest.emit('data', mockBodyData);
  mockRequest.emit('end');

  // Simulating connection object
  mockRequest.connection = {
    remoteAddress: '127.0.0.1',
    localAddress: '127.0.0.1'
  };

  expect(() => syncFlowData.evidence.addFromRequest(mockRequest)).not.toThrow();
  expect(syncFlowData.evidence.get('query.some-value')).toBe('some');
});

// The client script sends its request as a POST with the values in a form
// body, being the page's parameters, the results of its snippets, the
// session id and the sequence. The .NET web integration adds form values as
// query evidence after the query string, so the Node one must as well, or
// none of those values reach the pipeline.
const { Readable } = require('stream');

// A pipeline whose elements keep query evidence. evidence.get reads only
// the Evidence that an element accepts, so an element here accepts every
// key.
const FlowElement = require('../flowElement');
const EvidenceKeyFilter = require('../evidenceKeyFilter');
const formPipeline = new PipelineBuilder().add(new FlowElement({
  dataKey: 'acceptseverykey',
  evidenceKeyFilter: new EvidenceKeyFilter(),
  processInternal: () => {}
})).build();

// A request as Node's http module gives it, with the body as a stream.
const formRequest = (method, contentType, body, requestUrl) => {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
  request.method = method;
  request.url = requestUrl || '/json?from-query=query&both=query';
  request.headers = { host: 'localhost' };
  if (contentType) {
    request.headers['content-type'] = contentType;
  }
  request.connection = {
    remoteAddress: '127.0.0.1',
    localAddress: '127.0.0.1'
  };
  return request;
};

const formBody = 'from-form=form&both=form&51D_ScreenPixelsWidth=1024' +
  '&session-id=abc&sequence=2&id.usage=standard&text=a+b%7E%27';

test('evidence addFromRequest reads a parsed form body', () => {
  const flowData = formPipeline.createFlowData();
  const request = formRequest(
    'POST', 'application/x-www-form-urlencoded', undefined);
  // As a framework's form parser leaves it.
  request.body = {
    'from-form': 'form',
    both: 'form',
    repeated: ['one', 'two']
  };
  flowData.evidence.addFromRequest(request);
  expect(flowData.evidence.get('query.from-query')).toBe('query');
  expect(flowData.evidence.get('query.from-form')).toBe('form');
  expect(flowData.evidence.get('query.both')).toBe('form');
  expect(flowData.evidence.get('query.repeated')).toBe('one,two');
});

// A framework's extended form parser turns names such as a[0][toString]=x
// into objects that can't be made into text. Such a value is left out, and
// the rest of the form still reaches the pipeline.
test('evidence addFromRequest leaves out a form value with no text', () => {
  const flowData = formPipeline.createFlowData();
  const request = formRequest(
    'POST', 'application/x-www-form-urlencoded', undefined);
  request.body = {
    'from-form': 'form',
    a: [{ toString: 'x' }, 'two'],
    b: { toString: 'x' },
    c: [{ toString: 'x' }],
    d: { nested: 'value' }
  };
  expect(() => flowData.evidence.addFromRequest(request)).not.toThrow();
  expect(flowData.evidence.get('query.from-form')).toBe('form');
  expect(flowData.evidence.get('query.a')).toBe('two');
  expect(flowData.evidence.get('server.http-request')).not.toHaveProperty(
    'query.b');
  expect(flowData.evidence.get('server.http-request')).not.toHaveProperty(
    'query.c');
  expect(flowData.evidence.get('server.http-request')).not.toHaveProperty(
    'query.d');
});

// Once the visitor has closed the connection, Node no longer gives its
// addresses. The request's other evidence is still added.
test('evidence addFromRequest takes a request whose socket has closed', () => {
  const flowData = formPipeline.createFlowData();
  const request = formRequest('GET', undefined, undefined, '/?q=1');
  request.connection = {};
  expect(() => flowData.evidence.addFromRequest(request)).not.toThrow();
  const evidence = flowData.evidence.get('server.http-request');
  expect(evidence['server.client-ip']).toBeUndefined();
  expect(evidence['server.host-ip']).toBeUndefined();
  expect(evidence['query.q']).toBe('1');
});

test('evidence addFromRequest reads a form body given as text', () => {
  const flowData = formPipeline.createFlowData();
  const request = formRequest(
    'POST', 'application/x-www-form-urlencoded; charset=UTF-8', undefined);
  request.body = formBody;
  flowData.evidence.addFromRequest(request);
  expect(flowData.evidence.get('query.from-form')).toBe('form');
  expect(flowData.evidence.get('query.both')).toBe('form');
  expect(flowData.evidence.get('query.51D_ScreenPixelsWidth')).toBe('1024');
  expect(flowData.evidence.get('query.session-id')).toBe('abc');
  expect(flowData.evidence.get('query.sequence')).toBe('2');
  expect(flowData.evidence.get('query.id.usage')).toBe('standard');
  expect(flowData.evidence.get('query.text')).toBe("a b~'");
});

test('evidence addFromRequestAsync reads the form body from the stream',
  async () => {
    const flowData = formPipeline.createFlowData();
    const request = formRequest(
      'POST', 'application/x-www-form-urlencoded', formBody);
    const result = await flowData.evidence.addFromRequestAsync(request);
    expect(result).toBe(flowData.evidence);
    expect(flowData.evidence.get('query.from-query')).toBe('query');
    expect(flowData.evidence.get('query.from-form')).toBe('form');
    expect(flowData.evidence.get('query.both')).toBe('form');
    expect(flowData.evidence.get('query.51D_ScreenPixelsWidth'))
      .toBe('1024');
    expect(flowData.evidence.get('query.session-id')).toBe('abc');
    expect(flowData.evidence.get('query.sequence')).toBe('2');
  });

test.each([
  ['a GET request', 'GET', 'application/x-www-form-urlencoded'],
  ['a body that is not a form', 'POST', 'application/json'],
  ['a body with no content type', 'POST', undefined]
])('evidence addFromRequestAsync ignores the body of %s',
  async (name, method, contentType) => {
    const flowData = formPipeline.createFlowData();
    const request = formRequest(method, contentType, formBody);
    await flowData.evidence.addFromRequestAsync(request);
    expect(flowData.evidence.get('query.from-query')).toBe('query');
    expect(flowData.evidence.get('query.both')).toBe('query');
    expect(flowData.evidence.get('query.from-form')).toBeUndefined();
  });

// The pieces of a body, each of `size` but the last, which has the rest.
const inPieces = (body, size) => {
  const pieces = [];
  for (let start = 0; start < body.length; start += size) {
    pieces.push(body.slice(start, start + size));
  }
  return pieces;
};

// The request.body left by a form POST whose body is sent in these pieces.
const bodyRead = async (pieces, maxFormBytes) => {
  const request = Object.assign(Readable.from(pieces), {
    method: 'POST',
    url: '/json',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    connection: {}
  });
  const flowData = formPipeline.createFlowData();
  await flowData.evidence.addFromRequestAsync(request, maxFormBytes);
  return request.body;
};

describe('A form body read by addFromRequestAsync', () => {
  // Characters of one, two, three and four bytes in UTF-8.
  const text = 'text=' + 'a\u00e9\u20ac\u{1f511}'.repeat(500);
  const body = Buffer.from(text);

  test.each([7, 16, 256, 4995, 5005, 16384])(
    'is the same in equal pieces (case %#)', async (size) => {
      expect(await bodyRead(inPieces(body, size), 8192)).toBe(text);
      expect(await bodyRead(inPieces(body, size))).toBe(text);
    });

  test('is the same in pieces of mixed sizes, some of them empty', async () => {
    const pieces = [
      Buffer.alloc(0), body.subarray(0, 7), Buffer.alloc(0),
      body.subarray(7, 3000), body.subarray(3000, 3011), body.subarray(3011),
      Buffer.alloc(0)
    ];
    expect(await bodyRead(pieces, 8192)).toBe(text);
  });

  test('is the same in pieces of text', async () => {
    const plain = 'text=' + 'abcdefghij'.repeat(500);
    expect(await bodyRead(inPieces(plain, 11), 8192)).toBe(plain);
  });

  test('is the same in pieces of text and of bytes', async () => {
    const pieces = ['text=\u20ac\u00e9\u20ac', Buffer.from('\u{1f511} and '),
      '', 'the rest'];
    expect(await bodyRead(pieces, 100))
      .toBe('text=\u20ac\u00e9\u20ac\u{1f511} and the rest');
  });

  test('is read whole in pieces of text at exactly the limit', async () => {
    const euros = '\u20ac'.repeat(700);
    expect(await bodyRead(inPieces(euros, 9), 700)).toBe(euros);
    expect(await bodyRead(inPieces(euros, 9), 699)).toBeUndefined();
  });

  test.each([7, 999, 5005])(
    'is read whole at exactly the limit (case %#)', async (size) => {
      expect(await bodyRead(inPieces(body, size), body.length)).toBe(text);
    });

  test.each([7, 999, 5005])(
    'is not set where it is one byte over the limit (case %#)',
    async (size) => {
      expect(await bodyRead(inPieces(body, size), body.length - 1))
        .toBeUndefined();
    });

  test('is not set where pieces follow the one over the limit', async () => {
    const pieces = [body.subarray(0, 90), body.subarray(90, 190),
      Buffer.alloc(0), body.subarray(190, 200)];
    expect(await bodyRead(pieces, 100)).toBeUndefined();
  });

  test.each([[[]], [[Buffer.alloc(0)]]])(
    'is empty where nothing was sent (case %#)', async (pieces) => {
      expect(await bodyRead(pieces, 100)).toBe('');
    });

  test.each(['8192', 8192.5, Infinity])(
    'is the same with a limit given in another form (case %#)',
    async (limit) => {
      expect(await bodyRead(inPieces(body, 999), limit)).toBe(text);
    });

  test('is not set where the request fails, which rejects', async () => {
    const failure = new Error('the request failed');
    const request = Object.assign(new Readable({ read () {} }), {
      method: 'POST',
      url: '/json',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      connection: {}
    });
    const flowData = formPipeline.createFlowData();
    const read = flowData.evidence.addFromRequestAsync(request);
    request.push(body);
    setImmediate(() => request.destroy(failure));
    await expect(read).rejects.toBe(failure);
    expect(request.body).toBeUndefined();
  });
});

// A visitor's browser sends the Cookie and Referer headers, so a value that
// cannot be read must not stop the request. It is ignored, with a warning,
// and the rest of the request's evidence is still added.
const badEvidenceRequest = (headers) => {
  const request = formRequest('GET', undefined, undefined, '/?q=1');
  Object.assign(request.headers, { 'user-agent': 'test' }, headers);
  return request;
};

test.each([
  ['a bad percent escape', 'good=1; bad=%E0%A4%A; last=2'],
  ['a lone percent sign', 'good=1; bad=100%; last=2']
])('evidence addFromRequest ignores a cookie with %s', (name, cookie) => {
  const pipeline = new PipelineBuilder().build();
  const warnings = [];
  pipeline.on('warn', (message) => warnings.push(message));
  const flowData = pipeline.createFlowData();
  expect(() => flowData.evidence.addFromRequest(
    badEvidenceRequest({ cookie }))).not.toThrow();
  const request = flowData.evidence.get('server.http-request');
  expect(request['cookie.bad']).toBeUndefined();
  expect(request['cookie.good']).toBe('1');
  expect(request['cookie.last']).toBe('2');
  expect(request['header.user-agent']).toBe('test');
  expect(request['query.q']).toBe('1');
  expect(warnings).toEqual([
    "The cookie 'bad' could not be read, so it was ignored."
  ]);
});

test.each([
  ['words', 'not a url'],
  ['only a path', '/page']
])('evidence addFromRequest ignores a Referer of %s for the protocol',
  (name, referer) => {
    const pipeline = new PipelineBuilder().build();
    const warnings = [];
    pipeline.on('warn', (message) => warnings.push(message));
    const flowData = pipeline.createFlowData();
    expect(() => flowData.evidence.addFromRequest(
      badEvidenceRequest({ referer, cookie: 'good=1' }))).not.toThrow();
    const request = flowData.evidence.get('server.http-request');
    expect(request['header.protocol']).toBe('http');
    expect(request['header.referer']).toBe(referer);
    expect(request['cookie.good']).toBe('1');
    expect(request['header.user-agent']).toBe('test');
    expect(request['server.client-ip']).toBe('127.0.0.1');
    expect(request['query.q']).toBe('1');
    expect(warnings).toEqual([
      'The Referer header is not a URL, so the protocol was not read ' +
      'from it.'
    ]);
  });

test('evidence addFromRequest reads the protocol from a Referer URL', () => {
  const flowData = formPipeline.createFlowData();
  flowData.evidence.addFromRequest(
    badEvidenceRequest({ referer: 'https://example.com/page' }));
  expect(flowData.evidence.get('server.http-request')['header.protocol'])
    .toBe('https');
});

// Only a request target that starts with a scheme is a whole URL. A path
// whose query string holds a URL is still a path, and a target that is not
// a URL at all leaves out the query string, with a warning, not the request.
test('evidence addFromRequest reads a query string that holds a URL', () => {
  const flowData = formPipeline.createFlowData();
  expect(() => flowData.evidence.addFromRequest(
    formRequest('GET', undefined, undefined,
      '/?r=https://example.com/'))).not.toThrow();
  expect(flowData.evidence.get('server.http-request')['query.r'])
    .toBe('https://example.com/');
});

test('evidence addFromRequest ignores a request URL it cannot read', () => {
  const pipeline = new PipelineBuilder().build();
  const warnings = [];
  pipeline.on('warn', (message) => warnings.push(message));
  const flowData = pipeline.createFlowData();
  const request = formRequest('GET', undefined, undefined, 'http://[bad/?q=1');
  request.headers['user-agent'] = 'test';
  expect(() => flowData.evidence.addFromRequest(request)).not.toThrow();
  const evidence = flowData.evidence.get('server.http-request');
  expect(evidence['query.q']).toBeUndefined();
  expect(evidence['header.user-agent']).toBe('test');
  expect(warnings).toEqual([
    'The request URL could not be read, so its query string was ignored.'
  ]);
});
