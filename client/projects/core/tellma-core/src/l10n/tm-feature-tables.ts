// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TranslocoService } from '@jsverse/transloco';

import type { TmLanguageDefinition, TmStringsFeature, TmStringTable } from '../app/tm-app-config';

// The string tables a language loads by feature (spec 0024 §7.3). This chunk
// loads with the first language that has any, so an app in English never
// carries it. A part loads once per language; a failed load is tried again on
// the next call.

/** The scopes under `tm` that each feature's strings live in. A scope none of them lists is shared. */
export const TM_FEATURE_SCOPES: Readonly<Record<TmStringsFeature, readonly string[]>> = {
  admin: ['admin', 'digits'],
  attention: ['attentionPanels', 'attentionRows', 'attentionPages', 'attentionCells', 'attentionJob'],
  dashboardEditor: ['dashboardEditor'],
  dashboards: ['home', 'dashboard', 'dashboardPage'],
  details: ['details', 'detailsSave', 'detailsDialogs', 'detailsActions', 'detailsDraft', 'detailsRestore'],
  queryex: ['queryex', 'pathPicker'],
  reports: ['report', 'reportOutput', 'reportPage', 'reportList', 'sharing'],
  search: [
    'search',
    'searchPicker',
    'searchColumns',
    'searchFilters',
    'searchTiles',
    'searchBulk',
    'searchTree',
    'searchTransfer',
    'searchDrill',
    'searchImport',
    'searchImportCheck',
    'importResult',
  ],
  studio: ['studio'],
  support: ['supportHost', 'support', 'supportRequest'],
};

/**
 * The features whose parts a feature's views are built from, whose strings
 * therefore load with its own: an administration page's fields are the
 * details kit's, and the studio previews a report. Each is listed whole.
 */
const NEEDS: Readonly<Partial<Record<TmStringsFeature, readonly TmStringsFeature[]>>> = {
  admin: ['details'],
  dashboards: ['attention'],
  reports: ['details'],
  studio: ['reports', 'details', 'queryex'],
};

/** The feature of each scope. */
const FEATURES = new Map(Object.entries(TM_FEATURE_SCOPES).flatMap(([feature, scopes]) => scopes.map((scope) => [scope, feature as TmStringsFeature])));

/** One part's loader. */
type TmPartLoad = () => Promise<Partial<TmStringTable>>;

/** The parts of the languages' strings that load by feature. */
export class TmFeatureTables {
  /** The parts loaded, as `ar:search`. */
  readonly #loaded = new Set<string>();

  /** The parts loading. */
  readonly #loading = new Map<string, Promise<void>>();

  /**
   * Creates the tables, with none loaded.
   *
   * @param languages - The offered languages.
   * @param uses - The strings in use, read again on every call: a feature's name, or a scope the loaded code registered,
   *   as `scope:admin.access`.
   * @param transloco - Holds the languages' strings, which a loaded table joins.
   */
  constructor(
    private readonly languages: readonly TmLanguageDefinition[],
    private readonly uses: ReadonlySet<string>,
    private readonly transloco: TranslocoService,
  ) {}

  /**
   * Whether a language lacks strings that are in use.
   *
   * @param code - The language.
   * @returns Whether {@link TmFeatureTables.load} has something to load.
   */
  lacks(code: string): boolean {
    return this.#missing(code).length > 0;
  }

  /**
   * Loads what a language lacks of the shared strings and of those of every
   * feature in use, and of English's, its fallback.
   *
   * @param code - The language.
   * @returns A promise that settles once they are in, or `null` when nothing is missing.
   */
  load(code: string): Promise<unknown> | null {
    const missing = this.#missing(code);
    return missing.length > 0 ? Promise.all(missing.map(({ key, language, load }) => this.#loading.get(key) ?? this.#start(key, language, load))) : null;
  }

  /**
   * Whether a language lacks a key's text while the key's feature is still
   * loading its strings there, so that the text is not known yet. A page's
   * title, which the shared strings hold, is known throughout.
   *
   * @param code - The language.
   * @param key - The key, such as `tm.search.title`.
   * @returns Whether to wait for the text.
   */
  loading(code: string, key: string): boolean {
    const held = (this.transloco.getTranslation(code) as Readonly<Record<string, unknown>>)[key];
    return !held && this.#loading.has(`${code}:${FEATURES.get(key.split('.', 2)[1]!)}`);
  }

  /** The parts in use that a language and English have loaders for and have not loaded. */
  #missing(code: string): { readonly key: string; readonly language: string; readonly load: TmPartLoad }[] {
    // A scope counts as its feature. One that no feature has is shared, and names no part.
    const features = [...this.uses].map((use) => FEATURES.get(use.split(/[:.]/, 2)[1]!) ?? (use as TmStringsFeature));
    const used = new Set(['shared' as const, ...features.flatMap((feature) => [feature, ...(NEEDS[feature] ?? [])])]);
    return [...new Set([code, 'en'])].flatMap((language) => {
      const parts = this.languages.find((definition) => definition.code === language)?.featureStrings;
      return [...used].flatMap((part) => {
        const key = `${language}:${part}`;
        const load = parts?.[part];
        return load && !this.#loaded.has(key) ? [{ key, language, load }] : [];
      });
    });
  }

  /** Loads a part once. */
  #start(key: string, language: string, load: TmPartLoad): Promise<void> {
    const loading = load()
      .then((table) => {
        // Merged without re-publishing the language: the localization service resolves its texts again itself.
        this.transloco.setTranslation(table, language, { merge: true, emitChange: false });
        this.#loaded.add(key);
      })
      .finally(() => this.#loading.delete(key));
    this.#loading.set(key, loading);
    return loading;
  }
}
