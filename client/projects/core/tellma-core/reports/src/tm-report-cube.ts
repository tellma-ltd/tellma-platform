// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmReportColumn, TmReportCubeMember, TmReportResult } from '@tellma/core';

import type { TmReportExpansion } from './tm-report-context';

// What the host and the pivot renderer both read of a pivot's cube: its
// dimension columns, keyed by axis and position, as the server numbers a
// dimension on its own axis (a row and a column dimension may both be 0);
// the initial expansion of spec 0034 §6.5; and the expansion a refresh with
// the same arguments carries to its new cube. A cube's member ids name
// members of that cube only, so the carry goes by each member's identity:
// its kind, dimension and key, and its ancestors'.

/** A pivot dimension's column and its position among the result's columns. Internal. */
export interface ɵTmReportDimension {
  /** The dimension's column. */
  readonly column: TmReportColumn;
  /** The column's position among the result's columns. */
  readonly index: number;
}

/**
 * A pivot dimension's key: its axis and its position on that axis. Internal.
 *
 * @param axis - The axis: 0 rows, 1 columns.
 * @param dimension - The dimension's position on the axis.
 * @returns The key.
 */
export function ɵtmReportDimensionKey(axis: number, dimension: number): number {
  return axis * 1024 + dimension;
}

/**
 * A pivot result's dimension columns, by their keys. Internal.
 *
 * @param result - The result.
 * @returns Each dimension's column, by `ɵtmReportDimensionKey`.
 */
export function ɵtmReportDimensions(result: TmReportResult): Map<number, ɵTmReportDimension> {
  const dimensions = new Map<number, ɵTmReportDimension>();
  result.columns.forEach((column, index) => {
    if (column.role === 'Dimension' && column.dimension !== undefined) {
      dimensions.set(ɵtmReportDimensionKey(column.axis ?? 0, column.dimension), { column, index });
    }
  });
  return dimensions;
}

/**
 * The ids of an axis's members that have children.
 *
 * @param members - The axis's members.
 * @returns Their parents' ids.
 */
function parentsOf(members: readonly TmReportCubeMember[]): Set<number> {
  return new Set(members.flatMap((member) => (member.parent === undefined ? [] : [member.parent])));
}

/**
 * A pivot's initial expansion: on each axis, every member with children
 * whose dimension's `expand` is not false; the axis total is not listed.
 * Internal.
 *
 * @param result - The pivot result.
 * @returns The expansion.
 */
export function ɵtmReportInitialExpansion(result: TmReportResult): TmReportExpansion {
  const dimensions = ɵtmReportDimensions(result);
  const initial = (axis: number, members: readonly TmReportCubeMember[] = []): number[] => {
    const parents = parentsOf(members);
    return members
      .filter((member) => member.kind !== 'Total' && parents.has(member.id) && dimensions.get(ɵtmReportDimensionKey(axis, member.dimension))?.column.expand !== false)
      .map((member) => member.id);
  };
  return { rows: initial(0, result.cube?.rowMembers), columns: initial(1, result.cube?.columnMembers) };
}

/**
 * Each member's identity on its axis: its kind, dimension and key, after
 * its ancestors'.
 *
 * @param members - The axis's members.
 * @returns Each member's id, by its identity.
 */
function identities(members: readonly TmReportCubeMember[]): Map<string, number> {
  const byId = new Map(members.map((member) => [member.id, member]));
  const known = new Map<number, string>();
  const identity = (member: TmReportCubeMember): string => {
    let text = known.get(member.id);
    if (text === undefined) {
      const parent = member.parent === undefined ? undefined : byId.get(member.parent);
      text = `${parent === undefined ? '' : identity(parent)}/${member.kind}:${member.dimension}:${JSON.stringify(member.key ?? null)}`;
      known.set(member.id, text);
    }
    return text;
  };
  return new Map(members.map((member) => [identity(member), member.id]));
}

/**
 * Carries an expansion from one cube to the next: a member the previous
 * cube held opens as it was, and a member new to this cube as the initial
 * expansion opens it. Internal: the host calls it when a refresh with the
 * same arguments lands.
 *
 * @param previous - The result the expansion was made on.
 * @param next - The result that replaces it.
 * @param expansion - The expansion.
 * @returns The expansion, by the next cube's ids.
 */
export function ɵtmReportCarryExpansion(previous: TmReportResult, next: TmReportResult, expansion: TmReportExpansion): TmReportExpansion {
  const initial = ɵtmReportInitialExpansion(next);
  const carry = (before: readonly TmReportCubeMember[] = [], after: readonly TmReportCubeMember[] = [], opened: readonly number[], opening: readonly number[]): number[] => {
    const was = identities(before);
    const open = new Set(opened);
    const start = new Set(opening);
    return [...identities(after)].flatMap(([identity, id]) => {
      const old = was.get(identity);
      return (old === undefined ? start.has(id) : open.has(old)) ? [id] : [];
    });
  };
  return {
    rows: carry(previous.cube?.rowMembers, next.cube?.rowMembers, expansion.rows, initial.rows),
    columns: carry(previous.cube?.columnMembers, next.cube?.columnMembers, expansion.columns, initial.columns),
  };
}
