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

// A form body given as text is read into query evidence with one value for
// each name, in the order the names first appear, and the values of a
// repeated name joined by commas. These tests read many bodies and compare
// every name and value with what URLSearchParams gives for that name.

const { Readable } = require('stream');

const PipelineBuilder = require('../pipelineBuilder');

const pipeline = new PipelineBuilder().build();

const formRequest = (stream) => Object.assign(stream, {
  method: 'POST',
  url: '/json',
  headers: {
    host: 'localhost',
    'content-type': 'application/x-www-form-urlencoded'
  },
  connection: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' }
});

// The form fields among the evidence read from a request, in order. The
// request has no query string, so all its query evidence is from the form.
const fieldsOf = (flowData) =>
  Object.entries(flowData.evidence.get('server.http-request'))
    .filter(([key]) => key.startsWith('query.'))
    .map(([key, value]) => [key.substring('query.'.length), value]);

const readBody = (body) => {
  const flowData = pipeline.createFlowData();
  const request = formRequest(Readable.from([]));
  request.body = body;
  flowData.evidence.addFromRequest(request);
  return fieldsOf(flowData);
};

const readStream = async (bytes) => {
  const flowData = pipeline.createFlowData();
  await flowData.evidence.addFromRequestAsync(
    formRequest(Readable.from([bytes])));
  return fieldsOf(flowData);
};

// Each name once, with every value URLSearchParams has for it.
const expectedFields = (body) => {
  const params = new URLSearchParams(body.toString());
  return [...new Set(params.keys())]
    .map(name => [name, params.getAll(name).join(',')]);
};

const expectSameFields = async (body) => {
  const expected = expectedFields(body);
  const bytes = Buffer.from(body);
  expect(readBody(body)).toEqual(expected);
  expect(readBody(bytes)).toEqual(expected);
  expect(await readStream(bytes)).toEqual(expected);
};

test.each([
  ['an empty body', '', []],
  ['one field', 'a=1', [['a', '1']]],
  ['several fields', 'b=2&a=1&c=3', [['b', '2'], ['a', '1'], ['c', '3']]],
  ['names that are numbers', '2=b&1=a', [['2', 'b'], ['1', 'a']]],
  ['a repeated name', 'a=1&b=2&a=3&a=1', [['a', '1,3,1'], ['b', '2']]],
  ['a repeated name with empty values', 'a=&a=&a', [['a', ',,']]],
  ['a value that holds a comma', 'a=1,2&a=3', [['a', '1,2,3']]],
  ['names in different letter case', 'a=1&A=2&a=3', [['a', '1,3'], ['A', '2']]],
  ['a name with no equals sign', 'a&b=1', [['a', ''], ['b', '1']]],
  ['a value with no name', '=1&=2&a=3', [['', '1,2'], ['a', '3']]],
  ['only an equals sign', '=', [['', '']]],
  ['empty parts', '&&a=1&&&b=2&', [['a', '1'], ['b', '2']]],
  ['only ampersands', '&&&', []],
  ['more than one equals sign', 'a=1=2&b==', [['a', '1=2'], ['b', '=']]],
  ['a semicolon', 'a=1;b=2', [['a', '1;b=2']]],
  ['a leading question mark', '?a=1&?b=2', [['a', '1'], ['?b', '2']]],
  ['plus signs', 'a+b=c+d&e=%2B', [['a b', 'c d'], ['e', '+']]],
  ['encoded separators', 'a%26b=c%3Dd&a&b=%26', [['a&b', 'c=d'], ['a', ''],
    ['b', '&']]],
  ['one name encoded two ways', 'ab=1&%61b=2&a%62=3', [['ab', '1,2,3']]],
  ['encoded characters', 'caf%C3%A9=%F0%9F%98%80', [['café', '😀']]],
  ['characters not encoded', 'café=😀', [['café', '😀']]],
  ['line ends and tabs', 'a=1%0D%0A2&b=\r\n\t', [['a', '1\r\n2'],
    ['b', '\r\n\t']]],
  ['a zero character', 'a%00b=%00', [['a\0b', '\0']]],
  ['a byte order mark', '\uFEFFa=1', [['\uFEFFa', '1']]],
  ['a lone percent sign', 'a=100%&%=1', [['a', '100%'], ['%', '1']]],
  ['a percent sign before other letters', 'a=%zz&b=%4', [['a', '%zz'],
    ['b', '%4']]],
  ['bytes that are not UTF-8', 'a=%FF&b=%E0%A4%A', [['a', '\uFFFD'],
    ['b', '\uFFFD%A']]],
  ['names that decode to the same text', '%FF=1&%FE=2', [['\uFFFD', '1,2']]],
  ['names an object has already', '__proto__=1&constructor=2&toString=3' +
    '&__proto__=4&hasOwnProperty=5', [['__proto__', '1,4'],
    ['constructor', '2'], ['toString', '3'], ['hasOwnProperty', '5']]]
])('a form body with %s gives its fields', async (name, body, fields) => {
  expect(readBody(body)).toEqual(fields);
  await expectSameFields(body);
});

test('a form body with bytes that are not UTF-8 gives its fields',
  async () => {
    const bytes = Buffer.from([0x61, 0x3D, 0xFF, 0x26, 0xFE, 0x3D, 0x31]);
    const fields = [['a', '\uFFFD'], ['\uFFFD', '1']];
    expect(expectedFields(bytes)).toEqual(fields);
    expect(readBody(bytes)).toEqual(fields);
    expect(await readStream(bytes)).toEqual(fields);
  });

test.each([
  ['each name once', (i) => `k${i}=`],
  ['each name once with a value', (i) => `k${i}=v${i}`],
  ['one name', (i) => `k=${i}`],
  ['each name several times', (i) => `k${i % 100}=${i}`]
])('a form body of many fields with %s gives its fields',
  async (name, field) => {
    await expectSameFields(
      Array.from({ length: 2000 }, (_, i) => field(i)).join('&'));
  });

// Bodies put together from pieces, taken in an order that is the same on
// every run.
test('form bodies made from mixed pieces give their fields', async () => {
  const pieces = ['a', 'b', 'A', '=', '=', '&', '&', '&', '+', '%', '%2',
    '%61', '%26', '%3D', '%C3%A9', '%C3', '%FF', '%00', ',', ';', '?', '#',
    ' ', 'é', '😀', '1', '__proto__'];
  let state = 1;
  const next = (limit) => {
    state = (state * 48271) % 2147483647;
    return state % limit;
  };
  for (let i = 0; i < 1000; i++) {
    const body = Array.from({ length: next(40) },
      () => pieces[next(pieces.length)]).join('');
    await expectSameFields(body);
  }
});
