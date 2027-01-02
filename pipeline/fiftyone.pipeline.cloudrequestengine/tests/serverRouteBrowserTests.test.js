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

// The server route. A publisher's server runs the Pipeline, gives the page
// the client script the JavaScript Builder writes, and the page posts the
// browser test answers back to the server, which passes them on to the
// cloud through the Cloud Request Engine. These tests check that every
// iteration carries the session id, the sequence and the answers to the
// cloud, that the server can supply the visitor's IP address, JA4 and H2,
// and that the cloud's browser tests reach the page.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const { LruCache } = require('fiftyone.pipeline.engines');
const CloudRequestEngine = require('../cloudRequestEngine');
const CloudEngine = require('../cloudEngine');
const BrowserDerivedCloudEngine = require('../browserDerivedCloudEngine');
const MockRequestClient = require('./classes/mockRequestClient');
const runClientScript = require('./classes/runClientScript');

const RESOURCE_KEY = 'AAAAAAAAAAAA';

// Two browser tests with made-up names, which a package that knows one name
// cannot pass. Each test stores an answer under a made-up 51D_ name.
const SCRIPT = 'document.cookie = "51D_Q7Hx2bAnswer=answer";';
const SECOND_SCRIPT = 'document.cookie = "51D_K2Mz9PAnswer=second";';

const properties = {
  Products: {
    browserderived: {
      DataTier: 'CloudV4Free',
      Properties: [{
        Name: 'Q7Hx2bJavaScript',
        Type: 'JavaScript',
        Category: 'Javascript',
        DelayExecution: false
      }, {
        Name: 'K2Mz9P',
        Type: 'JavaScript',
        Category: 'Javascript',
        DelayExecution: false
      }]
    },
    derived: {
      DataTier: 'CloudV4Free',
      Properties: [
        { Name: 'HumanConfidence', Type: 'String', Category: 'Human' },
        { Name: 'HumanConfidenceSource', Type: 'String', Category: 'Human' }
      ]
    },
    FODid: {
      DataTier: 'CloudV4Free',
      Properties: [{ Name: 'IdProbGlobal', Type: 'String', Category: 'Id' }]
    }
  }
};

// The cloud's evidence keys. The browser test answers named 51D_, the
// session id and the sequence are not among them, as they are not in the
// list the cloud gives today, so these tests also show they are sent all
// the same. The list holds query.bc-run, as the request carries a query
// value whose name does not start 51D_ only where it is accepted.
const keys = [
  'query.bc-run',
  'header.User-Agent',
  'query.User-Agent',
  'server.client-ip',
  'query.client-ip',
  'query.ja4',
  'query.h2',
  'query.id.usage',
  'query.51D_ScreenPixelsWidth',
  'cookie.51D_ScreenPixelsWidth'
];

// The first iteration hands out the browser tests and holds the 51Did back.
const handsOutTests = {
  browserderived: { q7hx2bjavascript: SCRIPT, k2mz9p: SECOND_SCRIPT },
  derived: { humanconfidence: 'Medium', humanconfidencesource: 'Passive' },
  fodid: {
    idprobglobal: null,
    idprobglobalnullreason: 'The browser test answers have not come back yet.'
  },
  javascriptProperties: ['browserderived.q7hx2bjavascript',
    'browserderived.k2mz9p']
};

// The iteration carrying the answers makes the 51Did.
const carriesAnswers = {
  browserderived: {
    q7hx2bjavascript: null,
    q7hx2bjavascriptnullreason: 'The answers have been sent.'
  },
  derived: { humanconfidence: 'sealed', humanconfidencesource: 'Active' },
  fodid: { idprobglobal: 'AQID' },
  javascriptProperties: []
};

// Answers each post with the next body, and keeps what each post sent.
class IterationsClient extends MockRequestClient {
  constructor (bodies) {
    super({ properties, keys, json: bodies[0] });
    this.bodies = bodies;
    this.posts = [];
  }

  post (url, content, origin) {
    this.json = this.bodies[Math.min(this.posts.length, this.bodies.length - 1)];
    this.posts.push({ url, content: Object.assign({}, content) });
    return super.post(url, content, origin);
  }
}

const cloudEngine = (dataKey) => {
  const engine = new CloudEngine();
  engine.dataKey = dataKey;
  return engine;
};

