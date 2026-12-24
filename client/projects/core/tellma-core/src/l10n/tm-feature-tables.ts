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
//   the active one, and never fails with one. The service cannot tell which
//   features are on screen, so it neither shows one in English that it could
//   have loaded nor stays out of a language for one nobody sees. Only the
//   strings every page shows, which `strings()` loads, and this chunk can
//   fail a language. A part lost before is asked for again in each try.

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

/** The feature that a key under `tm` is of, as `tm.search.title`, or `undefined` for a shared scope's and for what is no key. */
function featureOf(key: string): string | undefined {
  return Object.entries(TM_FEATURE_SCOPES).find(([, scopes]) => scopes.test(key.split('.')[1]!))?.[0];
}

/** Starts a load in the call. One that throws instead of rejecting rejects too, so that what waits for it cleans up after it. */
const call = async <T>(load: () => Promise<T>): Promise<T> => load();

/** A part of a language that has not loaded. */
interface TmPart {
  /** The part among all the languages' parts, as `ar:search`. */
  readonly key: string;
  /** The language. */
  readonly language: string;
  /** The feature whose strings it holds. */
  readonly name: TmStringsFeature;
  /** The part's loader. */
  readonly load: NonNullable<TmFeatureStrings[TmStringsFeature]>;
  /** The loader of the language's own `strings()`, which win over the part. */
  readonly own: TmLanguageDefinition['strings'];
}

/** The parts of some strings in use, those of the features their views are built from included. */
function partsOf(uses: Iterable<string>): TmStringsFeature[] {
  // A scope counts as its feature. One that no feature has is shared, and stays a name that no part has.
  const names = [...uses].map((use) => (featureOf(use) ?? use) as TmStringsFeature);
  return names.flatMap((name) => [name, ...(TM_FEATURE_NEEDS[name] ?? [])]);
}

/** The parts of the languages' strings that load by feature. */
export interface TmFeatureTables {
  /**
   * Whether a language has yet to try to load strings that are in use.
   *
   * @param code - The language.
   * @returns Whether {@link TmFeatureTables.prepare} has something to load.
   */
  lacks(code: string): boolean;

  /**
   * Loads what a language has yet to try of every feature in use, and of
   * English's, its fallback. A feature whose strings cannot load falls back
   * to English.
   *
   * @param code - The language.
   * @returns A promise that settles once each part has loaded or failed.
   */
  prepare(code: string): Promise<unknown>;

  /**
   * Loads what a language and English lack of the features some code names,
   * a part that failed before included.
   *
   * @param code - The language.
   * @param features - The features.
   * @returns A promise that settles once they are in and rejects when one cannot load, or `null` when nothing is missing.
   */
  load(code: string, features: readonly TmStringsFeature[]): Promise<unknown> | null;

  /**
   * Loads what a language and English have yet to try of the feature that a
   * registered scope belongs to, whose code came by a load that did not name
   * it.
   *
   * @param code - The language.
   * @param use - The scope, as the uses have it.
   */
  register(code: string, use: string): void;

  /**
   * Tries again, before another language next becomes the active one, the
   * parts it lost.
   *
   * @param active - The active language, whose own lost parts keep their English until code that names them loads.
   */
  entered(active: string): void;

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
  loading(code: string, key: string): boolean;
}

/**
 * Creates the tables, with none loaded.
 *
 * @param languages - The offered languages.
 * @param uses - The strings in use, read again on every call: a feature's name, or a scope the loaded code registered,
 *   as `tm.admin.access`.
 * @param transloco - Holds the languages' strings, which a loaded table joins.
 * @param changed - Hears that texts may read otherwise from now on: a part has loaded, or cannot.
 * @param report - Hears why a part cannot load, whose texts fall back to English.
 * @param dev - Whether the app runs in development mode, so a feature whose load did not name it warns.
 * @returns The tables.
 */
export function tmFeatureTables(
  languages: readonly TmLanguageDefinition[],
  uses: ReadonlySet<string>,
  transloco: TranslocoService,
  changed: () => void,
  report: (error: unknown) => void,
  dev: boolean,
): TmFeatureTables {
  /** The parts' loads, by key: each one's while it is in flight, and `null` once the part is in. */
  const loads = new Map<string, Promise<void> | null>();

  /** The parts whose last load failed, by key. */
  const lost = new Set<string>();

  /** The parts of some strings in use that a language and English have loaders for and have not loaded. */
  const missing = (code: string, of: Iterable<string>): TmPart[] => {
    const names = new Set(partsOf(of));
    return languages
      .filter((language) => [code, 'en'].includes(language.code))
      .flatMap(({ code: language, featureStrings, strings: own }) =>
        [...names].flatMap((name) => {
          const key = `${language}:${name}`;
          const load = featureStrings?.[name];
          return load && loads.get(key) !== null ? [{ key, language, name, load, own }] : [];
        }),
      );
  };

  /** The missing parts whose load has not failed: of everything in use, unless told of what. */
  const untried = (code: string, of: Iterable<string> = uses): TmPart[] => missing(code, of).filter(({ key }) => !lost.has(key));

  /** Loads a part and joins it to its language. */
  const join = async ({ key, language, name, load, own }: TmPart): Promise<void> => {
    try {
      const [table, strings] = await Promise.all([
        // A lost chunk is asked for again under another address, as the platform's own entry points are. The module
        // found there is the part when it exports a tree with one of the feature's scopes.
        call(load).catch(async (error: unknown) => {
          const tm = Object.assign({}, ...Object.values((await tmImportAgain(load)) ?? {})) as TmStringTable['tm'];
          if (Object.keys(tm).some((scope) => featureOf(`tm.${scope}`) === name)) {
            return { tm };
          }
          throw error;
        }),
        // A repeated call answers from memory. Should it fail, what the language holds goes back over the part; whoever
        // loads the language hears of the failure, not the part.
        own ? call(own).catch(() => transloco.getTranslation(language)) : {},
      ]);
      // Merged without re-publishing the language: the localization service resolves its texts again itself. The
      // language's own `strings()` go over the part, so a distribution's wording wins whichever loaded first.
      [table, strings].forEach((tree) => transloco.setTranslation(tree, language, { emitChange: false }));
      loads.set(key, null);
      lost.delete(key);
    } catch (error) {
      loads.delete(key);
      lost.add(key);
      throw error;
    } finally {
      changed();
    }
  };

  /** Loads a part, once at a time. */
  const start = (part: TmPart): Promise<void> => {
    const load = loads.get(part.key) ?? join(part);
    loads.set(part.key, load);
    return load;
  };

  return {
    lacks: (code) => !!untried(code).length,
    prepare: (code) => Promise.all(untried(code).map((part) => start(part).catch(report))),
    load: (code, features) => {
      const parts = missing(code, features);
      return parts.length ? Promise.all(parts.map(start)) : null;
    },
    register: (code, use) => {
      const parts = untried(code, [use]).filter(({ key }) => !loads.get(key));
      if (typeof ngDevMode !== 'undefined' && ngDevMode && dev && parts.length) {
        console.warn(`Wrap the load of what shows this feature: tmWithStrings(load, '${partsOf([use])[0]}').`);
      }
      parts.forEach((part) => void start(part).catch(report));
    },
    entered: (active) => lost.forEach((key) => key.startsWith(`${active}:`) || lost.delete(key)),
    loading: (code, key) => {
      if ((transloco.getTranslation(code) as Readonly<Record<string, unknown>>)[key]) {
        return false;
      }
      const part = `${code}:${featureOf(key)}`;
      return !!loads.get(part) && !lost.has(part);
    },
  };
}
