// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, Injector, input, untracked, ViewEncapsulation, type InputSignal, type Signal } from '@angular/core';
import { Router } from '@angular/router';
import { TmLocalization, TmTelemetry, TmUrls, type TmId, type TmJson, type TmReportColumn, type TmReportResult } from '@tellma/core';
import type { TmRowId } from '@tellma/core-ui/contracts';
import { TmGrid, TmGridColumn, TmGridDisplayDef, TmGridHeaderDef, type TmGridColumnAlign, type TmGridRowActivation } from '@tellma/core-ui/grid';

import { TmReportCell } from './tm-report-cell';
import { injectTmReportHost } from './tm-report-context';
import { ɵTmReportFormat, ɵtmReportDisplayOf, ɵtmReportNumeric } from './tm-report-format';

// The List and Summary renderers (spec 0034 §5): a report table in a
// readonly tm-grid, one grid column per result column, each cell a
// tm-report-cell over the row's cells at the column's ordinals. Widths never
// depend on data. A list row opens its record; a summary's row drills
// through its coordinate, whose code loads as the summary shows. A
// summary's totals row comes last, emphasised, with "Total" in its first key
// column, and is not counted; it drills through its measures alone, unless
// the result drills leaves only. Report tables have no header sorting,
// column editor or column filters.

/** One grid column of the table. */
interface TmTableColumn {
  /** The result column. */
  readonly column: TmReportColumn;
  /** Its position among the result's columns. */
  readonly index: number;
  /** The row-set columns it holds. */
  readonly ordinals: readonly number[];
  /** The header's text. */
  readonly header: string;
  /** Whether the header is the column's expression, shown as code. */
  readonly expression: boolean;
  /** The fixed width, in pixels; `undefined` for a flexible column. */
  readonly width: number | undefined;
  /** The flex weight of a flexible column. */
  readonly flex: number | undefined;
  /** A flexible column's least width. */
  readonly minWidth: number | undefined;
  /** The cells' alignment. */
  readonly align: TmGridColumnAlign;
}

/** A row of the grid: the row-set row, and whether it is the totals row. */
type TmTableRow = readonly TmJson[];

// The widths by what a column holds (spec 0034 §5.1): fixed for numbers,
// dates, yes/no and images, flexible for text and navigations.

/** A number column's width. */
const NUMBER_WIDTH = 120;
/** A date's, a month's, a quarter's, a year's or a time's width. */
const DATE_WIDTH = 110;
/** A yes/no column's width. */
const BOOL_WIDTH = 72;
/** An image column's width. */
const IMAGE_WIDTH = 56;
/** The flex weight of a text or navigation column. */
const TEXT_FLEX = 1.6;
/** The least width of a text or navigation column. */
const TEXT_MIN_WIDTH = 160;

/** The displays that write dates or times. */
const DATE_DISPLAYS = new Set(['date', 'month', 'quarter', 'year', 'datetime', 'instant']);

/**
 * Renders a list or a summary result in a readonly grid. Internal: the
 * report host renders it for a list or a summary.
 */
