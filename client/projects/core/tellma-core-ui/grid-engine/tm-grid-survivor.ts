// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// What the selection's endpoints and the active cell share when the rows or
// the columns under them change: the rule that picks the index a position
// lands on. Not exported from the entry point.

/**
 * Where an old row or column index lands after the rows or the columns
 * changed: its own new index, else that of the nearest one inside the span
 * that survived. On a tie the later one wins, which slid up into the vacated
 * position (the spreadsheet convention on a delete).
 *
 * @param from - The old index.
 * @param low - The span's first old index.
 * @param high - The span's last old index.
 * @param resolve - An old index's new index, or -1 when what it addressed is gone.
 * @returns The new index, or -1 when nothing in the span survived.
 */
export function tmNearestSurvivor(
  from: number,
  low: number,
  high: number,
  resolve: (oldIndex: number) => number,
): number {
  for (let distance = 0; distance <= high - low; distance++) {
    for (const candidate of [from + distance, from - distance]) {
      const index = candidate < low || candidate > high ? -1 : resolve(candidate);
      if (index !== -1) {
        return index;
      }
    }
  }
  return -1;
}
