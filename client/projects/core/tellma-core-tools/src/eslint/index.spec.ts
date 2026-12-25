// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { TM_LUCIDE_INDEX_MESSAGE, tmEslintConfig, tmEslintPlugin } from './index.js';

// The preset lints a miniature distribution client: its angular.json names
// the application's prefix, and its tsconfig.json gives the type-aware rules
// their program. The texts are linted under the name of the fixture's one
// source file.
const fixture = join(import.meta.dirname, 'fixtures', 'distribution');
const feature = join(fixture, 'src', 'app', 'acme.feature.ts');

/** The rule ids the preset reports for `code`. */
async function ruleIds(code: string): Promise<string[]> {
  const eslint = new ESLint({
    cwd: fixture,
    overrideConfigFile: true,
    overrideConfig: tmEslintConfig({ prefix: 'acme', tsconfigRootDir: fixture }),
  });
  const [result] = await eslint.lintText(code, { filePath: feature });
  return (result?.messages ?? []).map((message) => message.ruleId ?? `fatal: ${message.message}`);
}

describe('the ESLint preset', { timeout: 120_000 }, () => {
  it('registers every tm rule in its plugin', () => {
    expect(Object.keys(tmEslintPlugin.rules ?? {}).sort()).toEqual([
      'core-import-boundary',
      'lazy-layouts',
      'literal-declaration-keys',
      'no-decimal-operators',
      'no-raw-http',
      'no-web-storage',
      'telemetry-names',
    ]);
  });

  it('passes a distribution that keeps to the rules', async () => {
    const code =
      "declare function tmEntity(name: string, declaration: object): unknown;\n" +
      "export const customers = tmEntity('acme.Customer', { details: () => import('./customer-details') });\n";
    expect(await ruleIds(code)).toEqual([]);
  });

  it('applies the distribution rules', async () => {
    const code =
      "import { HttpClient } from '@angular/common/http';\n" +
      "import { Search } from '@tellma/core/private';\n" +
      "declare function tmEntity(name: string, declaration: object): unknown;\n" +
      "const name = 'acme.Customer';\n" +
      'export const customers = tmEntity(name, { details: Search });\n' +
      "export const load = () => fetch('/x');\n" +
      "export const keep = () => localStorage.getItem('x');\n" +
      'export { HttpClient };\n';
    expect((await ruleIds(code)).sort()).toEqual([
      'tm/core-import-boundary',
      'tm/lazy-layouts',
      'tm/literal-declaration-keys',
      'tm/no-raw-http',
      'tm/no-raw-http',
      'tm/no-web-storage',
    ]);
  });

  it("refuses the lucide index and Lucide's framework packages, naming the per-icon form", async () => {
    const eslint = new ESLint({
      cwd: fixture,
      overrideConfigFile: true,
      overrideConfig: tmEslintConfig({ prefix: 'acme', tsconfigRootDir: fixture }),
    });
    const code =
      "import { HandCoins } from 'lucide';\n" +
      "import { Check } from '@lucide/angular';\n" +
      "import { X } from '@lucide/angular/icons';\n" +
      'export const icons = { HandCoins, Check, X };\n';
    const [result] = await eslint.lintText(code, { filePath: feature });
    const messages = result?.messages ?? [];
    expect(messages.map((message) => [message.ruleId, message.line])).toEqual([
      ['no-restricted-imports', 1],
      ['no-restricted-imports', 2],
      ['no-restricted-imports', 3],
    ]);
    for (const message of messages) {
      expect(message.message).toContain(TM_LUCIDE_INDEX_MESSAGE);
      expect(message.message).toContain("'lucide/dist/esm/icons/check.mjs'");
    }
  });

  it('passes an icon imported from its own module of lucide', async () => {
    const code =
      '/// <reference types="@tellma/core-tools/lucide-icons" />\n' +
      "import HandCoins from 'lucide/dist/esm/icons/hand-coins.mjs';\n" +
      "export const icons = { 'hand-coins': HandCoins };\n";
    expect(await ruleIds(code)).toEqual([]);
  });

  it('refuses test code in a file an app loads, imported or loaded with import(), and allows it in specs and test utilities', async () => {
    const eslint = new ESLint({
      cwd: fixture,
      overrideConfigFile: true,
      overrideConfig: [
        ...tmEslintConfig({ prefix: 'acme', tsconfigRootDir: fixture }),
        // The fixture holds no spec and no test utility, so no program covers them: the two type-aware rules stand aside.
        {
          files: ['**/*.spec.ts', '**/*.testing.util.ts'],
          languageOptions: { parserOptions: { projectService: false } },
          rules: { 'tm/no-decimal-operators': 'off', '@typescript-eslint/restrict-plus-operands': 'off' },
        },
      ],
    });
    const code =
      "import { tmTestEntities } from '@tellma/core-testing';\n" +
      "import { tmGlRecording } from '@tellma/module-gl/testing';\n" +
      "export { TmButtonHarness } from '@tellma/core-ui-testing';\n" +
      "export const kit = () => import('@tellma/core-testing');\n" +
      "export const pack = () => import('@tellma/module-gl/testing');\n" +
      "export const centers = () => import('@tellma/module-gl/centers');\n" +
      "import { Check } from '@lucide/angular';\n" +
      'export const model = [tmTestEntities, tmGlRecording, Check];\n';
    const refusals = async (path: string): Promise<readonly unknown[]> =>
      ((await eslint.lintText(code, { filePath: join(fixture, 'src', 'app', path) }))[0]?.messages ?? []).map((message) => [message.ruleId, message.line]);

    expect(await refusals('acme.feature.ts')).toEqual([
      ['no-restricted-imports', 1],
      ['no-restricted-imports', 2],
      ['no-restricted-imports', 3],
      ['no-restricted-syntax', 4],
      ['no-restricted-syntax', 5],
      ['no-restricted-imports', 7],
    ]);
    // A spec and a test utility use the kits, and keep the refusal of Lucide's packages.
    for (const path of ['acme.feature.spec.ts', 'acme.testing.util.ts']) {
      expect(await refusals(path), path).toEqual([['no-restricted-imports', 7]]);
    }
  });

  it('refuses text arithmetic on a decimal, and a string added to a number', async () => {
    const code =
      "declare const tmDecimalBrand: unique symbol;\n" +
      'type TmDecimal = string & { readonly [tmDecimalBrand]: true };\n' +
      'declare const a: TmDecimal;\n' +
      'export const more = a > a;\n' +
      "export const label = 'Rows: ' + 3;\n";
    expect((await ruleIds(code)).sort()).toEqual(['@typescript-eslint/restrict-plus-operands', 'tm/no-decimal-operators']);
  });

  it('checks selectors for the prefix', async () => {
    const code =
      "import { Component } from '@angular/core';\n" +
      "@Component({ selector: 'app-root', template: '' })\n" +
      'export class Root {}\n';
    expect(await ruleIds(code)).toContain('@angular-eslint/component-selector');
  });

  it("reads the prefix from the angular.json of the directory it runs in", () => {
    const preset = pathToFileURL(join(import.meta.dirname, '..', '..', 'dist', 'eslint', 'index.js')).href;
    const script =
      `const { default: config } = await import(${JSON.stringify(preset)});\n` +
      "const rules = config.find((c) => c.rules?.['@angular-eslint/component-selector']).rules;\n" +
      "process.stdout.write(rules['@angular-eslint/component-selector'][1].prefix);\n";
    const prefix = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: fixture,
      encoding: 'utf8',
    });
    expect(prefix).toBe('acme');
  });
});
