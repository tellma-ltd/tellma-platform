// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
  type InputSignal,
  type OutputEmitterRef,
} from '@angular/core';
import Pencil from 'lucide/dist/esm/icons/pencil.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import { TmLocalization, type TmColumnInput } from '@tellma/core';
import { injectTmQueryexDraft, TmExpressionEditor } from '@tellma/core/expression-editor';
import { TmPathPicker, type TmPathNode } from '@tellma/core/path-picker';
import { TmButton } from '@tellma/core-ui/button';
import { TmCheckbox } from '@tellma/core-ui/checkbox';
import type { TmDragPayload } from '@tellma/core-ui/drag-drop';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmReorderItem, TmReorderList } from '@tellma/core-ui/reorder-list';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';

import { tmSearchShownDefaults } from './tm-search-canonical';
import type { ɵTmSearchColumnsPage } from './tm-search-columns-host';
import {
  TM_SEARCH_EXPRESSION_LABEL,
  TM_SEARCH_MAX_COLUMNS,
  tmSearchColumnKey,
  tmSearchIsExpression,
  tmSearchOneValue,
  tmSearchSameColumns,
} from './tm-search-model';
import { tmSearchColumnsFromPreference } from './tm-search-preferences';

// The column editor's body (spec 0030 §11): the header with the count, the
// Available pane (the root's path tree, then Add expression and its inline
// form) and the Shown pane (the shown columns as a reorder list, each with
// its checkbox, and an edit button on a user's expression column), then
// Reset to default and Done. Below `sm` the panes are tabs. Every change
// applies at once through the page; nothing is staged, so a dismissal only
// closes. The editor's own state is the open pane, the expression form and
// the last refusal's notice.

/** One shown column as the Shown pane lists it. */
interface TmShownColumn {
  /** Its key in the list: its path, or an expression's text after `=`, so a path and an expression never share one. */
  readonly key: string;
  /** The column input, as the page shows it. */
  readonly input: TmColumnInput<string>;
  /** The row's label: the slash label, or a user's expression column's text. */
  readonly label: string;
  /** A user's expression column's text, which heads it and which its form edits; `null` for any other column. */
  readonly expression: string | null;
}

/** The expression form, while it is open: the shown column it edits, `null` for a new one. */
interface TmExpressionForm {
  /** The column it edits; `null` while it adds one. */
  readonly editing: TmShownColumn | null;
}

/**
 * The body of the column editor: the panes, the expression form, Reset to
 * default and Done. Internal to the search page.
 */
