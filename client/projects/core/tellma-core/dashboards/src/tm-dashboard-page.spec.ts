// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Location } from '@angular/common';
import { SpyLocation } from '@angular/common/testing';
import type { Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import {
  TM_NOW,
  TmApiError,
  tmPreferenceKey,
  TmPreferences,
  TmUrls,
  type TmAccessSummary,
  type TmJson,
  type TmJsonObject,
  type TmReportArgs,
  type TmReportResult,
  ɵTmChunkRecovery,
} from '@tellma/core';
import { TmPageState, tmPageStateKey, type TmPageStateKey } from '@tellma/core/memory';
import type { ɵTmReportBarSource } from '@tellma/core/reports';
import {
  TmDashboardPageHarness,
  TmPageContextHarness,
  tmReportResultFixture,
  type TmDashboardGridHarness,
  type TmFakeApiCall,
} from '@tellma/core-testing';
import { type Mock } from 'vitest';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { ɵTmDashboardChunks } from './tm-dashboard-chunks';
import { TmDashboardPage } from './tm-dashboard-page';

// The stored dashboard's page on a routed app with a scripted server: the
// grid of its report tiles, titled from the `view` extra and run with the
// dashboard's id; a required dashboard parameter that waits until the URL
// supplies it, and the bar in the header's band; two tiles of one summary
// report, each with its own grid state; the status line's omitted totals and
// its empty line after a failed first run; the empty state; a stored report
// the server denies, and a coded one the user may not run or the app lacks;
// the page's own actions and the `dashboard` page context, each tile loading
// until its first run lands; Refresh and a tile's Refresh with their
// announcements; a report tile's menu; where the arguments come from and
// where a commit writes them, and the "Report default" a parameter shows;
// present mode, its two actions, its browser APIs, the host's actions held
// meanwhile, and its exits; the return to the page, which shows each held
// result without a run unless the arguments that feed it changed, and a
// stale return, which runs every held tile over what it shows and marks
// the held numbers stale when that run fails, once per mark, and a write to
// a report or to a tile's rows, which marks it, and a report's write,
// which reads the dashboard and its tiles' titles again; the held numbers marked
// stale when a silent run fails over them, a mark that edit mode, the way
// back from it and a return keep until a run succeeds; a held tile that
// waits and then runs with the value set meanwhile, after an Edit's Cancel
// and after a return, and one whose rows a refusal revoked; the report entry
// point that does not load, for the page and for a tile; and the page's
// telemetry.

/** A stored report's summary, as the `view` extra carries it. */
function summary(id: number, title: string, parameters: readonly TmJsonObject[] = []): TmJsonObject {
  return { id, title1: title, kind: 'Summary', root: 'acme.Customer', parameters, isActive: true, readable: true } as unknown as TmJsonObject;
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
        title1: 'Sales overview',
        refreshMinutes: null,
        parametersJson: script.parameters === undefined ? null : JSON.stringify(script.parameters),
        ownerId: 1,
        basedOnId: null,
        isActive: true,
        widgets: script.widgets ?? [],
      },
    ],
    related: { 'core.User': [{ id: 1, name1: 'Ahmad' }] },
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
    ...(tmReportResultFixture('Summary', { id, root: 'acme.Customer', columns: [{ path: 'Name', label1: 'Name' }], rows: [['Acme']], totalsOmitted }) as object),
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

/** The dashboard parameter Customer, which a report of the same parameter takes. */
const CUSTOMER = { key: 'Customer', type: 'Numeric', required: false };

/** Two tiles, the first fed by the dashboard parameter Customer, the second by nothing. */
const FED: TmDashboardScript = {
  parameters: [CUSTOMER],
  widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0)],
  views: [
    { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', [CUSTOMER]) },
    { widgetId: 42, missingAccess: null, report: summary(10, 'Credit exposure') },
  ],
};

/**
 * A summary's run whose one row names the customer it ran for.
 *
 * @param call - The run's call.
 * @returns The result.
 */
function byCustomer(call: TmFakeApiCall): unknown {
  const body = call.body as { readonly id: number; readonly arguments?: TmReportArgs };
  const customer = body.arguments?.['Customer'];
  return {
    ...(tmReportResultFixture('Summary', {
      id: body.id,
      root: 'acme.Customer',
      columns: [{ path: 'Name', label1: 'Name' }],
      rows: [[`Customer ${customer === undefined ? 'any' : String(customer)}`]],
    }) as object),
    executedAt: '2026-12-10T08:00:00Z',
  };
}

/** A run held until the test releases it. */
interface TmHeldRun {
  /** The report it runs. */
  readonly id: number;
  /** Answers it: with its result, or with a server failure. */
  readonly settle: (failed: boolean) => void;
}

/** The reports' runs: answered at once while open, held until released while closed. */
class TmRunGate {
  /** Whether runs are held. */
  closed = false;

  /** The held runs, oldest first. */
  readonly pending: TmHeldRun[] = [];

  /**
   * Answers a run, or holds it.
   *
   * @param call - The run's call.
   * @returns The result, or its promise.
   */
  readonly answer = (call: TmFakeApiCall): unknown => {
    if (!this.closed) {
      return byCustomer(call);
    }
    return new Promise((resolve, reject) =>
      this.pending.push({
        id: (call.body as { readonly id: number }).id,
        settle: (failed) => (failed ? reject(new TmApiError({ kind: 'server', status: 500, code: 'server' })) : resolve(byCustomer(call))),
      }),
    );
  };

