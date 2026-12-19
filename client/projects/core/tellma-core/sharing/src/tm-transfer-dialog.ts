// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject, Injector, signal } from '@angular/core';
import type { TmId, TmLocalization } from '@tellma/core';
import { injectTmActionDialog } from '@tellma/core/entity';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmModalFooter } from '@tellma/core-ui/modal';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { ɵTmSharingPicker } from './tm-sharing-picker';
import { ɵtmSharingStrings } from './tm-sharing-strings';
import type { TmTransferArguments } from './tm-sharing-wire';

// The Change owner dialog (spec 0034 §10.3), the `transfer` action's declared
// dialog of every shareable entity: a small modal with one user field of
// active individual members, which runs the action as `{ ownerId }` through
// the action dialog's run, on one row from its page or on a search page's
// selection. A failure shows in the dialog's alert and keeps it open.

/**
 * The Change owner dialog of a shareable entity: one new owner, sent as
 * the `transfer` action's `ownerId`. A declaration names it with the
 * primary's `tmTransferDialog()`; it opens as a small modal.
 */
@Component({
  selector: 'tm-transfer-dialog',
  imports: [TmButton, TmModalFooter, TmSkeleton, ɵTmSharingPicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-transfer-dialog' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-4);
    }
  `,
  template: `
    <!-- The new owner: an active individual member -->
    @defer (on immediate) {
      <tm-sharing-picker entity="core.User" required [filter]="filter" [label]="ownerText()" [hint]="hintText()" [(value)]="owner" />
    } @placeholder {
      <tm-skeleton [lines]="2" />
    }
    <div tmModalFooter>
      <button tmButton type="button" variant="secondary" (click)="dialog.close()">{{ cancelText() }}</button>
      <button tmButton type="button" variant="primary" data-tm-transfer [disabled]="owner() === null" [pending]="dialog.running()" (click)="apply()">
        {{ dialog.action.label() }}
      </button>
    </div>
  `,
})
export class TmTransferDialog {
  /** The modal's size, which the action dialog opens it at. */
  static readonly ɵtmModalSize = 'sm';

  /** The action dialog's context. */
  protected readonly dialog = injectTmActionDialog<TmTransferArguments>();

  readonly #localization: TmLocalization = ɵtmSharingStrings(inject(Injector));

  /** The picker's filter: individual members; queries leave inactive rows out by default. */
  protected readonly filter = "Kind = 'Individual'";

  /** The chosen owner; `null` until one is picked. */
  protected readonly owner = signal<TmId | null>(null);

  /** "New owner". */
  protected readonly ownerText = this.#localization.ɵtext('tm.sharing.transfer.owner');

  /** What a new owner can do. */
  protected readonly hintText = this.#localization.ɵtext('tm.sharing.transfer.hint');

  /** Cancel's label, the component library's. */
  protected readonly cancelText = inject(TM_UI_TRANSLATE)('confirm.cancel');

  /** Sends the action with the chosen owner; the dialog closes when it goes through. */
  protected async apply(): Promise<void> {
    const owner = this.owner();
    if (owner !== null) {
      await this.dialog.run({ ownerId: Number(owner) });
    }
  }
}
