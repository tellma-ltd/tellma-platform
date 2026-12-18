// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, Injectable, type Injector, untracked } from '@angular/core';

import { TmApi } from '../api/tm-api';
import { TM_API_UPDATES } from '../api/tm-api-seams';
import { tmReadRecoveryMark, tmRecoveryAllowed, TM_RECOVERY_KEY, type TmLostScript, type TmRecoveryMark } from '../boot/tm-script-recovery';
import { TmPageContexts } from '../context/tm-page-contexts';
import { TmTelemetry } from '../observe/tm-telemetry';
import type { TmRouteErrorKind } from '../routes/tm-route-error';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { tmWriteItem } from '../state/tm-storage-json';
import { tmIsChunkError } from './tm-chunk-error';

// The app's side of the recovery reload, a temporary workaround for a
// Chromium bug: what it is, its guards and when to remove it are explained
// once, in boot/tm-script-recovery.ts. Here a route's or a page's chunk that
// failed to load reloads the document once, when the worker's update check
// found no newer version, and only while nothing a reload would lose is at
// stake; and the next document reports the reload once it shows its page,
// or loses a chunk first.

/** How soon after a recovery reload's mark a document must have started to be that reload's own. */
const RELOADED_MS = 5_000;

/** A promise that never settles: the document is going. */
const NEVER = new Promise<never>(() => undefined);

/**
 * The recovery reload of a route's or a page's chunk that failed to load,
 * and its report. Internal: the route host, the root's navigation failure
 * and the chunk-error views ask it through `tmChunkFailure`.
 */
@Injectable({ providedIn: 'root' })
export class TmChunkRecovery {
  readonly #host = inject(TM_SESSION_HOST);
  readonly #telemetry = inject(TmTelemetry);
  readonly #contexts = inject(TmPageContexts);
  readonly #api = inject(TmApi);

  /** Whether this document has reported the tab's last recovery reload, or found none to report. */
  #reported = false;

  /**
   * Reports the tab's last recovery reload, once, as this document's first
   * page shows: it loaded when this is the document the reload started.
   * Internal: the route host calls it once its page has rendered, and the
   * root's navigation failure as a navigation to a route without a host
   * lands.
   */
  ɵlanded(): void {
    this.#report((mark) => performance.timeOrigin - mark.at < RELOADED_MS);
  }

  /**
   * Loads the document again after a chunk failed to load, when the guards
   * allow: the failure is a module's, no write is in flight, neither the page
   * nor a dialog over it holds unsaved changes, and no recovery reload ran in
   * this tab within the window. The caller passes a kind only when a
   * controlling worker has just reached the server, so the browser is online. Either way, a
   * reload that started this document and has not been reported is reported
   * as not loaded.
   *
   * @param error - What the load rejected with.
   * @param kind - Whose chunk it was, a route's or a page's; `false` where
   *   the document must not reload, as when no worker controls the page.
   * @returns Whether the document is reloading.
   */
  reload(error: unknown, kind: TmLostScript | false): boolean {
    // A failure before this document showed its page means the reload that started it did not land.
    this.#report(() => false);
    if (!kind || !tmIsChunkError(error) || this.#unsaved() || !tmRecoveryAllowed(this.#host.sessionStorage, kind, Date.now())) {
      return false;
    }
    this.#host.location.reload();
    return true;
  }

  /** Whether a reload would lose something: a write in flight, or unsaved changes on the page or a dialog over it. */
  #unsaved(): boolean {
    return untracked(
      () =>
        this.#api.writesInFlight() > 0 ||
        [this.#contexts.current(), ...this.#contexts.overlays()].some(
          (context) => !!context && ((context.state() as { dirty?: unknown } | null)?.dirty === true || !!context.form?.dirty()),
        ),
    );
  }

  /**
   * Reports the tab's last recovery reload, unless it was reported, the
   * first time this document asks.
   *
   * @param loaded - Whether the reloaded document loaded.
   */
  #report(loaded: (mark: TmRecoveryMark) => boolean): void {
    if (!this.#reported) {
      this.#reported = true;
      const storage = this.#host.sessionStorage;
      const mark = tmReadRecoveryMark(storage);
      // Only a reload that started before this document: one this document starts is the next one's to report.
      if (mark && !mark.sent && mark.at < performance.timeOrigin) {
        this.#telemetry.event('tm.sw.recovery-reload', { kind: mark.kind, loaded: loaded(mark) });
        tmWriteItem(storage, TM_RECOVERY_KEY, { ...mark, sent: true });
      }
    }
  }
}

/**
 * What a route's or a page's chunk that failed to load shows: the worker's
 * update check runs first, and a newer version shows `client-outdated`.
 * When the worker found none, a module's failure reloads the document once
 * if the recovery's guards allow (a workaround for a Chromium bug,
 * explained in boot/tm-script-recovery.ts), and the promise then never
 * settles; else, as with no worker or no server in reach, `offline`.
 *
 * @param injector - An injector of the app.
 * @param error - What the load rejected with.
 * @param kind - Whose chunk it was; `false` where the document must not
 *   reload, such as a page in a picker, which shows `offline` at once.
 * @returns The view to show.
 */
export async function tmChunkFailure(injector: Injector, error: unknown, kind: 'route' | 'lazy' | false = 'lazy'): Promise<TmRouteErrorKind> {
  // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated.
  if (!kind) {
    return 'offline';
  }
  const update = await injector.get(TM_API_UPDATES).check();
  if (update === 'ready' || update === 'failed') {
    return 'client-outdated';
  }
  // The bug loses only a script the worker answers: `disabled` (no worker) and `unreachable` keep the offline view.
  // `none` means the controlling worker has just reached the server, so the browser is online.
  return injector.get(TmChunkRecovery).reload(error, update === 'none' && kind) ? NEVER : 'offline';
}