@Component({
  selector: 'tm-report-table',
  imports: [TmGrid, TmGridColumn, TmGridDisplayDef, TmGridHeaderDef, TmReportCell],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-table' },
  template: `
    <tm-grid
      class="tm-report-table__grid"
      [gridId]="gridId()"
      [data]="rows()"
      [rowId]="rowId"
      [readonly]="true"
      [rowHeaders]="false"
      [rowActivation]="activation()"
      [rowClass]="rowClass"
      (activeRowIdChange)="preload($event)"
      (pointerover)="hover($event)"
      (rowActivate)="activate($event)"
    >
      @for (column of columns(); track column.index) {
        <tm-grid-column
          [key]="'c' + column.index"
          [header]="column.header"
          [readonly]="true"
          [width]="column.width"
          [flex]="column.flex"
          [minWidth]="column.minWidth"
          [align]="column.align"
        >
          <!-- A column named only by its expression is headed by its text, as code. -->
          @if (column.expression) {
            <span *tmGridHeader="let header" class="tm-report-table__expression" [title]="header">
              <span aria-hidden="true">ƒ</span>
              <bdi dir="ltr">{{ header }}</bdi>
            </span>
          }
          <!-- The cell: "Total" in the totals row's first key column, else the value. -->
          <ng-template tmGridDisplay let-row="row">
            @if (row === totals() && column.index === totalColumn()) {
              {{ totalText() }}
            } @else {
              <tm-report-cell [column]="column.column" [row]="cells(row, column)" />
            }
          </ng-template>
        </tm-grid-column>
      }
    </tm-grid>
  `,
  styles: `
    .tm-report-table {
      display: flex;
      flex-direction: column;
      min-block-size: 0;
      block-size: 100%;
    }

    .tm-report-table__grid {
      flex: 1 1 auto;
      min-block-size: 0;
    }

    .tm-report-table__expression {
      display: inline-flex;
      gap: var(--space-1);
      min-inline-size: 0;
      overflow: hidden;
      font-family: var(--font-mono);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class ɵTmReportTable {
  /** The result: a list or a summary. */
  readonly result: InputSignal<TmReportResult> = input.required<TmReportResult>();

  /** The grid's id, which keys its remembered widths. */
  readonly gridId: InputSignal<string> = input.required<string>();

  /** Whether the result is the whole report, so a summary's totals row may show. */
  readonly whole: InputSignal<boolean> = input(true);

  readonly #host = injectTmReportHost();
  readonly #injector = inject(Injector);
  readonly #format = inject(ɵTmReportFormat);
  readonly #localization = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #router = inject(Router);
  readonly #telemetry = inject(TmTelemetry);
  readonly #window = inject(DOCUMENT).defaultView;

  /** The position of the last row the pointer preloaded. */
  #hovered: number | null = null;

  /** The row-set cells each grid row holds per column, made once per row and column. */
  readonly #cells = new WeakMap<TmTableRow, (readonly TmJson[])[]>();

  /** The totals row, when the result holds one and the page holds every row. */
  protected readonly totals: Signal<TmTableRow | null> = computed(() => {
    const table = this.result().table;
    return this.result().kind === 'Summary' && this.whole() ? (table?.totals?.rows[0] ?? null) : null;
  });

  /** The grid's rows: the result's, then the totals row. */
  protected readonly rows: Signal<readonly TmTableRow[]> = computed(() => {
    const rows = this.result().table?.rows.rows ?? [];
    const totals = this.totals();
    return totals === null ? rows : [...rows, totals];
  });

  /** Each row's position, its identity in the grid. */
  readonly #positions: Signal<ReadonlyMap<TmTableRow, number>> = computed(() => new Map(this.rows().map((row, index) => [row, index])));

  /** The grid's row identity: the row's position. */
  protected readonly rowId = (row: TmTableRow): TmRowId => this.#positions().get(row) ?? -1;

  /** The totals row's emphasis. */
  protected readonly rowClass = (row: TmTableRow): string | null => (row === this.totals() ? 'tm-grid__row--emphasis' : null);

  /** Whether the rows drill through: a summary whose result offers drill-through, in a host that allows it. */
  readonly #drills: Signal<boolean> = computed(() => this.result().kind === 'Summary' && this.result().drill !== undefined && this.#host.drillable());

  /** A list row opens its record; a summary's rows drill once the host offers drill-through. */
  protected readonly activation: Signal<'row' | 'none'> = computed(() =>
    (this.result().kind === 'List' && this.result().table?.identity !== undefined) || this.#drills() ? 'row' : 'none',
  );

  /** Loads the drill's code as soon as a summary's rows drill, so the first activation does not wait for it. */
  constructor() {
    effect(() => {
      if (this.#drills()) {
        untracked(() => void import('./tm-report-drill'));
      }
    });
  }

  /** The position of the column that writes "Total" in the totals row: the first that is not a measure. */
  protected readonly totalColumn: Signal<number> = computed(() => this.result().columns.findIndex((column) => column.role !== 'Measure'));

  /** "Total", in the active language. */
  protected readonly totalText: Signal<string> = this.#localization.ɵtext('tm.report.total');

  /** The grid columns, labelled and sized. */
  protected readonly columns: Signal<readonly TmTableColumn[]> = computed(() => {
    const result = this.result();
    const ordinals = result.table?.columnOrdinals ?? [];
    return result.columns.map((column, index) => {
      const expression = this.#format.headedByExpression(column);
      const header = expression ? (column.expression ?? '') : this.#format.label(column, result.root) + this.#format.zoneSuffix(column);
      return { column, index, ordinals: ordinals[index] ?? [], header, expression, ...sizeOf(column) };
    });
  });

  /**
   * A row's cells at a column's ordinals, made once per row and column so
   * the cell's inputs keep their identity.
   *
   * @param value - The row, which the grid's display template types as unknown.
   * @param column - The grid column.
   * @returns The cells.
   */
  protected cells(value: unknown, column: TmTableColumn): readonly TmJson[] {
    const row = value as TmTableRow;
    let cells = this.#cells.get(row);
    if (cells === undefined) {
      this.#cells.set(row, (cells = []));
    }
    return (cells[column.index] ??= column.ordinals.map((ordinal) => row[ordinal] ?? null));
  }

  /**
   * Preloads the record a focused or hovered list row opens.
   *
   * @param rowId - The row's identity: its position.
   */
  protected preload(rowId: TmRowId | null): void {
    const row = rowId === null ? undefined : this.rows()[rowId as number];
    const url = row === undefined ? null : this.#urlOf(row);
    if (url !== null) {
      this.#urls.preload(url);
    }
  }

  /**
   * Preloads the record of the list row under the pointer.
   *
   * @param event - The pointer event.
   */
  protected hover(event: PointerEvent): void {
    // The grid keys each row element by its position, type-prefixed: `#3`.
    const key = event.target instanceof Element ? event.target.closest('[role="row"][data-tm-key]')?.getAttribute('data-tm-key') : null;
    // Each move within the same row preloads nothing more.
    const position = key?.startsWith('#') === true ? Number(key.slice(1)) : null;
    if (position !== null && position !== this.#hovered) {
      this.#hovered = position;
      this.preload(position);
    }
  }

  /**
   * Opens a list row's record, or drills a summary's row, in this tab or a
   * new one.
   *
   * @param activation - The grid's activation.
   */
  protected activate(activation: TmGridRowActivation<TmTableRow>): void {
    if (this.#drills()) {
      const totals = activation.row === this.totals();
      // Under leavesOnly the totals row aggregates what the leaves' filter cannot select.
      if (!(totals && this.result().drill?.leavesOnly === true)) {
        void import('./tm-report-drill').then(({ ɵtmReportDrillRow }) =>
          ɵtmReportDrillRow(this.#host, this.#injector, totals ? null : activation.row, activation.newTab),
        );
      }
      return;
    }
    const url = this.#urlOf(activation.row);
    if (url === null) {
      return;
    }
    this.#telemetry.event('tm.report.open-record', { child: this.result().table?.identity?.ownerEntity !== undefined }, { sampled: true });
    if (activation.newTab) {
      this.#window?.open(url, '_blank', 'noopener');
    } else {
      void this.#router.navigateByUrl(url);
    }
  }

  /**
   * The record a list row opens: a top-level root's own page, or a child
   * root's owner page opened on the child row (a grandchild's on its parent
   * child).
   *
   * @param row - The row.
   * @returns The URL; `null` when the row names no record.
   */
  #urlOf(row: TmTableRow): string | null {
    const identity = this.result().table?.identity;
    if (identity === undefined || row === this.totals()) {
      return null;
    }
    const id = row[identity.idOrdinal];
    if (!isId(id)) {
      return null;
    }
    if (identity.ownerEntity === undefined || identity.ownerIdOrdinal === undefined || identity.collection === undefined) {
      return this.#urls.details(identity.entity, id);
    }
    const owner = row[identity.ownerIdOrdinal];
    const child = identity.childIdOrdinal === undefined ? id : row[identity.childIdOrdinal];
    return isId(owner) && isId(child) ? this.#urls.details(identity.ownerEntity, owner, { collection: identity.collection, id: child }) : null;
  }
}