@Component({
  selector: 'tm-search-columns-form',
  imports: [TmButton, TmCheckbox, TmExpressionEditor, TmIcon, TmPathPicker, TmReorderItem, TmReorderList, TmSegment, TmSegmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The header: the title (the drawer's own header holds it below sm) and how many columns show. -->
    <div class="tm-search-columns__header">
      @if (!drawer()) {
        <h2 class="tm-search-columns__title">{{ text.title() }}</h2>
      }
      <span class="tm-search-columns__count" data-tm-columns-count>{{ count() }}</span>
    </div>

    <!-- Below sm, the panes are tabs. -->
    @if (drawer()) {
      <tm-segmented data-tm-columns-panes [ariaLabel]="text.panes()" [(value)]="pane">
        <tm-segment value="available" [label]="text.available()" />
        <tm-segment value="shown" [label]="text.shown()" />
      </tm-segmented>
    }

    <!-- The last refusal, as it was announced. -->
    @if (notice(); as said) {
      <p class="tm-search-columns__notice" data-tm-columns-notice>{{ said }}</p>
    }

    <div class="tm-search-columns__panes">
      <!-- Available: the root's path tree, whose checkboxes add and remove columns, then Add expression. -->
      @if (!drawer() || pane() === 'available') {
        <section class="tm-search-columns__pane" data-tm-columns-available [attr.aria-label]="drawer() ? null : text.available()">
          <tm-path-picker
            class="tm-search-columns__picker"
            mode="columns"
            selection="multiple"
            draggable
            [root]="root()"
            [ariaLabel]="text.availableColumns()"
            [selected]="picked()"
            (selectedChange)="pick($event)"
          />
          @if (expressions()) {
            @if (form(); as open) {
              <!-- The inline form: the expression, checked as it is typed, and Add once the check finds no problem. -->
              <div class="tm-search-columns__form" data-tm-columns-form>
                <tm-expression-editor
                  clause="select"
                  [draft]="draft"
                  [root]="root()"
                  [rows]="2"
                  [ariaLabel]="text.expression()"
                  [(value)]="expression"
                  (submit)="commit()"
                />
                @if (refusal(); as reason) {
                  <span class="tm-search-columns__hint" data-tm-columns-refusal>{{ reason }}</span>
                }
                <div class="tm-search-columns__form-actions">
                  <button tmButton type="button" variant="ghost" size="sm" data-tm-columns-cancel (click)="closeForm()">{{ text.cancel() }}</button>
                  <button tmButton type="button" variant="primary" size="sm" data-tm-columns-commit [disabled]="!addable()" (click)="commit()">
                    {{ open.editing === null ? text.add() : text.save() }}
                  </button>
                </div>
              </div>
            } @else {
              <button
                tmButton
                type="button"
                variant="ghost"
                size="sm"
                class="tm-search-columns__add"
                data-tm-columns-add-expression
                (click)="openForm(null)"
              >
                <tm-icon [svg]="glyphs.add" />
                {{ text.addExpression() }}
              </button>
            }
          }
        </section>
      }

      <!-- Shown: the shown columns in order, each a checkbox that removes it; the tree's fields drop in at the drop index. -->
      @if (!drawer() || pane() === 'shown') {
        <section class="tm-search-columns__pane" data-tm-columns-shown [attr.aria-label]="drawer() ? null : text.shown()">
          <tm-reorder-list
            [items]="items()"
            (itemsChange)="reorder($event)"
            [itemKey]="keyOf"
            [itemLabel]="labelOf"
            [accepts]="accepts"
            [ariaLabel]="text.shownColumns()"
            (received)="receive($event.payload, $event.index)"
          >
            <ng-template tmReorderItem [tmReorderItemOf]="items()" let-item>
              <span class="tm-search-columns__row">
                <tm-checkbox class="tm-search-columns__check" [checked]="true" [disabled]="items().length === 1" (checkedChange)="remove(item)">
                  @if (item.expression !== null) {
                    <!-- A user's expression column reads as its text, as code, as its header does. -->
                    <span class="tm-search-columns__expression" [title]="item.expression">
                      <span aria-hidden="true">ƒ</span>
                      <bdi dir="ltr">{{ item.expression }}</bdi>
                    </span>
                  } @else {
                    {{ item.label }}
                  }
                </tm-checkbox>
                @if (item.expression !== null && expressions()) {
                  <button
                    tmButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-tm-columns-edit
                    [attr.aria-label]="editName(item)"
                    [title]="editName(item)"
                    (click)="openForm(item)"
                  >
                    <tm-icon [svg]="glyphs.edit" />
                  </button>
                }
              </span>
            </ng-template>
          </tm-reorder-list>
        </section>
      }
    </div>

    <!-- The footer: Reset to default applies the code default; Done closes. In a drawer, the modal footer's class pins it. -->
    <div class="tm-search-columns__footer" [class.tm-modal__footer]="drawer()">
      <button tmButton type="button" variant="ghost" data-tm-columns-reset (click)="reset()">{{ text.resetToDefault() }}</button>
      <button tmButton type="button" variant="primary" data-tm-columns-done (click)="done.emit()">{{ text.done() }}</button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
      min-block-size: 0;
    }

    .tm-search-columns__header {
      display: flex;
      gap: var(--space-2);
      align-items: baseline;
      justify-content: space-between;
    }

    .tm-search-columns__title {
      margin: 0;
      font: var(--font-heading-sm, inherit);
      font-weight: 600;
    }

    .tm-search-columns__count,
    .tm-search-columns__hint {
      color: var(--text-secondary);
    }

    .tm-search-columns__notice {
      margin: 0;
      color: var(--error);
    }

    /* The panes side by side in the popover, one at a time in the drawer; each scrolls on its own. */
    .tm-search-columns__panes {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
      gap: var(--space-4);
      min-block-size: 0;
    }

    .tm-search-columns__pane {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-inline-size: 0;
      max-block-size: 24rem;
      overflow: auto;
    }

    .tm-search-columns__add {
      align-self: flex-start;
    }

    .tm-search-columns__form {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .tm-search-columns__form-actions,
    .tm-search-columns__footer {
      display: flex;
      gap: var(--space-2);
      justify-content: flex-end;
    }

    .tm-search-columns__footer {
      justify-content: space-between;
    }

    .tm-search-columns__row {
      display: flex;
      gap: var(--space-1);
      align-items: center;
      min-inline-size: 0;
    }

    .tm-search-columns__check {
      flex: 1;
      min-inline-size: 0;
    }

    /* A user's expression: the glyph, then its text in mono, ellipsized. */
    .tm-search-columns__expression {
      display: inline-flex;
      gap: var(--space-1);
      min-inline-size: 0;
      max-inline-size: 100%;
      overflow: hidden;
      white-space: nowrap;
    }

    .tm-search-columns__expression bdi {
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: var(--font-mono);
    }
  `,
})
export class ɵTmSearchColumnsForm {
  readonly #l10n = inject(TmLocalization);
  readonly #announcer = inject(LiveAnnouncer);
  readonly #injector = inject(Injector);
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** What the page hands the editor. */
  readonly page: InputSignal<ɵTmSearchColumnsPage> = input.required<ɵTmSearchColumnsPage>();

  /** Whether the body is a drawer's: the panes as tabs, the footer pinned. */
  readonly drawer: InputSignal<boolean> = input(false);

  /** Emits on Done, so the editor closes. */
  readonly done: OutputEmitterRef<void> = output<void>();

  /** The expression form's editor, while the form is open. */
  private readonly editor = viewChild(TmExpressionEditor);

  // ---------------------------------------------------------------------------
  // What the panes show
  // ---------------------------------------------------------------------------

  /** The entity whose fields the tree lists and the expressions read. */
  protected readonly root = computed(() => this.page().setting().descriptor.name);

  /** Whether the user may add expression columns: on the search page, not in a drill-through list, whose link carries paths only. */
  protected readonly expressions = computed(() => this.page().setting().mode === 'page');

  /** The shown columns as the Shown pane lists them. */
  protected readonly items = computed<readonly TmShownColumn[]>(() => {
    const plans = new Map(
      this.page()
        .plan()
        .map((column) => [column.key, column]),
    );
    return this.page()
      .columns()
      .map((column) => {
        const key = tmSearchColumnKey(column);
        const expression = tmSearchIsExpression(column) && column.labelKey === TM_SEARCH_EXPRESSION_LABEL ? column.expression : null;
        return {
          key: tmSearchIsExpression(column) ? `=${key}` : key,
          input: column,
          label: expression ?? plans.get(key)?.label() ?? key,
          expression,
        };
      });
  });

  /** The tree's checked keys: the shown path columns'. A refused change sets a new set, so the tree takes it back. */
  protected readonly picked = linkedSignal<ReadonlySet<string>>(() => this.#pathKeys());

  /** The pane the drawer shows. */
  protected readonly pane = signal<'available' | 'shown'>('available');

  /**
   * The last refusal's text, shown until the next change; `null` for none.
   * It opens with the limit's when the page opened with more columns named
   * than it shows (spec 0030 §11.2).
   */
  protected readonly notice = linkedSignal<string | null>(() => (this.page().capped() ? this.#limit() : null));

  /** The header's count of the shown columns. */
  protected readonly count = computed(() => this.#l10n.ɵtext('tm.searchColumns.count', { count: this.items().length })());

  /** The payload kinds the Shown pane takes as drops: the tree's fields. */
  protected readonly accepts: readonly string[] = ['tm.path'];

  /** A row's key in the Shown pane. */
  protected readonly keyOf = (item: TmShownColumn): string => item.key;

  /** A row's label, which its handle's name reads. */
  protected readonly labelOf = (item: TmShownColumn): string => item.label;

  // ---------------------------------------------------------------------------
  // The expression form
  // ---------------------------------------------------------------------------

  /** The form, while it is open; `null` while Add expression shows. */
  protected readonly form = signal<TmExpressionForm | null>(null);

  /** The form's text. */
  protected readonly expression = signal('');

  /** The form's draft, which checks the expression as it is typed, only while the form is open. */
  protected readonly draft = injectTmQueryexDraft({ root: computed(() => (this.form() === null ? '' : this.root())) });

  /** Why the form's text cannot be a column, before any check: more than one value, a parameter, or a column shown already; `null` for none. */
  protected readonly refusal = computed<string | null>(() => {
    const text = this.expression().trim();
    if (text === '') {
      return null;
    }
    if (!tmSearchOneValue(text)) {
      return this.text.oneValue();
    }
    const editing = this.form()?.editing?.input;
    const columns = this.page().columns();
    if (columns.some((column) => column !== editing && tmSearchIsExpression(column) && column.expression === text)) {
      return this.text.alreadyShown();
    }
    // A shown field's key as an expression is the same select term, which the plan keeps once.
    const lower = text.toLowerCase();
    const field = columns.some((column) => !tmSearchIsExpression(column) && tmSearchColumnKey(column).toLowerCase() === lower);
    return field ? this.text.fieldShown() : null;
  });

  /** Whether Add (or Save) is enabled: once the check of the current text finds no problem. */
  protected readonly addable = computed(
    () =>
      this.expression().trim() !== '' &&
      this.refusal() === null &&
      this.draft.status() === 'checked' &&
      this.draft.diagnostics('select')().length === 0,
  );

  /** The glyphs of Add expression and of an expression column's edit button. */
  protected readonly glyphs = { add: Plus, edit: Pencil };

  /** The editor's labels. */
  protected readonly text = {
    title: this.#l10n.ɵtext('tm.search.chooseColumns'),
    panes: this.#l10n.ɵtext('tm.searchColumns.panes'),
    available: this.#l10n.ɵtext('tm.searchColumns.available'),
    shown: this.#l10n.ɵtext('tm.searchColumns.shown'),
    availableColumns: this.#l10n.ɵtext('tm.searchColumns.availableColumns'),
    shownColumns: this.#l10n.ɵtext('tm.searchColumns.shownColumns'),
    addExpression: this.#l10n.ɵtext('tm.searchColumns.addExpression'),
    expression: this.#l10n.ɵtext('tm.searchColumns.expression'),
    oneValue: this.#l10n.ɵtext('tm.searchColumns.oneValue'),
    alreadyShown: this.#l10n.ɵtext('tm.searchColumns.alreadyShown'),
    fieldShown: this.#l10n.ɵtext('tm.searchColumns.fieldShown'),
    add: this.#l10n.ɵtext('tm.searchColumns.add'),
    save: this.#l10n.ɵtext('tm.searchColumns.save'),
    cancel: this.#l10n.ɵtext('tm.searchColumns.cancel'),
    resetToDefault: this.#l10n.ɵtext('tm.searchColumns.resetToDefault'),
    done: this.#l10n.ɵtext('tm.searchColumns.done'),
  };

  // ---------------------------------------------------------------------------
  // The changes, each applied at once
  // ---------------------------------------------------------------------------

  /**
   * Takes the tree's checked keys: an unchecked field leaves, unless it is
   * the last column; a checked one joins at the end, up to the limit,
   * unless a shown expression column's text is its key.
   *
   * @param keys - The checked keys.
   */
  protected pick(keys: ReadonlySet<string>): void {
    const shown = untracked(this.picked);
    const columns = untracked(this.page().columns);
    let next: readonly TmColumnInput<string>[] = columns.filter((column) => tmSearchIsExpression(column) || keys.has(tmSearchColumnKey(column)));
    if (next.length === 0) {
      next = columns;
    }
    let refusal: string | null = null;
    for (const key of keys) {
      if (!shown.has(key)) {
        const expression = this.#asExpression(key);
        if (expression !== null) {
          refusal = expression;
          continue;
        }
        if (next.length >= TM_SEARCH_MAX_COLUMNS) {
          refusal = this.#limit();
          break;
        }
        next = [...next, key];
      }
    }
    this.#set(next);
    if (refusal !== null) {
      this.#refuse(refusal);
    }
  }

  /**
   * Removes a column its checkbox unchecked; the last one's checkbox is disabled.
   *
   * @param item - The column.
   */
  protected remove(item: TmShownColumn): void {
    const columns = untracked(this.page().columns);
    if (columns.length > 1) {
      this.#set(columns.filter((column) => column !== item.input));
    }
  }

  /**
   * Shows the columns in the order the Shown pane moved them to.
   *
   * @param items - The rows, in their new order.
   */
  protected reorder(items: readonly TmShownColumn[]): void {
    this.#set(items.map((item) => item.input));
  }

  /**
   * Takes a field dropped from the tree: a new column at the drop index, or a shown one moved there.
   *
   * @param payload - The drop's payload, whose data is the tree's node.
   * @param index - Where it dropped, 0 to the row count.
   */
  protected receive(payload: TmDragPayload, index: number): void {
    const key = (payload.data as Partial<TmPathNode> | null)?.key;
    if (typeof key !== 'string') {
      return;
    }
    const columns = untracked(this.page().columns);
    const at = columns.findIndex((column) => !tmSearchIsExpression(column) && tmSearchColumnKey(column).toLowerCase() === key.toLowerCase());
    const next = [...columns];
    if (at === -1) {
      const refusal = this.#asExpression(key) ?? (columns.length >= TM_SEARCH_MAX_COLUMNS ? this.#limit() : null);
      if (refusal !== null) {
        this.#refuse(refusal);
        return;
      }
      next.splice(index, 0, key);
    } else {
      // A shown field moves to the drop index, counted before it leaves its place.
      next.splice(at, 1);
      next.splice(at < index ? index - 1 : index, 0, columns[at]!);
    }
    this.#set(next);
  }

  /**
   * Reset to default: the code default as the user may read it, which
   * deletes the preference and drops `cols` from the URL, even when a stored
   * preference already shows the default (spec 0030 §11.4), at their
   * default widths, undoing the user's resizes.
   */
  protected reset(): void {
    const page = this.page();
    this.notice.set(null);
    page.setColumns(tmSearchShownDefaults(untracked(page.setting)));
    page.resetWidths();
    this.picked.set(this.#pathKeys());
  }

  /**
   * Opens the expression form: empty for a new column, or with a user's expression column's text to edit it.
   *
   * @param item - The column it edits; `null` for a new one.
   */
  protected openForm(item: TmShownColumn | null): void {
    this.form.set({ editing: item });
    this.expression.set(item?.expression ?? '');
    // Below sm the form is in the Available pane.
    this.pane.set('available');
    afterNextRender(() => this.editor()?.focus(), { injector: this.#injector });
  }

  /** Closes the expression form, discarding its text, and returns focus to Add expression. */
  protected closeForm(): void {
    this.form.set(null);
    this.expression.set('');
    afterNextRender(() => this.#element.querySelector<HTMLElement>('[data-tm-columns-add-expression]')?.focus(), { injector: this.#injector });
  }

  /** Adds the form's expression as a column, or replaces the one it edits, once the check finds no problem; then closes the form. */
  protected commit(): void {
    if (!this.addable()) {
      return;
    }
    const page = this.page();
    const text = this.expression().trim();
    // A declared expression's text takes its label and type (spec 0030 §11.4).
    const column = tmSearchColumnsFromPreference(untracked(page.setting).declaration, [{ expression: text }])[0]!;
    const columns = untracked(page.columns);
    const editing = this.form()?.editing ?? null;
    if (editing === null && columns.length >= TM_SEARCH_MAX_COLUMNS) {
      this.#refuse(this.#limit());
      return;
    }
    this.#set(editing === null ? [...columns, column] : columns.map((shown) => (shown === editing.input ? column : shown)));
    this.closeForm();
  }

  /**
   * An expression column's edit button's name.
   *
   * @param item - The column.
   * @returns The name.
   */
  protected editName(item: TmShownColumn): string {
    return this.#l10n.ɵtext('tm.searchColumns.edit', { label: item.label })();
  }

  /**
   * Applies a change of the shown columns through the page, and lets the
   * tree check what shows: a refused or dropped key comes unchecked again.
   *
   * @param columns - The columns.
   */
  #set(columns: readonly TmColumnInput<string>[]): void {
    const page = this.page();
    if (!tmSearchSameColumns(columns, untracked(page.columns))) {
      this.notice.set(null);
      page.setColumns(columns);
    }
    this.picked.set(this.#pathKeys());
  }

  /**
   * Refuses a column: says why, politely, and shows it until the next change.
   *
   * @param message - Why.
   */
  #refuse(message: string): void {
    this.notice.set(message);
    void this.#announcer.announce(message, 'polite');
  }

  /**
   * The limit's notice.
   *
   * @returns "You can show up to 50 columns", in the user's language.
   */
  #limit(): string {
    return this.#l10n.ɵtext('tm.searchColumns.limit', { max: TM_SEARCH_MAX_COLUMNS })();
  }

  /**
   * Why a field cannot join: a shown expression column's text is its key,
   * the same select term, which the plan keeps once.
   *
   * @param key - The field's column key.
   * @returns The notice, or `null` when the field can join.
   */
  #asExpression(key: string): string | null {
    const lower = key.toLowerCase();
    const column = untracked(this.page().columns).find((shown) => tmSearchIsExpression(shown) && shown.expression.toLowerCase() === lower);
    return column === undefined ? null : this.#l10n.ɵtext('tm.searchColumns.shownAsExpression', { label: key })();
  }

  /**
   * The shown path columns' keys, as the tree checks them.
   *
   * @returns The keys, in a new set.
   */
  #pathKeys(): ReadonlySet<string> {
    return new Set(
      this.page()
        .columns()
        .filter((column) => !tmSearchIsExpression(column))
        .map(tmSearchColumnKey),
    );
  }
}
