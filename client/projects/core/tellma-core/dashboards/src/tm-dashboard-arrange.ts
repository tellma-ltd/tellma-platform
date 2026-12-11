// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDashboardWidgetModel, TmWidgetSize } from '@tellma/core';

// The editor's layout operations (spec 0035 §13.3): a move or a resize
// clamps its tile into the grid (12 columns, rows 0 to 1,000, 1 to 24 rows
// tall, the type's minimum size), pushes every tile it overlaps down below
// it, cascading, then compacts the whole layout as the grid does (§8.2 rule
// 1), so what the editor shows is what Save sends. A move down onto a tile
// first lets that tile rise above the moved one when it fits there, so a
// tile can pass the one below it: a push-down alone would compact both back
// where they were. The functions are pure and keep the widgets' order, so
// the editor's key list stays parallel to the rows. They ship with the
// editor's chunk, never with the grid.

/** The grid's columns. */
const COLUMNS = 12;

/** The last row a tile may start on, as the server checks it. */
const MAX_ROW = 1000;

/** The tallest a tile may be, in rows, as the server checks it. */
const MAX_HEIGHT = 24;

/** A tile's box while the layout is arranged: 0-based cells. */
interface TmBox {
  /** The tile's key. */
  readonly key: string;
  /** Its first column. */
  x: number;
  /** Its first row. */
  y: number;
  /** Its width, in columns. */
  w: number;
  /** Its height, in rows. */
  h: number;
}

/** What a keyboard arrow does to a tile: the cells it moves or grows by. */
export interface TmArrowStep {
  /** The change of the column, or of the width: +1 toward the inline end. */
  readonly dx: number;
  /** The change of the row, or of the height: +1 downward. */
  readonly dy: number;
}

/**
 * A whole number within bounds; anything else is the lower bound.
 *
 * @param value - The value.
 * @param min - The lower bound.
 * @param max - The upper bound.
 * @returns The value, clamped.
 */
function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(Math.max(Math.trunc(value), min), max) : min;
}

/**
 * Whether two boxes share a cell.
 *
 * @param a - One box.
 * @param b - The other.
 * @returns Whether they overlap.
 */
function overlaps(a: TmBox, b: TmBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Places one tile at a new box and arranges the rest around it: the tiles
 * it lands on from above rise over it when they fit there (a move down
 * only), every other tile it overlaps moves down below it, cascading in
 * `(y, x)` order, and the whole layout then compacts.
 *
 * @param widgets - The layout.
 * @param target - The tile's new box.
 * @param rise - Whether a tile the target lands on may rise above it.
 * @returns The layout, in the given order; a widget whose box is unchanged is the same object.
 */
function arrange(widgets: readonly TmDashboardWidgetModel[], target: TmBox, rise: boolean): readonly TmDashboardWidgetModel[] {
  const boxes: TmBox[] = widgets.map((widget) => (widget.key === target.key ? { ...target } : { key: widget.key, x: widget.x, y: widget.y, w: widget.w, h: widget.h }));
  const moved = boxes.find((box) => box.key === target.key);
  if (moved === undefined) {
    return widgets;
  }

  // --- The target first; then each tile it lands on from above, over it when that spot is free ---
  const settled: TmBox[] = [moved];
  if (rise) {
    for (const box of boxes) {
      if (box === moved || !overlaps(box, moved)) {
        continue;
      }
      const over = { ...box, y: moved.y - box.h };
      if (over.y >= 0 && !boxes.some((other) => other !== box && overlaps(over, other))) {
        box.y = over.y;
        settled.push(box);
      }
    }
  }

  // --- The push: in (y, x) order, each other tile moves below every settled tile it overlaps ---
  const rest = boxes.filter((box) => !settled.includes(box)).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const box of rest) {
    for (let hit = settled.find((other) => overlaps(other, box)); hit !== undefined; hit = settled.find((other) => overlaps(other, box))) {
      box.y = hit.y + hit.h;
    }
    settled.push(box);
  }

  // --- Compaction: in (y, x) order each tile rises while the row above is free in its columns ---
  const placed: TmBox[] = [];
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    while (box.y > 0 && !placed.some((other) => overlaps(other, { ...box, y: box.y - 1 }))) {
      box.y--;
    }
    placed.push(box);
  }

  // --- The widgets in their order, each changed one copied with its new box ---
  return widgets.map((widget, index) => {
    const box = boxes[index]!;
    return box.x === widget.x && box.y === widget.y && box.w === widget.w && box.h === widget.h ? widget : { ...widget, x: box.x, y: box.y, w: box.w, h: box.h };
  });
}

