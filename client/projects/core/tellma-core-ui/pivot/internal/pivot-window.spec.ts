// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmPivotMember } from '../tm-pivot-types';
import { ɵtmPivotAxis, ɵtmPivotColumns } from './pivot-layout';
import {
  ɵtmPivotHeaderPieces,
  ɵtmPivotPlace,
  ɵtmPivotSegmentKeys,
  ɵtmPivotSegments,
  ɵtmPivotSpan,
  ɵtmPivotWindow,
} from './pivot-window';

/** A segment list as a compact string: `3` for an item, `[3,7)` for a gap. */
function show(segments: ReturnType<typeof ɵtmPivotSegments>): string {
  return segments.map((segment) => (segment.kind === 'item' ? `${segment.index}` : `[${segment.from},${segment.to})`)).join(' ');
}

describe('ɵtmPivotSegments', () => {
  it('renders the window with gaps around it', () => {
    expect(show(ɵtmPivotSegments(3, 6, 10, null))).toBe('[0,3) 3 4 5 [6,10)');
    expect(show(ɵtmPivotSegments(0, 3, 3, null))).toBe('0 1 2');
  });

  it('keeps an outlier rendered before or after the window', () => {
    expect(show(ɵtmPivotSegments(5, 7, 10, 1))).toBe('[0,1) 1 [2,5) 5 6 [7,10)');
    expect(show(ɵtmPivotSegments(2, 4, 10, 9))).toBe('[0,2) 2 3 [4,9) 9');
    expect(show(ɵtmPivotSegments(2, 4, 10, 4))).toBe('[0,2) 2 3 4 [5,10)');
    // An outlier inside the window, or off the axis, adds nothing.
    expect(show(ɵtmPivotSegments(2, 4, 10, 3))).toBe('[0,2) 2 3 [4,10)');
    expect(show(ɵtmPivotSegments(2, 4, 10, 12))).toBe('[0,2) 2 3 [4,10)');
  });

  it('clamps a window past the axis', () => {
    expect(show(ɵtmPivotSegments(8, 20, 10, null))).toBe('[0,8) 8 9');
    expect(show(ɵtmPivotSegments(0, 0, 0, null))).toBe('');
  });
});

describe('ɵtmPivotSpan', () => {
  it('keeps its length from its start', () => {
    expect(ɵtmPivotSpan(3, 5, 100)).toEqual({ start: 3, end: 8 });
    expect(ɵtmPivotSpan(0, 5, 100)).toEqual({ start: 0, end: 5 });
  });

  it('reaches back at the axis’ end, so it keeps its length', () => {
    expect(ɵtmPivotSpan(97, 5, 100)).toEqual({ start: 95, end: 100 });
    expect(ɵtmPivotSpan(120, 5, 100)).toEqual({ start: 95, end: 100 });
  });

  it('holds the whole axis when the axis is shorter', () => {
    expect(ɵtmPivotSpan(2, 5, 3)).toEqual({ start: 0, end: 3 });
    expect(ɵtmPivotSpan(0, 5, 0)).toEqual({ start: 0, end: 0 });
  });
});

describe('ɵtmPivotSegmentKeys', () => {
  /** Item `i` holds lane `100 + i`. */
  const lane = (index: number): number => 100 + index;

  it('keys an item by its lane and a gap by its place', () => {
    expect(ɵtmPivotSegmentKeys(ɵtmPivotSegments(3, 5, 10, null), 'r', lane)).toEqual([
      'gl',
      'r103',
      'r104',
      'gt',
    ]);
    expect(ɵtmPivotSegmentKeys(ɵtmPivotSegments(5, 7, 10, 1), 'c', lane)).toEqual([
      'gl',
      'c101',
      'gm',
      'c105',
      'c106',
      'gt',
    ]);
  });

  it('keys the gap between the outlier and the window as between, wherever it starts', () => {
    // The outlier first on the axis: no gap before it, so the next gap is the one between.
    expect(ɵtmPivotSegmentKeys(ɵtmPivotSegments(5, 7, 10, 0), 'r', lane)).toEqual([
      'r100',
      'gm',
      'r105',
      'r106',
      'gt',
    ]);
    expect(ɵtmPivotSegmentKeys(ɵtmPivotSegments(0, 2, 10, 9), 'r', lane)).toEqual([
      'r100',
      'r101',
      'gm',
      'r109',
    ]);
  });
});

