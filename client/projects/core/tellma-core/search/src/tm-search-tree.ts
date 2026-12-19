// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmId, TmJson, TmPlanRow, TmQueryRowSet, TmQueryRowSetColumn } from '@tellma/core';

// A tree entity's rows on the search page (spec 0030 §16), as pure
// functions over the planned rows: who a row's parent is, which rows a
// browse tree keeps (a root, or a row whose parent it keeps), which rows may
// load children on expand, which loaded rows a collapse takes out of the
// remembered expansion, the order a tree shows its rows in, and a search
// tree's rows with its context rows; a browse tree's context rows, read
// without inactive rows, are the inactive rows kept for the active rows
// under them. The host owns the reads and the expansion's memory; these
// decide.

/** The key of the property that holds a row's parent's id. */
const PARENT = 'ParentId';

/**
 * A row's parent's id.
 *
 * @param row - The row.
 * @returns The id, or `null` for a root.
 *
 * @example
 * ```ts
 * tmSearchParentOf(row); // 12
 * ```
 */
export function tmSearchParentOf(row: TmPlanRow): TmId | null {
  const parent = row.get(PARENT);
  // A text id is a decimal's text, which the wire carries as a string.
  return typeof parent === 'number' || typeof parent === 'string' ? (parent as TmId) : null;
}

/**
 * The rows a browse tree keeps: each row once, the first time it comes, when
 * it is a root or its parent is kept, so no row shows without its parent.
 * A row in a cycle of parents is never kept, since none of it reaches a
 * root.
 *
 * @param rows - The rows, in the order they were read.
 * @returns The kept rows, in that order.
 *
 * @example
 * ```ts
 * tmSearchPrune([root, child, orphan]); // [root, child]
 * ```
 */
export function tmSearchPrune(rows: readonly TmPlanRow[]): TmPlanRow[] {
  const byId = new Map<TmId, TmPlanRow>();
  for (const row of rows) {
    if (!byId.has(row.id)) {
      byId.set(row.id, row);
    }
  }
  const kept = new Map<TmId, boolean>();
  const keeps = (row: TmPlanRow): boolean => {
    const known = kept.get(row.id);
    if (known !== undefined) {
      return known;
    }
    // Marked dropped while its parents are walked, so a cycle ends as dropped.
    kept.set(row.id, false);
    const parentId = tmSearchParentOf(row);
    const parent = parentId === null ? undefined : byId.get(parentId);
    const keep = parentId === null || (parent !== undefined && keeps(parent));
    kept.set(row.id, keep);
    return keep;
  };
  return [...byId.values()].filter(keeps);
}

/**
 * Whether an activatable tree's row is inactive. A row read without its
 * active flag counts as active.
 *
 * @param row - The row.
 * @returns Whether it is.
 *
 * @example
 * ```ts
 * tmSearchInactive(row); // true for IsActive false
 * ```
 */
export function tmSearchInactive(row: TmPlanRow): boolean {
  return row.get('IsActive') === false;
}

/**
 * Whether a browse tree's row may have children not loaded yet, so it shows
 * an expander before any child is present: its subtree counts more than
 * itself (a leaf counts 1), counting active rows only while inactive rows
 * are excluded from an activatable tree, and its children were not loaded
 * already. A loaded parent that got no children back is a leaf. The active
 * count holds the row itself only while it is active, so an inactive row
 * that the read keeps for the active rows under it counts them alone.
 *
 * @param row - The row.
 * @param loaded - The ids whose children were loaded.
 * @param activeOnly - Whether only active rows count.
 * @returns Whether it may.
 *
 * @example
 * ```ts
 * tmSearchHasChildren(row, new Set(), false); // true for SubtreeCount 4
 * ```
 */
export function tmSearchHasChildren(row: TmPlanRow, loaded: ReadonlySet<TmId>, activeOnly: boolean): boolean {
  const own = activeOnly && tmSearchInactive(row) ? 0 : 1;
  return !loaded.has(row.id) && Number(row.get(activeOnly ? 'ActiveSubtreeCount' : 'SubtreeCount') ?? 0) > own;
}

/**
 * The present children of each row, in the rows' order; the rows whose
 * parent is not present sit under `null`, as the views render them, as roots.
 *
 * @param rows - The rows.
 * @returns The children, by parent id.
 */
function childrenOf(rows: readonly TmPlanRow[]): Map<TmId | null, TmPlanRow[]> {
  const present = new Set(rows.map((row) => row.id));
  const children = new Map<TmId | null, TmPlanRow[]>();
  for (const row of rows) {
    const parentId = tmSearchParentOf(row);
    const key = parentId !== null && present.has(parentId) ? parentId : null;
    const siblings = children.get(key);
    if (siblings === undefined) {
      children.set(key, [row]);
    } else {
      siblings.push(row);
    }
  }
  return children;
}

/**
 * The loaded descendants of some rows: their children, their children's
 * children and so on, the rows themselves left out.
 *
 * @param rows - The loaded rows.
 * @param ids - The rows whose descendants are wanted.
 * @returns The descendants' ids.
 *
 * @example
 * ```ts
 * tmSearchDescendants(rows, [12]); // Set { 40, 41, 77 }
 * ```
 */