const build = async (client, cache) => {
  const cloud = new CloudRequestEngine({
    resourceKey: RESOURCE_KEY,
    requestClient: client,
    cache
  });
  const pipeline = new PipelineBuilder({
    javascriptBuilderSettings: { endPoint: '/json', minify: false }
  })
    .add(cloud)
    .add(new BrowserDerivedCloudEngine())
    .add(cloudEngine('derived'))
    .add(cloudEngine('fodid'))
    .build();
  await cloud.ready();
  return pipeline;
};

// What the publisher's server adds from the visitor's request on every
// iteration, as a CDN such as Fastly would supply it.
const visitor = {
  'header.user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'server.client-ip': '81.2.69.142',
  'query.ja4': 't13d1516h2_8daaf6152771_02713d6af862',
  'query.h2': '1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p',
  'query.id.usage': 'non-marketing',
  'header.host': 'publisher.example',
  'header.protocol': 'https'
};

const iteration = async (pipeline, evidence) => {
  const flowData = pipeline.createFlowData();
  for (const [key, value] of Object.entries(Object.assign({}, visitor, evidence))) {
    flowData.evidence.add(key, value);
  }
  await flowData.process();
  return flowData;
};

// The page's next request, as the client script sends it: the session id
// and sequence written into the script, and the browser test answers.
const pageCallback = (first, answers) => Object.assign({
  'query.session-id': first.sequence.get('session-id'),
  'query.sequence': String(first.sequence.get('sequence'))
}, answers);

const answers = {
  'query.51D_Q7Hx2bAnswer': 'answer',
  'query.bc-run': 'run-token'
};

