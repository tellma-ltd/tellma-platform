// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { describe, expect, it } from 'vitest';

import { TmBuildGraph, tmEntryPointModule, tmEntryPointRoot, tmPackageFileNames, type TmBuildModule, type TmBuildOutput } from './stats.js';

/** One file of a build: the module it starts at when the build says so, and the modules it holds with their bytes. */
interface HeldFile {
  /** The module it starts at. */
  readonly starts?: string;
  /** The modules it holds, with their bytes. */
  readonly holds: Readonly<Record<string, number>>;
}

/**
 * The names a build gives its files.
 *
 * @param files - The files, by path.
 * @param chunks - The modules each package's bundle or source loads with a relative import(), by the importing module.
 * @returns Each file's name, in the files' order.
 */
function namesOf(files: Readonly<Record<string, HeldFile>>, chunks: Readonly<Record<string, readonly string[]>>): string[] {
  const outputs: TmBuildOutput[] = Object.entries(files).map(([path, { starts, holds }]) => ({
    path,
    inputs: Object.keys(holds),
    bytes: holds,
    imports: [],
    ...(starts !== undefined && { entryPoint: starts }),
  }));
  const modules: TmBuildModule[] = Object.entries(chunks).map(([path, imported]) => ({
    path,
    imports: imported.map((chunk) => ({ path: chunk, relative: true, dynamic: true })),
  }));
  return Object.keys(files).map(tmPackageFileNames(new TmBuildGraph(outputs, modules)));
}

describe('the tests of an entry point', () => {
  it("take the module a published package exports, and the one it keeps the entry point's own code in, but no lazy chunk", () => {
    const bundle = 'node_modules/@tellma/core/fesm2022/tellma-core-details';
    for (const test of [tmEntryPointRoot('tellma-core', 'details'), tmEntryPointModule('tellma-core', 'details')]) {
      expect(test(`${bundle}.mjs`)).toBe(true);
      expect(test(`${bundle}-tellma-core-details-B1c2-_e4.mjs`)).toBe(true);
      expect(test(`${bundle}-tm-details-save-B1c2D3e4.mjs`)).toBe(false);
      expect(test('node_modules/@tellma/core/fesm2022/tellma-core-details-kit.mjs')).toBe(false);
    }
  });
});

