// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Locator, Page, Route } from '@playwright/test';
import { tmFetchRoute } from '@tellma/core-testing/e2e';

import { ACME_TEXT, type AcmeLanguage, expect } from './acme';
import { call, freshTitle, reportId, SALES_BY_CENTER } from './reports';
import type { Box } from './shell';

// The dashboard flows' shared parts (spec 0035): the texts they match, the
// dashboards they save and delete through the API, the tile runs they
// record with the headers each was sent with, and the waits and boxes the
// page's flows read. Each flow saves dashboards of its own, under a fresh
// title, and deletes them when it ends, so no flow meets another's.

// --- Texts ---

/** The dashboard texts the flows match, in a project's language. */
export interface DashboardText {
  /** What a forced refresh announces as it starts. */
  readonly refreshing: string;
  /** What a forced refresh announces once every tile has settled. */
  readonly refreshed: string;
  /** The heading of a tile whose data the viewer may not read. */
  readonly forbidden: string;
  /** A report tile's options menu item that opens the report on its own page. */
  readonly openReport: string;
  /** A tile parameter's source that leaves it to the report's default. */
  readonly reportDefault: string;
  /** A tile parameter's source that names a dashboard parameter of the user's choice. */
  readonly dashboardParameter: string;
  /** A dashboard parameter's number type. */
  readonly number: string;
  /** The button that closes a widget's dialog and Dashboard settings. */
  readonly done: string;
}

/** The texts in each language, as the app's string packs word them. */
export const DASHBOARD_TEXT: Readonly<Record<AcmeLanguage, DashboardText>> = {
  en: {
    refreshing: 'Refreshing the dashboard',
    refreshed: 'Dashboard updated',
    forbidden: "You don't have permission for this",
    openReport: 'Open report',
    reportDefault: 'Report default',
    dashboardParameter: 'Dashboard parameter…',
    number: 'Number',
    done: 'Done',
  },
  ar: {
    refreshing: 'جارٍ تحديث لوحة المعلومات',
    refreshed: 'تم تحديث لوحة المعلومات',
    forbidden: 'ليست لديك صلاحية لذلك',
    openReport: 'فتح التقرير',
    reportDefault: 'القيمة الافتراضية للتقرير',
    dashboardParameter: 'معامل من لوحة المعلومات…',
    number: 'رقم',
    done: 'تم',
  },
};

// --- The page's parts ---

/** The dashboard page's parts, as selectors. */
export const DASHBOARD = {
  /** The page's grid of tiles, in view mode. */
  grid: 'main tm-dashboard-grid',
  /** A tile of the grid in view mode, which carries its placement. */
  tile: 'main tm-dashboard-grid > tm-dashboard-tile',
  /** A tile's section, labelled by its title and busy while it loads. */
  section: '.tm-dashboard-tile__section',
  /** A tile's status line, reserved before the first result. */
  status: '.tm-dashboard-tile__status',
  /** A tile's "Updated" time. */
  updated: '.tm-dashboard-tile__updated > time',
  /** A report tile's host. */
  host: 'tm-report-host',
  /** The editor's canvas. */
  canvas: '.tm-dashboard-editor__canvas',
  /** A tile's cell on the editor's canvas, which carries its placement. */
  cell: '.tm-dashboard-editor__cell',
  /** A cell's grip, which moves and resizes its tile. */
  grip: '.tm-dashboard-editor__grip',
  /** A cell's options menu button. */
  cellOptions: '.tm-dashboard-editor__options',
  /** The live announcer's element, which holds what it last read out. */
  announcer: '.cdk-live-announcer-element',
} as const;

/**
 * What a dashboard page's body may draw while its record and its runs wait,
 * wherever it draws it: the route's page skeleton's body, a skeleton in the
 * details host's body or the dashboard page, or each tile's frame. The title
 * row's placeholder is not the body's, so it is left out.
 */
export const DASHBOARD_SKELETON = [
  'main .tm-page-skeleton__body',
  'main .tm-details__body tm-skeleton',
  'main tm-dashboard-page tm-skeleton',
  'main tm-dashboard-tile',
].join(', ');

/** When a dashboard's launch first showed each part, in milliseconds from the document's start. */
export interface DashboardLaunch {
  /** The title row, with its actions. */
  readonly titleRow: number;
  /** The body's skeleton. */
  readonly skeleton: number;
}

