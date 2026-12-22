// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, input, model, viewChild } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { TmUrls, type TmReportChartType, type TmReportResult } from '@tellma/core';
import { tmReportResultFixture } from '@tellma/core-testing';
import { TmChart, ɵTM_CHART_ENGINE } from '@tellma/core-ui/chart';
import { TmChartHarness } from '@tellma/core-ui-testing';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// The Chart renderer over a held result: the dimensions' members in the
// order they first appear and labelled as the table labels them, the
// measure formatted as its column, a table row's and the card's
// drill-through, the table's grid id, a type the facade does not draw shown
// as the table with the host told, and the engine's load started by the
// host and timed once per app from the scripts it fetched.

/** A host showing a held chart, with its table view bound. */
@Component({
  selector: 'tm-report-chart-test',
  imports: [TmReportHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: ':host { display: flex; flex-direction: column; block-size: 600px; inline-size: 900px; }',
  template: `<tm-report-host [report]="{ id: 42 }" [declarations]="[]" [held]="result()" [(asTable)]="asTable" />`,
})
class TmReportChartTest {
  /** The result. */
  readonly result = input.required<TmReportResult>();

  /** The host. */
  readonly host = viewChild.required(TmReportHost);

  /** Whether the chart shows as its table. */
  readonly asTable = model(true);
}

/**
 * Customers' credit by currency and region, as a chart of the given type.
 *
 * @param type - The chart's type.
 * @returns The result.
 */
function credit(type: TmReportChartType): TmReportResult {
  return tmReportResultFixture('Chart', {
    root: 'acme.Customer',
    title: 'Credit',
    columns: [
      { kind: 'Navigation', path: 'Currency', entity: 'acme.Currency', label1: 'Currency' },
      { path: 'Region', label1: 'Region' },
      { role: 'Measure', type: 'Numeric', label1: 'Credit', scale: 2 },
    ],
    rows: [
      [3, 'USD', 'East', '1200.5'],
      [null, null, 'West', '4'],
      [3, 'USD', 'West', '-2'],
    ],
    chart: { type },
    drill: { segment: 'customers', terms: [null, null, 'CreditLimit > 0'], columns: [], leavesOnly: false },
  });
}

/** A card: one measure, no dimension. */
const CARD: TmReportResult = tmReportResultFixture('Chart', {
  root: 'acme.Customer',
  columns: [{ role: 'Measure', type: 'Numeric', label1: 'Credit', scale: 0 }],
  rows: [['1204']],
  chart: { type: 'card' },
  drill: { segment: 'customers', terms: ['CreditLimit > 0'], columns: [], leavesOnly: false },
});

/** A rendered chart. */
interface TmRendered {
  /** The chart's harness. */
  readonly chart: TmChartHarness;
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The test host. */
  readonly test: TmReportChartTest;
  /** The chart component. */
  readonly component: () => TmChart;
}

/**
 * Renders a chart in the rig, as its table unless asked otherwise, over an
 * engine loader that resolves at once, and waits for its renderer.
 *
 * @param result - The result.
 * @param options - The engine's loader, and whether the chart shows as its table.
 * @returns The chart's harness and the rig.
 */
async function render(result: TmReportResult, options: { loader?: () => Promise<never>; asTable?: boolean } = {}): Promise<TmRendered> {
  const loader = options.loader ?? (() => Promise.resolve(vi.fn() as never));
  const rig = await tmEntityRig({ access: { isSystem: true }, providers: [{ provide: ɵTM_CHART_ENGINE, useValue: loader }] });
  const fixture = TestBed.createComponent(TmReportChartTest);
  fixture.componentRef.setInput('result', result);
  fixture.componentInstance.asTable.set(options.asTable ?? true);
  await tmSettleUntil(() => (fixture.nativeElement as HTMLElement).querySelector('tm-chart') !== null, 'the chart renders');
  return {
    chart: await TestbedHarnessEnvironment.loader(fixture).getHarness(TmChartHarness),
    rig,
    test: fixture.componentInstance,
    component: () => fixture.debugElement.query(By.directive(TmChart)).componentInstance as TmChart,
  };
}

describe('the chart renderer', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('lays out each member once, in the order it first appears, labelled as the table labels it, the measure as its column formats it', async () => {
    const { chart } = await render(credit('column'));
    expect(await chart.getView()).toBe('table');
    const grid = (await chart.getTable())!;
    expect(await grid.getHeaderTexts()).toEqual(['Currency', 'Region', 'Credit']);
    const cells = [];
    for (let row = 0; row < 3; row++) {
      cells.push([await grid.getCellText(row, 0), await grid.getCellText(row, 1), await grid.getCellText(row, 2)]);
    }
    expect(cells).toEqual([
      ['USD', 'East', '1,200.50'],
      ['(None)', 'West', '4.00'],
      ['USD', 'West', '-2.00'],
    ]);
  });

  it("drills a table row through its members and the measure's condition", async () => {
    const { chart, rig } = await render(credit('bar'));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const grid = (await chart.getTable())!;
    await grid.activateRow(2);
    await grid.activateRow(1);
    await tmSettle();
    const urls = TestBed.inject(TmUrls);
    expect(navigate.mock.calls.map(([url]) => url)).toEqual([
      urls.list('customers', { filter: "CurrencyId = 3 and Region = 'West' and (CreditLimit > 0)" }),
      urls.list('customers', { filter: "CurrencyId = null and Region = 'West' and (CreditLimit > 0)" }),
    ]);
    expect(rig.telemetry.recent().filter((item) => item.name === 'tm.report.drill').map((item) => item.props)).toEqual([
      { from: 'chart', newTab: false, outcome: 'ok' },
      { from: 'chart', newTab: false, outcome: 'ok' },
    ]);
  });

  it("drills the card through the measure's condition alone", async () => {
    const { chart } = await render(CARD, { asTable: false });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    expect(await chart.getCardValue()).toBe('1,204');
    await chart.activateCard();
    await tmSettle();
    expect(navigate.mock.calls.map(([url]) => url)).toEqual([TestBed.inject(TmUrls).list('customers', { filter: '(CreditLimit > 0)' })]);
  });

  it("hands the table view the host's grid id, and shows a type it does not draw as the table, telling the host", async () => {
    // An engine that never arrives: the plot waits for it.
    const { chart, test, component } = await render(credit('column'), { asTable: false, loader: () => new Promise<never>(() => undefined) });
    expect(component().gridId()).toBe('report.42.table');
    expect(await chart.getView()).toBe('plot');
    expect(test.host().ɵchartFallback()).toBe(false);
    TestBed.resetTestingModule();

    // A coded report may name a type the facade does not draw.
    const unknown = await render(credit('gauge' as TmReportChartType), { asTable: false });
    await tmSettle();
    expect(await unknown.chart.getView()).toBe('table');
    expect(unknown.test.host().ɵchartFallback()).toBe(true);
  });

  describe("the engine's load", () => {
    /** The resource entries the stand-in observer hands over, and the observers made. */
    let entries: Partial<PerformanceResourceTiming>[] = [];

    beforeEach(() => {
      entries = [];
      // A stand-in observer: what the load fetched is what the test says, as takeRecords hands it over.
      vi.stubGlobal(
        'PerformanceObserver',
        class {
          /** Ignores the type observed. */
          observe(): void {}
          /** Ends nothing. */
          disconnect(): void {}
          /**
           * The entries the test set.
           *
           * @returns They.
           */
          takeRecords(): Partial<PerformanceResourceTiming>[] {
            return entries;
          }
        },
      );
    });

    afterEach(() => vi.unstubAllGlobals());

    /**
     * Renders a chart over a loader whose load fetched the given scripts,
     * and reads the timings recorded.
     *
     * @param fetched - The resource entries of the load.
     * @returns The timings' `cached` members.
     */
    async function timed(fetched: Partial<PerformanceResourceTiming>[]): Promise<unknown[]> {
      const loader = vi.fn(() => {
        entries = fetched;
        return Promise.resolve(vi.fn() as never);
      });
      const { rig } = await render(credit('line'), { loader });
      await tmSettle();
      await tmSettle();
      expect(loader).toHaveBeenCalledTimes(1);
      return rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.report.engine-loaded')
        .map((item) => ({ kind: item.kind, cached: item.props['cached'], timed: typeof item.props['ms'] }));
    }

    it('starts as the host learns its report is a chart, and times a load from the cache or the network once', async () => {
      const cached = await timed([
        { name: 'https://app.example/chunk-A.js', transferSize: 0, responseStart: 5 },
        { name: 'https://app.example/api/x', transferSize: 900, responseStart: 5 },
      ]);
      expect(cached).toEqual([{ kind: 'timing', cached: true, timed: 'number' }]);
      TestBed.resetTestingModule();
      expect(await timed([{ name: 'https://app.example/chunk-A.js', transferSize: 30_000, responseStart: 5 }])).toEqual([{ kind: 'timing', cached: false, timed: 'number' }]);
    });

    it('records nothing for a load that fetched no script, or a script whose timings are hidden', async () => {
      expect(await timed([])).toEqual([]);
      TestBed.resetTestingModule();
      // A cross-origin script without Timing-Allow-Origin reports no transfer and no response time.
      expect(await timed([{ name: 'https://cdn.example/chunk-A.js', transferSize: 0, responseStart: 0 }])).toEqual([]);
    });
  });
});
