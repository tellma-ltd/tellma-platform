// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TranslocoService } from '@jsverse/transloco';

import type { TmFeatureStrings, TmLanguageDefinition, TmStringsFeature, TmStringTable } from '../app/tm-app-config';
import { tmLoadOnce } from '../app/tm-load-once';
import { tmImportAgain } from '../app/tm-reimport';

// The string tables a language loads by feature (spec 0024 §7.3). This chunk
// loads with the first language that has any, so an app in English never
// carries it. A part loads once per language, and what waits for it differs:
//
// - The code of a feature waits for the parts it names and fails with them,
//   as with a lost chunk. It never waits for another feature's.
// - Code that registers its English without having named its feature waits for
//   nothing. A part it lost stays lost to it, so its texts keep their English.
// - A language waits for every part in use to load or fail before it becomes
//   the active one, and fails only with the shared part. The service cannot
//   tell which features are on screen, so it neither shows one in English that
//   it could have loaded nor stays out of a language for one nobody sees.

/** Angular's development-mode flag, which a production build defines as false. */
declare const ngDevMode: unknown;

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
export const TM_FEATURE_NEEDS: Readonly<Partial<Record<TmStringsFeature, readonly TmStringsFeature[]>>> = {
  admin: ['details'],
  dashboards: ['attention'],
  reports: ['details'],
  studio: ['reports', 'details', 'queryex'],
};

/** The feature of each scope. */
const FEATURES = new Map(Object.entries(TM_FEATURE_SCOPES).flatMap(([feature, scopes]) => scopes.map((scope) => [scope, feature as TmStringsFeature])));

/** The name of a part of a language's strings. */
type TmPartName = keyof TmFeatureStrings;

/** One part's loader. */
type TmPartLoad = NonNullable<TmFeatureStrings[TmPartName]>;

/** A part of a language that has not loaded. */
interface TmPart {
  /** The part among all the languages' parts, as `ar:search`. */
  readonly key: string;
  /** The language. */
  readonly language: string;
  /** The part's name. */
  readonly name: TmPartName;
  /** The part's loader. */
  readonly load: TmPartLoad;
}

/** What the tables tell the localization service. */
export interface TmFeatureTablesEvents {
  /** Texts may read otherwise from now on: a part has loaded, or cannot. */
  readonly changed: () => void;
  /** A part cannot load, and its texts fall back to English. */
  readonly lost: (error: unknown) => void;
}

/** The parts of some strings in use, those of the features their views are built from included. */
function partsOf(uses: Iterable<string>): Set<TmPartName> {
  // A scope counts as its feature. One that no feature has is shared, and names no part.
  const names = [...uses].map((use) => FEATURES.get(use.split(/[:.]/, 2)[1]!) ?? (use as TmStringsFeature));
  return new Set(names.flatMap((name) => [name, ...(TM_FEATURE_NEEDS[name] ?? [])]));
}

/** The parts of the languages' strings that load by feature. */
export class TmFeatureTables {
  /** The parts loaded, by key. */
  readonly #loaded = new Set<string>();

  /** The parts loading, by key. */
  readonly #loading = new Map<string, Promise<void>>();

  /** The features' parts whose last load failed, by key. */
  readonly #lost = new Set<string>();

  /** Each language's table of its `strings()`, loaded once. */
  readonly #strings = new Map<string, () => Promise<TmStringTable | undefined>>();

  /**
   * Creates the tables, with none loaded.
   *
   * @param languages - The offered languages.
   * @param uses - The strings in use, read again on every call: a feature's name, or a scope the loaded code registered,
   *   as `scope:admin.access`.
   * @param transloco - Holds the languages' strings, which a loaded table joins.
   * @param events - What the tables tell their owner.
   * @param dev - Whether the app runs in development mode, so a feature whose load did not name it warns.
   */
  constructor(
    private readonly languages: readonly TmLanguageDefinition[],
    private readonly uses: ReadonlySet<string>,
    private readonly transloco: TranslocoService,
    private readonly events: TmFeatureTablesEvents,
    private readonly dev: boolean,
  ) {}

  /**
   * Whether a language has yet to try to load strings that are in use.
   *
   * @param code - The language.
   * @returns Whether {@link TmFeatureTables.prepare} has something to load.
   */
  lacks(code: string): boolean {
    return this.#untried(code, ['shared', ...this.uses]).length > 0;
  }

