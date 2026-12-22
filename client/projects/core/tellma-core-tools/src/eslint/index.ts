/**
 * The ESLint preset of a Tellma distribution, and the `tm` plugin behind it.
 *
 * A distribution's `eslint.config.mjs` re-exports the preset:
 *
 * ```js
 * export { default } from '@tellma/core-tools/eslint';
 * ```
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import eslint from '@eslint/js';
import angular from 'angular-eslint';
import type { ESLint, Linter } from 'eslint';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

import { tmCoreImportBoundary } from './rules/core-import-boundary.js';
import { tmLazyLayouts } from './rules/lazy-layouts.js';
import { tmLiteralDeclarationKeys } from './rules/literal-declaration-keys.js';
import { tmNoDecimalOperators } from './rules/no-decimal-operators.js';
import { tmNoRawHttp } from './rules/no-raw-http.js';
import { tmNoWebStorage } from './rules/no-web-storage.js';
import { tmTelemetryNames } from './rules/telemetry-names.js';

// The plugin. A config registers it under `tm`, so its rules read `tm/<rule>`.

/** The manifest of this package, for the plugin's name and version. */
const manifest = createRequire(import.meta.url)('../../package.json') as {
  readonly name: string;
  readonly version: string;
};

/**
 * The `tm` ESLint plugin: the platform's own rules, each named
 * `tm/<rule>` once the plugin is registered under `tm`.
 *
 * - `core-import-boundary`: imports of `@tellma/core` follow its entry-point graph.
 * - `no-raw-http`: no `fetch`, `XMLHttpRequest` or `HttpClient`; requests go through `TmApi`.
 * - `no-web-storage`: no direct use of the browser's storage.
 * - `lazy-layouts`: every layout member of a declaration, and an entity's `lazy` part, is `() => import('…')`.
 * - `literal-declaration-keys`: every declaration key is a string literal.
 * - `no-decimal-operators`: no `+`, `+=`, `<`, `<=`, `>` or `>=` on a `TmDecimal` (type-aware).
 * - `telemetry-names`: literal telemetry names and page action ids follow their grammars.
 */
export const tmEslintPlugin: ESLint.Plugin = {
  meta: { name: manifest.name, version: manifest.version },
  rules: {
    'core-import-boundary': tmCoreImportBoundary,
    'no-raw-http': tmNoRawHttp,
    'no-web-storage': tmNoWebStorage,
    'lazy-layouts': tmLazyLayouts,
    'literal-declaration-keys': tmLiteralDeclarationKeys,
    'no-decimal-operators': tmNoDecimalOperators,
    'telemetry-names': tmTelemetryNames,
  } as unknown as ESLint.Plugin['rules'],
};

/**
 * typescript-eslint's `restrict-plus-operands` at its strictest: `+` only
 * between two numbers, two bigints or two strings, so a decimal's text is
 * never added to a number.
 */
export const TM_RESTRICT_PLUS_OPERANDS: Linter.RuleEntry = [
  'error',
  {
    allowAny: false,
    allowBoolean: false,
    allowNullish: false,
    allowNumberAndString: false,
    allowRegExp: false,
    skipCompoundAssignments: false,
  },
];

/**
 * Why an import of the `lucide` index (or of an `@lucide/*` package) is
 * refused, naming the per-icon form to use instead. The index re-exports
 * every icon, so once a module the first frame loads imports it, every icon
 * is reachable from the first frame, and the app's bundler moves each icon a
 * lazy chunk draws into a chunk the first frame loads. The platform's own
 * workspace rule gives the same message.
 */
export const TM_LUCIDE_INDEX_MESSAGE: string =
  "Import each icon from its own module: `import Check from 'lucide/dist/esm/icons/check.mjs'`, " +
  'with `/// <reference types="@tellma/core-tools/lucide-icons" />` at the top of the file. ' +
  'The index reaches every icon, so the first frame would carry the icons lazy chunks draw.';

/**
 * The packages and entry points that hold test code: `@tellma/core-testing`,
 * `@tellma/core-ui-testing`, and the `testing` entry point of any `@tellma`
 * package, with whatever lies under each.
 */
const TEST_CODE = '^@tellma/(?:[^/]+/testing|core-testing|core-ui-testing)(?:/|$)';

/** Why code an app loads must not import {@link TEST_CODE}. */
const TEST_CODE_MESSAGE =
  'Test kits, recordings and fixtures are for specs, test utilities and testing entry points; code an app loads must not import them.';

/**
 * The refusal of test code in a file an app loads, for the rules that see an
 * import: `imports` is a pattern of ESLint's `no-restricted-imports`, which
 * reads the static ones, and `dynamicImports` a restriction of
 * `no-restricted-syntax`, which reads `import('…')`. The preset sets both
 * outside specs and test utilities, and the platform's own workspace sets
 * them on its feature packs.
 */
export const TM_TEST_CODE_RESTRICTIONS: {
  /** The pattern of `no-restricted-imports`. */
  readonly imports: { readonly regex: string; readonly message: string };
  /** The restriction of `no-restricted-syntax`. */
  readonly dynamicImports: { readonly selector: string; readonly message: string };
} = {
  imports: { regex: TEST_CODE, message: TEST_CODE_MESSAGE },
  dynamicImports: {
    // A selector ends its regular expression at the first slash, so each slash is written as its code.
    selector: `ImportExpression[source.value=/${TEST_CODE.replaceAll('/', '\\u002F')}/]`,
    message: TEST_CODE_MESSAGE,
  },
};

