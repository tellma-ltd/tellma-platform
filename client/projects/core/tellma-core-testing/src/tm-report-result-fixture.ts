// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type {
  TmJson,
  TmQueryRowSetColumn,
  TmReportArgumentValue,
  TmReportChartLayout,
  TmReportColumn,
  TmReportCube,
  TmReportDrill,
  TmReportKind,
  TmReportResult,
  TmReportRowIdentity,
} from '@tellma/core';

// A report result built the way the server lays one out (spec 0033 §9): the
// row set holds each column's cells side by side, and the column ordinals
// say which row-set columns each result column holds.

/** One column of a fixture: the result column's members, and how many row-set columns it spans. */
export type TmReportFixtureColumn = Partial<TmReportColumn> & {
  /** The row-set columns the column holds: a navigation its id and display-name columns, an image its id and variants, a file its id and name, a text term its slots. Default: 2 for a navigation, an image or a file, else 1. */
  readonly cells?: number;
};

/** What a fixture result holds. */
export interface TmReportResultFixtureOptions {
  /** The columns, in order; a column's role defaults to `Column` in a list and `Dimension` elsewhere, its kind to `Value` and its type to `String`. */
  readonly columns: readonly TmReportFixtureColumn[];
  /** The rows, each the row-set cells of every column side by side. */
  readonly rows?: readonly (readonly TmJson[])[];
  /** A summary's totals row, over the same row-set columns. */
  readonly totals?: readonly TmJson[];
  /** Whether totals were asked for but the result is paged. */
  readonly totalsOmitted?: boolean;
  /** The count of all rows; the rows' own count when absent. */
  readonly count?: number;
  /** Whether the count stopped at its cap. */
  readonly countCapped?: boolean;
  /** How a list row opens its record. */
  readonly identity?: TmReportRowIdentity;
  /** The stored report's id. */
  readonly id?: number;
  /** The root entity. */
  readonly root?: string;
  /** The title. */
  readonly title?: string;
  /** The effective arguments. */
  readonly arguments?: readonly TmReportArgumentValue[];
  /** What a drill-through needs. */
  readonly drill?: TmReportDrill;
  /** A pivot's members and cells, in place of the rows. */
  readonly cube?: TmReportCube;
  /** A chart's type and options. */
  readonly chart?: TmReportChartLayout;
  /** When the server ran the report. */
  readonly executedAt?: string;
}

/**
 * Builds a list's, a summary's, a chart's or a pivot's result the way the
 * server lays it out, for a report host to render. A pivot's result holds
 * its cube in place of the rows.
 *
 * @param kind - The result's kind.
 * @param options - Its columns, rows and table facts.
 * @returns The result.
 *
 * @example
 * ```ts
 * const result = tmReportResultFixture('Summary', {
 *   columns: [{ path: 'Region' }, { role: 'Measure', type: 'Numeric', expression: 'sum(Amount)', scale: 2 }],
 *   rows: [['East', '1200.50'], ['West', '80.00']],
 *   totals: [null, '1280.50'],
 * });
 * ```
 */
export function tmReportResultFixture(kind: TmReportKind, options: TmReportResultFixtureOptions): TmReportResult {
  // --- Each column's place in the row set ---
  const setColumns: TmQueryRowSetColumn[] = [];
  const ordinals: number[][] = [];
  const columns = options.columns.map((input, index): TmReportColumn => {
    const { cells, ...members } = input;
    const column: TmReportColumn = {
      role: kind === 'List' ? 'Column' : 'Dimension',
      kind: 'Value',
      type: 'String',
      ...members,
    };
    const span = cells ?? (column.kind === 'Navigation' || column.kind === 'Image' || column.kind === 'File' ? 2 : 1);
    ordinals.push(
      Array.from({ length: span }, (_, cell) => {
        setColumns.push({ name: `c${index}_${cell}`, type: cell === 0 ? column.type : 'String', nullable: true, groupingKey: kind !== 'List' && column.role !== 'Measure' });
        return setColumns.length - 1;
      }),
    );
    return column;
  });

  const rows = options.rows ?? [];
  return {
    ...(options.id !== undefined && { id: options.id }),
    kind,
    ...(options.root !== undefined && { root: options.root }),
    ...(options.title !== undefined && { title: options.title }),
    arguments: options.arguments ?? [],
    columns,
    // A pivot's cube stands in for the table.
    ...(options.cube !== undefined
      ? { cube: options.cube }
      : {
          table: {
            rows: { columns: setColumns, rows },
            columnOrdinals: ordinals,
            ...(options.identity !== undefined && { identity: options.identity }),
            ...(options.totals !== undefined && { totals: { columns: setColumns, rows: [options.totals] } }),
            totalsOmitted: options.totalsOmitted ?? false,
            count: options.count ?? rows.length,
            countCapped: options.countCapped ?? false,
          },
        }),
    ...(options.chart !== undefined && { chart: options.chart }),
    ...(options.drill !== undefined && { drill: options.drill }),
    executedAt: options.executedAt ?? '2026-11-26T06:00:00Z',
  };
}
