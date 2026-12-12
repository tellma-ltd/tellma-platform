// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, DOCUMENT, inject, InjectionToken, input, type InputSignal, type OnInit, signal } from '@angular/core';
import { ɵTM_API_UPDATES, ɵTM_ROUTE_ERROR_VIEWS, ɵTmRouteError, type ɵTmRouteErrorKind, TmTelemetry } from '@tellma/core';

// The `@error` view of the support pages' deferred blocks. A chunk that
// fails to load (offline, or after a deploy removed it) follows spec 0024
// §4.4's rule, as the route host does: it is reported, the worker checks
// for an update, and the block shows client-outdated (Reload) or offline
// (Try again) inline, in the primary's strings, since the block's own ship
// in the chunk that failed. Angular keeps a deferred block that failed
// failed for the life of the document, so offline's Try again reloads the
// page, which the service worker serves from its cache.

/**
 * Loads the page again: the document's own reload unless a test provides
 * another. Internal to the support entry point.
 */
export const TM_SUPPORT_RELOAD = new InjectionToken<() => void>('TM_SUPPORT_RELOAD', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return () => document.location.reload();
  },
});

/**
 * What a support page's deferred block shows when its chunk does not load:
 * client-outdated with Reload, or offline with Try again. Internal.
 *
 * @example
 * ```html
 * @defer (on immediate) {
 *   <tm-support-request-details-body />
 * } @error {
 *   <tm-support-chunk-error where="tm-support-request-details" />
 * }
 * ```
 */
@Component({
  selector: 'tm-support-chunk-error',
  imports: [ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: block;
    }
  `,
  template: `
    <!-- The view, once the update check says why the chunk did not load -->
    @if (kind(); as kind) {
      <tm-route-error [view]="views[kind]" (retry)="reload()" />
    }
  `,
})
export class TmSupportChunkError implements OnInit {
  /** The app's telemetry, which hears of the failed load. */
  readonly #telemetry = inject(TmTelemetry);

  /** The worker's update check, which tells an outdated client from an offline one. */
  readonly #updates = inject(ɵTM_API_UPDATES);

  /** Loads the page again, for Try again. */
  readonly #reload = inject(TM_SUPPORT_RELOAD);

  /** Where a failed load is reported from, as its telemetry names it, such as `tm-support-request-details`. */
  readonly where: InputSignal<string> = input.required<string>();

  /** The inline views of a chunk that did not load. */
  protected readonly views = ɵTM_ROUTE_ERROR_VIEWS;

  /** Why the chunk did not load, once the update check answers. */
  protected readonly kind = signal<ɵTmRouteErrorKind | null>(null);

  /** Reports the failure, and asks the worker whether an update explains it. */
  ngOnInit(): void {
    this.#telemetry.error(new Error('A deferred chunk did not load.'), { where: this.where() });
    // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated.
    void this.#updates.check().then((update) => this.kind.set(update === 'ready' || update === 'failed' ? 'client-outdated' : 'offline'));
  }

  /** Offline's Try again: loads the page again, since the failed block cannot load in this document. */
  protected reload(): void {
    this.#reload();
  }
}
