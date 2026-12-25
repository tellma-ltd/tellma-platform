// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { booleanAttribute, ChangeDetectionStrategy, Component, input, model, output, signal } from '@angular/core';
import type { InputSignal, InputSignalWithTransform, ModelSignal, OutputEmitterRef } from '@angular/core';
import type { TmId, TmJson } from '@tellma/core';
import { TmEntityField, TmEntityMultiField } from '@tellma/core/entity-editing';
import { TmFormField } from '@tellma/core-ui/form-field';

// The sharing dialogs' entity fields, in a chunk of their own that each
// dialog defers: Add people and Add roles in the share dialog, which add a
// row per pick and clear themselves, and the transfer dialog's new owner.
// They are the edit side's fields, so the dialogs' own chunk never reaches
// @tellma/core/entity-editing statically.

/** A pick: the row's id and the row, when the picker had it. */
export interface ɵTmSharingPick {
  /** The picked row's id. */
  readonly id: TmId;
  /** The picked row, as the picker read it. */
  readonly row?: TmJson;
}

/**
 * A labelled entity field of the sharing dialogs: in `multiple` mode one
 * that adds each pick and empties itself, else one that holds its value.
 * Internal: the sharing dialogs defer it.
 */
@Component({
  selector: 'tm-sharing-picker',
  imports: [TmEntityField, TmEntityMultiField, TmFormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-sharing-picker' },
  styles: `
    :host {
      display: block;
    }
  `,
  template: `
    <tm-form-field [label]="label()" [hint]="hint()">
      @if (multiple()) {
        <!-- Each pick becomes a row of the dialog, and the field empties again -->
        <tm-entity-multi-field [entity]="entity()" [filter]="filter()" [create]="false" [(value)]="chosen" (picked)="add($event.id, $event.item)" />
      } @else {
        <!-- The one value the dialog sends -->
        <tm-entity-field [entity]="entity()" [filter]="filter()" [create]="false" [required]="required()" [(value)]="value" />
      }
    </tm-form-field>
  `,
})
export class ɵTmSharingPicker {
  /** The entity picked from, such as `core.User`. */
  readonly entity: InputSignal<string> = input.required<string>();

  /** The Queryex filter the field searches under. */
  readonly filter: InputSignal<string | null> = input<string | null>(null);

  /** The label. */
  readonly label: InputSignal<string> = input.required<string>();

  /** The hint under the field. */
  readonly hint: InputSignal<string> = input('');

  /** Whether each pick is added and the field empties, rather than holding one value. */
  readonly multiple: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** Whether a single value is required. */
  readonly required: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** The single value. */
  readonly value: ModelSignal<TmId | null> = model<TmId | null>(null);

  /** Each pick in `multiple` mode. */
  readonly picked: OutputEmitterRef<ɵTmSharingPick> = output<ɵTmSharingPick>();

  /** The multi-field's chips, emptied after each pick. */
  protected readonly chosen = signal<readonly TmId[]>([]);

  /**
   * Adds a pick and empties the field.
   *
   * @param id - The picked row's id.
   * @param row - The picked row, when the picker had it.
   */
  protected add(id: TmId, row: unknown): void {
    this.picked.emit({ id, ...(row !== undefined && { row: row as TmJson }) });
    this.chosen.set([]);
  }
}