/**
 * When a launching dashboard page first showed its title row, with its
 * actions, and its body's skeleton, each checked on every animation frame.
 * The caller holds the server, so the skeleton cannot give way to the record
 * before it is seen.
 *
 * @param page - The page, navigating to a dashboard page.
 * @returns The times.
 */
export function dashboardLaunch(page: Page): Promise<DashboardLaunch> {
  return page
    .waitForFunction(
      (skeleton) => {
        const visible = (selector: string): boolean =>
          document.querySelector(selector)?.checkVisibility() ?? false;
        // The first sight of each part, kept from frame to frame on the document's own window.
        const seen = window as { __acmeDashboardLaunch?: Partial<DashboardLaunch> };
        const { titleRow, skeleton: body } = seen.__acmeDashboardLaunch ?? {};
        const now = performance.now();
        const row = visible('main h1') && visible('main [data-tm-action="dashboard.refresh"]');
        const launch = {
          titleRow: titleRow ?? (row ? now : undefined),
          skeleton: body ?? (visible(skeleton) ? now : undefined),
        };
        seen.__acmeDashboardLaunch = launch;
        return launch.titleRow !== undefined && launch.skeleton !== undefined ? launch : null;
      },
      DASHBOARD_SKELETON,
      { polling: 'raf' },
    )
    .then((handle) => handle.jsonValue() as Promise<DashboardLaunch>);
}

/**
 * The page's tiles in view mode, in reading order.
 *
 * @param page - The page.
 * @returns The tiles.
 */
export function tiles(page: Page): Locator {
  return page.locator(DASHBOARD.tile);
}

/**
 * A tile of the page, by its widget's id.
 *
 * @param page - The page.
 * @param widgetId - The widget's id.
 * @returns The tile.
 */
export function tile(page: Page, widgetId: number): Locator {
  return page.locator(`${DASHBOARD.tile}[data-tile="w${widgetId}"]`);
}

/**
 * Waits until every tile of the page has settled: none is busy, and each
 * report tile's host is ready, waiting or failed, with no run in flight.
 *
 * @param page - The page, on a dashboard in view mode.
 * @param timeout - How long the first runs may take, 20 s when omitted: a first visit loads the host's code, then runs.
 */
export async function tilesSettled(page: Page, timeout = 20_000): Promise<void> {
  const all = tiles(page);
  await expect(all.first()).toBeVisible({ timeout });
  await expect(all.locator(`${DASHBOARD.section}[aria-busy="true"]`)).toHaveCount(0, { timeout });
  const hosts = all.locator(DASHBOARD.host);
  for (let index = 0; index < (await hosts.count()); index++) {
    const host = hosts.nth(index);
    await expect(host).toHaveAttribute('data-status', /^(?:ready|waiting|error)$/, { timeout });
    await expect(host.locator('.tm-report-host__output')).not.toHaveAttribute('aria-busy', 'true');
    await expect(host.locator('.tm-report-host__body--reloading')).toHaveCount(0);
  }
}

/**
 * Waits until the dashboard's header band has settled: its parameter bar
 * shows, no field still shows its stand-in, and either a field's control
 * or the compact bar's button shows. The band's chunks load after the
 * record, and may land after the tiles' runs are sent, so a flow that
 * measures the body waits for them first.
 *
 * @param page - The page, on a dashboard that declares parameters.
 */
export async function headerSettled(page: Page): Promise<void> {
  const bar = page.locator('main tm-report-parameter-bar');
  await expect(bar).toBeVisible();
  await expect(bar.locator('.tm-report-parameter-field__placeholder:visible')).toHaveCount(0);
  await expect(
    bar
      .locator('tm-report-parameter-control:visible, .tm-report-parameter-bar__compact:visible')
      .first(),
  ).toBeVisible();
}

/**
 * One of the page's actions, by its id, such as `dashboard.refresh`: a button
 * of the action bar, or an item of its More menu once open.
 *
 * @param page - The page.
 * @param id - The action's id.
 * @returns The action's control.
 */
export function dashboardAction(page: Page, id: string): Locator {
  return page.locator(`[data-tm-action="${id}"]`);
}

