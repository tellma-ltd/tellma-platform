// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  Injector,
  input,
  untracked,
  viewChild,
  ViewEncapsulation,
  type InputSignal,
  type Signal,
} from '@angular/core';
import { TmDecimals, TmLocalization, TmTelemetry, type TmJson, type TmReportColumn, type TmReportResult } from '@tellma/core';
import { TmChart, ɵTM_CHART_ENGINE, type TmChartMember, type TmChartPointActivation, type TmChartRow, type TmChartSpec, type TmChartType } from '@tellma/core-ui/chart';

import { injectTmReportHost } from './tm-report-context';
import { ɵtmReportDrill, type ɵTmReportDrillMember } from './tm-report-drill';
import { ɵTmReportFormat, ɵtmReportDefaultDecimals, ɵtmReportDisplayOf } from './tm-report-format';

// The Chart renderer (spec 0034 §7.9): a result's table as a tm-chart spec.
// The type and options come from the result's chart layout, under a
// studio's overlay; the dimensions from the dimension columns, each member
// once, in the order it first appears; the values from the measure, made
// numbers exactly to 15 significant digits for the plot. A point, a table
// row or a card drills through its members and the measure's condition. A
// type the facade does not draw shows as the table. The chunk also starts
// the engine's load as soon as a host knows its report is a chart, so the
// engine arrives beside the data.

/** One dimension's members, with the values each one stands for. */
interface TmChartAxis {
  /** The dimension's column. */
  readonly column: TmReportColumn;
  /** The column's position among the result's columns. */
  readonly index: number;
  /** The members, labelled. */
  readonly members: TmChartMember[];
  /** Each member's row-set cells, parallel to the members. */
  readonly values: (readonly TmJson[])[];
}

/** The spec, and what a drill reads beside it. */
interface TmChartView {
  /** The spec. */
  readonly spec: TmChartSpec;
  /** The dimensions, in order. */
  readonly axes: readonly TmChartAxis[];
  /** The measure's position among the result's columns; -1 for none. */
  readonly measure: number;
}

/**
 * The engine's loads that started, by the app's loader: none before the
 * first, and none after a failed one, which the next chart tries again.
 */
const loads = new WeakMap<object, Promise<void>>();

/**
 * Starts loading the chart engine, once per app, and records how long it
 * took and whether its scripts came from the cache. Internal: the report
 * host calls it as soon as it knows its report is a chart.
 *
 * @param injector - An injector that reaches the app's services.
 */
