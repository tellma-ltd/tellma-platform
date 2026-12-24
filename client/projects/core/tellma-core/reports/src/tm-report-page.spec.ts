// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import {
  TmApiError,
  tmCodedReport,
  tmFeature,
  TmPageContexts,
  type TmAccessSummary,
  type TmJsonObject,
  type TmReportCubeMember,
  type TmReportDocument,
  type TmReportKind,
} from '@tellma/core';
import { TmEntityActions } from '@tellma/core/entity';
import { TmDetailsPageHarness, TmPageContextHarness, TmReportHostHarness, tmReportResultFixture, type TmFakeApiCall } from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// The report pages on a routed app with a scripted server: a stored
// report's page inside the details host (its action bar of Share, Refresh,
// Export and the menu's Edit and Copy link, with no details.refresh; one
// Refresh reading the record again and running it under a new generation;
// Delete's announcement with no toast, and a dashboard's Report.InUse
// refusal in the error dialog; Edit in a problem state; the report page
// context with a pivot's shown rows and the arguments' and run's errors;
// About's kind, description and Standard badge; Share's quiet re-read;
// Share and Edit disabled in a read-only or frozen tenant; a chart's Show as
// table; a pivot's Expand all and Collapse all; Copy link's announcement),
// and a coded report's page under its own header (its title, About with or
// without "Who has this", its parameter band, the header and the output
// held inside the route's box, and the forbidden view for a user without
// its securable).

/** A stored summary's document: one dimension, no parameters. */
const DOCUMENT = { formatVersion: 2, parameters: [], summary: { rows: [{ path: 'Name' }], measures: [] } } as unknown as TmReportDocument;

/** The stored report: Ahmad's summary of customers. */
const REPORT: TmJsonObject = {
  id: 5,
  title1: 'Sales by region',
  description1: 'Sales by region this year.',
  kind: 'Summary',
  root: 'acme.Customer',
  ownerId: 1,
  isActive: true,
  definitionJson: JSON.stringify(DOCUMENT),
  modifiedAt: '2026-12-01T08:00:00.0000000+00:00',
};

/** The coded report's metadata entry: a summary of customers that needs customer read. */
const CODED = {
  key: 'acme-credit-exposure',
  feature: 'acme',
  route: 'acme-reports/credit-exposure',
  securable: ['acme.Customer', 'Read'],
  kind: 'Summary',
  titleKey: 'Acme_Report_CreditExposure',
  descriptionKey: 'Acme_Report_CreditExposure_Description',
  export: 'Platform',
  parameters: [],
} as const;

/** The labels the pages read from the server. */
const LABELS = {
  Core_Report: 'Report',
  Core_Report_Plural: 'Reports',
  Acme_Report_CreditExposure: 'Credit exposure',
  Acme_Report_CreditExposure_Description: 'What each customer owes against its limit.',
};

/**
 * The record as `reports/get` and each action return it.
 *
 * @param record - What a test changes on it.
 * @param refused - What the `permissions` extra refuses on it.
 * @returns The result.
 */
function read(record: TmJsonObject = {}, refused: Readonly<Record<string, string>> = {}): TmJsonObject {
  return {
    entities: [{ ...REPORT, ...record }],
    related: { 'core.User': [{ id: 1, name1: 'Ahmad' }] },
    extras: { shares: [{ id: 5, grants: [] }], permissions: [{ id: 5, refused }] },
  } as unknown as TmJsonObject;
}

/** A run's answer: one row. */
function ran(): unknown {
  return tmReportResultFixture('Summary', { id: 5, root: 'acme.Customer', columns: [{ path: 'Name', label1: 'Name' }], rows: [['Acme']] });
}

/**
 * A chart's run: credit by region.
 *
 * @param type - The chart's type, one the facade may not draw.
 * @returns The result.
 */
function charted(type = 'column'): unknown {
  return tmReportResultFixture('Chart', {
    id: 5,
    root: 'acme.Customer',
    columns: [
      { path: 'Region', label1: 'Region' },
      { role: 'Measure', type: 'Numeric', label1: 'Credit', scale: 0 },
    ],
    rows: [
      ['East', '1200'],
      ['West', '4'],
    ],
    chart: { type: type as 'column' },
  });
}

