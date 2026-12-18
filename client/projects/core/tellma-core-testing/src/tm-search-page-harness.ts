// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate } from '@angular/cdk/testing';
import {
  TmButtonHarness,
  TmCounterHarness,
  TmEmptyStateHarness,
  TmGridHarness,
  TmMenuHarness,
  TmMenuTriggerHarness,
  TmPagerHarness,
  TmProgressBarHarness,
  TmSegmentedHarness,
  TmTilesHarness,
  TmTreeGridHarness,
} from '@tellma/core-ui-testing';

import { TmColumnEditorHarness } from './tm-column-editor-harness';
import { TmColumnFilterHarness } from './tm-column-filter-harness';
import { TmSearchFiltersHarness } from './tm-search-filters-harness';

// The search page an entity's search route renders: its title, the Create
// control and Refresh of its toolbar, the search field and its clear
// button, the pager, the grid of its rows (through the component library's
// grid harness, which reads the headers and cells and sorts by a header),
// the first load's skeleton, the progress bar of a re-read, and the state a
// read shows in the rows' place with the way out it offers; the tiles in
// the grid's place, the view toggle, the tabs in their segmented or menu
// form, the Filters button and its popup, each column's filter button, the
// Columns button and its column editor; and a tree entity's tree grid, its
// Tree or List toggle, the notice of a tree shown as a list, a tree's
// context rows and their legend; the selection bar, with its count, its
// Actions menu and Clear selection; and the Export menu or button, the
// Import button and the More menu. Below `sm` Refresh and the two toggles
// fold into More, and the harness reads and drives them there.

/** What the Create control of a search page is: a link to the create page, or a button that says why it is disabled. */
export interface TmSearchPageCreate {
  /** The create page's URL; `null` for the disabled button. */
  readonly href: string | null;
  /** The label, or the accessible name of the icon-only control. */
  readonly label: string;
  /** Why the button is disabled; `null` for the link. */
  readonly disabledReason: string | null;
}

/**
 * Harness for `tm-search-host`, an entity's search page.
 *
 * @example
 * ```ts
 * const page = await TestbedHarnessEnvironment.loader(fixture).getHarness(TmSearchPageHarness);
 * expect(await (await page.getGrid()).getHeaderTexts()).toEqual(['Code', 'Name']);
 * expect(await page.getStateHeading()).toBe('No matches');
 * await page.refresh();
 * ```
 */
export class TmSearchPageHarness extends ComponentHarness {
  /** The selector of the `tm-search-host` element. */
  static hostSelector = 'tm-search-host';

  /** The page's title. */
  readonly #title = this.locatorFor('[tmPageTitle]');

  /** The Create control. */
  readonly #create = this.locatorForOptional(new HarnessPredicate(TmButtonHarness, { selector: '[data-tm-create]' }));

  /** Refresh. */
  readonly #refreshButton = this.locatorForOptional('[data-tm-refresh]');

  /** The selection bar's count, while rows are selected. */
  readonly #selectionCount = this.locatorForOptional('[data-tm-selection-count]');

  /** The selection bar's Actions button, while rows are selected. */
  readonly #selectionActions = this.locatorForOptional(new HarnessPredicate(TmButtonHarness, { selector: '[data-tm-selection-actions]' }));

  /** The selection bar's Clear selection button, while rows are selected. */
  readonly #selectionClear = this.locatorForOptional('[data-tm-selection-clear]');

  /** The More button. */
  readonly #more = this.locatorForOptional('[data-tm-more]');

  /** More as a menu trigger, which opens and closes its menu. */
  readonly #moreTrigger = this.locatorForOptional(new HarnessPredicate(TmMenuTriggerHarness, { selector: '[data-tm-more]' }));

  /** More's trigger while the toolbar's own controls are folded into its menu. */
  readonly #foldedTrigger = this.locatorForOptional('[data-tm-more][data-tm-folded]');

  /** A tree entity's parts, which render while the page has a tree's model. */
  readonly #treePart = this.locatorForOptional('tm-search-tree-part');

  /** The Export menu's button, or the plain Export button of an entity with one export. */
  readonly #export = this.locatorForOptional(new HarnessPredicate(TmButtonHarness, { selector: '[data-tm-export]' }));

