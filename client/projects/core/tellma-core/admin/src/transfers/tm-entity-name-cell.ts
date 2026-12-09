// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal } from '@angular/core';
import { type TmColumnPlan, TmEntities, type TmPlanRow } from '@tellma/core';

// The Exports and Imports pages' Resource cell (spec 0032 §11): the stored
// entity name, such as `gl.Center`, renders as the entity's plural label in
// the active language, such as "Centers"; a name the app does not know
// shows as it is stored. The column stays the stored name, so its text
// filter finds "center" in `gl.Center`. It takes the three inputs the search
// page hands a column's display component, as the search entry point's cell
// base declares them, without importing that entry point, which this one
// never carries.

/**
 * A search cell that renders an entity's name as the entity's plural label,
 * such as "Centers" for `gl.Center`, or the name as stored when the app
 * does not know it.
 *
 * @example
 * ```ts
 * tmEntity('core.Export', { columns: [{ path: 'Resource', display: () => import('@tellma/core/admin').then((m) => m.TmEntityNameCell) }] });
 * ```
 */
@Component({
  selector: 'tm-entity-name-cell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ label() }}`,
  host: { class: 'tm-entity-name-cell' },
  styles: `
    /* One line at the row's height. */
    :host {
      display: block;
      min-inline-size: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  `,
})
export class TmEntityNameCell {
  readonly #entities = inject(TmEntities);

  /** The cell's value: the entity's stored name, such as `gl.Center`. */
  readonly value: InputSignal<unknown> = input.required<unknown>();

  /** The row. */
  readonly row: InputSignal<TmPlanRow> = input.required<TmPlanRow>();

  /** The column; `undefined` in a tile. */
  readonly column: InputSignal<TmColumnPlan | undefined> = input<TmColumnPlan | undefined>(undefined);

  /** The label, rebuilt when the value changes, which follows the language. */
  readonly #label = computed(() => {
    const name = this.value();
    return typeof name === 'string' && name !== '' ? this.#entities.label(name, true) : null;
  });

  /** The plural label; empty for no name. */
  protected readonly label = computed(() => this.#label()?.() ?? '');
}
