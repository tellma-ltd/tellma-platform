// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterEveryRender, DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';
import { Directionality } from '@angular/cdk/bidi';
import { tmKeysMatch } from '@tellma/core-ui/keys';

// The attention lists' keyboard model (spec 0028 §6.3): each list is one tab
// stop, a `ul` whose rows are `li[data-tm-row]` and whose row controls are
// the row's `[data-tm-row-control]` elements in reading order, the first
// being the row's own link. One control of the list is tabbable at a time:
// the one focus last rested on, else the first row's link. Up and Down move
// between rows, Home and End jump to the ends, and Left and Right move among
// a row's controls in the reading direction, so they swap in Arabic. Delete
// on a row asks the owner to remove it. An update that moves the focused row
// leaves focus on it, though the browser drops the focus of an element that
// moves in the document. Nor does an update activate a row the user did not
// press: a touch's click lands on whatever lies under the finger as it lifts,
// so a click opens a row only when that row was pressed. One whose press
// began on another row, outside the list or before the list was drawn does
// nothing; one that comes with no press at all, as some assistive
// technologies send it, is taken, and a press that turned into a scroll
// counts as none. When the control that held focus leaves a row that stays,
// such as a Stop that hides once asked, focus moves to the row's link; when
// the row itself leaves the list, to the row now in its place, else the
// previous one, else to whatever the owner names.

/** A row control: focusable, tabbable only while it is the list's stop. */
const CONTROL = '[data-tm-row-control]';

/**
 * Makes a list of attention rows one tab stop with a roving tabindex.
 * Internal: the attention surfaces share it.
 *
 * @example
 * ```html
 * <ul tmRovingRows (rowDelete)="clear($event)" [fallback]="heading">
 *   <li data-tm-row [attr.data-tm-id]="row.id"><a data-tm-row-control href="…">…</a><button data-tm-row-control>Clear</button></li>
 * </ul>
 * ```
 */
@Directive({
  selector: '[tmRovingRows]',
  host: {
    '(keydown)': 'keydown($event)',
    '(focusin)': 'focused($event)',
    '(focusout)': 'unfocused()',
  },
})
export class TmRovingRows {
  readonly #list = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #direction = inject(Directionality);

  /** The control focus last rested on, which is the list's tab stop while it is in the list. */
  #stop: HTMLElement | null = null;

  /** The control and the row that held focus, and the row's place, to recover focus when either leaves. */
  #focus: { readonly control: HTMLElement; readonly row: HTMLElement; readonly index: number } | null = null;

  /** Whether the user took focus from that control, so a move of its row takes none back. */
  #left = false;

  /** The row a pointer was last pressed on, until its click: `undefined` for a press on no row of the list, `null` for no press. */
  #pressed: Element | null | undefined = null;

  /** Where focus goes when the last row leaves while focused, such as the panel's heading. */
  readonly fallback = input<HTMLElement | null>(null);

  /** A row's Delete key: the row's element, whose owner removes it. */
  readonly rowDelete = output<HTMLElement>();

  /** Creates the list, which re-applies its tab stop after every render and drops a click that slid to another row. */
  constructor() {
    afterEveryRender(() => this.#sync());
    // --- Heard on the way down, before the rows' own handlers, and on the whole page, as a press may begin outside the list ---
    const gone = new AbortController();
    inject(DestroyRef).onDestroy(() => gone.abort());
    const heard = (event: Event): void => {
      const row = this.#rowOf(event);
      if (event.type === 'pointerdown') {
        this.#pressed = row;
      } else if (event.type === 'pointerup') {
        // A release with no press heard: the press began before the list was drawn, on none of its rows.
        this.#pressed ??= undefined;
      } else {
        // A click by a key, an assistive technology or code counts no press, so it is always the row's own.
        if (row && (event as MouseEvent).detail > 0 && this.#pressed !== null && this.#pressed !== row) {
          event.preventDefault();
          event.stopPropagation();
        }
        // The press ends with its click, or with the scroll it turned into.
        this.#pressed = null;
      }
    };
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click']) {
      this.#list.ownerDocument.addEventListener(type, heard, { capture: true, signal: gone.signal });
    }
  }

