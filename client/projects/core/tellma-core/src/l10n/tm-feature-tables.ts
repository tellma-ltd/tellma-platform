// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TranslocoService } from '@jsverse/transloco';

import type { TmFeatureStrings, TmLanguageDefinition, TmStringsFeature, TmStringTable } from '../app/tm-app-config';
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

/** Which scopes under `tm` hold each feature's strings, by how they begin; the first that takes a scope has it. A scope none takes is shared. */
export const TM_FEATURE_SCOPES: Readonly<Record<TmStringsFeature, RegExp>> = {
  admin: /^(admin|digits)/,
  // `tm.attention` itself holds the bell's, which every page shows.
  attention: /^attention./,
  dashboardEditor: /^dashboardEditor/,
  dashboards: /^(home|dashboard)/,
  details: /^details/,
  queryex: /^(queryex|pathPicker)/,
  reports: /^(report|sharing)/,
  search: /^(search|importResult)/,
  studio: /^studio/,
  support: /^support/,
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

/** The feature that a scope's strings are of, or `undefined` for a shared scope. */
function featureOf(scope: string): string | undefined {
  return Object.entries(TM_FEATURE_SCOPES).find(([, scopes]) => scopes.test(scope))?.[0];
}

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
  /** The loader of the language's own `strings()`, which win over the part. */
  readonly own: TmLanguageDefinition['strings'];
}

/** The parts of some strings in use, those of the features their views are built from included. */
function partsOf(uses: Iterable<string>): TmPartName[] {
  // A scope counts as its feature. One that no feature has is shared, and names no part.
  const names = [...uses].map((use) => (use.startsWith('scope:') ? featureOf(use.split(/[:.]/)[1]!) : use) as TmStringsFeature);
  return names.flatMap((name) => [name, ...(TM_FEATURE_NEEDS[name] ?? [])]);
}

/** The parts of the languages' strings that load by feature. */
export class TmFeatureTables {
  /** The parts loaded, by key. */
  readonly #loaded = new Set<string>();

  /** The parts loading, by key. */
  readonly #loading = new Map<string, Promise<void>>();

  /** The features' parts whose last load failed, by key. */
  readonly #lost = new Set<string>();

  /**
   * Creates the tables, with none loaded.
   *
   * @param languages - The offered languages.
   * @param uses - The strings in use, read again on every call: a feature's name, or a scope the loaded code registered,
   *   as `scope:admin.access`.
   * @param transloco - Holds the languages' strings, which a loaded table joins.
   * @param changed - Hears that texts may read otherwise from now on: a part has loaded, or cannot.
   * @param report - Hears why a part cannot load, whose texts fall back to English.
   * @param dev - Whether the app runs in development mode, so a feature whose load did not name it warns.
   */
  constructor(
    private readonly languages: readonly TmLanguageDefinition[],
    private readonly uses: ReadonlySet<string>,
    private readonly transloco: TranslocoService,
    private readonly changed: () => void,
    private readonly report: (error: unknown) => void,
    private readonly dev: boolean,
  ) {}

  /**
   * Whether a language has yet to try to load strings that are in use.
   *
   * @param code - The language.
   * @returns Whether {@link TmFeatureTables.prepare} has something to load.
   */
  lacks(code: string): boolean {
    return !!this.#untried(code).length;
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
      this.#untried(code).map((part) =>
        this.#load(part).catch((error: unknown) => {
          if (part.name === 'shared') {
            throw error;
          }
          this.report(error);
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
    return missing.length ? Promise.all(missing.map((part) => this.#load(part))) : null;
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
    if (typeof ngDevMode !== 'undefined' && ngDevMode && this.dev && parts.length) {
      console.warn(`Wrap the load of what shows this feature: tmWithStrings(load, '${partsOf([use])[0]}').`);
    }
    parts.forEach((part) => void this.#load(part).catch(this.report));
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
    if (held) {
      return false;
    }
    const part = `${code}:${featureOf(key.split('.')[1]!)}`;
    return this.#loading.has(part) && !this.#lost.has(part);
  }

  /** The parts of some strings in use that a language and English have loaders for and have not loaded. */
  #missing(code: string, uses: Iterable<string>): TmPart[] {
    const names = new Set(partsOf(uses));
    return this.languages
      .filter((language) => [code, 'en'].includes(language.code))
      .flatMap(({ code: language, featureStrings, strings: own }) =>
        [...names].flatMap((name) => {
          const key = `${language}:${name}`;
          const load = featureStrings?.[name];
          return load && !this.#loaded.has(key) ? [{ key, language, name, load, own }] : [];
        }),
      );
  }

  /** The missing parts whose load has not failed: of everything in use, unless told of what. */
  #untried(code: string, uses: Iterable<string> = ['shared', ...this.uses]): TmPart[] {
    return this.#missing(code, uses).filter(({ key }) => !this.#lost.has(key));
  }

  /** Loads a part, once at a time. */
  #load(part: TmPart): Promise<void> {
    const loading = this.#loading.get(part.key) ?? this.#fetch(part);
    this.#loading.set(part.key, loading);
    return loading;
  }

  /** Loads a part and joins it to its language. */
  async #fetch({ key, language, name, load, own }: TmPart): Promise<void> {
    try {
      const [table, strings] = await Promise.all([
        // A lost chunk is asked for again under another address, as the platform's own entry points are. The module
        // found there is the part when it exports a tree with one of the feature's scopes.
        load().catch(async (error: unknown) => {
          const tm = Object.assign({}, ...Object.values((await tmImportAgain(load)) ?? {})) as TmStringTable['tm'];
          if (Object.keys(tm).some((scope) => featureOf(scope) === name)) {
            return { tm };
          }
          throw error;
        }),
        // The browser answers a second import() from memory. Whoever loads the language hears of a failure, not the part.
        own?.().catch(() => undefined),
      ]);
      // Merged without re-publishing the language: the localization service resolves its texts again itself. The
      // language's own `strings()` go over the part, so a distribution's wording wins whichever loaded first.
      [table, strings ?? {}].forEach((tree) => this.transloco.setTranslation(tree, language, { emitChange: false }));
      this.#loaded.add(key);
      this.#lost.delete(key);
    } catch (error) {
      if (name !== 'shared') {
        this.#lost.add(key);
      }
      throw error;
    } finally {
      this.#loading.delete(key);
      this.changed();
    }
  }
}
