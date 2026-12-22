// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmQueryRowSet } from '../entity/tm-rows-to-objects';
import type { TmJson } from '../json/tm-json';
import type { TmReportDisplay, TmReportFormat, TmReportKind } from './tm-coded-report';
import type { TmReportChartOptions, TmReportChartType } from './tm-report-document';

// The wire mirror of a report run's answer (spec 0033 §9), in camelCase.
// Types only. Every run, stored, inline or coded, answers one self-describing
// result: the effective arguments, labelled columns, and a table or a cube.
// Decimal and long values arrive as decimal text at full scale, never as JSON
// numbers, in row sets, totals, cube cells and argument echoes alike.

/** Where a run's effective argument came from. */
export type TmReportArgumentSource = 'Supplied' | 'Default' | 'Omitted';

/** One parameter's effective argument, as a run echoes it. */
export interface TmReportArgumentValue {
  /** The parameter's key. */
  readonly key: string;
  /** The value; absent when the parameter was omitted. */
  readonly value?: TmJson;
  /** Where the value came from. */
  readonly source: TmReportArgumentSource;
}

/** What a result column is to its report. */
export type TmReportColumnRole = 'Column' | 'Dimension' | 'Attribute' | 'Measure';

/** What a result column holds, which decides the row-set columns it spans. */
export type TmReportColumnKind = 'Value' | 'Text' | 'Navigation' | 'Image' | 'File' | 'Expression';

/** The Queryex type of a result column's values. */
export type TmReportValueType =
  | 'Bool'
  | 'Numeric'
  | 'String'
  | 'Guid'
  | 'Date'
  | 'DateTime'
  | 'DateTimeOffset'
  | 'HierarchyId'
  | 'Geography';

/** One labelled column of a result, one per term in document order. */
export interface TmReportColumn {
  /** What the column is to its report. */
  readonly role: TmReportColumnRole;
  /** What the column holds. */
  readonly kind: TmReportColumnKind;
  /** The Queryex type of its values. */
  readonly type: TmReportValueType;
  /** The digits after the point of a numeric column. */
  readonly scale?: number;
  /** The label in the first content language, as stored. */
  readonly label1?: string;
  /** The label in the second content language, as stored. */
  readonly label2?: string;
  /** The label in the third content language, as stored. */
  readonly label3?: string;
  /** A string key, in place of the labels. */
  readonly labelKey?: string;
  /** The column key the term names, such as `Invoice.PostingDate`. */
  readonly path?: string;
  /** An expression term's text, as stored. */
  readonly expression?: string;
  /** A navigation's target entity, such as `acme.Customer`. */
  readonly entity?: string;
  /** The effective display: stated, else the default the server inferred. */
  readonly display?: TmReportDisplay;
  /** The effective format. */
  readonly format?: TmReportFormat;
  /** The blob kind an image's or a file's ids belong to. */
  readonly blobKind?: string;
  /**
   * A pivot dimension's position among its axis's dimensions, from 0 on
   * each axis: a row and a column dimension may both be 0, so the pair of
   * `axis` and `dimension` names a dimension.
   */
  readonly dimension?: number;
  /** A pivot dimension's axis: 0 rows, 1 columns. */
  readonly axis?: number;
  /** Whether a pivot dimension opens expanded. */
  readonly expand?: boolean;
  /**
   * A pivot dimension's member order, sent only when descending: a
   * navigation's or a text's members, sorted again by their labels, follow
   * it.
   */
  readonly order?: 'asc' | 'desc';
}

/** How a list row opens its record. */
export interface TmReportRowIdentity {
  /** The row-set column of the root's id. */
  readonly idOrdinal: number;
  /** The root entity. */
  readonly entity: string;
  /** A child root's row-set column of its top-level owner's id. */
  readonly ownerIdOrdinal?: number;
  /** A child root's top-level owner entity. */
  readonly ownerEntity?: string;
  /** A child root's collection, as the owner's page names it. */
  readonly collection?: string;
  /** A grandchild root's row-set column of its parent child's id. */
  readonly childIdOrdinal?: number;
}

/** A list's, a summary's or a chart's rows. */
export interface TmReportTable {
  /** The rows: the terms' row-set columns only. */
  readonly rows: TmQueryRowSet;
  /** Parallel to the result's columns: the row-set columns each holds. */
  readonly columnOrdinals: readonly (readonly number[])[];
  /** How a list row opens its record. */
  readonly identity?: TmReportRowIdentity;
  /** A summary's totals: one row over the rows' columns, when the page holds every row. */
  readonly totals?: TmQueryRowSet;
  /** Whether totals were asked for but the result is paged. */
  readonly totalsOmitted: boolean;
  /** How many rows the report holds in all, when counted. */
  readonly count?: number;
  /** Whether the count stopped at its cap. */
  readonly countCapped: boolean;
}

