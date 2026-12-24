// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { TM_FEATURE_SCOPES } from '../../projects/core/tellma-core/src/l10n/tm-feature-tables';

// The features whose strings a language loads by feature, held to the code:
// each load of a feature's entry point names the feature, so that its views
// never render before their strings, and each Arabic table holds the scopes
// of the feature it loads with.

const projects = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'projects');
const core = join(projects, 'core', 'tellma-core');
const arabic = join(projects, 'locale', 'tellma-locale-ar');

/** The feature whose strings each entry point's views show, by the entry point. The shell's strings are among those every page loads. */
const ENTRY_POINTS: Readonly<Record<string, string>> = {
  admin: 'admin',
  'attention-pages': 'attention',
  dashboards: 'dashboards',
  details: 'details',
  'report-studio': 'studio',
  reports: 'reports',
  search: 'search',
  sharing: 'reports',
  support: 'support',
};

/** The loads that name no feature: what they load renders nothing, or is part of a feature already loaded. */
const NAMELESS: readonly string[] = [
  // The pager of a details page the user is about to open, which has no text of its own.
  'search/src/tm-search-return.ts: details',
  // The support dialog, which the support tools' own load, which names the feature, always precedes.
  'src/support/tm-support.ts: support',
];

/** The TypeScript sources under a folder but its specs. */
function sources(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts') && !file.includes('testing'))
    .map((file) => join(folder, file));
}

/** The text of the call that opens at an offset, up to its closing parenthesis. */
function call(source: string, open: number): string {
  let depth = 0;
  for (let at = open; at < source.length; at += 1) {
    depth += source[at] === '(' ? 1 : source[at] === ')' ? -1 : 0;
    if (depth === 0) {
      return source.slice(open, at + 1);
    }
  }
  return source.slice(open);
}

/** The loads of an entry point with strings in a source, each with the text of the ɵtmWithStrings call around it, or '' for one with none. */
function loads(source: string): { readonly entry: string; readonly around: string }[] {
  const wraps = [...source.matchAll(/ɵtmWithStrings(?=\()/g)].map((match) => {
    const start = match.index + match[0].length;
    return { start, text: call(source, start) };
  });
  // An import() in code: a comment's is in backquotes or after a star, and a type's after `typeof`.
  return [...source.matchAll(/(?<!typeof |`|\* .*)import\('@tellma\/core\/([a-z-]+)'(?: as string)?\)/g)]
    .filter((match) => match[1]! in ENTRY_POINTS)
    .map((match) => ({
      entry: match[1]!,
      around: wraps.find(({ start, text }) => match.index > start && match.index < start + text.length)?.text ?? '',
    }));
}

describe('the strings that load by feature', () => {
  it("every load of a feature's entry point names the feature", () => {
    const nameless: string[] = [];
    let named = 0;
    for (const file of sources(core)) {
      for (const { entry, around } of loads(readFileSync(file, 'utf8'))) {
        if (around.includes(`'${ENTRY_POINTS[entry]!}'`)) {
          named += 1;
        } else {
          nameless.push(`${relative(core, file).replaceAll('\\', '/')}: ${entry}`);
        }
      }
    }
    expect(nameless.sort()).toEqual([...NAMELESS].sort());
    // The scan finds the loads it is about.
    expect(named).toBeGreaterThan(10);
  });

  it('every scope the core registers is one feature’s or in the tables every page loads', async () => {
    const table = async (entry: string, file: string): Promise<string[]> =>
      Object.values((await import(join(arabic, entry, `${file}.ts`))) as Record<string, object>).flatMap((tree) => Object.keys(tree));
    const shared = [
      ...(await table('platform-strings', 'strings-tm-ar')),
      ...(await table('shell-strings', 'strings-shell-ar')),
      ...(await table('pins-strings', 'strings-pins-ar')),
    ];
    const scopes = Object.values(TM_FEATURE_SCOPES).flat();
    expect(scopes.filter((scope, index) => scopes.indexOf(scope) !== index)).toEqual([]);
    const registered = sources(core).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/ɵregisterStrings\('([A-Za-z]+)/g)].map((match) => match[1]!),
    );
    expect(registered.length).toBeGreaterThan(20);
    expect([...new Set(registered)].filter((scope) => !scopes.includes(scope) && !shared.includes(scope))).toEqual([]);
  });

  it("each of Arabic's feature tables holds exactly its feature's scopes", async () => {
    // The entry point each feature loads, as the definition names it.
    const definition = readFileSync(join(arabic, 'tm-arabic.ts'), 'utf8');
    const entries = [...definition.matchAll(/^ {6}(\w+): \(\) => import\('@tellma\/locale-ar\/([a-z-]+)'\)/gm)];
    expect(entries.map((match) => match[1]).sort()).toEqual(Object.keys(TM_FEATURE_SCOPES).sort());
    for (const [, feature, entry] of entries) {
      const file = `strings-${entry!.replace(/-strings$/, '')}-ar.ts`;
      const tables = Object.values((await import(join(arabic, entry!, file))) as Record<string, object>);
      expect(tables.flatMap((tree) => Object.keys(tree)).sort(), feature).toEqual(
        [...TM_FEATURE_SCOPES[feature as keyof typeof TM_FEATURE_SCOPES]].sort(),
      );
    }
  });
});