describe("a file's name by the Tellma packages", () => {
  /** What the two forms of one build are both named. */
  const NAMES = [
    'tellma-core',
    'tellma-core/tm-zone-check',
    'tellma-core/details',
    'tellma-core/details/tm-child-grid-view',
    'tellma-core-ui/grid-editing',
    'tellma-core-ui/grid',
    'tellma-core-ui/grid/grid-deferred',
    'tellma-core/reports/tm-report-chart',
    'tellma-core-ui/calendar-umalqura',
    '@angular/cdk/fesm2022/dialog.mjs',
  ];
  const DIALOG = { 'node_modules/@angular/cdk/fesm2022/dialog.mjs': 9 };

  it("is the entry point's, or its lazy chunk's without the hash, over the published packages", () => {
    const core = 'node_modules/@tellma/core/fesm2022/tellma-core';
    const ui = 'node_modules/@tellma/core-ui/fesm2022/tellma-core-ui';
    expect(
      namesOf(
        {
          'a.js': { holds: { [`${core}-tellma-core-B1c2D3e4.mjs`]: 9, [`${core}.mjs`]: 1 } },
          // A hash may hold a dash or an underscore, at either end too.
          'b.js': { starts: `${core}-tm-zone-check-_a-B2c3-.mjs`, holds: {} },
          // An entry point's own code, whose exporting module leaves no trace in the file.
          'c.js': { holds: { [`${core}-details-tellma-core-details-B1c2D3e4.mjs`]: 9 } },
          'd.js': { starts: `${core}-details-tm-child-grid-view-DVbGRaZ-.mjs`, holds: {} },
          'e.js': { holds: { [`${ui}-grid-editing.mjs`]: 9 } },
          'f.js': { holds: { [`${ui}-grid-tellma-core-ui-grid-B1c2D3e4.mjs`]: 9 } },
          'g.js': { starts: `${ui}-grid-grid-deferred-B1c2D3e4.mjs`, holds: {} },
          // The renderer a page loads, held with the code of the entry point it draws with, of which it has less.
          'j.js': { holds: { [`${ui}-chart.mjs`]: 9, [`${core}-reports-tm-report-chart-B1c2D3e4.mjs`]: 5 } },
          // An entry point whose last word has a hash's length, which no bundle imports by a relative path.
          'h.js': { starts: `${ui}-calendar-umalqura.mjs`, holds: {} },
          'i.js': { holds: DIALOG },
        },
        {
          [`${core}.mjs`]: [`${core}-tellma-core-B1c2D3e4.mjs`, `${core}-tm-zone-check-_a-B2c3-.mjs`],
          [`${core}-details.mjs`]: [`${core}-details-tellma-core-details-B1c2D3e4.mjs`, `${core}-details-tm-child-grid-view-DVbGRaZ-.mjs`],
          [`${ui}-grid.mjs`]: [`${ui}-grid-tellma-core-ui-grid-B1c2D3e4.mjs`, `${ui}-grid-grid-deferred-B1c2D3e4.mjs`],
          [`${core}-reports.mjs`]: [`${core}-reports-tm-report-chart-B1c2D3e4.mjs`],
          [`${ui}-chart.mjs`]: [],
          [`${ui}-grid-editing.mjs`]: [],
          [`${ui}-calendar-umalqura.mjs`]: [],
        },
      ),
    ).toEqual(NAMES);
  });

  it("is the same over the packages' sources, though the build doesn't say where every file starts", () => {
    const core = '../../client/projects/core/tellma-core';
    const ui = '../../client/projects/core/tellma-core-ui';
    expect(
      namesOf(
        {
          'a.js': { holds: { [`${core}/src/http/tm-api.ts`]: 9 } },
          'b.js': { starts: `${core}/src/zone/tm-zone-check.ts`, holds: { [`${core}/src/zone/tm-zone-check.ts`]: 1 } },
          'c.js': { holds: { [`${core}/details/src/tm-details-frame.ts`]: 9, [`${core}/details/public-api.ts`]: 0 } },
          // Its largest module is a helper of the one it starts at.
          'd.js': { holds: { [`${core}/details/src/tm-grid-rows.ts`]: 9, [`${core}/details/src/tm-child-grid-view.ts`]: 5 } },
          'e.js': { starts: `${ui}/grid-editing/public-api.ts`, holds: { [`${ui}/grid-editing/tm-grid-editing.ts`]: 9 } },
          'f.js': { holds: { [`${ui}/grid/internal/grid-core.ts`]: 9 } },
          'g.js': { starts: `${ui}/grid/internal/grid-deferred.ts`, holds: { [`${ui}/grid/internal/grid-deferred.ts`]: 9 } },
          'j.js': { holds: { [`${ui}/chart/tm-chart.ts`]: 9, [`${ui}/chart/public-api.ts`]: 0, [`${core}/reports/src/tm-report-chart.ts`]: 5 } },
          'h.js': { starts: `${ui}/calendar-umalqura/public-api.ts`, holds: { [`${ui}/calendar-umalqura/umalqura.ts`]: 9 } },
          'i.js': { holds: DIALOG },
        },
        {
          [`${core}/src/zone/tm-zone.ts`]: [`${core}/src/zone/tm-zone-check.ts`],
          [`${core}/details/src/tm-child-grid.ts`]: [`${core}/details/src/tm-child-grid-view.ts`],
          [`${core}/reports/src/tm-report-host.ts`]: [`${core}/reports/src/tm-report-chart.ts`],
          [`${ui}/grid/tm-grid.ts`]: [`${ui}/grid/internal/grid-deferred.ts`],
        },
      ),
    ).toEqual(NAMES);
  });
});
