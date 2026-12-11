// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TmApiError, type TmDashboardWidgetModel, type TmJsonObject } from '@tellma/core';
import {
  TmDashboardEditorHarness,
  TmDashboardGalleryHarness,
  TmDashboardPageHarness,
  TmDashboardSettingsHarness,
  TmDetailsPageHarness,
  TmPageContextHarness,
  tmReportResultFixture,
  TmWidgetDialogHarness,
  type TmFakeApiCall,
} from '@tellma/core-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmDashboardEditor } from './tm-dashboard-editor';

// The dashboard editor on a routed app with a scripted server, as the
// dashboard page swaps it in for the grid in edit mode: the tiles keep
// what the grid showed, with no run; each grip's keys move, resize and
// remove its tile, announced, and an edge says it can't go further; the
// edit menu's Size and Move; a pointer drag that previews in animation
// frames from the layout it began with and writes once on drop; the
// gallery's two lists, its Reports list's two groups, and an added tile's
// place, focus and announcement, a required parameter that nothing feeds
// opening the widget's dialog, which refuses its report default; the
// settings dialog's warning before removing a parameter tiles bind; a
// refused Save's problems on the tiles and in the summary, a stored report
// the saver cannot read worded as such; and the editor's telemetry.

/** A stored report's summary, as the `view` extra carries it. */
function summary(id: number, title: string, parameters: readonly TmJsonObject[] = []): TmJsonObject {
  return { id, title, kind: 'Summary', root: 'acme.Customer', parameters, isActive: true, readable: true } as unknown as TmJsonObject;
}

/**
 * A report widget's row, as `dashboards/get` returns it.
 *
 * @param id - The row's id.
 * @param reportId - The stored report's id.
 * @param x - Its first column.
 * @param y - Its first row.
 * @param settingsJson - Its settings' JSON text.
 * @returns The row.
 */
function widget(id: number, reportId: number, x: number, y: number, settingsJson: string | null = null): TmJsonObject {
  return {
    id,
    dashboardId: 3,
    type: 'core.report',
    reportId,
    reportKey: null,
    title: null,
    title2: null,
    title3: null,
    description: null,
    description2: null,
    description3: null,
    x,
    y,
    w: 6,
    h: 8,
    refreshMinutes: null,
    settingsJson,
  };
}

/** The dashboard parameter Customer, which a report of the same parameter takes. */
const CUSTOMER = { key: 'Customer', type: 'Numeric', required: false };

/**
 * The dashboard as `dashboards/get` returns it: two tiles side by side, the first fed by Customer.
 *
 * @returns The result.
 */
function read(): TmJsonObject {
  return {
    entities: [
      {
        id: 3,
        code: null,
        title: 'Sales overview',
        refreshMinutes: null,
        parametersJson: JSON.stringify([CUSTOMER]),
        ownerId: 1,
        basedOnId: null,
        isActive: true,
        widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0)],
      },
    ],
    related: { 'core.User': [{ id: 1, name: 'Ahmad' }] },
    extras: {
      view: {
        widgets: [
          { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', [CUSTOMER]) },
          { widgetId: 42, missingAccess: null, report: summary(10, 'Credit exposure') },
        ],
      },
      shares: [{ id: 3, grants: [] }],
      permissions: [{ id: 3, refused: {} }],
    },
  } as unknown as TmJsonObject;
}

/**
 * A summary's run: one row of a report.
 *
 * @param call - The run's call.
 * @returns The result.
 */
function ran(call: TmFakeApiCall): unknown {
  const id = (call.body as { readonly id: number }).id;
  return { ...(tmReportResultFixture('Summary', { id, root: 'acme.Customer', columns: [{ path: 'Name', label: 'Name' }], rows: [['Acme']] }) as object), executedAt: '2026-12-10T08:00:00Z' };
}

/**
 * A 422 with the given problems.
 *
 * @param errors - The problems.
 * @returns The error.
 */
