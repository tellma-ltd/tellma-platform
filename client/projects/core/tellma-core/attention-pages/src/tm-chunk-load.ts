// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DestroyRef, inject, type Signal, signal } from '@angular/core';
import { ɵTM_API_UPDATES, type ɵTmRouteErrorKind, TmTelemetry } from '@tellma/core';

// How the attention pages' thin shells load their bodies' chunks (the
// Notifications section of My settings, the notification open route and the
// job details page): one load at a time, and a chunk that fails to load
// (offline, or after a deploy removed it) follows spec 0024 §4.4's rule, as
// the route host does: it is reported, the worker checks for an update, and
// the shell shows client-outdated (Reload) or offline (Try again, which
// loads the chunk again) inline, in the primary's strings, since the body's
// own ship in the chunk that failed.

/**
 * A shell's loads of its body's chunk, and why the last one failed. Create
 * it in the shell's injection context, which it ends with. Internal.
 */
export class TmChunkLoad {
  /** The app's telemetry, which hears of a chunk that failed to load. */
  readonly #telemetry = inject(TmTelemetry);

  /** The worker's update check, which tells an outdated client from an offline one. */
  readonly #updates = inject(ɵTM_API_UPDATES);

  /** Why the chunk did not load, or `null` while it loads or has loaded. */
  readonly #failure = signal<ɵTmRouteErrorKind | null>(null);

  /** Whether a load is in flight. */
  #loading = false;

  /** Whether the shell is torn down, so a late chunk is dropped. */
  #ended = false;

  /** Where a failed load is reported from, as its telemetry names it. */
  readonly #where: string;

  /** Why the chunk did not load, or `null` while it loads or has loaded. */
  readonly failure: Signal<ɵTmRouteErrorKind | null> = this.#failure.asReadonly();

  /**
   * Creates the loads of one shell.
   *
   * @param where - Where a failed load is reported from, such as `tm-job-details`.
   */
  constructor(where: string) {
    this.#where = where;
    inject(DestroyRef).onDestroy(() => (this.#ended = true));
  }

  /**
   * Loads the chunk, unless a load is in flight, and hands it on while the
   * shell lasts. A failure is reported, and the worker's update check picks
   * the view that says why.
   *
   * @param load - Loads the chunk.
   * @param loaded - Takes the chunk once it loads.
   */
  run<C>(load: () => Promise<C>, loaded: (chunk: C) => void): void {
    if (this.#loading) {
      return;
    }
    this.#loading = true;
    this.#failure.set(null);
    load().then(
      (chunk) => {
        this.#loading = false;
        if (!this.#ended) {
          loaded(chunk);
        }
      },
      (error: unknown) => {
        this.#telemetry.error(error, { where: this.#where });
        // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated.
        void this.#updates.check().then((update) => {
          this.#loading = false;
          if (!this.#ended) {
            this.#failure.set(update === 'ready' || update === 'failed' ? 'client-outdated' : 'offline');
          }
        });
      },
    );
  }
}
