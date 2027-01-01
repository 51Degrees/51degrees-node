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

// The published types/*.d.ts files are committed, and nothing writes them
// again before a package is packed, so a name added to the code can be left
// out of them. This writes the types from the code in memory, as npm run tsc
// does, and compares the names each file declares with the committed ones.
//
// The text isn't compared, because the committed files put right some things
// tsc gets wrong, such as an option it takes as required. A name that only the
// committed file has isn't a fault either, as tsc leaves out some it inherits.

const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..', '..');
const TIMEOUT_MS = 180000;

// Files that only their own package loads, so they have no published types.
const INTERNAL_FILES = [
  'pipeline/fiftyone.pipeline.cloudrequestengine/types/hiding.d.ts',
  'pipeline/fiftyone.pipeline.cloudrequestengine/types/humanConfidence.d.ts',
  'pipeline/fiftyone.pipeline.did/types/internal/hiding.d.ts',
  'pipeline/fiftyone.pipeline.did/types/owid-js/v1.d.ts'
];

// How our own elements tell the Cloud Request Engine they read its response
// with getAsync. It isn't documented for anyone else's.
const INTERNAL_NAMES = ['readsLazyPropertiesAsync'];

const packages = require(path.join(ROOT, 'package.json')).workspaces
  .filter((folder) => fs.existsSync(path.join(ROOT, folder, 'tsconfig.json')) &&
    fs.existsSync(path.join(ROOT, folder, 'types')));

// The types tsc writes for a package, by path under its types folder.
const written = (folder) => {
  const directory = path.join(ROOT, folder);
  const { config } = ts.readConfigFile(
    path.join(directory, 'tsconfig.json'), ts.sys.readFile);
  const { fileNames, options } = ts.parseJsonConfigFileContent(
    config, ts.sys, directory);
  const types = path.join(directory, 'types') + path.sep;
  const files = new Map();
  // The types are only written here. typesCompile.test.js checks them.
  ts.createProgram(fileNames, { ...options, noCheck: true }).emit(undefined, (name, text) => {
    const file = path.normalize(name);
    if (file.startsWith(types)) {
      files.set(file.slice(types.length).split(path.sep).join('/'), text);
    }
  });
  return files;
};

const isPrivate = (node, name) => name.startsWith('_') ||
  INTERNAL_NAMES.includes(name) ||
  (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Private) !== 0;

// The names a type file declares, such as Pipeline.log(2), which is a method
// with two parameters, and Pipeline.constructor.addJavaScriptBuilder, which
// is an option.
const names = (text) => {
  const found = new Set();
  const textOf = (name) => name && (ts.isIdentifier(name) ||
    ts.isStringLiteral(name))
    ? name.text
    : undefined;
  const members = (owner, list) => {
    for (const member of list) {
      const name = ts.isConstructorDeclaration(member)
        ? 'constructor'
        : textOf(member.name);
      if (name === undefined || isPrivate(member, name)) {
        continue;
      }
      found.add(`${owner}.${name}`);
      for (const parameter of member.parameters || []) {
        found.add(`${owner}.${name}(${member.parameters.indexOf(parameter) + 1})`);
        if (parameter.type && ts.isTypeLiteralNode(parameter.type)) {
          members(`${owner}.${name}`, parameter.type.members);
        }
      }
    }
  };
  const visit = (node) => {
    const name = textOf(node.name);
    if (name !== undefined && ts.isClassDeclaration(node)) {
      members(name, node.members);
    } else if (name !== undefined && ts.isFunctionDeclaration(node)) {
      members('exports', [node]);
    } else if (name !== undefined && ts.isVariableDeclaration(node)) {
      found.add(`exports.${name}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('types.d.ts', text, ts.ScriptTarget.ES2020, true));
  return found;
};

test.each(packages)('the types of %s have every name the code has',
  (folder) => {
    const wrong = [];
    for (const [file, text] of written(folder)) {
      const committed = path.join(ROOT, folder, 'types', file);
      if (!fs.existsSync(committed)) {
        if (!INTERNAL_FILES.includes(`${folder}/types/${file}`)) {
          wrong.push(`${file} is missing`);
        }
        continue;
      }
      const has = names(fs.readFileSync(committed, 'utf8'));
      for (const name of names(text)) {
        if (!has.has(name)) {
          wrong.push(`${file} lacks ${name}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, TIMEOUT_MS);

test.each(packages)('each type file of %s has its code', (folder) => {
  const types = path.join(ROOT, folder, 'types');
  const orphans = fs.readdirSync(types, { recursive: true })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => file.endsWith('.d.ts'))
    .filter((file) => !fs.existsSync(
      path.join(ROOT, folder, file.replace(/\.d\.ts$/, '.js'))));
  expect(orphans).toEqual([]);
});
