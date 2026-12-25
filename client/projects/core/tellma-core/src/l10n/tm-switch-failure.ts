// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { effect, InjectionToken, type Injector } from '@angular/core';

import { TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { ɵTM_APP_CONFIG } from '../app/tm-app-config';
import { tmIsChunkError, tmReloadSafety } from '../app/tm-chunk-error';
import { tmChunkFailure, tmPressToast, tmReloadedBy } from '../app/tm-chunk-recovery';
import { tmReadRecoveryMark } from '../boot/tm-script-recovery';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import { tmOfferedLanguage } from './tm-locale-resolution';
import { TmLocalization, type TmLocaleChange, type TmLocalePick } from './tm-localization';

// What a language whose files were lost does to the app (spec 0024 §4.4,
// §7.3), in a chunk that loads with the first such loss. The app stays whole
// in its previous language meanwhile, and what follows depends on who asked:
//   - The user picked it. As for any press, the document loads again once
//     where that may recover the files and loses nothing, and the next one
//     makes the pick a last time, which never reloads by itself. Otherwise a
//     toast names the language, says why, and offers Try again. A pick that
//     another has replaced, or whose tenant the user has left, ends in
//     silence: it is asked right before each reload and message.
//   - Nobody picked it here: the user's stored language, the tenant's, or
//     another tab's switch. No message interrupts. Each navigation asks for
//     the files again, and may load the document again under the same rule,
//     since a browser may keep a lost file as failed until its document
//     goes. Not once the user has pressed or typed anything since the load
//     was asked for, as the page is then in use, nor over a pick of the
//     user's own. A document such a reload started asks for no other, so a
//     file that stays lost never has page after page load twice.
// When this chunk is lost too, the localization service gives the press what
// every press gets, from the first bundle.

/** The English of the message, under `tm.languageSwitch`. */
export const TM_LANGUAGE_SWITCH_STRINGS_EN = {
  failed: "Couldn't load {language}",
  offline: "You're offline. Check your connection, then try again.",
};

/** The change of the last Try again, so that its failure is told from the user's first press. */
let retried: TmLocaleChange | undefined;

/**
 * When the user last pressed or typed, by `performance.now()`: a clock of the app's, from its first lost language on.
 * The browser tells only whether there was any input before the clock started, not when, so any counts
 * as just now.
 */
const TM_LAST_INPUT = new InjectionToken('TM_LAST_INPUT', {
  factory: () => {
    const input = { at: navigator.userActivation.hasBeenActive ? performance.now() : 0 };
    const stamp = (): void => void (input.at = performance.now());
    // For the life of the document, which is the app's.
    for (const type of ['pointerdown', 'keydown']) {
      addEventListener(type, stamp, true);
    }
    return input;
  },
});

/**
 * Recovers from a language, or another part of the locale, that did not
 * load, or says so. Internal: the localization service calls it.
 *
 * @param injector - An injector of the app.
 * @param error - What the load rejected with.
 * @param cause - The user's pick, or for a load nobody picked, when it was asked for, by `performance.now()`.
 * @returns A promise that settles once a toast shows or nothing is left to do, and never while the document reloads.
 */
export async function tmSwitchFailure(injector: Injector, error: unknown, cause: TmLocalePick | number): Promise<void> {
  const l10n = injector.get(TmLocalization);
  const host = injector.get(TM_SESSION_HOST);
  const lost = tmIsChunkError(error);
  const input = injector.get(TM_LAST_INPUT);
  if (typeof cause === 'number') {
    // --- Nobody picked it: one reload at most, and never a word ---
    const mark = tmReadRecoveryMark(host.sessionStorage);
    if (lost && !(mark && tmReloadedBy(mark))) {
      await tmChunkFailure(injector, error, 'lazy', { wanted: () => input.at < cause && !l10n.ɵopen().some((pick) => pick.wanted()) });
    }
    return;
  }
  const { change } = cause;

  // --- The first press: the update check, then the recovery reload where the rules allow it ---
  const outdated = lost && change !== retried && (await tmChunkFailure(injector, error, 'lazy', cause)) === 'client-outdated';
  const updates = outdated && (await injector.get(TM_UPDATES_LOAD)());
  // The user may have picked something else, or left the tenant, while the check ran.
  if (outdated || !cause.wanted()) {
    // When the document reloads is the update's to say, so the pick is let go: the user picks again in the new version.
    if (updates && cause.wanted()) {
      updates.ɵtmUpdateToast(injector);
    }
    return;
  }

  // --- Try again: the load in place has just failed, so only a new document can have the file ---
  const safe = tmReloadSafety(injector) === 'safe';
  if (lost && change === retried && navigator.onLine && safe) {
    cause.keep();
    host.location.reload();
    return;
  }

  // --- The message ---
  l10n.ɵregisterStrings('languageSwitch', TM_LANGUAGE_SWITCH_STRINGS_EN);
  const text = (key: string, params?: Readonly<Record<string, unknown>>): string => l10n.ɵtext(key, params)();
  const { language, calendar } = change;
  const offered = injector.get(ɵTM_APP_CONFIG).languages.map(({ code }) => code);
  // A return to the tenant's default is a pick of its first language or calendar. Any other change needs only the code
  // that saves it.
  const primary = tmOfferedLanguage(offered, injector.get(TmLaunchCache).docs.settings()?.languages[0]?.code) ?? offered[0];
  const name =
    language !== undefined
      ? new Intl.DisplayNames(l10n.locale(), { type: 'language' }).of(language ?? primary)
      : calendar !== undefined
        ? text(`Calendar_${calendar ?? l10n.calendars()[0]}`)
        : text('tm.nav.me.region');
  const active = (): string => (language === undefined ? l10n.calendarCode() : l10n.language());
  const from = active();
  const toast = tmPressToast(
    injector,
    text('tm.languageSwitch.failed', { language: name }),
    text(!navigator.onLine ? 'tm.languageSwitch.offline' : lost && !safe ? 'tm.errors.reloadBlocked' : 'tm.errors.offline.retry'),
    () => {
      retried = change;
      l10n.setLocale(change);
    },
  );

  // --- The message goes once it no longer holds: another pick, another tenant, or what was picked came by itself ---
  const watch = effect(
    () => {
      if (!cause.wanted() || active() !== from) {
        toast.close();
      }
    },
    { injector },
  );
  void toast.closed.then(() => watch.destroy());
}