  /**
   * Answers every held run.
   *
   * @param failing - The report whose run fails; none by default.
   */
  release(failing?: number): void {
    for (const run of this.pending.splice(0)) {
      run.settle(run.id === failing);
    }
  }
}

/** The browser's full screen and wake lock, stubbed. */
interface TmPresentApis {
  /** The full screen request on the document's root. */
  readonly requestFullscreen: Mock;
  /** The wake lock request. */
  readonly request: Mock;
  /** Each lock granted, oldest first. */
  readonly locks: { released: boolean; readonly release: Mock }[];
  /** Removes the stubs. */
  restore(): void;
}

/**
 * Stubs the browser's full screen and wake lock: full screen holds the root
 * once asked for and announces each change, and each lock request grants one.
 *
 * @returns The stubs.
 */
function stubPresentApis(): TmPresentApis {
  let element: Element | null = null;
  const changed = (): void => void document.dispatchEvent(new Event('fullscreenchange'));
  const locks: { released: boolean; readonly release: Mock }[] = [];
  const requestFullscreen = vi.fn(() => {
    element = document.documentElement;
    changed();
    return Promise.resolve();
  });
  const request = vi.fn(() => {
    const lock: { released: boolean; readonly release: Mock } = {
      released: false,
      release: vi.fn(() => {
        lock.released = true;
        return Promise.resolve();
      }),
    };
    locks.push(lock);
    return Promise.resolve(lock);
  });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => element });
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: () => {
      element = null;
      changed();
      return Promise.resolve();
    },
  });
  Object.defineProperty(document.documentElement, 'requestFullscreen', { configurable: true, value: requestFullscreen });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  return {
    requestFullscreen,
    request,
    locks,
    restore: () => {
      for (const name of ['fullscreenElement', 'fullscreenEnabled', 'visibilityState', 'exitFullscreen']) {
        Reflect.deleteProperty(document, name);
      }
      Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
      Reflect.deleteProperty(navigator, 'wakeLock');
    },
  };
}

/**
 * Presses a key on the page, as a user's keyboard does.
 *
 * @param key - The key.
 */
function press(key: string): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/**
 * The text a tile shows.
 *
 * @param key - The tile's key.
 * @returns Its text.
 */
function tileText(key: string): string {
  return document.querySelector(`[data-tile="${key}"]`)?.textContent ?? '';
}

