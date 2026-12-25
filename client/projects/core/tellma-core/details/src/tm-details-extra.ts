// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  DestroyRef,
  Directive,
  effect,
  type EmbeddedViewRef,
  inject,
  input,
  type InputSignal,
  type OnInit,
  TemplateRef,
  untracked,
  ViewContainerRef,
} from '@angular/core';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import type { TmJson, TmJsonObject } from '@tellma/core';

import { tmIsJsonObject } from './tm-details-model';
import { injectTmDetailsRecord } from './tm-details-record';

// The record's extras in a layout (spec 0031 §6, §5.1): a structural
// directive renders its template with an extra's value once the record has
// it (three skeleton lines while the record loads with nothing held,
// nothing when the read returned none), a title extra joins the header's
// badges, a header end leads the title row's end slot, and a page hatch's
// header band wraps below the compact header's title row (spec 0031 §5.4). Every extra the descriptor lists arrives with
// each read.

/** The context of a `*tmDetailsExtra` template. */
export interface TmDetailsExtraContext {
  /** A query row set extra's rows, as objects keyed by column name; any other extra's value. */
  readonly $implicit: TmJson | readonly TmJsonObject[];
  /** The extra's value as the read returned it. */
  readonly value: TmJson;
}

/**
 * Renders its template with one of the record's extras, by name: the
 * extras the entity's descriptor lists arrive with every read and save.
 * While the record loads with nothing held, three skeleton lines hold its
 * place; when the read returned no such extra, it renders nothing.
 *
 * @example
 * ```html
 * <acme-related-documents *tmDetailsExtra="'related-documents'; let rows" [rows]="rows" />
 * ```
 */
@Directive({ selector: '[tmDetailsExtra]' })
export class TmDetailsExtra implements OnInit {
  readonly #record = injectTmDetailsRecord();
  readonly #template = inject<TemplateRef<TmDetailsExtraContext>>(TemplateRef);
  readonly #container = inject(ViewContainerRef);

  /** The extra's name, as the descriptor lists it. */
  readonly tmDetailsExtra: InputSignal<string> = input.required<string>();

  /** The rendered template, and the value it shows. */
  #shown: { readonly view: EmbeddedViewRef<TmDetailsExtraContext>; readonly value: TmJson } | null = null;

  /** Whether the skeleton shows. */
  #skeleton = false;

  /**
   * Types the template's context.
   *
   * @param _directive - The directive.
   * @param _context - The context.
   * @returns Always `true`.
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- type-position-only parameter
  static ngTemplateContextGuard(_directive: TmDetailsExtra, _context: unknown): _context is TmDetailsExtraContext {
    return true;
  }

  /** Follows the record: the skeleton while it loads, then the extra's value. */
  constructor() {
    effect(() => {
      const loading = this.#record.status() === 'loading' && !this.#record.landed();
      const value = this.#record.extras()[this.tmDetailsExtra()];
      untracked(() => this.#render(loading, value));
    });
    inject(DestroyRef).onDestroy(() => this.#container.clear());
  }

  /** Refuses an extra the entity does not declare. */
  ngOnInit(): void {
    const name = this.tmDetailsExtra();
    // ngDevMode itself rather than tmDevMode(), so the production build drops the check and its message.
    if (typeof ngDevMode !== 'undefined' && ngDevMode && !this.#record.descriptor.extras.includes(name)) {
      throw new Error(`The extra '${name}' is not one ${this.#record.descriptor.name} declares: name one of its extras.`);
    }
  }

  /**
   * Renders the skeleton, the template with a value, or nothing.
   *
   * @param loading - Whether the record loads with nothing held.
   * @param value - The extra's value, or `undefined`.
   */
  #render(loading: boolean, value: TmJson | undefined): void {
    if (loading) {
      if (!this.#skeleton) {
        this.#clear();
        const skeleton = this.#container.createComponent(TmSkeleton);
        skeleton.setInput('lines', 3);
        this.#skeleton = true;
      }
      return;
    }
    if (this.#shown?.value === value && !this.#skeleton) {
      return;
    }
    this.#clear();
    if (value !== undefined) {
      const view = this.#container.createEmbeddedView(this.#template, { $implicit: rowsOf(value), value });
      this.#shown = { view, value };
    }
  }

  /** Removes what is rendered. */
  #clear(): void {
    this.#container.clear();
    this.#shown = null;
    this.#skeleton = false;
  }
}

/**
 * Renders its template after the header's badges, in the title row: a
 * layout's own badge or button, such as a workflow state chip.
 *
 * @example
 * ```html
 * <ng-template tmDetailsTitleExtra><tm-badge tone="info">{{ state() }}</tm-badge></ng-template>
 * ```
 */
@Directive({ selector: 'ng-template[tmDetailsTitleExtra]' })
export class TmDetailsTitleExtra {
  /** Registers the template with the record, whose header renders it. */
  constructor() {
    injectTmDetailsRecord().registerTitleExtra(inject<TemplateRef<unknown>>(TemplateRef), inject(DestroyRef));
  }
}

/**
 * Renders its template first in the header's title row's end slot, before
 * the page's actions, which keep their places as it arrives: the end slot
 * packs toward the row's end. Internal: the report studio's seam for its
 * count of problems. A page renders one; a second takes the first's place.
 * The template's own elements are the slot's items.
 *
 * @example
 * ```html
 * <ng-template tmDetailsHeaderEnd><tm-badge tone="error">{{ problems() }}</tm-badge></ng-template>
 * ```
 */
@Directive({ selector: 'ng-template[tmDetailsHeaderEnd]' })
export class ɵTmDetailsHeaderEnd {
  /** Sets the template as the record's header end, which the header renders, until the directive is destroyed. */
  constructor() {
    const end = injectTmDetailsRecord().headerEnd;
    const template = inject<TemplateRef<unknown>>(TemplateRef);
    end.set(template);
    // Only its own template is cleared: a second directive that took its
    // place keeps the slot when the first is destroyed after it.
    inject(DestroyRef).onDestroy(() => {
      if (untracked(end) === template) {
        end.set(null);
      }
    });
  }
}

/**
 * Renders its template in the compact header's band, below its title row,
 * where it wraps onto as many lines as it needs: a page hatch's own
 * parameters, such as a report's. An empty template draws no band; under
 * the standard header it renders nothing.
 *
 * @example
 * ```html
 * <ng-template tmDetailsHeaderBand><acme-report-parameters [report]="report()" /></ng-template>
 * ```
 */
@Directive({ selector: 'ng-template[tmDetailsHeaderBand]' })
export class TmDetailsHeaderBand {
  /** Registers the template with the record, whose header renders it. */
  constructor() {
    injectTmDetailsRecord().registerHeaderBand(inject<TemplateRef<unknown>>(TemplateRef), inject(DestroyRef));
  }
}

/**
 * An extra's value as a template gets it: a query row set's rows as
 * objects keyed by column name; any other value as it is.
 *
 * @param value - The extra's value.
 * @returns The rows, or the value.
 */
function rowsOf(value: TmJson): TmJson | readonly TmJsonObject[] {
  if (!tmIsJsonObject(value)) {
    return value;
  }
  const { columns, rows } = value as { readonly columns?: unknown; readonly rows?: unknown };
  if (!Array.isArray(columns) || !Array.isArray(rows)) {
    return value;
  }
  const names = (columns as readonly { readonly name?: unknown }[]).map((column) => String(column.name));
  return (rows as readonly (readonly TmJson[])[]).map((cells) => Object.fromEntries(names.map((name, index) => [name, cells[index] ?? null])));
}