function invalid(...errors: readonly TmJsonObject[]): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: { code: 'validation', status: 422, instance: 'trace-2', title: 'The request has errors', errors: [...errors] },
  });
}

describe('the dashboard editor', () => {
  let rig: TmEntityRig;
  let viewport: [number, number];

  beforeEach(async () => {
    viewport = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
    rig = await tmEntityRig({
      access: { isSystem: true },
      labels: {
        en: {
          Core_Dashboard: 'Dashboard',
          Core_Dashboard_Plural: 'Dashboards',
          Acme_Report_CreditExposure: 'Credit by customer',
          Dashboard_ReportInvisible: "You can't add this report: you don't have access to it.",
        },
      },
    });
    rig.api.respond('dashboards/get', () => read());
    rig.api.respond('reports/run', ran);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    await browser.viewport(...viewport);
  });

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

  /** The announcer's polite and assertive messages, as they are made. */
  function announced(): string[] {
    const spy = vi.mocked(TestBed.inject(LiveAnnouncer).announce);
    return spy.mock.calls.map(([message]) => String(message));
  }

  /** The editor's component. */
  function editor(): TmDashboardEditor {
    return rig.router.fixture.debugElement.query(By.directive(TmDashboardEditor)).componentInstance as TmDashboardEditor;
  }

  /** The working copy's widget rows. */
  function rows(): readonly TmJsonObject[] {
    return (editor() as unknown as { readonly details: { model(): TmJsonObject } }).details.model()['widgets'] as unknown as readonly TmJsonObject[];
  }

  /** The working copy's boxes, by key. */
  function boxes(): Record<string, string> {
    return Object.fromEntries(
      editor()
        .widgets()
        .map((each: TmDashboardWidgetModel) => [each.key, `${String(each.x)},${String(each.y)},${String(each.w)},${String(each.h)}`]),
    );
  }

  /** The editor's harness. */
  async function canvas(): Promise<TmDashboardEditorHarness> {
    return (await (await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDashboardPageHarness)).getEditor())!;
  }

  /** The document's harness loader, for the dialogs in the overlay. */
  function documentLoader(): ReturnType<typeof TestbedHarnessEnvironment.documentRootLoader> {
    return TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture);
  }

  /**
   * Invokes a page action, as its button does.
   *
   * @param id - The action's id.
   */
  async function invoke(id: string): Promise<void> {
    await TestBed.inject(TmPageContextHarness).invoke(id);
  }

  /** Opens the dashboard, lets its tiles run, and enters edit mode. */
  async function edit(): Promise<void> {
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => calls('reports/run').length >= 2 && document.querySelector('tm-report-host tm-skeleton') === null, 'the tiles run');
    await tmSettle();
    vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
    await invoke('details.edit');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-editor .tm-dashboard-editor__grip') !== null, 'the editor shows');
    await tmSettle();
  }

  it("swaps in for the grid in edit mode, its tiles showing what the grid's showed without a run, with Add widget and Dashboard settings", async () => {
    await edit();

    const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDashboardPageHarness);
    expect(await page.getView()).toBe('editor');
    const tiles = await (await canvas()).getTiles();
    expect(await (await canvas()).getLabel()).toBe('Layout of Sales overview');
    expect(await Promise.all(tiles.map((tile) => tile.getGripLabel()))).toEqual(['Move or resize Sales by center', 'Move or resize Credit exposure']);
    expect(document.querySelector('[data-tile="w41"] tm-dashboard-tile')?.textContent).toContain('Acme');
    expect(calls('reports/run')).toHaveLength(2);
    const actions = TestBed.inject(TmPageContextHarness)
      .actions()
      .map((action) => action.id);
    expect(actions).toEqual(expect.arrayContaining(['dashboard.add-widget', 'dashboard.settings']));

    // Cancel hands the tiles back to the grid, again without a run.
    await invoke('details.cancel');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-grid') !== null, 'the grid shows again');
    await tmSettle();
    expect(document.querySelector('tm-dashboard-grid [data-tile="w41"]')?.textContent).toContain('Acme');
    expect(calls('reports/run')).toHaveLength(2);
  });

  it('moves and resizes a tile with its grip\'s keys, announcing each place, and says when it can go no further', async () => {
    await edit();
    const sales = await (await canvas()).getTile({ key: 'w41' });

    // Shift+Left narrows it; Right then moves it one column toward the inline end.
    await sales.pressKey('ArrowLeft', { shift: true });
    await tmSettle();
    expect(boxes()).toEqual({ w41: '0,0,5,8', w42: '6,0,6,8' });
    await sales.pressKey('ArrowRight');
    await tmSettle();
    expect(boxes()).toEqual({ w41: '1,0,5,8', w42: '6,0,6,8' });
    expect(announced()).toContain('Sales by center: row 1, column 2, 5 columns by 8 rows.');
    expect(await sales.isGripFocused()).toBe(true);

    // Up from the first row goes nowhere.
    await sales.pressKey('ArrowUp');
    await tmSettle();
    expect(boxes()).toEqual({ w41: '1,0,5,8', w42: '6,0,6,8' });
    expect(announced()).toContain("Can't move further.");

    // Each operation and way is reported once per session.
    await sales.pressKey('ArrowLeft');
    await tmSettle();
    expect(telemetry('tm.dashboard.edited')).toEqual([
      { op: 'resize', via: 'keyboard' },
      { op: 'move', via: 'keyboard' },
    ]);
  });

  it('resizes and moves a tile from its edit menu, and removes it, moving focus to the next grip', async () => {
    await edit();
    const editorHarness = await canvas();
    const sales = await editorHarness.getTile({ key: 'w41' });

    expect(await sales.getMenuLabels()).toEqual(['Edit widget…', 'Size', 'Move', 'Remove']);
    expect(await sales.getMenuLabels('Size')).toEqual(['Quarter (3)', 'Third (4)', 'Half (6)', 'Two thirds (8)', 'Full width (12)', 'Taller', 'Shorter']);

    // Full width pushes Credit exposure down below it, in its own columns.
    await sales.chooseMenu('Size', 'Full width (12)');
    await tmSettle();
    expect(boxes()).toEqual({ w41: '0,0,12,8', w42: '6,8,6,8' });

    await (await editorHarness.getTile({ key: 'w42' })).chooseMenu('Move', 'To start');
    await tmSettle();
    expect(boxes()['w42']).toBe('0,8,6,8');

    await sales.chooseMenu('Remove');
    await tmSettle();
    expect(await editorHarness.getTitles()).toEqual(['Credit exposure']);
    expect(announced()).toContain('Removed Sales by center.');
    expect(await (await editorHarness.getTile({ key: 'w42' })).isGripFocused()).toBe(true);
    expect(telemetry('tm.dashboard.edited')).toEqual([
      { op: 'resize', via: 'menu' },
      { op: 'move', via: 'menu' },
      { op: 'remove', via: 'menu' },
    ]);
  });

  it('removes a tile with Delete, unconfirmed', async () => {
    await edit();
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('Delete');
    await tmSettle();

    expect(Object.keys(boxes())).toEqual(['w41']);
    expect(await (await (await canvas()).getTile({ key: 'w41' })).isGripFocused()).toBe(true);
  });

  it('previews a pointer drag in animation frames from the layout it began with, and writes once on drop', async () => {
    await edit();
    // The frames run only when the test runs them.
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const flush = (): void => frames.splice(0).forEach((callback) => callback(performance.now()));

    const grip = document.querySelector<HTMLElement>('[data-grip="w41"]')!;
    const start = grip.getBoundingClientRect();
    const canvasBox = document.querySelector('.tm-dashboard-editor__canvas')!.getBoundingClientRect();
    // Half the canvas's content box: six columns and their gaps.
    const half = (canvasBox.width - 32) / 2 + 5;
    const pointer = (type: string, x: number, y: number): void =>
      void grip.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));

    pointer('pointerdown', start.x + 4, start.y + 4);
    await tmSettle();
    expect(document.querySelectorAll('.tm-dashboard-editor__guide')).toHaveLength(12);

    // Over Credit exposure's columns: the preview waits for its frame.
    pointer('pointermove', start.x + 4 + half, start.y + 4);
    await tmSettle();
    expect(document.querySelector<HTMLElement>('.tm-dashboard-editor__placeholder')!.style.getPropertyValue('--tm-col')).toBe('1');
    flush();
    await tmSettle();
    expect(document.querySelector<HTMLElement>('.tm-dashboard-editor__placeholder')!.style.getPropertyValue('--tm-col')).toBe('7');
    expect(document.querySelector<HTMLElement>('.tm-dashboard-editor__cell[data-tile="w42"]')!.style.getPropertyValue('--tm-row')).toBe('9');
    // Nothing is written while the drag lasts.
    expect(boxes()).toEqual({ w41: '0,0,6,8', w42: '6,0,6,8' });

    // Back over its first cell, from the layout it began with: every tile returns.
    pointer('pointermove', start.x + 4, start.y + 4);
    flush();
    await tmSettle();
    expect(document.querySelector<HTMLElement>('.tm-dashboard-editor__cell[data-tile="w42"]')!.style.getPropertyValue('--tm-row')).toBe('1');

    // Across again, and dropped: one write of the previewed layout.
    pointer('pointermove', start.x + 4 + half, start.y + 4);
    pointer('pointerup', start.x + 4 + half, start.y + 4);
    await tmSettle();
    expect(boxes()).toEqual({ w41: '6,0,6,8', w42: '6,8,6,8' });
    expect(document.querySelector('.tm-dashboard-editor__guides')).toBeNull();
    expect(telemetry('tm.dashboard.edited')).toEqual([{ op: 'move', via: 'pointer' }]);
  });

  it('resizes a tile from its corner handle by pointer, and writes once on release', async () => {
    await edit();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const handle = document.querySelector<HTMLElement>('[data-tile="w41"] .tm-dashboard-editor__resize')!;
    const corner = handle.getBoundingClientRect();
    // The pointer over the end of the canvas's third column, from the canvas's own geometry; the rows are the
    // global stylesheet's, which this runner does not load, so only the width is checked.
    const canvas = document.querySelector<HTMLElement>('.tm-dashboard-editor__canvas')!;
    const box = canvas.getBoundingClientRect();
    const style = getComputedStyle(canvas);
    const gap = parseFloat(style.columnGap) || 0;
    const pitch = (box.width - (parseFloat(style.paddingInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0) - 11 * gap) / 12 + gap;
    const x = box.left + (parseFloat(style.paddingInlineStart) || 0) + 3 * pitch - gap;
    const y = corner.y + 2;
    const pointer = (type: string, at: { readonly x: number; readonly y: number }): void =>
      void handle.dispatchEvent(new PointerEvent(type, { pointerId: 9, isPrimary: true, button: 0, clientX: at.x, clientY: at.y, bubbles: true, cancelable: true }));

    pointer('pointerdown', { x: corner.x + 2, y: corner.y + 2 });
    pointer('pointermove', { x, y });
    frames.splice(0).forEach((callback) => callback(performance.now()));
    await tmSettle();
    expect(document.querySelector<HTMLElement>('.tm-dashboard-editor__placeholder')!.style.getPropertyValue('--tm-span')).toBe('3');
    expect(boxes()['w41']).toBe('0,0,6,8');

    pointer('pointerup', { x, y });
    await tmSettle();
    expect(boxes()['w41']).toMatch(/^0,0,3,\d+$/);
    expect(boxes()['w42']).toBe('6,0,6,8');
    expect(telemetry('tm.dashboard.edited')).toEqual([{ op: 'resize', via: 'pointer' }]);
  });

  it('cancels a pointer drag on Escape, writing nothing', async () => {
    await edit();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    const grip = document.querySelector<HTMLElement>('[data-grip="w41"]')!;
    const start = grip.getBoundingClientRect();
    const pointer = (type: string, x: number): void =>
      void grip.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: start.y + 4, bubbles: true }));

    pointer('pointerdown', start.x + 4);
    pointer('pointermove', start.x + 600);
    frames.splice(0).forEach((callback) => callback(performance.now()));
    await tmSettle();
    expect(document.querySelector('.tm-dashboard-editor__placeholder')).not.toBeNull();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    pointer('pointerup', start.x + 600);
    await tmSettle();

    expect(boxes()).toEqual({ w41: '0,0,6,8', w42: '6,0,6,8' });
    expect(document.querySelector('.tm-dashboard-editor__placeholder')).toBeNull();
  });

  it("adds a gallery report at the first column below the lowest tile, focusing its grip, and keeps the Reports list's two groups apart", async () => {
    rig.api.respond('reports/query', () => ({
      rows: {
        columns: [
          { name: 'Id', type: 'Numeric', nullable: false, path: ['Id'], groupingKey: false },
          { name: 'Title', type: 'String', nullable: false, path: ['Title'], groupingKey: false },
        ],
        rows: [[12, 'Open orders']],
      },
    }));
    rig.api.respond('reports/get', () => ({
      entities: [{ id: 12, title: 'Open orders', kind: 'List', root: 'acme.Customer', isActive: true, definitionJson: JSON.stringify({ parameters: [] }) }],
    }));
    await edit();

    await invoke('dashboard.add-widget');
    await tmSettleUntil(() => document.querySelector('[data-group="saved"] .tm-dashboard-gallery__title') !== null, 'the saved reports show');
    const gallery = await documentLoader().getHarness(TmDashboardGalleryHarness);
    expect(await gallery.getGroupHeadings()).toEqual(['Built-in', 'Saved reports']);
    expect(await gallery.getEntries('built-in')).toEqual(['Credit by customer']);
    expect(await gallery.getEntries('saved')).toEqual(['Open orders']);

    await gallery.choose('Open orders');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-gallery') === null, 'the gallery closes');
    await tmSettle();

    const added = (await (await canvas()).getTiles())[2]!;
    expect(await added.getTitle()).toBe('Open orders');
    expect(await added.getPlacement()).toMatchObject({ col: 1, row: 9 });
    expect(await added.isGripFocused()).toBe(true);
    expect(announced()).toContain('Added Open orders.');
    expect(telemetry('tm.dashboard.edited')).toEqual([{ op: 'add', via: 'menu' }]);
  });

  it("opens an added report's dialog when a required parameter has no source, and refuses its report default there", async () => {
    await edit();

    await invoke('dashboard.add-widget');
    await tmSettleUntil(() => document.querySelector('[data-group="built-in"] .tm-dashboard-gallery__title') !== null, 'the gallery opens');
    const gallery = await documentLoader().getHarness(TmDashboardGalleryHarness);
    await gallery.choose('Credit by customer');
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog') !== null, "the widget's dialog opens");
    await tmSettle();

    const dialog = await documentLoader().getHarness(TmWidgetDialogHarness);
    expect(await dialog.getParameters()).toEqual(['AsOf']);
    expect(await dialog.getSourceOptions('AsOf')).toEqual(['Dashboard parameter…', 'Fixed value', 'Report default']);
    // Nothing feeds it yet, so its report default, all it has, is refused.
    const refusal = 'AsOf is required and has no default: choose where its value comes from.';
    expect(await dialog.getRefusal('AsOf')).toBe(refusal);

    // A fixed value feeds it, in the widget's settings.
    await dialog.setSource('AsOf', 'Fixed value');
    await tmSettle();
    expect(await dialog.getRefusal('AsOf')).toBeNull();
    const settings = (): unknown => JSON.parse(String(rows()[2]!['settingsJson']));
    expect(settings()).toEqual({ bindings: { AsOf: { value: null } } });

    // Choosing its report default again is refused, and writes nothing.
    await dialog.setSource('AsOf', 'Report default');
    await tmSettle();
    expect(await dialog.getRefusal('AsOf')).toBe(refusal);
    expect(settings()).toEqual({ bindings: { AsOf: { value: null } } });
    await dialog.done();
  });

  it('names the tiles a dashboard parameter feeds before the settings dialog removes it', async () => {
    await edit();

    await invoke('dashboard.settings');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-settings') !== null, 'the settings open');
    const settings = await documentLoader().getHarness(TmDashboardSettingsHarness);
    expect(await settings.getParameters()).toEqual(['Customer']);

    await settings.removeParameter('Customer');
    expect(await settings.getBoundWarning()).toBe('Customer feeds Sales by center. Removing it lets them take their report defaults.');
    await settings.removeAnyway();
    await tmSettle();
    expect(await settings.getParameters()).toEqual([]);
    expect(editor().dashboardParameters()).toEqual([]);
    await settings.done();
  });

  it("marks the tiles a Save refused, words an unreadable stored report as such, and reports the Save's outcome", async () => {
    await edit();
    // An edit, so the Save writes.
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    await tmSettle();
    rig.api.respond('dashboards/save', () => {
      throw invalid(
        { path: 'entities[0].widgets[0]', code: 'Dashboard.WidgetsOverlap', message: 'These widgets overlap.' },
        { path: 'entities[0].widgets[1].reportId', code: 'Fk.NotFound', message: 'Not found.' },
      );
    });
    await invoke('details.save');
    await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the summary opens');
    await tmSettle();

    const summaryHarness = (await (await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness)).getErrorSummary())!;
    const texts = await summaryHarness.getItemTexts();
    expect(texts[1]).toContain("You can't add this report: you don't have access to it.");
    const [sales, credit] = await (await canvas()).getTiles();
    expect(await sales!.isInvalid()).toBe(true);
    expect(await sales!.getProblem()).toBe('These widgets overlap.');
    expect(await credit!.getProblem()).toBe("You can't add this report: you don't have access to it.");

    // The row's item focuses the tile's grip.
    await (await summaryHarness.getItems())[0]!.activate();
    await tmSettle();
    expect(await sales!.isGripFocused()).toBe(true);
    expect(telemetry('tm.dashboard.saved')).toEqual([{ isNew: false, widgets: '2-5', outcome: 'invalid' }]);
  });

  it("words a copy's unreadable stored report as such when Save as refuses it, and reports a new dashboard's Save", async () => {
    rig.api.respond('dashboards/save', () => {
      throw invalid({ path: 'entities[0].widgets[1].reportId', code: 'Fk.NotFound', message: 'Not found.' });
    });
    await rig.router.navigateByUrl('/17/dashboards/new?clone=3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-editor .tm-dashboard-editor__grip').length === 2, "the copy's tiles show");
    await tmSettle();

    await invoke('details.save');
    await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the summary opens');
    await tmSettle();

    const [first, second] = await (await canvas()).getTiles();
    expect(await first!.isInvalid()).toBe(false);
    expect(await second!.isInvalid()).toBe(true);
    expect(await second!.getProblem()).toBe("You can't add this report: you don't have access to it.");
    expect(telemetry('tm.dashboard.saved')).toEqual([{ isNew: true, widgets: '2-5', outcome: 'invalid' }]);
  });

  it("reports a Save that stored the layout, and shows the saved tiles in the grid", async () => {
    await edit();
    rig.api.respond('dashboards/save', () => read());
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    await tmSettle();

    await invoke('details.save');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-grid') !== null, 'the grid shows');
    await tmSettle();

    expect(calls('dashboards/save')).toHaveLength(1);
    expect(telemetry('tm.dashboard.saved')).toEqual([{ isNew: false, widgets: '2-5', outcome: 'ok' }]);
  });
});
