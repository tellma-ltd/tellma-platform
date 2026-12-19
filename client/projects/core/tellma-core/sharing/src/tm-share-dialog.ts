// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { ɵTmShareDialogBody } from './tm-share-dialog-body';

// The share dialog (spec 0034 §10.4), the `share` action's declared dialog
// of every shareable entity: a thin shell over its body, a chunk of its own,
// so the entry point the Change owner dialog also loads stays small.

/**
 * The share dialog of a shareable entity: who has access and how, staged
 * and saved as at most one `share` and one `publish`, and who can see the
 * row and why. A declaration names it with the primary's `tmShareDialog()`.
 */
@Component({
  selector: 'tm-share-dialog',
  imports: [TmSkeleton, ɵTmShareDialogBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-share-dialog-shell' },
  styles: `
    /* A column that fills the modal's body, so the body's footer holds to its bottom. */
    :host {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-block-size: 0;
    }
  `,
  template: `
    <!-- The dialog's body; skeleton lines until its chunk lands -->
    @defer (on immediate) {
      <tm-share-dialog-body />
    } @placeholder {
      <tm-skeleton [lines]="6" />
    }
  `,
})
export class TmShareDialog {}