export function tmSearchDescendants(rows: readonly TmPlanRow[], ids: Iterable<TmId>): Set<TmId> {
  const children = childrenOf(rows);
  const found = new Set<TmId>();
  const queue = [...ids];
  const starts = new Set(queue);
  while (queue.length > 0) {
    for (const child of children.get(queue.pop()!) ?? []) {
      // A child seen before, or one of the starts, closes a cycle: it is walked once.
      if (!found.has(child.id) && !starts.has(child.id)) {
        found.add(child.id);
        queue.push(child.id);
      }
    }
  }
  return found;
}

/**
 * The remembered expansion after a collapse: the ids that stay expanded,
 * in their order, the collapsed rows and their loaded descendants left out,
 * so the next visit opens them collapsed.
 *
 * @param expanded - The remembered expansion, oldest first.
 * @param collapsed - The rows the user collapsed.
 * @param rows - The loaded rows.
 * @returns The ids that stay expanded.
 *
 * @example
 * ```ts
 * tmSearchRemaining([12, 40, 41, 50], [12], rows); // [50] when 40 and 41 are 12's children
 * ```
 */
export function tmSearchRemaining(expanded: Iterable<TmId>, collapsed: Iterable<TmId>, rows: readonly TmPlanRow[]): TmId[] {
  const gone = new Set(collapsed);
  for (const id of tmSearchDescendants(rows, gone)) {
    gone.add(id);
  }
  return [...expanded].filter((id) => !gone.has(id));
}

/**
 * The ids of the rows a tree shows, in the order it shows them: each root
 * in the rows' order, then, when it is expanded, its children the same way.
 * A row whose parent is not present shows as a root.
 *
 * @param rows - The rows.
 * @param expanded - The expanded rows' ids.
 * @returns The ids.
 *
 * @example
 * ```ts
 * tmSearchVisibleIds(rows, new Set([12])); // [12, 40, 41, 13]
 * ```
 */
export function tmSearchVisibleIds(rows: readonly TmPlanRow[], expanded: ReadonlySet<TmId>): TmId[] {
  const children = childrenOf(rows);
  const shown: TmId[] = [];
  const seen = new Set<TmId>();
  // Depth first, the stack holding the rows still to show, the next one on top.
  const stack = [...(children.get(null) ?? [])].reverse();
  while (stack.length > 0) {
    const row = stack.pop()!;
    if (seen.has(row.id)) {
      continue;
    }
    seen.add(row.id);
    shown.push(row.id);
    if (expanded.has(row.id)) {
      stack.push(...[...(children.get(row.id) ?? [])].reverse());
    }
  }
  return shown;
}

/**
 * A search tree's rows: the matches, then the ancestors that did not match
 * themselves, each once, which are the context rows. A match that is also
 * another match's ancestor shows as a match.
 *
 * @param matches - The matched rows, in the order they were read.
 * @param ancestors - Their ancestors.
 * @returns The rows, and the context rows' ids.
 *
 * @example
 * ```ts
 * tmSearchTreeRows([jeddah], [west, jeddah]); // { rows: [jeddah, west], context: Set { west.id } }
 * ```
 */
export function tmSearchTreeRows(
  matches: readonly TmPlanRow[],
  ancestors: readonly TmPlanRow[],
): { readonly rows: readonly TmPlanRow[]; readonly context: ReadonlySet<TmId> } {
  const ids = new Set(matches.map((row) => row.id));
  const context: TmPlanRow[] = [];
  for (const row of ancestors) {
    if (!ids.has(row.id)) {
      ids.add(row.id);
      context.push(row);
    }
  }
  return { rows: [...matches, ...context], context: new Set(context.map((row) => row.id)) };
}

/**
 * The rows that are a present row's parent: every row a search tree shows
 * expanded.
 *
 * @param rows - The rows.
 * @returns Their ids.
 *
 * @example
 * ```ts
 * tmSearchParents([west, jeddah]); // Set { west.id }
 * ```
 */
export function tmSearchParents(rows: readonly TmPlanRow[]): Set<TmId> {
  const present = new Set(rows.map((row) => row.id));
  const parents = new Set<TmId>();
  for (const row of rows) {
    const parentId = tmSearchParentOf(row);
    if (parentId !== null && present.has(parentId)) {
      parents.add(parentId);
    }
  }
  return parents;
}

/**
 * A set's rows with their cells in another set's columns: the same rows
 * when the columns agree, as the sets of one tree's reads do, else each
 * cell moved to its column's place by name, a column the set lacks empty.
 *
 * @param columns - The columns.
 * @param set - The set.
 * @returns The rows' cells.
 *
 * @example
 * ```ts
 * tmSearchCells(base.columns, children); // children.rows when they answered the same select
 * ```
 */
export function tmSearchCells(columns: readonly TmQueryRowSetColumn[], set: TmQueryRowSet): readonly (readonly TmJson[])[] {
  if (columns.length === set.columns.length && columns.every((column, index) => column.name === set.columns[index]!.name)) {
    return set.rows;
  }
  const at = new Map(set.columns.map((column, index) => [column.name.toLowerCase(), index]));
  const places = columns.map((column) => at.get(column.name.toLowerCase()));
  return set.rows.map((cells) => places.map((place) => (place === undefined ? null : (cells[place] ?? null))));
}

/**
 * How many ids a tree read names, as its telemetry buckets them.
 *
 * @param count - The number of ids.
 * @returns The bucket.
 *
 * @example
 * ```ts
 * tmSearchIdsBucket(4); // '1-10'
 * ```
 */
export function tmSearchIdsBucket(count: number): '0' | '1-10' | '11+' {
  return count === 0 ? '0' : count <= 10 ? '1-10' : '11+';
}
