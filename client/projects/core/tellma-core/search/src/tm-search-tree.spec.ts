// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmPlanRow, TmQueryRowSet } from '@tellma/core';

import {
  tmSearchCells,
  tmSearchDescendants,
  tmSearchHasChildren,
  tmSearchIdsBucket,
  tmSearchInactive,
  tmSearchParentOf,
  tmSearchParents,
  tmSearchPrune,
  tmSearchRemaining,
  tmSearchTreeRows,
  tmSearchVisibleIds,
} from './tm-search-tree';

// A tree's rows on the search page: the browse tree's pruning, the rows that
// load children on expand, a collapse through the remembered expansion's
// replacement, the order the tree shows, a search tree's context rows, and
// the cells of a set read under the same select.

/**
 * A planned row of a center.
 *
 * @param id - Its id.
 * @param parent - Its parent's id; `null` for a root.
 * @param counts - Its subtree counts, all rows and active rows; a leaf's when omitted.
 * @returns The row.
 */
function center(id: number, parent: number | null, counts: readonly [number, number] = [1, 1]): TmPlanRow {
  const values: Readonly<Record<string, TmJson>> = { Id: id, ParentId: parent, SubtreeCount: counts[0], ActiveSubtreeCount: counts[1] };
  return { id, get: (path) => values[path] };
}

/**
 * The ids of rows.
 *
 * @param rows - The rows.
 * @returns Their ids, in order.
 */
function ids(rows: readonly TmPlanRow[]): unknown[] {
  return rows.map((row) => row.id);
}

// The centers under test: 1 and 2 are roots; 10 and 11 are 1's children; 100 is 10's; 20 is 2's.
const ROWS: readonly TmPlanRow[] = [center(1, null, [5, 4]), center(2, null, [2, 1]), center(10, 1, [2, 2]), center(11, 1), center(100, 10), center(20, 2)];

