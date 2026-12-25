// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, Injectable, Injector } from '@angular/core';
import { ɵtmChunkFailure, type ɵTmRouteErrorKind, ɵtmRetryInPlace, TmTelemetry, tmWithStrings } from '@tellma/core';
import type * as TmReportsEntry from '@tellma/core/reports';

// The code a dashboard loads beyond its own chunk: the report entry point,
// whose codec and parameter bar the page reads and whose host each report
// tile renders. A load that fails (offline, or after a deploy removed the
// chunk) follows spec 0024 §4.4's rule, as the route host does: it is
// reported, the worker checks for an update, and the page or the tile shows
// client-outdated (Reload) or offline (Try again) inline, in the primary's
// strings. Try again loads the document again after a module that failed,
// since a module that failed to load stays failed for the life of its
// document, and otherwise loads again in place, as the route host's does.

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
  /** The page's injector, whose document Try again reloads after a module that failed. */
  readonly #injector = inject(Injector);

  /**
   * Loads the report entry point. Internal: a test stands in for the network.
   *
   * @returns The entry point.
   */
  reports = (): Promise<typeof TmReportsEntry> => tmWithStrings(() => import('@tellma/core/reports'), 'reports');

  /**
   * Reports a failed load, and asks the worker whether an update explains it;
   * with none, the document may reload once, and the promise then never settles.
   *
   * @param error - What the load rejected with.
   * @param where - Where it failed, as its telemetry names it, such as `tm-dashboard-page`.
   * @param shown - Whether anything still waits for the load; a failure nobody sees asks for no reload.
   * @returns Why it failed.
   */
  async failure(error: unknown, where: string, shown = true): Promise<ɵTmDashboardChunkFailure> {
    this.#telemetry.error(error, { where });
    // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated; else the
    // recovery reload, a workaround for a Chromium bug (@tellma/core's boot/tm-script-recovery.ts).
    return { kind: await ɵtmChunkFailure(this.#injector, error, shown && 'lazy'), error };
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
    if (ɵtmRetryInPlace(this.#injector, failure.error)) {
      again();
    }
  }
}
