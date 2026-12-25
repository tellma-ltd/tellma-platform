// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, effect, EnvironmentInjector, inject, signal, untracked } from '@angular/core';
import { TmButton } from '@tellma/core-ui/button';
import type { TmEntityPick, TmEntityPickerPageData } from '@tellma/core-ui/entity-picker';
import { TM_MODAL_DATA, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import {
  provideTmPageScope,
  TmDisplayNames,
  TmEntities,
  type TmEntityDescriptor,
  type TmId,
  type TmJsonObject,
  TmLocalization,
  TmPageActions,
  type TmPropertyDescriptor,
} from '@tellma/core';
import { ɵTM_PICKER_DEPTH, type TmEntityPickerContext } from '@tellma/core/entity';

import { TmDetailsController, type TmDetailsPickerSetup } from './tm-details-controller';
import { TmDetailsDialogs } from './tm-details-dialogs';
import { TmDetailsFrame } from './tm-details-frame';
import { tmDetailsHatchOf, tmDetailsLayoutOf } from './tm-details-host';
import { tmPresentError } from './tm-details-present';
import { tmEntitySource } from './tm-details-source';

// The entity picker's Create and Edit page (spec 0031 §15, spec 0029
// §14.4): the details host and the entity's layout in the picker's modal,
// over the entity's source with no draft. Create starts from the entity's
// defaults with the picker's typed text in the display name's active slot;
// Edit opens the chosen record in edit mode at once. Save closes the modal
// with the saved record, which the picker takes as its value; a record gone
// closes it with none; Cancel, Escape, the close button and the backdrop
// ask first while there are changes. The page keeps no page state, pages
// through nothing, follows no child-row link, and publishes an overlay
// context in a page scope of its own. A chunk of its own, which the picker
// page loads with the details entry point.

/**
 * The property a new record's typed text goes in: the display name's
 * source, in the active content language's slot of a multilingual group,
 * else its first slot; `undefined` when the record does not write it.
 *
 * @param descriptor - The entity's descriptor.
 * @param rule - The entity's display-name rule.
 * @param slot - The active content language's slot.
 * @returns The property.
 */
function nameProperty(
  descriptor: TmEntityDescriptor,
  rule: { readonly source: string; readonly multilingual: boolean },
  slot: 1 | 2 | 3,
): TmPropertyDescriptor | undefined {
  const twin = (at: number): TmPropertyDescriptor | undefined =>
    descriptor.properties.find((property) => property.multilingual?.group === rule.source && property.multilingual.slot === at);
  const property = rule.multilingual ? (twin(slot) ?? twin(1)) : descriptor.property(rule.source);
  return property !== undefined && property.type === 'string' && (property.ownership === 'editable' || property.ownership === 'write-once')
    ? property
    : undefined;
}

/**
 * The entity picker's Create and Edit page: the details page of the
 * picker's entity in its modal, which closes with the saved record as the
 * picker's pick. Internal: the picker page loads it.
 */
@Component({
  selector: 'tm-details-picker-page',
  imports: [TmButton, TmDetailsFrame, TmModalFooter],
  providers: [provideTmPageScope(), TmDetailsController],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-details-picker-page' },
  styles: `
    /* A flex item of the modal's body column, as is every ancestor down to the frame's band, so the band has a definite height. */
    :host {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }
  `,
  template: `
    <!-- The page: the header's title row and the band; the modal's title names the record. -->
    <tm-details-frame />
    <!-- The footer: Cancel, then Save, which runs the page's own Save action. -->
    <div tmModalFooter>
      <button tmButton class="tm-details-picker-page__cancel" type="button" [disabled]="controller.busy()" (click)="cancel()">{{ text('cancel') }}</button>
      <button
        tmButton
        class="tm-details-picker-page__save"
        type="button"
        variant="primary"
        [disabled]="!saveEnabled() && !saving()"
        [pending]="saving()"
        (click)="save()"
      >
        {{ text('save') }}
      </button>
    </div>
  `,
})
export class TmDetailsPickerPage {
  readonly #ref: TmModalRef<unknown> = inject(TmModalRef);
  readonly #actions = inject(TmPageActions);
  readonly #dialogs = inject(TmDetailsDialogs);
  readonly #l10n = inject(TmLocalization);
  readonly #environment = inject(EnvironmentInjector);

  /** The host's state. */
  protected readonly controller: TmDetailsController<TmJsonObject> = inject(TmDetailsController);

  /** Whether Save may run now. */
  protected readonly saveEnabled = this.controller.ɵsavable;

  /** Whether Save runs. */
  protected readonly saving = computed(() => this.#actions.running().has('details.save'));

  /** The strings the footer shows, by key under `tm.details`. */
  protected readonly text: (key: string) => string = (key) => this.#l10n.ɵtext(`tm.details.${key}`)();

  /** Sets the host up over the picker's entity, and the modal over the host. */
  constructor() {
    const data = inject(TM_MODAL_DATA) as TmEntityPickerPageData;
    const context = data.context as TmEntityPickerContext;
    const entities = inject(TmEntities);
    const names = inject(TmDisplayNames);
    const ref = this.#ref;
    const controller = this.controller;
    const descriptor = entities.get(context.entity);
    const depth = inject(ɵTM_PICKER_DEPTH, { optional: true }) ?? 1;
    const id = signal<TmId | null>(context.kind === 'edit' ? ((data.id as TmId | undefined) ?? null) : null);
    // No draft: a picker's record is never resumed (spec 0031 §15).
    const source = signal({ ...tmEntitySource<TmJsonObject>(descriptor, id), draftKey: signal(null).asReadonly() }).asReadonly();

    // --- The picker's half of the host: the typed text, the saved record, the record gone, Cancel ---
    const picker: TmDetailsPickerSetup = {
      // Spec 0030 §17's depth rule: the first picker modal's grids are `picker.`'s, a nested one's `picker.2.`'s.
      gridPrefix: depth > 1 ? `picker.${depth}.` : 'picker.',
      seed: (model) => {
        const rule = entities.summary(context.entity)?.displayName;
        const typed = data.query.trim();
        const property = rule === undefined || typed === '' ? undefined : nameProperty(descriptor, rule, untracked(this.#l10n.contentSlot));
        return property === undefined ? model : { ...model, [property.json]: property.maxLength === undefined ? typed : typed.slice(0, property.maxLength) };
      },
      saved: (entity) => {
        const key = descriptor.property(descriptor.key.property)?.json ?? 'id';
        const pick: TmEntityPick<TmId, TmJsonObject> = { id: entity[key] as TmId, label: untracked(names.of(context.entity, entity)), item: entity };
        ref.close(pick);
      },
      gone: () => ref.close(null),
      cancel: () => this.#leave(),
    };
    controller.ɵsetup({
      source,
      cloneSource: signal(null).asReadonly(),
      layout: computed(() => tmDetailsLayoutOf(descriptor, context.kind === 'create')),
      routed: false,
      hatch: computed(() => tmDetailsHatchOf(descriptor) !== null),
      picker,
    });

    // --- Escape, the close button and the backdrop ask first while there are changes ---
    const dirty = (): boolean => untracked(controller.record)?.dirty() === true;
    ref.unsaved = dirty;
    ref.ɵsetCanDismiss(() => (dirty() ? this.#discards() : true));

    // --- The modal's title reads as the page's crumb and title: "Customers › New", or the display name once known ---
    const plural = entities.label(context.entity, true);
    effect(() => {
      const record = controller.title().text;
      if (record !== '') {
        const title = this.#l10n.ɵtext('tm.details.pickerTitle', { entity: plural(), record })();
        untracked(() => ref.ɵsetTitle(title));
      }
    });

    // --- Edit opens the record in edit mode at once; a record gone closes the modal with no pick ---
    let entered = false;
    effect(() => {
      if (context.kind !== 'edit') {
        return;
      }
      if (controller.error()?.kind === 'not-found') {
        // Closed after this effect run: closing destroys the page's view, whose effects run now.
        queueMicrotask(() => ref.close(null));
      } else if (!entered && controller.status() === 'ready' && controller.mode() === 'view') {
        entered = true;
        untracked(() => controller.edit());
      }
    });
  }

  /** Runs the page's Save action, as the toolbar's Save does; the modal closes with the saved record. */
  protected save(): void {
    void this.#actions.invoke('details.save', {}, 'user');
  }

  /** Cancel: closes the modal with no pick, asking first while there are changes. */
  protected cancel(): void {
    if (!this.controller.busy()) {
      void this.#leave();
    }
  }

  /**
   * Asks whether to discard the changes.
   *
   * @returns Whether to; `false` too when the question could not load, which is said.
   */
  #discards(): Promise<boolean> {
    return this.#dialogs.leave().then(
      (choice) => choice === 'discard',
      (error: unknown) => {
        void tmPresentError(this.#environment, error, { kind: 'action' });
        return false;
      },
    );
  }

  /**
   * Leaves the page with no pick, once the user agrees to discard any changes.
   *
   * @returns `false` when the user stayed.
   */
  async #leave(): Promise<boolean> {
    if (untracked(this.controller.record)?.dirty() === true && !(await this.#discards())) {
      return false;
    }
    this.#ref.close();
    return true;
  }
}