  /**
   * Loads what a language has yet to try of the shared strings and of every
   * feature in use, and of English's, its fallback. A feature whose strings
   * cannot load falls back to English and does not fail the language.
   *
   * @param code - The language.
   * @returns A promise that settles once each part has loaded or failed, and rejects when the shared part cannot load.
   */
  async prepare(code: string): Promise<void> {
    await Promise.all(
      this.#untried(code, ['shared', ...this.uses]).map((part) =>
        this.#load(part).catch((error: unknown) => {
          if (part.name === 'shared') {
            throw error;
          }
          this.events.lost(error);
        }),
      ),
    );
  }

  /**
   * Loads what a language and English lack of the features some code names,
   * a part that failed before included.
   *
   * @param code - The language.
   * @param features - The features.
   * @returns A promise that settles once they are in and rejects when one cannot load, or `null` when nothing is missing.
   */
  load(code: string, features: readonly TmStringsFeature[]): Promise<unknown> | null {
    const missing = this.#missing(code, features);
    return missing.length > 0 ? Promise.all(missing.map((part) => this.#load(part))) : null;
  }

  /**
   * Loads what a language and English have yet to try of the feature that a
   * registered scope belongs to, whose code came by a load that did not name
   * it.
   *
   * @param code - The language.
   * @param use - The scope, as the uses have it.
   */
  register(code: string, use: string): void {
    const parts = this.#untried(code, [use]).filter(({ key }) => !this.#loading.has(key));
    if (typeof ngDevMode !== 'undefined' && ngDevMode && this.dev && parts.length > 0) {
      const name = [...partsOf([use])][0];
      console.warn(
        `The "${code}" strings of the feature "${name}" start to load only now that its code runs, so its texts show "…" until ` +
          `they are in. Name the feature where its code loads: tmWithStrings(() => import('…'), '${name}').`,
      );
    }
    parts.forEach((part) => void this.#load(part).catch(this.events.lost));
  }

  /**
   * Tries again, before another language next becomes the active one, the
   * parts it lost.
   *
   * @param active - The active language, whose own lost parts keep their English until code that names them loads.
   */
  entered(active: string): void {
    this.#lost.forEach((key) => key.startsWith(`${active}:`) || this.#lost.delete(key));
  }

  /**
   * Whether a language lacks a key's text while the key's feature is first
   * loading its strings there, so that the text is not known yet. A page's
   * title, which the shared strings hold, is known throughout, and a text
   * that fell back to English keeps it while a lost part loads again.
   *
   * @param code - The language.
   * @param key - The key, such as `tm.search.title`.
   * @returns Whether to wait for the text.
   */
  loading(code: string, key: string): boolean {
    const held = (this.transloco.getTranslation(code) as Readonly<Record<string, unknown>>)[key];
    const part = `${code}:${FEATURES.get(key.split('.', 2)[1]!)}`;
    return !held && this.#loading.has(part) && !this.#lost.has(part);
  }

  /** The parts of some strings in use that a language and English have loaders for and have not loaded. */
  #missing(code: string, uses: Iterable<string>): TmPart[] {
    const names = [...partsOf(uses)];
    return [...new Set([code, 'en'])].flatMap((language) => {
      const parts = this.languages.find((definition) => definition.code === language)?.featureStrings;
      return names.flatMap((name) => {
        const key = `${language}:${name}`;
        const load = parts?.[name];
        return load && !this.#loaded.has(key) ? [{ key, language, name, load }] : [];
      });
    });
  }

  /** The missing parts whose load has not failed. */
  #untried(code: string, uses: Iterable<string>): TmPart[] {
    return this.#missing(code, uses).filter(({ key }) => !this.#lost.has(key));
  }

  /** Loads a part, once at a time. */
  #load({ key, language, name, load }: TmPart): Promise<void> {
    let loading = this.#loading.get(key);
    if (loading === undefined) {
      // A lost chunk is asked for again under another address, as the platform's own entry points are. The module found
      // there is the part when it exports a tree with one of the feature's scopes.
      const again = async (error: unknown): Promise<Partial<TmStringTable>> => {
        if (name !== 'shared') {
          const tm = Object.assign({}, ...Object.values((await tmImportAgain(load)) ?? {})) as TmStringTable['tm'];
          if (TM_FEATURE_SCOPES[name].some((scope) => scope in tm)) {
            return { tm };
          }
        }
        throw error;
      };
      loading = Promise.all([load().catch(again), this.#own(language)])
        .then(([table, own]) => {
          // Merged without re-publishing the language: the localization service resolves its texts again itself. The
          // language's own `strings()` go over the part, so a distribution's wording wins whichever loaded first.
          for (const strings of [table, own ?? {}]) {
            this.transloco.setTranslation(strings, language, { merge: true, emitChange: false });
          }
          this.#loaded.add(key);
          this.#lost.delete(key);
        })
        .catch((error: unknown) => {
          if (name !== 'shared') {
            this.#lost.add(key);
          }
          throw error;
        })
        .finally(() => {
          this.#loading.delete(key);
          this.events.changed();
        });
      this.#loading.set(key, loading);
    }
    return loading;
  }

  /** A language's `strings()`, which a part never overrides. Whoever loads the language hears of their failure, not the part. */
  #own(language: string): Promise<TmStringTable | undefined> {
    let own = this.#strings.get(language);
    if (own === undefined) {
      own = tmLoadOnce(async () => this.languages.find((definition) => definition.code === language)?.strings?.());
      this.#strings.set(language, own);
    }
    return own().catch(() => undefined);
  }
}
