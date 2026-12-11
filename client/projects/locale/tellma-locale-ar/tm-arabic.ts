// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLanguageDefinition, TmStringTree } from '@tellma/core';

// Arabic as a Tellma app's language (spec 0024 §7.3): the platform's `tm`
// table and the component library's Arabic, which the localization service
// merges into the language's strings on Arabic's first use. The tables live
// in thirteen entry points, ./platform-strings, ./shell-strings,
// ./pins-strings, ./details-strings, ./dashboards-strings,
// ./reports-strings, ./studio-strings, ./queryex-strings, ./search-strings,
// ./support-strings, ./attention-strings and ./admin-strings (the shell's,
// the pinned bar's, the details page's, the home page's and dashboards',
// the report host's, the report studio's, the Queryex tools', the search
// page's, the support tools', the attention panels' and the stock admin
// pages' parts of the tm table) and ./strings, all loaded at once on that first use, so an app's other languages never download them (as §7.4
// loads a calendar); one entry point per table keeps each one's growth
// under its own ceiling.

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
        import('@tellma/locale-ar/pins-strings'),
        import('@tellma/locale-ar/details-strings'),
        import('@tellma/locale-ar/dashboards-strings'),
        import('@tellma/locale-ar/dashboard-editor-strings'),
        import('@tellma/locale-ar/reports-strings'),
        import('@tellma/locale-ar/studio-strings'),
        import('@tellma/locale-ar/queryex-strings'),
        import('@tellma/locale-ar/search-strings'),
        import('@tellma/locale-ar/support-strings'),
        import('@tellma/locale-ar/attention-strings'),
        import('@tellma/locale-ar/admin-strings'),
      ]).then(([library, ...tables]) => ({
        // Each part's entry point exports its one table, so every export merges under tm, in this order.
        tm: Object.assign({}, ...tables.flatMap((table) => Object.values(table))) as TmStringTree,
        tmUi: library.TM_LOCALE_AR_STRINGS,
      })),
  };
}
