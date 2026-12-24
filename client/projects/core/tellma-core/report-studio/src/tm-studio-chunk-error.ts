// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject, Injector, input, signal } from '@angular/core';
import { ɵtmChunkFailure, ɵTM_ROUTE_ERROR_VIEWS, ɵTmRouteError, type ɵTmRouteErrorView, ɵtmRetryInPlace, TmTelemetry } from '@tellma/core';

// The `@error` view of the studio's Definition and Preview panels, whose
// place would otherwise stay empty, and of its checks, which have no place
// of their own: over the panels, the view's title names what will not come.
// A chunk that fails to load (offline, or after a deploy removed it) follows
// spec 0024 §4.4's rule, as the route host does: it is reported, the
// document loads again once when that loses nothing, and otherwise the view
// shows client-outdated (Reload) or offline (Try again). Angular keeps a
// deferred block that failed failed for the life of the document, so Try
// again loads the document again, unless the browser is offline or the
// definition has unsaved changes, which the app then says.

/**
 * What a part of the studio shows when its code does not load:
 * client-outdated with Reload, or offline with Try again. Internal.
 *
 * @example
 * ```html
 * @defer (on immediate) {
 *   <tm-studio-preview />
 * } @error {
 *   <tm-studio-chunk-error />
 * }
 * ```
 */
@Component({
  selector: 'tm-studio-chunk-error',
  imports: [ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The view, once the update check says why the chunk did not load. -->
    @if (view(); as view) {
      <tm-route-error [view]="view" (retry)="retry()" />
    }
  `,
})
export class TmStudioChunkError {
  /** The block's injector, whose document Try again loads again. */
  readonly #injector = inject(Injector);

  /** What the block failed with, worded as a module's failure reads, since Angular gives the block no word of its own. */
  readonly #error = new Error('Loading chunk failed: a deferred block did not load.');

  /** The key of a title that names what did not load, for a block with no place that says it; the view's own when absent. */
  readonly titleKey = input<string>();

  /** The view that says why the chunk did not load, once the update check answers. */
  protected readonly view = signal<ɵTmRouteErrorView | null>(null);

  /** Reports the failure, and asks for the recovery reload, whose refusal says which view shows. */
  constructor() {
    inject(TmTelemetry).error(this.#error, { where: 'tm-report-studio' });
    void ɵtmChunkFailure(this.#injector, this.#error).then((kind) => {
      const view = ɵTM_ROUTE_ERROR_VIEWS[kind];
      this.view.set({ ...view, title: this.titleKey() ?? view.title });
    });
  }

  /** Try again, or Reload: loads the document again, or says why it does not. */
  protected retry(): void {
    ɵtmRetryInPlace(this.#injector, this.#error);
  }
}