/**
 * A member of a cube axis.
 *
 * @param id - Its id.
 * @param parent - Its parent's id.
 * @param depth - Its depth.
 * @param kind - What it is.
 * @param more - Its key and display.
 * @returns The member.
 */
function member(id: number, parent: number | undefined, depth: number, kind: TmReportCubeMember['kind'], more: Partial<TmReportCubeMember> = {}): TmReportCubeMember {
  return { id, ...(parent !== undefined && { parent }), depth, kind, dimension: 0, level: depth, ...more };
}

/**
 * A coded report's result with no root, as a coded route may send one: each
 * kind's columns named by path only, so their labels come from no entity.
 *
 * @param kind - The result's kind.
 * @param asNull - Whether the root is `null`, as on the wire, rather than missing.
 * @returns The result.
 */
function rootless(kind: TmReportKind, asNull: boolean): unknown {
  const columns = [{ path: 'Region' }, { role: 'Measure' as const, type: 'Numeric' as const, path: 'Credit', scale: 0 }];
  const result =
    kind === 'Pivot'
      ? tmReportResultFixture('Pivot', {
          columns: [
            { path: 'Region', dimension: 0, axis: 0 },
            { role: 'Measure', type: 'Numeric', path: 'Credit', scale: 0 },
          ],
          cube: {
            rowLevels: [{ dimension: 0, level: 0 }],
            columnLevels: [],
            rowMembers: [member(0, undefined, 0, 'Total'), member(1, 0, 1, 'Member', { key: 'East' }), member(2, 0, 1, 'Member', { key: 'West' })],
            columnMembers: [member(0, undefined, 0, 'Total')],
            cells: [
              [0, 0, '1204'],
              [1, 0, '1200'],
              [2, 0, '4'],
            ],
          },
        })
      : tmReportResultFixture(kind, {
          columns: kind === 'List' ? [{ path: 'Region' }, { path: 'Credit', type: 'Numeric', scale: 0 }] : columns,
          rows: [
            ['East', '1200'],
            ['West', '4'],
          ],
          ...(kind === 'Chart' && { chart: { type: 'column' as const } }),
        });
  return asNull ? { ...result, root: null } : result;
}

/** A pivot's run: centers by parent down the rows (Beta with its phantom and Beta 2 under it, and Alpha), one count measure. */
function pivoted(): unknown {
  return tmReportResultFixture('Pivot', {
    id: 5,
    root: 'test.Center',
    title: 'Centers',
    columns: [
      { kind: 'Navigation', path: 'Parent', entity: 'test.Center', label1: 'Parent', dimension: 0, axis: 0 },
      { role: 'Measure', type: 'Numeric', label1: 'Count', scale: 0 },
    ],
    cube: {
      rowLevels: [
        { dimension: 0, level: 1 },
        { dimension: 0, level: 2 },
      ],
      columnLevels: [],
      rowMembers: [
        member(0, undefined, 0, 'Total'),
        member(1, 0, 1, 'Member', { key: 1, display: { id: 1, code: 'Beta' } }),
        member(2, 1, 2, 'Phantom', { key: 1, display: { id: 1, code: 'Beta' } }),
        member(3, 1, 2, 'Member', { key: 3, display: { id: 3, code: 'Beta 2' } }),
        member(4, 0, 1, 'Member', { key: 4, display: { id: 4, code: 'Alpha' } }),
      ],
      columnMembers: [member(0, undefined, 0, 'Total')],
      cells: [
        [0, 0, '21'],
        [1, 0, '10'],
        [2, 0, '4'],
        [3, 0, '6'],
        [4, 0, '11'],
      ],
    },
    drill: { segment: 'centers', terms: [null, 'Id > 0'], columns: [], leavesOnly: false },
  });
}

