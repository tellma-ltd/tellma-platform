// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild, type InputSignal, type Signal } from '@angular/core';
import { TmLocalization, type TmId, type TmPlanRow } from '@tellma/core';
import type { TmRowId } from '@tellma/core-ui/contracts';
import { TmTileContent, TmTiles, TmTilesEmpty, type TmTileLayout } from '@tellma/core-ui/tiles';
import { TmTilesTree } from '@tellma/core-ui/tiles-tree';

import type { ɵTmSearchTreeView } from './tm-search-grid-page';
import { TmSearchState as TmSearchStateView } from './tm-search-state';
import type { ɵTmSearchTiles } from './tm-search-tiles';

// A tree entity's rows as a tree of tiles (spec 0030 §8, §16): the tiles
// view's rows, layout, selection and states over the tree's parents, its
// batched loads of children and its expansion. It loads in a chunk of its
// own the first time the tiles show a tree, so flat tiles never download it
// or the tiles' tree. A tree's context rows are drawn muted and say in
// words what they are, so colour is not the only cue (spec 0030 §19): a
// search tree's are ancestors of a match, a browse tree's are inactive rows
// kept for the active rows under them.

/** The class that draws a tree's context row muted. */
const CONTEXT_CLASS = 'tm-tiles__item--context';

/**
 * The search page's tree of tiles. Internal to the tiles view, which
 * renders it in place of flat tiles while the rows form a tree; it reads
 * the tiles view for all but the tree.
 */
@Component({
  selector: 'tm-search-tree-tiles',
  imports: [NgComponentOutlet, TmSearchStateView, TmTileContent, TmTiles, TmTilesEmpty, TmTilesTree],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let page = view();
    @let shape = tree();
    <!-- The tiles view's binding over the tree's: its content repeats the flat tiles', since the tiles query their
         templates among their own children. -->
    <tm-tiles
      class="tm-search-tree-tiles__tiles"
      [class.tm-tiles--keyed]="page.keyed()"
      [data]="page.rows()"
      [rowId]="page.rowId"
      [layout]="layout()"
      [ariaLabel]="page.label()"
      [loading]="page.loading()"
      [selectable]="page.selectable()"
      [selectedIds]="page.selectedIds()"
      (selectedIdsChange)="page.selectedIdsChange.emit($event)"
      [activeRowId]="page.activeRowId()"
      (activeRowIdChange)="active($event)"
      (rowActivate)="page.rowActivate.emit($event)"
      [parentId]="shape.parentId"
      [hasChildren]="shape.hasChildren"
      [loadChildren]="shape.loadChildren"
      [expandedIds]="shape.expanded()"
      (expandedIdsChange)="shape.expand($event)"
      [rowClass]="rowClass()"
    >
      <!-- A declared tile component draws the body, once loaded, with a context row's words under it. -->
      @if (page.body(); as component) {
        <ng-template tmTileContent let-row let-id="rowId">
          <ng-container *ngComponentOutlet="component; inputs: { value: id, row }" />
          @if (isContext(row)) {
            <span class="tm-search-tree-tiles__context">{{ contextText() }}</span>
          }
        </ng-template>
      }

      <!-- No rows: the region's state in their place. -->
      <div *tmTilesEmpty class="tm-search-tiles__state">
        @if (page.state(); as shown) {
          <tm-search-state
            [state]="shown"
            [speaker]="page.keys()"
            [editable]="page.editable()"
            (clear)="page.clear.emit($event)"
            (retry)="page.retry.emit()"
            (edit)="page.edit.emit()"
          />
        }
      </div>
    </tm-tiles>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    /* The rows run edge to edge on the page's grey, under the line a grid draws there: they have the header's own
       surface, or near it, so a fainter one would leave the two as one. */
    .tm-search-tree-tiles__tiles {
      flex: 1 1 auto;
      min-block-size: 0;
      background: var(--surface-subtle);
      border-block-start: var(--border-width) solid var(--border-default);
    }

    .tm-search-tree-tiles__context {
      display: block;
    }
  `,
})
export class ɵTmSearchTreeTiles {
  /** The tiles view this tree draws for: its rows, layout, selection, states and outputs. */
  readonly view: InputSignal<ɵTmSearchTiles> = input.required<ɵTmSearchTiles>();

  /** The tree the rows form. */
  readonly tree: InputSignal<ɵTmSearchTreeView> = input.required<ɵTmSearchTreeView>();

  /** The tiles, which the search field drives through the tiles view. */
  readonly tiles: Signal<TmTiles<TmPlanRow> | undefined> = viewChild<TmTiles<TmPlanRow>>(TmTiles);

  /** The words a search tree's context row carries. */
  readonly #ancestorText: Signal<string> = inject(TmLocalization).ɵtext('tm.searchTree.ancestorOfMatch');

  /** The words a browse tree's context row carries. */
  readonly #inactiveText: Signal<string> = inject(TmLocalization).ɵtext('tm.searchTree.inactive');

  /** The words a context row carries: an ancestor of a match, or an inactive row. */
  protected readonly contextText: Signal<string> = computed(() => (this.tree().form === 'search' ? this.#ancestorText() : this.#inactiveText()));

  /**
   * The tiles view's layout; while the tree has context rows, a context
   * row's bottom-start corner adds the words that say what it is.
   */
  protected readonly layout = computed<TmTileLayout<TmPlanRow>>(() => {
    const layout = this.view().layout();
    const tree = this.tree();
    if (!tree.hasContext) {
      return layout;
    }
    return {
      ...layout,
      bottomStart: (row: TmPlanRow) => {
        const own = layout.bottomStart?.(row) ?? null;
        if (!tree.context(row)) {
          return own;
        }
        // The row's own subtitle stays, followed by the words.
        const words = typeof own === 'string' ? own : (own?.text ?? '');
        return words === '' ? this.contextText() : `${words} ${this.contextText()}`;
      },
    };
  });

  /** A tree's context rows are drawn muted. */
  protected readonly rowClass = computed(() => {
    const tree = this.tree();
    return tree.hasContext ? (row: TmPlanRow): string | null => (tree.context(row) ? CONTEXT_CLASS : null) : undefined;
  });

  /**
   * Whether a row is a tree's context row.
   *
   * @param row - The row, as the tiles pass it.
   * @returns Whether it is.
   */
  protected isContext(row: unknown): boolean {
    return this.tree().context(row as TmPlanRow);
  }

  /**
   * Writes the tiles' active row to the tiles view's highlight.
   *
   * @param id - The active row's id; `null` for none.
   */
  protected active(id: TmRowId | null): void {
    this.view().activeRowId.set(id as TmId | null);
  }
}