/** One level a pivot axis's members sit at. */
export interface TmReportCubeLevel {
  /** The dimension's position on the level's axis. */
  readonly dimension: number;
  /** The tree level, from 1; 0 in a flat dimension. */
  readonly level: number;
}

/** What a pivot member is. */
export type TmReportCubeMemberKind = 'Member' | 'Phantom' | 'None' | 'Total';

/** One member of a pivot axis. */
export interface TmReportCubeMember {
  /**
   * The member's id on its axis, numbered in pre-order after the members
   * are sorted: the axis total is 0, the others count from 1. It names the
   * member in this result only: a run that adds or removes a member, or
   * sorts in another language, numbers the members after it again.
   */
  readonly id: number;
  /** The member one level up; absent at the axis total, and at a first-level member of an axis without one. */
  readonly parent?: number;
  /** The depth: 0 the axis total, 1 the first level. */
  readonly depth: number;
  /** What the member is. */
  readonly kind: TmReportCubeMemberKind;
  /** Its dimension's position on the member's axis, as the dimension's column's `dimension` gives it. */
  readonly dimension: number;
  /** Its tree level. */
  readonly level: number;
  /**
   * The id or the value, a text term's first slot with a value; a phantom
   * repeats its node's. Absent for (None) and the axis total.
   */
  readonly key?: TmJson;
  /**
   * A navigation's display row: `id`, then its target's display-name
   * members under their camel-cased names, such as `code` and `name1`. A text
   * term's: its slots under their camel-cased names, such as `name1`, `name2`
   * and `name3`, in slot order. Either leaves out a member with no value. A
   * phantom repeats its node's. Absent otherwise.
   */
  readonly display?: TmJson;
  /** Parallel to the dimension's attributes: a navigation's or a text term's display row, any other's value. */
  readonly attributes?: readonly TmJson[];
}

/** One cell of a pivot, on the wire `[row, column, v0, v1, …]`: its members' ids, then its measures. */
export type TmReportCubeCell = readonly [row: number, column: number, ...values: TmJson[]];

/** A pivot's members and sparse cells. */
export interface TmReportCube {
  /** The row axis's levels present in the data. */
  readonly rowLevels: readonly TmReportCubeLevel[];
  /** The column axis's levels present in the data. */
  readonly columnLevels: readonly TmReportCubeLevel[];
  /** The row axis's members. */
  readonly rowMembers: readonly TmReportCubeMember[];
  /** The column axis's members. */
  readonly columnMembers: readonly TmReportCubeMember[];
  /** The cells with surviving facts. */
  readonly cells: readonly TmReportCubeCell[];
}

/** A chart's type and options, as the document states them. */
export interface TmReportChartLayout {
  /** The chart's type. */
  readonly type: TmReportChartType;
  /** How it draws. */
  readonly options?: TmReportChartOptions;
}

/** What a drill-through from the result needs. */
export interface TmReportDrill {
  /** The root's query segment. */
  readonly segment: string;
  /** The document's filter, arguments bound. */
  readonly filter?: string;
  /** Parallel to the columns: an expression dimension's bound text or a measure's bound condition. */
  readonly terms: readonly (string | null)[];
  /** The columns the drill-through lists; empty, the root's default columns. */
  readonly columns: readonly string[];
  /** Whether only leaf cells, summary rows and chart points drill. */
  readonly leavesOnly: boolean;
}

/**
 * A report run's answer: the effective arguments, labelled columns, and a
 * table or a cube.
 *
 * @example
 * ```ts
 * const result = await api.read<TmReportResult>('reports/run', { id: 42, arguments: {} });
 * const first = result.columns[0];
 * ```
 */
export interface TmReportResult {
  /** The stored report's id; absent for an inline or a coded report. */
  readonly id?: number;
  /** The kind of the output. */
  readonly kind: TmReportKind;
  /** The root entity; absent for a coded report without one. */
  readonly root?: string;
  /** The title in the request's content slot. */
  readonly title?: string;
  /** Every declared parameter's effective argument, in document order. */
  readonly arguments: readonly TmReportArgumentValue[];
  /** One per term, in document order. */
  readonly columns: readonly TmReportColumn[];
  /** A list's, a summary's or a chart's rows. */
  readonly table?: TmReportTable;
  /** A pivot's members and cells. */
  readonly cube?: TmReportCube;
  /** A chart's type and options. */
  readonly chart?: TmReportChartLayout;
  /** What a drill-through needs: summary, pivot and chart. */
  readonly drill?: TmReportDrill;
  /** Whether the report read a name in the reader's language, or the server ordered the rows of a list, a summary or a chart by one, so another language may answer other rows or another order; `false` or absent when it did not. */
  readonly localized?: boolean;
  /** When the server ran the report, an instant. */
  readonly executedAt: string;
}
