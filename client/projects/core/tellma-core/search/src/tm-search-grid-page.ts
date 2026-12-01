// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Signal, Type, WritableSignal } from '@angular/core';
import type { TmColumnPlan, TmId, TmLazyComponent, TmPlanRow } from '@tellma/core';
import type { TmGridColumnConfig } from '@tellma/core/entity';
import type { TmRowId } from '@tellma/core-ui/contracts';
import type { TmGridRowActivation, TmGridSort } from '@tellma/core-ui/grid';
import type { TmMenuItem } from '@tellma/core-ui/menu';

import type { TmSearchKeys } from './tm-search-keys';
import type { TmSearchRegionState } from './tm-search-state';

// What the search page hands the views that load apart from it (spec 0030
// §7.1, §8, §16): the grid's binding, which the tree grid repeats over the
// same columns and handlers, and a tree's own binding, which the tree grid
// and the tree of tiles share. Types only, so the page's chunk carries none
// of it.

/** One column as the grid and the tree grid bind it. */
export interface TmSearchGridColumn {
  /** The plan's column. */
  readonly plan: TmColumnPlan;
  /** The grid column's inputs, from the column's type. */
  readonly config: Partial<TmGridColumnConfig>;
  /** The header text: the slash label, or a user's expression, then the zone suffix. */
  readonly header: Signal<string>;
  /** Whether the column is a user's expression column, headed by its text. */
  readonly expression: boolean;
  /** The width in pixels: the declared width, else the type's. */
  readonly width: number | undefined;
  /** Whether a header click orders by the column. */
  readonly sortable: boolean;
  /**
   * How a cell renders: static text, the row's link (the display name's
   * column), a typed value (a navigation's link, a thumbnail, a file), or
   * the declared display component.
   */
  readonly cell: 'static' | 'link' | 'value' | 'display';
  /** The declared display component's loader, for a `display` cell. */
  readonly display: TmLazyComponent | null;
  /** Whether the column takes a column filter, so its header carries a filter button. */
  readonly filterable: boolean;
}

/**
 * The search page's grid binding, as a view that loads apart from the page
 * reads it: the rows, the columns, the selection and the highlight, the
 * region's state, and the page's handlers. Internal to the search page.
 */
export interface ɵTmSearchGridPage {
  /** The grid's identity, which keys its remembered widths. */
  readonly gridId: Signal<string>;
  /** The identity of the rows on screen, which keys the grid's scroll and active cell. */
  readonly contentKey: Signal<string>;
  /** The rows the grid binds. */
  readonly rows: Signal<readonly TmPlanRow[]>;
  /** Whether the first load's skeleton shows. */
  readonly loading: Signal<boolean>;
  /** Whether rows open. */
  readonly activation: Signal<'row' | 'none'>;
  /** The selected rows' ids. */
  readonly selection: Signal<ReadonlySet<TmId>>;
  /** The highlighted row's id, which the grid's active row follows and writes. */
  readonly highlight: WritableSignal<TmId | null>;
  /** The grid's order. */
  readonly sort: Signal<TmGridSort | null>;
  /** The row menu's own items. */
  readonly menu: Signal<readonly TmMenuItem[]>;
  /** The columns. */
  readonly columns: Signal<readonly TmSearchGridColumn[]>;
  /** The region's state in place of rows; `null` while rows show. */
  readonly region: Signal<TmSearchRegionState | null>;
  /** The page's keys, whose live region a state speaks through. */
  readonly keys: TmSearchKeys;
  /** Whether the states offer Edit filter. */
  readonly editable: boolean;
  /** The router state a row's link opens with. */
  readonly openState: Signal<{ readonly tmFrom: string; readonly tmPage: number }>;
  /** The first load's skeleton rows. */
  readonly skeletonRows: readonly number[];
  /** The Columns button's name. */
  readonly chooseColumns: Signal<string>;
  /**
   * A row's target, for its link.
   *
   * @param row - The row.
   * @returns The URL, or `null` for none.
   */
  targetOf(row: unknown): string | null;
  /**
   * A cell's text.
   *
   * @param column - The column.
   * @param row - The row.
   * @returns The text.
   */
  cellText(column: TmColumnPlan, row: unknown): string;
  /**
   * A column's display component, once loaded.
   *
   * @param column - The column.
   * @returns The component, or `null`.
   */
  displayOf(column: TmSearchGridColumn): Type<unknown> | null;
  /**
   * Whether a column's filter button shows as active.
   *
   * @param key - The column's key.
   * @returns Whether it does.
   */
  filterActive(key: string): boolean;
  /**
   * A column's filter button's name.
   *
   * @param column - The column.
   * @returns The name.
   */
  filterName(column: TmSearchGridColumn): string;
  /**
   * Opens or closes a column's filter panel at its header's button.
   *
   * @param key - The column's key.
   * @param event - The button's click.
   */
  openColumnFilter(key: string, event: MouseEvent): void;
  /**
   * Changes the selection from the checkboxes.
   *
   * @param ids - The checked ids.
   */
  select(ids: ReadonlySet<string | number>): void;
  /**
   * Orders by a header the user clicked.
   *
   * @param sort - The grid's new order.
   */
  order(sort: TmGridSort | null): void;
  /**
   * Opens a row the grid activated.
   *
   * @param activation - The activation.
   */
  activate(activation: TmGridRowActivation<TmPlanRow>): void;
  /**
   * Clears what a no-matches state offers to clear.
   *
   * @param what - The filters or the search text.
   */
  clear(what: 'filters' | 'search'): void;
  /** Reads the query again: the error view's Try again. */
  retry(): void;
  /** Opens the filter expression's editor: a state's Edit filter. */
  edit(): void;
}

/**
 * A tree's binding, which the tree grid and the tree of tiles share: who
 * each row's parent is, which rows load their children on expand, the
 * expansion both ways, and the context rows of a search tree. Internal to
 * the search page.
 */
export interface ɵTmSearchTreeView {
  /** The tree's form: roots first with children on expand, or the matches inside their ancestors. */
  readonly form: 'browse' | 'search';
  /**
   * A row's parent's id.
   *
   * @param row - The row.
   * @returns The id, or `null` for a root.
   */
  readonly parentId: (row: TmPlanRow) => TmId | null;
  /** Which rows may have children not loaded yet; `undefined` in a search tree, whose rows are all present. */
  readonly hasChildren: ((row: TmPlanRow) => boolean) | undefined;
  /** Loads the children of a batch of expanded rows; `undefined` in a search tree, which loads nothing. */
  readonly loadChildren: ((rows: readonly TmPlanRow[]) => Promise<void>) | undefined;
  /** The expanded rows' ids. */
  readonly expanded: Signal<ReadonlySet<TmId>>;
  /**
   * Takes the expansion a view emits, after a user's expand or collapse or a failed load.
   *
   * @param ids - The expanded ids.
   */
  readonly expand: (ids: ReadonlySet<TmRowId>) => void;
  /**
   * Whether a row is a context row: an ancestor of a search tree's matches that did not match itself.
   *
   * @param row - The row.
   * @returns Whether it is.
   */
  readonly context: (row: TmPlanRow) => boolean;
}
