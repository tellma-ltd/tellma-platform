// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { InjectionToken } from '@angular/core';
import type { TmCalendar } from '@tellma/core-ui/l10n';

import type { TmFeature } from '../declarations/tm-feature';
import type { TmMetadataLoaders } from '../metadata/tm-metadata-loaders';

// The distribution's whole app configuration (spec 0024 §2.2): the emitted
// metadata loaders, the languages it ships client strings for, its features
// and any calendar of its own. `provideTellma` takes it, and the build checks
// it against the emitted metadata.

/** One level of a client string table: keys to messages or to nested levels. */
export type TmStringTree = { readonly [key: string]: string | TmStringTree };

/** One language's client string tables: the platform's and the component library's. */
export interface TmStringTable {
  /** The platform's strings. */
  readonly tm: TmStringTree;
  /** The component library's strings. */
  readonly tmUi: TmStringTree;
}

/**
 * A platform feature whose client strings a language may load with the
 * feature's code rather than at the app's start.
 */
export type TmStringsFeature =
  | 'admin'
  | 'attention'
  | 'dashboardEditor'
  | 'dashboards'
  | 'details'
  | 'queryex'
  | 'reports'
  | 'search'
  | 'studio'
  | 'support';

/**
 * A language's string tables by feature, each loaded once by its own loader,
 * in parallel with that feature's code. Write each loader as one `import()`
 * of a module that exports nothing but the feature's `tm` trees in that
 * language, as in `() => import('./search-am').then((module) => ({ tm: module.SEARCH_AM }))`.
 * When a browser loses the file, the platform imports it again itself, by the
 * address in the loader's source, and takes every tree the module exports.
 */
export type TmFeatureStrings = {
  /** The loader of one feature's strings. */
  readonly [Feature in TmStringsFeature]?: () => Promise<Partial<TmStringTable>>;
};

/**
 * One language the app ships client strings for. The server owns the rest of
 * the language's facts, such as its regions. Its strings come from one
 * loader, or from that and a loader per feature. A key that both hold keeps
 * the text of `strings`, whichever loads first, so a distribution rewords a
 * text of a language that loads by feature in `strings` alone; a key in none
 * of them falls back to English.
 *
 * @example
 * ```ts
 * const amharic: TmLanguageDefinition = {
 *   code: 'am',
 *   dir: 'ltr',
 *   strings: () => import('./shared-am').then((module) => module.SHARED_AM),
 *   featureStrings: { search: () => import('./search-am').then((module) => ({ tm: module.SEARCH_AM })) },
 * };
 * ```
 */
export interface TmLanguageDefinition {
  /** The language's code, such as `ar`. */
  readonly code: string;
  /** The language's text direction. */
  readonly dir: 'ltr' | 'rtl';
  /**
   * Loads the language's client string tables: all of them, or, beside
   * `featureStrings`, those every page needs: the component library's, the
   * platform's and the shell's. Its texts win over a feature's. It is called
   * again with each of `featureStrings`, so a call after one that succeeded
   * must answer from memory, as an `import()` does; keep the result of a `fetch`.
   */
  readonly strings?: () => Promise<TmStringTable>;
  /** Loads the strings of each feature that has its own part, when the feature is first used. */
  readonly featureStrings?: TmFeatureStrings;
}

/** A calendar the distribution registers on the server and the platform lacks. */
export interface TmCalendarDefinition {
  /** The calendar's code, as the server registers it. */
  readonly code: string;
  /** Loads the calendar. */
  readonly load: () => Promise<TmCalendar>;
}

/**
 * Everything `provideTellma` takes: one distribution's app configuration.
 *
 * @example
 * ```ts
 * const config: TmAppConfig = {
 *   metadata: tellmaMetadata,
 *   languages: [tmEnglish(), tmArabic()],
 *   features: [tmGlFeature(), acmeFeature],
 * };
 * ```
 */
export interface TmAppConfig {
  /** The client metadata's loaders, from the emitted `generated/tellma-metadata.ts`. */
  readonly metadata: TmMetadataLoaders;
  /** The languages the app ships client strings for; the first is the distribution's default. */
  readonly languages: readonly TmLanguageDefinition[];
  /** The features, packs first and the distribution last. */
  readonly features: readonly TmFeature[];
  /** Calendars the distribution registers on the server and the platform lacks. */
  readonly calendars?: readonly TmCalendarDefinition[];
}

/**
 * The app configuration `provideTellma` received. Internal: the localization
 * service reads the offered languages and the distribution's calendars.
 */
export const ɵTM_APP_CONFIG = new InjectionToken<TmAppConfig>('ɵTM_APP_CONFIG');
