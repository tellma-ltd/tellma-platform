// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate, TestKey } from '@angular/cdk/testing';
import { TmButtonHarness, TmGridCellHarness, type TmGridEditorPopupHarness, TmGridHarness } from '@tellma/core-ui-testing';

import { TmExpressionEditorHarness } from './tm-expression-editor-harness';

// The harnesses of @tellma/core/admin's role page: `tm-role-permissions`, a
// role's permissions as a tm-grid of a status marker (drawn only while
// some row has one), Resource, Action, Filter and Notes, with a "Who has this" link at each row's end, a
// banner over the permissions that grant nothing, and a filter's review and
// confirmation in the Filter pane; and `tm-role-members`,
// the role's members as a read-only grid with its search and lines. The
// grids themselves are driven through the component library's grid harness.

/** A column of the permissions grid. */
export type TmPermissionsColumn = 'status' | 'resource' | 'action' | 'filter' | 'notes';

/** The columns of the permissions grid, in their order while the status column is drawn. */
const COLUMNS: readonly TmPermissionsColumn[] = ['status', 'resource', 'action', 'filter', 'notes'];

/**
 * The selector of a rendered body cell.
 *
 * @param row - The row's index.
 * @param col - The column's index.
 * @returns The selector.
 */
function cellAt(row: number, col: number): string {
  return `[role="gridcell"][data-tm-cell][data-row="${row}"][data-col="${col}"]`;
}

/** The selector of a choice's label in an open picker's panel. */
const CHOICE_LABEL = '.tm-option__row .tm-permission-choice-editor__label';

/** A permissions cell that shows an error, by its row index and column. */
export interface TmPermissionErrorCell {
  /** The row's index. */
  readonly row: number;
  /** The column. */
  readonly column: TmPermissionsColumn;
}

/** Harness for a `tm-role-permissions`: its grid, the status markers, the banner, the pickers, the Filter pane and the row-end links. */
export class TmPermissionsEditorHarness extends ComponentHarness {
  /** The selector for a `tm-role-permissions`. */
  static hostSelector = 'tm-role-permissions';

  /** The permissions' grid. */
  async getGrid(): Promise<TmGridHarness> {
    return this.locatorFor(TmGridHarness)();
  }

  /** The number of permissions, without the header row and the placeholder row. */
  async getRowCount(): Promise<number> {
    const grid = await this.getGrid();
    // The grid's row count holds the header row, and the placeholder row while the grid adds rows.
    const rows = (await grid.getRowCount()) - 1;
    return (await grid.hasPlaceholderRow()) ? rows - 1 : rows;
  }

