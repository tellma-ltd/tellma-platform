// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal, type Signal } from '@angular/core';
import type { TmReportDimension } from '@tellma/core';
import type { TmPathNode } from '@tellma/core/path-picker';
import { TmButton } from '@tellma/core-ui/button';
import { TmDragDrop, type TmDragPayload, type TmDrop, TmDropTarget } from '@tellma/core-ui/drag-drop';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmReorderEmpty, TmReorderItem, TmReorderList } from '@tellma/core-ui/reorder-list';
import X from 'lucide/dist/esm/icons/x.mjs';

import { TmStudioItemEditor } from './tm-studio-item-editor';
import { ɵtmStudioAccepts, ɵtmStudioAggregates, ɵtmStudioText, type ɵTmStudioList } from './tm-studio-model';
import { ɵTmStudioState } from './tm-studio-state';

// A term list of the studio (spec 0034 §12.3, §12.5): a reorder list that
// takes fields dragged from the path picker at the drop index, each item a
// button that opens its editor below the list, one at a time, with its
// label, its expression in mono and its tags, and a named remove button. A
// measure list refuses a date part; the attributes take the row
// dimension's own paths. A summary's columns end in a zone that adds a
// dropped field's sum.

/** The drag kind of a path picker's field. */
const PATH_KIND = 'tm.path';

/** The next id suffix of an item editor. */
let nextId = 0;

/**
 * A term list with its open item's editor. Internal.
 */
