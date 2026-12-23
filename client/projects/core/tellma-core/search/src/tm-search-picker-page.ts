// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, signal, untracked } from '@angular/core';
import { TmButton } from '@tellma/core-ui/button';
import type { TmEntityMultiPick, TmEntityPick, TmEntityPickerPageData } from '@tellma/core-ui/entity-picker';
import { TM_MODAL_DATA, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import {
  provideTmPageScope,
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  tmRowsToObjects,
  TmUrls,
  type TmId,
  type TmJsonObject,
  type TmPickerDeclaration,
} from '@tellma/core';
import { ɵTM_PICKER_DEPTH, type TmEntityPickerContext } from '@tellma/core/entity';

import { TmSearchHost } from './tm-search-host';
import { ɵTM_SEARCH_PICKER, type ɵTmSearchPicker, type ɵTmSearchPickerView } from './tm-search-picker';
import { ɵTM_SEARCH_PICKER_STRINGS_EN } from './tm-search-picker-strings';

// The entity picker's advanced search (spec 0030 §17, spec 0029 §14.4): the
// search host in picker mode, in the picker's large modal. The page has no
// address and no page state; it opens over the picker's text, selected in
// the focused field, and every read applies the entity's declared picker
// filter and the field's as fixed leaves. Its rows link nowhere: activating
// one closes the modal with the pick, the row's display name and the row as
// a wire object. A multi-picker's page edits the field's whole selection
// instead: its checkboxes open over the field's ids, an activation toggles a
// row, and Done closes with every id kept and added, which it refuses above
// the picker's maximum. The modal's title names the entity, standing for the
// page's own, and the page publishes an overlay context in a page scope of
// its own. While the picker offers Create, the toolbar's New opens it over
// the page, and the record it saves is picked as an activated row is. A chunk of its own, which the picker page loads with the search
// entry point.
//
// A tree entity's picker under a filter reads a search tree, whose context
// rows (ancestors shown for a match below them) need not meet the picker's
// filters; its browse tree's context rows are inactive rows shown for the
// active rows under them. Neither is ever picked: its activation does
// nothing, and a check on it is taken back, so Done never closes with it. The rows link nowhere, a related
// row's value included: the page's URLs give no record a target.

/** A row's pick as the page remembers it: what a multi-picker's chips are labelled by. */
type TmSearchPick = TmEntityPick<TmId, TmJsonObject>;

/**
 * The URLs a picker's search page renders with: the app's, except that no
 * record has a target, so a related row's value names its row without
 * linking to it. The page's rows link nowhere, and a followed link would
 * navigate the page beneath the modal.
 *
 * @returns The URLs.
 */
function tmUnlinkedUrls(): TmUrls {
  const urls = inject(TmUrls, { skipSelf: true });
  // Every other member is the app's own, bound to it, since its state is private to it.
  return new Proxy(urls, {
    get: (target, key) => {
      if (key === 'target') {
        return (): null => null;
      }
      const value = (target as unknown as Readonly<Record<string | symbol, unknown>>)[key];
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/**
 * The entity picker's advanced search page: the search page of the picker's
 * entity in its modal, which closes with the pick, or with a multi-picker's
 * whole selection. Exported as a type only: the entity picker's page loads
 * it through `ɵtmSearchPickerPage()`, so the search page's route never
 * carries it.
 */
@Component({
  selector: 'tm-search-picker-page',
  imports: [TmButton, TmModalFooter, TmSearchHost],
  providers: [
    provideTmPageScope(),
    { provide: ɵTM_SEARCH_PICKER, useFactory: (): ɵTmSearchPicker => inject(TmSearchPickerPage).ɵsetup },
    { provide: TmUrls, useFactory: tmUnlinkedUrls },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-search-picker-page' },
  styles: `
    /* The modal's body bounds the page, with no padding of its own: the header keeps the search page's insets, and
       the grid and the tiles run to the modal's edges, as they run to the page's. */
    :host {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    /* The search page fills what the footer leaves, so its grid scrolls inside the modal. */
    tm-search-host {
      flex: 1 1 auto;
      block-size: auto;
    }
  `,
  template: `
    <!-- The search page in picker mode, over the picker's entity. -->
    <tm-search-host [entity]="entity" />
    <!-- A multi-picker's footer: Done closes with the whole selection, and says why not above the picker's maximum. -->
    @if (multiple) {
      <div tmModalFooter>
        <button tmButton type="button" variant="primary" class="tm-search-picker-page__done" [disabledReason]="overLimit()" (click)="done()">
          {{ doneText() }}
        </button>
      </div>
    }
  `,
})
export class TmSearchPickerPage {
  readonly #ref: TmModalRef<TmSearchPick | TmEntityMultiPick<TmId, TmJsonObject>> = inject(TmModalRef);
  readonly #data = inject(TM_MODAL_DATA) as TmEntityPickerPageData<TmId>;
  readonly #context = this.#data.context as TmEntityPickerContext;
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #l10n = inject(TmLocalization);
  readonly #translate = inject(TM_UI_TRANSLATE);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The host's view, once the host is made. */
  readonly #view = signal<ɵTmSearchPickerView | null>(null);

  /** The picks of the rows the page has shown checked, by id: a multi-picker's chips are labelled by them. */
  readonly #picks = new Map<TmId, TmSearchPick>();

  /** The selection's size, which Done counts. */
  readonly #count = computed(() => this.#view()?.context.selection().size ?? 0);

  /** The entity the page searches. */
  protected readonly entity: string = this.#context.entity;

  /** Whether the page edits a multi-picker's selection. */
  protected readonly multiple: boolean = this.#data.multiple === true;

  /** Done's label, with the selection's size. */
  protected readonly doneText = computed(() => this.#l10n.ɵtext('tm.searchPicker.done', { n: this.#count() })());

  /** Why Done is disabled: more ids are chosen than the picker holds; `null` while it may close. */
  protected readonly overLimit = computed(() => {
    const max = this.#data.maxItems;
    return max !== undefined && this.#count() > max ? this.#translate('entityPicker.maxItems', { max })() : null;
  });

  /** How the search host runs: the picker's text, its filters, its depth and its kind. Internal. */
  readonly ɵsetup: ɵTmSearchPicker;

  /** Sets the host up over the picker's entity, and the modal over the host. */
  constructor() {
    this.#l10n.ɵregisterStrings('searchPicker', ɵTM_SEARCH_PICKER_STRINGS_EN);
    const depth = inject(ɵTM_PICKER_DEPTH, { optional: true }) ?? 1;
    const declared = (this.#entities.declaration(this.entity)?.['picker'] as TmPickerDeclaration<string> | undefined)?.filter?.trim();
    const field = this.#context.filter?.trim();
    this.ɵsetup = {
      text: this.#data.query,
      // The entity's declared picker filter, then the field's, each a leaf of its own.
      fixedLeaves: [declared, field].filter((leaf): leaf is string => leaf !== undefined && leaf !== ''),
      // Spec 0030 §17's depth rule: the first picker modal's grids are `picker.`'s, a nested one's `picker.2.`'s.
      gridPrefix: depth > 1 ? `picker.${depth}.` : 'picker.',
      multiple: this.multiple,
      context: { routeTemplate: 'picker:search', overlay: true },
      titleId: () => this.#element.closest('[role="dialog"]')?.getAttribute('aria-labelledby') ?? null,
      attach: (view) => this.#attach(view),
      activate: (id) => this.#activate(id),
      // The toolbar's New, while the picker offers its Create.
      ...(this.#context.create === undefined ? {} : { create: (text: string) => void this.#create(text) }),
    };

    // --- A multi-picker takes back a check on a context row, and remembers each row it shows checked, with its label ---
    effect(() => {
      const view = this.#view();
      if (view === null || !this.multiple) {
        return;
      }
      const selection = view.context.selection();
      const shown = view.shown();
      untracked(() => {
        // The field's own ids stay as they came: only a check made here is taken back.
        const seeded = this.#data.ids ?? [];
        const checked = [...shown.context].filter((id) => selection.has(id) && !seeded.includes(id));
        if (checked.length > 0) {
          view.context.select(checked, 'remove');
        }
        for (const row of shown.rows) {
          const pick = selection.has(row.id) ? this.#pickOf(view, row.id) : null;
          if (pick !== null) {
            this.#picks.set(row.id, pick);
          }
        }
      });
    });

    // --- A multi-picker's changed selection is input that a reload would lose; a single picker holds none ---
    this.#ref.unsaved = () => {
      const seeded = this.#data.ids ?? [];
      const selection = untracked(this.#view)?.context.selection;
      return this.multiple && selection !== undefined && (untracked(selection).size !== seeded.length || seeded.some((id) => !untracked(selection).has(id)));
    };

    // --- The modal's title names the entity, standing for the page's own ---
    effect(() => {
      const title = this.#entities.label(this.entity, true)();
      untracked(() => this.#ref.ɵsetTitle(title));
    });

    // --- The picker's text shows selected in the focused field, so typing replaces it ---
    afterNextRender(() => {
      // The field itself: the page's tabs, which come before it, are radio inputs from lg.
      const input = this.#element.querySelector<HTMLInputElement>('tm-search-host [data-tm-search]');
      input?.focus();
      input?.select();
    });
  }

  /** Closes a multi-picker's page with the whole selection: the ids kept in the field's order, then the ones added. */
  protected done(): void {
    const view = untracked(this.#view);
    if (view === null || untracked(this.overLimit) !== null) {
      return;
    }
    const selection = untracked(view.context.selection);
    const seeded = this.#data.ids ?? [];
    // A context row is never added: the check on one is taken back as it is made.
    const ids = [...seeded.filter((id) => selection.has(id)), ...[...selection].filter((id) => !seeded.includes(id))];
    const picks = ids.map((id) => this.#picks.get(id)).filter((pick) => pick !== undefined);
    this.#ref.close({ ids, picks });
  }

  /**
   * Takes the host's view: a multi-picker's selection opens over the
   * field's ids, which show checked.
   *
   * @param view - The host's context and rows.
   */
  #attach(view: ɵTmSearchPickerView): void {
    this.#view.set(view);
    if (this.multiple) {
      view.context.select(this.#data.ids ?? [], 'replace');
    }
  }

  /**
   * Answers a row's activation: a single picker closes with the row's
   * pick; a multi-picker's row joins or leaves the selection, and the page
   * stays open. A tree's context row is no pick: its activation does
   * nothing.
   *
   * @param id - The row's id.
   */
  #activate(id: TmId): void {
    const view = untracked(this.#view);
    if (view === null || untracked(view.shown).context.has(id)) {
      return;
    }
    if (this.multiple) {
      view.context.select([id], untracked(view.context.selection).has(id) ? 'remove' : 'add');
      return;
    }
    const pick = this.#pickOf(view, id);
    if (pick !== null) {
      this.#ref.close(pick);
    }
  }

  /**
   * Runs the toolbar's New: the picker's Create opens over the page, and
   * the record it saves is picked as a row's activation picks it: a single
   * picker closes with it, and a multi-picker's selection gains it, the
   * rows read again so that it shows.
   *
   * @param text - The search field's text, which the new record's name opens with.
   */
  async #create(text: string): Promise<void> {
    const pick = await this.#context.create!(text.trim());
    const view = untracked(this.#view);
    if (pick === null || view === null) {
      return;
    }
    if (!this.multiple) {
      this.#ref.close(pick);
      return;
    }
    this.#picks.set(pick.id, pick);
    view.context.select([pick.id], 'add');
    view.context.refresh();
  }

  /**
   * A shown row's pick: its id, its display name, and the row as a wire
   * object, its cells nested by their paths.
   *
   * @param view - The host's view.
   * @param id - The row's id.
   * @returns The pick, or `null` when the row is not on screen.
   */
  #pickOf(view: ɵTmSearchPickerView, id: TmId): TmSearchPick | null {
    const shown = untracked(view.shown);
    const index = shown.rows.findIndex((row) => row.id === id);
    const cells = shown.set?.rows[index];
    if (index < 0 || cells === undefined) {
      return null;
    }
    const item = tmRowsToObjects(this.#entities.get(this.entity), { ...shown.set!, rows: [cells] })[0]!;
    return { id, label: untracked(this.#names.of(this.entity, item)), item };
  }
}