describe('ɵtmPivotWindow', () => {
  /**
   * The window over 300 items of 10 px at an offset, ten of them in view: its 19 items hold those,
   * a part item and four more each side.
   */
  const start = (scrollOffset: number, from?: number): number => {
    const axis = { scrollOffset, viewportSize: 100, itemSize: 10, itemCount: 300, overscan: 4 };
    const window = ɵtmPivotWindow(axis, from);
    expect(window.end - window.start).toBe(19);
    return window.start;
  };

  it('has the overscan on both sides at rest, as far as the axis goes', () => {
    expect(start(500)).toBe(46);
    expect(start(20)).toBe(0);
    expect(start(2900)).toBe(281);
  });

  it('moves in a scroll’s own frame only as far as the visible items need', () => {
    // It stood at 46–64. Items 58–67 show: three more after it than it had.
    expect(start(580, 500)).toBe(49);
    // Items 42–51 show: four more before it.
    expect(start(420, 500)).toBe(42);
    // A part item shows at each edge: 57 and 67.
    expect(start(575, 500)).toBe(49);
  });

  it('stays where it stood while it covers the visible items', () => {
    expect(start(530, 500)).toBe(46);
    expect(start(470, 500)).toBe(46);
    expect(start(0, 20)).toBe(0);
    expect(start(50, 0)).toBe(0);
    expect(start(2850, 2900)).toBe(281);
  });

  it('takes the whole window at once when a jump keeps none of it', () => {
    expect(start(2000, 500)).toBe(196);
    expect(start(0, 500)).toBe(0);
    // One item short of that, it still moves only as far as it must.
    expect(start(680, 500)).toBe(59);
  });
});

describe('ɵtmPivotPlace', () => {
  const segments = ɵtmPivotSegments(4, 6, 10, 1);

  it('spans a range from its first rendered column to its last, inner gaps included', () => {
    // Segments: [0,1) 1 [2,4) 4 5 [6,10).
    expect(ɵtmPivotPlace(segments, 0, 10)).toEqual({ first: 1, span: 4 });
    expect(ɵtmPivotPlace(segments, 4, 5)).toEqual({ first: 3, span: 1 });
    expect(ɵtmPivotPlace(segments, 6, 10)).toBeNull();
  });
});

describe('ɵtmPivotHeaderPieces', () => {
  // Two first-level members of four children each, both expanded, then the total.
  const members: TmPivotMember[] = [{ id: 0, parent: null, kind: 'total', label: 'Total' }];
  for (const parent of [1, 2]) {
    members.push({ id: parent, parent: 0, kind: 'member', label: `P${parent}` });
    for (let child = 1; child <= 4; child++) {
      members.push({ id: parent * 10 + child, parent, kind: 'member', label: `C${parent}${child}` });
    }
  }
  const columns = ɵtmPivotColumns(ɵtmPivotAxis(members), new Set([1, 2]), 1, 0);

  it('places every header over a full window', () => {
    const pieces = ɵtmPivotHeaderPieces(columns, ɵtmPivotSegments(0, columns.dataCount, columns.dataCount, null));
    expect(pieces[0].map((piece) => (piece.kind === 'cell' ? piece.cell.key : '_'))).toEqual([
      'g1',
      's1',
      'g2',
      's2',
      't',
    ]);
    // The second row holds the children; the subtotals and the total span down into it.
    expect(pieces[1].map((piece) => (piece.kind === 'cell' ? piece.cell.key : '_'))).toEqual([
      'm11',
      'm12',
      'm13',
      'm14',
      'm21',
      'm22',
      'm23',
      'm24',
    ]);
  });

  it('fills unrendered columns with spacers, so each row adds up to the same table columns', () => {
    // Slots: 11 12 13 14 1+ 21 22 23 24 2+ 0; window 6–8, the active column 0.
    const segments = ɵtmPivotSegments(6, 8, columns.dataCount, 0);
    const pieces = ɵtmPivotHeaderPieces(columns, segments);
    const rows = pieces.map((row) =>
      row.map((piece) => (piece.kind === 'cell' ? `${piece.cell.key}:${piece.placement.span}` : `_:${piece.placement.span}`)),
    );
    // Segments: 0 [1,6) 6 7 [8,11).
    expect(rows[0]).toEqual(['g1:1', '_:1', 'g2:2', '_:1']);
    expect(rows[1]).toEqual(['m11:1', '_:1', 'm22:1', 'm23:1', '_:1']);
    for (const row of pieces) {
      expect(row.reduce((sum, piece) => sum + piece.placement.span, 0)).toBe(segments.length);
    }
  });
});