@Component({
  selector: 'tm-studio-terms',
  imports: [TmButton, TmDropTarget, TmIcon, TmReorderEmpty, TmReorderItem, TmReorderList, TmStudioItemEditor],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-terms', '[attr.data-list]': 'list()' },
  template: `
    <!-- The hint while a drag this list takes is in flight. -->
    @if (hinted()) {
      <span class="tm-studio-terms__hint" aria-hidden="true">{{ state.text('dropToAdd') }}</span>
    }

    <!-- The terms: reordered by pointer or keyboard; a dragged field lands at the drop index. -->
    <tm-reorder-list
      size="sm"
      [items]="terms()"
      (itemsChange)="state.setTerms(list(), $event)"
      [itemKey]="state.keyOf"
      [itemLabel]="labelOf"
      [accepts]="accepts()"
      [ariaLabel]="heading()"
      [readonly]="state.readOnly()"
      (received)="onReceived($event.payload, $event.index)"
    >
      <ng-template tmReorderItem [tmReorderItemOf]="terms()" let-term>
        <div class="tm-studio-terms__item">
          <!-- The item: activating it opens its editor below the list. -->
          <button
            type="button"
            class="tm-studio-terms__open"
            [attr.aria-expanded]="isOpen(term)"
            [attr.aria-controls]="isOpen(term) ? editorId : null"
            [attr.aria-labelledby]="labelledBy(term)"
            (click)="toggle(term)"
          >
            <!-- The name: "Edit" with the label, or the label alone when nothing can be edited, then the expression and the tags as shown. -->
            <span class="tm-studio-terms__hidden" [id]="partId(term, 'name')">{{ state.readOnly() ? labelOf(term) : state.text('item.open', { label: labelOf(term) }) }}</span>
            <span class="tm-studio-terms__label" aria-hidden="true">{{ labelOf(term) }}</span>
            <span class="tm-studio-terms__expr" dir="ltr" [id]="partId(term, 'expr')">{{ textOf(term) }}</span>
            @if (tagsOf(term); as tags) {
              @if (tags.length > 0) {
                <span class="tm-studio-terms__tags" [id]="partId(term, 'tags')">
                  @for (tag of tags; track tag) {
                    <span class="tm-studio-terms__tag">{{ tag }}</span>
                  }
                </span>
              }
            }
          </button>
          <button
            type="button"
            tmButton
            variant="ghost"
            size="sm"
            class="tm-studio-terms__remove"
            [attr.aria-label]="state.text('item.remove', { label: labelOf(term) })"
            [disabled]="!state.editable()"
            (click)="state.removeTerm(list(), term)"
          >
            <tm-icon [svg]="removeGlyph" />
          </button>
        </div>
      </ng-template>
      <ng-template tmReorderEmpty>
        @if (!state.readOnly()) {
          <p class="tm-studio-terms__empty">{{ state.text('empty') }}</p>
        }
      </ng-template>
    </tm-reorder-list>

    <!-- A summary's columns end in a zone that adds a dropped field's sum, or its count. -->
    @if (list() === 'columns' && state.kind() === 'Summary' && !state.readOnly()) {
      <div class="tm-studio-terms__sum" tmDropTarget [accepts]="sumAccepts()" (dropped)="onSum($event)">
        {{ state.text('dropSum') }}
      </div>
    }

    <!-- The open item's editor, in place below its list. -->
    @if (open(); as opened) {
      <div class="tm-studio-terms__editor" [id]="editorId">
        @defer (on immediate) {
          <tm-studio-item-editor [list]="list()" [term]="opened.term" [index]="opened.index" />
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .tm-studio-terms__hint {
      color: var(--text-link);
      font-size: var(--text-xs);
    }

    .tm-studio-terms__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .tm-studio-terms__item {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      min-inline-size: 0;
    }

    .tm-studio-terms__open {
      position: relative;
      display: flex;
      flex: 1 1 auto;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--space-1) var(--space-2);
      min-inline-size: 0;
      padding: var(--space-1);
      border: 0;
      border-radius: var(--radius-sm);
      background: none;
      color: var(--text-strong);
      font: inherit;
      text-align: start;
      cursor: pointer;
      user-select: text;
    }

    .tm-studio-terms__open:hover {
      background: var(--surface-hover);
    }

    .tm-studio-terms__open:focus-visible {
      outline: 2px solid var(--focus-ring);
    }

    .tm-studio-terms__open[aria-expanded='true'] {
      background: var(--surface-selected);
    }

    .tm-studio-terms__expr {
      overflow: hidden;
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: var(--text-xs);
      text-overflow: ellipsis;
      white-space: nowrap;
      unicode-bidi: isolate;
    }

    .tm-studio-terms__tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1);
    }

    .tm-studio-terms__tag {
      padding-inline: var(--space-1);
      border-radius: var(--radius-sm);
      background: var(--surface-sunken);
      color: var(--text-secondary);
      font-size: var(--text-xs);
    }

    .tm-studio-terms__empty {
      margin: 0;
      padding: var(--space-2);
      color: var(--text-muted);
      font-size: var(--text-sm);
    }

    /* A summary's sum zone: dashed, tinted while a drop it takes hovers it. */
    .tm-studio-terms__sum {
      padding: var(--space-2);
      border: var(--border-width) dashed var(--border-strong);
      border-radius: var(--radius-sm);
      color: var(--text-muted);
      font-size: var(--text-sm);
      text-align: center;
    }

    .tm-studio-terms__editor {
      padding: var(--space-2);
      border-radius: var(--radius-sm);
      background: var(--surface-sunken);
    }
  `,
})
export class TmStudioTerms {
  /** The list. */
  readonly list: InputSignal<ɵTmStudioList> = input.required<ɵTmStudioList>();

  /** The list's name, as its section's heading reads. */
  readonly heading: InputSignal<string> = input.required<string>();

  /** The studio's state. */
  protected readonly state = inject(ɵTmStudioState);

  readonly #drag = inject(TmDragDrop);

  /** The remove buttons' glyph. */
  protected readonly removeGlyph = X;

  /** The id of the open item's editor. */
  protected readonly editorId = `tm-studio-editor-${nextId++}`;

  /**
   * The id of a part of a term's item.
   *
   * @param term - The term.
   * @param part - The part: its name, its expression or its tags.
   * @returns The id.
   */
  protected partId(term: TmReportDimension, part: 'name' | 'expr' | 'tags'): string {
    return `${this.editorId}-${this.state.keyOf(term)}-${part}`;
  }

  /**
   * The ids that name a term's item: "Edit" with its label, its expression,
   * then its tags when it has any.
   *
   * @param term - The term.
   * @returns The ids, space-separated.
   */
  protected labelledBy(term: TmReportDimension): string {
    const parts = [this.partId(term, 'name'), this.partId(term, 'expr')];
    if (this.tagsOf(term).length > 0) {
      parts.push(this.partId(term, 'tags'));
    }
    return parts.join(' ');
  }

  /** The list's terms. */
  protected readonly terms: Signal<readonly TmReportDimension[]> = computed(() => this.state.terms(this.list()));

