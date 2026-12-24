// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmParseJsonObject, tmReadItem, tmWriteItem, type TmStorageLike } from '../state/tm-storage-json';

// The recovery reload (spec 0024 §4.4): a temporary workaround for a Chromium
// bug, and the one place that explains it; each call site points here.
//
// The bug. A script the service worker answers from its cache reaches the
// page's loader as a body stream plus side data, V8's code cache. When the
// body has arrived whole and a garbage collection in the worker then closes
// the stream callback pipe before the side data is read, Chromium fails the
// load with net::ERR_ABORTED, although the whole script arrived. Nothing in
// the app or its configuration triggers it: any script the worker answers
// can be lost this way, on any page load. Chromium issue 587018903, fixed by
// commit bba627ef8072e7a1ab29a448e147c8f38df4e650 ("[ServiceWorker] Reset
// StreamWaiter before waiting on cached metadata"), first in Chrome
// 161.0.8213.0.
//
// The workaround. A document that lost a script cannot load it again, since
// Chromium keeps a module that failed to load as failed until its document
// goes. So the app loads the document again, once, where it would otherwise
// show the offline view, a chunk-error view or a blank page. The lost file's
// kind names where the loss is heard:
//   - boot: tm-boot.js; the main bundle finds no boot result (bootstrapTellma);
//   - main: the main bundle or a module it imports; tm-boot.js hears the module
//     script's error event (tmRecoverStartScripts below), and the startup's
//     initializers a Core chunk or string pack they import (tm-app-init.ts);
//   - route: a route's chunk, on the document's first or a later navigation
//     (TmNavigationFailure in tm-app.ts, and the route host);
//   - lazy: a chunk inside a page (the chunk-error views, and TmErrorHandler for
//     a `@defer` block without an `@error` block, through tmChunkFailure), or
//     one a press needed for a panel, menu or dialog of the shell, which
//     tmPressFailure hears of, never a preload's; and a language's or a
//     calendar's file once the app runs, whether a press or a navigation
//     needed it (l10n/tm-switch-failure.ts).
// Under the CSP no inline script runs, so each of tm-boot.js and the main
// bundle can only hear the other's loss. When every first-party script is
// lost, nothing runs to recover: the page stays blank until the user reloads.
//
// The scope. Only a page a service worker controls, while the browser is
// online: the bug loses only a script the worker answers, and a page with
// no worker, or a server out of reach, keeps what it showed before. In the
// app, the worker's update check runs first and decides: a newer version
// still shows client-outdated, and only its `none` (a controlling worker
// that reached the server and found no newer version) may reload; its
// `disabled` (no worker) and `unreachable` show the offline view. The boot
// side has no update check, so it reads the controlling worker and the
// browser's online state itself. The startup's initializers, whose Core
// chunk or string pack was lost before the update service could load, are
// the second site with the boot side's scope and guard: they copy
// tmRecoverLostScript's condition by hand (tm-app-init.ts), since it returns
// nothing and an answer would grow the boot script past its budget. A change
// to the scope changes both. When the bug lost the update service's own
// chunk, whose check then answers `unreachable` without asking the worker,
// the app reads those two facts too and probes the server past the worker,
// which stands in for the verdict the check could not give.
//
// The guards. At most one automatic reload per tab within 30 s, kept in
// session storage, so it never loops: a loss inside the window shows what
// the app showed before (the offline view with Try again, a chunk-error
// view, or the page the boot script drew). In the app no reload runs while
// a write is in flight, or while the page or a dialog over it holds unsaved
// changes, as its context's state or form says; those show the chunk-error
// view, or a press's toast, whose Try again reloads on the user's press.
//
// The report. Each reload is reported once, as `tm.sw.recovery-reload` with
// the lost file's kind and whether the reloaded document loaded: it did
// when that document shows its page (the route host's first rendered page,
// or, on a route without one, its first landed navigation) before it loses
// a chunk. A later document reports a reload whose own document never got
// that far as not loaded. For a chunk inside a page, `loaded` says the page
// showed again, not that the chunk did: the lazy sites share no point where
// their content shows.
//
// When to remove it: 12 months after Chrome 161 reaches the stable channel,
// and only if the telemetry then shows the reload firing for a negligible
// share of sessions. Chrome 161's stable release is scheduled for 2027-01-19
// (chromiumdash, as of 2026-12-17; not yet reached), so the removal is due
// no earlier than 2028-01-19. Twelve months, because business users' managed
// or older machines and other Chromium-based browsers (Edge, Opera, embedded
// WebViews) update later than consumer Chrome.

