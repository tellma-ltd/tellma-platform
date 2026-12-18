// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// Element reuse for windowed lists: the data grid's rows, and the pivot's
// rows and columns. The entry point re-exports it under a ɵ name; it is not
// public API.

/**
 * Gives each rendered item the slot that tracks its element.
 *
 * An item keeps its slot while it stays rendered, so its element follows it
 * through a scroll or a data change. An item that enters takes the slot of
 * one that left, the last of them first: the items a scroll brings in at
 * one end take the elements of those that left the other end in mirror
 * order, which lets the list reconcile a scroll in either direction by
 * moving only the elements it re-binds. An item with no slot left to take
 * gets a new one.
 *
 * `retired` names an item whose slot no entering item may take in this
 * render: the one that was active, so a move of the active cell to an item
 * that is just coming in lands on a fresh element and the browser reports
 * the focus change, rather than re-binding the focused element in place.
 *
 * @param keys - The rendered items' keys, in render order.
 * @param previous - Each key's slot from the last render, in that render's order.
 * @param retired - The key whose slot stays out of reuse, if it left.
 * @returns Each rendered key's slot.
 */
export function tmAssignSlots<K>(
  keys: readonly K[],
  previous: ReadonlyMap<K, number>,
  retired: K | null,
): Map<K, number> {
  const rendered = new Set(keys);
  // The slots of the items that left, in the order they were rendered.
  const free: number[] = [];
  let next = 0;
  for (const [key, slot] of previous) {
    next = Math.max(next, slot + 1);
    if (!rendered.has(key) && key !== retired) {
      free.push(slot);
    }
  }
  const slots = new Map<K, number>();
  for (const key of keys) {
    slots.set(key, previous.get(key) ?? free.pop() ?? next++);
  }
  return slots;
}