  /** The field in flight, when it is a path picker's. */
  readonly #dragged = computed(() => {
    const payload = this.#drag.current();
    return payload?.kind === PATH_KIND ? (payload.data as TmPathNode) : null;
  });

  /** The kinds the list takes now: a path, unless the list is full or refuses the field in flight. */
  protected readonly accepts: Signal<readonly string[]> = computed(() => (this.#takes(this.list()) ? [PATH_KIND] : []));

  /** The kinds the summary's sum zone takes now. */
  protected readonly sumAccepts: Signal<readonly string[]> = computed(() => (this.#takes('sum') ? [PATH_KIND] : []));

  /** Whether a drag the list takes is in flight, which shows the hint. */
  protected readonly hinted = computed(() => this.#dragged() !== null && this.accepts().length > 0);

  /** The open item of this list, with its position. */
  protected readonly open = computed(() => {
    const open = this.state.open();
    if (open === null || open.list !== this.list()) {
      return null;
    }
    const terms = this.terms();
    const index = terms.findIndex((term) => this.state.keyOf(term) === open.key);
    return index === -1 ? null : { term: terms[index]!, index };
  });

  /**
   * A term's label.
   *
   * @param term - The term.
   * @returns The label.
   */
  protected readonly labelOf = (term: TmReportDimension): string => this.state.labelOf(term);

  /**
   * A term's text: its path or its expression.
   *
   * @param term - The term.
   * @returns The text.
   */
  protected textOf(term: TmReportDimension): string {
    return ɵtmStudioText(term);
  }

  /**
   * A term's tags: Aggregate, Descending, Flat and Collapsed (a tree or an expansion turned off), its decimals and its attributes.
   *
   * @param term - The term.
   * @returns The tags' texts.
   */
  protected tagsOf(term: TmReportDimension): readonly string[] {
    const tags: string[] = [];
    if (this.state.kind() === 'Summary' && ɵtmStudioAggregates(term.expr)) {
      tags.push(this.state.text('tag.aggregate'));
    }
    if (term.order === 'desc') {
      tags.push(this.state.text('tag.descending'));
    }
    // A dimension's tree and auto-expand are on by default: only one turned off is tagged.
    if (term.tree === false) {
      tags.push(this.state.text('tag.flat'));
    }
    if (term.expand === false) {
      tags.push(this.state.text('tag.collapsed'));
    }
    if (term.format?.decimals !== undefined) {
      tags.push(this.state.text('tag.decimals', { n: term.format.decimals }));
    }
    if ((term.attributes?.length ?? 0) > 0) {
      tags.push(this.state.text('tag.attributes', { n: term.attributes!.length }));
    }
    return tags;
  }

  /**
   * Whether a term's editor is open.
   *
   * @param term - The term.
   * @returns Whether it is.
   */
  protected isOpen(term: TmReportDimension): boolean {
    return this.open()?.term === term;
  }

  /**
   * Opens a term's editor, closing any other, or closes it.
   *
   * @param term - The term.
   */
  protected toggle(term: TmReportDimension): void {
    const key = this.state.keyOf(term);
    this.state.open.update((open) => (open?.key === key ? null : { list: this.list(), key }));
  }

  /**
   * Adds a dropped field at the drop index.
   *
   * @param payload - The drag's payload.
   * @param index - Where it landed.
   */
  protected onReceived(payload: TmDragPayload, index: number): void {
    if (payload.kind === PATH_KIND) {
      this.state.add(this.list(), payload.data as TmPathNode, payload.text, 'drag', index);
    }
  }

  /**
   * Adds a field dropped on the sum zone as the summary's last column.
   *
   * @param drop - The drop.
   */
  protected onSum(drop: TmDrop): void {
    this.state.add('sum', drop.payload.data as TmPathNode, drop.payload.text, 'drag');
  }

  /**
   * Whether a target takes the field in flight now, or any field while none is.
   *
   * @param target - The list, or the sum zone.
   * @returns Whether it does.
   */
  #takes(target: ɵTmStudioList | 'sum'): boolean {
    if (!this.state.editable()) {
      return false;
    }
    const list = target === 'sum' ? 'columns' : target;
    if (this.terms().length >= this.state.max(list)) {
      return false;
    }
    const node = this.#dragged();
    return node === null || ɵtmStudioAccepts(target, node, this.state.document().pivot?.rows[0]);
  }
}