  /**
   * Moves focus by a list key.
   *
   * @param event - The key.
   */
  protected keydown(event: KeyboardEvent): void {
    const control = this.#controlOf(event);
    const row = this.#rowOf(event);
    if (!control || !row) {
      return;
    }
    const rows = this.#rows();
    const index = rows.indexOf(row);
    const controls = [...row.querySelectorAll<HTMLElement>(CONTROL)];
    const at = controls.indexOf(control);
    // In a right-to-left page, Left moves on to the next control.
    const rtl = this.#direction.value === 'rtl';
    let target: HTMLElement | undefined;
    if (tmKeysMatch(event, 'ArrowDown')) {
      target = this.#primary(rows[index + 1]);
    } else if (tmKeysMatch(event, 'ArrowUp')) {
      target = this.#primary(rows[index - 1]);
    } else if (tmKeysMatch(event, 'Home')) {
      target = this.#primary(rows[0]);
    } else if (tmKeysMatch(event, 'End')) {
      target = this.#primary(rows.at(-1));
    } else if (tmKeysMatch(event, 'ArrowRight') || tmKeysMatch(event, 'ArrowLeft')) {
      const forward = tmKeysMatch(event, 'ArrowRight') !== rtl;
      target = controls[at + (forward ? 1 : -1)];
    } else if (tmKeysMatch(event, 'Delete')) {
      this.rowDelete.emit(row);
    } else {
      return;
    }
    // A list key never scrolls the panel behind the rows; at an end it does nothing.
    event.preventDefault();
    target?.focus();
  }

  /**
   * Makes the control focus lands on the list's tab stop.
   *
   * @param event - The focus event.
   */
  protected focused(event: FocusEvent): void {
    const control = this.#controlOf(event);
    const row = this.#rowOf(event);
    if (control && row) {
      this.#stop = control;
      this.#left = false;
      this.#focus = { control, row, index: this.#rows().indexOf(row) };
      this.#sync();
    }
  }

  /**
   * Notes whether focus truly left its control. A row that moves drops its
   * focus too, but within a render, whose end puts it back before the
   * microtask reads it.
   */
  protected unfocused(): void {
    queueMicrotask(() => (this.#left = this.#list.ownerDocument.activeElement !== this.#focus?.control));
  }

  // --- The tab stop ---

  /** The rows, in order. */
  #rows(): HTMLElement[] {
    return [...this.#list.querySelectorAll<HTMLElement>(':scope > [data-tm-row]')];
  }

  /** The list's row an event of the page came from, if any. */
  #rowOf(event: Event): HTMLElement | undefined {
    return this.#rows().find((row) => row.contains(event.target as Node));
  }

  /** The row control an event of the list came from, if any. */
  #controlOf(event: Event): HTMLElement | null {
    return (event.target as Element).closest<HTMLElement>(CONTROL);
  }

  /** A row's own link, its first control. */
  #primary(row: HTMLElement | undefined): HTMLElement | undefined {
    return row?.querySelector<HTMLElement>(CONTROL) ?? undefined;
  }

  /** Re-applies the tab stop, gives a focused row that moved its focus back, and moves focus on when the focused row left the list. */
  #sync(): void {
    const rows = this.#rows();
    // --- A focused control that left: its row's link while the row stays; else the row in its place, the previous one, the fallback ---
    const focus = this.#focus;
    const active = this.#list.ownerDocument.activeElement;
    const lost = active === null || active === this.#list.ownerDocument.body;
    if (focus !== null && !focus.control.isConnected) {
      this.#focus = null;
      if (lost) {
        const next = focus.row.isConnected ? this.#primary(focus.row) : this.#primary(rows[Math.min(focus.index, rows.length - 1)]);
        (next ?? this.fallback())?.focus();
        return;
      }
    } else if (focus !== null && lost && !this.#left) {
      // --- A focused control whose row moved: focus stays on it, and the update scrolls nothing ---
      focus.control.focus({ preventScroll: true });
      // One that no longer takes focus, such as a disabled button, is not asked again at every render.
      this.#left = this.#list.ownerDocument.activeElement !== focus.control;
    }
    // --- The focused row's place follows the rows that insert or leave above it, so recovery finds the row in its place ---
    if (this.#focus !== null) {
      const index = rows.indexOf(this.#focus.row);
      if (index >= 0) {
        this.#focus = { ...this.#focus, index };
      }
    }
    // --- One tabbable control: the last focused one while it is in the list, else the first row's link ---
    const stop = this.#list.contains(this.#stop) ? this.#stop : (this.#primary(rows[0]) ?? null);
    this.#stop = stop;
    for (const control of this.#list.querySelectorAll<HTMLElement>(CONTROL)) {
      // The attribute, not the tabIndex property, decides: a link with no
      // href (a row whose target has no page) reports 0 there without being
      // focusable, so comparing the property would never make it the stop.
      const tabIndex = control === stop ? '0' : '-1';
      if (control.getAttribute('tabindex') !== tabIndex) {
        control.setAttribute('tabindex', tabIndex);
      }
    }
  }
}
