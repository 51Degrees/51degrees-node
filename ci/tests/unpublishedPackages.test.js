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

// A package that is not published, such as a helper the examples and tests
// share, stays in this repository, where they require it by path. A published
// package must not need one, because a consumer installing it from npm could
// not get a new version of it. The packages that listed a helper as a
// dependency keep listing it in remote_package.json, the manifest they are
// published with, at a range its last version on npm meets, so that code
// written against those packages that requires the helper still starts.

const childProcess = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const PACK_TIMEOUT_MS = 120000;

const HELPERS = [
  'fiftyone.devicedetection.shared',
  'fiftyone.ipintelligence.shared'
];
const MANIFESTS = ['package.json', 'remote_package.json'];

// The published packages that keep a helper as a dependency in
// remote_package.json, and the range, which the helper's last version on npm
// meets.
const KEPT = {
  'fiftyone.devicedetection.shared': {
    range: '^4.5.0',
    by: [
      'fiftyone.devicedetection',
      'fiftyone.devicedetection.cloud',
      'fiftyone.devicedetection.onpremise'
    ]
  },
  'fiftyone.ipintelligence.shared': {
    range: '^4.5.0',
    by: [
      'fiftyone.ipintelligence',
      'fiftyone.ipintelligence.cloud',
      'fiftyone.ipintelligence.onpremise'
    ]
  }
};

// Whether a published package's manifest field lists the helper as it is
// allowed to: only in remote_package.json's dependencies, at the kept range.
const isKept = (packageName, file, field, name, range) =>
  file === 'remote_package.json' && field === 'dependencies' &&
  Object.prototype.hasOwnProperty.call(KEPT, name) &&
  KEPT[name].by.includes(packageName) && KEPT[name].range === range;
const DEPENDENCY_FIELDS = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies'
];
const SOURCE_FILE = /\.[cm]?[jt]s$/;

const packages = require(path.join(ROOT, 'ci', 'packages.json'));
const published = packages.filter((p) => p.Publish === true);

// Every package in the workspace that npm does not get from a publish.
const unpublished = require(path.join(ROOT, 'package.json')).workspaces
  .map((folder) => require(path.join(ROOT, folder, 'package.json')).name)
  .filter((name) => !published.some((p) => p.Name === name));

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A quoted string naming the package, alone or as a folder in a path.
const naming = (name) => new RegExp(
  '[\'"`]([^\'"`\\n]*/)?' + escapeRegExp(name) + '(/[^\'"`\\n]*)?[\'"`]');

// The files npm would pack for each published package, by name. On Windows
// npm is a command script, which only a shell can start, so there the shell
// is given the whole command line rather than separate arguments.
const packedFiles = () => {
  const args = ['pack', '--dry-run', '--json', '--ignore-scripts',
    ...published.map((p) => `--workspace=${p.Path}`)];
  const options = { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  const result = process.platform === 'win32'
    ? childProcess.spawnSync(['npm', ...args].join(' '),
      { ...options, shell: true })
    : childProcess.spawnSync('npm', args, options);
  expect({ status: result.status, stderr: result.stderr })
    .toEqual({ status: 0, stderr: expect.any(String) });
  return new Map(JSON.parse(result.stdout).map((entry) =>
    [entry.name, entry.files.map((file) => file.path)]));
};

describe('unpublished packages', () => {
  test('the helpers the examples and tests share are not published', () => {
    for (const name of HELPERS) {
      const entry = packages.find((p) => p.Name === name);
      expect({ name, publish: entry.Publish })
        .toEqual({ name, publish: false });
      const manifest = require(path.join(ROOT, entry.Path, 'package.json'));
      expect({ name, private: manifest.private })
        .toEqual({ name, private: true });
      expect(unpublished).toContain(name);
    }
  });

  test('no published package depends on one', () => {
    const found = [];
    for (const p of published) {
      for (const name of p.DependsOn || []) {
        if (unpublished.includes(name)) {
          found.push(`ci/packages.json: ${p.Name} DependsOn ${name}`);
        }
      }
      for (const file of MANIFESTS) {
        const manifestPath = path.join(ROOT, p.Path, file);
        if (!fs.existsSync(manifestPath)) {
          continue;
        }
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        for (const field of DEPENDENCY_FIELDS) {
          for (const [name, range] of Object.entries(manifest[field] || {})) {
            if (unpublished.includes(name) &&
              !isKept(p.Name, file, field, name, range)) {
              found.push(`${p.Path}/${file}: ${field} ${name}`);
            }
          }
        }
      }
    }
    expect(found).toEqual([]);
  });

  test('the packages that listed a helper keep it, so 4.5 code starts', () => {
    const missing = [];
    for (const [name, kept] of Object.entries(KEPT)) {
      for (const by of kept.by) {
        const entry = published.find((p) => p.Name === by);
        const manifest = JSON.parse(fs.readFileSync(
          path.join(ROOT, entry.Path, 'remote_package.json'), 'utf8'));
        if ((manifest.dependencies || {})[name] !== kept.range) {
          missing.push(`${entry.Path}/remote_package.json: ${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('no file a published package ships names one', () => {
    const packed = packedFiles();
    const found = [];
    for (const p of published) {
      const files = packed.get(p.Name);
      expect({ name: p.Name, packed: Array.isArray(files) })
        .toEqual({ name: p.Name, packed: true });
      for (const file of files.filter((f) => SOURCE_FILE.test(f))) {
        const source = fs.readFileSync(path.join(ROOT, p.Path, file), 'utf8');
        for (const name of unpublished) {
          if (naming(name).test(source)) {
            found.push(`${p.Path}/${file} names ${name}`);
          }
        }
      }
    }
    expect(found).toEqual([]);
  }, PACK_TIMEOUT_MS);
});