describe('the report pages', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app with the stored and the coded report scripted.
   *
   * @param options - The rig's options over the pages' own.
   * @param refused - What the record's `permissions` extra refuses.
   */
  async function start(options: TmEntityRigOptions = {}, refused: Readonly<Record<string, string>> = {}): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      labels: { en: LABELS },
      metadata: { codedReports: [CODED] },
      features: [tmFeature({ key: 'gl', reports: [tmCodedReport('acme-credit-exposure', {})] })],
      ...options,
    });
    rig.api.respond('reports/get', () => read({}, refused));
    rig.api.respond('reports/run', () => ran());
    rig.api.respond('acme-reports/credit-exposure', () => ran());
  }

  /**
   * The calls to a route.
   *
   * @param route - The route.
   * @returns The calls, oldest first.
   */
  function calls(route: string): readonly TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === route);
  }

  /**
   * Opens a page and waits for its first run to land.
   *
   * @param url - The page's address.
   * @param run - The route its run calls.
   */
  async function open(url: string, run = 'reports/run'): Promise<void> {
    await rig.router.navigateByUrl(url);
    await tmSettleUntil(() => calls(run).length > 0 && document.querySelector('tm-report-host tm-skeleton') === null, 'the report runs');
    await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null, 'the action bar loads');
    await tmSettle();
  }

  /** The ids of the top page context's actions. */
  function actions(): string[] {
    return TestBed.inject(TmPageContextHarness)
      .actions()
      .map((action) => action.id);
  }

  /** The viewport before the tests, restored after each. */
  let viewport: [number, number];

  beforeEach(async () => {
    viewport = [window.innerWidth, window.innerHeight];
    // From lg, the primary actions show on the bar.
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    await browser.viewport(...viewport);
  });

  describe("a stored report's page", () => {
    it("shows Share, Refresh and Export on the bar, Edit and Copy link in the menu, and no details Refresh or Edit", async () => {
      await start();
      await open('/17/reports/5');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      expect(await page.getTitle()).toContain('Sales by region');
      expect(actions()).toEqual(expect.arrayContaining(['report.share', 'report.refresh', 'report.export', 'report.edit', 'report.copy-link']));
      expect(actions()).not.toContain('details.refresh');
      expect(actions()).not.toContain('details.edit');
      expect(actions().filter((id) => id === 'report.toggle-table' || id.startsWith('report.expand') || id.startsWith('report.collapse'))).toEqual([]);
      const bar = (await page.getActionBar())!;
      expect((await bar.getButtonIds()).slice(0, 3)).toEqual(['report.share', 'report.refresh', 'report.export']);
    });

    it('reads the report again and runs it under a new generation on one Refresh', async () => {
      await start();
      await open('/17/reports/5');
      expect([calls('reports/get').length, calls('reports/run').length]).toEqual([1, 1]);
      const host = rig.router.fixture.debugElement.query((node) => node.componentInstance instanceof TmReportHost).componentInstance as TmReportHost;
      const generation = host.generation();

      await TestBed.inject(TmPageContextHarness).invoke('report.refresh');
      await tmSettleUntil(() => calls('reports/run').length === 2 && calls('reports/get').length === 2, 'the record and the run come back');
      await tmSettle();
      expect([calls('reports/get').length, calls('reports/run').length]).toEqual([2, 2]);
      expect(host.generation()).toBeGreaterThan(generation);
    });

    it('publishes the report context over the details one, with the arguments, kind and visible rows', async () => {
      await start();
      await open('/17/reports/5');
      const context = TestBed.inject(TmPageContextHarness).top()!;
      expect(context.kind).toBe('report');
      expect(context.entity).toBe('core.Report');
      expect(context.state).toEqual({ report: 5, parameters: {}, reportKind: 'Summary', asTable: false });
      expect(context.visible?.rows?.map((row) => row.cells)).toEqual([{ Name: 'Acme' }]);
      expect(context.errors).toEqual([]);
    });

    it("publishes a pivot's shown rows by its shown columns, which Collapse all and Expand all change", async () => {
      await start();
      rig.api.respond('reports/get', () => read({ kind: 'Pivot' }));
      rig.api.respond('reports/run', () => pivoted());
      await open('/17/reports/5');
      await tmSettleUntil(() => document.querySelector('tm-report-host tm-pivot') !== null, 'the pivot renders');
      await tmSettle();
      const shown = (): unknown[] => TestBed.inject(TmPageContextHarness).top()!.visible!.rows!.map((row) => row.cells['row']);
      expect(actions()).toEqual(expect.arrayContaining(['report.expand-all', 'report.collapse-all']));
      expect(shown()).toEqual(['Alpha', 'Beta', 'Beta (direct)', 'Beta 2', 'Total']);
      const visible = TestBed.inject(TmPageContextHarness).top()!.visible!;
      expect(visible.columns).toEqual(['row', '0.0']);
      expect(visible.rows![0]!.cells).toEqual({ row: 'Alpha', '0.0': '11' });
      expect([visible.rowCount, visible.total]).toEqual([5, 5]);

      await TestBed.inject(TmPageContextHarness).invoke('report.collapse-all');
      await tmSettleUntil(() => shown().length === 3, 'the rows collapse');
      expect(shown()).toEqual(['Alpha', 'Beta', 'Total']);
      await TestBed.inject(TmPageContextHarness).invoke('report.expand-all');
      await tmSettleUntil(() => shown().length === 5, 'the rows expand');
      expect(shown()).toEqual(['Alpha', 'Beta', 'Beta (direct)', 'Beta 2', 'Total']);
    });

    it('publishes at most 200 rows by 50 columns of a long, wide list, with the uncut total and the cut marked', async () => {
      const columns = Array.from({ length: 55 }, (_, index) => ({ path: `C${index}`, label: `C${index}` }));
      const rows = Array.from({ length: 201 }, (_, row) => columns.map((_, column) => `${row}.${column}`));
      await start();
      rig.api.respond('reports/get', () => read({ kind: 'List' }));
      rig.api.respond('reports/run', () => tmReportResultFixture('List', { id: 5, root: 'acme.Customer', columns, rows, count: 201 }));
      await open('/17/reports/5');
      const visible = TestBed.inject(TmPageContexts).top()!.visible!()!;
      expect(visible.rows).toHaveLength(200);
      expect(visible.columns.map((column) => column.path)).toEqual(columns.slice(0, 50).map((column) => column.path));
      expect(Object.keys(visible.rows[0]!.cells)).toEqual(columns.slice(0, 50).map((column) => column.path));
      expect(visible.rows[199]!.cells['C49']).toBe('199.49');
      expect([visible.total, visible.truncated]).toEqual([201, true]);
    });

    it("lists an argument the run refused, then a failed run with its trace id, among the context's errors", async () => {
      const document_ = { ...DOCUMENT, parameters: [{ key: 'From', type: 'Date', label: 'From date' }] };
      await start();
      rig.api.respond('reports/get', () => read({ definitionJson: JSON.stringify(document_) }));
      rig.api.respond('reports/run', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: { code: 'validation', status: 422, instance: 'trace-5', errors: [{ path: 'arguments.From', code: 'Report.ArgumentInvalid', message: 'Invalid.' }] },
        });
      });
      await rig.router.navigateByUrl('/17/reports/5');
      const context = TestBed.inject(TmPageContextHarness);
      await tmSettleUntil(() => (context.top()?.errors ?? []).length > 0, 'the refusal lands');
      expect(context.top()!.errors).toEqual([{ source: 'validation', code: 'Report.ArgumentInvalid', message: expect.any(String), path: 'From' }]);

      rig.api.respond('reports/run', () => {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: '0af7651916cd43dd8448eb211c80319c' });
      });
      await context.invoke('report.refresh');
      await tmSettleUntil(() => (context.top()?.errors ?? []).some((error) => error.source === 'request'), 'the failure lands');
      expect(context.top()!.errors).toEqual([{ source: 'request', code: 'server', message: expect.any(String), traceId: '0af7651916cd43dd8448eb211c80319c' }]);
    });

    it("says in About the report's kind, its description in the user's content language, and Standard for a report with no owner", async () => {
      await start({ languages: 2, language: 'ar', labels: { en: LABELS, ar: LABELS } });
      rig.api.respond('reports/get', () => read({ ownerId: null, description2: 'المبيعات حسب المنطقة.' }));
      await open('/17/reports/5');
      document.querySelector<HTMLButtonElement>('[data-tm-about]')!.click();
      await tmSettleUntil(() => document.querySelector('[data-tm-about-panel]') !== null, 'About opens');
      const panel = document.querySelector<HTMLElement>('[data-tm-about-panel]')!.textContent.replace(/\s+/g, ' ');
      expect(panel).toContain('Standard');
      expect(panel).toContain('Summary');
      expect(panel).toContain('المبيعات حسب المنطقة.');
      expect(panel).not.toContain('Sales by region this year.');
    });

    it("leaves Standard out of About for a report with an owner", async () => {
      await start();
      await open('/17/reports/5');
      document.querySelector<HTMLButtonElement>('[data-tm-about]')!.click();
      await tmSettleUntil(() => document.querySelector('[data-tm-about-panel]') !== null, 'About opens');
      const panel = document.querySelector<HTMLElement>('[data-tm-about-panel]')!.textContent;
      expect(panel).toContain('Sales by region this year.');
      expect(panel).not.toContain('Standard');
    });

    it('reads the record again, quietly, once Share returns the entities it changed, and not when it closes with none', async () => {
      await start();
      await open('/17/reports/5');
      const dialog = vi.spyOn(TestBed.inject(TmEntityActions), 'dialog').mockResolvedValue(null);
      await TestBed.inject(TmPageContextHarness).invoke('report.share');
      await tmSettle();
      expect(dialog).toHaveBeenCalledWith('core.Report', 'share', [5]);
      expect(calls('reports/get').length).toBe(1);

      dialog.mockResolvedValue({ kind: 'entities', result: { ids: [5], entities: [REPORT] } });
      await TestBed.inject(TmPageContextHarness).invoke('report.share');
      await tmSettleUntil(() => calls('reports/get').length === 2, 'the record is read again');
      await tmSettle();
      // Quietly: the page keeps its output, with no skeleton.
      expect(document.querySelector('tm-report-host tm-skeleton')).toBeNull();
    });

    for (const [state, reason] of [
      ['ReadOnly', 'is read-only.'],
      ['Frozen', 'is under maintenance.'],
    ] as const) {
      it(`keeps Share and Edit in a ${state} tenant, disabled with the tenant's reason`, async () => {
        await start({ state });
        await open('/17/reports/5');
        const context = TestBed.inject(TmPageContextHarness);
        for (const id of ['report.share', 'report.edit']) {
          const action = context.action(id)!;
          expect(action).toBeDefined();
          expect(action.enabled()).toBe(false);
          expect(action.disabledReason()).toContain(reason);
        }
      });
    }

    it("toggles a chart's table, pressed while the table shows", async () => {
      await start();
      rig.api.respond('reports/get', () => read({ kind: 'Chart' }));
      rig.api.respond('reports/run', () => charted());
      await open('/17/reports/5');
      const context = TestBed.inject(TmPageContextHarness);
      await tmSettleUntil(() => context.action('report.toggle-table') !== undefined, 'Show as table registers');
      const toggle = context.action('report.toggle-table')!;
      expect([toggle.enabled(), toggle.pressed!()]).toEqual([true, false]);
      await context.invoke('report.toggle-table');
      await tmSettle();
      expect(toggle.pressed!()).toBe(true);
      expect(context.top()!.state).toEqual(expect.objectContaining({ asTable: true }));
      await context.invoke('report.toggle-table');
      await tmSettle();
      expect(toggle.pressed!()).toBe(false);
    });

    it('shows Show as table pressed and disabled for a chart that cannot plot', async () => {
      await start();
      rig.api.respond('reports/get', () => read({ kind: 'Chart' }));
      rig.api.respond('reports/run', () => charted('sankey'));
      await open('/17/reports/5');
      const context = TestBed.inject(TmPageContextHarness);
      await tmSettleUntil(() => context.action('report.toggle-table')?.pressed?.() === true, 'the chart falls back to its table');
      expect(context.action('report.toggle-table')!.enabled()).toBe(false);
    });

    it('copies the address and announces it, or announces that it could not', async () => {
      await start();
      await open('/17/reports/5');
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
      await TestBed.inject(TmPageContextHarness).invoke('report.copy-link');
      await tmSettle();
      expect(write).toHaveBeenCalledWith(window.location.href);
      expect(announce).toHaveBeenCalledWith('Link copied', 'polite');

      write.mockRejectedValue(new Error('Denied.'));
      await TestBed.inject(TmPageContextHarness).invoke('report.copy-link');
      await tmSettle();
      expect(announce).toHaveBeenLastCalledWith("The link couldn't be copied", 'polite');
    });

    it('leaves Edit out while the record refuses save, and Share out while it refuses share and publish', async () => {
      await start({}, { save: 'outside-filter', 'action:share': 'outside-filter', 'action:publish': 'outside-filter' });
      await open('/17/reports/5');
      expect(actions()).not.toContain('report.edit');
      expect(actions()).not.toContain('report.share');
      expect(actions()).toContain('report.refresh');
    });

    it('opens the studio from Edit', async () => {
      await start();
      rig.api.respond('reports/studio', {});
      await open('/17/reports/5');
      void TestBed.inject(TmPageContextHarness).invoke('report.edit');
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/5/studio', 'the studio opens');
    });

    it('offers Edit in a calculation error, which opens the studio', async () => {
      await start();
      rig.api.respond('reports/run', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-3',
            title: 'The request has errors',
            errors: [{ path: '', code: 'Report.MeasureFailed', message: 'Division by zero.', arguments: { reason: 'divide-by-zero', pointer: '/summary/measures/0' } }],
          },
        });
      });
      await rig.router.navigateByUrl('/17/reports/5');
      await tmSettleUntil(() => document.querySelector('tm-report-host [data-tm-edit]') !== null, 'the problem offers Edit');
      document.querySelector<HTMLButtonElement>('tm-report-host [data-tm-edit]')!.click();
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/5/studio', 'the studio opens');
    });

    it('deletes with the host question, then the reports page and a polite announcement, never a toast', async () => {
      await start();
      await open('/17/reports/5');
      rig.api.respond('reports/delete', null);
      rig.api.respond('reports/query', { rows: { columns: [], rows: [] }, count: 0 });
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      void TestBed.inject(TmPageContextHarness).invoke('details.delete');
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Delete');
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports', 'the reports page replaces the report');
      expect(calls('reports/delete').map((call) => call.body)).toEqual([{ ids: [5] }]);
      expect(announce).toHaveBeenCalledWith('Report deleted.', 'polite');
      expect(document.querySelector('tm-toast')).toBeNull();
    });

    it("presents a dashboard's Report.InUse refusal in the error dialog, and stays on the report", async () => {
      await start();
      await open('/17/reports/5');
      const message = 'Sales overview, Operations and 3 other dashboards show this report.';
      rig.api.respond('reports/delete', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-4',
            title: 'The request has errors',
            errors: [{ path: 'ids[0]', code: 'Report.InUse', message, arguments: { dashboards: ['Sales overview', 'Operations'], others: 3 } }],
          },
        });
      });
      void TestBed.inject(TmPageContextHarness).invoke('details.delete');
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Delete');
      await tmSettleUntil(() => document.body.textContent.includes(message), 'the error dialog names the dashboards');
      expect(document.querySelector('tm-modal-shell')).not.toBeNull();
      expect(TestBed.inject(Router).url).toBe('/17/reports/5');
      expect(document.querySelector('tm-toast')).toBeNull();
    });
  });

  describe("a coded report's page", () => {
    it('shows its title under its own header, with Refresh and Export and no Share or Edit', async () => {
      await start();
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      expect(document.querySelector('tm-report-page-body h1')!.textContent.trim()).toBe('Credit exposure');
      expect(actions()).toEqual(expect.arrayContaining(['report.refresh', 'report.export', 'report.copy-link']));
      expect(actions()).not.toContain('report.share');
      expect(actions()).not.toContain('report.edit');
      expect(TestBed.inject(TmPageContextHarness).top()!.state).toEqual(expect.objectContaining({ report: 'acme-credit-exposure', reportKind: 'Summary' }));
      // Refresh only runs it again: there is no record to read.
      await TestBed.inject(TmPageContextHarness).invoke('report.refresh');
      await tmSettleUntil(() => calls('acme-reports/credit-exposure').length === 2, 'the report runs again');
      expect(calls('reports/get')).toEqual([]);
    });

    it('says in About that it is built in, that roles grant it, and through which permission', async () => {
      await start();
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      document.querySelector<HTMLButtonElement>('tm-report-page-body [data-tm-about]')!.click();
      await tmSettleUntil(() => document.querySelector('[data-tm-about-panel]') !== null, 'About opens');
      const panel = document.querySelector<HTMLElement>('[data-tm-about-panel]')!.textContent.replace(/\s+/g, ' ');
      expect(panel).toContain('Built-in');
      expect(panel).toContain('What each customer owes against its limit.');
      expect(panel).toContain('Access to it is granted through roles.');
      expect(panel).toMatch(/Permission: /);
      expect(document.querySelector<HTMLAnchorElement>('[data-tm-who]')!.getAttribute('href')).toBe('/17/access?resource=acme.Customer&action=Read');
    });

    it('leaves "Who has this" out of About for a user who may not query roles', async () => {
      await start({ access: { isSystem: false, securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      document.querySelector<HTMLButtonElement>('tm-report-page-body [data-tm-about]')!.click();
      await tmSettleUntil(() => document.querySelector('[data-tm-about-panel]') !== null, 'About opens');
      expect(document.querySelector('[data-tm-about-panel]')!.textContent).toContain('Built-in');
      expect(document.querySelector('[data-tm-who]')).toBeNull();
    });

    it('offers Export to a user who holds its own permission alone, and downloads by its key', async () => {
      // No grant on the stored reports, which the server asks for a stored or an inline report only.
      await start({ access: { isSystem: false, securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      const saved: string[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement): void {
        saved.push(this.download);
      });
      rig.api.respond('reports/export', { fileName: 'Credit exposure.xlsx', contentType: 'application/octet-stream', blob: new Blob(['x']) });
      await TestBed.inject(TmPageContextHarness).invoke('report.export');
      await tmSettleUntil(() => saved.length > 0, 'the workbook downloads');
      expect(saved).toEqual(['Credit exposure.xlsx']);
      expect(calls('reports/export').map((call) => call.body)).toEqual([{ key: 'acme-credit-exposure', arguments: {} }]);
    });

    it("shows its parameters in its header's band", async () => {
      await start({ metadata: { codedReports: [{ ...CODED, parameters: [{ key: 'AsOf', type: 'Date' }] }] } });
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      await tmSettleUntil(() => document.querySelector('tm-page-header [tmPageHeaderBand] tm-report-parameter-bar') !== null, 'the band shows the parameters');
    });

    for (const kind of ['List', 'Summary', 'Pivot', 'Chart'] as const) {
      for (const root of ['null', 'missing'] as const) {
        it(`shows a ${kind} result whose root is ${root}, and publishes what it shows`, async () => {
          await start({ metadata: { codedReports: [{ ...CODED, kind }] } });
          rig.api.respond('acme-reports/credit-exposure', () => rootless(kind, root === 'null'));
          const errors = vi.spyOn(console, 'error');
          await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
          await tmSettleUntil(() => TestBed.inject(TmPageContextHarness).top()?.status === 'ready', 'the result shows');
          await tmSettle();
          expect(document.querySelector('tm-report-host tm-error-state')).toBeNull();
          expect(TestBed.inject(TmPageContextHarness).top()!.visible?.rowCount).toBeGreaterThan(0);
          expect(errors).not.toHaveBeenCalled();
        });
      }
    }

    it("keeps its header and its output inside the route's box, the output taking the height the header leaves", async () => {
      await start();
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      // The route's box at a fixed height, as the shell's main gives it on a page; without the app's
      // stylesheets the header is far taller than on a page, so the box is too.
      document.querySelector<HTMLElement>('tm-route-host')!.style.blockSize = '1000px';
      await tmSettle();
      const box = (selector: string): DOMRect => document.querySelector(selector)!.getBoundingClientRect();
      const route = box('tm-route-host');
      const header = box('tm-report-page-body tm-page-header');
      const output = box('tm-report-page-body tm-report-host');
      expect(route.height).toBe(1000);
      // The header keeps its own height at the top, and the output fills the rest of the route's box to its end.
      expect(header.top).toBeCloseTo(route.top, 1);
      expect(header.height).toBeGreaterThan(0);
      expect(output.top).toBeCloseTo(header.bottom, 1);
      expect(output.height).toBeGreaterThan(0);
      expect(output.bottom).toBeCloseTo(route.bottom, 1);
    });

    it("shows the forbidden view, and runs nothing, for a user without the report's permission", async () => {
      const access: Partial<TmAccessSummary> = { securables: [] };
      await start({ access });
      await rig.router.navigateByUrl('/17/reports/acme-credit-exposure');
      await tmSettleUntil(() => document.querySelector('tm-report-page-body tm-error-state') !== null, 'the forbidden view shows');
      expect(document.querySelector('tm-report-page-body tm-report-host')).toBeNull();
      expect(calls('acme-reports/credit-exposure')).toEqual([]);
    });
  });

  it('draws the stored report output through the report host', async () => {
    await start();
    await open('/17/reports/5');
    const host = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmReportHostHarness);
    expect(await host.getRows()).toEqual([['Acme']]);
  });
});
