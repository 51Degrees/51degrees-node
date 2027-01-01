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

const { parseSignatureAgents } = require('../signatureAgent');

const DIRECTORY_PATH = '/.well-known/http-message-signatures-directory';

describe('Signature-Agent directory members', () => {
  test('a directory member resolves to the well-known path on its origin', () => {
    const agents = parseSignatureAgents('agent1="https://Signer.Example.com"', true);
    expect(agents).toHaveLength(1);
    expect(agents[0].label).toBe('agent1');
    expect(agents[0].value).toBe('https://Signer.Example.com');
    expect(agents[0].agentType).toBe('directory');
    // The origin is serialised in lower case, as a URL origin is.
    expect(agents[0].keyUrl).toBe(
      'https://signer.example.com' + DIRECTORY_PATH);
    expect(agents[0].inlineDirectory).toBeNull();
  });

  test('a directory member keeps a non-default port on its origin', () => {
    const agents = parseSignatureAgents('a="https://signer.example:8443"', true);
    expect(agents[0].keyUrl).toBe(
      'https://signer.example:8443' + DIRECTORY_PATH);
  });

  test('a directory member must be a bare https origin', () => {
    for (const header of [
      'a="https://signer.example/keys"',
      'a="https://signer.example/?"',
      'a="https://signer.example/#"',
      'a="https://user@signer.example"',
      'a="http://signer.example"',
      'a="https://signer.example";type=other',
      'a=("https://signer.example")'
    ]) {
      expect(parseSignatureAgents(header, true)).toBeNull();
    }
  });
});

describe('Signature-Agent member types', () => {
  test('a type is read as a String or a Token', () => {
    for (const type of ['directory', '"directory"']) {
      const agents = parseSignatureAgents(
        `a="https://signer.example";type=${type}`, true);
      expect(agents[0].agentType).toBe('directory');
    }
  });

  // The type defaults to directory only where the parameter is absent, so a
  // type that is there and is not one of the three makes the header unreadable.
  for (const type of ['=""', '=5', '=1.5', '=?1', '=?0', '=:AA==:', '']) {
    test(`a member with the parameter ;type${type} is unreadable`, () => {
      expect(parseSignatureAgents(
        `a="https://signer.example";type${type}`, true)).toBeNull();
      expect(parseSignatureAgents(
        `"https://signer.example";type${type}`, true)).toBeNull();
    });
  }
});

describe('Signature-Agent jwks_uri and cimd members', () => {
  test('a jwks_uri member is fetched exactly as it is given', () => {
    const agents = parseSignatureAgents(
      'a="https://signer.example/k?x=1";type=jwks_uri', true);
    expect(agents[0].agentType).toBe('jwks_uri');
    expect(agents[0].keyUrl).toBe('https://signer.example/k?x=1');
    expect(agents[0].inlineDirectory).toBeNull();
  });

  test('a cimd member is fetched exactly as it is given', () => {
    const agents = parseSignatureAgents(
      'a="https://signer.example/card";type=cimd', true);
    expect(agents[0].agentType).toBe('cimd');
    expect(agents[0].keyUrl).toBe('https://signer.example/card');
  });

  test('a jwks_uri member over plain http is unreadable', () => {
    expect(parseSignatureAgents(
      'a="http://signer.example/k";type=jwks_uri', true)).toBeNull();
  });
});

describe('Signature-Agent legacy and inner-list forms', () => {
  test('the older bare string form is read only where it is allowed', () => {
    const agents = parseSignatureAgents(' "https://signer.example"', true);
    expect(agents).toHaveLength(1);
    expect(agents[0].label).toBe('');
    expect(agents[0].keyUrl).toBe('https://signer.example' + DIRECTORY_PATH);
    expect(parseSignatureAgents('"https://signer.example"', false)).toBeNull();
  });

  test('an inner-list member makes the whole header unreadable', () => {
    expect(parseSignatureAgents('a=("https://signer.example")', true)).toBeNull();
  });

  test('one unreadable member makes the whole header unreadable', () => {
    expect(parseSignatureAgents(
      'a="https://a.example", b="http://b.example"', true)).toBeNull();
  });
});

describe('Signature-Agent inline directories', () => {
  test('an inline base64 directory with the directory media type decodes', () => {
    const header =
      'a="data:application/http-message-signatures-directory+json;base64,e30="';
    const agents = parseSignatureAgents(header, true);
    expect(agents[0].inlineDirectory.equals(Buffer.from('{}'))).toBe(true);
    expect(agents[0].keyUrl).toBeNull();
  });

  test('an inline directory without the directory media type is unreadable', () => {
    expect(parseSignatureAgents('a="data:,%7B%7D"', true)).toBeNull();
    expect(parseSignatureAgents(
      'a="data:text/plain,hello"', true)).toBeNull();
  });

  test('the media type of an inline directory is matched whole', () => {
    const type = 'data:application/http-message-signatures-directory+json';
    expect(parseSignatureAgents(`a="${type}2;base64,e30="`, true)).toBeNull();
    for (const metadata of [';charset=utf-8;base64', ';BASE64']) {
      expect(parseSignatureAgents(`a="${type}${metadata},e30="`, true)).not.toBeNull();
    }
  });

  test('an inline directory has no space beside its media type', () => {
    const type = 'application/http-message-signatures-directory+json';
    for (const metadata of [` ${type}`, `${type} `, `${type} ;base64`]) {
      expect(parseSignatureAgents(`a="data:${metadata},e30="`, true)).toBeNull();
    }
    expect(parseSignatureAgents(`a=" data:${type},e30="`, true)).toBeNull();
  });

  test('an inline base64 directory carries its padding', () => {
    const read = (text) => parseSignatureAgents(
      'a="data:application/http-message-signatures-directory+json;base64,' +
      `${text}"`, true);
    expect(read('YQ==')[0].inlineDirectory.toString()).toBe('a');
    for (const text of ['YQ', 'YQ=', 'YQ===', 'Y Q==']) {
      expect(read(text)).toBeNull();
    }
  });

  test('an inline directory on a jwks_uri member is unreadable', () => {
    const header =
      'a="data:application/http-message-signatures-directory+json;base64,e30=";' +
      'type=jwks_uri';
    expect(parseSignatureAgents(header, true)).toBeNull();
  });
});