export function ɵtmReportChartPrefetch(injector: Injector): void {
  const loader = injector.get(ɵTM_CHART_ENGINE);
  if (loads.has(loader)) {
    return;
  }
  // Resolved now: the view that asked may be gone, and its injector destroyed, when the load ends.
  const telemetry = injector.get(TmTelemetry);
  // The scripts fetched while it loads, observed from before the load: an observer is not bound by the
  // resource timing buffer, which an ordinary session fills.
  const scripts: PerformanceResourceTiming[] = [];
  const watch = (entries: PerformanceEntryList): void => {
    for (const entry of entries) {
      if (/\.m?js(?:[?#]|$)/.test(entry.name)) {
        scripts.push(entry as PerformanceResourceTiming);
      }
    }
  };
  const observer = typeof PerformanceObserver === 'function' ? new PerformanceObserver((list) => watch(list.getEntries())) : null;
  observer?.observe({ type: 'resource' });
  const start = performance.now();
  loads.set(
    loader,
    loader().then(
      () => {
        watch(observer?.takeRecords() ?? []);
        observer?.disconnect();
        // Cached only when every script fetched came without a transfer and with its timings visible: a
        // cross-origin script without Timing-Allow-Origin reports no transfer either, and a load that fetched
        // nothing, or could not be watched, tells nothing, so neither is recorded.
        if (scripts.length > 0 && scripts.every((entry) => entry.responseStart > 0)) {
          const cached = scripts.every((entry) => entry.transferSize === 0);
          telemetry.timing('tm.report.engine-loaded', performance.now() - start, { cached });
        }
      },
      () => {
        observer?.disconnect();
        loads.delete(loader);
      },
    ),
  );
}

/**
 * A measure value as a number for the plot: decimal text converts exactly
 * to 15 significant digits.
 *
 * @param value - The value, as the wire sends it.
 * @returns The number; `null` for none.
 */
function toNumber(value: TmJson | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const decimal = typeof value === 'string' ? TmDecimals.parse(value) : null;
  return decimal === null ? null : TmDecimals.toNumber(decimal);
}

/**
 * Renders a chart result on a `tm-chart`. Internal: the report host renders
 * it for a chart.
 */
@Component({
  selector: 'tm-report-chart',
  imports: [TmChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-chart' },
  template: `
    <tm-chart
      class="tm-report-chart__chart"
      [spec]="view().spec"
      [asTable]="host.asTable()"
      (asTableChange)="host.asTable.set($event)"
      [gridId]="gridId()"
      [activatable]="drills()"
      (pointActivate)="activate($event)"
    />
  `,
  styles: `
    .tm-report-chart {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    .tm-report-chart__chart {
      flex: 1 1 auto;
      min-block-size: 0;
    }
  `,
})
export class ɵTmReportChart {
  /** The result: a chart. */
  readonly result: InputSignal<TmReportResult> = input.required<TmReportResult>();

  /** The table view's grid id: the host's grid id and `.table`. */
  readonly gridId: InputSignal<string> = input.required<string>();

  /** The report host. */
  protected readonly host = injectTmReportHost();

  readonly #injector = inject(Injector);
  readonly #format = inject(ɵTmReportFormat);
  readonly #localization = inject(TmLocalization);

  /** The chart on screen; a signal query cannot be an ES private member. */
  private readonly chart = viewChild(TmChart);

  /** Whether points, the card and table rows drill: the result offers drill-through and the host allows it. */
  protected readonly drills: Signal<boolean> = computed(() => this.result().drill !== undefined && this.host.drillable());

  /** The spec, with the members each point's indices name. */
  protected readonly view: Signal<TmChartView> = computed(() => {
    const result = this.result();
    const overlay = this.host.overlay()?.chart;
    const ordinals = result.table?.columnOrdinals ?? [];
    const rows = result.table?.rows.rows ?? [];
    const none = this.#localization.ɵtext('tm.report.none')();
    const label = (column: TmReportColumn): string => this.#format.label(column, result.root) || (column.expression ?? '');

    // --- The dimensions: each member once, in the order it first appears ---
    const axes: TmChartAxis[] = result.columns
      .map((column, index) => ({ column, index }))
      .filter(({ column }) => column.role === 'Dimension')
      .slice(0, 2)
      .map(({ column, index }) => ({ column, index, members: [], values: [] }));
    const seen = axes.map(() => new Map<string, number>());
    const measure = result.columns.findIndex((column) => column.role === 'Measure');
    const valueAt = ordinals[measure]?.[0];
    const points: TmChartRow[] = rows.map((row) => {
      const at = axes.map((axis, dimension): number => {
        const values = (ordinals[axis.index] ?? []).map((ordinal) => row[ordinal] ?? null);
        const key = JSON.stringify(values);
        let member = seen[dimension]!.get(key);
        if (member === undefined) {
          member = axis.members.length;
          seen[dimension]!.set(key, member);
          axis.members.push(this.#member(axis.column, values, none));
          axis.values.push(values);
        }
        return member;
      });
      return [at[0] ?? null, at[1] ?? null, valueAt === undefined ? null : toNumber(row[valueAt])];
    });

    // --- The measure, its format as the table would write it ---
    const column = result.columns[measure];
    const display = column === undefined ? 'number' : ɵtmReportDisplayOf(column);
    const numeric = display === 'integer' || display === 'percent' ? display : 'number';
    const decimals = column?.format?.decimals ?? ɵtmReportDefaultDecimals(numeric, column?.scale);
    const options = overlay?.options ?? result.chart?.options;
    const spec: TmChartSpec = {
      // A coded report may name a type the facade does not draw: the chart shows it as its table.
      type: (overlay?.type ?? result.chart?.type ?? 'column') as TmChartType,
      title: result.title ?? '',
      dimensions: axes.map((axis) => ({ label: label(axis.column), members: axis.members })),
      measure: {
        label: column === undefined ? '' : label(column),
        format: { minDecimals: decimals, maxDecimals: decimals, grouping: column?.format?.grouping ?? true, percent: display === 'percent' },
      },
      rows: points,
      ...(options !== undefined && { options }),
    };
    return { spec, axes, measure };
  });

  /** Keeps the host told whether the chart shows as its table because it cannot plot, which disables "Show as chart". */
  constructor() {
    // After render: the chart's fallback reads its inputs, which its first render sets.
    afterRenderEffect(() => {
      const fallback = this.chart()?.fallback() ?? false;
      untracked(() => this.host.ɵchartFallback.set(fallback));
    });
    inject(DestroyRef).onDestroy(() => this.host.ɵchartFallback.set(false));
  }

  /**
   * Drills a point, a table row or the card: each dimension's member, and
   * the measure's condition.
   *
   * @param activation - The activated point's members.
   */
  protected activate(activation: TmChartPointActivation): void {
    const view = untracked(this.view);
    const members: ɵTmReportDrillMember[] = [];
    view.axes.forEach((axis, dimension) => {
      const member = activation.members[dimension];
      if (member !== null && member !== undefined && axis.values[member] !== undefined) {
        members.push({ column: axis.index, values: axis.values[member]!, text: axis.members[member]!.label });
      }
    });
    ɵtmReportDrill(this.host, this.#injector, {
      from: 'chart',
      members,
      measures: view.measure < 0 ? [] : [view.measure],
      newTab: activation.newTab,
    });
  }

  /**
   * A member: its label, and a navigation's display-name parts, which joined
   * with " - " equal it.
   *
   * @param column - The dimension's column.
   * @param values - The member's row-set cells.
   * @param none - "(None)".
   * @returns The member.
   */
  #member(column: TmReportColumn, values: readonly TmJson[], none: string): TmChartMember {
    const label = this.#format.text(column, values) || none;
    const parts = column.kind === 'Navigation' ? this.#format.parts(column, values) : null;
    return parts === null || parts.prefix === null ? { label } : { label, parts: [parts.prefix, parts.name] };
  }
}
