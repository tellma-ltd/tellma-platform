// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject, input, type InputSignal, output, type OutputEmitterRef, type Signal, ViewEncapsulation } from '@angular/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmLocalization } from '@tellma/core';

// A notice in the details page's status strip (spec 0031 §5.3): a restored
// draft's, a child-row link's or the step-up notice, one at a time. It is an
// info alert filling the strip's row with the strip's own Dismiss button
// after it, since an alert has none, and it never takes focus. The frame
// renders it in a deferred block, so its code loads with the first notice.

/** A notice in the details page's status strip, with Dismiss. Internal: the frame renders it. */
@Component({
  selector: 'tm-details-notice',
  imports: [TmAlert, TmButton, TmIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-details-notice' },
  template: `
    <!-- The notice's text, then Dismiss, in one row -->
    <tm-alert class="tm-details-notice__alert" kind="info">
      <span class="tm-details-notice__row">
        <span class="tm-details-notice__text">{{ text() }}</span>
        <button
          tmButton
          class="tm-details-notice__dismiss"
          type="button"
          variant="ghost"
          size="sm"
          [attr.aria-label]="dismissText()"
          (click)="dismissed.emit()"
        >
          <tm-icon name="x" />
        </button>
      </span>
    </tm-alert>
  `,
  styles: `
    /* The notice fills the strip's row. */
    .tm-details-notice {
      display: block;
      flex: 1 1 auto;
      align-self: stretch;
      min-inline-size: 0;
    }

    .tm-details .tm-details-notice__alert.tm-alert {
      align-items: center;
      block-size: 100%;
      padding-block: 0;
      border-width: 0 0 var(--border-width);
      border-radius: 0;
    }

    .tm-details-notice__row {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-details-notice__text {
      flex: 1 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class TmDetailsNotice {
  /** The notice's text, in the active language. */
  readonly text: InputSignal<string> = input.required<string>();

  /** Emits when the user dismisses the notice. */
  readonly dismissed: OutputEmitterRef<void> = output<void>();

  /** Dismiss's name, for assistive technology. */
  protected readonly dismissText: Signal<string> = inject(TmLocalization).ɵtext('tm.details.dismiss');
}
