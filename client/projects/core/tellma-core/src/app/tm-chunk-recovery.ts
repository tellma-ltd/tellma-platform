// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, Injectable, Injector } from '@angular/core';
import { TmToasts } from '@tellma/core-ui/toast';

import { TmApiOnline } from '../api/tm-api-online';
import { TM_API_UPDATES, TM_ERRORS_LOAD, TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { tmReadRecoveryMark, tmRecoveryAllowed, TM_RECOVERY_KEY, type TmLostScript, type TmRecoveryMark } from '../boot/tm-script-recovery';
import { TmLocalization } from '../l10n/tm-localization';
import { TmTelemetry } from '../observe/tm-telemetry';
import { TM_ROUTE_ERROR_VIEWS, type TmRouteErrorKind } from '../routes/tm-route-error';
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
    this.#report((mark) => performance.timeOrigin - mark.at < RELOADED_MS);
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
 * Whether the update check answered `unreachable` only because its own code
 * did not load, on a page a worker controls, with the server in reach: the
 * update service's chunk failed as a module does, so the check never asked
 * the worker; loading the chunk again answers at once, since the browser
 * keeps a module that failed to load as failed. A probe past the worker then
 * stands in for the worker's verdict that the server answers, so a down
 * server or a degraded worker keeps the offline view.
 *
 * @param injector - An injector of the app.
 * @returns True when the check's own code was lost and the server answers.
 */
async function tmUpdatesLostInReach(injector: Injector): Promise<boolean> {
  const nav = injector.get(TM_SESSION_HOST).navigator;
  if (!nav.onLine || !nav.serviceWorker?.controller) {
    return false;
  }
  const lost = await injector.get(TM_UPDATES_LOAD)().then(() => false, tmIsChunkError);
  return lost && (await injector.get(TmApiOnline).reach());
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
  // `none` means the controlling worker has just reached the server, so the browser is online. An `unreachable`
  // whose cause is the update service's own lost chunk is no verdict on the server: a probe past the worker decides.
  const eligible = update === 'none' || (update === 'unreachable' && (await tmUpdatesLostInReach(injector)));
  return injector.get(TmChunkRecovery).reload(error, eligible && kind) ? NEVER : 'offline';
}

/**
 * What a press gets when the code it needed did not load, where nothing on
 * the page can show an error view: a panel, a menu or a dialog that is not
 * there. The document loads again once under `tmChunkFailure`'s rule, and
 * the user presses again. Otherwise a toast that stays says why: the browser
 * is offline, the app was updated, or a reload could lose unsaved work. Its
 * action is the error views' Try again: it loads the document again when
 * that loses nothing, and the toast comes back while it may not. After an
 * update its action is the error views' Reload, which downloads the new
 * version first; it lives in their entry point, which loads with the toast.
 * Call it for a press only: a preload's failure stays quiet. Any other failure than a
 * module's does nothing here, since the next press loads again in place.
 *
 * @param injector - An injector of the app.
 * @param error - What the load rejected with.
 */
export async function tmPressFailure(injector: Injector, error: unknown): Promise<void> {
  if (!tmIsChunkError(error)) {
    return;
  }
  const kind = await tmChunkFailure(injector, error);
  const view = TM_ROUTE_ERROR_VIEWS[kind];
  const outdated = kind === 'client-outdated';
  const errors = outdated ? injector.get(TM_ERRORS_LOAD)().catch(() => null) : null;
  const l10n = injector.get(TmLocalization);
  const text = (key: string): string => l10n.ɵtext(key, { displayName: l10n.displayName() })();
  // The action runs once the toast has closed: showing the same key from it would close the new one with it.
  const run = async (): Promise<void> => {
    const loaded = await errors;
    if (loaded) {
      await loaded.ɵtmUpdateToast(injector);
    } else {
      tmRetryInPlace(injector, error, (reason) => refuse(reason()));
    }
  };
  const show = (title: string, detail?: string): unknown =>
    injector.get(TmToasts).show({ tone: 'warning', title, detail, duration: 'sticky', key: 'press', action: { label: text(view.action![1]), run } });
  // Why the document does not load again; an update stays the title, since it is why the code is gone.
  const refuse = (reason: string): unknown => (outdated ? show(text(view.title), reason) : show(reason));
  if (navigator.onLine && tmReloadSafety(injector) !== 'safe') {
    refuse(text('tm.errors.reloadBlocked'));
  } else {
    show(text(view.title), text(view.message));
  }
}