  /** The Import button. */
  readonly #import = this.locatorForOptional(new HarnessPredicate(TmButtonHarness, { selector: '[data-tm-import]' }));

  /** The first load's skeleton. */
  readonly #skeleton = this.locatorForOptional('[data-tm-skeleton]');

  /** The results region. */
  readonly #region = this.locatorFor('.tm-search-host__region');

  /** The Columns button of the grid's row-end header. */
  readonly #columns = this.locatorForOptional('[data-tm-columns]');

  /** The state in the rows' place. */
  readonly #state = this.locatorForOptional('tm-search-state');

  /** The search field's input. */
  readonly #field = this.locatorFor('[data-tm-search]');

  /** The search field's clear button. */
  readonly #clearSearch = this.locatorFor('[data-tm-search-clear]');

  /** The Filters button. */
  readonly #filters = this.locatorFor('[data-tm-filters]');

  /** The view toggle. */
  readonly #view = this.locatorForOptional(new HarnessPredicate(TmSegmentedHarness, { selector: '[data-tm-view]' }));

  /** The Tree or List toggle of a tree entity. */
  readonly #list = this.locatorForOptional(new HarnessPredicate(TmSegmentedHarness, { selector: '[data-tm-list]' }));

  /** The notice of a tree too large to load at once, shown as a list. */
  readonly #treeNotice = this.locatorForOptional('[data-tm-tree-notice]');

  /** A search tree's legend. */
  readonly #legend = this.locatorForOptional('[data-tm-tree-legend]');

  /** The tabs' segmented control, from `lg`. */
  readonly #tabsSegmented = this.locatorForOptional(new HarnessPredicate(TmSegmentedHarness, { selector: '[data-tm-tabs]' }));

  /** The tabs menu button, at `sm` and `md`. */
  readonly #tabsButton = this.locatorForOptional('button[data-tm-tabs]');