describe('a tree’s rows', () => {
  it('read a row’s parent, and none for a root', () => {
    expect(tmSearchParentOf(center(10, 1))).toBe(1);
    expect(tmSearchParentOf(center(1, null))).toBeNull();
  });

  describe('pruning', () => {
    it('keeps the roots and every row whose parent is kept, in the order read', () => {
      expect(ids(tmSearchPrune(ROWS))).toEqual([1, 2, 10, 11, 100, 20]);
    });

    it('drops a row whose parent is not present, and that row’s children with it', () => {
      // 40's parent was not read: a remembered parent whose own parent is collapsed.
      const rows = [center(1, null), center(40, 7), center(400, 40), center(10, 1)];
      expect(ids(tmSearchPrune(rows))).toEqual([1, 10]);
    });

    it('keeps a child read before its parent', () => {
      expect(ids(tmSearchPrune([center(10, 1), center(1, null)]))).toEqual([10, 1]);
    });

    it('keeps each row once, the first time it comes', () => {
      const first = center(10, 1);
      const pruned = tmSearchPrune([center(1, null), first, center(10, 1)]);
      expect(ids(pruned)).toEqual([1, 10]);
      expect(pruned[1]).toBe(first);
    });

    it('drops the rows of a cycle of parents, which reach no root', () => {
      expect(ids(tmSearchPrune([center(1, null), center(5, 6), center(6, 5)]))).toEqual([1]);
    });
  });

  describe('the rows that load children on expand', () => {
    it('are the rows whose subtree counts more than themselves', () => {
      expect(ROWS.filter((row) => tmSearchHasChildren(row, new Set(), false)).map((row) => row.id)).toEqual([1, 2, 10]);
    });

    it('count the active subtree while inactive rows are excluded', () => {
      expect(ROWS.filter((row) => tmSearchHasChildren(row, new Set(), true)).map((row) => row.id)).toEqual([1, 10]);
    });

    it('count an inactive row’s active subtree without the row, which it holds only while active', () => {
      const inactive = (counts: readonly [number, number]): TmPlanRow => {
        const row = center(3, null, counts);
        return { id: row.id, get: (path) => (path === 'IsActive' ? false : row.get(path)) };
      };
      expect(tmSearchHasChildren(inactive([3, 1]), new Set(), true)).toBe(true);
      expect(tmSearchHasChildren(inactive([3, 0]), new Set(), true)).toBe(false);
      expect(tmSearchInactive(inactive([3, 1]))).toBe(true);
      expect(tmSearchInactive(center(3, null))).toBe(false);
    });

    it('leave out a parent whose children were loaded, even when none came back', () => {
      expect(tmSearchHasChildren(center(2, null, [2, 2]), new Set([2]), false)).toBe(false);
    });
  });

  describe('a collapse through the remembered expansion’s replacement', () => {
    it('finds a row’s loaded descendants, the row left out', () => {
      expect([...tmSearchDescendants(ROWS, [1])].sort((a, b) => Number(a) - Number(b))).toEqual([10, 11, 100]);
      expect([...tmSearchDescendants(ROWS, [11])]).toEqual([]);
    });

    it('leaves out the collapsed row and its loaded descendants, keeping the rest in order', () => {
      expect(tmSearchRemaining([2, 1, 10, 20], [1], ROWS)).toEqual([2, 20]);
    });

    it('keeps an expansion of rows not loaded, which a later visit loads', () => {
      expect(tmSearchRemaining([1, 10, 999], [10], ROWS)).toEqual([1, 999]);
    });

    it('ends on a cycle of parents', () => {
      const rows = [center(5, 6), center(6, 5)];
      expect([...tmSearchDescendants(rows, [5])]).toEqual([6]);
    });
  });

  it('show their rows depth first, descending into the expanded rows only', () => {
    expect(tmSearchVisibleIds(ROWS, new Set([1]))).toEqual([1, 10, 11, 2]);
    expect(tmSearchVisibleIds(ROWS, new Set([1, 10, 2]))).toEqual([1, 10, 100, 11, 2, 20]);
    // A row whose parent is not present shows as a root.
    expect(tmSearchVisibleIds([center(40, 7), center(1, null)], new Set())).toEqual([40, 1]);
  });

  describe('a search tree', () => {
    it('shows the matches, then the ancestors that did not match as context rows', () => {
      const west = center(1, null);
      const jeddah = center(10, 1);
      const riyadh = center(11, 1);
      const { rows, context } = tmSearchTreeRows([jeddah, riyadh], [west]);
      expect(ids(rows)).toEqual([10, 11, 1]);
      expect([...context]).toEqual([1]);
    });

    it('shows a match that is another match’s ancestor as a match', () => {
      const west = center(1, null);
      const { rows, context } = tmSearchTreeRows([west, center(10, 1)], [center(1, null)]);
      expect(ids(rows)).toEqual([1, 10]);
      expect(context.size).toBe(0);
    });

    it('expands every present parent', () => {
      expect([...tmSearchParents([center(10, 1), center(1, null), center(100, 10), center(7, 3)])].sort()).toEqual([1, 10]);
    });
  });

  describe('the cells of a set', () => {
    /**
     * A row set over columns.
     *
     * @param names - The columns' names.
     * @param rows - The rows' cells.
     * @returns The set.
     */
    function set(names: readonly string[], rows: readonly (readonly TmJson[])[]): TmQueryRowSet {
      return { columns: names.map((name) => ({ name, type: 'String', nullable: true, groupingKey: false })), rows };
    }

    it('are the set’s own when its columns agree', () => {
      const children = set(['Id', 'Code'], [[1, 'A']]);
      expect(tmSearchCells(set(['Id', 'Code'], []).columns, children)).toBe(children.rows);
    });

    it('move to their columns’ places by name, a column the set lacks empty', () => {
      const children = set(['code', 'Id'], [['A', 1]]);
      expect(tmSearchCells(set(['Id', 'Code', 'Name'], []).columns, children)).toEqual([[1, 'A', null]]);
    });
  });

  it('bucket the ids a tree read names', () => {
    expect([0, 1, 10, 11].map(tmSearchIdsBucket)).toEqual(['0', '1-10', '1-10', '11+']);
  });
});
