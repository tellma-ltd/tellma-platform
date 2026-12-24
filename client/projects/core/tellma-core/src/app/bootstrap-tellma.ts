// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  type ApplicationConfig,
  type ApplicationRef,
  isDevMode,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';

import type { TmBootResult } from '../boot/tm-boot-types';
import { tmRecoverLostScript, type TmRecoveryHost } from '../boot/tm-script-recovery';
import type { TmStorageLike } from '../state/tm-storage-json';
import { TmApp } from './tm-app';

/** Angular's development-mode flag, which a production build defines as false. */
declare const ngDevMode: unknown;

// The app's start (spec 0024 §2.2, §4.3). The boot script decides before
// Angular whether the app runs: it may leave for sign-in or show the boot
// page instead. Only on its `run` does the app start, zoneless, with the
// distribution's providers. With no boot result at all, a production build
// lost tm-boot.js, and reloads once (the recovery reload, a workaround for a
// Chromium bug: boot/tm-script-recovery.ts).

/**
 * Starts the Tellma app in the `tm-app` element: zoneless, with the
 * browser's global error listeners and the distribution's providers. The
 * returned promise never settles unless the boot script decided to run the
 * app; while it leaves for sign-in or shows the boot page, nothing starts.
 *
 * @param appConfig - The distribution's configuration, with `provideTellma` among its providers.
 * @returns The started application, once its first render is ready.
 *
 * @example
 * ```ts
 * // src/main.ts
 * bootstrapTellma(appConfig).catch((error: unknown) => console.error(error));
 * ```
 */
export function bootstrapTellma(appConfig: ApplicationConfig): Promise<ApplicationRef> {
  const boot = (globalThis as { readonly __tmBoot?: TmBootResult }).__tmBoot;
  if (boot?.state !== 'run') {
    if (boot === undefined) {
      tmMissingBoot(isDevMode(), window, tmSessionStorage());
    }
    return new Promise(() => undefined);
  }
  return bootstrapApplication(TmApp, {
    providers: [provideZonelessChangeDetection(), provideBrowserGlobalErrorListeners(), ...appConfig.providers],
  });
}

/**
 * Answers a start with no boot result. In development, index.html lacks
 * tm-boot.js, and the console says so. In production, tm-boot.js was lost,
 * and the document reloads once when the recovery allows. Internal:
 * `bootstrapTellma` calls it; a test passes the mode and the browser.
 *
 * @param dev - Whether the app runs in development mode.
 * @param host - The browser.
 * @param storage - The tab's session storage, or `null` when the browser refuses it.
 */
export function tmMissingBoot(dev: boolean, host: TmRecoveryHost, storage: TmStorageLike | null): void {
  // The build folds ngDevMode away, and the message with it.
  if (typeof ngDevMode !== 'undefined' && ngDevMode && dev) {
    console.error('The Tellma app did not start: no boot script ran. index.html must load tm-boot.js before the app.');
  } else {
    // tm-boot.js was lost: the recovery reload, a workaround for a Chromium bug (boot/tm-script-recovery.ts).
    tmRecoverLostScript(host, storage, 'boot');
  }
}

/** The tab's session storage, or `null` when the browser refuses it. */
function tmSessionStorage(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}
