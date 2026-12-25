// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmReportDisplay, TmReportFormat, TmReportParameter } from './tm-coded-report';

// The wire mirror of a report's definition document (spec 0033 §3.1), in the
// camelCase the server reads and writes. Types only: nothing here ships code.
// Every member the server binds is optional on the wire, where an absent
// member and `null` mean the same, and the server omits nulls, so the
// mirror leaves them out; the conformance spec beside this file
// holds these names to the document's checked-in JSON Schema.

/**
 * One term of a report: a column, a dimension or a measure. It names its
 * value by exactly one of `path` and `expr`.
 */
export interface TmReportTerm {
  /** A column key of the report's root, such as `Customer` or `Invoice.PostingDate`. */
  readonly path?: string;
  /** A Queryex expression over the root, such as `sum(Amount)`. */
  readonly expr?: string;
  /** The term's label in the first content language. */
  readonly label1?: string;
  /** The term's label in the second content language. */
  readonly label2?: string;
  /** The term's label in the third content language. */
  readonly label3?: string;
  /** A string key, in place of the labels. */
  readonly labelKey?: string;
  /** How the term's values display; absent, the server infers it from the term's type. */
  readonly display?: TmReportDisplay;
  /** How the term's values are written. */
  readonly format?: TmReportFormat;
}

/** One dimension of a pivot or a chart: a term the output groups by. */
export interface TmReportDimension extends TmReportTerm {
  /** The members' order; ascending when absent. */
  readonly order?: 'asc' | 'desc';
  /** Whether the dimension's members open expanded. */
  readonly expand?: boolean;
  /** Whether a navigation to a tree groups by the tree's levels. */
  readonly tree?: boolean;
  /** Columns shown beside each member of a pivot's one row dimension. */
  readonly attributes?: readonly TmReportTerm[];
}

/** One ordering of a list or a summary: a column by its index, or an expression. */
export interface TmReportOrder {
  /** The index of the column it orders by. */
  readonly term?: number;
  /** The expression it orders by, in place of a column. */
  readonly expr?: string;
  /** Whether the order descends. */
  readonly desc?: boolean;
}

/** A list report: one row per record of the root. */
export interface TmReportList {
  /** The columns, in order. */
  readonly columns: readonly TmReportTerm[];
  /** The rows' order. */
  readonly orderBy?: readonly TmReportOrder[];
  /** The most rows the report shows. */
  readonly top?: number;
}

/** A summary report: one row per group of its key columns, with its measures. */
export interface TmReportSummary {
  /** The columns, keys and measures, in order. */
  readonly columns: readonly TmReportTerm[];
  /** The groups' order. */
  readonly orderBy?: readonly TmReportOrder[];
  /** A condition on the groups, over the measures. */
  readonly having?: string;
  /** The most groups the report shows. */
  readonly top?: number;
  /** Whether a totals row follows the groups. */
  readonly totals?: boolean;
}

/** A pivot report: measures at the crossings of its row and column dimensions. */
export interface TmReportPivot {
  /** The row dimensions, outermost first. */
  readonly rows: readonly TmReportDimension[];
  /** The column dimensions, outermost first. */
  readonly columns: readonly TmReportDimension[];
  /** The measures each cell holds. */
  readonly measures: readonly TmReportTerm[];
  /** A condition on the leaf cells, over the measures. */
  readonly having?: string;
  /** Whether the rows end with their totals. */
  readonly rowTotals?: boolean;
  /** Whether the columns end with their totals. */
  readonly columnTotals?: boolean;
}

/** The type of a chart. */
export type TmReportChartType = 'column' | 'bar' | 'line' | 'area' | 'pie' | 'doughnut' | 'card';

/** A line across a chart's value axis. */
export interface TmReportThreshold {
  /** The value the line marks. */
  readonly value: number;
  /** The line's tone. */
  readonly tone: 'positive' | 'warning' | 'negative';
}

/** How a chart draws. */
export interface TmReportChartOptions {
  /** How series stack. */
  readonly stack?: 'none' | 'stacked' | 'normalized';
  /** Where the legend shows. */
  readonly legend?: 'auto' | 'none' | 'top' | 'bottom' | 'start' | 'end';
  /** Whether a line or an area marks its points. */
  readonly markers?: boolean;
  /** Whether values label their marks. */
  readonly labels?: boolean;
  /** The palette the series take. */
  readonly palette?: 'categorical' | 'sequential' | 'diverging';
  /** The value axis's lower bound. */
  readonly min?: number;
  /** The value axis's upper bound. */
  readonly max?: number;
  /** Lines across the value axis. */
  readonly thresholds?: readonly TmReportThreshold[];
}

/** A chart report: one measure over at most two dimensions. */
export interface TmReportChart {
  /** The chart's type. */
  readonly type: TmReportChartType;
  /** The dimensions: the categories, then the series. */
  readonly dimensions: readonly TmReportDimension[];
  /** The measure the chart plots. */
  readonly measure: TmReportTerm;
  /** A condition on the points, over the measure. */
  readonly having?: string;
  /** The most categories the chart shows. */
  readonly top?: number;
  /** What orders the categories. */
  readonly orderBy?: 'dimension' | 'measure';
  /** The categories' direction. */
  readonly order?: 'asc' | 'desc';
  /** How the chart draws. */
  readonly options?: TmReportChartOptions;
}

/**
 * A report's definition document: its parameters, its filter and the one
 * block its kind names.
 *
 * @example
 * ```ts
 * const document: TmReportDocument = {
 *   formatVersion: 2,
 *   filter: 'Invoice.CustomerId = @Customer',
 *   parameters: [{ key: 'Customer', type: 'Numeric', entity: 'acme.Customer' }],
 *   summary: { columns: [{ expr: 'startOfMonth(Invoice.PostingDate)' }, { expr: 'sum(Amount)' }] },
 * };
 * ```
 */
export interface TmReportDocument {
  /** The document format's version: `1`. */
  readonly formatVersion: 2;
  /** The parameters, in the order of the parameter bar. */
  readonly parameters?: readonly TmReportParameter[];
  /** A condition on the root's rows. */
  readonly filter?: string;
  /** The list block, for a list report. */
  readonly list?: TmReportList;
  /** The summary block, for a summary report. */
  readonly summary?: TmReportSummary;
  /** The pivot block, for a pivot report. */
  readonly pivot?: TmReportPivot;
  /** The chart block, for a chart report. */
  readonly chart?: TmReportChart;
  /** The root's column keys a drill-through lists; absent, the root's default columns. */
  readonly drillColumns?: readonly string[];
}
