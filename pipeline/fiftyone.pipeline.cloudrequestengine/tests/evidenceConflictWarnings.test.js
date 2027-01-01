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

// One name under several prefixes is sent once. Where the evidence that
// replaces a value is not query evidence, a warning names its key and the
// other keys of that name, in any letter case, with License Keys,
// transactions, and sealed results left out.

const { PipelineBuilder } = require('fiftyone.pipeline.core');
const CloudRequestEngine = require('../cloudRequestEngine');
const MockRequestClient = require('./classes/mockRequestClient');
const AcceptEveryKeyElement = require('./classes/acceptEveryKeyElement');

const cases = [
  {
    name: 'names that each come under their own prefix',
    evidence: [
      ['header.a', '1'],
      ['cookie.51D_b', '2'],
      ['server.c', '3'],
      ['query.51D_d', '4']
    ],
    sent: [
      ['c', '3'],
      ['51D_b', '2'],
      ['a', '1'],
      ['51D_d', '4']
    ],
    warnings: []
  },
  {
    name: 'a name under header and cookie',
    evidence: [
      ['header.51D_a', 'first'],
      ['cookie.51D_a', 'second'],
      ['server.b', 'third']
    ],
    sent: [
      ['b', 'third'],
      ['51D_a', 'first']
    ],
    warnings: [
      "WARNING: 'header.51D_a' evidence conflicts with cookie.51D_a"
    ]
  },
  {
    name: 'names that each come under cookie and header',
    evidence: [
      ['cookie.51D_one', 'cookie one'],
      ['cookie.51D_two', 'cookie two'],
      ['cookie.51D_three', 'cookie three'],
      ['cookie.51D_four', 'cookie four'],
      ['header.51D_one', 'header one'],
      ['header.51D_two', 'header two'],
      ['header.51D_three', 'header three'],
      ['header.51D_four', 'header four']
    ],
    sent: [
      ['51D_one', 'header one'],
      ['51D_two', 'header two'],
      ['51D_three', 'header three'],
      ['51D_four', 'header four']
    ],
    warnings: [
      "WARNING: 'header.51D_one' evidence conflicts with cookie.51D_one",
      "WARNING: 'header.51D_two' evidence conflicts with cookie.51D_two",
      "WARNING: 'header.51D_three' evidence conflicts with cookie.51D_three",
      "WARNING: 'header.51D_four' evidence conflicts with cookie.51D_four"
    ]
  },
  {
    name: 'a name under server, cookie, and header',
    evidence: [
      ['server.51D_a', 'server'],
      ['cookie.51D_a', 'cookie'],
      ['header.51D_a', 'header']
    ],
    sent: [
      ['51D_a', 'header']
    ],
    warnings: [
      "WARNING: 'cookie.51D_a' evidence conflicts with server.51D_a, " +
        'header.51D_a',
      "WARNING: 'header.51D_a' evidence conflicts with server.51D_a, " +
        'cookie.51D_a'
    ]
  },
  {
    name: 'a name under query, server, cookie, and header',
    evidence: [
      ['query.51D_a', 'query'],
      ['server.51D_a', 'server'],
      ['cookie.51D_a', 'cookie'],
      ['header.51D_a', 'header']
    ],
    sent: [
      ['51D_a', 'query']
    ],
    warnings: [
      "WARNING: 'cookie.51D_a' evidence conflicts with query.51D_a, " +
        'server.51D_a, header.51D_a',
      "WARNING: 'header.51D_a' evidence conflicts with query.51D_a, " +
        'server.51D_a, cookie.51D_a'
    ]
  },
  {
    name: 'a name under prefixes other than query, header, and cookie',
    evidence: [
      ['zebra.n', 'z'],
      ['apple.n', 'a'],
      ['location.n', 'l'],
      ['fiftyone.n', 'f']
    ],
    sent: [
      ['n', 'f']
    ],
    warnings: [
      "WARNING: 'apple.n' evidence conflicts with zebra.n, location.n, " +
        'fiftyone.n',
      "WARNING: 'location.n' evidence conflicts with zebra.n, apple.n, " +
        'fiftyone.n',
      "WARNING: 'fiftyone.n' evidence conflicts with zebra.n, apple.n, " +
        'location.n'
    ]
  },
  {
    name: 'names in different letter cases',
    evidence: [
      ['Header.51D_Name', 'header'],
      ['cookie.51d_nAME', 'cookie'],
      ['SERVER.51D_NAME', 'server']
    ],
    sent: [
      ['51D_Name', 'header']
    ],
    warnings: [
      "WARNING: 'cookie.51d_nAME' evidence conflicts with Header.51D_Name, " +
        'SERVER.51D_NAME',
      "WARNING: 'Header.51D_Name' evidence conflicts with cookie.51d_nAME, " +
        'SERVER.51D_NAME'
    ]
  },
  {
    name: 'a name that is part of other keys',
    evidence: [
      ['header.max', '1'],
      ['server.x', '2'],
      ['header.X', '3'],
      ['server.x-other', '4'],
      ['query.51D_x', '5']
    ],
    sent: [
      ['x-other', '4'],
      ['max', '1'],
      ['X', '3'],
      ['51D_x', '5']
    ],
    warnings: [
      "WARNING: 'header.X' evidence conflicts with server.x"
    ]
  },
  {
    name: 'a name that contains the name of another key',
    evidence: [
      ['server.x', '1'],
      ['server.x-other', '2'],
      ['header.x-other', '3']
    ],
    sent: [
      ['x', '1'],
      ['x-other', '3']
    ],
    warnings: [
      "WARNING: 'header.x-other' evidence conflicts with server.x-other"
    ]
  },
  {
    name: 'a name under server and query',
    evidence: [
      ['server.51D_a', 'server'],
      ['query.51D_a', 'query']
    ],
    sent: [
      ['51D_a', 'query']
    ],
    warnings: []
  },
  {
    name: 'names that contain a dot, and keys without a dot',
    evidence: [
      ['header.id.usage', '1'],
      ['server.id.usage', '2'],
      ['plain', '3'],
      ['server.plain', '4']
    ],
    sent: [
      ['plain', '4'],
      ['id.usage', '1']
    ],
    warnings: [
      "WARNING: 'server.plain' evidence conflicts with plain",
      "WARNING: 'header.id.usage' evidence conflicts with server.id.usage"
    ]
  },
  {
    name: 'empty values and empty names',
    evidence: [
      ['header.51D_e', ''],
      ['cookie.51D_e', ''],
      ['header.', '1'],
      ['server.', '2']
    ],
    sent: [
      ['51D_e', ''],
      ['', '1']
    ],
    warnings: [
      "WARNING: 'header.51D_e' evidence conflicts with cookie.51D_e",
      "WARNING: 'header.' evidence conflicts with server."
    ]
  },
  {
    name: 'a License Key given as evidence',
    evidence: [
      ['header.k-EXAMPLEKEY123456', '1'],
      ['server.k-EXAMPLEKEY123456', '2'],
      ['server.license-key', 'EXAMPLEKEY123456']
    ],
    sent: [
      ['license-key', 'EXAMPLEKEY123456'],
      ['k-EXAMPLEKEY123456', '1']
    ],
    warnings: [
      "WARNING: 'header.k-[hidden]' evidence conflicts with " +
        'server.k-[hidden]'
    ]
  },
  {
    name: 'a License Key sent with the request',
    evidence: [
      ['header.k-examplekey123456', '1'],
      ['server.k-examplekey123456', '2'],
      ['query.license', 'EXAMPLEKEY123456|OTHERKEY98765432'],
      ['header.otherkey98765432', '3'],
      ['server.otherkey98765432', '4']
    ],
    sent: [
      ['k-examplekey123456', '1'],
      ['otherkey98765432', '3']
    ],
    warnings: [
      "WARNING: 'header.k-[hidden]' evidence conflicts with " +
        'server.k-[hidden]',
      "WARNING: 'header.[hidden]' evidence conflicts with server.[hidden]"
    ]
  },
  {
    name: "the engine's License Key",
    evidence: [
      ['header.k-ENGINEKEY1234567', '1'],
      ['server.k-ENGINEKEY1234567', '2']
    ],
    sent: [
      ['k-ENGINEKEY1234567', '1']
    ],
    warnings: [
      "WARNING: 'header.k-[hidden]' evidence conflicts with " +
        'server.k-[hidden]'
    ]
  },
  {
    name: 'a License Key parameter in a name',
    evidence: [
      ['header.p?license=ABCDEF&a', '1'],
      ['server.p?license=ABCDEF&a', '2']
    ],
    sent: [
      ['p?license=ABCDEF&a', '1']
    ],
    warnings: [
      "WARNING: 'header.p?license=[hidden]&a' evidence conflicts with " +
        'server.p?license=[hidden]&a'
    ]
  },
  {
    name: 'a transaction in a name',
    evidence: [
      ['header.t-exampletransaction', '1'],
      ['server.t-exampletransaction', '2'],
      ['query.transaction', 'exampletransaction']
    ],
    sent: [
      ['t-exampletransaction', '1'],
      ['transaction', 'exampletransaction']
    ],
    warnings: [
      "WARNING: 'header.t-[hidden]' evidence conflicts with " +
        'server.t-[hidden]'
    ]
  },
  {
    name: 'a sealed result in a name',
    evidence: [
      ['header.s-examplesealed', '1'],
      ['server.s-examplesealed', '2'],
      ['query.humanconfidence', 'examplesealed'],
      ['header.transaction', '5'],
      ['cookie.transaction', '6']
    ],
    sent: [
      ['s-examplesealed', '1']
    ],
    warnings: [
      "WARNING: 'header.s-[hidden]' evidence conflicts with " +
        'server.s-[hidden]'
    ]
  }
];

/**
 * What the engine sends for the evidence given, and what it logs.
 *
 * @param {Array<Array<string>>} evidence keys and values, added in order
 * @returns {{sent: Array<Array<string>>, warnings: string[]}} the names and
 * values sent and the warnings logged, each in order
 */
function contentOf (evidence) {
  const engine = new CloudRequestEngine({
    resourceKey: 'AAAAAAAAAAAA',
    licenseKey: 'ENGINEKEY1234567',
    requestClient: new MockRequestClient()
  });
  const pipeline = new PipelineBuilder()
    .add(new AcceptEveryKeyElement())
    .add(engine)
    .build();
  const warnings = [];
  pipeline.on('warn', (warning) => warnings.push(warning));
  const data = pipeline.createFlowData();
  for (const [key, value] of evidence) {
    data.evidence.add(key, value);
  }
  return { sent: Object.entries(engine.getContent(data)), warnings };
}

test.each(cases.map((each) => [each.name, each]))('%s', (name, each) => {
  expect(contentOf(each.evidence)).toStrictEqual({
    sent: each.sent,
    warnings: each.warnings
  });
});