/** The import restrictions of every TypeScript file: icons one module each, as the index and Lucide's framework packages reach every icon. */
const LUCIDE_RESTRICTIONS = {
  paths: [{ name: 'lucide', message: TM_LUCIDE_INDEX_MESSAGE }],
  patterns: [{ group: ['@lucide/*'], message: TM_LUCIDE_INDEX_MESSAGE }],
};

// The preset a distribution re-exports.

/** The options of {@link tmEslintConfig}. */
export interface TmEslintOptions {
  /**
   * The prefix of every component and directive selector: the distribution's
   * slug, such as `acme`. By default it is read from the `prefix` of the one
   * application in the nearest `angular.json` at or above the current
   * directory; when none is found, selectors are checked for their style only.
   */
  readonly prefix?: string;
  /**
   * The folder from which the type-aware rules find each file's
   * `tsconfig.json`. Defaults to the folder of that `angular.json`, else the
   * current directory.
   */
  readonly tsconfigRootDir?: string;
}

/** The nearest `angular.json` at or above `folder`, with the folder that holds it. */
function findAngularJson(folder: string): { readonly folder: string; readonly prefix: string | undefined } | null {
  for (let current = folder; ; current = dirname(current)) {
    const file = join(current, 'angular.json');
    if (existsSync(file)) {
      try {
        const workspace = JSON.parse(readFileSync(file, 'utf8')) as {
          readonly projects?: Readonly<Record<string, { readonly projectType?: string; readonly prefix?: string }>>;
        };
        const applications = Object.values(workspace.projects ?? {}).filter(
          (project) => project.projectType === 'application',
        );
        return { folder: current, prefix: applications.length === 1 ? applications[0]?.prefix : undefined };
      } catch {
        return { folder: current, prefix: undefined };
      }
    }
    if (dirname(current) === current) {
      return null;
    }
  }
}

/**
 * The ESLint configuration of a Tellma distribution: ESLint's, typescript-eslint's
 * and angular-eslint's recommended rules, the `tm` rules, strict
 * `restrict-plus-operands`, no import of the `lucide` index or of an
 * `@lucide/*` package ({@link TM_LUCIDE_INDEX_MESSAGE}), no test code in a
 * file that is neither a spec nor a test utility
 * ({@link TM_TEST_CODE_RESTRICTIONS}), and the distribution's slug as
 * selector prefix. Type-aware rules read each file's nearest
 * `tsconfig.json`.
 *
 * @param options - Overrides of the prefix and the type-aware root.
 */
export function tmEslintConfig(options: TmEslintOptions = {}): Linter.Config[] {
  const found = findAngularJson(process.cwd());
  const prefix = options.prefix ?? found?.prefix;
  const tsconfigRootDir = options.tsconfigRootDir ?? found?.folder ?? process.cwd();

  return defineConfig(
    // Generated and built files.
    {
      ignores: ['dist/', 'generated/', '.angular/', '**/*.d.ts'],
    },

    // TypeScript, with type information for the decimal rule.
    {
      files: ['**/*.ts'],
      extends: [eslint.configs.recommended, tseslint.configs.recommended, angular.configs.tsRecommended],
      processor: angular.processInlineTemplates,
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      plugins: { tm: tmEslintPlugin },
      rules: {
        'tm/core-import-boundary': 'error',
        'tm/no-raw-http': 'error',
        'tm/no-web-storage': 'error',
        'tm/lazy-layouts': 'error',
        'tm/literal-declaration-keys': 'error',
        'tm/no-decimal-operators': 'error',
        'tm/telemetry-names': 'error',
        '@typescript-eslint/restrict-plus-operands': TM_RESTRICT_PLUS_OPERANDS,
        'no-restricted-imports': ['error', LUCIDE_RESTRICTIONS],
        '@angular-eslint/component-selector': [
          'error',
          prefix === undefined
            ? { type: 'element', style: 'kebab-case' }
            : { type: 'element', prefix, style: 'kebab-case' },
        ],
        '@angular-eslint/directive-selector': [
          'error',
          prefix === undefined
            ? { type: 'attribute', style: 'camelCase' }
            : { type: 'attribute', prefix, style: 'camelCase' },
        ],
      },
    },

    // The files an app loads: no test code, whether imported or loaded with import(). A later block replaces a rule's
    // whole setting, so this one names the icon restrictions again.
    {
      files: ['**/*.ts'],
      ignores: ['**/*.spec.ts', '**/*.testing.util.ts'],
      rules: {
        'no-restricted-imports': [
          'error',
          { ...LUCIDE_RESTRICTIONS, patterns: [...LUCIDE_RESTRICTIONS.patterns, TM_TEST_CODE_RESTRICTIONS.imports] },
        ],
        'no-restricted-syntax': ['error', TM_TEST_CODE_RESTRICTIONS.dynamicImports],
      },
    },

    // Templates, inline ones included.
    {
      files: ['**/*.html'],
      extends: [angular.configs.templateRecommended],
    },
  );
}

/** The preset itself, configured from the current directory's `angular.json`. */
const preset: Linter.Config[] = tmEslintConfig();
export default preset;
