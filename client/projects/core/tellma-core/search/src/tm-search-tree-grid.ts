// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild, type InputSignal, type Signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import Columns3 from 'lucide/dist/esm/icons/columns-3.mjs';
import Funnel from 'lucide/dist/esm/icons/funnel.mjs';
import { TmLocalization, type TmId, type TmPlanRow } from '@tellma/core';
import { TmValue } from '@tellma/core/entity';
import {
  TmGridColumn,
  TmGridDisplayDef,
  TmGridEmptyDef,
  TmGridHeaderAction,
  TmGridHeaderDef,
  TmGridHeaderEndDef,
  TmGridLoadingDef,
  TmGridRowEndHeaderDef,
} from '@tellma/core-ui/grid';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmTreeGrid } from '@tellma/core-ui/tree-grid';

import { ɵTM_SEARCH_DEFAULT_FLEX, type ɵTmSearchGridPage } from './tm-search-grid-page';
import { TmSearchState as TmSearchStateView } from './tm-search-state';

// The tree grid of a tree entity's search page (spec 0030 §16): the grid's
// columns, cells, headers and states over the page's own members, which the
// page hands it as its input, with the tree's binding: each row's parent,
// the rows that load their children on expand and the batched load, the
// expansion both ways, and the tree's context rows (a search tree's
// ancestors of its matches, a browse tree's inactive rows kept for the
// active rows under them), muted and named as such in their display-name
// cell. It loads in a chunk of its own beside a
// tree entity's first read, so a page that only ever shows a list never
// downloads it, nor the tree grid's code.

/**
 * A search page's rows as a tree grid. Internal to the search page, which
 * renders it in the grid's place while the rows show as a tree, with itself
 * as the page.
 */