describe('the dashboard page', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app with the dashboard and its reports' runs scripted.
   *
   * @param script - The dashboard.
   * @param run - Each run's answer, by its call.
   * @param access - The user's access; the system user's by default.
   * @param providers - More providers, such as a recovery in the test's hand.
   */
  async function start(
    script: TmDashboardScript,
    run: (call: TmFakeApiCall) => unknown = (call) => ran((call.body as { id: number }).id),
    access: Partial<TmAccessSummary> = { isSystem: true },
    providers: readonly Provider[] = [],
  ): Promise<void> {
    rig = await tmEntityRig({ access, providers, labels: { en: { Core_Dashboard: 'Dashboard', Core_Dashboard_Plural: 'Dashboards' } } });
    rig.api.respond('dashboards/get', () => read(script));
    rig.api.respond('reports/run', run);
  }

  /**
   * Invokes a page action, as its button does.
   *
   * @param id - The action's id.
   */
  async function invoke(id: string): Promise<void> {
    await TestBed.inject(TmPageContextHarness).invoke(id);
  }

  /** The top page context's state. */
  function state(): { readonly mode: string; readonly present: boolean; readonly widgets: readonly TmJsonObject[] } {
    return TestBed.inject(TmPageContextHarness).top()!.state as never;
  }

  /**
   * The properties of each telemetry item of a name.
   *
   * @param name - The item's name.
   * @returns Their properties, oldest first.
   */
  function telemetry(name: string): unknown[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === name)
      .map((item) => item.props);
  }

  /** What the page's parameter bar commits through. */
  function source(): ɵTmReportBarSource {
    return (rig.router.fixture.debugElement.query(By.directive(TmDashboardPage)).componentInstance as { readonly source: ɵTmReportBarSource }).source;
  }

  /** Where the page keeps its tiles for a return. */
  function stateKey(): TmPageStateKey {
    return tmPageStateKey(TestBed.inject(TmUrls).page('dashboards/3/tiles'));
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
    expect(telemetry('tm.dashboard.tile-state')).toEqual([{ state: 'waiting' }]);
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

    // The mark is spent by the return that read it: the next one runs nothing.
    await rig.router.navigateByUrl('/17');
    await tmSettle();
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-tile').length === 2, 'the tiles return');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(4);
  });

  it("runs every held tile on a return after a write to a report or to the rows the tiles show, and not after another entity's", async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);
    const pageState = TestBed.inject(TmPageState);
    const away = async (): Promise<void> => {
      await rig.router.navigateByUrl('/17');
      await tmSettle();
    };
    const back = async (): Promise<void> => {
      await rig.router.navigateByUrl('/17/dashboards/3');
      await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-tile').length === 2 && document.querySelector('tm-report-host tm-skeleton') === null, 'the tiles return');
      await tmSettle();
    };

    // A report's write: the definitions the tiles ran may have changed.
    await away();
    pageState.markStale({ tenantId: 17, entity: 'core.Report' });
    await back();
    await tmSettleUntil(() => calls('reports/run').length === 4, 'the held tiles run again');
    expect(telemetry('tm.dashboard.refreshed')).toEqual([{ trigger: 'resume', tiles: '2-5' }]);

    // A write to the root the held results show.
    await away();
    pageState.markStale({ tenantId: 17, entity: 'acme.Customer' });
    await back();
    await tmSettleUntil(() => calls('reports/run').length === 6, 'the held tiles run again');

    // Another entity's write leaves the held results as they are.
    await away();
    pageState.markStale({ tenantId: 17, entity: 'acme.Invoice' });
    await back();
    expect(calls('reports/run')).toHaveLength(6);
  });

  it("reads the dashboard again on a return after a report's write, so a tile takes its report's new title, and not after another entity's", async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);
    expect(calls('dashboards/get')).toHaveLength(1);
    const pageState = TestBed.inject(TmPageState);
    const away = async (): Promise<void> => {
      await rig.router.navigateByUrl('/17');
      await tmSettle();
    };
    const back = async (): Promise<void> => {
      await rig.router.navigateByUrl('/17/dashboards/3');
      await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-tile').length === 2, 'the tiles return');
      await tmSettle();
    };

    // --- A report's write: the remembered `view` extra may name its old title ---
    await away();
    rig.api.respond('dashboards/get', () =>
      read({ ...TWO, views: [TWO.views![0]!, { widgetId: 42, missingAccess: null, report: summary(10, 'Credit exposure by customer') }] }),
    );
    pageState.markStale({ tenantId: 17, entity: 'core.Report' });
    await back();
    await tmSettleUntil(() => calls('dashboards/get').length === 2, 'the dashboard is read again');
    await tmSettleUntil(() => tileText('w42').includes('Credit exposure by customer'), 'the tile takes the new title');
    expect(await (await grid()).getTitles()).toEqual(['Sales by center', 'Credit exposure by customer']);

    // --- Another entity's write leaves the remembered dashboard as it is ---
    await away();
    pageState.markStale({ tenantId: 17, entity: 'acme.Invoice' });
    await back();
    expect(calls('dashboards/get')).toHaveLength(2);
  });

  it("runs a held tile that waited with the value set meanwhile, showing none of its held rows, after an Edit's Cancel and after a return", async () => {
    const customer = { key: 'Customer', type: 'Numeric', required: true };
    const script: TmDashboardScript = {
      parameters: [customer],
      widgets: [widget(41, 9, 0, 0)],
      views: [{ widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', [customer]) }],
    };
    const gate = new TmRunGate();
    await start(script, gate.answer);
    await open('/17/dashboards/3?p.Customer=1', 1);
    expect(tileText('w41')).toContain('Customer 1');

    /** Unsets the parameter, so the tile waits, then sets it to a value, and holds the run that follows. */
    async function waitThenSet(value: number): Promise<void> {
      source().setArgs({ Customer: null });
      await tmSettleUntil(() => tileText('w41').includes('Fill in'), 'the tile waits');
      gate.closed = true;
      source().setArgs({ Customer: value });
      await tmSettleUntil(() => gate.pending.length === 1, 'the tile runs with the new value');
      // While the run is held, the tile shows no rows of the result it was handed.
      expect(tileText('w41')).not.toContain('Customer');
      gate.closed = false;
      gate.release();
      await tmSettleUntil(() => tileText('w41').includes(`Customer ${String(value)}`), 'the new rows show');
      await tmSettle();
    }

    // --- Edit, then Cancel: the grid's tile is created over the result the editor handed back ---
    await invoke('details.edit');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-editor') !== null, 'the editor shows');
    await tmSettle();
    await invoke('details.cancel');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-grid [data-tile="w41"]') !== null, 'the grid shows');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(1);
    await waitThenSet(2);
    expect(calls('reports/run')).toHaveLength(2);
    expect(calls('reports/run')[1]!.body).toMatchObject({ id: 9, arguments: { Customer: 2 } });

    // --- A return: the tile is created over its held result ---
    await rig.router.navigateByUrl('/17');
    await tmSettle();
    await open('/17/dashboards/3', 2);
    expect(calls('reports/run')).toHaveLength(2);
    expect(tileText('w41')).toContain('Customer 2');
    await waitThenSet(3);
    expect(calls('reports/run')).toHaveLength(3);
    expect(calls('reports/run')[2]!.body).toMatchObject({ id: 9, arguments: { Customer: 3 } });
  });

  it("never draws, or remembers, the held rows of a tile whose run was refused once it waits", async () => {
    const customer = { key: 'Customer', type: 'Numeric', required: true };
    const script: TmDashboardScript = {
      parameters: [customer],
      widgets: [widget(41, 9, 0, 0)],
      views: [{ widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', [customer]) }],
    };
    let forbidden = false;
    await start(script, (call) => {
      if (forbidden) {
        throw new TmApiError({ kind: 'forbidden', status: 403, code: 'forbidden' });
      }
      return byCustomer(call);
    });
    await open('/17/dashboards/3?p.Customer=1', 1);
    // Edit, then Cancel: the grid's tile is created over the result the editor handed back.
    await invoke('details.edit');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-editor') !== null, 'the editor shows');
    await tmSettle();
    await invoke('details.cancel');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-grid [data-tile="w41"]') !== null, 'the grid shows');
    await tmSettle();
    expect(tileText('w41')).toContain('Customer 1');

    // The access went: the next run is refused, and the tile drops its rows.
    forbidden = true;
    await invoke('dashboard.refresh');
    await tmSettleUntil(() => calls('reports/run').length === 2 && !tileText('w41').includes('Customer 1'), 'the refused run drops the rows');
    await tmSettle();

    // Waiting, then the same value again: the refused rows never come back.
    source().setArgs({ Customer: null });
    await tmSettleUntil(() => tileText('w41').includes('Fill in'), 'the tile waits');
    source().setArgs({ Customer: 1 });
    await tmSettleUntil(() => calls('reports/run').length === 3, 'the tile runs again');
    await tmSettle();
    expect(tileText('w41')).not.toContain('Customer 1');

    await rig.router.navigateByUrl('/17');
    await tmSettle();
    const memory = TestBed.inject(TmPageState).recall<{ readonly held: Readonly<Record<string, unknown>> }>(stateKey());
    expect(memory?.held).toEqual({});
  });

  it("shows offline in the body's place when the report code does not load, once the recovery reload declined it as a page's chunk, and opens on Try again", async () => {
    // A recovery that declines, recording what it was asked.
    const reload = vi.fn(() => false);
    await start(TWO, undefined, undefined, [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }]);
    const chunks = TestBed.inject(ɵTmDashboardChunks);
    const reports = chunks.reports;
    const lost = new Error('The network is down.');
    chunks.reports = vi.fn(() => Promise.reject(lost));

    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-page tm-route-error') !== null, 'the failure shows');
    await tmSettle();
    expect(reload).toHaveBeenCalledExactlyOnceWith(lost, 'lazy');
    expect(document.querySelector('tm-dashboard-page tm-route-error')?.textContent).toContain("You're offline");
    expect(document.querySelector('tm-dashboard-grid')).toBeNull();
    expect(telemetry('tm.dashboard.opened')).toEqual([]);

    // Try again loads the code in place, since no module failed, and the page opens.
    chunks.reports = reports;
    [...document.querySelectorAll<HTMLButtonElement>('tm-dashboard-page tm-route-error button')].find((button) => button.textContent.includes('Try again'))!.click();
    await tmSettleUntil(() => calls('reports/run').length === 2 && document.querySelector('tm-report-host tm-skeleton') === null, 'the tiles run');
    await tmSettle();
    expect(document.querySelector('tm-dashboard-page tm-route-error')).toBeNull();
  });

  it("shows offline in a report tile whose host's code does not load, reports the tile failed, and runs it on Try again", async () => {
    await start(TWO);
    const chunks = TestBed.inject(ɵTmDashboardChunks);
    const reports = chunks.reports;
    // The page's load lands; the tiles' fail.
    let first = true;
    chunks.reports = vi.fn(() => {
      const load = first ? reports() : Promise.reject(new Error('The network is down.'));
      first = false;
      return load;
    });

    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelectorAll('[data-tile] tm-route-error').length === 2, 'the tiles show the failure');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(0);
    expect(state().widgets).toMatchObject([{ key: 'w41', status: 'error' }, { key: 'w42', status: 'error' }]);
    expect(telemetry('tm.dashboard.opened')).toEqual([expect.objectContaining({ outcome: 'error' })]);

    chunks.reports = reports;
    document.querySelector<HTMLButtonElement>('[data-tile="w41"] tm-route-error button')!.click();
    await tmSettleUntil(() => calls('reports/run').length === 1 && tileText('w41').includes('Acme'), 'the tile runs');
    await tmSettle();
    expect(document.querySelector('[data-tile="w41"] tm-route-error')).toBeNull();
  });

  it("runs afresh on a return the tile whose arguments the link changed, and keeps every other tile's held result", async () => {
    await start(FED, byCustomer);
    await open('/17/dashboards/3?p.Customer=1012', 2);
    expect(tileText('w41')).toContain('Customer 1012');

    await rig.router.navigateByUrl('/17');
    await tmSettle();
    await open('/17/dashboards/3?p.Customer=2000', 3);
    expect(calls('reports/run')).toHaveLength(3);
    expect(calls('reports/run')[2]!.body).toMatchObject({ id: 9, arguments: { Customer: 2000 } });
    expect(tileText('w41')).toContain('Customer 2000');
    expect(tileText('w42')).toContain('Customer any');
  });

  it("draws its body's one block with the title row while the dashboard's read waits, and the grid in its place once it lands", async () => {
    await start(TWO);
    let answer: (value: unknown) => void = () => undefined;
    rig.api.respond('dashboards/get', () => new Promise((resolve) => (answer = resolve)));
    // The page never settles while the read is held, so nothing here waits for it to.
    void TestBed.inject(Router).navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => calls('dashboards/get').length === 1 && document.querySelector('tm-dashboard-page') !== null, 'the page reads its record');

    // The title row and the body's block, in one frame: the block holds no control and no tile.
    expect(document.querySelector('.tm-page-header__title-row h1')).not.toBeNull();
    const block = document.querySelector('tm-dashboard-page .tm-dashboard-page__skeleton tm-skeleton');
    expect(block).not.toBeNull();
    expect(block!.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(document.querySelector('tm-dashboard-page button, tm-dashboard-page [data-tile]')).toBeNull();

    answer(read(TWO));
    await tmSettleUntil(() => document.querySelectorAll('[data-tile]').length === 2, 'the tiles show');
    expect(document.querySelector('.tm-dashboard-page__skeleton')).toBeNull();
  });

  it('reads each report tile as loading until its first run lands, and reports the opening then, failed when a run failed', async () => {
    const gate = new TmRunGate();
    gate.closed = true;
    await start(TWO, gate.answer);
    // The page never settles while its runs are held, so nothing here waits for it to.
    void TestBed.inject(Router).navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => gate.pending.length === 2, 'both tiles run');

    expect(telemetry('tm.dashboard.opened')).toEqual([]);
    expect(state().widgets).toMatchObject([
      { key: 'w41', status: 'loading' },
      { key: 'w42', status: 'loading' },
    ]);
    const tiles = [...document.querySelectorAll('[data-tile]')];
    expect(tiles.map((tile) => tile.querySelector('section')?.getAttribute('aria-busy'))).toEqual(['true', 'true']);
    expect(tiles.map((tile) => tile.querySelector('tm-skeleton') !== null)).toEqual([true, true]);

    gate.release(10);
    await tmSettleUntil(() => telemetry('tm.dashboard.opened').length === 1, 'the opening is reported');
    expect(telemetry('tm.dashboard.opened')[0]).toMatchObject({ widgets: '2-5', parameters: false, denied: '0', outcome: 'error' });
    expect(state().widgets).toMatchObject([
      { key: 'w41', status: 'ready' },
      { key: 'w42', status: 'error' },
    ]);
  });

  it('shows a stored report the server denies with its lock and the permission it needs, and runs nothing for it', async () => {
    await start({
      widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0)],
      views: [
        { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center') },
        { widgetId: 42, missingAccess: { resource: 'acme.Customer', action: 'Read' }, report: null },
      ],
    });
    await open('/17/dashboards/3', 1);

    const [, denied] = await (await grid()).getTiles();
    expect(await denied!.getState()).toBe("You don't have permission for this");
    expect(tileText('w42')).toContain('It needs');
    expect(await denied!.hasMenu()).toBe(false);
    expect(calls('reports/run').map((call) => (call.body as { id: number }).id)).toEqual([9]);
    expect(state().widgets).toMatchObject([{ status: 'ready' }, { key: 'w42', status: 'denied' }]);
    expect(telemetry('tm.dashboard.tile-state')).toEqual([{ state: 'denied' }]);
    expect(telemetry('tm.dashboard.opened')[0]).toMatchObject({ denied: '1+', outcome: 'ok' });
  });

  it('denies a coded report by its securable, and shows a coded report the app lacks as not available', async () => {
    const coded = (id: number, key: string, x: number): TmJsonObject => ({ ...widget(id, 0, x, 0), reportId: null, reportKey: key });
    await start({ widgets: [coded(41, 'acme-credit-exposure', 0), coded(42, 'acme-gone', 6)] }, undefined, {
      isSystem: false,
      securables: [{ resource: 'core.Dashboard', action: 'Read', hasFilter: false, hasDirectGrant: true }],
    });
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-tile tm-empty-state').length === 2, 'both tiles show their state');
    await tmSettle();

    const [denied, missing] = await (await grid()).getTiles();
    expect(await denied!.getState()).toBe("You don't have permission for this");
    expect(await missing!.getState()).toBe("This widget isn't available.");
    expect(calls('reports/run')).toHaveLength(0);
    expect(telemetry('tm.dashboard.tile-state')).toEqual([{ state: 'denied' }, { state: 'not-available' }]);
  });

  it('clears every tile on Refresh, announcing it and its end, with no details.refresh, and refreshes one tile from its menu', async () => {
    const gate = new TmRunGate();
    await start(TWO, gate.answer);
    await open('/17/dashboards/3', 2);
    expect(actions()).toContain('dashboard.refresh');
    expect(actions()).not.toContain('details.refresh');
    const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    const said = (): unknown[] =>
      announce.mock.calls.map(([message]) => message).filter((message) => message === 'Refreshing the dashboard' || message === 'Dashboard updated');

    const tiles = await (await grid()).getTiles();
    gate.closed = true;
    await invoke('dashboard.refresh');
    await tmSettleUntil(() => gate.pending.length === 2, 'both tiles run again');
    // Cleared: each status line waits for its first result again (read without a harness, which would wait for the held runs).
    expect([...document.querySelectorAll('[data-tile]')].map((tile) => tile.querySelector('.tm-dashboard-tile__status-bar') !== null)).toEqual([true, true]);
    expect(said()).toEqual(['Refreshing the dashboard']);

    gate.release();
    await tmSettleUntil(() => said().length === 2, 'the end is announced');
    expect(said()).toEqual(['Refreshing the dashboard', 'Dashboard updated']);
    expect(telemetry('tm.dashboard.refreshed')).toEqual([{ trigger: 'force', tiles: '2-5' }]);

    gate.closed = false;
    await tiles[0]!.refresh();
    await tmSettleUntil(() => calls('reports/run').length === 5, 'the tile runs again');
    expect(calls('reports/run')[4]!.body).toMatchObject({ id: 9 });
    expect(telemetry('tm.dashboard.refreshed')).toEqual([
      { trigger: 'force', tiles: '2-5' },
      { trigger: 'tile', tiles: '1' },
    ]);
  });

  it("offers Open report, with the tile's arguments in the URL, and Export to Excel in a report tile's menu", async () => {
    await start(FED, byCustomer);
    await open('/17/dashboards/3?p.Customer=1012', 2);

    const [sales] = await (await grid()).getTiles();
    const menu = await sales!.openMenu();
    expect(await menu.getItemLabels()).toEqual(['Refresh', 'Open report', 'Export to Excel']);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await menu.clickItem('Open report');
    await tmSettleUntil(() => navigate.mock.calls.length === 1, 'the report opens');
    expect(String(navigate.mock.calls[0]![0])).toBe('/17/reports/9?p.Customer=1012');
  });

  it('takes the arguments from the URL, else the page state, else the preference, and writes a commit to the URL and the preference', async () => {
    await start(FED, byCustomer);
    await open('/17/dashboards/3?p.Customer=1012', 2);

    // --- A commit: the tile it feeds runs, the URL entry is replaced, and the preference follows ---
    source().setArgs({ Customer: 7 });
    await tmSettleUntil(() => calls('reports/run').length === 3 && address().includes('p.Customer=7'), 'the change runs and reaches the URL');
    expect((TestBed.inject(Location) as SpyLocation).urlChanges.at(-1)).toBe('replace: /17/dashboards/3?p.Customer=7');
    const values = tmPreferenceKey<TmJson>('dashboard.3.params', 'write-behind', null);
    expect(TestBed.inject(TmPreferences).get(values)()).toEqual({ v: 1, args: { Customer: 7 } });
    expect(telemetry('tm.dashboard.refreshed')).toEqual([{ trigger: 'parameter', tiles: '1' }]);

    // --- No p.*: the page state's arguments, written back to the URL, with the held tiles shown ---
    await rig.router.navigateByUrl('/17');
    await tmSettle();
    await open('/17/dashboards/3', 3);
    await tmSettleUntil(() => address().includes('p.Customer=7'), 'the URL gets the arguments');
    expect(calls('reports/run')).toHaveLength(3);

    // --- Nothing in the tab: the preference's ---
    await rig.router.navigateByUrl('/17');
    await tmSettle();
    TestBed.inject(TmPageState).forget(stateKey());
    await open('/17/dashboards/3', 5);
    expect(calls('reports/run').slice(3).map((call) => call.body)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 9, arguments: { Customer: 7 } })]),
    );
    expect(address()).toContain('p.Customer=7');
  });

  it("writes the arguments back to the address when the dashboard's own link has no p.*", async () => {
    await start(FED, byCustomer);
    await open('/17/dashboards/3?p.Customer=1012', 2);

    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => address().includes('p.Customer=1012'), 'the address gets the arguments back');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(2);
    expect(tileText('w41')).toContain('Customer 1012');
  });

  it('shows the default every tile a parameter feeds agrees on, and "Report default" where they differ', async () => {
    const region = { key: 'Region', type: 'Numeric', required: false };
    await start(
      {
        parameters: [region, CUSTOMER],
        widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0)],
        views: [
          { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', [region, CUSTOMER]) },
          { widgetId: 42, missingAccess: null, report: summary(10, 'Credit exposure', [region, CUSTOMER]) },
        ],
      },
      (call) => {
        const id = (call.body as { id: number }).id;
        const result = tmReportResultFixture('Summary', {
          id,
          root: 'acme.Customer',
          columns: [{ path: 'Name', label1: 'Name' }],
          rows: [['Acme']],
          arguments: [
            { key: 'Region', value: 5, source: 'Default' },
            { key: 'Customer', value: id, source: 'Default' },
          ],
        });
        return { ...(result as object), executedAt: '2026-12-10T08:00:00Z' };
      },
    );
    await open('/17/dashboards/3', 2);
    await tmSettleUntil(() => document.querySelectorAll('tm-report-parameter-field input').length === 2, 'the bar shows its fields');
    await tmSettle();

    const [regionInput, customerInput] = [...document.querySelectorAll<HTMLInputElement>('tm-report-parameter-field input')];
    expect(regionInput!.value).toBe('5');
    expect(customerInput!.value).toBe('');
    expect(customerInput!.placeholder).toBe('Report default');
  });

  it("pushes the exit from present mode, so Back returns to the presentation with an argument changed while presenting", async () => {
    await start(FED, byCustomer);
    // The router hears the history's steps, as a browser's Back.
    TestBed.inject(Router).setUpLocationChangeListener();
    await open('/17/dashboards/3?p.Customer=1012', 2);
    await invoke('dashboard.present');
    await tmSettleUntil(() => address().includes('present'), 'present mode starts');

    source().setArgs({ Customer: 2000 });
    await tmSettleUntil(() => calls('reports/run').length === 3 && address().includes('p.Customer=2000'), 'the change runs and reaches the URL');
    expect(address()).toContain('present');

    await invoke('dashboard.exit-presentation');
    await tmSettleUntil(() => !address().includes('present'), 'present mode ends');
    expect(address()).toBe('/17/dashboards/3?p.Customer=2000');

    TestBed.inject(Location).back();
    await tmSettleUntil(() => address().includes('present'), 'Back returns to the presentation');
    await tmSettle();
    expect(address()).toContain('p.Customer=2000');
    expect(await (await harness()).isPresenting()).toBe(true);
    expect(calls('reports/run')).toHaveLength(3);
    expect(tileText('w41')).toContain('Customer 2000');
  });

  it("holds the host's actions and their shortcuts while presenting, F2's Edit among them, and Escape still exits", async () => {
    await start(TWO);
    await open('/17/dashboards/3', 2);
    expect(actions()).toContain('details.edit');

    await invoke('dashboard.present');
    await tmSettleUntil(() => address().includes('present'), 'present mode starts');
    await tmSettle();
    expect(actions().filter((id) => id !== 'dashboard.fullscreen')).toEqual(['dashboard.exit-presentation']);
    press('F2');
    await tmSettle();
    expect(state().mode).toBe('view');

    press('Escape');
    await tmSettleUntil(() => !address().includes('present'), 'Escape ends present mode');
    await tmSettle();
    expect(actions()).toContain('details.edit');
    press('F2');
    await tmSettleUntil(() => state().mode === 'edit', 'F2 edits outside present mode');
  });

  it('presents in full screen with a wake lock, asks for the lock again when visible, hides a still pointer, and leaves with full screen or Back', async () => {
    const apis = stubPresentApis();
    try {
      await start(TWO);
      // The router hears the history's steps, as a browser's Back.
      TestBed.inject(Router).setUpLocationChangeListener();
      await open('/17/dashboards/3', 2);

      await invoke('dashboard.present');
      await tmSettleUntil(() => telemetry('tm.dashboard.presented').length === 1, 'present mode is reported');
      expect(apis.requestFullscreen).toHaveBeenCalledTimes(1);
      expect(apis.request).toHaveBeenCalledWith('screen');
      expect(telemetry('tm.dashboard.presented')).toEqual([{ fullscreen: true, wakeLock: true }]);
      // Full screen is offered only while the document is not full screen.
      expect(actions()).toEqual(['dashboard.exit-presentation']);

      // --- The browser released the lock: it is asked for again once the document is visible ---
      apis.locks[0]!.released = true;
      document.dispatchEvent(new Event('visibilitychange'));
      await tmSettleUntil(() => apis.locks.length === 2, 'the lock is asked for again');

      // --- The pointer hides after 3 s without moving ---
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldClearNativeTimers: true });
      try {
        document.dispatchEvent(new PointerEvent('pointermove'));
        vi.advanceTimersByTime(2_999);
        expect(document.documentElement.hasAttribute('data-tm-pointer-hidden')).toBe(false);
        vi.advanceTimersByTime(1);
        expect(document.documentElement.hasAttribute('data-tm-pointer-hidden')).toBe(true);
      } finally {
        vi.useRealTimers();
      }

      // --- Leaving full screen leaves present mode, which shows the pointer and releases the lock ---
      await document.exitFullscreen();
      await tmSettleUntil(() => !address().includes('present'), 'present mode ends with full screen');
      expect(document.documentElement.hasAttribute('data-tm-pointer-hidden')).toBe(false);
      expect(apis.locks[1]!.release).toHaveBeenCalled();

      // --- Back leaves it too ---
      await invoke('dashboard.present');
      await tmSettleUntil(() => address().includes('present'), 'present mode starts again');
      TestBed.inject(Location).back();
      await tmSettleUntil(() => !address().includes('present'), 'Back ends present mode');
      expect(await (await harness()).isPresenting()).toBe(false);
    } finally {
      apis.restore();
    }
  });

  it('keeps each held result shown while a stale return runs it again, and reports the resume', async () => {
    const gate = new TmRunGate();
    await start(TWO, gate.answer);
    await open('/17/dashboards/3', 2);
    await rig.router.navigateByUrl('/17');
    await tmSettle();

    TestBed.inject(TmPageState).markStale({ tenantId: 17 });
    gate.closed = true;
    // The page never settles while its runs are held, so nothing here waits for it to.
    void TestBed.inject(Router).navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => gate.pending.length === 2, 'the held tiles run again');
    expect([...document.querySelectorAll('[data-tile] .tm-dashboard-tile__updated')].map((line) => line.textContent)).toEqual([
      expect.stringContaining('Updated'),
      expect.stringContaining('Updated'),
    ]);
    expect([tileText('w41'), tileText('w42')]).toEqual([expect.stringContaining('Customer any'), expect.stringContaining('Customer any')]);
    expect(telemetry('tm.dashboard.refreshed')).toEqual([{ trigger: 'resume', tiles: '2-5' }]);
    gate.release();
    await tmSettle();
  });

  /** The runs of a dashboard whose two tiles refresh every minute, on a clock the test moves. */
  interface TmScheduledRuns {
    /** Each held run's answer, oldest first: it fails the run, or answers it with its result. */
    readonly held: ((failed: boolean) => void)[];
    /**
     * Sets the time the next results carry.
     *
     * @param executedAt - The time, as ISO 8601.
     */
    at(executedAt: string): void;
    /** Hides the tab, moves the clock past the tiles' minute, and shows it again, so the scheduler runs both silently, held. */
    minuteLater(): Promise<void>;
  }

  /**
   * Starts the app with two tiles that refresh every minute, on the page's
   * clock (`TM_NOW`), which the test moves. Each run answers with the time
   * last set: at once until the first scheduled minute, held from then on.
   *
   * @returns The runs.
   */
  async function scheduled(): Promise<TmScheduledRuns> {
    let now = Date.now();
    const held: ((failed: boolean) => void)[] = [];
    let closed = false;
    let at = '2026-12-10T08:00:00Z';
    rig = await tmEntityRig({
      access: { isSystem: true },
      labels: { en: { Core_Dashboard: 'Dashboard', Core_Dashboard_Plural: 'Dashboards' } },
      providers: [{ provide: TM_NOW, useValue: () => now }],
    });
    rig.api.respond('dashboards/get', () => read({ ...TWO, widgets: TWO.widgets!.map((row) => ({ ...row, refreshMinutes: 1 })) }));
    rig.api.respond('reports/run', (call: TmFakeApiCall) => {
      const result = { ...(ran((call.body as { id: number }).id) as TmJsonObject), executedAt: at };
      return closed
        ? new Promise((resolve, reject) => held.push((failed) => (failed ? reject(new TmApiError({ kind: 'server', status: 500, code: 'server' })) : resolve(result))))
        : result;
    });
    return {
      held,
      at: (executedAt) => void (at = executedAt),
      minuteLater: async () => {
        let state: DocumentVisibilityState = 'hidden';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        try {
          document.dispatchEvent(new Event('visibilitychange'));
          TestBed.tick();
          now += 61_000;
          closed = true;
          state = 'visible';
          document.dispatchEvent(new Event('visibilitychange'));
          // The page never settles while its runs are held, so nothing here waits for it to.
          await tmSettleUntil(() => held.length === 2, 'the scheduler runs both tiles');
        } finally {
          Reflect.deleteProperty(document, 'visibilityState');
        }
      },
    };
  }

  /** The tiles that mark their numbers stale, read from the page, since a harness waits for held runs. */
  function staleTiles(): number {
    return document.querySelectorAll('[data-tile] .tm-dashboard-tile__stale').length;
  }

  it("marks the held numbers stale when a scheduled silent run fails over them, keeps the mark through the next one, and clears it with that one's result", async () => {
    const runs = await scheduled();
    await open('/17/dashboards/3', 2);
    const first = await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()));

    // --- Both scheduled runs fail: each tile keeps its numbers and its time, marked stale ---
    await runs.minuteLater();
    expect(telemetry('tm.dashboard.refreshed')).toEqual([{ trigger: 'auto', tiles: '2-5' }]);
    for (const settle of runs.held.splice(0)) {
      settle(true);
    }
    await tmSettleUntil(() => staleTiles() === 2, 'the tiles mark their numbers stale');
    await tmSettle();
    expect(await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()))).toEqual(first);

    // --- The next scheduled run keeps the mark while it loads, as the time it follows is still the held one ---
    runs.at('2026-12-10T09:30:00Z');
    await runs.minuteLater();
    expect(staleTiles()).toBe(2);

    // --- Its result clears the mark and writes its own time ---
    for (const settle of runs.held.splice(0)) {
      settle(false);
    }
    await tmSettleUntil(() => staleTiles() === 0, 'the tiles clear their marks');
    await tmSettle();
    const last = await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()));
    expect(last).toEqual([expect.stringContaining('Updated'), expect.stringContaining('Updated')]);
    expect(last).not.toEqual(first);
  });

  it('keeps the stale mark on held numbers through edit mode and back, and through a return, until a run over them succeeds', async () => {
    const runs = await scheduled();
    await open('/17/dashboards/3', 2);
    await runs.minuteLater();
    for (const settle of runs.held.splice(0)) {
      settle(true);
    }
    await tmSettleUntil(() => staleTiles() === 2, 'the tiles mark their numbers stale');
    await tmSettle();
    const marked = await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()));
    const sent = calls('reports/run').length;

    // --- Edit mode's tiles show the held numbers still marked, and so do the grid's once it is back ---
    await invoke('details.edit');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-editor tm-dashboard-tile').length === 2, 'the editor shows');
    await tmSettle();
    expect(staleTiles()).toBe(2);
    expect(calls('reports/run')).toHaveLength(sent);
    await invoke('details.cancel');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-grid tm-dashboard-tile').length === 2, 'the grid shows again');
    await tmSettle();
    expect(staleTiles()).toBe(2);
    expect(await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()))).toEqual(marked);

    // --- A return remembers the mark, and shows it with the held numbers, with no run ---
    await rig.router.navigateByUrl('/17');
    await tmSettle();
    expect(TestBed.inject(TmPageState).recall<{ held: Record<string, TmJsonObject> }>(stateKey())!.held['w41']).toMatchObject({ stale: true });
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => staleTiles() === 2, 'the returned tiles mark their numbers stale');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(sent);

    // --- The next scheduled run keeps the mark while it loads, and its result clears it ---
    runs.at('2026-12-10T09:30:00Z');
    await runs.minuteLater();
    expect(staleTiles()).toBe(2);
    for (const settle of runs.held.splice(0)) {
      settle(false);
    }
    await tmSettleUntil(() => staleTiles() === 0, 'the tiles clear their marks');
    await tmSettle();
    const last = await Promise.all((await (await grid()).getTiles()).map((tile) => tile.getStatusLine()));
    expect(last).toEqual([expect.stringContaining('Updated'), expect.stringContaining('Updated')]);
    expect(last).not.toEqual(marked);
  });

  it("restores a held chart tile's table view and expansion on a return, and keeps them for the next", async () => {
    const chart: TmReportResult = tmReportResultFixture('Chart', {
      id: 9,
      root: 'acme.Customer',
      columns: [
        { path: 'Region', label1: 'Region' },
        { role: 'Measure', type: 'Numeric', label1: 'Credit', scale: 0 },
      ],
      rows: [['East', '1200']],
      chart: { type: 'column' },
      executedAt: '2026-12-10T08:00:00Z',
    });
    await start({
      widgets: [widget(41, 9, 0, 0)],
      views: [{ widgetId: 41, missingAccess: null, report: { ...summary(9, 'Credit by region'), kind: 'Chart' } }],
    });
    await rig.router.navigateByUrl('/17');
    await tmSettle();
    const expansion = { rows: [3], columns: [] };
    TestBed.inject(TmPageState).remember(
      stateKey(),
      { args: {}, held: { w41: { result: chart, endedAt: TestBed.inject(TM_NOW)(), args: {}, asTable: true, expansion } }, scroll: 0 },
      { keepStale: true },
    );

    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelector('[data-tile="w41"] table, [data-tile="w41"] [role="grid"]') !== null, 'the chart shows as its table');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(0);

    await rig.router.navigateByUrl('/17');
    await tmSettle();
    expect(TestBed.inject(TmPageState).recall<{ held: Record<string, TmJsonObject> }>(stateKey())!.held['w41']).toMatchObject({ asTable: true, expansion, args: {} });
  });
});
