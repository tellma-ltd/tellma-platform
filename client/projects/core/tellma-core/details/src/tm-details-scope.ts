// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, DestroyRef, ElementRef, inject, InjectionToken, type Signal, signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TM_ERROR_DISPLAY } from '@tellma/core-ui';

import { injectTmDetailsRecord } from './tm-details-record';

// What holds a layout's fields (spec 0031 §6.6): a card or a tab. A field
// reports whether it shows an error to the nearest one through DI, which
// reports to its own enclosing one, so a card holding a tab holding a field
// shows the field's error dot; and a field's focus() reveals every one
// around it (selects the tab, expands the card) before it focuses its
// control.

/** A card or a tab: what holds a field, and what a field reveals when it is focused. */
export class TmDetailsScope {
  /** The scope around this one, or `null` at the layout's top. */
  readonly #parent: TmDetailsScope | null;

  /** Shows this scope's own content: selects the tab, expands the card. */
  readonly #show: () => void;

  /** The error states held beneath, each a field's or an inner scope's. */
  readonly #held = signal<ReadonlySet<Signal<boolean>>>(new Set());

  /** Whether anything beneath shows an error. */
  readonly invalid: Signal<boolean> = computed(() => [...this.#held()].some((holds) => holds()));

  /**
   * A scope inside another.
   *
   * @param parent - The enclosing scope, or `null`.
   * @param show - Shows the scope's own content.
   * @param destroyRef - The scope's lifetime, which ends its report to the enclosing scope.
   */
  constructor(parent: TmDetailsScope | null, show: () => void, destroyRef: DestroyRef) {
    this.#parent = parent;
    this.#show = show;
    parent?.hold(this.invalid, destroyRef);
  }

  /**
   * Holds an error state beneath this scope, until `destroyRef` ends.
   *
   * @param shows - Whether the field or the inner scope shows an error.
   * @param destroyRef - What ends the hold.
   */
  hold(shows: Signal<boolean>, destroyRef: DestroyRef): void {
    this.#held.update((held) => new Set(held).add(shows));
    destroyRef.onDestroy(() =>
      this.#held.update((held) => {
        const next = new Set(held);
        next.delete(shows);
        return next;
      }),
    );
  }

  /** Shows this scope and every one around it, outermost last: the tab is selected and the card expanded. */
  reveal(): void {
    this.#show();
    this.#parent?.reveal();
  }
}

/**
 * Whether an element is on screen: rendered, and not in the hidden content
 * a tab, a section or a collapsed card keeps. Internal: the fields answer
 * whether they are shown with it.
 *
 * @param element - The element; `null` or `undefined` for one not rendered.
 * @returns Whether it is.
 */
export function ɵtmElementShown(element: HTMLElement | null | undefined): boolean {
  return element != null && element.closest('[inert]') === null && element.checkVisibility({ visibilityProperty: true });
}

/** The nearest card or tab. Internal: the kit's cards and tabs and the settings page's sections provide it; fields, the settings page's among them, and inner scopes inject it. */
export const TM_DETAILS_SCOPE = new InjectionToken<TmDetailsScope>('TM_DETAILS_SCOPE');

/**
 * Whether a child collection shows an error, in edit and create mode: some
 * error beneath it sits on a field the error-display policy shows (by
 * default, once that field is touched or dirty) and that is not read-only,
 * as the collection's grid decides which cells show errors. Internal: the
 * child grid, the child files and a tab over a collection read it; call it
 * in an injection context.
 *
 * @param child - The collection's json name, such as `lines`; `undefined` for a collection the entity lacks.
 * @returns Whether the collection shows an error.
 */
export function ɵtmCollectionShowsError(child: Signal<string | undefined>): Signal<boolean> {
  const record = injectTmDetailsRecord();
  const display = inject(TM_ERROR_DISPLAY);
  return computed(() => {
    const json = child();
    const form = record.form as unknown as Readonly<Record<string, FieldTree<unknown> | undefined>>;
    const state = json === undefined || record.mode() === 'view' ? undefined : form[json]?.();
    // Each error's own field decides, so an untouched cell of a row being typed into stays quiet, as in the grid.
    return (
      state !== undefined &&
      state.errorSummary().some((error) => {
        const field = error.fieldTree();
        return !field.readonly() && display({ invalid: field.invalid(), touched: field.touched(), dirty: field.dirty(), pending: field.pending() });
      })
    );
  });
}

/**
 * Holds a child collection's errors on the nearest card or tab, from
 * creation, as `ɵtmCollectionShowsError` decides them, and registers where
 * the collection renders, which a failed save's summary opens and scrolls
 * to. Internal: the child grid and the child files call it in their
 * constructors, whether or not their deferred body has rendered.
 *
 * @param child - The collection's json name, such as `lines`; `undefined` for a collection the entity lacks.
 * @param name - The collection's name, such as `Lines`.
 * @param grid - Whether a grid renders its rows.
 */
export function ɵtmHoldCollectionErrors(child: Signal<string | undefined>, name: () => string, grid: boolean): void {
  const scope = inject(TM_DETAILS_SCOPE, { optional: true });
  const destroyRef = inject(DestroyRef);
  scope?.hold(ɵtmCollectionShowsError(child), destroyRef);
  injectTmDetailsRecord().registerPlace({ name, scope, element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, grid }, destroyRef);
}
