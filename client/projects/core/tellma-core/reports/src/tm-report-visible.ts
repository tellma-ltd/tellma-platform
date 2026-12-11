// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import type { TmJson, TmVisibleData } from '@tellma/core';

import { ɵTmReportFormat } from './tm-report-format';
import type { TmReportHost } from './tm-report-host';

// What a report's output displays, as a page context publishes it (spec
// 0034 §13): the report page's and the studio's preview's alike.

/** The most rows a page context carries. */
const VISIBLE_ROWS = 200;

/** The most columns a page context carries. */
const VISIBLE_COLUMNS = 50;

/**
 * Reads what a report host's output displays: a pivot's shown rows by its
 * shown columns, or a list's, a summary's or a chart table's columns and at
 * most 200 rows. Internal: call it in an injection context, and call the
 * function it returns where signals are tracked.
 *
 * @returns The reader: the host, or `undefined`, to what it displays, or `undefined` before a result.
 */
export function ɵinjectTmReportVisible(): (host: TmReportHost | undefined) => TmVisibleData | undefined {
  const format = inject(ɵTmReportFormat);
  return (host) => {
    const result = host?.result();
    if (result?.kind === 'Pivot') {
      // The pivot's renderer lays out what it shows; read only while it renders.
      return host?.ɵvisible()?.();
    }
    const table = result?.table;
    if (result === undefined || table === undefined) {
      return undefined;
    }
    const ordinals = table.columnOrdinals;
    const columns = result.columns.slice(0, VISIBLE_COLUMNS).map((column, index) => ({
      column,
      ordinals: ordinals[index] ?? [],
      path: column.path ?? column.expression ?? String(index),
    }));
    const rows = table.rows.rows.slice(0, VISIBLE_ROWS).map((row) => {
      const cells: Record<string, TmJson> = {};
      for (const { column, ordinals: at, path } of columns) {
        const values = at.map((ordinal) => row[ordinal] ?? null);
        cells[path] = format.text(column, values);
        // A navigation's id beside its display name.
        if (column.kind === 'Navigation') {
          cells[`${path}.Id`] = values[0] ?? null;
        }
      }
      return { id: null, cells };
    });
    return {
      columns: columns.map(({ column, path }) => ({ path, label: format.label(column, result.root) })),
      rows,
      total: table.count ?? table.rows.rows.length,
      truncated: table.rows.rows.length > VISIBLE_ROWS,
    };
  };
}
