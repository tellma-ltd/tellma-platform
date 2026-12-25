// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The workspace imports each Lucide icon from its own module, which
 * `@tellma/core-tools/lucide-icons` types with one wildcard declaration. Any
 * path under that prefix type-checks, so a misspelt icon name or a module a
 * `lucide` release no longer ships would surface only when something bundles
 * the file. This node-side guard reads every icon import in the workspace's
 * packages and checks it against the installed `lucide` instead, and checks
 * that every published package pins `lucide` to the version it was checked
 * against.
 */

// Section: the installed lucide and its index's re-export table.
const clientDir = process.cwd();
const lucideDir = dirname(createRequire(join(clientDir, 'package.json')).resolve('lucide/package.json'));
const indexText = readFileSync(join(lucideDir, 'dist', 'esm', 'lucide.mjs'), 'utf8');
/** The icon modules the index re-exports, by file name without extension. */
const indexed = new Set([...indexText.matchAll(/from '\.\/icons\/([^']+)\.mjs';/g)].map((match) => match[1]));

/**
 * Every TypeScript source file under a folder, skipping installed and built
 * output and the core-tools fixture copies (`fixtures/run-*`, gitignored).
 * Other specs create and delete those copies while this one walks the tree,
 * so a file listed here could be gone by the time it is read.
 */
function sources(folder: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(folder)) {
    if (name === 'node_modules' || name === 'dist') {
      continue;
    }
    if (basename(folder) === 'fixtures' && name.startsWith('run-')) {
      continue;
    }
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      files.push(...sources(path));
    } else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
      files.push(path);
    }
  }
  return files;
}

// Section: every `lucide/…` specifier the workspace's packages import, with its file.
const imports = sources(join(clientDir, 'projects')).flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/^import\s[^;]*?\sfrom\s'(lucide\/[^']*)';/gm)].map((match) => ({
    file: relative(clientDir, file).split('\\').join('/'),
    specifier: match[1]!,
  })),
);

describe('the per-icon lucide imports', () => {
  it('are found, so the checks below look at something', () => {
    expect(indexed.size).toBeGreaterThan(1000);
    expect(imports.length).toBeGreaterThan(100);
  });

  it('each name an icon module of the installed lucide that its index exports', () => {
    for (const { file, specifier } of imports) {
      const name = /^lucide\/dist\/esm\/icons\/([a-z0-9-]+)\.mjs$/.exec(specifier)?.[1];
      expect(name, `${file} imports '${specifier}', which is not lucide/dist/esm/icons/<name>.mjs`).toBeDefined();
      expect(existsSync(join(lucideDir, 'dist', 'esm', 'icons', `${name}.mjs`)), `${file}: '${specifier}' does not exist`).toBe(true);
      expect(indexed.has(name!), `${file}: '${specifier}' is not an icon the lucide index exports`).toBe(true);
    }
  });
});

// Section: the published packages' lucide dependency. The per-icon paths are not lucide's public
// API (it declares no exports map), so a later 1.x could move them: each published package that
// depends on lucide names the exact version the workspace builds and tests against, the catalog's,
// and a bump changes both together.
const catalogVersion = /^\s+lucide:\s*(\S+)\s*$/m.exec(
  readFileSync(join(clientDir, '..', 'pnpm-workspace.yaml'), 'utf8'),
)?.[1];

/** Every package manifest under a folder, skipping installed and built output. */
function manifests(folder: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(folder)) {
    if (name === 'node_modules' || name === 'dist') {
      continue;
    }
    if (basename(folder) === 'fixtures' && name.startsWith('run-')) {
      continue;
    }
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      files.push(...manifests(path));
    } else if (name === 'package.json') {
      files.push(path);
    }
  }
  return files;
}

describe("the published packages' lucide dependency", () => {
  const pinned = manifests(join(clientDir, 'projects')).flatMap((file) => {
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as {
      readonly dependencies?: Readonly<Record<string, string>>;
      readonly peerDependencies?: Readonly<Record<string, string>>;
    };
    const version = manifest.dependencies?.['lucide'] ?? manifest.peerDependencies?.['lucide'];
    return version === undefined ? [] : [{ file: relative(clientDir, file).split('\\').join('/'), version }];
  });

  it('is found, with the catalog version, so the check below looks at something', () => {
    expect(catalogVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pinned.map((entry) => entry.file)).toEqual(
      expect.arrayContaining(['projects/core/tellma-core/package.json', 'projects/core/tellma-core-ui/package.json']),
    );
  });

  it("names the catalog's exact version in every package that depends on it", () => {
    for (const { file, version } of pinned) {
      expect(version, `${file} names lucide ${version}, not the catalog's exact ${catalogVersion}`).toBe(catalogVersion);
    }
  });
});
