// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Directionality } from '@angular/cdk/bidi';
import { Dialog } from '@angular/cdk/dialog';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Component, getDebugNode, input, type OnInit } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TmApiError, TmLocalization, type TmClientMetadata, type TmDashboardWidgetModel, type TmFeature, tmFeature, type TmJson, type TmJsonObject, tmWidget } from '@tellma/core';
import { ɵTM_DETAILS_RECORD, type TmDetailsContext } from '@tellma/core/details';
import {
  TmDashboardEditorHarness,
  TmDashboardGalleryHarness,
  TmDashboardPageHarness,
  TmDashboardSettingsHarness,
  TmDetailsPageHarness,
  TmPageContextHarness,
  tmReportResultFixture,
  tmTestMetadata,
  TmWidgetDialogHarness,
  type TmFakeApiCall,
} from '@tellma/core-testing';
import { TmModal } from '@tellma/core-ui/modal';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmDashboardEditor } from './tm-dashboard-editor';
import { TmDashboardPage } from './tm-dashboard-page';
import type { TmWidgetSettingsEditorInputs } from './tm-widget-context';

// The dashboard editor on a routed app with a scripted server, as the
// dashboard page swaps it in for the grid in edit mode: the tiles keep
// what the grid showed, with no run; each grip's keys move, resize and
// remove its tile, announced, and an edge says it can't go further; the
// edit menu's Size and Move; a pointer drag that previews in animation
// frames from the layout it began with and writes once on drop; the
// gallery's two lists, its Reports list's two groups, and an added tile's
// place, focus and announcement, a required parameter that nothing feeds
// opening the widget's dialog, which refuses its report default; the
// settings dialog's warning before removing a parameter tiles bind, its
// format fields by display, and a Save's error on a parameter shown on it; a
// refused Save's problems on the tiles and in the summary, a stored report
// the saver cannot read worded as such; and the editor's telemetry.

/** A stored report's summary, as the `view` extra carries it. */
function summary(id: number, title: string, parameters: readonly TmJsonObject[] = []): TmJsonObject {
  return { id, title1: title, kind: 'Summary', root: 'acme.Customer', parameters, isActive: true, readable: true } as unknown as TmJsonObject;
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
    title1: null,
    title2: null,
    title3: null,
    description1: null,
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
        title1: 'Sales overview',
        refreshMinutes: null,
        parametersJson: JSON.stringify([CUSTOMER]),
        ownerId: 1,
        basedOnId: null,
        isActive: true,
        widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0)],
      },
    ],
    related: { 'core.User': [{ id: 1, name1: 'Ahmad' }] },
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
  return { ...(tmReportResultFixture('Summary', { id, root: 'acme.Customer', columns: [{ path: 'Name', label1: 'Name' }], rows: [['Acme']] }) as object), executedAt: '2026-12-10T08:00:00Z' };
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

/** The body of the type Note, which has settings of its own. */
@Component({ selector: 'tm-test-note', template: 'Note' })
class NoteTile {}

/** The write the last Note settings editor was given, which a test calls when it likes. */
let changeNote: TmWidgetSettingsEditorInputs['change'];

/** The type Note's settings editor. */
@Component({ selector: 'tm-test-note-settings', template: 'Note settings' })
class NoteSettings implements OnInit {
  /** The widget's settings. */
  readonly settings = input.required<TmJson | null>();

  /** Writes the settings. */
  readonly change = input.required<TmWidgetSettingsEditorInputs['change']>();

  /** Hands the write to the tests. */
  ngOnInit(): void {
    changeNote = this.change();
  }
}

/** The feature that declares the type Note. */
const NOTES: TmFeature = tmFeature({
  key: 'notes',
  widgets: [
    tmWidget('acme.note', {
      labelKey: 'Core_Dashboard',
      icon: 'chart-column',
      component: () => Promise.resolve(NoteTile),
      settingsEditor: () => Promise.resolve(NoteSettings),
      defaultSize: { w: 6, h: 8 },
      minSize: { w: 1, h: 1 },
    }),
  ],
});