describe('server route browser tests', () => {
  test('sends the session id, sequence, IP address, JA4 and H2 on the ' +
    'first iteration', async () => {
    const client = new IterationsClient([handsOutTests]);
    const pipeline = await build(client);
    const first = await iteration(pipeline, {});
    expect(client.posts).toHaveLength(1);
    const sent = client.posts[0].content;
    expect(sent['session-id']).toBe(first.sequence.get('session-id'));
    expect(sent.sequence).toBe(1);
    expect(sent['client-ip']).toBe(visitor['server.client-ip']);
    expect(sent.ja4).toBe(visitor['query.ja4']);
    expect(sent.h2).toBe(visitor['query.h2']);
    expect(sent['user-agent']).toBe(visitor['header.user-agent']);
    expect(sent['id.usage']).toBe('non-marketing');
  });

  // Both made-up browser tests reach the Flow Data and are run by the
  // client script. Their answers reach the cloud with the next request.
  test('runs both browser tests and sends their answers next', async () => {
    const client = new IterationsClient([handsOutTests, carriesAnswers]);
    const pipeline = await build(client);
    const first = await iteration(pipeline, {});
    const run = await runClientScript(first.javascriptbuilder.javascript);
    expect(run.error).toBeNull();
    expect(run.completed).toBe(true);
    expect(run.requests).toHaveLength(1);
    const posted = Object.fromEntries(
      new URLSearchParams(run.requests[0].body));
    expect(posted['51D_Q7Hx2bAnswer']).toBe('answer');
    expect(posted['51D_K2Mz9PAnswer']).toBe('second');
    const answers = {};
    for (const [name, value] of Object.entries(posted)) {
      answers['query.' + name] = value;
    }
    await iteration(pipeline, answers);
    expect(client.posts).toHaveLength(2);
    expect(client.posts[1].content['51D_Q7Hx2bAnswer']).toBe('answer');
    expect(client.posts[1].content['51D_K2Mz9PAnswer']).toBe('second');
    expect(client.posts[0].content['51D_Q7Hx2bAnswer']).toBeUndefined();
  });

  test('gives the page the browser tests, the session id and the sequence',
    async () => {
      const client = new IterationsClient([handsOutTests]);
      const pipeline = await build(client);
      const first = await iteration(pipeline, {});
      const json = first.jsonbundler.json;
      expect(json.javascriptProperties)
        .toContain('browserderived.q7hx2bjavascript');
      expect(json.javascriptProperties).toContain('browserderived.k2mz9p');
      expect(json.browserderived.q7hx2bjavascript).toBe(SCRIPT);
      expect(json.browserderived.k2mz9p).toBe(SECOND_SCRIPT);
      // The 51Did is held back, so the page has none yet.
      expect(json.fodid.idprobglobal).toBeFalsy();
      const script = first.javascriptbuilder.javascript;
      expect(script).toContain(first.sequence.get('session-id'));
      expect(script).toContain('var sequence = 1;');
      expect(script).toContain("'https://publisher.example/json'");
    });

  test('passes the answers, the same session id and a higher sequence on ' +
    'with the iteration that carries them', async () => {
    const client = new IterationsClient([handsOutTests, carriesAnswers]);
    const pipeline = await build(client);
    const first = await iteration(pipeline, {});
    const second = await iteration(pipeline, pageCallback(first, answers));
    expect(client.posts).toHaveLength(2);
    const [one, two] = client.posts.map((post) => post.content);
    expect(two['session-id']).toBe(one['session-id']);
    expect(two.sequence).toBeGreaterThan(one.sequence);
    expect(two['51D_Q7Hx2bAnswer']).toBe('answer');
    expect(two['bc-run']).toBe('run-token');
    expect(two['client-ip']).toBe(visitor['server.client-ip']);
    expect(two.ja4).toBe(visitor['query.ja4']);
    expect(two.h2).toBe(visitor['query.h2']);
    expect(second.fodid.idprobglobal.value).toBe('AQID');
    expect(second.derived.humanconfidencesource.value).toBe('Active');
  });

  // The cloud lists the product as FODid and answers it as fodid, so the
  // page is given the 51Did only where the engine finds the product in any
  // case.
  // The page gets the sealed result, and never the source, which only the
  // server acts on.
  test('gives the page the 51Did and the sealed result from the ' +
    'iteration that carries the answers', async () => {
    const client = new IterationsClient([handsOutTests, carriesAnswers]);
    const pipeline = await build(client);
    const first = await iteration(pipeline, {});
    const second = await iteration(pipeline, pageCallback(first, answers));
    const json = second.jsonbundler.json;
    expect(json.fodid.idprobglobal).toBe('AQID');
    expect(json.derived.humanconfidence).toBe('sealed');
    expect(json.derived).not.toHaveProperty('humanconfidencesource');
    expect(json.javascriptProperties).toEqual([]);
  });

  test('passes answers the page sent as cookies on too', async () => {
    const client = new IterationsClient([handsOutTests, carriesAnswers]);
    const pipeline = await build(client);
    const first = await iteration(pipeline, {});
    await iteration(pipeline, pageCallback(first, {
      'cookie.51D_Q7Hx2bAnswer': 'answer'
    }));
    expect(client.posts[1].content['51D_Q7Hx2bAnswer']).toBe('answer');
  });

  test('sends every iteration up to the last the script makes', async () => {
    const client = new IterationsClient([handsOutTests]);
    const pipeline = await build(client);
    let previous = await iteration(pipeline, {});
    for (let i = 0; i < 4; i++) {
      previous = await iteration(pipeline, pageCallback(previous, answers));
    }
    const sent = client.posts.map((post) => post.content);
    expect(sent).toHaveLength(5);
    expect(new Set(sent.map((body) => body['session-id'])).size).toBe(1);
    for (let i = 1; i < sent.length; i++) {
      expect(sent[i].sequence).toBeGreaterThan(sent[i - 1].sequence);
    }
  });

  // A cache keyed on the cloud's evidence keys alone would serve the answer
  // to the first iteration again for the iteration that carries the
  // answers, which are not among those keys. And the browser tests and a
  // sealed result are made for one visitor, so no other visitor may be
  // given them.
  test('neither serves nor stores an answer made for one visitor, with a ' +
    'cache', async () => {
    const client = new IterationsClient([handsOutTests, carriesAnswers]);
    const pipeline = await build(client, new LruCache({ size: 10 }));
    const first = await iteration(pipeline, {});
    const second = await iteration(pipeline, pageCallback(first, answers));
    expect(client.posts).toHaveLength(2);
    expect(second.fodid.idprobglobal.value).toBe('AQID');
    // Another visitor with the same evidence gets an answer of their own.
    await iteration(pipeline, {});
    expect(client.posts).toHaveLength(3);
  });

  test('neither serves nor stores browser tests or a sealed result for a ' +
    'call that asked for no 51Did, with a cache', async () => {
    const tests = Object.assign({}, handsOutTests);
    delete tests.fodid;
    const sealed = Object.assign({}, carriesAnswers);
    delete sealed.fodid;
    const client = new IterationsClient([tests, sealed, tests]);
    const pipeline = await build(client, new LruCache({ size: 10 }));
    const first = await iteration(pipeline, {});
    await iteration(pipeline, pageCallback(first, answers));
    expect(client.posts).toHaveLength(2);
    expect(client.posts[1].content['bc-run']).toBe('run-token');
    await iteration(pipeline, {});
    expect(client.posts).toHaveLength(3);
  });

  // A plain answer already in the cache has the same cache key as the
  // iteration carrying the answers, whose names the cloud doesn't list, but
  // that iteration carries the session id and sequence.
  test('never answers the iteration carrying the answers from the cache',
    async () => {
      const plain = {
        derived: { humanconfidence: 'Medium', humanconfidencesource: 'Passive' },
        javascriptProperties: []
      };
      const client = new IterationsClient([plain, carriesAnswers, plain]);
      const pipeline = await build(client, new LruCache({ size: 10 }));
      const first = await iteration(pipeline, {});
      const second = await iteration(pipeline, pageCallback(first, answers));
      expect(client.posts).toHaveLength(2);
      expect(client.posts[1].content['51D_Q7Hx2bAnswer']).toBe('answer');
      expect(second.derived.humanconfidencesource.value).toBe('Active');
      // Nor is what it got stored for the next.
      await iteration(pipeline, pageCallback(first, answers));
      expect(client.posts).toHaveLength(3);
    });

  // The Sequence element adds a session id and sequence to every request in
  // a web Pipeline, so there no request is answered from the cache.
  test('answers no request in a web Pipeline from the cache', async () => {
    const plain = {
      derived: { humanconfidence: 'Medium', humanconfidencesource: 'Passive' },
      javascriptProperties: []
    };
    const client = new IterationsClient([plain]);
    const pipeline = await build(client, new LruCache({ size: 10 }));
    await iteration(pipeline, {});
    await iteration(pipeline, {});
    expect(client.posts).toHaveLength(2);
  });
});

