// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { TM_FEATURE_NEEDS, TM_FEATURE_SCOPES } from '../../projects/core/tellma-core/src/l10n/tm-feature-tables';
import { type NamedLoad, readFeatureLoads } from './feature-loads.mjs';

// The features whose strings a language loads by feature, held to the code:
// each load names the features whose strings the code behind it registers, so
// that its views never render before their strings, and each Arabic table holds the scopes
// of the feature it loads with.

const projects = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'projects');
const core = join(projects, 'core', 'tellma-core');
const arabic = join(projects, 'locale', 'tellma-locale-ar');

/** The lazy loads of the core's sources. */
const { named, main, registered } = readFeatureLoads(core);

/**
 * The declarations whose loads name no feature though the code behind them
 * registers one's strings, each with why no text of it can come before them.
 */
const NAMELESS: Readonly<Record<string, string>> = {
  'src/support/tm-support.ts#TM_SUPPORT_LOAD': "the support tools' own load, which names the feature, always precedes the dialog's",
};

/** The feature that has a scope, or `undefined` for a shared one. */
function featureOf(scope: string): string | undefined {
  return Object.entries(TM_FEATURE_SCOPES).find(([, scopes]) => scopes.test(scope))?.[0];
}

/** The features of some scopes, each with the way its strings are reached. */
function featuresOf(scopes: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...scopes].flatMap(([scope, way]) => (featureOf(scope) ? [[featureOf(scope)!, way] as const] : [])));
}

/** The features whose strings are in once a load is: those it names, those they need, and those of every load its code comes by. */
function inWith(load: NamedLoad): Set<string> {
  const own = load.names.flatMap((name) => [name, ...(TM_FEATURE_NEEDS[name as keyof typeof TM_FEATURE_NEEDS] ?? [])]);
  const [first, ...others] = load.within.map((index) => inWith(named[index]!));
  return new Set([...own, ...[...(first ?? [])].filter((name) => others.every((other) => other.has(name)))]);
}

describe('the strings that load by feature', () => {
  it('every load names the features whose strings the code behind it registers', () => {
    const missing = named.flatMap((load) => {
      const there = inWith(load);
      return [...featuresOf(load.scopes)].filter(([name]) => !there.has(name)).map(([name, way]) => `${load.at} does not name '${name}': ${way}`);
    });
    expect(missing).toEqual([]);
    // A load the walk cannot follow would pass whatever it names: write its import() inside the call.
    expect(named.filter(({ found }) => !found).map(({ at }) => at)).toEqual([]);
    // The walk finds the loads it is about, and what lies behind them.
    expect(named.length).toBeGreaterThan(40);
    expect(new Set(named.flatMap((load) => [...featuresOf(load.scopes).keys()])).size).toBe(Object.keys(TM_FEATURE_SCOPES).length);
  });

  it('no code that the app loads without a name registers the strings of a feature', () => {
    const nameless = [...featuresOf(main)].filter(([, way]) => !(way.split(' > ')[0]! in NAMELESS)).map(([name, way]) => `'${name}': ${way}`);
    expect(nameless).toEqual([]);
  });

  it('every scope the core registers is one feature’s or in the tables every page loads', async () => {
    const table = async (entry: string, file: string): Promise<string[]> =>
      Object.values((await import(join(arabic, entry, `${file}.ts`))) as Record<string, object>).flatMap((tree) => Object.keys(tree));
    const shared = [
      ...(await table('platform-strings', 'strings-tm-ar')),
      ...(await table('shell-strings', 'strings-shell-ar')),
      ...(await table('pins-strings', 'strings-pins-ar')),
    ];
    expect(registered.size).toBeGreaterThan(50);
    expect([...registered].filter((scope) => featureOf(scope) === undefined && !shared.includes(scope))).toEqual([]);
  });

  it("each of Arabic's feature tables holds exactly the scopes that the core registers of its feature", async () => {
    // The entry point each feature loads, as the definition names it.
    const definition = readFileSync(join(arabic, 'tm-arabic.ts'), 'utf8');
    const entries = [...definition.matchAll(/^ {6}(\w+): \(\) => import\('@tellma\/locale-ar\/([a-z-]+)'\)/gm)];
    expect(entries.map((match) => match[1]).sort()).toEqual(Object.keys(TM_FEATURE_SCOPES).sort());
    for (const [, feature, entry] of entries) {
      const file = `strings-${entry!.replace(/-strings$/, '')}-ar.ts`;
      const tables = Object.values((await import(join(arabic, entry!, file))) as Record<string, object>);
      expect(tables.flatMap((tree) => Object.keys(tree)).sort(), feature).toEqual(
        [...registered].filter((scope) => featureOf(scope) === feature).sort(),
      );
    }
  });
});