/**
 * Moves a tile to a cell: the cell is clamped so the tile stays within the
 * 12 columns and the rows, the tiles it overlaps are pushed down below it
 * (cascading), and the layout compacts. Moving down onto a tile lets that
 * tile rise above the moved one when it fits there.
 *
 * @param widgets - The layout, in any order.
 * @param key - The tile's key.
 * @param x - The column to move to, 0-based.
 * @param y - The row to move to, 0-based.
 * @returns The layout in the same order; the layout itself when no tile has the key.
 *
 * @example
 * ```ts
 * const next = tmMoveWidget(widgets, 'w42', 6, 0);
 * details.update((model) => withBoxes(model, next));
 * ```
 */
export function tmMoveWidget(widgets: readonly TmDashboardWidgetModel[], key: string, x: number, y: number): readonly TmDashboardWidgetModel[] {
  const widget = widgets.find((candidate) => candidate.key === key);
  if (widget === undefined) {
    return widgets;
  }
  const w = clamp(widget.w, 1, COLUMNS);
  const row = clamp(y, 0, MAX_ROW);
  return arrange(widgets, { key, x: clamp(x, 0, COLUMNS - w), y: row, w, h: clamp(widget.h, 1, MAX_HEIGHT) }, row > widget.y);
}

/**
 * Resizes a tile: the size is clamped to the type's minimum, the 12
 * columns and the tallest tile, and a tile that would run past the last
 * column moves toward the start to fit; the tiles it then overlaps are
 * pushed down below it (cascading), and the layout compacts.
 *
 * @param widgets - The layout, in any order.
 * @param key - The tile's key.
 * @param w - The width to take, in columns.
 * @param h - The height to take, in rows.
 * @param minSize - The type's minimum size; one cell by default.
 * @returns The layout in the same order; the layout itself when no tile has the key.
 *
 * @example
 * ```ts
 * const next = tmResizeWidget(widgets, 'w42', 12, 9, { w: 3, h: 5 });
 * ```
 */
export function tmResizeWidget(
  widgets: readonly TmDashboardWidgetModel[],
  key: string,
  w: number,
  h: number,
  minSize: TmWidgetSize = { w: 1, h: 1 },
): readonly TmDashboardWidgetModel[] {
  const widget = widgets.find((candidate) => candidate.key === key);
  if (widget === undefined) {
    return widgets;
  }
  const width = clamp(w, Math.min(Math.max(minSize.w, 1), COLUMNS), COLUMNS);
  const height = clamp(h, Math.min(Math.max(minSize.h, 1), MAX_HEIGHT), MAX_HEIGHT);
  return arrange(widgets, { key, x: Math.min(clamp(widget.x, 0, COLUMNS - 1), COLUMNS - width), y: clamp(widget.y, 0, MAX_ROW), w: width, h: height }, false);
}

/**
 * What an arrow key does on a tile's grip: Up and Down change the row (or,
 * with Shift, the height); Left and Right follow the visual direction, so
 * in a right-to-left page Left is the inline end. Internal: the editor
 * reads its keys through it.
 *
 * @param key - The key, as `KeyboardEvent.key` names it.
 * @param rtl - Whether the page is right to left.
 * @returns The step; `null` for any other key.
 */
export function ɵtmArrowStep(key: string, rtl: boolean): TmArrowStep | null {
  switch (key) {
    case 'ArrowUp':
      return { dx: 0, dy: -1 };
    case 'ArrowDown':
      return { dx: 0, dy: 1 };
    case 'ArrowLeft':
      return { dx: rtl ? 1 : -1, dy: 0 };
    case 'ArrowRight':
      return { dx: rtl ? -1 : 1, dy: 0 };
    default:
      return null;
  }
}

/**
 * Whether two layouts put every tile in the same box. Internal: a step that
 * changes nothing announces that the tile cannot move further.
 *
 * @param a - One layout.
 * @param b - The other, in the same order.
 * @returns Whether they agree.
 */
export function ɵtmSameLayout(a: readonly TmDashboardWidgetModel[], b: readonly TmDashboardWidgetModel[]): boolean {
  return a.length === b.length && a.every((widget, index) => {
    const other = b[index]!;
    return widget.x === other.x && widget.y === other.y && widget.w === other.w && widget.h === other.h;
  });
}

/**
 * Moves a tile one step down: the first row below it that changes the
 * layout, since a tile can only pass the one below once it reaches that
 * tile's height. Internal: the keyboard's Down and the menu's Move down.
 *
 * @param widgets - The layout.
 * @param key - The tile's key.
 * @returns The layout; the same layout when the tile cannot move down.
 */
export function ɵtmStepDown(widgets: readonly TmDashboardWidgetModel[], key: string): readonly TmDashboardWidgetModel[] {
  const widget = widgets.find((candidate) => candidate.key === key);
  if (widget === undefined) {
    return widgets;
  }
  // No tile starts further down than the lowest bottom, so the search ends there.
  const bottom = Math.max(...widgets.map((candidate) => candidate.y + candidate.h));
  for (let y = widget.y + 1; y <= bottom; y++) {
    const next = tmMoveWidget(widgets, key, widget.x, y);
    if (!ɵtmSameLayout(next, widgets)) {
      return next;
    }
  }
  return widgets;
}
