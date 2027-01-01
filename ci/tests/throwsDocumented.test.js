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

// Each public method that throws says what it throws in a JSDoc @throws tag
// with a type, so an editor shows it, as exception-handling.md lines 17 to 19
// ask. The methods are found by reading the code, so a new one is checked too.
// Only a throw written in the method itself counts, and not one it catches.

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..', '..');

// Folders with no code of ours that a customer calls.
const SKIP = ['node_modules', 'tests', '__tests__', 'examples', 'types',
  'build', 'owid-js', 'derived-properties', 'docs'];

// Classes that only their own package uses.
const INTERNAL = [
  'pipeline/fiftyone.pipeline.agentsignature/fetcher.js Fetcher',
  'pipeline/fiftyone.pipeline.core/elementData.js Handle'
];

const codeFiles = (folder) => fs.readdirSync(folder, { withFileTypes: true })
  .flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      return SKIP.includes(entry.name) ? [] : codeFiles(full);
    }
    return entry.name.endsWith('.js') ? [full] : [];
  });

// Whether the method has a throw that leaves it.
const throwsOut = (method) => {
  let found = false;
  const visit = (node, caught) => {
    if (node !== method && ts.isFunctionLike(node)) {
      return;
    }
    if (ts.isThrowStatement(node) && !caught) {
      found = true;
    }
    if (ts.isTryStatement(node)) {
      visit(node.tryBlock, caught || node.catchClause !== undefined);
      if (node.catchClause) visit(node.catchClause, caught);
      if (node.finallyBlock) visit(node.finallyBlock, caught);
      return;
    }
    ts.forEachChild(node, (child) => visit(child, caught));
  };
  visit(method, false);
  return found;
};

// The public methods in the text that throw, each with whether it says so.
const throwing = (file, text) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.ES2020, true);
  const methods = [];
  const visit = (node) => {
    if (ts.isClassLike(node)) {
      const className = node.name ? node.name.text : '(no name)';
      for (const member of node.members) {
        const name = ts.isConstructorDeclaration(member)
          ? 'constructor'
          : member.name && member.name.getText();
        if (!member.body || name.startsWith('_') || name.startsWith('#') ||
          INTERNAL.includes(`${file} ${className}`) || !throwsOut(member)) {
          continue;
        }
        methods.push({
          name: `${file} ${className}.${name}`,
          documented: ts.getJSDocTags(member).some((tag) =>
            tag.tagName.text === 'throws' &&
            /^@throws \{[^}]+\}/.test(tag.getText()))
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return methods;
};

test.each(require('../../package.json').workspaces)(
  'each method of %s that throws says what it throws', (folder) => {
    const undocumented = codeFiles(path.join(ROOT, folder))
      .flatMap((file) => throwing(
        path.relative(ROOT, file).split(path.sep).join('/'),
        fs.readFileSync(file, 'utf8')))
      .filter((method) => !method.documented)
      .map((method) => method.name);
    expect(undocumented).toEqual([]);
  });

test('a throw is found, and one the method catches is not', () => {
  const found = throwing('a.js', `class A {
    bare () { throw new Error('x'); }
    /** @throws when it fails */
    untyped () { if (this.b) { throw new Error('x'); } }
    /** @throws {Error} when it fails */
    typed () { throw new Error('x'); }
    again () { try { this.b(); } catch (e) { throw e; } }
    caught () { try { throw new Error('x'); } catch (e) { return e; } }
    later () { return () => { throw new Error('x'); }; }
    _own () { throw new Error('x'); }
  }`);
  expect(found).toEqual([
    { name: 'a.js A.bare', documented: false },
    { name: 'a.js A.untyped', documented: false },
    { name: 'a.js A.typed', documented: true },
    { name: 'a.js A.again', documented: false }
  ]);
});
