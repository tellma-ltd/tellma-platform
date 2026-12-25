// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { TmSupportChunkError } from './tm-support-chunk-error';
import { TmSupportRequestDetailsBody } from './tm-support-request-details-body';

// The support request details page's layout (spec 0026 §12.5), which the
// core feature's Support requests declaration names as its details layout.
// It is a thin shell: the body, in TmDetailsKit markup, is a deferred chunk
// of its own, so the details framework it imports never joins the support
// dialog's code, which loads from this entry point in the user's press.
// The shell holds the first card's box with a skeleton until the body
// takes over, and a chunk that fails to load shows client-outdated or
// offline in its place. The details frame around it draws the header, the
// status and the actions.

/**
 * The support request details layout: the request's fields, its message,
 * trace ids and downloads, and its diagnostic file's summary.
 *
 * @example
 * ```ts
 * tmEntity('core.SupportRequest', {
 *   details: () => import('@tellma/core/support').then((m) => m.TmSupportRequestDetails),
 * });
 * ```
 */
@Component({
  selector: 'tm-support-request-details',
  imports: [TmSkeleton, TmSupportChunkError, TmSupportRequestDetailsBody],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @defer (on immediate) {
      <tm-support-request-details-body />
    } @placeholder {
      <!-- While the chunk loads: the first card's box -->
      <div class="tm-support-request-details__placeholder" aria-hidden="true">
        <tm-skeleton [lines]="6" />
      </div>
    } @error {
      <tm-support-chunk-error where="tm-support-request-details" />
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .tm-support-request-details__placeholder {
      padding: var(--space-4);
    }
  `,
})
export class TmSupportRequestDetails {}