/**
 * The boxes of a locator's elements, in DOM order, rounded to the pixel.
 *
 * @param locator - The elements.
 * @returns Their boxes.
 */
export function boxesOf(locator: Locator): Promise<Box[]> {
  return locator.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    }),
  );
}

// --- The editor ---

/** A tile's place, as its custom properties carry it. */
export interface Placement {
  /** Its first column, from 1. */
  readonly col: number;
  /** Its columns. */
  readonly span: number;
  /** Its first row, from 1. */
  readonly row: number;
  /** Its rows. */
  readonly rows: number;
}

/**
 * A tile's place, read from its custom properties: a grid's tile's or an
 * editor's cell's.
 *
 * @param element - The tile or the cell.
 * @returns Its place.
 */
export function placement(element: Locator): Promise<Placement> {
  return element.evaluate((node) => {
    const style = getComputedStyle(node);
    const read = (name: string): number => Number(style.getPropertyValue(name).trim());
    return {
      col: read('--tm-col'),
      span: read('--tm-span'),
      row: read('--tm-row'),
      rows: read('--tm-rows'),
    };
  });
}

/**
 * A tile's cell on the editor's canvas, by its widget's id.
 *
 * @param page - The page, in edit mode.
 * @param widgetId - The widget's id.
 * @returns The cell.
 */
export function cell(page: Page, widgetId: number): Locator {
  return page.locator(`${DASHBOARD.cell}[data-tile="w${widgetId}"]`);
}

/**
 * Opens the editor from the page's More menu, and waits for its cells.
 *
 * @param page - The page, on a dashboard in view mode.
 * @param lang - The project's language.
 * @param cells - How many cells the canvas shows.
 */
export async function openEditor(page: Page, lang: AcmeLanguage, cells: number): Promise<void> {
  await page.locator('main .tm-page-action-bar__more').click();
  await page.getByRole('menuitem', { name: ACME_TEXT[lang].edit, exact: true }).click();
  // The editor is a chunk of its own: on a first visit, its load and the canvas's first render.
  await expect(page.locator(DASHBOARD.cell)).toHaveCount(cells, { timeout: 15_000 });
}

/**
 * Leaves edit mode with Cancel, discarding the edits when there are any, and
 * waits for the grid.
 *
 * @param page - The page, in edit mode.
 * @param lang - The project's language.
 */
export async function cancelEdit(page: Page, lang: AcmeLanguage): Promise<void> {
  await page.locator('main [data-tm-action="details.cancel"]').click();
  const discard = page.getByRole('button', { name: ACME_TEXT[lang].discard, exact: true });
  const grid = page.locator(DASHBOARD.grid);
  // Cancel asks first only when there is something to discard.
  await expect(discard.or(grid)).toBeVisible();
  if (await discard.isVisible()) {
    await discard.click();
  }
  await expect(grid).toBeVisible();
}

/**
 * The distance between the inline starts of two neighbouring columns of a
 * grid, from a cell's width and its columns: twelve columns share the
 * grid's width, 10 px apart.
 *
 * @param element - A tile or a cell.
 * @returns The pitch, in CSS pixels.
 */
export async function columnPitch(element: Locator): Promise<number> {
  const { span } = await placement(element);
  const box = (await element.boundingBox())!;
  return (box.width + GRID_GAP) / span;
}

/**
 * Drags a cell's grip by a number of columns toward the inline start, in
 * small steps, and leaves the pointer down.
 *
 * @param page - The page, in edit mode.
 * @param widgetId - The cell's widget.
 * @param columns - How many columns toward the inline start.
 * @param lang - The project's language, whose direction the start follows.
 */
export async function dragTowardStart(
  page: Page,
  widgetId: number,
  columns: number,
  lang: AcmeLanguage,
): Promise<void> {
  const target = cell(page, widgetId);
  const grip = (await target.locator(DASHBOARD.grip).boundingBox())!;
  const pitch = await columnPitch(target);
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  const dx = (lang === 'ar' ? 1 : -1) * columns * pitch;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 12 });
}

/** The gap between a grid's columns and between its rows, in CSS pixels. */
export const GRID_GAP = 10;

/** The height of a grid's row, in CSS pixels. */
export const GRID_ROW = 30;

/**
 * Records, from now on, every text the live announcer reads out, in order.
 *
 * @param page - The page.
 */
