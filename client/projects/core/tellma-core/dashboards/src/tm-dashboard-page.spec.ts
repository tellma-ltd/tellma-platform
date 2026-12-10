// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, type TmJsonObject } from '@tellma/core';
import { TmPageState } from '@tellma/core/memory';
import {
  TmDashboardPageHarness,
  TmPageContextHarness,
  tmReportResultFixture,
  type TmDashboardGridHarness,
  type TmFakeApiCall,
} from '@tellma/core-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';

// The stored dashboard's page on a routed app with a scripted server: the
// grid of its report tiles, titled from the `view` extra and run with the
// dashboard's id; a required dashboard parameter that waits until the URL
// supplies it, and the bar in the header's band; two tiles of one summary
// report, each with its own grid state; the status line's omitted totals and
// its empty line after a failed first run; the empty state; the page's own
// actions and the `dashboard` page context; present mode, its two actions
// and its exit; and the return to the page, which shows each held result
// without a run, and a stale return, which runs every held tile.

/** A stored report's summary, as the `view` extra carries it. */
function summary(id: number, title: string, parameters: readonly TmJsonObject[] = []): TmJsonObject {
  return { id, title, kind: 'Summary', root: 'acme.Customer', parameters, isActive: true, readable: true } as unknown as TmJsonObject;
}

/** A widget row, as `dashboards/get` returns it. */
function widget(id: number, reportId: number, x: number, y: number): TmJsonObject {
  return { id, dashboardId: 3, type: 'core.report', reportId, reportKey: null, x, y, w: 6, h: 8, refreshMinutes: null, settingsJson: null };
}

/** The dashboard as a test shapes it. */
interface TmDashboardScript {
  /** Its widgets. */
  readonly widgets?: readonly TmJsonObject[];
  /** Its `view` extra's entries. */
  readonly views?: readonly TmJsonObject[];
  /** Its parameters. */
  readonly parameters?: readonly TmJsonObject[];
}

/**
 * The dashboard as `dashboards/get` returns it.
 *
 * @param script - Its widgets, their views and its parameters.
 * @returns The result.
 */
function read(script: TmDashboardScript): TmJsonObject {
  return {
    entities: [
      {
        id: 3,
        code: null,
        title: 'Sales overview',
        refreshMinutes: null,
        parametersJson: script.parameters === undefined ? null : JSON.stringify(script.parameters),
        ownerId: 1,
        basedOnId: null,
        isActive: true,
        widgets: script.widgets ?? [],
      },
    ],
    related: { 'core.User': [{ id: 1, name: 'Ahmad' }] },
    extras: { view: { widgets: script.views ?? [] }, shares: [{ id: 3, grants: [] }], permissions: [{ id: 3, refused: {} }] },
  } as unknown as TmJsonObject;
}

/**
 * A summary's run: one row of a report.
 *
 * @param id - The report's id.
 * @param totalsOmitted - Whether its totals row was left out.
 * @returns The result.
 */
function ran(id: number, totalsOmitted = false): unknown {
  return {
    ...(tmReportResultFixture('Summary', { id, root: 'acme.Customer', columns: [{ path: 'Name', label: 'Name' }], rows: [['Acme']], totalsOmitted }) as object),
    executedAt: '2026-12-10T08:00:00Z',
  };
}

/** Two tiles of two stored summaries. */
const TWO: TmDashboardScript = {
  widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0)],
  views: [
    { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center') },
    { widgetId: 42, missingAccess: null, report: summary(10, 'Credit exposure') },
  ],
};

