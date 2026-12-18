// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal, type Signal } from '@angular/core';
import { TmLocalization, TmPageActions } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuEntry, type TmMenuItem, TmMenuTrigger } from '@tellma/core-ui/menu';
import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';

import type { TmSearchView } from './tm-search-model';
import type { ɵTmSearchTreeModel } from './tm-search-tree-model';

// The search toolbar's More menu (spec 0030 §3.1, §3.2): the leading group's
// `⋯` and its menu, in a chunk the host loads the first time the menu has
// anything to hold. It holds the page's menu actions, and every declared one
// in the narrowest form; below `sm`, once the first answer is in, the
// trailing group's Refresh, the view toggle and a tree's Tree/List toggle
// fold into it after them, so the trailing group is the pager alone.

/** The views the toggle offers, in its order, with their labels' keys under `tm.search`. */
const VIEWS: readonly (readonly [TmSearchView, string])[] = [
  ['grid', 'viewGrid'],
  ['tiles', 'viewTiles'],
];

/**
 * What the search host hands its More menu: the menu's own items, whether
 * the trailing group's controls fold into it, the view the rows show in and
 * a tree's model. Internal to the search page.
 */
export interface ɵTmSearchMorePage {
  /** The menu's own items: Export's and Import's below `sm`, then the page's menu actions, or every declared one there. */
  readonly actions: Signal<readonly TmMenuItem[]>;
  /** Whether Refresh, the view toggle and the Tree/List toggle fold into the menu: below `sm`, once the first answer is in, while no rows are selected. */
  readonly folded: Signal<boolean>;
  /** The view the rows show in; `null` on a page whose declared results component has no views. */
  readonly view: Signal<TmSearchView | null>;
  /** A tree entity's model, whose Tree/List choice folds into the menu; `null` for any other entity. */
  readonly tree: Signal<ɵTmSearchTreeModel | null>;
  /**
   * Shows the rows in a view, as the view toggle does.
   *
   * @param view - The view.
   */
  setView(view: TmSearchView): void;
}

/**
 * The search toolbar's More button and its menu, while the menu holds
 * anything. Internal: the search host renders it in a deferred block.
 */
@Component({
  selector: 'tm-search-more',
  imports: [TmButton, TmIcon, TmMenu, TmMenuTrigger],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The button is an item of the toolbar's own row. */
    :host {
      display: contents;
    }
  `,
  template: `
    <!-- The trigger is marked while the toolbar's own controls are folded into its menu, which a test harness reads. -->
    @if (items().length > 0) {
      <button
        tmButton
        type="button"
        variant="ghost"
        data-tm-more
        [attr.data-tm-folded]="page().folded() ? '' : null"
        [tmMenuTriggerFor]="more"
        [attr.aria-label]="label()"
      >
        <tm-icon [svg]="glyph" />
      </button>
    }
    <tm-menu #more [items]="items()" [aria-label]="label()" />
  `,
})
export class ɵTmSearchMore {
  readonly #actions = inject(TmPageActions);
  readonly #l10n = inject(TmLocalization);

  /** What the host hands the menu. */
  readonly page: InputSignal<ɵTmSearchMorePage> = input.required<ɵTmSearchMorePage>();

  /** The button's glyph. */
  protected readonly glyph = Ellipsis;

  /** The button's and the menu's name. */
  protected readonly label: Signal<string> = this.#l10n.ɵtext('tm.search.moreActions');

  /** The menu's items: its own, then, folded below `sm`, Refresh, the views and a tree's Tree/List choice. */
  protected readonly items = computed<readonly TmMenuEntry[]>(() => {
    const page = this.page();
    if (!page.folded()) {
      return page.actions();
    }
    const view = page.view();
    const tree = page.tree();
    const text = (key: string): string => this.#l10n.ɵtext(`tm.search.${key}`)();
    return [
      ...page.actions(),
      { id: 'search.refresh', label: text('refresh'), icon: RefreshCw, action: () => void this.#actions.invoke('search.refresh', {}, 'user') },
      // The views as the toggle offers them, the one shown checked.
      ...(view === null
        ? []
        : [
            {
              group: true as const,
              label: text('view'),
              items: VIEWS.map(([value, key]) => ({
                id: `search.view.${value}`,
                label: text(key),
                role: 'radio' as const,
                checked: view === value,
                action: () => page.setView(value),
              })),
            },
          ]),
      ...(tree === null ? [] : [tree.choice()]),
    ];
  });
}
