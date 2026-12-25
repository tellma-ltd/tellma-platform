// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, signal, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TmEntities, TmUrls, tmFeature, tmWidget, type TmDashboardView, type TmDashboardWidgetModel, type TmJsonObject } from '@tellma/core';
import { TmAttention } from '@tellma/core/attention';

import { tmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle } from '../../src/routes/tm-app.testing.util';
import { TmDashboardGrid } from './tm-dashboard-grid';
import { tmDashboardModel } from './tm-dashboard-model';
import type { TmTileModel } from './tm-dashboard-tile';
import { tmTileList } from './tm-list-tiles';
import { ɵtmTileResolver } from './tm-tile-resolver';

// The grid and the editor resolve their tiles through one resolution.
// Shared cases, against the same declarations, permissions and `view`
// extra, give the same tiles through both, whether a denied tile shows or
// leaves: stored and coded reports, readable and denied, an unknown coded
// report, a type whose permission the user lacks, an unknown type,
// unreadable settings, a list type and an interval of the widget's own.
// The editor alone shows a list type's description.

/** A body that renders nothing. */
@Component({ selector: 'tm-quiet-body', changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class TmQuietBody {}

/** The grid over the shared widgets, in a host whose inputs the spec sets. */
@Component({
  imports: [TmDashboardGrid],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-dashboard-grid [widgets]="widgets()" label="Cases" [denied]="denied()" [view]="view" />`,
})
class TmResolverHost {
  /** The widgets. */
  readonly widgets = signal<readonly TmDashboardWidgetModel[]>([]);
  /** Whether a denied tile shows. */
  readonly denied = signal<'show' | 'hide'>('show');
  /** The `view` extra. */
  readonly view = VIEW;
}

/**
 * A widget's row, as `dashboards/get` returns it.
 *
 * @param id - Its id.
 * @param patch - Its members beside the defaults.
 * @returns The row.
 */
function row(id: number, patch: TmJsonObject): TmJsonObject {
  return { id, type: 'core.report', reportId: null, reportKey: null, title1: null, description1: null, x: 0, y: id, w: 6, h: 4, refreshMinutes: null, settingsJson: null, ...patch };
}

/**
 * The quiet body's load.
 *
 * @returns The body.
 */
function quiet(): Promise<Type<unknown>> {
  return Promise.resolve(TmQuietBody);
}

/** The `view` extra: a readable stored report, and one whose data the user may not read. */
const VIEW: TmDashboardView = {
  widgets: [
    { widgetId: 1, missingAccess: null, report: { id: 9, title1: 'Sales by center', kind: 'Summary', root: 'acme.Customer', parameters: [], isActive: true, readable: true } as never },
    { widgetId: 2, missingAccess: { resource: 'acme.Customer', action: 'Update' }, report: { id: 10, title1: 'Margins', kind: 'Summary', root: 'acme.Customer', parameters: [], isActive: true, readable: false } as never },
  ],
};

/** The shared cases, one widget each. */
const ROWS: readonly TmJsonObject[] = [
  // A stored report, and one with missing access.
  row(1, { reportId: 9 }),
  row(2, { reportId: 10 }),
  // A coded report the user may run, and one whose securable the user lacks.
  row(3, { reportKey: 'acme-credit-exposure' }),
  row(4, { reportKey: 'acme-margins' }),
  // A coded report no app declares.
  row(5, { reportKey: 'acme-missing' }),
  // A type whose permission the user lacks, and one no declaration knows.
  row(6, { type: 'acme.approvals' }),
  row(7, { type: 'acme.unknown' }),
  // A type whose settings do not parse.
  row(8, { type: 'acme.cash', settingsJson: '{not json' }),
  // A list type with a description, and a titled type with its own interval.
  row(9, { type: 'core.recents', description1: 'What I opened' }),
  row(10, { type: 'acme.cash', title1: 'Cash', refreshMinutes: 5 }),
];

/** What a case's tile shows, as the spec compares it. */
interface TmTileShape {
  /** Its title. */
  readonly title: string;
  /** Its description. */
  readonly description: string | null;
  /** Whether its body is available. */
  readonly available: boolean;
  /** The permission it lacks. */
  readonly denied: readonly [string, string] | null;
  /** Whether it is a built-in list. */
  readonly list: boolean;
  /** Its report, and whether the user may open it. */
  readonly report: { readonly ref: unknown; readonly openable: boolean } | null;
  /** Its interval. */
  readonly refreshMinutes: number | null;
}

/**
 * A tile as the spec compares it.
 *
 * @param tile - The tile.
 * @returns What is compared.
 */
function shape(tile: TmTileModel): TmTileShape {
  return {
    title: tile.title,
    description: tile.description,
    available: tile.component !== undefined,
    denied: tile.denied,
    list: tile.list !== null,
    report: tile.report === null ? null : { ref: tile.report.ref, openable: tile.report.openable },
    refreshMinutes: tile.refreshMinutes,
  };
}

/**
 * A case's expected tile.
 *
 * @param title - Its title.
 * @param patch - What differs from an available tile with no report.
 * @returns The tile.
 */
function tile(title: string, patch: Partial<TmTileShape> = {}): TmTileShape {
  return { title, description: null, available: true, denied: null, list: false, report: null, refreshMinutes: null, ...patch };
}

/** Each case's tile, by key. */
const EXPECTED: Readonly<Record<string, TmTileShape>> = {
  w1: tile('Sales by center', { report: { ref: { id: 9 }, openable: true } }),
  w2: tile('Margins', { denied: ['acme.Customer', 'Update'], report: { ref: { id: 10 }, openable: false } }),
  w3: tile('Credit by customer', { report: { ref: { key: 'acme-credit-exposure' }, openable: true } }),
  w4: tile('Margins by customer', { denied: ['acme.Customer', 'Update'], report: { ref: { key: 'acme-margins' }, openable: true } }),
  w5: tile('Report', { available: false }),
  w6: tile('Approvals', { denied: ['acme.Approval', 'Read'] }),
  w7: tile('acme.unknown', { available: false }),
  w8: tile('Cash position', { available: false }),
  w9: tile('Recently visited', { list: true }),
  w10: tile('Cash', { refreshMinutes: 5 }),
};

describe('the editor\'s tile resolution', () => {
  beforeEach(async () => {
    const rig = await tmEntityRig({
      access: { isSystem: false, securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] },
      labels: { en: { Acme_Report_CreditExposure: 'Credit by customer', Acme_Report_Margins: 'Margins by customer', Acme_Cash: 'Cash position', Acme_Approvals: 'Approvals' } },
      metadata: {
        widgetTypes: ['core.assignments-to-me', 'core.assignments-by-me', 'core.recents', 'core.report', 'acme.cash', 'acme.approvals'],
        codedReports: [
          { key: 'acme-credit-exposure', feature: 'acme', route: 'acme-reports/credit-exposure', securable: ['acme.Customer', 'Read'], kind: 'Summary', titleKey: 'Acme_Report_CreditExposure', export: 'Platform', parameters: [] },
          { key: 'acme-margins', feature: 'acme', route: 'acme-reports/margins', securable: ['acme.Customer', 'Update'], kind: 'Summary', titleKey: 'Acme_Report_Margins', export: 'Platform', parameters: [] },
        ],
      },
      features: [
        // The core report and recents types keep their declarations with a body that renders nothing: the spec reads the tiles, not their bodies.
        tmFeature({
          key: 'acme-quiet',
          overrides: [
            tmWidget('core.report', { labelKey: 'tm.dashboard.report.title', icon: 'chart-column', component: quiet, defaultSize: { w: 6, h: 9 }, minSize: { w: 3, h: 5 }, status: true }),
            tmWidget('core.recents', { labelKey: 'tm.dashboard.recents.title', icon: 'history', component: quiet, defaultSize: { w: 4, h: 9 }, minSize: { w: 3, h: 5 } }),
          ],
        }),
        tmFeature({
          key: 'acme-widgets',
          widgets: [
            tmWidget('acme.cash', { labelKey: 'Acme_Cash', icon: 'chart-column', component: (): Promise<Type<unknown>> => Promise.resolve(TmQuietBody), defaultSize: { w: 4, h: 4 }, minSize: { w: 2, h: 2 } }),
            tmWidget('acme.approvals', {
              labelKey: 'Acme_Approvals',
              icon: 'list',
              component: (): Promise<Type<unknown>> => Promise.resolve(TmQuietBody),
              defaultSize: { w: 4, h: 4 },
              minSize: { w: 2, h: 2 },
              requires: ['acme.Approval', 'Read'],
            }),
          ],
        }),
      ],
    });
    // The tiles that run hold their runs: the comparison reads the tiles, not their results.
    for (const route of ['reports/run', 'acme-reports/credit-exposure', 'acme-reports/margins']) {
      rig.api.respond(route, () => new Promise(() => undefined));
    }
  });

  afterEach(async () => {
    // The tiles' bodies load before the app goes.
    await tmSettle();
    TestBed.resetTestingModule();
  });

  for (const denied of ['show', 'hide'] as const) {
    it(`resolves each case's tile in the grid, and the editor alike, when a denied tile is to ${denied === 'show' ? 'show' : 'leave'}`, async () => {
      const widgets = tmDashboardModel({ widgets: [...ROWS] }).widgets;
      const fixture = TestBed.createComponent(TmResolverHost);
      fixture.componentInstance.widgets.set(widgets);
      fixture.componentInstance.denied.set(denied);
      await tmSettle();

      // The grid's tiles, by key.
      const grid = fixture.debugElement.query(By.directive(TmDashboardGrid)).componentInstance as TmDashboardGrid;
      const fromGrid = new Map(grid.ɵtileViews().map((view) => [view.tile().key, shape(view.tile())]));
      const expected = new Map(Object.entries(EXPECTED).filter(([, tile]) => denied === 'show' || tile.denied === null));
      expect(fromGrid).toEqual(expected);

      // The editor's, by key, through the same declarations, permissions and view.
      const resolve = TestBed.runInInjectionContext(() => ɵtmTileResolver());
      const [attention, urls, entities] = [TestBed.inject(TmAttention), TestBed.inject(TmUrls), TestBed.inject(TmEntities)];
      const entry = (key: string): (typeof VIEW.widgets)[number] | undefined => VIEW.widgets.find((candidate) => `w${String(candidate.widgetId)}` === key);
      const fromEditor = new Map(
        widgets.flatMap((widget) => {
          const tile = resolve(widget, entry, null, () => tmTileList(widget.type, attention, urls, entities), denied === 'hide');
          return tile === null ? [] : [[widget.key, shape(tile)] as const];
        }),
      );
      expect(fromEditor).toEqual(expected);

      // The bodies land before the app goes.
      fixture.destroy();
      await tmSettle();
    });
  }

  it("shows a list type's description in the editor alone", async () => {
    const widgets = tmDashboardModel({ widgets: [...ROWS] }).widgets;
    const resolve = TestBed.runInInjectionContext(() => ɵtmTileResolver());
    const [attention, urls, entities] = [TestBed.inject(TmAttention), TestBed.inject(TmUrls), TestBed.inject(TmEntities)];
    const recents = widgets.find((widget) => widget.type === 'core.recents')!;
    const list = (): ReturnType<typeof tmTileList> => tmTileList(recents.type, attention, urls, entities);
    await tmSettle();

    expect(resolve(recents, () => undefined, null, list, false)?.description).toBeNull();
    expect(resolve(recents, () => undefined, null, list, false, true)?.description).toBe('What I opened');
  });
});
