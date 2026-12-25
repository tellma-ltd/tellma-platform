// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
  TemplateRef,
  untracked,
  viewChild,
  type InputSignal,
  type Signal,
} from '@angular/core';
import { TmLocalization } from '@tellma/core';
import { TmModal, type TmModalRef } from '@tellma/core-ui/modal';
import { TmPopover, TmPopoverContent } from '@tellma/core-ui/popover';

import { ɵTmSearchColumnsForm } from './tm-search-columns-form';
import type { ɵTmSearchColumnEditorApi, ɵTmSearchColumnsPage } from './tm-search-columns-host';
import { ɵTM_SEARCH_COLUMNS_STRINGS_EN } from './tm-search-columns-strings';

// The search page's column editor (spec 0030 §11.1), loaded on the first
// click of the Columns button: a large popover at the button, end-aligned,
// and below `sm` an end drawer whose panes are tabs (§3.2). Its body is
// created as it opens and destroyed as it closes; every change it makes has
// already applied, so Done, Escape and an outside click only close, and
// focus goes back to the Columns button in the same frame.

/** The editor while it is open: at which button, and its drawer when it is one. */
interface TmSearchOpenEditor {
  /** The Columns button that opened it, which takes focus back. */
  readonly anchor: HTMLElement;
  /** The drawer, below `sm`; `null` for the popover. */
  readonly drawer: TmModalRef | null;
}

/**
 * The search page's column editor, a large popover from `sm` up and an end
 * drawer below. Internal to the search page, which creates it on the first
 * click of the Columns button.
 */
@Component({
  selector: 'tm-search-column-editor',
  imports: [TmPopover, TmPopoverContent, ɵTmSearchColumnsForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- From sm up: the popover at the Columns button, end-aligned. -->
    <tm-popover #popover size="lg" align="end" [aria-label]="title()" (closed)="closed()">
      <ng-template tmPopoverContent>
        <tm-search-columns-form [page]="page()" (done)="close()" />
      </ng-template>
    </tm-popover>

    <!-- Below sm: the drawer's body, its panes as tabs. -->
    <ng-template #drawerBody>
      <tm-search-columns-form [page]="page()" [drawer]="true" (done)="close()" />
    </ng-template>
  `,
})
export class ɵTmSearchColumnEditor implements ɵTmSearchColumnEditorApi {
  readonly #modal = inject(TmModal);
  readonly #l10n = inject(TmLocalization);

  /** What the page hands the editor. */
  readonly page: InputSignal<ɵTmSearchColumnsPage> = input.required<ɵTmSearchColumnsPage>();

  /** The popover. */
  private readonly popover = viewChild.required<TmPopover>('popover');

  /** The drawer's body. */
  private readonly drawerBody = viewChild.required<TemplateRef<unknown>>('drawerBody');

  /** The editor while it is open; `null` while it is closed. */
  readonly #open = signal<TmSearchOpenEditor | null>(null);

  /** The editor's name, "Choose columns", which the Columns button shares. */
  protected readonly title = this.#l10n.ɵtext('tm.search.chooseColumns');

  /** {@inheritDoc ɵTmSearchColumnEditorApi.open} */
  readonly open: Signal<boolean> = computed(() => this.#open() !== null);

  /** Registers the editor's own strings, which ship with this chunk. */
  constructor() {
    this.#l10n.ɵregisterStrings('searchColumns', ɵTM_SEARCH_COLUMNS_STRINGS_EN);
  }

  /** {@inheritDoc ɵTmSearchColumnEditorApi.toggle} */
  toggle(anchor: HTMLElement): void {
    if (untracked(this.#open) !== null) {
      this.close();
      return;
    }
    if (!untracked(this.page().drawer)) {
      this.#open.set({ anchor, drawer: null });
      this.popover().open(anchor);
      return;
    }
    const drawer = this.#modal.open(this.drawerBody(), { placement: 'end', size: 'md', title: untracked(this.title), returnFocus: anchor });
    const open: TmSearchOpenEditor = { anchor, drawer };
    this.#open.set(open);
    // A dismissal (the close button, Escape, the backdrop) forgets the drawer as Done does.
    void drawer.closed.then(() => {
      if (untracked(this.#open) === open) {
        this.#open.set(null);
      }
    });
  }

  /** Closes the editor and returns focus to the Columns button. */
  close(): void {
    const open = untracked(this.#open);
    if (open === null) {
      return;
    }
    this.#open.set(null);
    if (open.drawer !== null) {
      open.drawer.close();
    } else {
      this.popover().close();
    }
    // Focus is back on the button in the frame that closed the editor, whichever way it closed.
    open.anchor.focus();
  }

  /** Forgets the popover the user dismissed (Escape, an outside click, a Tab out). */
  protected closed(): void {
    if (untracked(this.#open)?.drawer === null) {
      this.#open.set(null);
    }
  }
}