/**
 * Whether a cell holds an id.
 *
 * @param value - The cell.
 * @returns Whether it is a number or decimal text.
 */
function isId(value: TmJson | undefined): value is TmId {
  return typeof value === 'number' || (typeof value === 'string' && value !== '');
}

/**
 * A column's width by what it holds: text and navigations flex, numbers,
 * dates, yes/no and images take fixed widths.
 *
 * @param column - The column.
 * @returns The width, flex, least width and alignment.
 */
function sizeOf(column: TmReportColumn): Pick<TmTableColumn, 'width' | 'flex' | 'minWidth' | 'align'> {
  const fixed = (width: number, align: TmGridColumnAlign): Pick<TmTableColumn, 'width' | 'flex' | 'minWidth' | 'align'> => ({
    width,
    flex: undefined,
    minWidth: undefined,
    align,
  });
  if (column.kind === 'Image') {
    return fixed(IMAGE_WIDTH, 'center');
  }
  if (column.kind === 'Value' || column.kind === 'Expression') {
    if (ɵtmReportNumeric(column)) {
      return fixed(NUMBER_WIDTH, 'right');
    }
    const display = ɵtmReportDisplayOf(column);
    if (DATE_DISPLAYS.has(display)) {
      return fixed(DATE_WIDTH, 'start');
    }
    if (display === 'bool') {
      return fixed(BOOL_WIDTH, 'center');
    }
  }
  return { width: undefined, flex: TEXT_FLEX, minWidth: TEXT_MIN_WIDTH, align: 'start' };
}
