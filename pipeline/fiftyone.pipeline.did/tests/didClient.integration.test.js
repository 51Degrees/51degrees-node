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

// Live tests against the cloud. They run once for each resource key that
// is set, with the license of the same account where there is one, and
// fail rather than skip when no resource key is set, and when a key gets
// an answer without the 51Did a test needs. The key names are in
// liveCloudKeys.js. The endpoint follows _51DEGREES_CLOUD_ENDPOINT as the
// client does.

const {
  FodId, DidClient, ContextResult, SignatureResult, DidNotSupportedError,
  Usage, IdType
} = require('../index');
const keys = require('./liveCloudKeys');

const runs = keys.runs();

const noKey = keys.noKeyMessage(
  keys.KEY_PAIRS.map((pair) => pair.resourceKey), 'FODid',
  'FODiD.IdProbGlobal and FODiD.IdProbLic for each usage, which for the ' +
  'marketing usages also needs the CloudV5FODiD product', true);

// A run with no key fails, and so does a license whose resource key is
// missing, because its licensed redeem would be left out.
test('a resource key is set, and each license has its resource key', () => {
  if (runs.length === 0) {
    throw new Error(noKey);
  }
  expect(keys.unpairedLicences()).toEqual([]);
});

// The tests, for one resource key and its license.
const cloudTests = ({ resourceKey, licenceKey }) => {
  jest.setTimeout(30000);

  let client;
  let fodId;

  beforeAll(async () => {
    client = new DidClient({ resourceKey, licenseKey: licenceKey });
    // Created through the json endpoint, as a page or the cloud request
    // engine would, asking for the global probabilistic identifier.
    const url = client.endpoint + 'json?resource=' +
      encodeURIComponent(resourceKey) +
      '&id.usage=non-marketing&values=FODiD.IdProbGlobal';
    const response = await fetch(url, {
      headers: { 'User-Agent': 'fiftyone.pipeline.did tests' }
    });
    const body = await response.text();
    if (response.status !== 200) {
      throw new Error(`json answered HTTP ${response.status}: ${body}`);
    }
    const fodid = JSON.parse(body).fodid;
    if (!fodid || typeof fodid.idprobglobal !== 'string') {
      throw new Error(keys.missingMessage(
        'a 51Did for id.usage=non-marketing',
        fodid && fodid.idprobglobalnullreason, 'FODid'));
    }
    fodId = FodId.fromBase64(fodid.idprobglobal);
  });

  // A host that answers the redeem endpoint with 404 does not offer the
  // creator context. The production cloud service offers it, so that is a
  // configuration to report rather than something to pass over.
  const noCreatorContext = () => new Error('The host at ' +
    client.endpoint + ' does not offer the creator context, which the ' +
    'production cloud service does. Leave _51DEGREES_CLOUD_ENDPOINT unset, ' +
    'or set it to a host that offers the creator context.');

  test('parses, verifies offline and verifies through the cloud', async () => {
    expect(fodId.version).toBe(3);
    expect(fodId.date).toBeGreaterThan(0);
    const key = await client.publicKeyFor(fodId);
    expect(key).not.toBeNull();
    expect(key.publicKey).toMatch(/BEGIN PUBLIC KEY/);
    await expect(client.verifySignature(fodId)).resolves.toBe(true);
    await expect(client.verify(fodId)).resolves.toBe(true);
    // The URL-safe form is accepted by the cloud too.
    await expect(client.verify(fodId.asBase64Url())).resolves.toBe(true);
  });

  test('redeem with a garbage result answers unreadable with 200', async () => {
    let result;
    try {
      result = await client.redeem(fodId, 'not-a-sealed-result', 'challenge');
    } catch (error) {
      if (error instanceof DidNotSupportedError) {
        throw noCreatorContext();
      }
      throw error;
    }
    expect(result.statusCode).toBe(200);
    expect(result.context).toBe(ContextResult.UNREADABLE);
  });
  // The versioned Model Terms for Marketing document a marketing 51Did is
  // created under. Written out here rather than read from the package,
  // because a test that asked the package what it expects would agree with
  // itself whatever the package said. The literal is what a receiver has to
  // be able to fetch.
  const MODEL_TERMS_FOR_MARKETING_2 = 'https://m4ow.uk/mtm/2.txt';

  // Each id.usage the service offers, the usage this package must answer
  // with, and the terms the identifier must carry. A non-marketing
  // identifier may not reach a demand source at all, so there is nothing
  // for a receiver to agree to and it states no terms.
  const usages = [
    ['non-marketing', Usage.NON_MARKETING, null],
    ['standard', Usage.STANDARD, MODEL_TERMS_FOR_MARKETING_2],
    ['personalized', Usage.PERSONALIZED, MODEL_TERMS_FOR_MARKETING_2]
  ];

  // IAB TCF v2 consent strings, and the usage the service must derive from
  // each without the caller stating one. The first grants all twelve
  // purposes, the second the Appendix 1 standard set of 1, 2, 7, 8 and 11.
  // These are the strings the cloud's own IabTcfElement tests use, repeated
  // here rather than shared, for the same reason as the address above.
  const consentStrings = [
    ['AAAAAAAAAAAAAAAAAAAAAAAAAP_w', Usage.PERSONALIZED, 'personalized'],
    ['AAAAAAAAAAAAAAAAAAAAAAAAAMMg', Usage.STANDARD, 'standard']
  ];

  // Asks the json endpoint for a 51Did with the given query fragment and
  // returns every identifier it answered with. When there is none it fails,
  // naming the product a key needs. An answer with no fodid element at all
  // is a key without the FODid product. One with the element but no
  // marketing identifier is a key without the CloudV5FODiD product.
  const identifiersFor = async (fragment, label, marketing) => {
    const url = client.endpoint + 'json?resource=' +
      encodeURIComponent(resourceKey) + '&' + fragment +
      '&values=FODiD.IdProbGlobal&values=FODiD.IdProbLic';
    const response = await fetch(url, {
      headers: { 'User-Agent': 'fiftyone.pipeline.did tests' }
    });
    const body = await response.text();
    if (response.status !== 200) {
      throw new Error(`json answered HTTP ${response.status}: ${body}`);
    }
    const fodid = JSON.parse(body).fodid;
    const identifiers = ['idprobglobal', 'idproblic']
      .map((name) => fodid ? fodid[name] : undefined)
      .filter((value) => typeof value === 'string' && value.length > 0)
      .map((value) => FodId.fromBase64(value));
    if (identifiers.length === 0) {
      throw new Error(keys.missingMessage('a 51Did for ' + label,
        fodid && (fodid.idprobglobalnullreason || fodid.idproblicnullreason),
        fodid && marketing ? 'CloudV5FODiD' : 'FODid'));
    }
    return identifiers;
  };

  // Every field the flags byte carries, plus the terms, read through the
  // accessors rather than by masking. The usage values are cumulative,
  // being 001, 011 and 111, so a caller masking the byte for the
  // non-marketing bit reads every marketing identifier as non-marketing.
  // The label travels into the expectation so a failure names which
  // identifier it was.
  const assertAligned = (label, id, usage, terms, indirect) => {
    expect({ label, usage: id.usage }).toEqual({ label, usage });
    expect({ label, indirect: id.usageIsIndirect })
      .toEqual({ label, indirect });
    expect({ label, terms: id.terms }).toEqual({ label, terms });
    expect({ label, type: id.type })
      .toEqual({ label, type: IdType.PROBABILISTIC });
  };

  // Only a marketing usage carries a terms address, so only a marketing
  // identifier shows that the service wrote the byte. A non-marketing one
  // states no terms either way, which is the same answer a service
  // predating the Terms release would give.
  test('every usage reads back the terms and flags the service wrote',
    async () => {
      let checked = 0;
      for (const [name, usage, terms] of usages) {
        const identifiers = await identifiersFor(
          'id.usage=' + encodeURIComponent(name), 'id.usage=' + name,
          terms !== null);
        identifiers.forEach((id, index) => {
          assertAligned(`${name}[${index}]`, id, usage, terms, false);
        });
        if (terms !== null) {
          checked += identifiers.length;
        }
      }
      console.log(`Terms checked on ${checked} marketing identifier(s).`);
    });

  test('a consent string sets the usage is indirect bit', async () => {
    let proven = 0;
    for (const [tcString, usage, usageName] of consentStrings) {
      // No id.usage is sent. A stated usage wins over a consent string, so
      // sending one would leave the bit clear and prove the opposite. A
      // consent string granting a marketing usage produces a marketing
      // identifier, so the terms travel with it too.
      const identifiers = await identifiersFor(
        'tcstring=' + encodeURIComponent(tcString),
        `the consent string granting the ${usageName} usage`, true);
      identifiers.forEach((id, index) => {
        assertAligned(`consent/${usage}[${index}]`, id, usage,
          MODEL_TERMS_FOR_MARKETING_2, true);
      });
      proven += identifiers.length;
    }
    console.log(`Usage is indirect read on ${proven} identifier(s).`);
  });

  // A browser as the service judges one, and a second whose browser and
  // platform differ, so the verdict names every factor.
  const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
    'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

  // What the 51Degrees client script collects and sends. The service
  // creates no 51Did for a browser until all of these have reported.
  const SNIPPETS = {
    '51D_ScreenPixelsHeight': '1080',
    '51D_ScreenPixelsWidth': '1920',
    '51D_PixelRatio': '1',
    '51D_GetHighEntropyValues':
      'eyJicmFuZHMiOlt7ImJyYW5kIjoiQ2hyb21pdW0iLCJ2ZXJzaW9uIjoiMTQwIn1d' +
      'LCJwbGF0Zm9ybSI6IldpbmRvd3MiLCJwbGF0Zm9ybVZlcnNpb24iOiIxNS4wLjAifQ',
    '51D_ThirdPartyCookiesEnabled': 'true',
    '51D_ProfileIds': '0',
    '51D_IsVisible': 'true',
    '51D_HasWebDriver': 'false'
  };

  // The factors a readable verdict reports, written out for the same
  // reason as the terms address above.
  const FACTORS = [
    'transport', 'device', 'browserip', 'connectionip', 'asn',
    'platformname', 'platformversion', 'browsername', 'browserversion'
  ];

  const browserGet = async (path, query, userAgent) => {
    const url = client.endpoint + path + '?' +
      new URLSearchParams(Object.assign({}, SNIPPETS, query));
    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent }
    });
    const body = await response.text();
    return { status: response.status, body };
  };

  test('redeem of a sealed result reads the verdict with a license key',
    async () => {
      // Created as a page creates it. Non-marketing, so every key with the
      // FODid product is entitled to it and the pass without a license key
      // runs too. The call names the 51Did alone.
      const page = {
        resource: resourceKey,
        'id.usage': 'non-marketing',
        values: 'FODiD.IdProbGlobal'
      };
      // A browser's first call with a key that lists HumanConfidence is
      // given the browser tests and no 51Did. The page's next call carries
      // their answer, the sealed HumanConfidence, as 51D_BTDone.
      const tested = await browserGet('json', page, CHROME);
      expect({ status: tested.status, body: tested.body })
        .toEqual({ status: 200, body: tested.body });
      const held = JSON.parse(tested.body);
      const sealedHc = held.derived && held.derived.humanconfidence;
      if (typeof sealedHc !== 'string' || !/^[A-Za-z0-9_-]{40,}$/.test(sealedHc)) {
        throw new Error(keys.missingMessage(
          'a sealed derived.humanconfidence on the first call',
          undefined, 'HumanConfidence'));
      }
      expect(held.fodid).toBeDefined();
      expect(held.fodid.idprobglobal).toBeNull();
      expect(held.fodid.idprobglobalnullreason).toMatch(new RegExp(
        '^Can not form IdProbGlobal\\. The browser test answers have not ' +
        'come back yet'));
      const created = await browserGet('json', Object.assign({
        '51D_BTDone': sealedHc
      }, page), CHROME);
      expect({ status: created.status, body: created.body })
        .toEqual({ status: 200, body: created.body });
      const fodid = JSON.parse(created.body).fodid;
      if (!fodid || typeof fodid.idprobglobal !== 'string') {
        throw new Error(keys.missingMessage(
          'a 51Did for id.usage=non-marketing',
          fodid && fodid.idprobglobalnullreason, 'FODid'));
      }
      expect(fodid.idprobglobalnullreason).toBeUndefined();

      // The call a page makes, here from another browser.
      const sealed = await browserGet(
        'id/verify-context/' + encodeURIComponent(resourceKey),
        { '51did': fodid.idprobglobal }, SAFARI);
      if (sealed.status === 404) {
        throw noCreatorContext();
      }
      expect({ status: sealed.status, body: sealed.body })
        .toEqual({ status: 200, body: sealed.body });
      const answer = JSON.parse(sealed.body);
      if (typeof answer.result !== 'string') {
        throw new Error('verify-context answered without a sealed result, ' +
          'so the host holds no context secret: ' + sealed.body);
      }

      const result = await client.redeem(fodid.idprobglobal, answer.result);
      expect(result.statusCode).toBe(200);
      if (!licenceKey) {
        // Only a license key of the resource key's account opens it.
        expect(result.context).toBe(ContextResult.UNREADABLE);
        console.log('Redeemed without a license key: ' + result.raw);
        return;
      }
      expect({ context: result.context, raw: result.raw })
        .not.toEqual({ context: ContextResult.UNREADABLE, raw: result.raw });
      expect(result.signature).toBe(SignatureResult.VERIFIED);
      expect(Object.keys(result.factors || {}).sort())
        .toEqual([...FACTORS].sort());
      console.log('Redeemed with a license key: ' + result.raw);
    });
};

for (const run of runs) {
  describe(`DidClient against the cloud with ${run.name}`,
    () => cloudTests(run));
}
