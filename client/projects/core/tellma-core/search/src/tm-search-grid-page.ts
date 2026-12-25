// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Signal, Type, WritableSignal } from '@angular/core';
import type { UrlTree } from '@angular/router';
import type { TmBadgeTones, TmColumnPlan, TmId, TmLazyComponent, TmPlanRow, TmQueryRowSet } from '@tellma/core';
import type { TmGridColumnConfig } from '@tellma/core/entity';
import type { TmBadgeTone } from '@tellma/core-ui/badge';
import type { TmRowId } from '@tellma/core-ui/contracts';
import type { TmGridRowActivation, TmGridSort } from '@tellma/core-ui/grid';
import type { TmMenuItem } from '@tellma/core-ui/menu';

import type { TmSearchKeys } from './tm-search-keys';
import type { TmSearchRegionState, TmSearchStateClear } from './tm-search-state';

// What the search page hands the views and the model that load apart from
// it (spec 0030 §7.1, §8, §16): the rows on screen and the tree they form;
// the page's members the tree grid reads, which the page hands it as
// itself, so the page builds no binding for it; and a tree's own binding,
// which the tree grid and the tree of tiles share. Types alone, so the
// page's chunk carries none of it.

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
   * column), a typed value (a navigation's link, a thumbnail, a file), the
   * declared display component, or a badge the declaration asks for.
   */
  readonly cell: 'static' | 'link' | 'value' | 'display' | 'badge';
  /** The declared display component's loader, for a `display` cell. */
  readonly display: TmLazyComponent | null;
  /** The declared tones by value, for a `badge` cell. */
  readonly tones: TmBadgeTones | null;
  /** Whether the column takes a column filter, so its header carries a filter button. */
  readonly filterable: boolean;
}

/** The rows on screen and the tree they form. Internal to the search page. */
export interface TmSearchShown {
  /** The tree's form: a browse tree, a search tree, or `null` for a flat list. */
  readonly form: 'browse' | 'search' | null;
  /** The rows the view binds: a list's rows, a browse tree's kept rows, a search tree's matches and then its context rows. */
  readonly rows: readonly TmPlanRow[];
  /** The rows the query matched: the rows but a search tree's context rows. */
  readonly matches: readonly TmPlanRow[];
  /** A tree's context rows' ids: a search tree's ancestors of its matches, a browse tree's inactive rows kept for the active rows under them. */
  readonly context: ReadonlySet<TmId>;
  /** The rows' wire cells, aligned with them, which the tiles name the rows by. */
  readonly set: TmQueryRowSet | null;
}

/**
 * A column's share of the grid's spare room when it declares no width, in
 * the units the declared widths are (a declared width is both the column's
 * minimum and its share, so the columns fill the page in their declared
 * proportions until the user resizes one).
 */
export const ɵTM_SEARCH_DEFAULT_FLEX = 160;

/**
 * The search page's members the tree grid reads, by the names the page
 * gives them: the rows, the columns, the selection and the highlight, the
 * region's state, the tree, and the page's handlers. Internal to the search
 * page, which hands itself to the tree grid as one.
 */
export interface ɵTmSearchGridPage {
  /** The grid's identity, which keys its remembered widths. */
  readonly gridId: Signal<string>;
  /** The identity of the rows on screen, which keys the grid's scroll and active cell. */
  readonly contentKey: Signal<string>;
  /** The rows the grid binds. */
  readonly rows: Signal<readonly TmPlanRow[]>;
  /** Whether the first load's skeleton shows. */
  readonly firstLoad: Signal<boolean>;
  /** Whether rows open. */
  readonly activation: Signal<'row' | 'none'>;
  /** Whether the keys drive the results from where focus rests, so the grid tints its active row. */
  readonly keyed: Signal<boolean>;
  /** Whether the rows show checkboxes: everywhere but a single picker's page. */
  readonly selectable: boolean;
  /** Whether the columns can be chosen, so the row-end column holds Columns: everywhere but a picker. */
  readonly choosesColumns: boolean;
  /** The selected rows' ids. */
  readonly selection: Signal<ReadonlySet<TmId>>;
  /** The highlighted row's id, which the grid's active row follows and writes. */
  readonly highlight: WritableSignal<TmId | null>;
  /** The grid's order. */
  readonly sort: Signal<TmGridSort | null>;
  /** The row menu's own items. */
  readonly rowMenu: Signal<readonly TmMenuItem[]>;
  /** The columns. */
  readonly gridColumns: Signal<readonly TmSearchGridColumn[]>;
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
  /** The tree the rows show as; `null` while they show as a list. */
  readonly treeView: Signal<ɵTmSearchTreeView | null>;
  /** Whether the column editor is open. */
  readonly columnsOpen: Signal<boolean>;
  /**
   * A row's target, for its link.
   *
   * @param row - The row.
   * @returns The URL, parsed, or `null` for none.
   */
  targetOf(row: unknown): UrlTree | null;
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
   * A badge cell's tone.
   *
   * @param column - The column.
   * @param row - The row.
   * @returns The tone the declaration names for the row's value, else `neutral`.
   */
  badgeTone(column: TmSearchGridColumn, row: unknown): TmBadgeTone;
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
  selected(ids: ReadonlySet<string | number>): void;
  /**
   * Orders by a header the user clicked.
   *
   * @param sort - The grid's new order.
   */
  orderBy(sort: TmGridSort | null): void;
  /**
   * Opens a row the grid activated.
   *
   * @param activation - The activation.
   */
  activate(activation: TmGridRowActivation<TmPlanRow>): void;
  /**
   * Clears what an empty state offers to clear.
   *
   * @param what - The filters, the search text, or the tree, which leaves the rows as a list.
   */
  clear(what: TmSearchStateClear): void;
  /** Reads the query again: the error view's Try again. */
  retry(): void;
  /** Opens the filter expression's editor: a state's Edit filter. */
  editFilter(): void;
  /**
   * Opens or closes the column editor at the Columns button.
   *
   * @param event - The button's click.
   */
  openColumns(event: MouseEvent): void;
  /** Opens the column editor at the Columns button: a state's Columns. */
  chooseColumns(): void;
}

/**
 * A tree's binding, which the tree grid and the tree of tiles share: who
 * each row's parent is, which rows load their children on expand, the
 * expansion both ways, and the tree's context rows. Internal to the search
 * page.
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
   * Whether a row is a context row: an ancestor of a search tree's matches that did not match itself, or a
   * browse tree's inactive row read only because it holds an active row.
   *
   * @param row - The row.
   * @returns Whether it is.
   */
  readonly context: (row: TmPlanRow) => boolean;
  /** Whether any row is a context row, so the views mark them and the legend shows. */
  readonly hasContext: boolean;
}
