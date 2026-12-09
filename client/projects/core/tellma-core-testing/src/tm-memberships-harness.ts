// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness } from '@angular/cdk/testing';
import { TmDateTimeFieldHarness, TmGridCellHarness, type TmGridEditorPopupHarness, TmGridHarness, TmSegmentedHarness } from '@tellma/core-ui-testing';

// The harness of @tellma/core/admin's `tm-user-memberships`: a user's role
// memberships as a tm-grid of Role, Period and Notes, the hint under it,
// and the Period column's window editor, a popup pane of segments and
// date-time fields. The grid itself is driven through the component
// library's grid harness.

/** The Period column's index among the grid's columns. */
const PERIOD = 1;

/** The window editor's choice of how the window is bounded. */
export type TmMembershipWindowChoice = 'Permanent' | 'Time-limited';

/** A cell that shows an error, by its row and column index. */
export interface TmMembershipErrorCell {
  /** The row's index. */
  readonly row: number;
  /** The column's index: 0 Role, 1 Period, 2 Notes. */
  readonly col: number;
}

/**
 * Harness for the Period column's window editor, in its popup pane: the
 * Permanent or Time-limited choice, then Starts and Ends, each a set of
 * segments with a date-time field for a chosen instant.
 */
export class TmMembershipWindowEditorHarness extends ComponentHarness {
  /** The selector for the window editor. */
  static hostSelector = 'tm-membership-window-editor';

  /** The segment groups: the choice, then Starts and Ends when time-limited. */
  readonly #groups = this.locatorForAll(TmSegmentedHarness);

  /** Chooses Permanent or Time-limited. */
  async choose(choice: TmMembershipWindowChoice): Promise<void> {
    const [group] = await this.#groups();
    await group!.check(choice);
  }

  /** The checked choice's label: Permanent or Time-limited. */
  async getChoice(): Promise<string | null> {
    const [group] = await this.#groups();
    return group!.getCheckedLabel();
  }

  /** Chooses how the window starts, by the segment's label: "Now" or "Date and time". */
  async startBy(label: string): Promise<void> {
    await (await this.#group(1)).check(label);
  }

  /** Chooses how the window ends, by the segment's label: a duration, such as "4 hours", or "Custom". */
  async endBy(label: string): Promise<void> {
    await (await this.#group(2)).check(label);
  }

  /** The checked Starts and Ends labels; `null` for a group that does not show. */
  async getBounds(): Promise<{ readonly starts: string | null; readonly ends: string | null }> {
    const groups = await this.#groups();
    return { starts: (await groups[1]?.getCheckedLabel()) ?? null, ends: (await groups[2]?.getCheckedLabel()) ?? null };
  }

  /** The date-time fields that show: the start's when it is chosen at one, then the end's when Custom. */
  async getDateTimeFields(): Promise<TmDateTimeFieldHarness[]> {
    return this.locatorForAll(TmDateTimeFieldHarness)();
  }

  /**
   * A segment group by its place.
   *
   * @param index - 1 for Starts, 2 for Ends.
   * @returns The group.
   */
  async #group(index: number): Promise<TmSegmentedHarness> {
    const group = (await this.#groups())[index];
    if (group === undefined) {
      throw new Error('The window is not time-limited: choose Time-limited first.');
    }
    return group;
  }
}

/** Harness for a `tm-user-memberships`: its grid, the Period texts, the cells in error, the window editor and the hint. */
export class TmMembershipsHarness extends ComponentHarness {
  /** The selector for a `tm-user-memberships`. */
  static hostSelector = 'tm-user-memberships';

  /** The memberships' grid. */
  async getGrid(): Promise<TmGridHarness> {
    return this.locatorFor(TmGridHarness)();
  }

  /** The number of memberships, without the header row and the placeholder row. */
  async getRowCount(): Promise<number> {
    const grid = await this.getGrid();
    // The grid's row count holds the header row, and the placeholder row while the grid adds rows.
    const rows = (await grid.getRowCount()) - 1;
    return (await grid.hasPlaceholderRow()) ? rows - 1 : rows;
  }

  /** Each membership's Period text, in row order. */
  async getPeriods(): Promise<string[]> {
    const grid = await this.getGrid();
    const count = await this.getRowCount();
    return Promise.all(Array.from({ length: count }, (_, row) => grid.getCellText(row, PERIOD)));
  }

  /** The cells that show an error, in row and column order. */
  async getErrorCells(): Promise<TmMembershipErrorCell[]> {
    const cells = await this.locatorForAll(TmGridCellHarness)();
    const found: TmMembershipErrorCell[] = [];
    for (const cell of cells) {
      if (await (await cell.host()).hasClass('tm-grid__cell--error')) {
        found.push({ row: await cell.getRowIndex(), col: await cell.getColIndex() });
      }
    }
    return found;
  }

  /**
   * Opens a row's Period editor: on a cell that edits, the window editor in its pane.
   *
   * @param row - The row's index; the row past the last membership is the placeholder row.
   * @param via - The opening key: Enter, or F2, which opens a read-only cell's pane read-only.
   * @returns The pane.
   */
  async openPeriod(row: number, via: 'enter' | 'f2' = 'enter'): Promise<TmGridEditorPopupHarness> {
    const grid = await this.getGrid();
    await grid.openEditor(row, PERIOD, via);
    const pane = await grid.getEditorPopup();
    if (pane === null) {
      throw new Error(`Row ${row}'s Period editor did not open.`);
    }
    return pane;
  }

  /** The open window editor; throws while none is open. */
  async getWindowEditor(): Promise<TmMembershipWindowEditorHarness> {
    return this.locatorFor(TmMembershipWindowEditorHarness)();
  }

  /** The hint under the grid. */
  async getHint(): Promise<string> {
    return (await (await this.locatorFor('.tm-user-memberships__hint')()).text()).trim();
  }
}
