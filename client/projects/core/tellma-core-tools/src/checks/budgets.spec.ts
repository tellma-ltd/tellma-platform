// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fixtureSourceMap, type FixtureRun } from '../../fixtures/source-maps.js';
import { tmCompressedSize } from '../common/files.js';
import { TmBuildFailure } from '../common/problems.js';
import { TmBuildGraph, type TmBuildModule } from '../output/stats.js';
import {
  TM_BUDGETS,
  TM_LAZY_BUDGET_PREFIX,
  tmBootScriptBudget,
  tmBudgetProblems,
  tmFormatBudgetReport,
  tmMeasureBudgets,
  tmReadBudgetLevels,
  tmSettingsTabModules,
  type TmBudgetFigure,
} from './budgets.js';

describe('the budget levels', () => {
  it("are the platform's, with the boot script's growing per further string table", () => {
    const { levels, problems } = tmReadBudgetLevels(undefined, 2, 'acme');
    expect(problems).toEqual([]);
    expect(levels.get('initialJs')).toEqual({ warn: 230, error: 260 });
    expect(levels.get('workerShell')).toEqual({ warn: 1536, error: null });
    expect(levels.get('corePrimaryFirstFrame')).toEqual({ warn: null, error: 56 });
    expect(levels.get('bootScript')).toEqual({ warn: null, error: 3.55 });
    expect(tmBootScriptBudget(1)).toBe(3.15);
    expect(tmBootScriptBudget(3)).toBe(3.95);
    expect([...levels.keys()]).toEqual(TM_BUDGETS.map((budget) => budget.name));
  });

  it('take a raise with its note, and report a raise without one', () => {
    const noted = tmReadBudgetLevels({ initialJs: { error: 280, note: 'The report studio moved into the shell.' } }, 1, 'acme');
    expect(noted.problems).toEqual([]);
    expect(noted.levels.get('initialJs')).toEqual({ warn: 230, error: 280 });

    const bare = tmReadBudgetLevels({ initialJs: { error: 280 }, initialCss: { error: 41, note: '  ' }, workerShell: { warn: 2048 } }, 1, 'acme');
    expect(bare.problems.map((problem) => [problem.code, problem.severity, problem.key, problem.feature])).toEqual([
      ['budget-note-missing', 'error', 'budget:initialJs', 'acme'],
      ['budget-note-missing', 'error', 'budget:initialCss', 'acme'],
      ['budget-note-missing', 'error', 'budget:workerShell', 'acme'],
    ]);
  });

  it("raise the @tellma/core primary's level only with a note", () => {
    const noted = tmReadBudgetLevels({ corePrimaryFirstFrame: { error: 57, note: 'The launcher grew the shell share by 2 KB.' } }, 1, 'acme');
    expect(noted.problems).toEqual([]);
    expect(noted.levels.get('corePrimaryFirstFrame')).toEqual({ warn: null, error: 57 });

    const bare = tmReadBudgetLevels({ corePrimaryFirstFrame: { error: 57 } }, 1, 'acme');
    expect(bare.problems).toEqual([
      {
        code: 'budget-note-missing',
        severity: 'error',
        key: 'budget:corePrimaryFirstFrame',
        feature: 'acme',
        message: "The budget 'corePrimaryFirstFrame' is raised above the platform's level without a \"note\" saying why.",
      },
    ]);
    // A lower level, or a warn level where the platform sets none, needs no note.
    expect(tmReadBudgetLevels({ corePrimaryFirstFrame: { warn: 45, error: 48 } }, 1, 'acme').problems).toEqual([]);
  });

  it('take a lowered level or a new level without a note', () => {
    const { levels, problems } = tmReadBudgetLevels({ initialJs: { warn: 200, error: 220 }, workerShell: { error: 2048 } }, 1, 'acme');
    expect(problems).toEqual([]);
    expect(levels.get('initialJs')).toEqual({ warn: 200, error: 220 });
    expect(levels.get('workerShell')).toEqual({ warn: 1536, error: 2048 });
  });

  it('refuse a malformed setting or an unknown budget', () => {
    expect(() => tmReadBudgetLevels([], 1, 'acme')).toThrow(/must be an object/);
    expect(() => tmReadBudgetLevels({ initialJS: { error: 300, note: 'x' } }, 1, 'acme')).toThrow(/unknown budget 'initialJS'/);
    expect(() => tmReadBudgetLevels({ initialJs: { error: '300' } }, 1, 'acme')).toThrow(/positive number of KB/);
  });
});

