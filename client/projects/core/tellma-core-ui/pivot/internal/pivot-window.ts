// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmComputeAxisWindow, type TmAxisWindowArgs } from '@tellma/core-ui/grid-engine';

import type { ɵTmPivotColumns, ɵTmPivotHeaderCell } from './pivot-layout';

/**
 * One rendered stretch of an axis: an item, or a gap standing in for the
 * unrendered items between two rendered ones.
 */
export type ɵTmPivotSegment =
  | { readonly kind: 'item'; readonly index: number }
  | { readonly kind: 'gap'; readonly from: number; readonly to: number };

/**
 * A window of a fixed length over an axis of `count` items, from `start`
 * where it can: at the axis' end it reaches back so it keeps its length.
 * A window whose length changed from one render to the next would create
 * or destroy a row or column element where a re-bind does.
 */
export function ɵtmPivotSpan(
  start: number,
  length: number,
  count: number,
): { readonly start: number; readonly end: number } {
  const from = Math.max(0, Math.min(start, count - length));
  return { start: from, end: Math.min(count, from + length) };
}

/**
 * The window over a scrolled axis, of a fixed length: as many items as the
 * viewport can show, one more for the part items at its edges, and the
 * overscan each side, whatever the offset's alignment.
 *
 * In the frame of the scroll that came from the offset `from`, the window
 * moves from where it stood only as far as the items now visible need, so
 * the frame re-binds no overscan item. A jump that keeps no item re-binds
 * the whole window either way, so it takes its overscan at once.
 */
export function ɵtmPivotWindow(
  axis: TmAxisWindowArgs,
  from?: number,
): { readonly start: number; readonly end: number } {
  const shown = axis.viewportSize / axis.itemSize;
  const length = Math.ceil(shown) + 1 + 2 * axis.overscan;
  let { start } = tmComputeAxisWindow(axis);
  if (from !== undefined) {
    const stood = tmComputeAxisWindow({ ...axis, scrollOffset: from }).start;
    if (Math.abs(start - stood) < length) {
      const first = axis.scrollOffset / axis.itemSize;
      start = Math.max(Math.ceil(first + shown) - length, Math.min(stood, Math.floor(first)));
    }
  }
  return ɵtmPivotSpan(start, length, axis.itemCount);
}

/**
 * Each segment's track key: an item's is its lane under `prefix`, so a
 * row or column keeps its element while it stays rendered; a gap's is its
 * place, `gl` before every item, `gt` after every item and `gm` between
 * two (there is at most one: between the outlier and the window), so a
 * gap never takes another gap's element because its offsets moved.
 */
export function ɵtmPivotSegmentKeys(
  segments: readonly ɵTmPivotSegment[],
  prefix: string,
  laneOf: (index: number) => number,
): readonly string[] {
  const last = segments.length - 1;
  return segments.map((segment, position) => {
    if (segment.kind === 'item') {
      return `${prefix}${laneOf(segment.index)}`;
    }
    return position === 0 ? 'gl' : position === last ? 'gt' : 'gm';
  });
}

/**
 * The rendered stretches of an axis of `count` items: the window
 * `[start, end)`, plus one outlier kept rendered outside it (the active
 * row or column, so focus never lands on a removed element), with a gap
 * for every unrendered run between and around them.
 */
export function ɵtmPivotSegments(
  start: number,
  end: number,
  count: number,
  outlier: number | null,
): readonly ɵTmPivotSegment[] {
  const first = Math.max(0, Math.min(start, count));
  const last = Math.max(first, Math.min(end, count));
  const indices: number[] = [];
  if (outlier !== null && outlier >= 0 && outlier < count && (outlier < first || outlier >= last)) {
    indices.push(outlier);
  }
  const segments: ɵTmPivotSegment[] = [];
  let cursor = 0;
  /** Appends the gap before `index`, then the item. */
  const push = (index: number): void => {
    if (index > cursor) {
      segments.push({ kind: 'gap', from: cursor, to: index });
    }
    segments.push({ kind: 'item', index });
    cursor = index + 1;
  };
  if (indices.length === 1 && indices[0] < first) {
    push(indices[0]);
  }
  for (let index = first; index < last; index++) {
    push(index);
  }
  if (indices.length === 1 && indices[0] >= last) {
    push(indices[0]);
  }
  if (cursor < count) {
    segments.push({ kind: 'gap', from: cursor, to: count });
  }
  return segments;
}

/** Where a header cell sits among the rendered data columns: its first segment and the segments it spans. */
export interface ɵTmPivotPlacement {
  /** The first segment it occupies. */
  readonly first: number;
  /** How many segments it spans, inner gaps included. */
  readonly span: number;
}

/**
 * Places a range of data columns `[start, end)` over the rendered
 * segments: from the first rendered column in the range to the last, with
 * the gaps between them. `null` when no column of the range renders.
 */
export function ɵtmPivotPlace(
  segments: readonly ɵTmPivotSegment[],
  start: number,
  end: number,
): ɵTmPivotPlacement | null {
  let first = -1;
  let last = -1;
  for (let position = 0; position < segments.length; position++) {
    const segment = segments[position];
    if (segment.kind === 'item' && segment.index >= start && segment.index < end) {
      if (first === -1) {
        first = position;
      }
      last = position;
    }
  }
  return first === -1 ? null : { first, span: last - first + 1 };
}

/** A header cell placed in one header row, or a spacer filling segments no cell occupies there. */
export type ɵTmPivotHeaderPiece =
  | {
      readonly kind: 'cell';
      readonly cell: ɵTmPivotHeaderCell;
      readonly placement: ɵTmPivotPlacement;
    }
  | { readonly kind: 'spacer'; readonly placement: ɵTmPivotPlacement };

/**
 * The header rows' data-side pieces, row by row: the cells that start on
 * the row, placed over the rendered segments, and a spacer for each run of
 * segments that no cell occupies on that row (one started on an earlier
 * row and spanning down occupies it too, and is not repeated).
 */
export function ɵtmPivotHeaderPieces(
  columns: ɵTmPivotColumns,
  segments: readonly ɵTmPivotSegment[],
): readonly (readonly ɵTmPivotHeaderPiece[])[] {
  const rows: ɵTmPivotHeaderPiece[][] = [];
  for (let row = 0; row < columns.headerRows; row++) {
    const occupied = new Uint8Array(segments.length);
    const starting: ɵTmPivotHeaderPiece[] = [];
    for (const cell of columns.rowCells[row]) {
      const placement = ɵtmPivotPlace(segments, cell.start, cell.end);
      if (placement === null) {
        continue;
      }
      occupied.fill(1, placement.first, placement.first + placement.span);
      if (cell.row === row) {
        starting.push({ kind: 'cell', cell, placement });
      }
    }
    // Spacers fill each unoccupied run, so every row adds up to the same
    // table columns.
    const pieces: ɵTmPivotHeaderPiece[] = [];
    let next = 0;
    let position = 0;
    while (position < segments.length) {
      if (occupied[position] === 1) {
        while (next < starting.length && starting[next].placement.first <= position) {
          pieces.push(starting[next++]);
        }
        position++;
        continue;
      }
      const from = position;
      while (position < segments.length && occupied[position] === 0) {
        position++;
      }
      pieces.push({ kind: 'spacer', placement: { first: from, span: position - from } });
    }
    while (next < starting.length) {
      pieces.push(starting[next++]);
    }
    rows.push(pieces);
  }
  return rows;
}
