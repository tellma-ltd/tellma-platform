// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT, inject, Injectable } from '@angular/core';
import { ɵTM_API_UPDATES, type ɵTmRouteErrorKind, TmTelemetry } from '@tellma/core';
import type * as TmReportsEntry from '@tellma/core/reports';

// The code a dashboard loads beyond its own chunk: the report entry point,
// whose codec and parameter bar the page reads and whose host each report
// tile renders. A load that fails (offline, or after a deploy removed the
// chunk) follows spec 0024 §4.4's rule, as the route host does: it is
// reported, the worker checks for an update, and the page or the tile shows
// client-outdated (Reload) or offline (Try again) inline, in the primary's
// strings. Try again loads the document again after a module that failed,
// since a module that failed to load stays failed for the life of its
// document, and otherwise loads again in place.

// What a module that failed to load throws, in each engine and bundler: the
// route host's own test, repeated here since the primary entry point, which
// holds it, has no room left in its budget for one more export.
const CHUNK_ERROR = /dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i;

/**
 * Whether an error is a module that failed to load, by its message.
 *
 * @param error - What was thrown or rejected.
 * @returns True for a module that did not load.
 */
function isChunkError(error: unknown): boolean {
  return CHUNK_ERROR.test(String((error as { message?: unknown } | null)?.message ?? error));
}

/** Why a load failed: the view that says so, and what was thrown. Internal. */
export interface ɵTmDashboardChunkFailure {
  /** The view: client-outdated when the worker has, or failed to get, an update; else offline. */
  readonly kind: ɵTmRouteErrorKind;
  /** What the load rejected with, which decides what Try again does. */
  readonly error: unknown;
}

/**
 * The dashboard's loads of the report entry point, and the way back from a
 * failed one. Internal: the dashboard page and the report tile's body read
 * it; a test stands in for the network.
 */
@Injectable({ providedIn: 'root' })
export class ɵTmDashboardChunks {
  readonly #telemetry = inject(TmTelemetry);
  readonly #updates = inject(ɵTM_API_UPDATES);
  readonly #document = inject(DOCUMENT);

  /**
   * Loads the report entry point. Internal: a test stands in for the network.
   *
   * @returns The entry point.
   */
  reports = (): Promise<typeof TmReportsEntry> => import('@tellma/core/reports');

  /**
   * Reports a failed load, and asks the worker whether an update explains it.
   *
   * @param error - What the load rejected with.
   * @param where - Where it failed, as its telemetry names it, such as `tm-dashboard-page`.
   * @returns Why it failed.
   */
  async failure(error: unknown, where: string): Promise<ɵTmDashboardChunkFailure> {
    this.#telemetry.error(error, { where });
    // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated.
    const update = await this.#updates.check();
    return { kind: update === 'ready' || update === 'failed' ? 'client-outdated' : 'offline', error };
  }

  /**
   * Offline's Try again. After a module that failed to load, it loads the
   * document again, unless the browser is offline, when the view stays, as a
   * reload would land on the browser's own offline page; after any other
   * failure, it loads again in place.
   *
   * @param failure - The failure.
   * @param again - Loads again in place.
   */
  retry(failure: ɵTmDashboardChunkFailure, again: () => void): void {
    if (!isChunkError(failure.error)) {
      again();
    } else if (this.#document.defaultView?.navigator.onLine !== false) {
      this.#document.location.reload();
    }
  }
}
