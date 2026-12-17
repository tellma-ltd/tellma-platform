// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDashboardWidgetModel } from '@tellma/core';

import { ɵtmArrowStep, ɵtmSameLayout, ɵtmStepDown, tmMoveWidget, tmResizeWidget } from './tm-dashboard-arrange';

// The editor's layout operations: a move or a resize clamps onto the grid,
// pushes the tiles it lands on down in a cascade and compacts; a move down
// lets the tile below rise over the moved one; a drag's preview starts from
// the layout the drag began with, so dragging back restores every tile; and
// the arrows follow the page's direction.

/**
 * A widget of a test type at a stored box.
 *
 * @param key - The widget's key.
 * @param x - Its first column, 0-based.
 * @param y - Its first row, 0-based.
 * @param w - Its width, in columns.
 * @param h - Its height, in rows.
 * @returns The widget.
 */
function widget(key: string, x: number, y: number, w: number, h: number): TmDashboardWidgetModel {
  return { key, type: 'acme.cash-position', x, y, w, h };
}

/**
 * The boxes of a layout, by key, for terse expectations.
 *
 * @param widgets - The layout.
 * @returns Each tile's `x,y,w,h`.
 */
function boxes(widgets: readonly TmDashboardWidgetModel[]): Record<string, string> {
  return Object.fromEntries(widgets.map((each) => [each.key, `${String(each.x)},${String(each.y)},${String(each.w)},${String(each.h)}`]));
}

describe('tmMoveWidget', () => {
  it('clamps the cell so the tile stays within the twelve columns and the first row', () => {
    expect(boxes(tmMoveWidget([widget('A', 0, 0, 6, 3)], 'A', 10, -5))).toEqual({ A: '6,0,6,3' });
    expect(boxes(tmMoveWidget([widget('A', 0, 0, 6, 3)], 'A', -2, 2000))).toEqual({ A: '0,0,6,3' });
  });

  it('pushes the tile it lands on down below it, and compacts the hole it leaves', () => {
    const layout = [widget('A', 0, 0, 6, 3), widget('B', 6, 0, 6, 3), widget('C', 0, 3, 6, 3)];

    // A joins B's columns: B goes under A, and C rises into A's old place.
    expect(boxes(tmMoveWidget(layout, 'A', 6, 0))).toEqual({ A: '6,0,6,3', B: '6,3,6,3', C: '0,0,6,3' });
  });

  it('lets the tile below rise over a tile moved down onto it', () => {
    const layout = [widget('A', 0, 0, 6, 3), widget('B', 0, 3, 6, 3)];

    expect(boxes(tmMoveWidget(layout, 'A', 0, 3))).toEqual({ A: '0,3,6,3', B: '0,0,6,3' });
  });

  it('keeps the same objects for unchanged tiles, and the same layout for an unknown key', () => {
    const layout = [widget('A', 0, 0, 6, 3), widget('B', 6, 0, 6, 3)];
    const next = tmMoveWidget(layout, 'A', 0, 0);

    expect(next[0]).toBe(layout[0]);
    expect(next[1]).toBe(layout[1]);
    expect(tmMoveWidget(layout, 'Z', 3, 3)).toBe(layout);
  });

  it('restores every pushed tile when a drag previews back at its first cell, since each preview starts from the drag snapshot', () => {
    const snapshot = [widget('A', 0, 0, 6, 3), widget('B', 0, 3, 6, 3), widget('C', 6, 0, 6, 6)];

    // Over A's cell: A and B go down in a cascade.
    const over = tmMoveWidget(snapshot, 'C', 0, 0);
    expect(boxes(over)).toEqual({ A: '0,6,6,3', B: '0,9,6,3', C: '0,0,6,6' });

    // Back at the first cell, from the snapshot: the very layout the drag began with.
    const back = tmMoveWidget(snapshot, 'C', 6, 0);
    expect(ɵtmSameLayout(back, snapshot)).toBe(true);
    back.forEach((each, index) => expect(each).toBe(snapshot[index]));
  });
});

describe('tmResizeWidget', () => {
  it('pushes the tiles a taller tile now covers down in a cascade', () => {
    const layout = [widget('A', 0, 0, 6, 3), widget('B', 0, 3, 6, 3), widget('C', 0, 6, 6, 3)];

    expect(boxes(tmResizeWidget(layout, 'A', 6, 6))).toEqual({ A: '0,0,6,6', B: '0,6,6,3', C: '0,9,6,3' });
  });

  it("clamps the size to the type's minimum and the grid, moving a tile that would run past the last column toward the start", () => {
    expect(boxes(tmResizeWidget([widget('A', 8, 0, 4, 6)], 'A', 6, 6))).toEqual({ A: '6,0,6,6' });
    expect(boxes(tmResizeWidget([widget('A', 0, 0, 6, 9)], 'A', 1, 1, { w: 3, h: 5 }))).toEqual({ A: '0,0,3,5' });
    expect(boxes(tmResizeWidget([widget('A', 0, 0, 6, 9)], 'A', 20, 40))).toEqual({ A: '0,0,12,24' });
  });
});

describe('ɵtmStepDown', () => {
  it('passes the tile below in one step, however tall it is', () => {
    const layout = [widget('A', 0, 0, 6, 3), widget('B', 0, 3, 6, 5)];

    expect(boxes(ɵtmStepDown(layout, 'A'))).toEqual({ A: '0,5,6,3', B: '0,0,6,5' });
  });

  it('returns the same layout for the lowest tile, which cannot go further', () => {
    const layout = [widget('A', 0, 0, 6, 3), widget('B', 0, 3, 6, 3)];

    expect(ɵtmSameLayout(ɵtmStepDown(layout, 'B'), layout)).toBe(true);
  });
});

describe('ɵtmArrowStep', () => {
  it('maps Left and Right to the visual direction in both directions, and ignores other keys', () => {
    expect(ɵtmArrowStep('ArrowUp', false)).toEqual({ dx: 0, dy: -1 });
    expect(ɵtmArrowStep('ArrowDown', true)).toEqual({ dx: 0, dy: 1 });
    expect(ɵtmArrowStep('ArrowLeft', false)).toEqual({ dx: -1, dy: 0 });
    expect(ɵtmArrowStep('ArrowRight', false)).toEqual({ dx: 1, dy: 0 });
    expect(ɵtmArrowStep('ArrowLeft', true)).toEqual({ dx: 1, dy: 0 });
    expect(ɵtmArrowStep('ArrowRight', true)).toEqual({ dx: -1, dy: 0 });
    expect(ɵtmArrowStep('Enter', false)).toBeNull();
  });
});
