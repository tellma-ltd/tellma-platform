// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DestroyRef, inject, Injector, type Signal, signal } from '@angular/core';
import { ɵtmChunkFailure, type ɵTmRouteErrorKind, ɵtmRetryInPlace, TmTelemetry } from '@tellma/core';

// How the attention pages' thin shells load their bodies' chunks (the
// Notifications section of My settings, the notification open route and the
// job details page): one load at a time, and a chunk that fails to load
// (offline, or after a deploy removed it) follows spec 0024 §4.4's rule, as
// the route host does: it is reported, the worker checks for an update, and
// the shell shows client-outdated (Reload) or offline (Try again) inline, in
// the primary's strings, since the body's own ship in the chunk that failed.
// Try again follows the route host's rule: after a module that failed to
// load it loads the document again, which keeps the drafts, since the
// module stays failed for the life of its document; while the browser is
// offline the view stays; after any other failure it loads again in place.

/**
 * A shell's loads of its body's chunk, and why the last one failed. Create
 * it in the shell's injection context, which it ends with. Internal.
 */
export class TmChunkLoad {
  /** The app's telemetry, which hears of a chunk that failed to load. */
  readonly #telemetry = inject(TmTelemetry);

  /** The shell's injector, whose document Try again reloads after a module that failed. */
  readonly #injector = inject(Injector);

  /** Why the chunk did not load, or `null` while it loads or has loaded. */
  readonly #failure = signal<ɵTmRouteErrorKind | null>(null);

  /** Whether a load is in flight. */
  #loading = false;

  /** The last load, which Try again runs again in place after a failure that was no module's. */
  #last: (() => void) | null = null;

  /** What the last load rejected with, which decides what Try again does. */
  #error: unknown = null;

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
   * the view that says why. A shell torn down meanwhile asks for no reload,
   * since nobody waits for its body.
   *
   * @param load - Loads the chunk.
   * @param loaded - Takes the chunk once it loads.
   */
  run<C>(load: () => Promise<C>, loaded: (chunk: C) => void): void {
    if (this.#loading) {
      return;
    }
    this.#loading = true;
    this.#last = () => this.run(load, loaded);
    this.#failure.set(null);
    load().then(
      (chunk) => {
        this.#loading = false;
        if (!this.#ended) {
          loaded(chunk);
        }
      },
      (error: unknown) => {
        this.#error = error;
        this.#telemetry.error(error, { where: this.#where });
        if (this.#ended) {
          return;
        }
        // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated; else the
        // recovery reload, a workaround for a Chromium bug (@tellma/core's boot/tm-script-recovery.ts).
        void ɵtmChunkFailure(this.#injector, error).then((kind) => {
          this.#loading = false;
          if (!this.#ended) {
            this.#failure.set(kind);
          }
        });
      },
    );
  }

  /**
   * The offline view's Try again: after a module that failed to load, loads
   * the document again, or keeps the view while the browser is offline;
   * after any other failure, loads again in place.
   *
   * @param again - What loads again in place; the last load by default.
   */
  retry(again: (() => void) | null = this.#last): void {
    if (this.#failure() !== null && ɵtmRetryInPlace(this.#injector, this.#error)) {
      again?.();
    }
  }
}
