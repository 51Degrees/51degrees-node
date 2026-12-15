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

// The request to the cloud service carries only the Evidence that the usage
// sharing specification shares, or that a Flow Element in the Pipeline
// accepts, as the Processing section of cloud-request-engine.md sets out.
// Each test posts to a stand-in for the cloud service, so no network is
// touched and no key is used.

const {
  PipelineBuilder,
  FlowElement,
  BasicListEvidenceKeyFilter
} = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');

const RESOURCE = 'AAAAAAAAAAAA';

// The keys the stand-in lists in its evidencekeys answer.
const LISTED = ['header.user-agent', 'query.user-agent', 'query.id.email'];

/**
 * A request client that keeps the body of each post.
 */
class RecordingClient extends MockRequestClient {
  constructor (options) {
    super(options);
    this.posts = [];
  }

  post (url, content, origin) {
    this.posts.push({ url, content });
    return super.post(url, content, origin);
  }
}

/**
 * An element that accepts the keys it is given and does nothing else.
 */
class AcceptingElement extends FlowElement {
  constructor (keys) {
    super({
      dataKey: 'accepting',
      evidenceKeyFilter: new BasicListEvidenceKeyFilter(keys)
    });
  }

  processInternal () {}
}

/**
 * Builds a Pipeline of the engine over the stand-in, and an element that
 * accepts the keys given, adds the Evidence, processes it and gives back
 * the values the one post carried.
 *
 * @param {object} evidence the Evidence keys and values to add
 * @param {Array<string>} [accepted] the keys the other element accepts
 * @returns {Promise<Array<string>>} the values the request carried
 */
async function sentValues (evidence, accepted = ['query.accepted']) {
  const client = new RecordingClient({ keys: LISTED });
  const engine = new CloudRequestEngine({
    resourceKey: RESOURCE,
    requestClient: client
  });
  const pipeline = new PipelineBuilder({
    addJavaScriptBuilder: false,
    useSetHeaderProperties: false
  }).add(new AcceptingElement(accepted)).add(engine).build();
  await engine.ready();
  const flowData = pipeline.createFlowData();
  for (const [key, value] of Object.entries(evidence)) {
    flowData.evidence.add(key, value);
  }
  await flowData.process();
  expect(client.posts).toHaveLength(1);
  return Object.values(client.posts[0].content).map(String);
}

describe('the request to the cloud service', () => {
  test.each([
    ['query.field'],
    ['Query.Field'],
    ['cookie.name'],
    ['Cookie.Name'],
    ['header.cookie'],
    ['Header.Cookie'],
    ['server.header.cookie'],
    ['request-query'],
    ['server.request-query'],
    ['Server.Request-Query'],
    ['request-path'],
    ['server.request-path']
  ])('leaves out %s, which usage sharing does not share', async (key) => {
    const sent = await sentValues({
      'header.user-agent': 'a browser',
      [key]: 'left-out'
    });

    expect(sent).toContain('a browser');
    expect(sent).not.toContain('left-out');
  });

  test.each([
    ['header.x-field'],
    ['cookie.51D_field'],
    ['cookie.51d_other'],
    ['query.51D_field'],
    ['query.accepted'],
    ['query.user-agent'],
    ['session.visits']
  ])('carries %s, which usage sharing shares or an element accepts',
    async (key) => {
      const sent = await sentValues({ [key]: 'kept' });

      expect(sent).toContain('kept');
    });

  test.each([
    ['id.email'],
    ['ID.Salt'],
    ['header.id.email'],
    ['Header.ID.Salt'],
    ['server.id.email'],
    ['query.id.salt']
  ])('leaves out %s where no element accepts it', async (key) => {
    const sent = await sentValues({ [key]: 'left-out' });

    expect(sent).not.toContain('left-out');
  });

  test.each([
    ['Query.ID.Email'],
    ['header.id.salt'],
    ['server.id.email'],
    ['id.salt']
  ])('carries %s where an element accepts it', async (key) => {
    const sent = await sentValues({ [key]: 'kept' },
      ['header.id.salt', 'server.id.email', 'id.salt']);

    expect(sent).toContain('kept');
  });
});

// A web request through the default Pipeline, which holds the JavaScript
// Builder, reaches the cloud service with only what the rules let through.
test('a web request through the default Pipeline carries only what the ' +
  'rules let through', async () => {
  const client = new RecordingClient({ keys: LISTED });
  const engine = new CloudRequestEngine({
    resourceKey: RESOURCE,
    requestClient: client
  });
  const pipeline = new PipelineBuilder().add(engine).build();
  await engine.ready();
  const flowData = pipeline.createFlowData();
  flowData.evidence.addFromRequest({
    method: 'POST',
    url: '/page?field=query-left-out&51D_field=query-kept',
    headers: {
      'user-agent': 'a browser',
      'x-field': 'header-kept',
      'content-type': 'application/x-www-form-urlencoded',
      cookie: 'name=cookie-left-out; 51D_name=cookie-kept'
    },
    body: 'posted=posted-left-out',
    connection: {}
  });
  await flowData.process();

  expect(client.posts).toHaveLength(1);
  const sent = Object.values(client.posts[0].content).map(String);
  for (const kept of ['a browser', 'header-kept', 'query-kept',
    'cookie-kept']) {
    expect(sent).toContain(kept);
  }
  for (const leftOut of ['query-left-out', 'posted-left-out',
    'cookie-left-out']) {
    expect(sent.some((value) => value.includes(leftOut))).toBe(false);
  }
});