  /**
   * The page's title, the entity's plural label.
   *
   * @returns The title.
   */
  async getTitle(): Promise<string> {
    return (await (await this.#title()).text()).trim();
  }

  /**
   * The grid of the rows.
   *
   * @returns The grid's harness, or `null` when the entity's own results component replaces it.
   */
  getGrid(): Promise<TmGridHarness | null> {
    return this.locatorForOptional(TmGridHarness)();
  }

  /**
   * The tiles of the rows, in the grid's place while the view is tiles.
   *
   * @returns The tiles' harness, or `null` while the grid shows or the tiles' code loads.
   */
  getTiles(): Promise<TmTilesHarness | null> {
    return this.locatorForOptional(TmTilesHarness)();
  }

  /**
   * The tree grid of a tree entity's rows, in the grid's place while the
   * rows show as a tree.
   *
   * @returns The tree grid's harness, or `null` while the rows show as a list or the tree grid's code loads.
   */
  getTreeGrid(): Promise<TmTreeGridHarness | null> {
    return this.locatorForOptional(TmTreeGridHarness)();
  }

  /**
   * The rows a tree shows as context, which the tree grid mutes: a search
   * tree's ancestors of its matches that did not match themselves, or an
   * active-only browse tree's inactive rows kept for the active rows under
   * them.
   *
   * @returns The rows' 0-based indexes in the tree grid's visible rows, in order; empty without a tree grid.
   */
  async getContextRowIndexes(): Promise<number[]> {
    const rows = await this.locatorForAll('tm-tree-grid [role="row"].tm-grid__row--muted')();
    // The header row is row 1 of the grid's rows, so the first data row is 2.
    const indexes = await Promise.all(rows.map(async (row) => Number(await row.getAttribute('aria-rowindex')) - 2));
    return indexes.sort((a, b) => a - b);
  }

  /**
   * What the Tree or List toggle of a tree entity shows checked.
   *
   * @returns The checked segment's label, or `null` when the page has no such toggle.
   */
  async getList(): Promise<string | null> {
    const list = await this.#list();
    return list === null ? this.#foldedChoice('list') : list.getCheckedLabel();
  }

  /**
   * Shows a tree entity's rows as its tree or its list, from the toggle.
   *
   * @param label - The segment's label, such as "Tree" or "List".
   */
  async setList(label: string): Promise<void> {
    const list = await this.#list();
    if (list !== null) {
      return list.check(label);
    }
    if (!(await this.#chooseFolded(label))) {
      throw new Error('The search page has no Tree or List toggle.');
    }
  }

  /**
   * The notice over the rows when a tree too large to load at once shows as
   * a list.
   *
   * @returns The notice's text, or `null` when none shows.
   */
  async getTreeNotice(): Promise<string | null> {
    const notice = await this.#treeNotice();
    return notice === null ? null : (await notice.text()).trim();
  }

  /**
   * The legend under a tree's rows, which says what its muted rows are.
   *
   * @returns The legend's text, or `null` when none shows.
   */
  async getLegend(): Promise<string | null> {
    const legend = await this.#legend();
    return legend === null ? null : (await legend.text()).trim();
  }

  /**
   * The view the toggle shows checked.
   *
   * @returns The checked segment's label, or `null` when the page has no views.
   */
  async getView(): Promise<string | null> {
    const view = await this.#view();
    return view === null ? this.#foldedChoice('view') : view.getCheckedLabel();
  }

  /**
   * Shows a view from the toggle.
   *
   * @param label - The view's label, such as "Grid" or "Tiles".
   */
  async setView(label: string): Promise<void> {
    const view = await this.#view();
    if (view !== null) {
      return view.check(label);
    }
    if (!(await this.#chooseFolded(label))) {
      throw new Error('The search page has no view toggle.');
    }
  }

  /**
   * The form the tabs take on the page's row: a segmented control from
   * `lg`, a menu button at `sm` and `md`; below `sm` they sit in the Filters
   * popup.
   *
   * @returns The form, or `null` when the row shows no tabs.
   */
  async getTabsForm(): Promise<'segmented' | 'menu' | null> {
    if ((await this.#tabsSegmented()) !== null) {
      return 'segmented';
    }
    return (await this.#tabsButton()) !== null ? 'menu' : null;
  }

  /**
   * The tabs' labels on the page's row, in order.
   *
   * @returns The labels; empty when the row shows no tabs.
   */
  async getTabLabels(): Promise<string[]> {
    const segmented = await this.#tabsSegmented();
    if (segmented !== null) {
      return segmented.getLabels();
    }
    const button = await this.#tabsButton();
    if (button === null) {
      return [];
    }
    const labels = await this.locatorForAll('.tm-search-tabs-menu__labels > span')();
    return Promise.all(labels.map(async (label) => (await label.text()).trim()));
  }

  /**
   * The shown tab's label on the page's row.
   *
   * @returns The label, or `null` when the row shows no tabs.
   */
  async getTab(): Promise<string | null> {
    const segmented = await this.#tabsSegmented();
    if (segmented !== null) {
      return segmented.getCheckedLabel();
    }
    const current = await this.locatorForOptional('.tm-search-tabs-menu__label--current')();
    return current === null ? null : (await current.text()).trim();
  }

  /**
   * Shows a tab from the page's row: its segment, or its item in the tabs menu.
   *
   * @param label - The tab's label.
   */
  async selectTab(label: string): Promise<void> {
    const segmented = await this.#tabsSegmented();
    if (segmented !== null) {
      return segmented.check(label);
    }
    const button = await this.#tabsButton();
    if (button === null) {
      throw new Error("The search page's row shows no tabs.");
    }
    await button.click();
    return (await this.documentRootLocatorFactory().locatorFor(TmMenuHarness)()).clickItem(label);
  }

  /**
   * The Filters button's accessible name: "Filters", the count, and whether
   * the filter expression is not valid.
   *
   * @returns The name.
   */
  async getFiltersName(): Promise<string | null> {
    return (await this.#filters()).getAttribute('aria-label');
  }

  /**
   * The Filters button's count of applied filters.
   *
   * @returns The count's text; empty when none apply.
   */
  async getFilterCount(): Promise<string> {
    const counter = await this.locatorForOptional(new HarnessPredicate(TmCounterHarness, { ancestor: '[data-tm-filters]' }))();
    return counter === null || !(await counter.isShown()) ? '' : counter.getText();
  }

  /**
   * Whether the Filters button takes the error tone: the filter expression is not valid.
   *
   * @returns Whether it does.
   */
  async isFiltersInvalid(): Promise<boolean> {
    return (await this.#filters()).hasClass('tm-search-host__filters--invalid');
  }

  /**
   * Clicks the Filters button, which opens the Filters popup.
   *
   * @returns The popup's harness.
   */
  async openFilters(): Promise<TmSearchFiltersHarness> {
    await (await this.#filters()).click();
    return this.documentRootLocatorFactory().locatorFor(TmSearchFiltersHarness)();
  }

  /**
   * The Filters popup, while it is open.
   *
   * @returns Its harness, or `null` while it is closed.
   */
  getFilters(): Promise<TmSearchFiltersHarness | null> {
    return this.documentRootLocatorFactory().locatorForOptional(TmSearchFiltersHarness)();
  }

  /**
   * The names of the columns' filter buttons, in the headers' order.
   *
   * @returns The names.
   */
  async getColumnFilterNames(): Promise<string[]> {
    const buttons = await this.locatorForAll('[data-tm-filter]')();
    return Promise.all(buttons.map(async (button) => (await button.getAttribute('aria-label')) ?? ''));
  }

  /**
   * Clicks a column's filter button, which opens its filter panel.
   *
   * @param key - The column's key.
   * @returns The column filter's harness.
   */
  async openColumnFilter(key: string): Promise<TmColumnFilterHarness> {
    await (await this.locatorFor(`[data-tm-filter][data-key="${key}"]`)()).click();
    return this.documentRootLocatorFactory().locatorFor(TmColumnFilterHarness)();
  }

  /**
   * The pager at the toolbar's end.
   *
   * @returns The pager's harness.
   */
  getPager(): Promise<TmPagerHarness> {
    return this.locatorFor(TmPagerHarness)();
  }

  /**
   * The Create control.
   *
   * @returns What it is, or `null` when the page offers none.
   */
  async getCreate(): Promise<TmSearchPageCreate | null> {
    const create = await this.#create();
    if (create === null) {
      return null;
    }
    const host = await create.host();
    const label = (await host.getAttribute('aria-label')) ?? (await create.getText());
    return (await create.isLink())
      ? { href: await host.getAttribute('href'), label, disabledReason: null }
      : { href: null, label, disabledReason: await create.getDisabledReason() };
  }

  /**
   * Clicks Refresh, which reads the query again: the button, or below `sm`
   * once the first answer is in and no row is selected, its item under
   * More. Fails when neither shows.
   */
  async refresh(): Promise<void> {
    const refresh = await this.#refreshButton();
    if (refresh !== null) {
      return refresh.click();
    }
    // Only a folded toolbar holds Refresh under More: unfolded, More's items are the page's own actions.
    if ((await this.#foldedTrigger()) === null) {
      throw new Error('The search page shows no Refresh.');
    }
    // Folded, Refresh is More's last item outside a group: the toggles' groups follow it.
    const menu = await this.openMore();
    const items = await menu.getItems();
    const grouped = (await Promise.all((await menu.getGroups()).map(async (group) => (await group.getItems()).length))).reduce((sum, count) => sum + count, 0);
    const item = items[items.length - grouped - 1];
    if (item === undefined) {
      throw new Error('The search page shows no Refresh.');
    }
    return item.click();
  }

  /**
   * Whether the toolbar shows the Refresh button, which folds into More
   * below `sm`.
   *
   * @returns Whether it does.
   */
  async hasRefreshButton(): Promise<boolean> {
    return (await this.#refreshButton()) !== null;
  }

  /**
   * The checked choice of one of the toggles folded into More below `sm`:
   * the view group comes first when the page has views, the Tree/List group
   * last when the page has a tree. More's menu closes again after.
   *
   * @param toggle - The toggle.
   * @returns The checked item's label, or `null` when More holds no such group.
   */
  async #foldedChoice(toggle: 'view' | 'list'): Promise<string | null> {
    const trigger = await this.#moreTrigger();
    if (trigger === null) {
      return null;
    }
    await trigger.open();
    try {
      const groups = await (await trigger.getMenu()).getGroups();
      const tree = (await this.#treePart()) !== null;
      // Each toggle's group by its place: the views first, a tree's Tree/List last.
      const group = toggle === 'list' ? (tree ? groups.at(-1) : undefined) : tree && groups.length < 2 ? undefined : groups[0];
      for (const item of (await group?.getItems()) ?? []) {
        if ((await item.isChecked()) === true) {
          return item.getText();
        }
      }
      return null;
    } finally {
      await trigger.close();
    }
  }

  /**
   * Picks a choice of a toggle folded into More below `sm`.
   *
   * @param label - The choice's label.
   * @returns Whether More held it.
   */
  async #chooseFolded(label: string): Promise<boolean> {
    if ((await this.#more()) === null) {
      return false;
    }
    const menu = await this.openMore();
    if (!(await menu.getItemLabels()).includes(label)) {
      await (await this.#moreTrigger())?.close();
      return false;
    }
    await menu.clickItem(label);
    return true;
  }

  /**
   * The search field's text, as typed.
   *
   * @returns The text.
   */
  async getSearchText(): Promise<string> {
    return (await this.#field()).getProperty<string>('value');
  }

  /**
   * The search field's placeholder, which is also its accessible name.
   *
   * @returns The placeholder.
   */
  async getSearchPlaceholder(): Promise<string | null> {
    return (await this.#field()).getAttribute('placeholder');
  }

  /**
   * Whether the search field's clear button shows: it does while the field holds text.
   *
   * @returns Whether it does.
   */
  async isClearSearchShown(): Promise<boolean> {
    return !(await (await this.#clearSearch()).hasClass('tm-search-page-field__clear--hidden'));
  }

  /** Clicks the search field's clear button, which clears the text as an undoable edit and searches everything. */
  async clearSearchField(): Promise<void> {
    return (await this.#clearSearch()).click();
  }

  /**
   * Checks or unchecks a grid row's checkbox, as a click on it does: the
   * row joins the selection or leaves it.
   *
   * @param rowIndex - The row's index among the grid's rows, from 0.
   */
  async toggleRowSelected(rowIndex: number): Promise<void> {
    await (await this.locatorFor(`[data-tm-checkcell][data-row="${rowIndex}"]`)()).click();
  }

  /**
   * The selection bar's count, such as "3 items selected", while rows are
   * selected and the bar shows in the leading group's place.
   *
   * @returns The count's text, or `null` while the bar does not show.
   */
  async getSelectionText(): Promise<string | null> {
    const count = await this.#selectionCount();
    return count === null ? null : (await count.text()).trim();
  }

  /**
   * Whether the selection bar's Actions button shows busy: a bulk action runs.
   *
   * @returns Whether it does.
   */
  async isSelectionBusy(): Promise<boolean> {
    return (await this.#selectionBar()).isPending();
  }

  /**
   * Opens the selection bar's Actions menu.
   *
   * @returns The open menu, whose groups and items read and click as any menu's.
   */
  async openSelectionActions(): Promise<TmMenuHarness> {
    await (await this.#selectionBar()).click();
    return this.documentRootLocatorFactory().locatorFor(TmMenuHarness)();
  }

  /** Clears the selection with the selection bar's X. */
  async clearSelection(): Promise<void> {
    const clear = await this.#selectionClear();
    if (clear === null) {
      throw new Error("The search page's selection bar does not show.");
    }
    await clear.click();
  }

  /**
   * Whether the toolbar shows the More button.
   *
   * @returns Whether it does.
   */
  async hasMore(): Promise<boolean> {
    return (await this.#more()) !== null;
  }

  /**
   * Opens the More menu.
   *
   * @returns The open menu.
   * @throws Error while the toolbar shows no More button.
   */
  async openMore(): Promise<TmMenuHarness> {
    const more = await this.#more();
    if (more === null) {
      throw new Error("The search page's toolbar shows no More button.");
    }
    await more.click();
    return this.documentRootLocatorFactory().locatorFor(TmMenuHarness)();
  }

  /**
   * The toolbar's Export control: the Export menu's button, or the plain
   * button of an entity that offers one export, as a child surface does.
   *
   * @returns Its harness, or `null` while it does not show: below `sm`, while rows are selected, or for an entity that exports nothing.
   */
  getExport(): Promise<TmButtonHarness | null> {
    return this.#export();
  }

  /**
   * Opens the Export menu.
   *
   * @returns The open menu, whose items read and click as any menu's.
   * @throws Error while no Export menu shows.
   */
  async openExportMenu(): Promise<TmMenuHarness> {
    const button = await this.#export();
    if (button === null || (await (await button.host()).getAttribute('aria-haspopup')) === null) {
      throw new Error("The search page's toolbar shows no Export menu.");
    }
    await button.click();
    return this.documentRootLocatorFactory().locatorFor(TmMenuHarness)();
  }

  /**
   * The toolbar's Import button.
   *
   * @returns Its harness, or `null` while it does not show: below `sm`, while rows are selected, or for an entity that imports nothing.
   */
  getImport(): Promise<TmButtonHarness | null> {
    return this.#import();
  }

  /**
   * The selection bar's Actions button.
   *
   * @returns The button's harness.
   * @throws Error while the bar does not show.
   */
  async #selectionBar(): Promise<TmButtonHarness> {
    const button = await this.#selectionActions();
    if (button === null) {
      throw new Error("The search page's selection bar does not show.");
    }
    return button;
  }

  /**
   * Whether the first load's skeleton rows show.
   *
   * @returns Whether they do.
   */
  async isFirstLoad(): Promise<boolean> {
    return (await this.#skeleton()) !== null;
  }

  /**
   * Whether a read runs: the region is busy and its progress bar shows.
   *
   * @returns Whether one does.
   */
  async isLoading(): Promise<boolean> {
    const busy = (await (await this.#region()).getAttribute('aria-busy')) === 'true';
    const bar = await this.locatorForOptional(TmProgressBarHarness)();
    return busy && bar !== null && (await bar.isShown());
  }

  /**
   * Whether the Columns button heads the grid's row-end column.
   *
   * @returns Whether it does.
   */
  async hasColumnsButton(): Promise<boolean> {
    return (await this.#columns()) !== null;
  }

  /**
   * Clicks the Columns button, which opens the column editor (or closes it when it is open).
   *
   * @returns The column editor's harness.
   */
  async openColumns(): Promise<TmColumnEditorHarness> {
    const button = await this.#columns();
    if (button === null) {
      throw new Error('The page shows no Columns button.');
    }
    await button.click();
    return this.documentRootLocatorFactory().locatorFor(TmColumnEditorHarness)();
  }

  /**
   * The column editor, while it is open.
   *
   * @returns Its harness, or `null` while it is closed.
   */
  getColumnEditor(): Promise<TmColumnEditorHarness | null> {
    return this.documentRootLocatorFactory().locatorForOptional(TmColumnEditorHarness)();
  }

  /**
   * The state in the rows' place: no data, no matches, an invalid filter or
   * link, a calculation that failed, or the error view.
   *
   * @returns The state's harness, or `null` while rows or the first load show.
   */
  getState(): Promise<TmEmptyStateHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmEmptyStateHarness, { ancestor: 'tm-search-state' }))();
  }

  /**
   * The heading of the state in the rows' place.
   *
   * @returns The heading, or `null` for no state.
   */
  async getStateHeading(): Promise<string | null> {
    return (await this.getState())?.getHeading() ?? null;
  }

  /**
   * The code a state shows: an invalid filter's token.
   *
   * @returns The text, or `null` for none.
   */
  async getStateToken(): Promise<string | null> {
    const token = await this.locatorForOptional('tm-search-state code')();
    return token === null ? null : (await token.text()).trim();
  }

  /**
   * The labels of the state's buttons and links, such as Clear filters, Try
   * again or the entity's "New" link.
   *
   * @returns The labels, in order.
   */
  async getStateActions(): Promise<string[]> {
    if ((await this.#state()) === null) {
      return [];
    }
    const actions = await this.locatorForAll('tm-search-state button, tm-search-state a')();
    return Promise.all(actions.map(async (action) => (await action.text()).trim()));
  }

  /**
   * Clicks one of the state's buttons or links.
   *
   * @param label - Its label.
   */
  async clickStateAction(label: string): Promise<void> {
    const actions = await this.locatorForAll('tm-search-state button, tm-search-state a')();
    for (const action of actions) {
      if ((await action.text()).trim() === label) {
        return action.click();
      }
    }
    throw new Error(`The search page's state has no action labelled "${label}".`);
  }
}
