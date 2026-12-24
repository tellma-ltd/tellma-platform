// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { effect, type Injector } from '@angular/core';
import { TmToasts } from '@tellma/core-ui/toast';

import { TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { ɵTM_APP_CONFIG } from '../app/tm-app-config';
import { tmIsChunkError, tmReloadSafety } from '../app/tm-chunk-error';
import { tmChunkFailure, tmPressFailure, tmReloadedBy } from '../app/tm-chunk-recovery';
import { tmReadRecoveryMark } from '../boot/tm-script-recovery';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import { tmWriteItem } from '../state/tm-storage-json';
import { TmUrls } from '../urls/tm-urls';
import { tmOfferedLanguage } from './tm-locale-resolution';
import { TM_SWITCH_KEY, TmLocalization, type TmLocaleChange } from './tm-localization';

// What a language whose files were lost does to the app (spec 0024 §4.4,
// §7.3), in a chunk that loads with the first such loss. The app stays whole
// in its previous language meanwhile, and what follows depends on who asked:
//   - The user picked it. As for any press, the document loads again once
//     where that may recover the files and loses nothing, and the next one
//     makes the switch, which the tab's session storage carries over.
//     Otherwise a toast names the language, says why, and offers Try again.
//   - Nobody pressed for it here: the user's stored language, the tenant's,
//     or another tab's switch. No message interrupts. Each navigation asks
//     for the files again, and may load the document again under the same
//     rule, since a browser may keep a lost file as failed until its
//     document goes. A document such a reload started asks for no other, so
//     a file that stays lost never has page after page load twice.
// When this chunk is lost too, the localization service gives the press what
// every press gets, from the first bundle.

/** The English of the message, under `tm.languageSwitch`. */
export const TM_LANGUAGE_SWITCH_STRINGS_EN = {
  failed: "Couldn't load {language}",
  offline: "You're offline. Check your connection, then try again.",
};

/** The switches a Try again made, so that one which fails too is told from the user's first press. */
const retried = new WeakSet<TmLocaleChange>();

/**
 * Recovers from a language, or another part of the locale, that did not
 * load, or says so. Internal: the localization service calls it.
 *
 * @param injector - An injector of the app.
 * @param error - What the load rejected with.
 * @param change - The switch the user made; absent for a load nobody pressed for.
 * @returns A promise that settles once a toast shows or nothing is left to do, and never while the document reloads.
 */
export async function tmSwitchFailure(injector: Injector, error: unknown, change?: TmLocaleChange): Promise<void> {
  const host = injector.get(TM_SESSION_HOST);
  if (!change) {
    // --- Nobody pressed: one reload at most, and never a word ---
    const mark = tmReadRecoveryMark(host.sessionStorage);
    if (!mark || !tmReloadedBy(mark)) {
      await tmChunkFailure(injector, error);
    }
    return;
  }
  if (change.language === undefined) {
    // A calendar, or the writer of a change that needs no files of its own: a press like any other.
    await tmPressFailure(injector, error);
    return;
  }

  const l10n = injector.get(TmLocalization);
  const urls = injector.get(TmUrls);
  const from = l10n.language();
  const tenantId = urls.tenantId();
  const lost = tmIsChunkError(error);

  // --- The first press: the update check, then the recovery reload where the rules allow it ---
  const again = retried.delete(change);
  if (lost && !again && (await tmChunkFailure(injector, error)) === 'client-outdated') {
    (await injector.get(TM_UPDATES_LOAD)())?.ɵtmUpdateToast(injector);
    return;
  }
  // The user picked another language, or left the tenant, while the check ran.
  if (l10n.language() !== from || urls.tenantId() !== tenantId) {
    return;
  }

  // --- Try again: the load in place has just failed, so only a new document can have the file ---
  const safe = tmReloadSafety(injector) === 'safe';
  if (lost && again && navigator.onLine && safe) {
    host.location.reload();
    return;
  }

  // --- The message ---
  l10n.ɵregisterStrings('languageSwitch', TM_LANGUAGE_SWITCH_STRINGS_EN);
  const text = (key: string, params?: Readonly<Record<string, unknown>>): string => l10n.ɵtext(`tm.${key}`, params)();
  // A return to the tenant's default is a pick of its first language.
  const offered = injector.get(ɵTM_APP_CONFIG).languages.map((language) => language.code);
  const code = change.language ?? tmOfferedLanguage(offered, injector.get(TmLaunchCache).docs.settings()?.languages[0]?.code) ?? offered[0];
  const toast = injector.get(TmToasts).show({
    tone: 'warning',
    title: text('languageSwitch.failed', { language: new Intl.DisplayNames(l10n.locale(), { type: 'language' }).of(code) }),
    detail: text(!navigator.onLine ? 'languageSwitch.offline' : lost && !safe ? 'errors.reloadBlocked' : 'errors.offline.retry'),
    duration: 'sticky',
    key: 'press',
    action: {
      label: text('errors.retry'),
      // It runs once the toast has closed: showing the same key from its action would close the new one with it.
      run: () =>
        queueMicrotask(() => {
          retried.add(change);
          l10n.setLocale(change);
        }),
    },
  });

  // --- The message goes once it no longer holds, and the pick it stood for with it ---
  const watch = effect(
    () => {
      if (l10n.language() !== from || urls.tenantId() !== tenantId) {
        toast.close();
      }
    },
    { injector },
  );
  void toast.closed.then((reason) => {
    watch.destroy();
    if (reason === 'dismiss' || reason === 'api') {
      tmWriteItem(host.sessionStorage, TM_SWITCH_KEY, null);
    }
  });
}