describe('the budget figures', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir !== undefined) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('measure the initial set, each route beyond it, the shell group and the coded reports', () => {
    dir = mkdtempSync(join(tmpdir(), 'tm-budgets-'));
    // Incompressible content, so each figure is about its raw size.
    const files: Record<string, number> = {
      'main-A.js': 4000,
      'shared-B.js': 2000,
      'search-C.js': 3000,
      'entity-D.js': 1000,
      'echarts-E.js': 5000,
      'styles-F.css': 600,
      'details-G.js': 1500,
      'tm-boot.js': 900,
    };
    for (const [name, size] of Object.entries(files)) {
      writeFileSync(join(dir, name), randomBytes(size));
    }
    const graph = new TmBuildGraph([
      {
        path: 'main-A.js',
        inputs: ['src/main.ts'],
        imports: [{ path: 'shared-B.js', kind: 'static' }, { path: 'search-C.js', kind: 'dynamic' }, { path: 'details-G.js', kind: 'dynamic' }],
      },
      { path: 'shared-B.js', inputs: ['node_modules/@angular/core/fesm2022/core.mjs'], imports: [] },
      {
        path: 'search-C.js',
        inputs: ['node_modules/@tellma/core/fesm2022/tellma-core-search.mjs'],
        imports: [{ path: 'entity-D.js', kind: 'static' }, { path: 'shared-B.js', kind: 'static' }],
      },
      { path: 'entity-D.js', inputs: ['../tellma-core/entity/src/x.ts'], imports: [] },
      { path: 'echarts-E.js', inputs: ['node_modules/.pnpm/echarts@6.0.0/node_modules/echarts/lib/echarts.js'], imports: [] },
      { path: 'details-G.js', inputs: ['node_modules/@tellma/core/fesm2022/tellma-core-details.mjs'], imports: [{ path: 'entity-D.js', kind: 'static' }] },
    ]);
    const figures = tmMeasureBudgets({
      browserDir: dir,
      sourceMapsDir: join(dir, 'maps'),
      graph,
      initialJs: graph.staticClosure(['main-A.js']),
      initialCss: ['styles-F.css'],
      shell: ['main-A.js', 'shared-B.js'],
      codedReports: [{ key: 'trial-balance' }],
    });
    const byName = new Map(figures.map((figure) => [figure.name, figure]));
    const near = (name: string, bytes: number, count: number): void => {
      const figure = byName.get(name)!;
      expect(figure.files, name).toBe(count);
      expect(figure.gzip, name).toBeGreaterThanOrEqual(bytes);
      expect(figure.gzip, name).toBeLessThan(bytes + 60 * Math.max(count, 1));
      expect(figure.brotli, name).toBeGreaterThan(0);
    };
    near('initialJs', 6000, 2);
    near('initialCss', 600, 1);
    near('searchRoute', 4000, 2);
    near('detailsRoute', 2500, 2);
    near('echartsEngine', 5000, 1);
    near('workerShell', 6000, 2);
    // No module of the @tellma/core primary is in this build: that is a fault, never a zero.
    expect(byName.get('corePrimaryFirstFrame')).toMatchObject({ files: 0, unmeasurable: expect.stringMatching(/^No module of the build is the @tellma\/core primary's/) });
    const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
    expect(tmBudgetProblems(figures, levels, 'acme').map((problem) => [problem.code, problem.severity, problem.key])).toEqual([
      // The details page is in the build and an editable grid's chunks are not; it has no other interaction's page.
      ['budget-unmeasurable', 'error', 'budget:editableGrid'],
      ['budget-unmeasurable', 'error', 'budget:corePrimaryFirstFrame'],
    ]);
    near('bootScript', 900, 1);
    expect(byName.get('codedReports')!.files).toBe(1);
    expect(figures.filter((figure) => !figure.name.startsWith(TM_LAZY_BUDGET_PREFIX)).map((figure) => figure.name)).toEqual(TM_BUDGETS.map((budget) => budget.name));
  });

  it('give each lazily loaded chunk a line of its own, a route or not, with no level', () => {
    dir = mkdtempSync(join(tmpdir(), 'tm-budgets-'));
    const files: Record<string, number> = { 'main-A.js': 1000, 'search-B.js': 1000, 'editor-C.js': 3000, 'page-D.js': 2000, 'shared-E.js': 500, 'tm-boot.js': 900 };
    for (const [name, size] of Object.entries(files)) {
      writeFileSync(join(dir, name), randomBytes(size));
    }
    const graph = new TmBuildGraph([
      // main imports the search route and a page lazily, and its own shared chunk lazily too.
      {
        path: 'main-A.js',
        inputs: ['src/main.ts'],
        imports: [{ path: 'search-B.js', kind: 'dynamic' }, { path: 'page-D.js', kind: 'dynamic' }, { path: 'shared-E.js', kind: 'static' }, { path: 'shared-E.js', kind: 'dynamic' }],
      },
      // The search route defers an editor, which the route's own figure leaves out.
      { path: 'search-B.js', inputs: ['node_modules/@tellma/core/fesm2022/tellma-core-search.mjs'], imports: [{ path: 'editor-C.js', kind: 'dynamic' }] },
      { path: 'editor-C.js', inputs: ['src/editor.ts'], imports: [{ path: 'shared-E.js', kind: 'static' }], entryPoint: 'src/editor.ts' },
      { path: 'page-D.js', inputs: ['src/page.ts'], imports: [], entryPoint: 'src/page.ts' },
      { path: 'shared-E.js', inputs: ['src/shared.ts'], imports: [] },
    ]);
    const figures = tmMeasureBudgets({
      browserDir: dir,
      sourceMapsDir: join(dir, 'maps'),
      graph,
      initialJs: graph.staticClosure(['main-A.js']),
      initialCss: [],
      shell: [],
      codedReports: undefined,
    });
    const lazy = figures.filter((figure) => figure.name.startsWith(TM_LAZY_BUDGET_PREFIX));
    expect(lazy.map((figure) => [figure.name, figure.files])).toEqual([
      ['lazy:src/editor.ts', 1],
      ['lazy:src/page.ts', 1],
      // The search route's own chunk, which its budget covers too, named by a module it holds; the shared chunk is there from the start.
      ['lazy:@tellma/core/fesm2022/tellma-core-search.mjs', 1],
    ]);
    expect(lazy[0]!.gzip).toBeGreaterThanOrEqual(3000);
    expect(figures.find((figure) => figure.name === 'searchRoute')!.files).toBe(1);
    // A line with no level is printed and never a problem.
    const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
    expect(tmBudgetProblems(lazy, levels, 'acme')).toEqual([]);
    expect(tmFormatBudgetReport(lazy, levels)).toMatch(/^lazy:src\/editor\.ts +\d+\.\d\d +\d+\.\d\d +- +- +1$/m);
  });

  it("measure a route as its host's chunk and the layouts on it, leaving what the platform loads on use to lines of their own", () => {
    dir = mkdtempSync(join(tmpdir(), 'tm-budgets-'));
    const core = '../../client/projects/core/tellma-core';
    // A workspace build: the details host, a layout importing the entity
    // entry point for its view, and the entity entry point's action dialog,
    // which reaches the heavy editors only through import(); the editors use
    // the details context, as a field in a dialog does. A settings tab's
    // body uses the details kit too, through the admin pages' entry point,
    // and so does a layout that reuses an admin locale field.
    const files: Record<string, number> = {
      'main-A.js': 1000,
      'details-B.js': 2000,
      'layout-C.js': 1500,
      'entity-D.js': 3000,
      'dialog-E.js': 2500,
      'editors-F.js': 40000,
      'tab-G.js': 800,
      'admin-H.js': 30000,
      'layout-I.js': 700,
      'tm-boot.js': 900,
    };
    for (const [name, size] of Object.entries(files)) {
      writeFileSync(join(dir, name), randomBytes(size));
    }
    const graph = new TmBuildGraph([
      {
        path: 'main-A.js',
        inputs: ['src/main.ts'],
        imports: [
          { path: 'details-B.js', kind: 'dynamic' },
          { path: 'layout-C.js', kind: 'dynamic' },
          { path: 'tab-G.js', kind: 'dynamic' },
          { path: 'layout-I.js', kind: 'dynamic' },
        ],
        entryPoint: 'src/main.ts',
      },
      { path: 'details-B.js', inputs: [`${core}/details/src/tm-details-host.ts`], imports: [{ path: 'entity-D.js', kind: 'static' }], entryPoint: `${core}/details/public-api.ts` },
      {
        path: 'layout-C.js',
        inputs: ['src/app/customers/customer-details.ts'],
        imports: [{ path: 'details-B.js', kind: 'static' }, { path: 'entity-D.js', kind: 'static' }],
        entryPoint: 'src/app/customers/customer-details.ts',
      },
      { path: 'entity-D.js', inputs: [`${core}/entity/src/tm-value.ts`], imports: [{ path: 'dialog-E.js', kind: 'dynamic' }], entryPoint: `${core}/entity/public-api.ts` },
      {
        path: 'dialog-E.js',
        inputs: [`${core}/entity/src/tm-action-dialog.ts`],
        imports: [{ path: 'editors-F.js', kind: 'static' }],
        entryPoint: `${core}/entity/src/tm-action-dialog.ts`,
      },
      { path: 'editors-F.js', inputs: [`${core}/entity/src/tm-value-editor.ts`, `${core}/details/src/tm-details-context.ts`], imports: [] },
      {
        path: 'tab-G.js',
        inputs: ['src/app/settings/invoicing-tab.ts'],
        imports: [{ path: 'admin-H.js', kind: 'static' }, { path: 'details-B.js', kind: 'static' }],
        entryPoint: 'src/app/settings/invoicing-tab.ts',
      },
      { path: 'admin-H.js', inputs: [`${core}/admin/src/settings/tm-setting-field.ts`], imports: [{ path: 'details-B.js', kind: 'static' }], entryPoint: `${core}/admin/public-api.ts` },
      {
        path: 'layout-I.js',
        inputs: ['src/app/centers/center-details.ts'],
        imports: [{ path: 'admin-H.js', kind: 'static' }, { path: 'details-B.js', kind: 'static' }],
        entryPoint: 'src/app/centers/center-details.ts',
      },
    ]);
    const figures = tmMeasureBudgets({
      browserDir: dir,
      sourceMapsDir: join(dir, 'maps'),
      graph,
      initialJs: graph.staticClosure(['main-A.js']),
      initialCss: [],
      shell: [],
      codedReports: undefined,
      settingsTabs: new Set(['src/app/settings/invoicing-tab.ts']),
    });
    const byName = new Map(figures.map((figure) => [figure.name, figure]));

    // The host, both layouts, the entity view and the admin parts the second
    // layout reuses: about 37.2 KB, never the editors' 40.
    const details = byName.get('detailsRoute')!;
    expect(details.files).toBe(5);
    expect(details.gzip).toBeGreaterThanOrEqual(37200);
    expect(details.gzip).toBeLessThan(37200 + 300);
    // No search host is in the build, and the details layout is not a search layout.
    expect(byName.get('searchRoute')!.files).toBe(0);
    // The dialog loads on use, with the editors: a line of its own.
    const dialog = byName.get(`${TM_LAZY_BUDGET_PREFIX}${core}/entity/src/tm-action-dialog.ts`)!;
    expect(dialog.files).toBe(2);
    expect(dialog.gzip).toBeGreaterThanOrEqual(42500);
    // The settings tab loads on the settings page, with the admin pages: its line is its only figure, never the details route's.
    expect(figures.filter((figure) => figure.name.startsWith(TM_LAZY_BUDGET_PREFIX)).map((figure) => figure.name)).toEqual([
      `${TM_LAZY_BUDGET_PREFIX}${core}/details/public-api.ts`,
      `${TM_LAZY_BUDGET_PREFIX}${core}/entity/src/tm-action-dialog.ts`,
      `${TM_LAZY_BUDGET_PREFIX}src/app/customers/customer-details.ts`,
      `${TM_LAZY_BUDGET_PREFIX}src/app/centers/center-details.ts`,
      `${TM_LAZY_BUDGET_PREFIX}src/app/settings/invoicing-tab.ts`,
    ]);
  });

  describe('of an interaction', () => {
    const packages = 'node_modules/@tellma';
    /** An entry point's own chunk of a built package. */
    const entry = (folder: string, name: string): string => `${packages}/${folder === 'tellma-core' ? 'core' : 'core-ui'}/fesm2022/${folder}-${name}.mjs`;
    /** An entry point's lazy chunk of a built package, as the build names it. */
    const chunk = (folder: string, name: string): string => `${packages}/${folder === 'tellma-core' ? 'core' : 'core-ui'}/fesm2022/${folder}-${name}-DVbGRaZ-.mjs`;

    /** One file of the build: its bytes, the module it starts at or holds, and what it imports. */
    interface Piece {
      /** The size, in incompressible bytes. */
      readonly size: number;
      /** The module it starts at. */
      readonly starts?: string;
      /** The modules it only holds, with their bytes. */
      readonly holds?: Readonly<Record<string, number>>;
      /** The files it imports statically. */
      readonly needs?: readonly string[];
      /** The files it loads with import(). */
      readonly loads?: readonly string[];
    }

    /** Every page and interaction with a level, over the packages' built bundles. */
    const PIECES: Readonly<Record<string, Piece>> = {
      'main.js': { size: 1000, starts: 'src/main.ts', needs: ['first.js'] },
      'first.js': { size: 1000, holds: { 'node_modules/@angular/core/fesm2022/core.mjs': 1 } },
      // The details page, and a distribution's layout that loads the grid itself.
      'details.js': { size: 3000, starts: entry('tellma-core', 'details'), needs: ['first.js', 'kit.js'] },
      'kit.js': { size: 2000, holds: { '../tellma-core/entity/src/a.ts': 1 } },
      'layout.js': { size: 500, starts: 'src/app/customers/customer-details.ts', needs: ['details.js', 'grid.js'] },
      'grid.js': { size: 9000, holds: { '../tellma-core-ui/grid/tm-grid.ts': 100, '../tellma-core-ui/grid-engine/tm-engine.ts': 8900 } },
      // An editable grid: four chunks, one shared with the details page.
      'child.js': { size: 1100, starts: chunk('tellma-core', 'details-tm-child-grid-view'), needs: ['grid.js', 'kit.js'] },
      'editors.js': { size: 4000, holds: { [entry('tellma-core', 'entity-editing')]: 4000 }, needs: ['first.js', 'kit.js'] },
      'editing.js': { size: 1200, starts: entry('tellma-core-ui', 'grid-editing') },
      'parts.js': { size: 1300, starts: chunk('tellma-core-ui', 'grid-grid-deferred') },
      // The reports page, a report's page, the studio with its three parts, and the chart with its engine.
      'reports.js': { size: 2100, starts: entry('tellma-core', 'reports'), needs: ['kit.js'] },
      'list.js': { size: 600, starts: chunk('tellma-core', 'reports-tm-reports-page-body'), needs: ['reports.js'] },
      'report.js': { size: 700, starts: chunk('tellma-core', 'reports-tm-report-page-body'), needs: ['reports.js', 'grid.js'] },
      'studio.js': { size: 5000, starts: entry('tellma-core', 'report-studio'), needs: ['reports.js', 'details.js'] },
      'definition.js': { size: 1400, starts: chunk('tellma-core', 'report-studio-tm-studio-definition') },
      'preview.js': { size: 1500, starts: chunk('tellma-core', 'report-studio-tm-studio-preview') },
      'checks.js': { size: 1600, starts: chunk('tellma-core', 'report-studio-tm-studio-checks') },
      'chart.js': { size: 1700, starts: chunk('tellma-core', 'reports-tm-report-chart'), needs: ['reports.js', 'grid.js'] },
      'engine.js': { size: 20000, starts: chunk('tellma-core-ui', 'chart-chart-engine') },
      // The dashboard's page, and its editor.
      'dashboards.js': { size: 800, starts: entry('tellma-core', 'dashboards') },
      'dashboard.js': { size: 900, starts: chunk('tellma-core', 'dashboards-tm-dashboard-page'), needs: ['dashboards.js', 'kit.js'] },
      'editor.js': { size: 2500, starts: chunk('tellma-core', 'dashboards-tm-dashboard-editor'), needs: ['dashboard.js', 'kit.js'] },
    };

    /**
     * Measures a build of the pieces.
     *
     * @param pieces - The files; main.js loads every one that starts at a module.
     * @returns The figures by name.
     */
    function measure(pieces: Readonly<Record<string, Piece>>): Map<string, TmBudgetFigure> {
      // A test measures several builds, so the folder of an earlier one goes first.
      if (dir !== undefined) {
        rmSync(dir, { recursive: true, force: true });
      }
      const folder = mkdtempSync(join(tmpdir(), 'tm-budgets-'));
      dir = folder;
      writeFileSync(join(folder, 'tm-boot.js'), '');
      for (const [file, { size }] of Object.entries(pieces)) {
        writeFileSync(join(folder, file), randomBytes(size));
      }
      // An entry point's bundle imports its own chunks by relative path; everything else is imported by package name.
      const modules = Object.values(pieces).flatMap(({ starts, holds }) => (starts === undefined ? Object.keys(holds!) : [starts]));
      const entryOf = (module: string): string =>
        module.replace(/^(.*?tellma-(?:core-ui|core)-(?:grid|chart|details|report-studio|reports|dashboards))-.*-DVbGRaZ-\.mjs$/, '$1.mjs').replace(/\/src\/tm-[^/]+\.ts$/, '/public-api.ts');
      const graph = new TmBuildGraph(
        Object.entries(pieces).map(([path, { starts, holds, needs, loads }]) => ({
          path,
          inputs: starts === undefined ? Object.keys(holds!) : [starts],
          ...(holds !== undefined && { bytes: holds }),
          ...(starts !== undefined && { entryPoint: starts }),
          imports: [
            ...(needs ?? []).map((need) => ({ path: need, kind: 'static' as const })),
            ...(loads ?? []).map((load) => ({ path: load, kind: 'dynamic' as const })),
            ...(path === 'main.js' ? Object.keys(pieces).filter((file) => file !== path).map((file) => ({ path: file, kind: 'dynamic' as const })) : []),
          ],
        })),
        [...new Set([...modules, ...modules.map(entryOf)])].map((path) => ({
          path,
          imports: modules.filter((module) => module !== path && entryOf(module) === path).map((module) => ({ path: module, relative: true, dynamic: true })),
        })),
      );
      const figures = tmMeasureBudgets({
        browserDir: folder,
        sourceMapsDir: join(folder, 'maps'),
        graph,
        initialJs: graph.staticClosure(['main.js']),
        initialCss: [],
        shell: [],
        codedReports: undefined,
      });
      return new Map(figures.map((figure) => [figure.name, figure]));
    }

    it("is what it loads beyond the first frame and the platform's own page it starts from, a distribution's layouts left out", () => {
      const figures = measure(PIECES);
      const loads = (name: string): string[] => figures.get(name)!.parts!.map((part) => part.name);
      // --- The grid counts though a layout on the details route loads it; the code shared with the page does not ---
      expect(loads('editableGrid')).toEqual([
        'tellma-core-ui/grid-engine',
        'tellma-core/entity-editing',
        'tellma-core-ui/grid/grid-deferred',
        'tellma-core-ui/grid-editing',
        'tellma-core/details/tm-child-grid-view',
      ]);
      expect(figures.get('editableGrid')!.gzip).toBeGreaterThanOrEqual(16600);
      expect(figures.get('editableGrid')!.gzip).toBeLessThan(16600 + 5 * 60);
      expect(figures.get('editableGrid')!.files).toBe(5);
      // --- The studio's parts and the details host, which the reports page doesn't load ---
      expect(loads('reportStudio')).toEqual([
        'tellma-core/report-studio',
        'tellma-core/details',
        'tellma-core/report-studio/tm-studio-checks',
        'tellma-core/report-studio/tm-studio-preview',
        'tellma-core/report-studio/tm-studio-definition',
      ]);
      // --- The chart's renderer and engine, without the grid the report's page has shown its table with ---
      expect(figures.get('firstChart')!.files).toBe(2);
      expect(figures.get('firstChart')!.gzip).toBeGreaterThanOrEqual(21700);
      expect(figures.get('dashboardEditor')!.files).toBe(1);
    });

    it('is not measurable when a chunk it reads has gone, and is no figure in a build without it', () => {
      const without = (...files: readonly string[]): Record<string, Piece> => Object.fromEntries(Object.entries(PIECES).filter(([file]) => !files.includes(file)));
      const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
      const renamed = measure(without('parts.js', 'editor.js'));
      expect(tmBudgetProblems(['editableGrid', 'reportStudio', 'dashboardEditor'].map((name) => renamed.get(name)!), levels, 'acme').map(({ code, severity, key, message }) => [code, severity, key, message])).toEqual([
        ['budget-unmeasurable', 'error', 'budget:editableGrid', 'The build has no chunk of its own for tellma-core-ui/grid/grid-deferred.'],
        ['budget-unmeasurable', 'error', 'budget:dashboardEditor', 'The build has no chunk of its own for tellma-core/dashboards/tm-dashboard-editor.'],
      ]);

      const none = measure({ 'main.js': PIECES['main.js']!, 'first.js': PIECES['first.js']!, 'details.js': PIECES['details.js']!, 'kit.js': PIECES['kit.js']! });
      expect(none.get('reportStudio')).toEqual({ name: 'reportStudio', gzip: 0, brotli: 0, files: 0 });
    });

    it('is not measurable when its files load a platform chunk with import() that neither it nor a later action is said to load', () => {
      const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
      /** The pieces, with the studio's definition loading some files with import(). */
      const loading = (loads: readonly string[], more: Readonly<Record<string, Piece>>): Map<string, TmBudgetFigure> =>
        measure({ ...PIECES, ...more, 'definition.js': { ...PIECES['definition.js']!, loads } });

      // --- Part of the definition moved behind an import() of its own ---
      const moved = { 'moved.js': { size: 700, starts: chunk('tellma-core', 'report-studio-tm-studio-fields') } };
      const [problem, ...others] = tmBudgetProblems([...loading(['moved.js'], moved).values()].filter((figure) => figure.name in { reportStudio: 0, editableGrid: 0, firstChart: 0, dashboardEditor: 0 }), levels, 'acme');
      expect(others).toEqual([]);
      expect(problem).toMatchObject({ code: 'budget-unmeasurable', severity: 'error', key: 'budget:reportStudio' });
      expect(problem!.message).toBe(
        "The interaction's files load tellma-core/report-studio/tm-studio-fields with import(), and the budget doesn't say when. In INTERACTIONS of @tellma/core-tools (src/checks/budgets.ts), " +
          `add each to the interaction's "opens" when it loads without another action of the user's, or to its "later" when it waits for one.`,
      );

      // --- One a later action is said to load, one the page has already, and one that is not the platform's ---
      const later = { 'item.js': { size: 700, starts: chunk('tellma-core', 'report-studio-tm-studio-item-editor') }, 'own.js': { size: 90, starts: 'src/app/own.ts' } };
      const measured = loading(['item.js', 'reports.js', 'own.js'], later).get('reportStudio')!;
      expect(measured.unmeasurable).toBeUndefined();
      expect(measured.parts!.map((part) => part.name)).not.toContain('tellma-core/report-studio/tm-studio-item-editor');
    });

    it("over its level names what grew by the baseline's own names, over the published packages as over their sources", () => {
      const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
      const { baseline } = TM_BUDGETS.find((budget) => budget.name === 'dashboardEditor')!;
      const editor = 'tellma-core/dashboards/tm-dashboard-editor';
      expect(Object.keys(baseline!)).toContain(editor);
      /** The message of a build whose dashboard editor is one file starting at a module. */
      const message = (starts: string): string => {
        const figure = measure({ ...PIECES, 'editor.js': { ...PIECES['editor.js']!, starts, size: 20 * 1024 } }).get('dashboardEditor')!;
        return tmBudgetProblems([figure], levels, 'acme')[0]!.message;
      };
      const grown = new RegExp(`Grown since the platform's level was set: ${editor} 20\\.\\d\\d KB \\(\\+\\d\\.\\d\\d\\)\\.$`);
      expect(message(chunk('tellma-core', 'dashboards-tm-dashboard-editor'))).toMatch(grown);
      expect(message('../tellma-core/dashboards/src/tm-dashboard-editor.ts')).toMatch(grown);
    });

    it("over its level names the interaction and the files that grew since the level was set", () => {
      const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
      const { baseline } = TM_BUDGETS.find((budget) => budget.name === 'dashboardEditor')!;
      const files = Object.entries(baseline!).map(([name, kb]) => ({ name, gzip: kb * 1024 }));
      expect(files.length).toBeGreaterThan(1);
      const [first, ...rest] = files;
      const figure = (parts: readonly { readonly name: string; readonly gzip: number }[]): TmBudgetFigure => ({ name: 'dashboardEditor', gzip: 30 * 1024, brotli: 0, files: parts.length, parts });
      const message = (parts: readonly { readonly name: string; readonly gzip: number }[]): string => {
        const [problem] = tmBudgetProblems([figure(parts)], levels, 'acme');
        expect(problem).toMatchObject({ code: 'budget-exceeded', key: 'budget:dashboardEditor' });
        return problem!.message;
      };
      const kb = (part: { readonly gzip: number }): string => (part.gzip / 1024).toFixed(2);

      // --- One grown, one new, the rest as they were or a few bytes off ---
      const grown = { name: first!.name, gzip: first!.gzip + 1.5 * 1024 };
      const drifted = rest.map((part) => ({ ...part, gzip: part.gzip + 20 }));
      expect(message([grown, ...drifted, { name: 'tellma-core-ui/tree', gzip: 9 * 1024 }, { name: 'lucide/dist/esm/icons/plus.mjs', gzip: 250 }])).toBe(
        `30.00 KB gzip is over the budget's error level of 19 KB. Grown since the platform's level was set: tellma-core-ui/tree 9.00 KB (new), ${grown.name} ${kb(grown)} KB (+1.50).`,
      );
      // --- None grown: a distribution lowered the level, or small files add up ---
      expect(message(files)).toContain(` No file grew by 0.05 KB since the platform's level was set; the largest: ${first!.name} ${kb(first!)} KB`);
    });

    it('has a baseline of the files its level was set from, which add up to less than the level', () => {
      const interactions = TM_BUDGETS.filter((budget) => budget.baseline !== undefined);
      expect(interactions.map((budget) => budget.name)).toEqual(['editableGrid', 'reportStudio', 'firstChart', 'dashboardEditor']);
      for (const { name, error, baseline } of interactions) {
        const total = Object.values(baseline!).reduce((sum, kb) => sum + kb, 0);
        expect(total, name).toBeLessThanOrEqual(error!);
        // Only the files under half a KB are left out, so the listed ones are nearly all of it.
        expect(total, name).toBeGreaterThan(error! - 3);
      }
    });
  });

  it("find the settings tabs' bodies among the import() calls of the distribution's declarations", () => {
    dir = mkdtempSync(join(tmpdir(), 'tm-budgets-'));
    mkdirSync(join(dir, 'src', 'app'), { recursive: true });
    // A feature that overrides an entity's layout and adds a settings tab: only the tab's body is one.
    // The layout's module has no file, as a module the build made up would not.
    mkdirSync(join(dir, 'src', 'app', 'settings'));
    writeFileSync(join(dir, 'src', 'app', 'settings', 'invoicing-tab.ts'), 'export default class InvoicingTab {}');
    writeFileSync(
      join(dir, 'src', 'app', 'acme.feature.ts'),
      [
        "export const acmeFeature = tmFeature({",
        "  key: 'acme',",
        "  overrides: [tmEntity('gl.Center', { details: () => import('./centers/my-center-details') })],",
        "  settingsTabs: [{ category: 'invoicing', component: () => import('./settings/invoicing-tab') }],",
        '});',
      ].join('\n'),
    );
    const graph = new TmBuildGraph(
      [],
      [
        {
          path: 'src/app/acme.feature.ts',
          imports: [
            { path: 'src/app/centers/my-center-details.ts', relative: true },
            { path: 'src/app/settings/invoicing-tab.ts', relative: true },
          ],
        },
        { path: 'src/app/centers/my-center-details.ts', imports: [] },
        { path: 'src/app/settings/invoicing-tab.ts', imports: [] },
        { path: 'node_modules/@tellma/core/fesm2022/tellma-core.mjs', imports: [] },
      ],
    );

    expect([...tmSettingsTabModules(graph, dir)]).toEqual(['src/app/settings/invoicing-tab.ts']);
  });

  describe("the @tellma/core primary's figure", () => {
    const core = '../../client/projects/core/tellma-core';
    const angular = 'node_modules/@angular/core/fesm2022/core.mjs';
    /** A random run of code with no line break, which gzip barely shrinks. */
    const piece = (bytes: number): string => randomBytes(bytes).toString('base64');
    const pieces = { a1: piece(3000), a2: piece(2000), b: piece(1500), lazy: piece(4000), app: piece(1000), ng: piece(2500) };

    /**
     * The build: the app's main file mixes app, Angular and primary code; a
     * static chunk is primary only; a lazy chunk holds primary code too. The
     * stats count each module's bytes in each file as the maps attribute them.
     *
     * @param root - Whether the primary's public API is among the modules.
     */
    function build(root = true): { readonly graph: TmBuildGraph; readonly dir: string } {
      const folder = mkdtempSync(join(tmpdir(), 'tm-budgets-'));
      dir = folder;
      const modules: TmBuildModule[] = [
        ...(root ? [{ path: `${core}/public-api.ts`, imports: [{ path: `${core}/src/a.ts`, relative: true }, { path: `${core}/src/b.ts`, relative: true }] }] : []),
        { path: `${core}/src/a.ts`, imports: [{ path: `${core}/src/lazy.ts`, relative: true }, { path: angular, relative: false }] },
        { path: `${core}/src/b.ts`, imports: [] },
        { path: `${core}/src/lazy.ts`, imports: [] },
        { path: 'src/main.ts', imports: [{ path: `${core}/public-api.ts`, relative: false }, { path: angular, relative: false }] },
        { path: 'src/other.ts', imports: [] },
        { path: angular, imports: [] },
      ];
      const graph = new TmBuildGraph(
        [
          {
            path: 'main-A.js',
            inputs: ['src/main.ts', `${core}/src/a.ts`, angular],
            bytes: { 'src/main.ts': pieces.app.length, [`${core}/src/a.ts`]: pieces.a1.length + pieces.a2.length, [angular]: pieces.ng.length },
            imports: [{ path: 'chunk-B.js', kind: 'static' }, { path: 'other-D.js', kind: 'static' }, { path: 'lazy-C.js', kind: 'dynamic' }],
          },
          // The public API is a list of re-exports: a module with no code of its own in the file.
          { path: 'chunk-B.js', inputs: [`${core}/src/b.ts`, `${core}/public-api.ts`], bytes: { [`${core}/src/b.ts`]: pieces.b.length, [`${core}/public-api.ts`]: 0 }, imports: [] },
          { path: 'lazy-C.js', inputs: [`${core}/src/lazy.ts`], bytes: { [`${core}/src/lazy.ts`]: pieces.lazy.length }, imports: [] },
          { path: 'other-D.js', inputs: ['src/other.ts'], bytes: { 'src/other.ts': 500 }, imports: [] },
        ],
        modules,
      );
      // --- The files and their maps; the file with no primary module has no map, and none is read ---
      const sources = ['src/main.ts', `${core}/src/a.ts`, angular, `${core}/src/b.ts`, `${core}/src/lazy.ts`];
      const files: Record<string, { code: string; lines: FixtureRun[][] }> = {
        'main-A.js': {
          code: `${pieces.app}${pieces.a1}\n${pieces.a2}${pieces.ng}`,
          lines: [
            [[0, 0], [pieces.app.length, 1]],
            [[0, 1], [pieces.a2.length, 2]],
          ],
        },
        'chunk-B.js': { code: pieces.b, lines: [[[0, 3]]] },
        'lazy-C.js': { code: pieces.lazy, lines: [[[0, 4]]] },
      };
      mkdirSync(join(folder, 'maps'));
      for (const [name, file] of Object.entries(files)) {
        writeFileSync(join(folder, name), file.code);
        writeFileSync(join(folder, 'maps', `${name}.map`), fixtureSourceMap(sources, file.lines));
      }
      writeFileSync(join(folder, 'other-D.js'), piece(500));
      writeFileSync(join(folder, 'tm-boot.js'), 'void 0;');
      return { graph, dir: folder };
    }

    /** Measures the build with its initial set: main and its static imports, unless a case gives another. */
    const measure = (graph: TmBuildGraph, root: string, initial: Iterable<string> = ['main-A.js']): TmBudgetFigure =>
      tmMeasureBudgets({
        browserDir: root,
        sourceMapsDir: join(root, 'maps'),
        graph,
        initialJs: graph.staticClosure(initial),
        initialCss: [],
        shell: [],
        codedReports: undefined,
      }).find((figure) => figure.name === 'corePrimaryFirstFrame')!;

    it("is the primary's code in the initial files alone, compressed together", () => {
      const { graph, dir: root } = build();
      // In file order: the static chunk, then main's two runs; the lazy chunk's
      // code is not on the first frame, and the app's and Angular's code is not the primary's.
      expect(measure(graph, root)).toEqual({ name: 'corePrimaryFirstFrame', ...tmCompressedSize(`${pieces.b}${pieces.a1}${pieces.a2}`), files: 2 });
    });

    it('fails the build when a file holding primary code has no source map', () => {
      const { graph, dir: root } = build();
      rmSync(join(root, 'maps', 'chunk-B.js.map'));
      expect(() => measure(graph, root)).toThrow(TmBuildFailure);
      expect(() => measure(graph, root)).toThrow(/chunk-B\.js\.map does not exist/);
    });

    it("is not measurable when one file's map names its sources otherwise than the stats", () => {
      const { graph, dir: root } = build();
      // The static chunk's map is right; main's names its primary module by another path, so main's share would drop out.
      writeFileSync(join(root, 'maps', 'main-A.js.map'), fixtureSourceMap(['src/main.ts', '/elsewhere/src/a.ts', angular], [[[0, 0], [pieces.app.length, 1]], [[0, 1], [pieces.a2.length, 2]]]));
      expect(measure(graph, root)).toEqual({
        name: 'corePrimaryFirstFrame',
        gzip: 0,
        brotli: 0,
        files: 0,
        unmeasurable: `The source map of main-A.js attributes 0 bytes to the @tellma/core primary, where the build's stats count ${pieces.a1.length + pieces.a2.length}; the two disagree on what the file holds.`,
      });
    });

    it("is not measurable when a file's map gives the primary more than the stats, past the band", () => {
      const { graph, dir: root } = build();
      // Main's map gives Angular's code to the primary module as well.
      writeFileSync(join(root, 'maps', 'main-A.js.map'), fixtureSourceMap(['src/main.ts', `${core}/src/a.ts`], [[[0, 0], [pieces.app.length, 1]], [[0, 1]]]));
      expect(measure(graph, root).unmeasurable).toMatch(/^The source map of main-A\.js attributes \d+ bytes to the @tellma\/core primary, where the build's stats count \d+;/);
    });

    it('takes a separator or two the maps give beyond the stats, within the band', () => {
      const { graph, dir: root } = build();
      // Main's map runs the primary's module 40 bytes into Angular's code: unmapped code a run carries with it.
      writeFileSync(join(root, 'maps', 'main-A.js.map'), fixtureSourceMap(['src/main.ts', `${core}/src/a.ts`, angular], [[[0, 0], [pieces.app.length, 1]], [[0, 1], [pieces.a2.length + 40, 2]]]));
      expect(measure(graph, root)).toMatchObject({ files: 2 });
      expect(measure(graph, root).unmeasurable).toBeUndefined();
    });

    it('is not measurable when no module is the primary, rather than reading zero', () => {
      const { graph, dir: root } = build(false);
      expect(measure(graph, root)).toMatchObject({ files: 0, gzip: 0, unmeasurable: expect.stringMatching(/^No module of the build is the @tellma\/core primary's/) });
    });

    it('is not measurable when no initial file holds primary code, rather than reading zero', () => {
      const { graph, dir: root } = build();
      // Only the app's own chunk is initial; the primary sits in files the first frame does not load.
      expect(measure(graph, root, ['other-D.js'])).toMatchObject({
        files: 0,
        unmeasurable: 'No initial file holds code of the @tellma/core primary, which every app loads at startup.',
      });
      const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
      expect(tmBudgetProblems([measure(graph, root, ['other-D.js'])], levels, 'acme')).toEqual([
        {
          code: 'budget-unmeasurable',
          severity: 'error',
          key: 'budget:corePrimaryFirstFrame',
          feature: 'acme',
          message: 'No initial file holds code of the @tellma/core primary, which every app loads at startup.',
        },
      ]);
    });
  });

  it('report a figure over its error level as an error, over its warn level as a warning', () => {
    const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
    const figure = (name: string, kb: number): TmBudgetFigure => ({ name, gzip: kb * 1024, brotli: kb * 900, files: 1 });
    const problems = tmBudgetProblems([figure('initialJs', 240), figure('initialCss', 41), figure('bootScript', 3), figure('workerShell', 1600)], levels, 'acme');
    expect(problems).toEqual([
      { code: 'budget-warning', severity: 'warning', key: 'budget:initialJs', feature: 'acme', message: "240.00 KB gzip is over the budget's warn level of 230 KB." },
      { code: 'budget-exceeded', severity: 'error', key: 'budget:initialCss', feature: 'acme', message: "41.00 KB gzip is over the budget's error level of 40 KB." },
      { code: 'budget-warning', severity: 'warning', key: 'budget:workerShell', feature: 'acme', message: "1600.00 KB gzip is over the budget's warn level of 1536 KB." },
    ]);
    expect(tmBudgetProblems([figure('initialJs', 261)], levels, 'acme').map((problem) => problem.code)).toEqual(['budget-exceeded']);
  });

  it("fail the @tellma/core primary over 56 KB, and pass it at 56 KB or under", () => {
    const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
    const primary = (bytes: number): TmBudgetFigure => ({ name: 'corePrimaryFirstFrame', gzip: bytes, brotli: bytes, files: 2 });
    expect(tmBudgetProblems([primary(56 * 1024 + 1)], levels, 'acme')).toEqual([
      { code: 'budget-exceeded', severity: 'error', key: 'budget:corePrimaryFirstFrame', feature: 'acme', message: "56.00 KB gzip is over the budget's error level of 56 KB." },
    ]);
    expect(tmBudgetProblems([primary(56 * 1024)], levels, 'acme')).toEqual([]);
    expect(tmBudgetProblems([primary(37 * 1024)], levels, 'acme')).toEqual([]);
    // A distribution's noted raise moves the line.
    const raised = tmReadBudgetLevels({ corePrimaryFirstFrame: { error: 57, note: 'A share grew.' } }, 1, 'acme').levels;
    expect(tmBudgetProblems([primary(56.95 * 1024)], raised, 'acme')).toEqual([]);
  });

  it('print gzip and Brotli beside the levels', () => {
    const { levels } = tmReadBudgetLevels(undefined, 1, 'acme');
    const report = tmFormatBudgetReport(
      [
        { name: 'initialJs', gzip: 102_400, brotli: 92_160, files: 3 },
        { name: 'echartsEngine', gzip: 0, brotli: 0, files: 0 },
      ],
      levels,
    );
    expect(report.split('\n')).toEqual([
      'Budget         Gzip KB  Brotli KB  Warn  Error  Files',
      'initialJs       100.00      90.00   230    260      3',
      'echartsEngine        -          -     -    200      0',
      '',
    ]);
  });
});