describe('the dashboard editor', () => {
  let rig: TmEntityRig;

  beforeEach(async () => {
    // The viewport before the test, restored once the app is gone, after every hook that follows the test.
    const viewport: [number, number] = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
    return () => browser.viewport(...viewport);
  });

  beforeEach(() => start());

  /**
   * Starts the app over the scripted server.
   *
   * @param metadata - The Core chunk's members to replace.
   * @param languages - The tenant's number of content languages; one when omitted.
   * @param language - The user's language; English when omitted.
   * @param features - Features after the rig's own; none when omitted.
   */
  async function start(metadata?: Partial<TmClientMetadata>, languages?: 1 | 2 | 3, language?: 'ar', features?: readonly TmFeature[]): Promise<void> {
    rig = await tmEntityRig({
      ...(features !== undefined && { features }),
      metadata,
      ...(languages !== undefined && { languages }),
      ...(language !== undefined && { language }),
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
  }

  afterEach(() => {
    vi.restoreAllMocks();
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

  /** The editor's record context. */
  function details(): TmDetailsContext<TmJsonObject> {
    return (editor() as unknown as { readonly details: TmDetailsContext<TmJsonObject> }).details;
  }

  /** The open widget dialog's component, whose binding writes the spec drives as its value editor does. */
  function widgetDialog(): { bind(key: string, binding: TmJsonObject | null): void } {
    return getDebugNode(document.querySelector('tm-widget-dialog'))!.componentInstance as unknown as { bind(key: string, binding: TmJsonObject | null): void };
  }

  /**
   * The gallery's one saved report, Open orders, with its parameters.
   *
   * @param parameters - Its definition's parameters.
   * @param failing - The reports whose first read fails, as the server does when it is briefly unavailable.
   */
  function galleryReport(parameters: readonly TmJsonObject[] = [], failing: readonly number[] = []): void {
    const failed = new Set<number>();
    rig.api.respond('reports/query', () => ({
      rows: {
        columns: [
          { name: 'Id', type: 'Numeric', nullable: false, path: ['Id'], groupingKey: false },
          { name: 'Title1', type: 'String', nullable: false, path: ['Title1'], groupingKey: false },
        ],
        rows: [[12, 'Open orders']],
      },
    }));
    rig.api.respond('reports/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      if (failing.includes(id) && !failed.has(id)) {
        failed.add(id);
        throw new TmApiError({ kind: 'unavailable', status: 503, code: 'unavailable' });
      }
      const titles: Readonly<Record<number, string>> = { 9: 'Sales by center', 10: 'Credit exposure', 12: 'Open orders' };
      return {
        entities: [
          { id, title1: titles[id], kind: 'Summary', root: 'acme.Customer', isActive: true, definitionJson: JSON.stringify({ parameters: id === 9 ? [CUSTOMER] : id === 12 ? parameters : [] }) },
        ],
      };
    });
  }

  /**
   * Adds a report from the gallery.
   *
   * @param title - The report's title.
   */
  async function addFromGallery(title: string): Promise<void> {
    await invoke('dashboard.add-widget');
    await tmSettleUntil(() => document.querySelector('.tm-dashboard-gallery__title') !== null, 'the gallery opens');
    await (await documentLoader().getHarness(TmDashboardGalleryHarness)).choose(title);
    await tmSettleUntil(() => document.querySelector('tm-dashboard-gallery') === null, 'the gallery closes');
    await tmSettle();
  }

  /**
   * Refuses the next Save with problems, and opens its summary.
   *
   * @param errors - The problems.
   * @returns The summary's harness.
   */
  async function refuse(...errors: readonly TmJsonObject[]): Promise<Awaited<ReturnType<TmDetailsPageHarness['getErrorSummary']>> & object> {
    rig.api.respond('dashboards/save', () => {
      throw invalid(...errors);
    });
    await invoke('details.save');
    await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the summary opens');
    await tmSettle();
    return (await (await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness)).getErrorSummary())!;
  }

  /**
   * Sets the canvas's rows and gaps, which the global stylesheet sets in the app and this runner does not load.
   */
  function geometry(): HTMLElement {
    const canvasElement = document.querySelector<HTMLElement>('.tm-dashboard-editor__canvas')!;
    canvasElement.style.setProperty('--tm-dashboard-row', '30px');
    canvasElement.style.setProperty('--tm-dashboard-gap', '10px');
    canvasElement.style.gridAutoRows = '30px';
    canvasElement.style.rowGap = '10px';
    canvasElement.style.columnGap = '10px';
    return canvasElement;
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

  /**
   * Opens the dashboard, lets its tiles run, and enters edit mode.
   *
   * @param runs - The tiles that run before it.
   */
  async function edit(runs = 2): Promise<void> {
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => calls('reports/run').length >= runs && document.querySelector('tm-report-host tm-skeleton') === null, 'the tiles run');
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

  it('moves focus to Add widget when the only tile is removed', async () => {
    rig.api.respond('dashboards/get', () => {
      const result = read() as unknown as { entities: TmJsonObject[]; extras: { view: { widgets: TmJsonObject[] } } };
      result.entities[0] = { ...result.entities[0]!, widgets: [widget(41, 9, 0, 0)] };
      result.extras.view.widgets.splice(1);
      return result;
    });
    await edit(1);
    await (await (await canvas()).getTile({ key: 'w41' })).pressKey('Delete');
    await tmSettle();

    expect(rows()).toEqual([]);
    const focused = document.activeElement;
    expect(focused?.matches('[data-tm-action="dashboard.add-widget"], .tm-dashboard-editor__first')).toBe(true);
    expect(focused?.textContent?.trim()).toBe('Add widget');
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
          { name: 'Title1', type: 'String', nullable: false, path: ['Title1'], groupingKey: false },
        ],
        rows: [[12, 'Open orders']],
      },
    }));
    rig.api.respond('reports/get', () => ({
      entities: [{ id: 12, title1: 'Open orders', kind: 'List', root: 'acme.Customer', isActive: true, definitionJson: JSON.stringify({ parameters: [] }) }],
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

  it("titles a new dashboard's Other list, and asks only for the report titles of the active content slot", async () => {
    galleryReport();
    // The page registers the entry point's strings itself: on a new dashboard no grid renders to do so.
    const registered = vi.spyOn(TestBed.inject(TmLocalization), 'ɵregisterStrings');
    await rig.router.navigateByUrl('/17/dashboards/new');
    await tmSettleUntil(() => document.querySelector('.tm-dashboard-editor__first') !== null, 'the empty canvas shows');
    await tmSettle();
    expect(registered.mock.calls.map(([scope]) => scope)).toContain('dashboard');
    await invoke('dashboard.add-widget');
    await tmSettleUntil(() => document.querySelector('.tm-dashboard-gallery__title') !== null, 'the gallery opens');
    await tmSettle();

    // A tenant's schema has only the title slots its languages use.
    expect(calls('reports/query').map((call) => call.body)).toEqual([{ select: 'Id,Title1', orderBy: 'Title1', take: 50 }]);
    // No grid has rendered on a new dashboard, and the Other list still reads its types' titles.
    const gallery = await documentLoader().getHarness(TmDashboardGalleryHarness);
    await gallery.showKind('Other');
    await tmSettle();
    expect(await gallery.getEntries('other')).toContain('Recently visited');
  });

  it("titles the gallery's saved reports in the reader's language, and by the first slot where it has no text", async () => {
    // An Arabic reader of a tenant whose second language is Arabic.
    TestBed.resetTestingModule();
    await start(undefined, 2, 'ar');
    rig.api.respond('reports/query', () => ({
      rows: {
        columns: ['Id', 'Title1', 'Title2'].map((name) => ({ name, type: name === 'Id' ? 'Numeric' : 'String', nullable: name === 'Title2', path: [name], groupingKey: false })),
        rows: [
          [12, 'Open orders', 'الطلبات المفتوحة'],
          [13, 'Closed orders', null],
        ],
      },
    }));
    await rig.router.navigateByUrl('/17/dashboards/new');
    await tmSettleUntil(() => document.querySelector('.tm-dashboard-editor__first') !== null, 'the empty canvas shows');
    await tmSettle();
    await invoke('dashboard.add-widget');
    await tmSettleUntil(() => document.querySelector('[data-group="saved"] .tm-dashboard-gallery__title') !== null, 'the saved reports show');
    expect(calls('reports/query').map((call) => call.body)).toEqual([{ select: 'Id,Title1,Title2', orderBy: 'Title1', take: 50 }]);
    expect(await (await documentLoader().getHarness(TmDashboardGalleryHarness)).getEntries('saved')).toEqual(['الطلبات المفتوحة', 'Closed orders']);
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
    const refusal = 'AsOf is required and has no default: take it from a required dashboard parameter or a fixed value.';
    expect(await dialog.getRefusal('AsOf')).toBe(refusal);

    // An empty fixed value feeds nothing a Save takes: it is refused too, until it holds a value.
    await dialog.setSource('AsOf', 'Fixed value');
    await tmSettle();
    expect(await dialog.getRefusal('AsOf')).toBe('AsOf is required: enter its fixed value.');
    const settings = (): unknown => JSON.parse(String(rows()[2]!['settingsJson']));
    expect(settings()).toEqual({ bindings: { AsOf: { value: null } } });
    widgetDialog().bind('AsOf', { value: '2026-12-31' });
    await tmSettle();
    expect(await dialog.getRefusal('AsOf')).toBeNull();
    expect(settings()).toEqual({ bindings: { AsOf: { value: '2026-12-31' } } });

    // Choosing its report default again is refused, and writes nothing.
    await dialog.setSource('AsOf', 'Report default');
    await tmSettle();
    expect(await dialog.getRefusal('AsOf')).toBe(refusal);
    expect(settings()).toEqual({ bindings: { AsOf: { value: '2026-12-31' } } });
    await dialog.done();
  });

  it.each([1, 2, 3] as const)('gives an added widget a title and a description field for each of a tenant\'s %i content languages', async (languages) => {
    if (languages > 1) {
      TestBed.resetTestingModule();
      await start(undefined, languages);
    }
    // A report whose required parameter nothing feeds opens the added widget's dialog.
    galleryReport([{ key: 'Center', type: 'Numeric', required: true }]);
    await edit();
    await addFromGallery('Open orders');
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog') !== null, "the widget's dialog opens");
    await tmSettle();

    const fields = [...document.querySelectorAll<HTMLElement>('tm-widget-dialog tm-form-field[data-field]')].map((field) => field.dataset['field']!);
    expect(fields.filter((name) => name.startsWith('title'))).toHaveLength(languages);
    expect(fields.filter((name) => name.startsWith('description'))).toHaveLength(languages);
    // The new row holds each of them, empty.
    expect(fields.filter((name) => /^(?:title|description)/.test(name)).map((name) => rows()[2]![name])).toEqual(Array(2 * languages).fill(null));
    await (await documentLoader().getHarness(TmWidgetDialogHarness)).done();
    await tmSettle();
  });

  it('takes a required dashboard parameter or a non-empty fixed value for a required report parameter, and an empty one for an optional one', async () => {
    galleryReport([
      // Customer: required with no default; the dashboard's Customer is optional, so it does not feed it.
      { key: 'Customer', type: 'Numeric', required: true },
      { key: 'Region', type: 'String' },
      { key: 'AsOf', type: 'Date', required: true, default: 'today' },
    ]);
    await edit();
    await addFromGallery('Open orders');
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog') !== null, "the widget's dialog opens");
    await tmSettle();

    const dialog = await documentLoader().getHarness(TmWidgetDialogHarness);
    expect(await dialog.getSource('Customer')).toBe('Same as dashboard parameter Customer');
    expect(await dialog.getRefusal('Customer')).toBe('Customer is required and has no default: take it from a required dashboard parameter or a fixed value.');
    expect(await dialog.getRefusal('Region')).toBeNull();
    expect(await dialog.getRefusal('AsOf')).toBeNull();

    // An optional parameter takes an empty fixed value; a required one with a default does not.
    await dialog.setSource('Region', 'Fixed value');
    await dialog.setSource('AsOf', 'Fixed value');
    await tmSettle();
    expect(await dialog.getRefusal('Region')).toBeNull();
    expect(await dialog.getRefusal('AsOf')).toBe('AsOf is required: enter its fixed value.');

    // Once the dashboard's Customer is required, it feeds the report's.
    details().update((model) => ({ ...model, parametersJson: JSON.stringify([{ ...CUSTOMER, required: true }]) }));
    await tmSettle();
    expect(await dialog.getRefusal('Customer')).toBeNull();
    await dialog.done();
  });

  it("takes an empty fixed value for a coded report's required parameter that has a default, which its run applies", async () => {
    // Credit by customer's AsOf is required and has a default, which the server applies to a null.
    await tmSettle();
    TestBed.resetTestingModule();
    await start({
      codedReports: tmTestMetadata().codedReports.map((report) => ({ ...report, parameters: [{ key: 'AsOf', type: 'Date' as const, required: true, hasDefault: true }] })),
    });
    await edit();
    await invoke('dashboard.add-widget');
    await tmSettleUntil(() => document.querySelector('[data-group="built-in"] .tm-dashboard-gallery__title') !== null, 'the gallery opens');
    await (await documentLoader().getHarness(TmDashboardGalleryHarness)).choose('Credit by customer');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-gallery') === null, 'the gallery closes');
    await tmSettle();
    // Its default feeds it, so its dialog does not open.
    expect(document.querySelector('tm-widget-dialog')).toBeNull();

    const dialog = await editWidget(await (await (await canvas()).getTiles())[2]!.getKey());
    expect(await dialog.getRefusal('AsOf')).toBeNull();
    await dialog.setSource('AsOf', 'Fixed value');
    await tmSettle();
    expect(await dialog.getRefusal('AsOf')).toBeNull();
    expect(JSON.parse(String(rows()[2]!['settingsJson']))).toEqual({ bindings: { AsOf: { value: null } } });
    await dialog.done();
  });

  /**
   * The labels of the fields in a parameter's first row of the settings dialog: its key, then its label in each content slot.
   *
   * @param key - The parameter's key.
   * @returns The labels, in order.
   */
  function parameterLabels(key: string): string[] {
    return [...document.querySelectorAll(`tm-dashboard-settings [data-parameter="${key}"] .tm-dashboard-settings__row:first-child .tm-form-field__label`)].map((label) =>
      label.textContent.trim(),
    );
  }

  it('names the tiles a dashboard parameter feeds before the settings dialog removes it', async () => {
    await edit();

    await invoke('dashboard.settings');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-settings') !== null, 'the settings open');
    const settings = await documentLoader().getHarness(TmDashboardSettingsHarness);
    expect(await settings.getParameters()).toEqual(['Customer']);
    // A tenant of one language labels the parameter's one label field plainly.
    expect(parameterLabels('Customer')).toEqual(['Key', 'Label']);

    await settings.removeParameter('Customer');
    expect(await settings.getBoundWarning()).toBe('Customer feeds Sales by center. Removing it lets them take their report defaults.');
    await settings.removeAnyway();
    await tmSettle();
    expect(await settings.getParameters()).toEqual([]);
    expect(editor().dashboardParameters()).toEqual([]);
    await settings.done();
  });

  it("labels a parameter's label field in each content slot by the slot's language, never as the title's field", async () => {
    // A tenant of two content languages, English then Arabic.
    await tmSettle();
    TestBed.resetTestingModule();
    await start(undefined, 2);
    await edit();

    await invoke('dashboard.settings');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-settings') !== null, 'the settings open');
    expect(parameterLabels('Customer')).toEqual(['Key', 'Label (En)', 'Label (ع)']);
    await (await documentLoader().getHarness(TmDashboardSettingsHarness)).done();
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

  /**
   * The dashboard as `dashboards/get` returns it, Sales by center's report
   * taking other parameters and its widget binding them.
   *
   * @param declared - The dashboard's parameters.
   * @param parameters - Sales by center's report's parameters.
   * @param bindings - Its widget's bindings; none when omitted.
   * @returns The result.
   */
  function readBound(declared: readonly TmJsonObject[], parameters: readonly TmJsonObject[], bindings?: TmJsonObject): TmJsonObject {
    const result = read() as unknown as { entities: TmJsonObject[]; extras: { view: { widgets: TmJsonObject[] } } };
    result.entities[0] = {
      ...result.entities[0]!,
      parametersJson: JSON.stringify(declared),
      widgets: [widget(41, 9, 0, 0, bindings === undefined ? null : JSON.stringify({ bindings })), widget(42, 10, 6, 0)],
    };
    result.extras.view.widgets[0] = { widgetId: 41, missingAccess: null, report: summary(9, 'Sales by center', parameters) };
    return result as unknown as TmJsonObject;
  }

  /** The record behind the editor. */
  function record(): { readonly source: { draftKey(): string | null } } {
    return rig.router.fixture.debugElement.query(By.directive(TmDashboardEditor)).injector.get(ɵTM_DETAILS_RECORD) as never;
  }

  /**
   * Opens a tile's widget dialog from its edit menu.
   *
   * @param key - The tile's key.
   * @returns The dialog's harness.
   */
  async function editWidget(key: string): Promise<TmWidgetDialogHarness> {
    await (await (await canvas()).getTile({ key })).chooseMenu('Edit widget…');
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog') !== null, "the widget's dialog opens");
    await tmSettle();
    return documentLoader().getHarness(TmWidgetDialogHarness);
  }

  /** Opens the settings dialog. */
  async function openSettings(): Promise<TmDashboardSettingsHarness> {
    await invoke('dashboard.settings');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-settings') !== null, 'the settings open');
    return documentLoader().getHarness(TmDashboardSettingsHarness);
  }

  it("shows a Save's binding errors on the widget dialog's parameter rows, focusing the row, and one that names no row at the top", async () => {
    await edit();
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    await tmSettle();
    const summaryHarness = await refuse(
      { path: 'entities[0].widgets[0].settingsJson', code: 'Dashboard.WidgetParameterRequired', message: 'Customer needs a value.', arguments: { key: 'Customer', label: 'Customer' } },
      { path: 'entities[0].widgets[0].settingsJson', code: 'Dashboard.BindingUnknown', message: 'A binding names no parameter.', arguments: { parameter: 'Region' } },
    );
    expect(await (await (await canvas()).getTile({ key: 'w41' })).isInvalid()).toBe(true);

    await (await summaryHarness.getItems())[0]!.activate();
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog') !== null, "the widget's dialog opens");
    await tmSettle();
    const dialog = await documentLoader().getHarness(TmWidgetDialogHarness);
    expect(await dialog.getRefusal('Customer')).toBe('Customer needs a value.');
    expect(await dialog.getErrors()).toEqual(['A binding names no parameter.']);
    expect(document.activeElement?.closest('[data-parameter]')?.getAttribute('data-parameter')).toBe('Customer');
    await dialog.done();
  });

  it("maps a refused widget's type, report key, title, interval and settings, and the dashboard's members, to where they are edited", async () => {
    await edit();
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    await tmSettle();
    const summaryHarness = await refuse(
      { path: 'entities[0].widgets[0].type', code: 'Dashboard.WidgetTypeUnknown', message: 'Unknown widget type.' },
      { path: 'entities[0].widgets[0].reportKey', code: 'Dashboard.ReportKeyInvalid', message: 'Unknown report.' },
      { path: 'entities[0].widgets[0].title1', code: 'MaxLength', message: 'Too long.' },
      { path: 'entities[0].widgets[0].refreshMinutes', code: 'Dashboard.RefreshOutOfRange', message: 'Out of range.' },
      { path: 'entities[0].widgets[1].settingsJson', code: 'Dashboard.SettingsInvalid', message: 'Invalid settings.' },
      { path: 'entities[0].title1', code: 'Required', message: 'Required.' },
      { path: 'entities[0].parametersJson', code: 'Dashboard.ParametersInvalid', message: 'Invalid parameters.' },
    );
    expect(await summaryHarness.getItemTexts()).toHaveLength(7);
    const [sales, credit] = await (await canvas()).getTiles();
    expect(await sales!.isInvalid()).toBe(true);
    expect(await credit!.getProblem()).toBe('Invalid settings.');

    // Each item goes to the tile's grip, its dialog's field or the settings' field.
    const go = async (index: number, where: string): Promise<void> => {
      // Going to an item hides the list; Show problems shows it again.
      if (!(await summaryHarness.isExpanded())) {
        await summaryHarness.toggle();
      }
      await (await summaryHarness.getItems())[index]!.activate();
      await tmSettleUntil(() => document.activeElement?.closest(where) != null, `item ${String(index)} reaches ${where}`);
      expect(document.activeElement?.closest(where)).not.toBeNull();
      // Its dialog, if any, closes with Done.
      document.querySelector<HTMLElement>('tm-widget-dialog [tmModalFooter] button, tm-dashboard-settings [tmModalFooter] button')?.click();
      await tmSettleUntil(() => document.querySelector('tm-widget-dialog, tm-dashboard-settings') === null, 'the dialog closes');
      await tmSettle();
    };
    await go(0, '[data-grip="w41"]');
    await go(1, '[data-grip="w41"]');
    await go(2, 'tm-widget-dialog [data-field="title1"]');
    await go(3, 'tm-widget-dialog [data-field="refreshMinutes"]');
    await go(4, 'tm-widget-dialog .tm-widget-dialog__error');
    await go(5, 'tm-dashboard-settings [data-field="title1"]');
    await go(6, 'tm-dashboard-settings [data-field="parametersJson"]');
  });

  it('changes a tile\'s height with Shift and Up or Down, and by Taller and Shorter', async () => {
    await edit();
    const sales = await (await canvas()).getTile({ key: 'w41' });

    await sales.pressKey('ArrowDown', { shift: true });
    await tmSettle();
    expect(boxes()['w41']).toBe('0,0,6,9');
    await sales.pressKey('ArrowUp', { shift: true });
    await tmSettle();
    expect(boxes()['w41']).toBe('0,0,6,8');

    await sales.chooseMenu('Size', 'Taller');
    await tmSettle();
    expect(boxes()['w41']).toBe('0,0,6,11');
    await sales.chooseMenu('Size', 'Shorter');
    await tmSettle();
    expect(boxes()['w41']).toBe('0,0,6,8');
  });

  it("snaps a pointer resize's height to the canvas's rows", async () => {
    await edit();
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    // 30 px rows and 10 px gaps, as the global stylesheet sets them.
    const canvasElement = geometry();
    const handle = document.querySelector<HTMLElement>('[data-tile="w41"] .tm-dashboard-editor__resize')!;
    const box = canvasElement.getBoundingClientRect();
    const style = getComputedStyle(canvasElement);
    const pad = parseFloat(style.paddingInlineStart) || 0;
    const pitch = (box.width - pad - (parseFloat(style.paddingInlineEnd) || 0) - 110) / 12 + 10;
    // The pointer at the end of the sixth column and of the fifth row: the width holds, the height is five rows.
    const at = { x: box.left + pad + 6 * pitch - 10, y: box.top + (parseFloat(style.paddingTop) || 0) + 5 * 40 - 10 };
    const pointer = (type: string, x: number, y: number): void =>
      void handle.dispatchEvent(new PointerEvent(type, { pointerId: 9, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    const corner = handle.getBoundingClientRect();

    // Released where it moved: the page has no time to scroll under the pointer, which this runner's layout would.
    pointer('pointerdown', corner.x + 2, corner.y + 2);
    pointer('pointermove', at.x, at.y);
    pointer('pointerup', at.x, at.y);
    await tmSettle();
    expect(boxes()['w41']).toBe('0,0,6,5');
  });

  it('moves a tile by pointer toward the inline end in a right-to-left page', async () => {
    document.documentElement.dir = 'rtl';
    try {
      TestBed.inject(Directionality).valueSignal.set('rtl');
      await edit();
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
      const canvasElement = geometry();
      const grip = document.querySelector<HTMLElement>('[data-grip="w41"]')!;
      const start = grip.getBoundingClientRect();
      const box = canvasElement.getBoundingClientRect();
      const style = getComputedStyle(canvasElement);
      // Six columns and their gaps, toward the left: the inline end.
      const half = 6 * ((box.width - (parseFloat(style.paddingInlineStart) || 0) - (parseFloat(style.paddingInlineEnd) || 0) - 110) / 12 + 10);
      const pointer = (type: string, x: number): void =>
        void grip.dispatchEvent(new PointerEvent(type, { pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: start.y + 4, bubbles: true, cancelable: true }));

      pointer('pointerdown', start.x + 4);
      pointer('pointermove', start.x + 4 - half);
      frames.splice(0).forEach((callback) => callback(performance.now()));
      await tmSettle();
      expect(document.querySelector<HTMLElement>('.tm-dashboard-editor__placeholder')!.style.getPropertyValue('--tm-col')).toBe('7');
      pointer('pointerup', start.x + 4 - half);
      await tmSettle();
      expect(boxes()).toEqual({ w41: '6,0,6,8', w42: '6,8,6,8' });
    } finally {
      document.documentElement.dir = '';
    }
  });

  it('keeps the problems a Save found on the tiles a later layout change does not move', async () => {
    await edit();
    const credit = await (await canvas()).getTile({ key: 'w42' });
    await credit.pressKey('ArrowDown', { shift: true });
    await tmSettle();
    await refuse({ path: 'entities[0].widgets[0].title1', code: 'MaxLength', message: 'Too long.' });
    const sales = await (await canvas()).getTile({ key: 'w41' });
    expect(await sales.getProblem()).toBe('Too long.');

    // Credit exposure grows again; Sales by center does not move, and keeps its problem.
    await credit.pressKey('ArrowDown', { shift: true });
    await tmSettle();
    expect(boxes()).toEqual({ w41: '0,0,6,8', w42: '6,0,6,10' });
    expect(await sales.getProblem()).toBe('Too long.');
  });

  it("reads the reports of a copy's tiles, so Save as keeps their titles, parameter rows and bound-parameter warning", async () => {
    galleryReport();
    await rig.router.navigateByUrl('/17/dashboards/new?clone=3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-editor .tm-dashboard-editor__grip').length === 2, "the copy's tiles show");
    await tmSettleUntil(() => calls('reports/get').length === 2, "the copy's reports are read");
    await tmSettle();

    expect(calls('reports/get').map((call) => call.body)).toEqual([{ id: 9 }, { id: 10 }]);
    expect(await (await canvas()).getTitles()).toEqual(['Sales by center', 'Credit exposure']);
    const key = await (await (await canvas()).getTiles())[0]!.getKey();
    const dialog = await editWidget(key);
    expect(await dialog.getParameters()).toEqual(['Customer']);
    await dialog.done();
    await tmSettle();

    const settings = await openSettings();
    await settings.removeParameter('Customer');
    expect(await settings.getBoundWarning()).toBe('Customer feeds Sales by center. Removing it lets them take their report defaults.');
    await settings.done();
  });

  it("reads the report of a restored draft's new tile, so it keeps its title and parameter rows", async () => {
    const { TmDrafts } = await import('@tellma/core/drafts');
    galleryReport([{ key: 'Region', type: 'String' }]);
    await edit();
    await addFromGallery('Open orders');
    const key = record().source.draftKey()!;
    await tmSettleUntil(() => JSON.stringify(TestBed.inject(TmDrafts).load(key) ?? null).includes('"reportId":12'), 'the draft is written');
    const draft = TestBed.inject(TmDrafts).load(key) as TmJson;

    // A reload: a new app over the tab's session storage, which keeps the draft.
    await tmSettle();
    TestBed.resetTestingModule();
    await start();
    galleryReport([{ key: 'Region', type: 'String' }]);
    TestBed.inject(TmDrafts).save(key, draft);
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-editor .tm-dashboard-editor__grip').length === 3, 'the draft resumes');
    await tmSettleUntil(() => calls('reports/get').length === 1, "the new tile's report is read");
    await tmSettle();

    expect(calls('reports/get')[0]!.body).toEqual({ id: 12 });
    expect(await (await canvas()).getTitles()).toEqual(['Sales by center', 'Credit exposure', 'Open orders']);
    const dialog = await editWidget(await (await (await canvas()).getTiles())[2]!.getKey());
    expect(await dialog.getParameters()).toEqual(['Region']);
    await dialog.done();
  });

  it("reads a copy's report again when its dialog opens after a read that failed", async () => {
    galleryReport([], [9]);
    await rig.router.navigateByUrl('/17/dashboards/new?clone=3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-editor .tm-dashboard-editor__grip').length === 2, "the copy's tiles show");
    await tmSettleUntil(() => calls('reports/get').length === 2, "the copy's reports are read");
    await tmSettle();
    // The failed read leaves the tile its type's title.
    expect(await (await canvas()).getTitles()).toEqual(['Report', 'Credit exposure']);

    const dialog = await editWidget(await (await (await canvas()).getTiles())[0]!.getKey());
    expect(calls('reports/get').map((call) => call.body)).toEqual([{ id: 9 }, { id: 10 }, { id: 9 }]);
    expect(await dialog.getParameters()).toEqual(['Customer']);
    await dialog.done();
    await tmSettle();
    expect(await (await canvas()).getTitles()).toEqual(['Sales by center', 'Credit exposure']);
  });

  it('opens no dialog over the page the user went to while its code or its reports loaded', async () => {
    galleryReport();
    await edit();
    const open = vi.spyOn(TestBed.inject(TmModal), 'open');
    void editor().addWidget();
    void editor().editWidget('w41');
    void editor().openSettings();
    rig.router.fixture.destroy();
    await Promise.all([import('./tm-dashboard-gallery'), import('./tm-widget-dialog'), import('./tm-dashboard-settings')]);
    await tmSettle();
    expect(open).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    // --- A dialog whose code has landed and whose reports are still read ---
    await start();
    galleryReport();
    const release: (() => void)[] = [];
    rig.api.respond('reports/get', () => new Promise((resolve) => release.push(() => resolve({ entities: [] }))));
    await rig.router.navigateByUrl('/17/dashboards/new?clone=3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-editor .tm-dashboard-editor__grip').length === 2 && release.length === 2, "the copy's reports are being read");
    const later = vi.spyOn(TestBed.inject(TmModal), 'open');
    void editor().openSettings();
    await tmSettle();
    expect(later).not.toHaveBeenCalled();
    rig.router.fixture.destroy();
    release.forEach((answer) => answer());
    await tmSettle();
    expect(later).not.toHaveBeenCalled();
  });

  it('lists the tiles in the page context while editing, and holds their results when the page is left from edit mode', async () => {
    await edit();
    expect(TestBed.inject(TmPageContextHarness).top()!.state).toMatchObject({
      mode: 'edit',
      widgets: [
        { key: 'w41', type: 'core.report', title: 'Sales by center' },
        { key: 'w42', type: 'core.report', title: 'Credit exposure' },
      ],
    });

    await rig.router.navigateByUrl('/17');
    await tmSettle();
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => document.querySelectorAll('tm-dashboard-grid tm-dashboard-tile').length === 2, 'the tiles return');
    await tmSettle();
    expect(calls('reports/run')).toHaveLength(2);
    expect(document.querySelector('tm-dashboard-grid [data-tile="w41"]')?.textContent).toContain('Acme');
  });

  it('says in the page context that an edited dashboard holds unsaved changes, so a reload waits for its Save', async () => {
    await edit();
    expect(TestBed.inject(TmPageContextHarness).top()!.state).toMatchObject({ mode: 'edit', dirty: false });

    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('Delete');
    await tmSettle();
    expect(TestBed.inject(TmPageContextHarness).top()!.state).toMatchObject({ mode: 'edit', dirty: true });
  });

  it('unbinds the tiles that name a removed parameter, and refuses the removal when a required parameter would have no source', async () => {
    // Sales by center binds its Client to the dashboard's Customer by name; Client is optional.
    rig.api.respond('dashboards/get', () => readBound([CUSTOMER], [{ key: 'Client', type: 'Numeric' }], { Client: { parameter: 'Customer' } }));
    await edit();
    let settings = await openSettings();
    await settings.removeParameter('Customer');
    expect(await settings.getBoundWarning()).toBe('Customer feeds Sales by center. Removing it lets them take their report defaults.');
    await settings.removeAnyway();
    await tmSettle();
    expect(await settings.getParameters()).toEqual([]);
    expect(rows()[0]!['settingsJson']).toBeNull();
    await settings.done();
    await tmSettle();

    // Client required, with no default: the removal is refused, naming the tile.
    await tmSettle();
    TestBed.resetTestingModule();
    await start();
    rig.api.respond('dashboards/get', () =>
      readBound([{ ...CUSTOMER, required: true }], [{ key: 'Client', type: 'Numeric', required: true }], { Client: { parameter: 'Customer' } }),
    );
    // Sales by center waits for a Customer.
    await edit(1);
    settings = await openSettings();
    await settings.removeParameter('Customer');
    expect(await settings.getBoundWarning()).toBe(
      'Customer feeds Sales by center, whose required parameters have no default. Give them another source before removing it.',
    );
    expect(await settings.canRemoveAnyway()).toBe(false);
    expect(await settings.getParameters()).toEqual(['Customer']);
    await settings.done();
  });

  it("carries a parameter's bindings to its new key, explicit and by the same key, and names the tiles a key can't carry them to", async () => {
    // Sales by center takes Customer by name for Client and by the same key for Customer.
    rig.api.respond('dashboards/get', () =>
      readBound(
        [CUSTOMER, { key: 'Segment', type: 'String' }],
        [{ key: 'Client', type: 'Numeric' }, CUSTOMER, { key: 'Region', type: 'String' }],
        { Client: { parameter: 'Customer' } },
      ),
    );
    await edit();
    const settings = await openSettings();
    const bindings = (): unknown => JSON.parse(String(rows()[0]!['settingsJson'] ?? 'null'));
    const notice = (): string | null => document.querySelector('.tm-dashboard-settings__notice')?.textContent?.trim() ?? null;

    await settings.setKey('Customer', 'Buyer');
    await tmSettle();
    expect(bindings()).toEqual({ bindings: { Client: { parameter: 'Buyer' }, Customer: { parameter: 'Buyer' } } });
    expect(rows()[1]!['settingsJson']).toBeNull();
    expect(notice()).toBeNull();

    // Another parameter's key leaves the bindings on the one the edit began from, naming the tiles.
    await settings.setKey('Buyer', 'Segment');
    await tmSettle();
    expect(bindings()).toEqual({ bindings: { Client: { parameter: 'Customer' } } });
    expect(notice()).toBe("Sales by center can't follow a key that is empty or another parameter's, and still take Customer.");

    // A key of its own carries them on. The edited parameter is the first one keyed Segment.
    await settings.setKey('Segment', 'Region');
    await tmSettle();
    expect(bindings()).toEqual({ bindings: { Client: { parameter: 'Region' }, Customer: { parameter: 'Region' } } });
    expect(notice()).toBeNull();

    // Its first key again: the same-key binding goes back to taking it by its own key.
    await settings.setKey('Region', 'Customer');
    await tmSettle();
    expect(bindings()).toEqual({ bindings: { Client: { parameter: 'Customer' } } });
    expect(notice()).toBeNull();
    await settings.done();
  });

  /** The ways out of a dialog other than its Done, by name. */
  const WAYS: readonly (readonly [string, () => void])[] = [
    ['Cancel', () => [...document.querySelectorAll<HTMLButtonElement>('[tmModalFooter] button')].find((button) => button.textContent.trim() === 'Cancel')!.click()],
    ['Escape', () => document.querySelector('.tm-modal-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
    ['its close button', () => document.querySelector<HTMLElement>('.tm-modal__close')!.click()],
    ['the backdrop', () => document.querySelector<HTMLElement>('.tm-modal-backdrop')!.click()],
    // As the browser's Back closes every dialog.
    ['a navigation', () => TestBed.inject(Dialog).closeAll()],
  ];

  /**
   * Leaves the open dialog.
   *
   * @param leave - The way out.
   */
  async function dismiss(leave: () => void): Promise<void> {
    leave();
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog, tm-dashboard-settings') === null, 'the dialog closes');
    await tmSettle();
  }

  /**
   * Types a value into a dialog's text control.
   *
   * @param field - The member the control edits.
   * @param value - The value.
   */
  async function type(field: string, value: string): Promise<void> {
    const control = document.querySelector<HTMLInputElement>(`tm-widget-dialog [data-field="${field}"] input, tm-dashboard-settings [data-field="${field}"] input`)!;
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    await tmSettle();
  }

  it.each(WAYS)('puts a widget back as it was when %s leaves its dialog, and keeps what the edit did before', async (_, leave) => {
    await edit();
    // Nothing edited before: the dashboard has no unsaved changes again.
    await editWidget('w41');
    await type('title1', 'Draft title');
    expect([rows()[0]!['title1'], details().dirty()]).toEqual(['Draft title', true]);
    await dismiss(leave);
    expect([rows()[0]!['title1'], details().dirty()]).toEqual([null, false]);

    // A tile resized, and a widget's edits kept with Done, before the dialog opens again.
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    let dialog = await editWidget('w42');
    await type('title1', 'Kept');
    await dialog.done();
    await tmSettle();
    const before = JSON.stringify(details().model());
    const reported = telemetry('tm.dashboard.edited');

    dialog = await editWidget('w41');
    await type('title1', 'Draft title');
    await dialog.setSource('Customer', 'Fixed value');
    widgetDialog().bind('Customer', { value: 7 });
    await tmSettle();
    expect(JSON.parse(String(rows()[0]!['settingsJson']))).toEqual({ bindings: { Customer: { value: 7 } } });
    await dismiss(leave);
    expect(JSON.stringify(details().model())).toBe(before);
    expect([rows()[1]!['title1'], rows()[1]!['h'], details().dirty()]).toEqual(['Kept', 9, true]);
    // An edit put back is no edit made.
    expect(telemetry('tm.dashboard.edited')).toEqual(reported);
  });

  it.each(WAYS)("puts the settings, the parameters and the tiles' bindings back when %s leaves the settings dialog", async (_, leave) => {
    rig.api.respond('dashboards/get', () =>
      readBound([CUSTOMER, { key: 'Segment', type: 'String' }], [{ key: 'Client', type: 'Numeric' }, { key: 'Region', type: 'String' }], {
        Client: { parameter: 'Customer' },
        Region: { parameter: 'Segment' },
      }),
    );
    await edit();
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    await tmSettle();
    const before = JSON.stringify(details().model());

    const settings = await openSettings();
    await type('title1', 'Another title');
    await settings.setKey('Customer', 'Buyer');
    await settings.removeParameter('Segment');
    await settings.removeAnyway();
    await tmSettle();
    // The renamed parameter's binding followed it, and the removed one's went.
    expect(JSON.parse(String(rows()[0]!['settingsJson']))).toEqual({ bindings: { Client: { parameter: 'Buyer' } } });
    await dismiss(leave);
    expect(JSON.stringify(details().model())).toBe(before);
    expect(details().dirty()).toBe(true);
  });

  it("keeps what Done kept until the page's Cancel, which puts back the whole edit", async () => {
    await edit();
    const before = JSON.stringify(details().model());
    const dialog = await editWidget('w41');
    await type('title1', 'Kept');
    await dialog.done();
    await tmSettle();
    const settings = await openSettings();
    await type('title1', 'Another title');
    await settings.done();
    await tmSettle();
    expect([rows()[0]!['title1'], details().model()['title1']]).toEqual(['Kept', 'Another title']);
    expect(telemetry('tm.dashboard.edited')).toEqual([{ op: 'configure', via: 'menu' }]);

    const context = details();
    const cancelled = invoke('details.cancel');
    const discard = (): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>('.tm-modal-panel button')].find((button) => /discard/i.test(button.textContent));
    await tmSettleUntil(() => discard() !== undefined, 'the page asks');
    discard()!.click();
    await cancelled;
    await tmSettleUntil(() => document.querySelector('tm-dashboard-grid') !== null, 'the grid shows again');
    expect(JSON.stringify(context.model())).toBe(before);
  });

  it('keeps a tile the gallery just added when the dialog it opened is cancelled', async () => {
    galleryReport([{ key: 'Center', type: 'Numeric', required: true }]);
    await edit();
    await addFromGallery('Open orders');
    await tmSettleUntil(() => document.querySelector('tm-widget-dialog') !== null, "the widget's dialog opens");
    await tmSettle();
    await type('title1', 'Draft title');
    await dismiss(WAYS[0]![1]);
    expect(rows().map((row) => [row['reportId'], row['title1']])).toEqual([
      [9, null],
      [10, null],
      [12, null],
    ]);
  });

  it("drops a settings editor's write that comes after its dialog was cancelled, and takes one while it is open", async () => {
    await tmSettle();
    TestBed.resetTestingModule();
    await start(undefined, undefined, undefined, [NOTES]);
    rig.api.respond('dashboards/get', () => {
      const result = read() as unknown as { entities: { widgets: TmJsonObject[] }[]; extras: { view: { widgets: TmJsonObject[] } } };
      result.entities[0]!.widgets[0] = { ...widget(41, 9, 0, 0, JSON.stringify({ text: 'stored' })), type: 'acme.note', reportId: null };
      result.extras.view.widgets[0] = { widgetId: 41, missingAccess: null };
      return result as unknown as TmJsonObject;
    });
    await edit(1);
    await editWidget('w41');
    await tmSettleUntil(() => document.querySelector('tm-test-note-settings') !== null, 'the settings editor loads');
    changeNote({ text: 'typed' });
    await tmSettle();
    expect(rows()[0]!['settingsJson']).toBe('{"text":"typed"}');

    await dismiss(WAYS[0]![1]);
    expect(rows()[0]!['settingsJson']).toBe('{"text":"stored"}');
    // Such as a debounced editor's last write.
    changeNote({ text: 'late' });
    await tmSettle();
    expect([rows()[0]!['settingsJson'], details().dirty()]).toEqual(['{"text":"stored"}', false]);
  });

  it("prefills a new parameter's type and entity from the first report parameter its key feeds", async () => {
    rig.api.respond('dashboards/get', () => readBound([CUSTOMER], [CUSTOMER, { key: 'Center', type: 'Numeric', entity: 'test.Center', required: false }]));
    await edit();
    const settings = await openSettings();
    await settings.addParameter();
    await tmSettle();
    const added = (await settings.getParameters())[1]!;
    expect(await settings.getType(added)).toBe('Text');

    await settings.setKey(added, 'Center');
    await tmSettle();
    expect(await settings.getType('Center')).toBe('Number');
    expect(JSON.parse(String(details().model()['parametersJson']))).toEqual([CUSTOMER, { key: 'Center', type: 'Numeric', entity: 'test.Center' }]);
    await settings.done();
  });

  it("offers decimals and grouping only on a number's displays, and keeps decimals within the server's bounds", async () => {
    const declared: readonly TmJsonObject[] = [
      { key: 'Amount', type: 'Numeric', display: 'number' },
      { key: 'Count', type: 'Numeric', display: 'integer' },
      { key: 'Share', type: 'Numeric', display: 'percent' },
      { key: 'Month', type: 'Numeric', display: 'monthName' },
      { key: 'Note', type: 'String' },
      { key: 'Flag', type: 'Bool' },
      { key: 'AsOf', type: 'Date' },
    ];
    rig.api.respond('dashboards/get', () => readBound(declared, [CUSTOMER]));
    await edit();
    const settings = await openSettings();
    await tmSettle();
    const offered = (key: string): string[] =>
      [...document.querySelectorAll(`tm-dashboard-settings [data-parameter="${key}"] [data-format]`)].map((field) => field.getAttribute('data-format')!);

    expect(Object.fromEntries(declared.map(({ key }) => [String(key), offered(String(key))]))).toEqual({
      Amount: ['decimals', 'grouping'],
      Count: ['grouping'],
      Share: ['decimals', 'grouping'],
      Month: [],
      Note: [],
      Flag: [],
      AsOf: [],
    });

    // Typed past the most the server takes, the decimals are written as that most.
    const input = document.querySelector<HTMLInputElement>('tm-dashboard-settings [data-parameter="Amount"] [data-format="decimals"] input')!;
    input.focus();
    input.value = '9';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await tmSettle();
    const amount = (JSON.parse(String(details().model()['parametersJson'])) as TmJsonObject[])[0]!;
    expect(amount['format']).toEqual({ decimals: 6 });
    await settings.done();
  });

  it("shows a Save's error on a parameter on that parameter, and focuses its key", async () => {
    rig.api.respond('dashboards/get', () => readBound([CUSTOMER, { key: 'Region', type: 'String' }, { key: 'Segment', type: 'String' }], [CUSTOMER]));
    await edit();
    // An edit, so the Save has something to send.
    await (await (await canvas()).getTile({ key: 'w42' })).pressKey('ArrowDown', { shift: true });
    await tmSettle();
    const summaryHarness = await refuse(
      {
        path: 'entities[0].parametersJson',
        code: 'Dashboard.ParameterKeyDuplicate',
        message: 'The key of parameter 2 is already used by another parameter.',
        arguments: { index: 1, position: 2 },
      },
      { path: 'entities[0].parametersJson', code: 'Dashboard.TooManyParameters', message: 'Too many parameters.', arguments: { max: 20 } },
    );

    await (await summaryHarness.getItems())[0]!.activate();
    await tmSettleUntil(() => document.querySelector('tm-dashboard-settings') !== null, 'the settings open');
    await tmSettleUntil(() => document.activeElement?.closest('[data-parameter]') != null, "a parameter's key takes focus");
    const texts = (selector: string): string[] => [...document.querySelectorAll(selector)].map((element) => element.textContent?.trim() ?? '');

    expect(texts('tm-dashboard-settings [data-parameter="Region"] .tm-dashboard-settings__error')).toEqual(['The key of parameter 2 is already used by another parameter.']);
    expect(texts('tm-dashboard-settings [data-parameter="Customer"] .tm-dashboard-settings__error')).toEqual([]);
    expect(texts('tm-dashboard-settings [data-parameter="Segment"] .tm-dashboard-settings__error')).toEqual([]);
    // The one that names no parameter stays above the list.
    expect(texts('tm-dashboard-settings .tm-dashboard-settings__parameters > .tm-dashboard-settings__error')).toEqual(['Too many parameters.']);
    expect(document.activeElement?.closest('[data-parameter]')?.getAttribute('data-parameter')).toBe('Region');
    expect(document.activeElement?.classList.contains('tm-dashboard-settings__key')).toBe(true);
    await (await documentLoader().getHarness(TmDashboardSettingsHarness)).done();
  });

  it('hands a new tile its result after a Save stores it, so the grid does not run it again', async () => {
    galleryReport();
    await edit();
    await addFromGallery('Open orders');
    const runs = (): number => calls('reports/run').filter((call) => (call.body as { readonly id: number }).id === 12).length;
    await tmSettleUntil(() => runs() === 1 && document.querySelector('tm-dashboard-editor tm-report-host tm-skeleton') === null, 'the new tile runs');
    await tmSettle();

    // The Save stores the new row as widget 43, in the same place.
    const added = rows()[2]!;
    rig.api.respond('dashboards/save', () => {
      const saved = read() as unknown as { entities: TmJsonObject[]; extras: { view: { widgets: TmJsonObject[] } } };
      saved.entities[0] = { ...saved.entities[0]!, widgets: [widget(41, 9, 0, 0), widget(42, 10, 6, 0), { ...widget(43, 12, 0, 0), x: added['x']!, y: added['y']!, w: added['w']!, h: added['h']! }] };
      saved.extras.view.widgets.push({ widgetId: 43, missingAccess: null, report: summary(12, 'Open orders') });
      return saved;
    });
    await invoke('details.save');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-grid [data-tile="w43"]') !== null, 'the grid shows the saved tile');
    await tmSettle();

    expect(runs()).toBe(1);
    expect(document.querySelector('tm-dashboard-grid [data-tile="w43"]')?.textContent).toContain('Acme');
  });

  it("loads the editor on Edit after a hover's load failed", async () => {
    await rig.router.navigateByUrl('/17/dashboards/3');
    await tmSettleUntil(() => calls('reports/run').length >= 2, 'the tiles run');
    await tmSettle();
    const page = rig.router.fixture.debugElement.query(By.directive(TmDashboardPage)).componentInstance as TmDashboardPage;
    const load = page.ɵloadEditor;
    page.ɵloadEditor = vi.fn(() => Promise.reject(new Error('offline')));

    // The pointer reaches Edit: the load fails, and is forgotten.
    document.querySelector('[data-tm-action="details.edit"], .tm-page-action-bar__more')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await tmSettle();
    expect(page.ɵloadEditor).toHaveBeenCalledTimes(1);

    page.ɵloadEditor = load;
    await invoke('details.edit');
    await tmSettleUntil(() => document.querySelector('tm-dashboard-editor .tm-dashboard-editor__grip') !== null, 'the editor shows');
  });
});