/** The kind of first-party script the browser lost: the boot script, the main bundle, a route's chunk, or a chunk inside a page. */
export type TmLostScript = 'boot' | 'main' | 'route' | 'lazy';

/** The session storage key of the last recovery reload. */
export const TM_RECOVERY_KEY = 'tm.recovery';

/** How long after a recovery reload no other runs in the same tab. */
export const TM_RECOVERY_WINDOW_MS = 30_000;

/** The last recovery reload of a tab, in its session storage. */
export interface TmRecoveryMark {
  /** When it ran, by `Date.now()`. */
  readonly at: number;
  /** The kind of script whose loss it answered. */
  readonly kind: TmLostScript;
  /** Whether the app has reported it. */
  readonly sent?: boolean;
}

/** The browser, as far as the boot side of the recovery reads it. */
export interface TmRecoveryHost {
  /** The address bar, which reloads the document. */
  readonly location: { reload(): void };
  /** Whether the browser is online, and the service worker that controls the page, if any. */
  readonly navigator: { readonly onLine: boolean; readonly serviceWorker?: { readonly controller: unknown } };
}

/** The window the boot script hears the start scripts' errors on, and reloads. */
export interface TmRecoveryWindow extends TmRecoveryHost {
  /** Listens for the error events of the document's elements, in the capture phase. */
  addEventListener(type: 'error', listener: (event: Event) => void, capture: true): void;
}

/**
 * Reads a tab's last recovery reload.
 *
 * @param storage - The tab's session storage, or `null` when the browser refuses it.
 * @returns The mark, or `null` when there is none or it is not valid.
 */
export function tmReadRecoveryMark(storage: TmStorageLike | null): TmRecoveryMark | null {
  const mark = tmParseJsonObject(tmReadItem(storage, TM_RECOVERY_KEY));
  return mark && typeof mark['at'] === 'number' ? (mark as unknown as TmRecoveryMark) : null;
}

/**
 * Whether a recovery reload may run now: no other ran in this tab within
 * the window. When it may, the mark is written first, so the reload's own
 * document cannot reload again inside the window. A browser that refuses
 * session storage never reloads, since nothing could stop a loop.
 *
 * @param storage - The tab's session storage, or `null` when the browser refuses it.
 * @param kind - The kind of script that was lost.
 * @param now - The time, by `Date.now()`.
 * @returns Whether the caller reloads the document.
 */
export function tmRecoveryAllowed(storage: TmStorageLike | null, kind: TmLostScript, now: number): boolean {
  // With no valid mark the difference is NaN, so neither bound holds; one from the future, as after
  // the clock went back, falls below 0. No optional chaining: the boot script targets older engines.
  const since = now - ((tmParseJsonObject(tmReadItem(storage, TM_RECOVERY_KEY)) || {})['at'] as number);
  return !(since >= 0 && since < TM_RECOVERY_WINDOW_MS) && tmWriteItem(storage, TM_RECOVERY_KEY, { at: now, kind });
}

/**
 * Reloads the document once, after a script the boot side lost, when the
 * loss may be the bug's and the guard allows: the browser is online, a
 * service worker controls the page, and no other reload ran in this tab
 * within the window.
 *
 * @param host - The browser.
 * @param storage - The tab's session storage, or `null` when the browser refuses it.
 * @param kind - The kind of script that was lost.
 */
export function tmRecoverLostScript(host: TmRecoveryHost, storage: TmStorageLike | null, kind: TmLostScript): void {
  const nav = host.navigator;
  // No optional chaining: the boot script targets older engines.
  if (nav.onLine && nav.serviceWorker && nav.serviceWorker.controller && tmRecoveryAllowed(storage, kind, Date.now())) {
    host.location.reload();
  }
}

/**
 * Hears the loss of the main bundle, or a module it imports, while the
 * document starts: the error event of one of `index.html`'s module scripts,
 * which the CSP admits only from the app's own origin. It reloads once when
 * the scope and the guard allow (see the workaround above); otherwise the
 * document stays as it is without the workaround, on the page the boot
 * script drew.
 *
 * @param win - The window.
 * @param storage - The tab's session storage, or `null` when the browser refuses it.
 */
export function tmRecoverStartScripts(win: TmRecoveryWindow, storage: TmStorageLike | null): void {
  win.addEventListener(
    'error',
    (event) => {
      // Only a module script's element has the type "module"; a window's error event has none.
      if ((event.target as { type?: unknown }).type === 'module') {
        tmRecoverLostScript(win, storage, 'main');
      }
    },
    true,
  );
}
