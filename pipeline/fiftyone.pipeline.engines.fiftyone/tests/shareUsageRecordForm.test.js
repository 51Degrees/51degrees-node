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

// The form of the message and of each record in it, as the specification's
// usage sharing element page gives them.

const http = require('http');
const os = require('os');
const zlib = require('zlib');
const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { version } = require('fiftyone.pipeline.core/package.json');
const ShareUsage = require('../shareUsage');

// The longest to wait for a message, and how often to look for it.
const SEND_TIMEOUT_MS = 10000;
const POLL_INTERVAL_MS = 10;

describe('the usage sharing message', () => {
  // Each request the local receiver got, with its body unzipped.
  let received;
  let server;

  beforeEach(done => {
    received = [];
    server = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        received.push({
          url: req.url,
          type: req.headers['content-type'],
          body: zlib.gunzipSync(Buffer.concat(chunks)).toString('utf8')
        });
        res.end();
      });
    });
    server.listen(0, '127.0.0.1', done);
  });

  afterEach(done => {
    server.close(() => done());
  });

  // Shares the evidence given and gives the request the receiver got.
  const shared = async (evidence, path = '/new.ashx') => {
    const element = new ShareUsage({
      requestedPackageSize: 1,
      endpoint: `http://127.0.0.1:${server.address().port}${path}`
    });
    const errors = [];
    const pipeline = new PipelineBuilder().add(element).build();
    pipeline.on('error', (error) => errors.push(String(error.message || error)));
    const flowData = pipeline.createFlowData();
    for (const [key, value] of Object.entries(evidence)) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();
    const end = Date.now() + SEND_TIMEOUT_MS;
    while (received.length === 0 && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    expect(received).toHaveLength(1);
    return { ...received[0], errors };
  };

  test('has a Devices element with no attributes around its records',
    async () => {
      const { body, type } = await shared({ 'header.user-agent': 'an agent' });
      expect(body).toMatch(/^<Devices><Device>.*<\/Device><\/Devices>$/s);
      expect(type).toBe('text/xml');
    });

  test('gives the date and time in UTC to the second', async () => {
    const before = Math.floor(Date.now() / 1000) * 1000;
    const { body } = await shared({ 'header.user-agent': 'an agent' });
    const sent = body.match(/<DateSent>(.*?)<\/DateSent>/)[1];
    expect(sent).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
    expect(Date.parse(sent + 'Z')).toBeGreaterThanOrEqual(before);
    expect(Date.parse(sent + 'Z')).toBeLessThanOrEqual(Date.now());
  });

  // The Sequence Element would replace a value it can read, so the element is
  // asked directly.
  test.each([
    ['12', '12'], [' 7 ', '7'], [3, '3'],
    ['12abc', ''], ['1.5', ''], ['1e3', ''], ['', ''], ['abc', ''],
    ['9'.repeat(400), '']
  ])('gives the sequence %j as %j', (value, expected) => {
    const element = new ShareUsage();
    const flowData = {
      evidence: {
        get: () => undefined,
        getAll: () => ({ 'query.sequence': value })
      },
      textToLog: (text) => text
    };
    const log = jest.spyOn(element, '_log').mockImplementation(() => {});
    expect(String(element.getDataFromEvidence(flowData).sequence))
      .toBe(expected);
    // A value that isn't a whole number is reported.
    const report = ['error',
      `The value '${value}' could not be parsed to an integer.`];
    expect(log.mock.calls).toEqual(expected === '' ? [report] : []);
  });

  // The specification's record, with its elements in the order it gives them.
  // The first record carries the values that don't change, and the next
  // leaves them out.
  test('is the text the specification gives, for two records', () => {
    const element = new ShareUsage({ requestedPackageSize: 1 });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(element).build();
    let message;
    jest.spyOn(element, 'post').mockImplementation((data) => {
      message = data;
    });
    jest.spyOn(element, '_log').mockImplementation(() => {});
    jest.spyOn(Date.prototype, 'toISOString')
      .mockReturnValue('2027-01-05T09:08:07.654Z');
    const record = (evidence) => {
      const flowData = pipeline.createFlowData();
      for (const [key, value] of evidence) {
        flowData.evidence.add(key, value);
      }
      return element.getDataFromEvidence(flowData);
    };
    // Sending is held until both records are queued.
    element.sending = true;
    element.addToShareUsage(record([
      ['server.client-ip', '192.0.2.1'],
      ['query.session-id', 'a session'],
      ['query.sequence', '2'],
      ['header.user-agent', 'an "agent" & more'],
      ['header.123', 'a whole number'],
      ['header.accept', '*/*'],
      ['header.7', 'another'],
      ['query.51D_Long', 'x'.repeat(10001)],
      ['cookie.51D_Control', 'a\u0001b'],
      ['nodot', 'x]]>y'],
      ['constructor.name', 'a prefix']
    ]));
    element.addToShareUsage(record([
      ['query.sequence', 'one'],
      ['header.host', 'example.com']
    ]));
    element.sending = false;
    element.sendShareUsage();
    jest.restoreAllMocks();

    // The names and versions of the packages, and this server's address, are
    // read from the message, and the text around them is compared.
    const packages = message.match(/(<Package Name="[^"<]+">[^<]+<\/Package>)+/)[0];
    const server = message.match(/<ServerIP>[^<]*<\/ServerIP>/)[0];
    const start = `<ProcessId>${element.processId}</ProcessId>`;
    const date = '<DateSent>2027-01-05T09:08:07</DateSent>';
    expect(message).toBe('<Devices><Device>' + start +
      '<SessionId>a session</SessionId><Sequence>2</Sequence>' + date +
      `<Version>${version}</Version><Product>Pipeline</Product>` +
      element.getFlowElements()
        .map((name) => `<FlowElement>${name}</FlowElement>`).join('') +
      packages + '<Language>Node.JS</Language>' +
      `<LanguageVersion>${process.versions.node}</LanguageVersion>` +
      '<ClientIP>192.0.2.1</ClientIP>' + server +
      `<Platform>${process.platform} ${os.release()}</Platform>` +
      '<header Name="user-agent">an &quot;agent&quot; &amp; more</header>' +
      '<header Name="123">a whole number</header>' +
      '<header Name="accept">*/*</header>' +
      '<header Name="7">another</header>' +
      `<query Name="51D_Long" truncated="true">${'x'.repeat(10000)}</query>` +
      '<cookie Name="51D_Control" escaped="true">a\\x0001b</cookie>' +
      '<nodot>x]]&gt;y</nodot>' +
      '<constructor Name="name">a prefix</constructor>' +
      '</Device><Device>' + start +
      '<SessionId></SessionId><Sequence></Sequence>' + date +
      '<ClientIP></ClientIP>' +
      '<header Name="host">example.com</header>' +
      '</Device></Devices>');
  });

  test('goes to the whole of the address given', async () => {
    const { url } = await shared(
      { 'header.user-agent': 'an agent' }, '/share?source=a%20b');
    expect(url).toBe('/share?source=a%20b');
  });

  test('is started once a queue of fewer than 50 is full', async () => {
    const options = { maximumQueueSize: 20 };
    expect(new ShareUsage(options).requestedPackageSize).toBe(20);
    expect(() => new ShareUsage({ ...options, requestedPackageSize: 50 }))
      .toThrow(RangeError);
    expect(() => new ShareUsage({ maximumQueueSize: 0 })).toThrow(RangeError);
  });

  test('is started at 50 records unless told otherwise', () => {
    expect(new ShareUsage().requestedPackageSize).toBe(50);
    expect(new ShareUsage({ requestedPackageSize: 5 }).requestedPackageSize)
      .toBe(5);
  });
});
