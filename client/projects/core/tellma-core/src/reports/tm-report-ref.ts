// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmReportKind } from './tm-coded-report';
import type { TmReportDocument } from './tm-report-document';

/**
 * A report run as `{ inline }`, with no stored row: a document over a root,
 * declared in code or built by a page.
 */
export interface TmInlineReport {
  /** The root entity, such as `acme.SalesInvoiceLine`. */
  readonly root: string;
  /** The kind of the output, which names the document's one block. */
  readonly kind: TmReportKind;
  /** The definition document. */
  readonly document: TmReportDocument;
  /** The string key of the title. */
  readonly titleKey?: string;
  /** The title as plain text, such as a working title; it wins over `titleKey`. */
  readonly title?: string;
}

/**
 * What a report host runs: a stored report by id, a coded report by key, or
 * an inline report. An inline report declared in code carries a name, which
 * keeps its grids' widths and tells the server it is a developer's.
 */
export type TmReportRef =
  | { readonly id: number }
  | { readonly key: string }
  | { readonly inline: TmInlineReport; readonly name?: string };

/**
 * Declares an inline report in code: its document ships with the app, so it
 * needs no stored row, grant or share. The server checks it on every run.
 *
 * @param name - A name unique in the app, such as `acme.customer-sales`.
 * @param report - The root, kind, document and title.
 * @returns The frozen reference a host runs.
 *
 * @example
 * ```ts
 * export const customerSales = tmInlineReport('acme.customer-sales', {
 *   root: 'acme.SalesInvoiceLine',
 *   kind: 'Summary',
 *   titleKey: 'Acme_Customer_SalesByMonth',
 *   document: { formatVersion: 1, summary: { columns: [{ expr: 'startOfMonth(Invoice.PostingDate)' }, { expr: 'sum(Amount)' }] } },
 * });
 * ```
 */
export function tmInlineReport(name: string, report: TmInlineReport): TmReportRef {
  return Object.freeze({ inline: report, name });
}
