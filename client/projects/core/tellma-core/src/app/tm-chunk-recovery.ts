// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, Injectable, Injector } from '@angular/core';
import { TmToasts, type TmToastRef } from '@tellma/core-ui/toast';

import { TmApiOnline } from '../api/tm-api-online';
import { TM_API_UPDATES, TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { tmReadRecoveryMark, tmRecoveryAllowed, TM_RECOVERY_KEY, type TmLostScript, type TmRecoveryMark } from '../boot/tm-script-recovery';
import { TmLocalization } from '../l10n/tm-localization';
import { TmTelemetry } from '../observe/tm-telemetry';
import type { TmRouteErrorKind } from '../routes/tm-route-error';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { tmWriteItem } from '../state/tm-storage-json';
import { tmIsChunkError, tmReloadSafety, tmRetryInPlace } from './tm-chunk-error';

// The app's side of the recovery reload, a temporary workaround for a
// Chromium bug: what it is, its guards and when to remove it are explained
// once, in boot/tm-script-recovery.ts. Here a route's or a page's chunk that
// failed to load reloads the document once, when the worker's update check
// found no newer version (or the bug lost the check's own code while a
// probe past the worker still reaches the server), and only while nothing a
// reload would lose is at stake; and the next document
// reports the reload once it shows its page, or loses a chunk first. A
// panel, menu or dialog that a press opens has no place on the page to show
// a view in while its code is missing, so a toast says what happened there.

/** How soon after a recovery reload's mark a document must have started to be that reload's own. */
const RELOADED_MS = 5_000;

/**
 * Whether a recovery reload started this document.
 *
 * @param mark - The tab's last recovery reload.
 * @returns Whether this document started right after it.
 */
export const tmReloadedBy = (mark: TmRecoveryMark): boolean => performance.timeOrigin - mark.at < RELOADED_MS;

/**
 * What a lost chunk was needed for, as far as a reload that answers the
 * loss must ask. The caller of a chunk the user's place alone needs gives none.
 */
export interface TmLostNeed {
  /** Whether it is still needed: neither a reload nor a message may come for a choice the user has replaced or left behind. */
  readonly wanted: () => boolean;
  /** Whether a reload has answered this loss already, so that no other follows by itself. */
  readonly replay?: boolean;
  /** Stores what the next document takes over, in the turn of the reload. */
  readonly keep?: () => void;
}

/** A promise that never settles: the document is going, or the app does not start under the boot page. */
export const TM_NEVER = new Promise<never>(() => undefined);

/**
 * The recovery reload of a route's or a page's chunk that failed to load,
 * and its report. Internal: the route host, the root's navigation failure
 * and the chunk-error views ask it through `tmChunkFailure`.
 */
@Injectable({ providedIn: 'root' })
export class TmChunkRecovery {
  readonly #host = inject(TM_SESSION_HOST);
  readonly #telemetry = inject(TmTelemetry);
  readonly #injector = inject(Injector);

  /** Whether this document has reported the tab's last recovery reload, or found none to report. */
  #reported = false;

  /** Whether this document asked to be loaded again; it still runs for a moment, and may lose more chunks. */
  #reloading = false;

  /**
   * Reports the tab's last recovery reload, once, as this document's first
   * page shows: it loaded when this is the document the reload started.
   * Internal: the route host calls it once its page has rendered, and the
   * root's navigation failure as a navigation to a route without a host
   * lands.
   */
  ɵlanded(): void {
    this.#report(tmReloadedBy);
  }

  /**
   * Loads the document again after a chunk failed to load, when the guards
   * allow: the failure is a module's, the app can tell that nothing would be
   * lost, and no recovery reload ran in this tab within the window. The caller passes a kind only when a worker
   * controls the page and the server is in reach: the worker has just
   * reached it, or, when the update check lost its own code, a probe past
   * the worker did. Either way, a
   * reload that started this document and has not been reported is reported
   * as not loaded. Once the document is reloading, every later failure is
   * that reload's too, so none says anything while the page goes.
   *
   * @param error - What the load rejected with.
   * @param kind - Whose chunk it was, a route's or a page's; `false` where
   *   the document must not reload, as when no worker controls the page.
   * @returns Whether the document is reloading.
   */
  reload(error: unknown, kind: TmLostScript | false): boolean {
    // A failure before this document showed its page means the reload that started it did not land.
    this.#report(() => false);
    if (this.#reloading) {
      return true;
    }
    if (!kind || !tmIsChunkError(error) || tmReloadSafety(this.#injector) !== 'safe' || !tmRecoveryAllowed(this.#host.sessionStorage, kind, Date.now())) {
      return false;
    }
    this.#reloading = true;
    this.#host.location.reload();
    return true;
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
 * settles; so does it when the update service's own chunk failed to load
 * on a page a worker serves, as the bug loses that chunk too, and a probe
 * past the worker finds the server in reach. Else, as with no worker or no
 * server in reach, `offline`.
 *
 * @param injector - An injector of the app.
 * @param error - What the load rejected with.
 * @param kind - Whose chunk it was; `false` where the document must not
 *   reload, such as a page in a picker, which shows `offline` at once.
 * @param need - What the chunk was needed for, when the need can pass while the check runs.
 * @returns The view to show.
 */
export async function tmChunkFailure(
  injector: Injector,
  error: unknown,
  kind: 'route' | 'lazy' | false = 'lazy',
  need?: TmLostNeed,
): Promise<TmRouteErrorKind> {
  // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated.
  if (!kind) {
    return 'offline';
  }
  // Whether the bug lost the update service's chunk too. The check loads it as well, and may recover it, so its answer
  // cannot say: the load is asked first, and a loss counts even when the check then gets the chunk.
  const lost = await injector.get(TM_UPDATES_LOAD)().then(() => false, tmIsChunkError);
  const update = await injector.get(TM_API_UPDATES).check();
  if (update === 'ready' || update === 'failed') {
    return 'client-outdated';
  }
  // The bug loses only a script the worker answers: `disabled` (no worker) and `unreachable` keep the offline view.
  // `none` means the controlling worker has just reached the server, so the browser is online. An `unreachable`
  // beside the update service's own lost chunk is no verdict on the server: a probe past the worker that controls the
  // page decides, so a down server or a degraded worker keeps the offline view.
  const nav = injector.get(TM_SESSION_HOST).navigator;
  const eligible =
    update === 'none' ||
    (update === 'unreachable' && lost && nav.onLine && !!nav.serviceWorker?.controller && (await injector.get(TmApiOnline).reach()));
  // Asked last, as the check takes its time.
  const needed = !need || (!need.replay && need.wanted());
  if (!injector.get(TmChunkRecovery).reload(error, eligible && needed && kind)) {
    return 'offline';
  }
  if (needed) {
    // The document lives until this turn ends.
    need?.keep?.();
  }
  return TM_NEVER;
}

/**
 * What a press gets when the code it needed did not load, where nothing on
 * the page can show an error view: a panel, a menu or a dialog that is not
 * there. The document loads again once under `tmChunkFailure`'s rule, and
 * the user presses again. Otherwise a toast that stays says why: the browser
 * is offline, the app was updated, or a reload could lose unsaved work. Its
 * action is the error views' Try again: it loads the document again when
 * that loses nothing, and the toast comes back while it may not. After an
 * update the toast is the update service's own, whose Reload gets the new
 * version first; the service has loaded, as it gave the verdict. Call it for
 * a press only: a preload's failure stays quiet. Any other failure than a
 * module's does nothing here, since the next press loads again in place.
 *
 * @param injector - An injector of the app.
 * @param error - What the load rejected with.
 * @param need - What the press asked for, when the need can pass while the check runs: nothing is said then.
 * @returns Whether the failure is a module's, which this answers; false for any other.
 */
export async function tmPressFailure(injector: Injector, error: unknown, need?: TmLostNeed): Promise<boolean> {
  if (!tmIsChunkError(error)) {
    return false;
  }
  const kind = await tmChunkFailure(injector, error, 'lazy', need);
  if (need?.wanted() === false) {
    return true;
  }
  if (kind === 'client-outdated') {
    (await injector.get(TM_UPDATES_LOAD)())?.ɵtmUpdateToast(injector);
    return true;
  }
  const text = (key: string): string => injector.get(TmLocalization).ɵtext(`tm.errors.${key}`)();
  const show = (title: string, detail?: string): unknown =>
    tmPressToast(injector, title, detail, () => tmRetryInPlace(injector, error, (reason) => show(reason())));
  if (navigator.onLine && tmReloadSafety(injector) !== 'safe') {
    show(text('reloadBlocked'));
  } else {
    show(text('offline.title'), text('offline.retry'));
  }
  return true;
}

/**
 * The toast of a press whose code or files did not load, with Try again.
 *
 * @param injector - An injector of the app.
 * @param title - What did not load, or why.
 * @param detail - What the user can do.
 * @param retry - What Try again does.
 * @returns The toast.
 */
export function tmPressToast(injector: Injector, title: string, detail: string | undefined, retry: () => void): TmToastRef {
  // The retry runs once the toast has closed: showing the same key from its action would close the new one with it.
  const action = { label: injector.get(TmLocalization).ɵtext('tm.errors.retry')(), run: () => queueMicrotask(retry) };
  return injector.get(TmToasts).show({ tone: 'warning', title, detail, duration: 'sticky', key: 'press', action });
}