// The response cache rule. A response made for one visitor is never stored
// in or served from the cache. That is a response carrying a sealed Human
// Confidence result, a browser test or a 51Did, or one for a
// request carrying a session id, sequence, JA4 or HTTP/2 settings. These
// tests use a Pipeline without the Sequence element, so a request carries
// none of those unless a test adds it.
describe('server route response cache', () => {
  const buildPlain = async (client) => {
    const cloud = new CloudRequestEngine({
      resourceKey: RESOURCE_KEY,
      requestClient: client,
      cache: new LruCache({ size: 10 })
    });
    const pipeline = new PipelineBuilder({ addJavaScriptBuilder: false })
      .add(cloud)
      .add(cloudEngine('derived'))
      .build();
    await cloud.ready();
    return pipeline;
  };

  const plainRequest = async (pipeline, evidence = {}) => {
    const flowData = pipeline.createFlowData();
    flowData.evidence.add('header.user-agent', visitor['header.user-agent']);
    for (const [key, value] of Object.entries(evidence)) {
      flowData.evidence.add(key, value);
    }
    await flowData.process();
    return flowData;
  };

  const withConfidence = (derived) => ({ derived, javascriptProperties: [] });

  const medium = () => withConfidence({
    humanconfidence: 'Medium', humanconfidencesource: 'Passive'
  });

  // A sealed result is any text that is not blank and is not High, Medium
  // or Low, and the route decides sealing, so a sealed result can be
  // Passive.
  test('neither stores nor serves a sealed Passive result', async () => {
    const client = new IterationsClient([
      withConfidence({
        humanconfidence: 'AKZrUdpSyCDDBb1gSk3W2frqVWk7faTkj2jZx',
        humanconfidencesource: 'Passive'
      }),
      withConfidence({
        humanconfidence: 'ABAY1rhjDDfvx7egYhkk7SWGG6Q4LHceYudOd',
        humanconfidencesource: 'Passive'
      })
    ]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline);
    const second = await plainRequest(pipeline);
    expect(client.posts).toHaveLength(2);
    expect(second.derived.humanconfidence.value)
      .toBe('ABAY1rhjDDfvx7egYhkk7SWGG6Q4LHceYudOd');
  });

  test('neither stores nor serves a sealed result named in any case',
    async () => {
      const client = new IterationsClient([{
        Derived: { HumanConfidence: 'sealed', HumanConfidenceSource: 'Active' },
        javascriptProperties: []
      }]);
      const pipeline = await buildPlain(client);
      await plainRequest(pipeline);
      await plainRequest(pipeline);
      expect(client.posts).toHaveLength(2);
    });

  // HumanConfidence's Values are High, Medium and Low, so any other text,
  // Unknown in any letter case included, is a sealed result.
  test.each([
    ['Unknown', { humanconfidence: 'Unknown', humanconfidencesource: 'Passive' }],
    ['Unknown in another letter case', { humanconfidence: 'uNKNOWN' }]
  ])('neither stores nor serves %s', async (name, derived) => {
    const client = new IterationsClient([withConfidence(derived)]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline);
    await plainRequest(pipeline);
    expect(client.posts).toHaveLength(2);
  });

  // An Active Value that is not sealed, as a call with a License Key valid
  // for Human Confidence gets, is not a sealed result, and nor is a Value
  // in another letter case, or a null or blank Value.
  test.each([
    ['an unsealed Active Value',
      { humanconfidence: 'High', humanconfidencesource: 'Active' }],
    ['an unsealed Passive Value',
      { humanconfidence: 'Low', humanconfidencesource: 'Passive' }],
    ['High in another letter case', { humanconfidence: 'hIGH' }],
    ['Medium in lowercase', { humanconfidence: 'medium' }],
    ['a null Value', {
      humanconfidence: null,
      humanconfidencenullreason: 'No Human Confidence for this request.'
    }],
    ['a blank Value', { humanconfidence: ' ' }],
    ['a Value of white space only', {
      humanconfidence: String.fromCodePoint(0x85, 0xA0, 0x3000, 0x09)
    }]
  ])('stores and serves %s', async (name, derived) => {
    const client = new IterationsClient([withConfidence(derived)]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline);
    await plainRequest(pipeline);
    expect(client.posts).toHaveLength(1);
  });

  test('neither stores nor serves the browser tests', async () => {
    const client = new IterationsClient([{
      browserderived: { q7hx2bjavascript: SCRIPT, k2mz9p: SECOND_SCRIPT },
      derived: { humanconfidence: 'Medium', humanconfidencesource: 'Passive' },
      javascriptProperties: ['browserderived.q7hx2bjavascript',
        'browserderived.k2mz9p']
    }]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline);
    await plainRequest(pipeline);
    expect(client.posts).toHaveLength(2);
  });

  test('neither stores nor serves a 51Did', async () => {
    const client = new IterationsClient([{
      fodid: { idprobglobal: 'AQID' },
      javascriptProperties: []
    }]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline);
    await plainRequest(pipeline);
    expect(client.posts).toHaveLength(2);
  });

  // Each name is matched under any prefix and in any case. A request
  // carrying one is not answered from the cache, and its answer is not
  // stored for the next.
  test.each([
    ['query.session-id', 'b7e0d5c4-1f2a-4c3b-9d8e-7f6a5b4c3d2e'],
    ['query.sequence', '2'],
    ['query.ja4', visitor['query.ja4']],
    ['query.h2', visitor['query.h2']],
    ['cookie.Session-Id', 'b7e0d5c4-1f2a-4c3b-9d8e-7f6a5b4c3d2e'],
    ['header.JA4', visitor['query.ja4']],
    ['server.H2', visitor['query.h2']]
  ])('neither stores nor serves a request carrying %s', async (key, value) => {
    const client = new IterationsClient([medium()]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline, { [key]: value });
    // Not stored, so the plain request reaches the cloud and is stored.
    await plainRequest(pipeline);
    expect(client.posts).toHaveLength(2);
    // Not served, though the plain answer is now in the cache.
    await plainRequest(pipeline, { [key]: value });
    expect(client.posts).toHaveLength(3);
  });

  test('still caches a request whose snippet values the cloud lists',
    async () => {
      const client = new IterationsClient([medium()]);
      const pipeline = await buildPlain(client);
      await plainRequest(pipeline, { 'cookie.51D_ScreenPixelsWidth': '1920' });
      await plainRequest(pipeline, { 'cookie.51D_ScreenPixelsWidth': '1920' });
      expect(client.posts).toHaveLength(1);
    });

  test('still serves an answer with nothing made for one visitor from the ' +
    'cache', async () => {
    const client = new IterationsClient([medium()]);
    const pipeline = await buildPlain(client);
    await plainRequest(pipeline);
    await plainRequest(pipeline);
    expect(client.posts).toHaveLength(1);
  });
});
