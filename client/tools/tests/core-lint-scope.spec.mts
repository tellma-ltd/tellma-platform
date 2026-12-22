// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// The workspace's own ESLint config applies the app framework's rules to the
// @tellma/core packages, the decimal rules with type information. The texts
// below are linted as if they were the named source files, which places them
// in those files' TypeScript projects.
//
// Under CI=true, typescript-eslint infers a one-shot CLI run and builds each
// TypeScript program from the files on disk, without the text lintText
// supplies, so a type-aware rule would judge the file's committed contents
// instead of the text under test. The tests therefore opt out of that
// inference, as an editor session does.

/** The rule ids the workspace config reports for `code` at `filePath`. */
async function ruleIds(eslint: ESLint, code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((message) => message.ruleId ?? `fatal: ${message.message}`);
}

// The first lint loads the whole workspace config and a TypeScript program
// for @tellma/core. Beside the other typed-lint specs on a busy Windows
// machine that took 37-67 s, and it once passed 120 s, so the limit leaves
// room for a .NET build running alongside.
describe('the @tellma/core lint scope', { timeout: 300_000 }, () => {
  const eslint = new ESLint({
    cwd: process.cwd(),
    overrideConfig: { languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } } },
  });
  const decimals = 'projects/core/tellma-core/src/json/tm-decimals.ts';

  it('refuses text arithmetic on a TmDecimal in the primary entry point', async () => {
    const code =
      "import type { TmDecimal } from './tm-json';\n" +
      'export function total(a: TmDecimal, b: TmDecimal): boolean {\n' +
      '  return a + b > a;\n' +
      '}\n';
    expect(await ruleIds(eslint, code, decimals)).toEqual(
      expect.arrayContaining(['tm/no-decimal-operators', 'tm/no-decimal-operators']),
    );
  });

  it('refuses a string added to a number', async () => {
    const code = "export const label = (count: number): string => 'Rows: ' + count;\n";
    expect(await ruleIds(eslint, code, decimals)).toContain('@typescript-eslint/restrict-plus-operands');
  });

  it('refuses a static import of a lazy entry point from the primary', async () => {
    const code = "export { TmSearchHost } from '@tellma/core/search';\n";
    expect(await ruleIds(eslint, code, decimals)).toContain('tm/core-import-boundary');
  });

  it('applies the decimal rule to @tellma/core-testing as well', async () => {
    const code =
      "import type { TmDecimal } from '@tellma/core';\n" +
      "export const more = (a: TmDecimal): boolean => a > ('1' as TmDecimal);\n";
    expect(await ruleIds(eslint, code, 'projects/core/tellma-core-testing/src/tm-fake-telemetry.ts')).toContain(
      'tm/no-decimal-operators',
    );
  });
});

describe('the feature packs lint scope', { timeout: 300_000 }, () => {
  const eslint = new ESLint({ cwd: process.cwd() });

  it('refuses test code in a file an app loads, and allows it in specs, test utilities and the testing entry point', async () => {
    const code =
      "import { tmTestEntities } from '@tellma/core-testing';\n" +
      "import { tmGlRecording } from '@tellma/module-gl/testing';\n" +
      'export const model = tmTestEntities({ recordings: [tmGlRecording()] });\n' +
      "export const load = () => import('@tellma/module-gl/testing');\n" +
      "export const kit = () => import('@tellma/core-testing');\n" +
      "export const own = () => import('@tellma/module-gl/centers');\n";
    const pack = 'projects/module/tellma-module-gl';
    const refusals = async (path: string): Promise<readonly string[]> =>
      (await ruleIds(eslint, code, `${pack}/${path}`)).filter((rule) => rule.startsWith('no-restricted-'));

    // The two static imports, then the two import() calls.
    const refused = ['no-restricted-imports', 'no-restricted-imports', 'no-restricted-syntax', 'no-restricted-syntax'];
    expect(await refusals('src/tm-gl-feature.ts')).toEqual(refused);
    expect(await refusals('centers/src/tm-gl-center-details.ts')).toEqual(refused);
    for (const path of ['src/tm-gl-feature.spec.ts', 'src/tm-gl.testing.util.ts', 'testing/src/tm-gl-recording.ts']) {
      expect(await refusals(path), path).toEqual([]);
    }
  });
});
