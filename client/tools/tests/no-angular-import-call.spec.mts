// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { createRuleTester } from '../../projects/core/tellma-core-tools/fixtures/rule-tester.js';
import rule from '../eslint/no-angular-import-call.mjs';

// Each case below runs as a test of its own (see createRuleTester).
const tester = createRuleTester({
  languageOptions: {
    parser: tseslint.parser as never,
    ecmaVersion: 2022,
    sourceType: 'module',
  },
});

describe('tm/no-angular-import-call', () => {
  describe('refuses import() of an Angular module', () => {
    tester.run('tm/no-angular-import-call', rule as never, {
      valid: [
        // Static imports and types: the bundler drops what is not used.
        "import { HttpClient } from '@angular/common/http';",
        "import type * as NgHttp from '@angular/common/http';",
        "let http: typeof import('@angular/common/http');",
        // The supported way, and other packages.
        "const chunk = await import('./internal/tm-http-blob-fetcher');",
        "const grid = await import('@tellma/core-ui/grid');",
        "const other = await import('@angular-example/http');",
        // A specifier the rule cannot read statically.
        'const chunk = await import(name);',
      ],
      invalid: [
        {
          code: "const http = await import('@angular/common/http');",
          errors: [{ messageId: 'importCall', data: { module: '@angular/common/http' } }],
        },
        {
          code: 'void import(`@angular/cdk/overlay`);',
          errors: [{ messageId: 'importCall', data: { module: '@angular/cdk/overlay' } }],
        },
        {
          code: "const load = () => import('@angular/cdk/dialog').then((cdk) => cdk.Dialog);",
          errors: [{ messageId: 'importCall', data: { module: '@angular/cdk/dialog' } }],
        },
      ],
    });
  });
});

// The texts below are linted as if they were the named source files, without
// typescript-eslint's one-shot inference, which would judge the committed
// file on CI instead of the text under test. The first lint loads the whole
// workspace config and a TypeScript program, which takes several seconds on
// a busy machine.
describe('tm/no-angular-import-call scope', { timeout: 120_000 }, () => {
  const eslint = new ESLint({
    cwd: process.cwd(),
    overrideConfig: {
      languageOptions: { parserOptions: { disallowAutomaticSingleRunInference: true } },
    },
  });
  const CODE = "export const tmLoad = (): Promise<unknown> => import('@angular/common/http');\n";

  /**
   * The rule ids the workspace config reports for `CODE` at `filePath`; a
   * fatal parse message shows as its text, so it cannot pass for a clean file.
   */
  async function ruleIds(filePath: string): Promise<string[]> {
    const [result] = await eslint.lintText(CODE, { filePath });
    return (result?.messages ?? []).map((message) => message.ruleId ?? `fatal: ${message.message}`);
  }

  it("applies to the browser packages' shipped code", async () => {
    for (const filePath of [
      'projects/core/tellma-core-ui/blob-fetcher/tm-blob-fetcher.ts',
      'projects/core/tellma-core/src/app/tm-app-config.ts',
      'projects/module/tellma-module-x/src/x.ts',
    ]) {
      const ids = await ruleIds(filePath);
      expect(ids, filePath).not.toContainEqual(expect.stringMatching(/^fatal: /));
      expect(ids, `${filePath}: ${JSON.stringify(ids)}`).toContain('tm/no-angular-import-call');
    }
  });

  it('exempts specs', async () => {
    const filePath = 'projects/core/tellma-core-ui/blob-fetcher/tm-blob-fetcher.spec.ts';
    const ids = await ruleIds(filePath);
    expect(ids, filePath).not.toContainEqual(expect.stringMatching(/^fatal: /));
    expect(ids, filePath).not.toContain('tm/no-angular-import-call');
  });
});
