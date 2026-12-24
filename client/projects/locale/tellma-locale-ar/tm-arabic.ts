// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLanguageDefinition, TmStringTree } from '@tellma/core';

// Arabic as a Tellma app's language (spec 0024 §7.3): the component
// library's table, the platform's and the shell's, which every page shows,
// load on Arabic's first use; every other table is a feature's, and loads
// with the feature. Each table is an entry point of its own, so an app's
// other languages never download it and each one's growth stays under its
// own ceiling.

/**
 * The tables some entry points export, merged under `tm`.
 *
 * @param modules - The entry points' modules, which export tables and nothing else.
 * @returns The strings.
 */
const merged = (...modules: readonly object[]): { readonly tm: TmStringTree } => ({
  tm: Object.assign({}, ...modules.flatMap(Object.values)) as TmStringTree,
});

/**
 * Arabic, right to left, with the platform's and the component library's
 * strings.
 *
 * @returns The language's definition, for `TmAppConfig.languages`.
 *
 * @example
 * ```ts
 * provideTellma({ metadata: tellmaMetadata, languages: [tmEnglish(), tmArabic()], features: [] });
 * ```
 */
export function tmArabic(): TmLanguageDefinition {
  return {
    code: 'ar',
    dir: 'rtl',
    strings: () =>
      Promise.all([
        import('@tellma/locale-ar/strings'),
        import('@tellma/locale-ar/platform-strings'),
        import('@tellma/locale-ar/shell-strings'),
      ]).then(([{ TM_LOCALE_AR_STRINGS: tmUi }, ...tables]) => ({ tmUi, ...merged(...tables) })),
    featureStrings: {
      pins: () => import('@tellma/locale-ar/pins-strings').then(merged),
      details: () => import('@tellma/locale-ar/details-strings').then(merged),
      dashboards: () => import('@tellma/locale-ar/dashboards-strings').then(merged),
      dashboardEditor: () => import('@tellma/locale-ar/dashboard-editor-strings').then(merged),
      reports: () => import('@tellma/locale-ar/reports-strings').then(merged),
      studio: () => import('@tellma/locale-ar/studio-strings').then(merged),
      queryex: () => import('@tellma/locale-ar/queryex-strings').then(merged),
      search: () => import('@tellma/locale-ar/search-strings').then(merged),
      support: () => import('@tellma/locale-ar/support-strings').then(merged),
      attention: () => import('@tellma/locale-ar/attention-strings').then(merged),
      admin: () => import('@tellma/locale-ar/admin-strings').then(merged),
    },
  };
}