describe('the dashboard page', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app with the dashboard and its reports' runs scripted.
   *
   * @param script - The dashboard.
   * @param run - Each run's answer, by its call.
   */
  async function start(script: TmDashboardScript, run: (call: TmFakeApiCall) => unknown = (call) => ran((call.body as { id: number }).id)): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: { Core_Dashboard: 'Dashboard', Core_Dashboard_Plural: 'Dashboards' } } });
    rig.api.respond('dashboards/get', () => read(script));
    rig.api.respond('reports/run', run);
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
   * Opens the dashboard and waits until its tiles settle.
   *
   * @param url - The page's address.
   * @param runs - How many runs the opening makes.
   */
  async function open(url: string, runs: number): Promise<void> {
    await rig.router.navigateByUrl(url);
    await tmSettleUntil(() => calls('reports/run').length >= runs && document.querySelector('tm-report-host tm-skeleton') === null, 'the tiles run');
    await tmSettle();
  }

  /** The page's harness. */
  function harness(): Promise<TmDashboardPageHarness> {
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDashboardPageHarness);
  }

  /** The page's grid. */
  async function grid(): Promise<TmDashboardGridHarness> {
    return (await (await harness()).getGrid())!;
  }

  /** The router's address. */
  function address(): string {
    return TestBed.inject(Router).url;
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
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    TestBed.resetTestingModule();
    await browser.viewport(...viewport);
  });

  it("lays out its report tiles, titled by their reports, each run once with the dashboard's id", async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);

    expect(await (await harness()).getView()).toBe('grid');
    expect(await (await grid()).getTitles()).toEqual(['Sales by center', 'Credit exposure']);
    expect(calls('reports/run').map((call) => call.body)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 9, arguments: {}, dashboardId: 3 }), expect.objectContaining({ id: 10, dashboardId: 3 })]),
    );
    expect(calls('reports/run')).toHaveLength(2);
    expect(await (await harness()).hasParameterBar()).toBe(false);
  });

  it('registers Share, Present, Refresh and Copy link, and the dashboard page context with its tiles', async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);

    expect(actions()).toEqual(expect.arrayContaining(['dashboard.share', 'dashboard.present', 'dashboard.refresh', 'dashboard.copy-link']));
    expect(actions()).not.toContain('dashboard.exit-presentation');
    const context = TestBed.inject(TmPageContextHarness).top()!;
    expect(context.kind).toBe('dashboard');
    expect(context.entity).toBe('core.Dashboard');
    expect(context.state).toMatchObject({
      dashboard: 3,
      mode: 'view',
      present: false,
      parameters: {},
      widgets: [
        { key: 'w41', type: 'core.report', title: 'Sales by center', status: 'ready' },
        { key: 'w42', type: 'core.report', title: 'Credit exposure', status: 'ready' },
      ],
    });
  });

  it('clears and runs every tile again on Refresh', async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);

    await TestBed.inject(TmPageContextHarness).invoke('dashboard.refresh');
    await tmSettleUntil(() => calls('reports/run').length === 4 && calls('dashboards/get').length === 2, 'the record and the tiles come back');
    await tmSettle();
    expect([calls('dashboards/get').length, calls('reports/run').length]).toEqual([2, 4]);
  });

  it('keeps the grid state of two tiles of one summary report apart', async () => {
    await start({
      widgets: [widget(41, 9, 0, 0), widget(42, 9, 6, 0)],
      views: [
        { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center') },
        { widgetId: 42, missingAccess: null, report: summary(9, 'Sales by center') },
      ],
    });
    await open('/17/dashboards/3', 2);

    const tiles = await (await grid()).getTiles();
    expect(await Promise.all(tiles.map((tile) => tile.getState()))).toEqual([null, null]);
    const ids = [...document.querySelectorAll('tm-report-host [role="grid"], tm-report-host table')].map((node) => node.id).filter((id) => id !== '');
    expect(new Set(ids).size).toBe(ids.length);
    expect(calls('reports/run')).toHaveLength(2);
  });

  it('waits for an unset required dashboard parameter, and runs with the value the URL supplies', async () => {
    const year = { key: 'Year', type: 'Numeric', required: true };
    const script: TmDashboardScript = {
      parameters: [year],
      widgets: [widget(41, 9, 0, 0)],
      views: [{ widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', [year]) }],
    };
    await start(script);
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.body.textContent.includes('Fill in Year above'), 'the tile waits');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(0);
    expect(TestBed.inject(TmPageContextHarness).top()!.state).toMatchObject({ widgets: [{ key: 'w41', status: 'waiting' }] });
    await tmSettleUntil(() => document.querySelector('tm-report-parameter-bar') !== null, 'the bar loads');
    expect(await (await harness()).hasParameterBar()).toBe(true);

    await open('/17/dashboards/3?p.Year=2026', 1);
    expect(calls('reports/run').at(-1)!.body).toMatchObject({ id: 9, arguments: { Year: 2026 } });
  });

  it('notes omitted totals after the time, and leaves the status line empty after a failed first run', async () => {
    await start(TWO, (call) => {
      if ((call.body as { id: number }).id === 10) {
        throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
      }
      return ran(9, true);
    });
    await open('/17/dashboards/3', 2);

    const [sales, credit] = await (await grid()).getTiles();
    expect(await sales!.getStatusLine()).toContain('Totals not shown');
    expect(await credit!.getStatusLine()).toBe('');
    expect(await credit!.isStatusPending()).toBe(false);
  });

  it('shows the empty state on a dashboard with no widgets, offering to add some to a user who may edit', async () => {
    await start({});
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-page tm-empty-state') !== null, 'the empty state shows');
    await tmSettle();

    const page = await harness();
    expect(await page.getView()).toBe('empty');
    expect(await page.getEmptyHeading()).toBe('This dashboard has no widgets yet');
    expect(await page.canAddWidgets()).toBe(true);
  });

  it('enters present mode with ?present, offering only its exit and no tile menu, and leaves it on Exit', async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);

    await TestBed.inject(TmPageContextHarness).invoke('dashboard.present');
    await tmSettleUntil(() => address().includes('present'), 'the URL turns to present mode');
    await tmSettle();
    const page = await harness();
    expect(await page.isPresenting()).toBe(true);
    expect(actions().filter((id) => id.startsWith('dashboard.'))).not.toEqual(expect.arrayContaining(['dashboard.share']));
    expect(actions()).toContain('dashboard.exit-presentation');
    const tiles = await (await grid()).getTiles();
    expect(await Promise.all(tiles.map((tile) => tile.hasMenu()))).toEqual([false, false]);
    expect(TestBed.inject(TmPageContextHarness).top()!.state).toMatchObject({ present: true });
    // The component stays, so the held tiles do not run again.
    expect(calls('reports/run')).toHaveLength(2);

    await TestBed.inject(TmPageContextHarness).invoke('dashboard.exit-presentation');
    await tmSettleUntil(() => !address().includes('present'), 'the URL leaves present mode');
    await tmSettle();
    expect(await page.isPresenting()).toBe(false);
    expect(actions()).toContain('dashboard.present');
  });

  it('opens in present mode from a bare ?present, as a kiosk bookmark holds it', async () => {
    await start(TWO);
    await open('/17/dashboards/3?present', 2);

    expect(await (await harness()).isPresenting()).toBe(true);
    expect(actions()).toContain('dashboard.exit-presentation');
  });

  it('shows each held result on a return without a run, and runs every held tile on a stale return', async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);

    await rig.router.navigateByUrl('/17');
    await tmSettle();
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-tile').length === 2, 'the tiles return');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(2);
    expect(await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()))).toEqual([
      expect.stringContaining('Updated'),
      expect.stringContaining('Updated'),
    ]);

    await rig.router.navigateByUrl('/17');
    await tmSettle();
    TestBed.inject(TmPageState).markStale({ tenantId: 17 });
    await open('/17/dashboards/3', 4);
    expect(calls('reports/run')).toHaveLength(4);
  });
});