describe('A Signature-Agent address is read as it is written', () => {
  // The address as a String, with each backslash escaped.
  const parse = (address, type = '') => parseSignatureAgents(
    `a="${address.replace(/\\/g, '\\\\')}"${type}`, true);
  const TYPES = ['', ';type=jwks_uri', ';type=cimd'];

  test.each([
    ['a backslash for each slash', 'https:\\\\agent.example'],
    ['a backslash at the end', 'https://agent.example\\'],
    ['a space in front', ' https://agent.example'],
    ['a space at the end', 'https://agent.example '],
    ['no slashes', 'https:agent.example'],
    ['one slash', 'https:/agent.example'],
    ['three slashes', 'https:///agent.example'],
    ['a brace in the host', 'https://agent.exam{ple'],
    ['a host that is a dot', 'https://.'],
    ['an empty label', 'https://agent..example'],
    ['an empty first label', 'https://.agent.example'],
    ['two dots at the end', 'https://agent.example..'],
    ['a label that starts with a hyphen', 'https://-a.example'],
    ['a later label that starts with a hyphen', 'https://a.-b.example'],
    ['a label that starts with an underscore', 'https://_a.example'],
    ['a later label that starts with an underscore', 'https://a._b'],
    ['a label of 64 characters', 'https://' + 'a'.repeat(64) + '.example'],
    ['a last label of 64 characters', 'https://agent.' + 'a'.repeat(64)],
    ['a percent-encoded letter in the host', 'https://a%67ent.example'],
    ...[..."*()=;,+~!'$&"].map((character) =>
      [`${character} in the host`, `https://a${character}b.example`]),
    ['a zone id', 'https://[fe80::1%25eth0]'],
    ['a zone id with no encoding', 'https://[fe80::1%eth0]'],
    ['an address in brackets that is not IPv6', 'https://[1.2.3.4]'],
    ['a port over 65535', 'https://agent.example:65536'],
    ['two user parts', 'https://a@b@agent.example']
  ])('%s makes the header unreadable', (name, address) => {
    for (const type of TYPES) {
      expect(parse(address, type)).toBeNull();
    }
  });

  test.each([
    'https://agent.example/a|b', 'https://agent.example/%',
    'https://agent.example/%4', 'https://agent.example/a?b=%zz',
    'https://agent.example/a?b=^', 'https://agent.example/a#b#c',
    'https://agent.example/a[1]', 'https://a|b@agent.example/a'
  ])('%s is not a URI, so the header is unreadable', (address) => {
    for (const type of TYPES) {
      expect(parse(address, type)).toBeNull();
    }
  });

  test.each([
    'https://agent.example.', 'https://a', 'https://agent-.example',
    'https://agent_1.example', 'https://a_', 'https://xn--a.example',
    'https://127.1', 'https://0x7f.1', 'https://1.2.3.4.5', 'https://1.2.3.256',
    'https://agent.example.1:8443', 'https://[::1]', 'https://[::ffff:8.8.8.8]',
    'https://agent.example:', 'https://agent.example:0', 'https://agent.example:65535',
    'https://' + 'a'.repeat(63) + '.example', 'https://' + 'a.'.repeat(200) + 'b'
  ])('%s is read', (address) => {
    for (const type of TYPES) {
      const [agent] = parse(address, type);
      expect(agent.value).toBe(address);
      expect(agent.keyUrl.startsWith('https://')).toBe(true);
    }
  });

  test('a host a URL parser cannot read is kept in lower case', () => {
    expect(parse('HTTPS://Agent.256/')[0].keyUrl)
      .toBe('https://agent.256' + DIRECTORY_PATH);
  });

  test('a jwks_uri or cimd address may use every character of a URI', () => {
    const address = "https://u:p@agent.example:8443/a-._~!$&'()*+,;=:@%2F/b?c/?d#e/?f";
    for (const type of TYPES.slice(1)) {
      expect(parse(address, type)[0].keyUrl).toBe(address);
    }
  });

  test.each([
    'https://@agent.example', 'https://:@agent.example',
    'https://agent.example/.', 'https://agent.example/..',
    'https://agent.example/a/..', 'https://agent.example/%2e'
  ])('%s is not a bare origin', (address) => {
    expect(parse(address)).toBeNull();
  });

  test('an origin is read with or without the path /, in any case', () => {
    for (const address of [
      'https://agent.example', 'https://agent.example/', 'HTTPS://Agent.Example:443'
    ]) {
      expect(parse(address)[0].keyUrl).toBe('https://agent.example' + DIRECTORY_PATH);
    }
    expect(parse('https://agent.example/a/../keys?b#c', ';type=jwks_uri')[0].keyUrl)
      .toBe('https://agent.example/a/../keys?b#c');
  });
});
