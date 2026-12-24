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
 * A language's string tables in parts, each loaded once by its own loader:
 * the shared one as the language first loads, and each feature's in parallel
 * with that feature's code.
 */
export type TmFeatureStrings = {
  /** One part's loader. `shared` is what every page needs: the component library's, the platform's and the shell's strings. */
  readonly [Part in 'shared' | TmStringsFeature]?: () => Promise<Partial<TmStringTable>>;
};

/**
 * One language the app ships client strings for. The server owns the rest of
 * the language's facts, such as its regions. Its strings come from one
 * loader, from a loader per feature, or from both. A key that both hold keeps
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
  /** Loads the language's client string tables: all of them, or those no loader of `featureStrings` holds. Its texts win over theirs. */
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