  /**
   * A cell's text.
   *
   * @param row - The row's index.
   * @param column - The column.
   * @returns The text, trimmed.
   */
  async getCellText(row: number, column: TmPermissionsColumn): Promise<string> {
    return (await (await this.getGrid()).getCellText(row, await this.#index(column))).trim();
  }

  /**
   * A row's status: the marker's text, why the row grants nothing or what is wrong with it.
   *
   * @param row - The row's index.
   * @returns The text, or `null` when the row shows no marker.
   */
  async getStatus(row: number): Promise<string | null> {
    const marker = await this.locatorForOptional(`${cellAt(row, await this.#index('status'))} .tm-role-permissions__marker tm-icon`)();
    return marker === null ? null : ((await marker.getAttribute('aria-label')) ?? (await marker.text())).trim();
  }

  /**
   * Whether a row's marker is an error of its own, rather than a stored problem.
   *
   * @param row - The row's index.
   * @returns Whether it is.
   */
  async isStatusError(row: number): Promise<boolean> {
    const marker = await this.locatorForOptional(`${cellAt(row, await this.#index('status'))} .tm-role-permissions__marker`)();
    return marker !== null && (await marker.hasClass('tm-role-permissions__marker--error'));
  }

  /** The banner over the permissions that grant nothing, or `null` when none shows. */
  async getDriftBanner(): Promise<string | null> {
    const banner = await this.locatorForOptional('tm-alert .tm-role-permissions__drift')();
    return banner === null ? null : (await banner.text()).trim();
  }

  /**
   * Whether a row's pair needs identity confirmation, by the glyph in its Action cell.
   *
   * @param row - The row's index.
   * @returns Whether it does.
   */
  async isSensitive(row: number): Promise<boolean> {
    return (await this.locatorForOptional(`${cellAt(row, await this.#index('action'))} .tm-role-permissions__sensitive`)()) !== null;
  }

  /** The cells that show an error, in row and column order. */
  async getErrorCells(): Promise<TmPermissionErrorCell[]> {
    // Without the status column, the columns after it move one place back.
    const names = (await this.#statusShown()) ? COLUMNS : COLUMNS.slice(1);
    const cells = await this.locatorForAll(TmGridCellHarness)();
    const found: TmPermissionErrorCell[] = [];
    for (const cell of cells) {
      if (await (await cell.host()).hasClass('tm-grid__cell--error')) {
        found.push({ row: await cell.getRowIndex(), column: names[await cell.getColIndex()]! });
      }
    }
    return found;
  }

  /**
   * Whether a cell is read-only.
   *
   * @param row - The row's index.
   * @param column - The column.
   * @returns Whether it is.
   */
  async isReadonly(row: number, column: TmPermissionsColumn): Promise<boolean> {
    const cell = await this.locatorFor(cellAt(row, await this.#index(column)))();
    return (await cell.getAttribute('aria-readonly')) === 'true';
  }

  /**
   * Opens a Resource or Action cell's picker and lists its choices, as their labels read.
   *
   * @param row - The row's index; the row past the last permission is the placeholder row.
   * @param column - `resource` or `action`.
   * @returns The choices, with whether each is disabled.
   */
  async getChoices(row: number, column: 'resource' | 'action'): Promise<{ readonly label: string; readonly disabled: boolean }[]> {
    await (await this.getGrid()).openEditor(row, await this.#index(column), 'enter');
    const root = this.documentRootLocatorFactory();
    const rows = await root.locatorForAll('.tm-option__row')();
    const labels = await root.locatorForAll(CHOICE_LABEL)();
    const choices = await Promise.all(
      rows.map(async (option, index) => ({
        label: (await labels[index]!.text()).trim(),
        disabled: (await option.getAttribute('aria-disabled')) === 'true',
      })),
    );
    await (await this.getGrid()).pressKeys(TestKey.ESCAPE);
    return choices;
  }

  /**
   * Picks a Resource or Action by its label, which commits the cell.
   *
   * @param row - The row's index; the row past the last permission is the placeholder row.
   * @param column - `resource` or `action`.
   * @param label - The choice's label, such as "Customers" or "All actions".
   */
  async pick(row: number, column: 'resource' | 'action', label: string): Promise<void> {
    await (await this.getGrid()).openEditor(row, await this.#index(column), 'enter');
    for (const choice of await this.documentRootLocatorFactory().locatorForAll(CHOICE_LABEL)()) {
      if ((await choice.text()).trim() === label) {
        await choice.click();
        return;
      }
    }
    throw new Error(`Row ${row}'s ${column} picker offers no "${label}".`);
  }

  /**
   * Opens a row's Filter pane: on a cell that edits, the expression editor; on a read-only one, with F2, its read-only view.
   *
   * @param row - The row's index.
   * @param via - The opening key: Enter, or F2, which opens a read-only cell's pane read-only.
   * @returns The pane.
   */
  async openFilter(row: number, via: 'enter' | 'f2' = 'enter'): Promise<TmGridEditorPopupHarness> {
    const grid = await this.getGrid();
    await grid.openEditor(row, await this.#index('filter'), via);
    const pane = await grid.getEditorPopup();
    if (pane === null) {
      throw new Error(`Row ${row}'s Filter pane did not open.`);
    }
    return pane;
  }

  /** The open Filter pane, or `null` while none is open. */
  async getFilterPane(): Promise<TmGridEditorPopupHarness | null> {
    return (await this.getGrid()).getEditorPopup();
  }

  /** The open Filter pane's expression editor; throws while none is open. */
  async getFilterEditor(): Promise<TmExpressionEditorHarness> {
    return this.locatorFor(TmExpressionEditorHarness)();
  }

  /** The open Filter pane's hint: what the filter covers. */
  async getFilterHint(): Promise<string> {
    return (await (await this.locatorFor('.tm-permission-filter-editor__hint')()).text()).trim();
  }

  /**
   * Presses a row's Review and confirm, which opens its Filter pane.
   *
   * @param row - The row's index.
   * @returns Whether the row offers it.
   */
  async reviewFilter(row: number): Promise<boolean> {
    const button = await this.locatorForOptional(`${cellAt(row, await this.#index('filter'))} .tm-role-permissions__review`)();
    await button?.click();
    return button !== null;
  }

  /** The open Filter pane's notice that the filter was written in an older version of the expression language, or `null` when it has none. */
  async getReviewNotice(): Promise<string | null> {
    const notice = await this.locatorForOptional('tm-filter-review .tm-alert--warning')();
    return notice === null ? null : (await notice.text({ exclude: '.tm-alert__sr-kind' })).trim();
  }

  /** The open Filter pane's Confirm button, or `null` when it offers none. */
  async getConfirmButton(): Promise<TmButtonHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmButtonHarness, { ancestor: 'tm-filter-review' }))();
  }

  /** Why the server refused the open Filter pane's last confirmation, as its messages. */
  async getConfirmErrors(): Promise<string[]> {
    const errors = await this.locatorForAll('tm-filter-review .tm-alert--error')();
    return Promise.all(errors.map(async (error) => (await error.text({ exclude: '.tm-alert__sr-kind' })).trim()));
  }

  /** Commits the open Filter pane, as Mod+Enter does. */
  async commitFilter(): Promise<void> {
    await (await this.getFilterEditor()).press(TestKey.ENTER, { control: true });
  }

  /**
   * A row's "Who has this" link to the access page.
   *
   * @param row - The row's index.
   * @returns The link's address and accessible name, or `null` for a row whose pair names a wildcard.
   */
  async getWhoHasThis(row: number): Promise<{ readonly href: string; readonly label: string } | null> {
    const link = await this.locatorForOptional(`[data-tm-endcell][data-row="${row}"] a[href]`)();
    return link === null ? null : { href: (await link.getAttribute('href')) ?? '', label: (await link.getAttribute('aria-label')) ?? (await link.text()).trim() };
  }

  /** Whether the status column is drawn: some row has a marker, so its hidden header renders. */
  async #statusShown(): Promise<boolean> {
    return (await this.locatorForOptional('.tm-role-permissions__hidden')()) !== null;
  }

  /**
   * A column's index in the grid as it renders now. The status column is
   * drawn only while some row has a marker, and while it is not, the
   * status column has no index: its cells are matched by none.
   *
   * @param column - The column.
   * @returns The index; `-1` for the status column while it is not drawn.
   */
  async #index(column: TmPermissionsColumn): Promise<number> {
    const index = COLUMNS.indexOf(column);
    return (await this.#statusShown()) ? index : index - 1;
  }
}

/** Harness for a `tm-role-members`: its grid, its search, and its lines. */
export class TmRoleMembersHarness extends ComponentHarness {
  /** The selector for a `tm-role-members`. */
  static hostSelector = 'tm-role-members';

  /** The members' grid, or `null` when the tab shows a line instead. */
  async getGrid(): Promise<TmGridHarness | null> {
    return this.locatorForOptional(TmGridHarness)();
  }

  /** The members' names, in row order, without their avatars' initials. */
  async getNames(): Promise<string[]> {
    const names = await this.locatorForAll('[role="gridcell"][data-col="0"] .tm-role-members__name')();
    return Promise.all(names.map(async (name) => (await name.text()).trim()));
  }

  /** The members' states, in row order, as their badges read. */
  async getStates(): Promise<string[]> {
    return this.#column(2);
  }

  /** The members' Period texts, in row order. */
  async getPeriods(): Promise<string[]> {
    return this.#column(4);
  }

  /** The members' links to their user pages, in row order; `null` for a member the reader may not open. */
  async getLinks(): Promise<(string | null)[]> {
    const grid = await this.getGrid();
    if (grid === null) {
      return [];
    }
    const count = (await grid.getRowCount()) - 1;
    return Promise.all(
      Array.from({ length: count }, async (_, row) => {
        const link = await this.locatorForOptional(`${cellAt(row, 0)} a`)();
        return link === null ? null : await link.getAttribute('href');
      }),
    );
  }

  /** Whether the search box shows. */
  async hasSearch(): Promise<boolean> {
    return (await this.locatorForOptional('tm-search-field')()) !== null;
  }

  /**
   * Searches the members.
   *
   * @param text - The search's text.
   */
  async search(text: string): Promise<void> {
    const input = await this.locatorFor('tm-search-field input')();
    await input.clear();
    if (text !== '') {
      await input.sendKeys(text);
    }
  }

  /** The grid's empty text, or `null` while it lists members. */
  async getEmptyText(): Promise<string | null> {
    return (await this.getGrid())?.getEmptyText() ?? null;
  }

  /** The tab's lines: the public role's or the hidden members', the cap's, and the link to the users' page. */
  async getLines(): Promise<string[]> {
    const lines = await this.locatorForAll('.tm-role-members__line')();
    return Promise.all(lines.map(async (line) => (await line.text()).trim()));
  }

  /**
   * A column's texts, in row order.
   *
   * @param col - The column's index.
   * @returns The texts.
   */
  async #column(col: number): Promise<string[]> {
    const grid = await this.getGrid();
    if (grid === null) {
      return [];
    }
    const count = (await grid.getRowCount()) - 1;
    return Promise.all(Array.from({ length: count }, async (_, row) => (await grid.getCellText(row, col)).trim()));
  }
}