export async function recordAnnouncements(page: Page): Promise<void> {
  await page.evaluate(() => {
    const said: string[] = [];
    (window as { __acmeSaid?: string[] }).__acmeSaid = said;
    // The announcer clears its element, then sets the message: each message is a text after a clear.
    let last = '';
    new MutationObserver(() => {
      const text = document.querySelector('.cdk-live-announcer-element')?.textContent?.trim() ?? '';
      if (text !== last && text !== '') {
        said.push(text);
      }
      last = text;
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
}

/**
 * The texts {@link recordAnnouncements} recorded.
 *
 * @param page - The page.
 * @returns The texts, in the order they were read out.
 */
export function announcements(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => (window as { __acmeSaid?: string[] }).__acmeSaid ?? []);
}

// --- Dashboards through the API ---

/** A dashboard parameter, as the dashboard's parameters document holds it. */
export interface DashboardParameterJson {
  /** Its key. */
  readonly key: string;
  /** Its query language type. */
  readonly type: string;
  /** The entity whose key a numeric parameter holds. */
  readonly entity?: string;
  /** Whether the widgets it feeds wait until it has a value. */
  readonly required?: boolean;
  /** Its label in the first content slot. */
  readonly label1?: string;
}

/** A widget of a dashboard a flow saves. */
export interface SavedWidget {
  /** The widget's type, such as `core.report`. */
  readonly type: string;
  /** A stored report's id. */
  readonly reportId?: number;
  /** A coded report's key. */
  readonly reportKey?: string;
  /** Its title in the first content slot. */
  readonly title?: string;
  /** Its first column, from 0. */
  readonly x: number;
  /** Its first row, from 0. */
  readonly y: number;
  /** Its columns. */
  readonly w: number;
  /** Its rows. */
  readonly h: number;
  /** Its own refresh interval, in minutes. */
  readonly refreshMinutes?: number;
  /** Its settings document, such as a report widget's bindings. */
  readonly settings?: object;
}

/** A dashboard a flow saves through the API. */
export interface SavedDashboard {
  /** Its title, in the first language. */
  readonly title: string;
  /** Its parameters. */
  readonly parameters?: readonly DashboardParameterJson[];
  /** Its refresh interval, in minutes. */
  readonly refreshMinutes?: number;
  /** Its widgets. */
  readonly widgets: readonly SavedWidget[];
}

/** A dashboard a flow saved: its id and its widgets' ids, in the order they were given. */
export interface StoredDashboard {
  /** The dashboard's id. */
  readonly id: number;
  /** Its title, as saved. */
  readonly title: string;
  /** Its widgets' ids, in the order the flow gave them. */
  readonly widgetIds: readonly number[];
}

/**
 * Saves a new dashboard, owned by the signed-in user, and reads its widgets'
 * ids back.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param dashboard - The dashboard.
 * @returns Its id and its widgets' ids.
 */
export async function saveDashboard(
  page: Page,
  client: string,
  dashboard: SavedDashboard,
): Promise<StoredDashboard> {
  const answer = await call(page, client, 'dashboards/save', {
    entities: [
      {
        Id: 0,
        Title1: dashboard.title,
        RefreshMinutes: dashboard.refreshMinutes ?? null,
        ParametersJson: dashboard.parameters ? JSON.stringify(dashboard.parameters) : null,
        Widgets: dashboard.widgets.map((widget) => ({
          Id: 0,
          Type: widget.type,
          ReportId: widget.reportId ?? null,
          ReportKey: widget.reportKey ?? null,
          Title1: widget.title ?? null,
          X: widget.x,
          Y: widget.y,
          W: widget.w,
          H: widget.h,
          RefreshMinutes: widget.refreshMinutes ?? null,
          SettingsJson: widget.settings ? JSON.stringify(widget.settings) : null,
        })),
      },
    ],
    returnEntities: true,
  });
  expect(answer.status, answer.text.slice(0, 600)).toBe(200);
  const saved = JSON.parse(answer.text) as {
    ids?: number[];
    entities?: { widgets?: { id: number; x: number; y: number }[] }[];
  };
  const id = saved.ids?.[0];
  const rows = saved.entities?.[0]?.widgets ?? [];
  expect(typeof id, answer.text.slice(0, 600)).toBe('number');
  // The widgets come back in the server's order: each is matched to the flow's by its place.
  const widgetIds = dashboard.widgets.map(
    (widget) => rows.find((row) => row.x === widget.x && row.y === widget.y)?.id ?? Number.NaN,
  );
  expect(widgetIds.every(Number.isInteger), answer.text.slice(0, 600)).toBe(true);
  return { id: id!, title: dashboard.title, widgetIds };
}

/**
 * Deletes dashboards a flow saved. A dashboard already gone is no failure.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param ids - The dashboards' ids.
 */
export async function deleteDashboards(
  page: Page,
  client: string,
  ids: readonly number[],
): Promise<void> {
  if (ids.length > 0) {
    const answer = await call(page, client, 'dashboards/delete', { ids });
    expect([200, 204, 404], answer.text.slice(0, 600)).toContain(answer.status);
  }
}

// --- "Sales overview" ---

/** The key of the coded credit exposure report, as a report widget names it. */
export const CREDIT_EXPOSURE_KEY = 'acme-credit-exposure';

/**
 * Saves "Sales overview" with a fresh title: the parameters `Customer` (a
 * customer, optional) and `Year` (required); the stored sales-by-center pivot,
 * which takes `Year` by its key, and the coded credit exposure report, which
 * takes `Customer`, side by side; and My assignments below them.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param members - Anything that differs from the default, such as a refresh interval.
 * @returns The dashboard: its widgets' ids are the pivot's, the credit exposure report's and My assignments'.
 */
export async function saveSalesOverview(
  page: Page,
  client: string,
  members: Partial<SavedDashboard> = {},
): Promise<StoredDashboard> {
  const pivot = await reportId(page, client, SALES_BY_CENTER);
  return saveDashboard(page, client, {
    title: freshTitle('Sales overview'),
    parameters: [
      { key: 'Customer', type: 'Numeric', entity: 'acme.Customer', required: false },
      { key: 'Year', type: 'Numeric', required: true },
    ],
    widgets: [
      { type: 'core.report', reportId: pivot, x: 0, y: 0, w: 6, h: 9 },
      { type: 'core.report', reportKey: CREDIT_EXPOSURE_KEY, x: 6, y: 0, w: 6, h: 9 },
      { type: 'core.assignments-to-me', x: 0, y: 9, w: 12, h: 9 },
    ],
    ...members,
  });
}

/** A dashboard as the server stores it, with its widgets. */
export interface ReadDashboard {
  /** Its title in the first content slot. */
  readonly title1: string;
  /** Its parameters, as JSON. */
  readonly parametersJson: string | null;
  /** Its widgets, in the server's order. */
  readonly widgets: readonly {
    /** The widget's type, such as `core.report`. */
    readonly type: string;
    /** A stored report's id; absent or `null` when it has none. */
    readonly reportId?: number | null;
    /** A coded report's key; absent or `null` when it has none. */
    readonly reportKey?: string | null;
    /** Its settings, as JSON; absent or `null` when it has none. */
    readonly settingsJson?: string | null;
  }[];
}

/**
 * Reads a dashboard as the server stores it.
 *
 * @param page - A page of the tenant, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param id - The dashboard's id.
 * @returns The dashboard.
 */
export async function readDashboard(
  page: Page,
  client: string,
  id: number,
): Promise<ReadDashboard> {
  const answer = await call(page, client, 'dashboards/get', { id });
  expect(answer.status, answer.text.slice(0, 600)).toBe(200);
  const read = JSON.parse(answer.text) as { entities?: ReadDashboard[] };
  expect(read.entities, answer.text.slice(0, 600)).toHaveLength(1);
  return read.entities![0]!;
}

// --- Runs and their headers ---

/** A tile run the app sent, with the headers that set its lane. */
export interface SentTileRun {
  /** The run's path. */
  readonly path: string;
  /** Its body. */
  readonly body: Readonly<Record<string, unknown>>;
  /** Its `Tellma-Priority` header, if it was sent one. */
  readonly priority: string | undefined;
  /** Its `Tellma-Activity` header, if it was sent one. */
  readonly activity: string | undefined;
}

/** Whether a URL is a report run: a stored report's or a coded report's own endpoint. */
export function isRun(url: URL): boolean {
  return (
    /^\/1\/api\/web\/reports\/run$/.test(url.pathname) ||
    /^\/1\/api\/web\/acme-reports\/[^/]+$/.test(url.pathname)
  );
}

/**
 * Records every report run the context's pages send, oldest first, with the
 * headers that set its lane. A context route sees the runs of every tab of
 * the context. Each run goes on to the server untouched, through any route
 * registered before this one.
 *
 * @param context - The context.
 * @returns The runs, which grow as the pages send more.
 */
export async function recordTileRuns(context: BrowserContext): Promise<SentTileRun[]> {
  const runs: SentTileRun[] = [];
  await context.route(isRun, (route) => {
    const request = route.request();
    const headers = request.headers();
    runs.push({
      path: new URL(request.url()).pathname,
      body: JSON.parse(request.postData() ?? '{}') as Readonly<Record<string, unknown>>,
      priority: headers['tellma-priority'],
      activity: headers['tellma-activity'],
    });
    return route.fallback();
  });
  return runs;
}

/** The tile runs a {@link holdRuns} holds, and what the flow does with them. */
export interface RunHold {
  /** How many runs it holds now. */
  held(): number;
  /** Lets every held run go on to the server, and every later one pass. */
  release(): Promise<void>;
  /** Fails every held run with a server error, and every later one too. */
  fail(): Promise<void>;
  /** Holds every later run again, after a release or a failure. */
  hold(): void;
  /** Lets every later run pass, and leaves the held ones unanswered. */
  pass(): void;
}

/**
 * Answers a run with a server error: a failure the app shows, where a lost
 * connection would leave it waiting to reconnect.
 *
 * @param route - The run.
 * @returns A promise that settles once answered.
 */
function serverError(route: Route): Promise<void> {
  return route.fulfill({
    status: 500,
    contentType: 'application/problem+json',
    body: '{"code":"server"}',
  });
}

/**
 * Holds every report run of the context's pages and their service worker
 * unanswered, or those a filter picks, until the flow releases or fails
 * them. A run the filter leaves goes on untouched.
 *
 * @param context - The context.
 * @param filter - Which runs to hold, by their bodies; every run when omitted.
 * @returns The hold.
 */
export async function holdRuns(
  context: BrowserContext,
  filter: (body: Readonly<Record<string, unknown>>) => boolean = () => true,
): Promise<RunHold> {
  let mode: 'hold' | 'pass' | 'fail' = 'hold';
  const held: Route[] = [];
  await context.route(isRun, async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as Readonly<
      Record<string, unknown>
    >;
    if (!filter(body) || mode === 'pass') {
      await route.fallback();
    } else if (mode === 'fail') {
      await serverError(route);
    } else {
      held.push(route);
    }
  });
  // A run whose page has gone answers nothing; that is not a failure of the release.
  const settle = (act: (route: Route) => Promise<void>): Promise<unknown> =>
    Promise.all(held.splice(0).map((route) => act(route).catch(() => undefined)));
  return {
    held: () => held.length,
    release: async () => {
      mode = 'pass';
      await settle((route) => route.fallback());
    },
    fail: async () => {
      mode = 'fail';
      await settle(serverError);
    },
    hold: () => {
      mode = 'hold';
    },
    pass: () => {
      mode = 'pass';
    },
  };
}

// --- The assignments' times ---

/** How long before a flow starts {@link pinAssignmentTimes} dates the assignments. */
const ASSIGNED_HOURS_AGO = 2;

/**
 * Dates every open assignment the context's pages read in a tenant, to the
 * user and by the user, two hours before the flow starts, newest first a
 * second apart, so each reads "2h ago" for the rest of the flow. The seeded
 * assignments are as old as the host, and a relative time a minute ticks
 * past a digit or a unit ("9m ago", then "10m ago") changes its width,
 * which a flow measuring the page's boxes and shifts would read as the
 * layout moving. Install it before the first page of the flow reads the
 * assignments.
 *
 * @param context - The context.
 * @param tenantId - The tenant, 1 when omitted.
 * @returns A promise that settles once the route is installed.
 */
export async function pinAssignmentTimes(context: BrowserContext, tenantId = 1): Promise<void> {
  const newest = Date.now() - ASSIGNED_HOURS_AGO * 3_600_000;
  // Each list keeps its order: its rows step back a second each from the pinned newest.
  const pin = (rows: unknown): unknown =>
    Array.isArray(rows)
      ? rows.map((row: Record<string, unknown>, index) => ({
          ...row,
          assignedAt: new Date(newest - index * 1_000).toISOString(),
        }))
      : rows;
  await context.route(
    (url) => url.pathname === `/${tenantId}/api/web/assignments/summary`,
    async (route) => {
      const response = await tmFetchRoute(route);
      if (!response.ok()) {
        await route.fulfill({ response });
        return;
      }
      const summary = (await response.json()) as Record<string, unknown>;
      await route.fulfill({
        response,
        json: {
          ...summary,
          latest: pin(summary['latest']),
          latestByMe: pin(summary['latestByMe']),
        },
      });
    },
  );
}

// --- The parameter bar ---

/**
 * The parameter bar's input of a dashboard parameter, by its key.
 *
 * @param page - The page.
 * @param key - The parameter's key, such as `Year`.
 * @returns The input.
 */
export function parameterInput(page: Page, key: string): Locator {
  return page.locator(`main tm-report-parameter-field[data-key="${key}"] input`).first();
}

/**
 * Types a customer's name into the bar's Customer picker and shows its
 * options, leaving the choice to the flow.
 *
 * @param page - The page.
 * @param name - The customer's display name, in the project's language.
 * @returns The customer's option.
 */
export async function customerOption(page: Page, name: string): Promise<Locator> {
  await parameterInput(page, 'Customer').fill(name);
  const option = page.getByRole('option').filter({ hasText: name }).first();
  await expect(option).toBeVisible();
  return option;
}

// --- What the app did with its runs ---

/** A run the app sent, as {@link recordRunFetches} saw it. */
export interface RunFetch {
  /** The run's path. */
  readonly path: string;
  /** Whether the app aborted it through its signal. */
  readonly aborted: boolean;
}

/**
 * Records, in every document of the context, each report run the app sends
 * with `fetch` and whether the app aborted it through its signal: what the
 * app itself did, whatever the network did after.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordRunFetches(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const seen: { path: string; aborted: boolean }[] = [];
    (window as { __acmeRuns?: typeof seen }).__acmeRuns = seen;
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const request = input instanceof Request ? input : null;
      const path = new URL(request?.url ?? String(input), location.href).pathname;
      if (/^\/1\/api\/web\/(?:reports\/run|acme-reports\/[^/]+)$/.test(path)) {
        const entry = { path, aborted: false };
        seen.push(entry);
        const signal = init?.signal ?? request?.signal;
        signal?.addEventListener('abort', () => (entry.aborted = true), { once: true });
      }
      return fetch(input, init);
    };
  });
}

/**
 * The runs {@link recordRunFetches} saw the page's current document send.
 *
 * @param page - The page.
 * @returns Each one, in the order the app sent them.
 */
export function runFetches(page: Page): Promise<readonly RunFetch[]> {
  return page.evaluate(
    () => (window as { __acmeRuns?: RunFetch[] }).__acmeRuns?.map((run) => ({ ...run })) ?? [],
  );
}

// --- The working copy's drafts ---

/** A draft the page wrote to the tab's storage, as {@link recordDraftWrites} saw it. */
export interface DraftWrite {
  /** The draft's key, such as `tm.draft:<sub>:1:core.Dashboard:17`. */
  readonly key: string;
  /** The draft, as written. */
  readonly value: string;
}

/**
 * Records, in every document of the context, each draft the app writes to
 * the browser's storage: the working copy as it is persisted, write by
 * write.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
export async function recordDraftWrites(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const writes: { key: string; value: string }[] = [];
    (window as { __acmeDrafts?: typeof writes }).__acmeDrafts = writes;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string): void {
      if (key.startsWith('tm.draft:')) {
        writes.push({ key, value });
      }
      setItem.call(this, key, value);
    };
  });
}

/**
 * The drafts {@link recordDraftWrites} saw the page's current document write.
 *
 * @param page - The page.
 * @returns Each write, in order.
 */
export function draftWrites(page: Page): Promise<readonly DraftWrite[]> {
  return page.evaluate(
    () =>
      (window as { __acmeDrafts?: DraftWrite[] }).__acmeDrafts?.map((write) => ({ ...write })) ??
      [],
  );
}