@Component({
  selector: 'tm-search-tree-grid',
  imports: [
    NgComponentOutlet,
    RouterLink,
    TmBadge,
    TmGridColumn,
    TmGridDisplayDef,
    TmGridEmptyDef,
    TmGridHeaderAction,
    TmGridHeaderDef,
    TmGridHeaderEndDef,
    TmGridLoadingDef,
    TmGridRowEndHeaderDef,
    TmIcon,
    TmSearchStateView,
    TmSkeleton,
    TmTreeGrid,
    TmValue,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The tree grid while the rows show as a tree, which they do whenever the page renders this view. -->
    @let search = page();
    @if (search.treeView(); as tree) {
      <tm-tree-grid
        class="tm-search-tree-grid__grid"
        [class.tm-grid--keyed]="search.keyed()"
        [class.tm-grid--no-range]="search.activation() === 'row'"
        [gridId]="search.gridId()"
        [contentKey]="search.contentKey()"
        [data]="search.rows()"
        [rowId]="rowId"
        [loading]="search.firstLoad()"
        [rowHeaders]="false"
        [rowActivation]="search.activation()"
        [selectable]="search.selectable"
        [selectedIds]="search.selection()"
        (selectedIdsChange)="search.selected($event)"
        [activeRowId]="search.highlight()"
        (activeRowIdChange)="highlight($event)"
        [orderBy]="search.sort()"
        (orderByChange)="search.orderBy($event)"
        (rowActivate)="search.activate($event)"
        [extraMenuItems]="search.rowMenu()"
        [parentId]="tree.parentId"
        [hasChildren]="tree.hasChildren"
        [loadChildren]="tree.loadChildren"
        expansionSource="model"
        [expandedIds]="tree.expanded()"
        (expandedIdsChange)="tree.expand($event)"
        [rowClass]="rowClass()"
      >
        @for (column of search.gridColumns(); track column.plan.key) {
          <tm-grid-column
            [key]="column.config.key"
            [type]="column.config.type ?? 'text'"
            [header]="column.header()"
            [format]="column.config.format"
            [formatParts]="column.config.formatParts"
            [options]="column.config.options"
            [optionLabel]="column.config.optionLabel"
            [optionValue]="column.config.optionValue"
            [readonly]="true"
            [minWidth]="column.width"
            [flex]="column.width ?? defaultFlex"
            [align]="column.config.align"
            [minDecimals]="column.config.minDecimals"
            [maxDecimals]="column.config.maxDecimals"
            [sortable]="column.sortable"
          >
            <!-- A user's expression column is headed by its text, as code. -->
            @if (column.expression) {
              <span *tmGridHeader="let header" class="tm-search-tree-grid__expression" [title]="header">
                <span aria-hidden="true">ƒ</span>
                <bdi dir="ltr">{{ header }}</bdi>
              </span>
            }

            <!-- A column that takes a filter: its button opens the column's filter panel. -->
            @if (column.filterable) {
              <ng-template tmGridHeaderEnd>
                <button
                  tmGridHeaderAction
                  type="button"
                  data-tm-filter
                  [attr.data-key]="column.plan.key"
                  [active]="search.filterActive(column.plan.key)"
                  dot
                  [attr.aria-label]="search.filterName(column)"
                  (click)="search.openColumnFilter(column.plan.key, $event)"
                >
                  <tm-icon [svg]="glyphs.funnel" />
                </button>
              </ng-template>
            }

            @switch (column.cell) {
              <!-- The display name: the row's link; a context row says what it is, hidden. -->
              @case ('link') {
                <ng-template tmGridDisplay let-row="row">
                  @if (search.targetOf(row); as target) {
                    <a class="tm-search-host__link" tabindex="-1" [routerLink]="target" [state]="search.openState()">{{ search.cellText(column.plan, row) }}</a>
                  } @else {
                    {{ search.cellText(column.plan, row) }}
                  }
                  @if (isContext(row)) {
                    <span class="tm-search-tree-grid__hidden">{{ contextText() }}</span>
                  }
                </ng-template>
              }
              <!-- A navigation's link, a thumbnail, a file: the typed value. -->
              @case ('value') {
                <tm-value *tmGridDisplay="let value; row as row" surface="grid" [property]="column.plan" [value]="row" />
              }
              <!-- A declared badge: the value's text in its tone. -->
              @case ('badge') {
                <ng-template tmGridDisplay let-row="row">
                  @if (search.cellText(column.plan, row); as text) {
                    <tm-badge [tone]="search.badgeTone(column, row)">{{ text }}</tm-badge>
                  }
                </ng-template>
              }
              <!-- The declared cell component, once loaded; its text until then. -->
              @case ('display') {
                <ng-template tmGridDisplay let-value let-row="row">
                  @if (search.displayOf(column); as cell) {
                    <ng-container *ngComponentOutlet="cell; inputs: { value, row, column: column.plan }" />
                  } @else {
                    {{ search.cellText(column.plan, row) }}
                  }
                </ng-template>
              }
            }
          </tm-grid-column>
        }

        <!-- The Columns button heads the row-end column in every state, and opens the column editor; a picker has no
             editor and no row-end column. -->
        @if (search.choosesColumns) {
          <ng-template tmGridRowEndHeader>
            <button
              tmGridHeaderAction
              type="button"
              data-tm-columns
              [active]="search.columnsOpen()"
              [attr.aria-label]="chooseColumns()"
              [title]="chooseColumns()"
              (click)="search.openColumns($event)"
            >
              <tm-icon [svg]="glyphs.columns" />
            </button>
          </ng-template>
        }

        <!-- The first load: skeleton rows in the grid's place, under its header, on the grid's own tracks, so each
             bar sits under its column at every width; an empty cell holds the checkbox column's track. -->
        <div *tmGridLoading class="tm-search-tree-grid__skeleton" data-tm-skeleton>
          @for (row of search.skeletonRows; track row) {
            <div class="tm-search-tree-grid__skeleton-row">
              @if (search.selectable) {
                <span></span>
              }
              @for (column of search.gridColumns(); track column.plan.key) {
                <span class="tm-search-tree-grid__skeleton-cell">
                  <tm-skeleton />
                </span>
              }
            </div>
          }
        </div>

        <!-- No rows: the region's state in their place, under the header. -->
        <div *tmGridEmpty class="tm-search-tree-grid__state">
          @if (search.region(); as shown) {
            <tm-search-state
              [state]="shown"
              [speaker]="search.keys"
              [editable]="search.editable"
              [choosesColumns]="search.choosesColumns"
              (clear)="search.clear($event)"
              (retry)="search.retry()"
              (edit)="search.editFilter()"
              (chooseColumns)="search.chooseColumns()"
            />
          }
        </div>
      </tm-tree-grid>
    }
  `,
  styles: `
    /* The tree grid takes the region's height, as the page's grid does, so it scrolls its rows and never the page. */
    :host {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    /* Edge to edge under the header, as the page's grid is: square corners, and the page's grey under the rows. */
    .tm-search-tree-grid__grid {
      --tm-grid-radius: 0;
      --tm-grid-fill: var(--surface-subtle);

      flex: 1 1 auto;
      min-block-size: 0;
    }

    /* ---- cells and headers, as the page's grid draws them ---- */

    .tm-search-host__link {
      overflow: hidden;
      color: var(--text-link);
      /* The link ink is lighter than the text's: the weight makes up for it. */
      font-weight: var(--weight-medium);
      text-decoration: none;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .tm-search-host__link:hover {
      text-decoration: underline;
    }

    .tm-search-tree-grid__expression {
      display: inline-flex;
      gap: var(--space-1);
      min-inline-size: 0;
      overflow: hidden;
      white-space: nowrap;
    }

    .tm-search-tree-grid__expression bdi {
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: var(--font-mono);
    }

    /* A context row's words for assistive technology alone: the muted tone says it to the eye. */
    .tm-search-tree-grid__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* ---- the first load and the states ---- */

    .tm-search-tree-grid__skeleton {
      position: absolute;
      inset: 0;
      overflow: hidden;
      background: var(--field-bg);
    }

    /* A skeleton row takes the grid's tracks, which the grid sets on its host. */
    .tm-search-tree-grid__skeleton-row {
      display: grid;
      grid-template-columns: var(--grid-template);
      align-items: center;
      block-size: var(--grid-row-height);
      border-block-end: var(--border-width) solid var(--border-subtle);
    }

    .tm-search-tree-grid__skeleton-cell {
      min-inline-size: 0;
      padding-inline: var(--space-2);
    }

    .tm-search-tree-grid__state {
      inline-size: 100%;
      padding-inline: var(--space-4);
    }
  `,
})
export class ɵTmSearchTreeGrid {
  /** The page: the rows, the columns, the states, the tree and the handlers. */
  readonly page: InputSignal<ɵTmSearchGridPage> = input.required<ɵTmSearchGridPage>();

  /** A column's share of the spare room when it declares no width, as on the flat grid. */
  protected readonly defaultFlex = ɵTM_SEARCH_DEFAULT_FLEX;

  /** The tree grid, which the search field drives and the row menu reads. */
  readonly grid: Signal<TmTreeGrid<TmPlanRow> | undefined> = viewChild<TmTreeGrid<TmPlanRow>>(TmTreeGrid);

  /** A row's id. */
  protected readonly rowId = (row: TmPlanRow): TmId => row.id;

  /** The header buttons' glyphs. */
  protected readonly glyphs = { funnel: Funnel, columns: Columns3 };

  /** What a search tree's context row's display-name cell says, hidden. */
  readonly #ancestorText = inject(TmLocalization).ɵtext('tm.searchTree.ancestorOfMatch');

  /** What a browse tree's context row's display-name cell says, hidden. */
  readonly #inactiveText = inject(TmLocalization).ɵtext('tm.searchTree.inactive');

  /** What a context row's display-name cell says, hidden: an ancestor of a match, or an inactive row. */
  protected readonly contextText = computed(() => (this.page().treeView()?.form === 'search' ? this.#ancestorText() : this.#inactiveText()));

  /** The Columns button's name. */
  protected readonly chooseColumns = inject(TmLocalization).ɵtext('tm.search.chooseColumns');

  /** The rows' classes: a tree's context rows are muted. */
  protected readonly rowClass = computed(() => {
    const tree = this.page().treeView();
    return tree?.hasContext === true ? (row: TmPlanRow): string | null => (tree.context(row) ? 'tm-grid__row--muted' : null) : undefined;
  });

  /**
   * Whether a row is a tree's context row.
   *
   * @param row - The row, as the grid passes it.
   * @returns Whether it is.
   */
  protected isContext(row: unknown): boolean {
    return this.page().treeView()?.context(row as TmPlanRow) ?? false;
  }

  /**
   * Writes the grid's active row to the page's highlight.
   *
   * @param id - The active row's id; `null` for none.
   */
  protected highlight(id: string | number | null): void {
    this.page().highlight.set(id as TmId | null);
  }
}
