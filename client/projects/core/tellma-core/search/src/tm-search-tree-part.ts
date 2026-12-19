// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, inject, input, type InputSignal } from '@angular/core';
import ListTree from 'lucide/dist/esm/icons/list-tree.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import { TmLocalization } from '@tellma/core';
import { TmIconRegistry } from '@tellma/core-ui/icon';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';

import type { ɵTmSearchTreeModel } from './tm-search-tree-model';

// A tree entity's parts of the search page beside its rows (spec 0030
// §16): the Tree/List toggle in the toolbar, the notice over the rows when a
// tree too large to load at once shows as a list, and a search tree's
// legend under them. They ship with the tree's model, which a tree entity's
// first read waits for, so they show with the rows and a flat entity's page
// carries none of them.

/** The toggle's icons. */
const ICONS = { list: List, 'list-tree': ListTree };

/** Which of a tree's parts a place on the page shows. */
export type ɵTmSearchTreePartName = 'toggle' | 'notice' | 'legend';

/**
 * One of a tree entity's parts of the search page. Internal to the search
 * page, which renders each part in its place.
 */
@Component({
  selector: 'tm-search-tree-part',
  imports: [TmSegment, TmSegmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let tree = model();
    @switch (part()) {
      @case ('toggle') {
        <!-- The Tree/List toggle, whose choice the view preference keeps. -->
        <tm-segmented data-tm-list labels="xl" [ariaLabel]="text.treeOrList()" [value]="tree.listChoice()" (valueChange)="choose($event)">
          <tm-segment value="tree" icon="list-tree" [label]="text.tree()" />
          <tm-segment value="list" icon="list" [label]="text.list()" />
        </tm-segmented>
      }
      @case ('notice') {
        <!-- A tree too large to load at once shows as a list this visit, and says so. -->
        @if (tree.notice()) {
          <p class="tm-search-tree-part__note" data-tm-tree-notice role="status">{{ text.treeTooLarge() }}</p>
        }
      }
      @case ('legend') {
        <!-- What a tree's grey rows are: a search tree's ancestors of matches, a browse tree's inactive rows. -->
        @if (tree.legend(); as form) {
          <p class="tm-search-tree-part__note" data-tm-tree-legend>{{ form === 'search' ? text.contextLegend() : text.inactiveLegend() }}</p>
        }
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    /* Quiet text, in the region's inline padding. */
    .tm-search-tree-part__note {
      flex: none;
      margin: 0;
      padding-block: var(--space-2);
      padding-inline: var(--space-4);
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }
  `,
})
export class ɵTmSearchTreePart {
  /** Which part this place shows. */
  readonly part: InputSignal<ɵTmSearchTreePartName> = input.required<ɵTmSearchTreePartName>();

  /** The page's tree. */
  readonly model: InputSignal<ɵTmSearchTreeModel> = input.required<ɵTmSearchTreeModel>();

  /** The parts' strings. */
  protected readonly text = (() => {
    const l10n = inject(TmLocalization);
    return {
      treeOrList: l10n.ɵtext('tm.searchTree.treeOrList'),
      tree: l10n.ɵtext('tm.searchTree.tree'),
      list: l10n.ɵtext('tm.searchTree.list'),
      treeTooLarge: l10n.ɵtext('tm.searchTree.treeTooLarge'),
      contextLegend: l10n.ɵtext('tm.searchTree.contextLegend'),
      inactiveLegend: l10n.ɵtext('tm.searchTree.inactiveLegend'),
    };
  })();

  /** Registers the toggle's icons where the app has not registered the names. */
  constructor() {
    const icons = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }
  }

  /**
   * Shows the rows as the tree or as the list the toggle chose.
   *
   * @param choice - `tree` or `list`; `null` when the toggle cleared, which it never does.
   */
  protected choose(choice: string | null): void {
    if (choice !== null && choice !== this.model().listChoice()) {
      this.model().setList(choice === 'list');
    }
  }
}
