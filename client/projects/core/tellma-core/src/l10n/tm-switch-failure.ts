// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { effect, InjectionToken, type Injector } from '@angular/core';
import type { TmToastRef } from '@tellma/core-ui/toast';

import { TM_UPDATES_LOAD } from '../api/tm-api-seams';
import { tmIsChunkError, tmReloadSafety } from '../app/tm-chunk-error';
import { tmChunkFailure, tmPressToast, tmReloadedBy } from '../app/tm-chunk-recovery';
import { tmReadRecoveryMark } from '../boot/tm-script-recovery';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmLaunchCache } from '../state/launch/tm-launch-cache';
import { TM_LOCALE_FIELDS } from './tm-locale-resolution';
import type { TmLocaleMember } from './tm-locale-write';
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
const TM_LAST_INPUT = new InjectionToken('input', {
  factory: () => {
    const input = { at: navigator.userActivation.hasBeenActive ? performance.now() : 0 };
    // For the life of the document, which is the app's.
    for (const type of ['pointerdown', 'keydown']) {
      addEventListener(type, () => (input.at = performance.now()), true);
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
      await tmChunkFailure(injector, error, 'lazy', { wanted: () => input.at < cause && !l10n.ɵopen()[0] });
    }
    return;
  }
  const { change } = cause;

  // --- The change ends once it no longer holds, whether or not its message still shows, and the message with it ---
  // That is when another of the same field takes its place, when the user leaves the place it is for, when the stored
  // preference of its field moves, as another tab, another device or the time-zone prompt moves it, and when what was
  // picked shows by itself. Another field's change ends nothing, nor do settings that arrive only now. A change of
  // several members goes by its first.
  const [member, value] = Object.entries(change)[0] as [TmLocaleMember, string | null];
  const shown: () => string | null = l10n[member === 'calendar' ? 'calendarCode' : member];
  const was = shown();
  let before: string | undefined;
  // eslint-disable-next-line prefer-const -- The watch below reads it before the message shows.
  let toast: TmToastRef | undefined;
  const watch = effect(
    () => {
      const user = injector.get(TmLaunchCache).docs.me()?.user;
      // Unknown until the tenant's documents are in, and empty for none.
      const now = user ? (user[TM_LOCALE_FIELDS[member]] ?? '') : before;
      before ??= now;
      // A move to what showed already is this tab's own earlier choice being saved.
      if (!cause.wanted() || (now !== before && (now || shown()) !== was) || (shown() !== was && shown() === value)) {
        l10n.ɵopen.update((open) => open.filter((pick) => pick !== cause));
        toast?.close();
        watch.destroy();
      }
    },
    { injector },
  );

  // --- The first press: the update check, then the recovery reload where the rules allow it ---
  if (lost && change !== retried && (await tmChunkFailure(injector, error, 'lazy', cause)) === 'client-outdated') {
    const updates = await injector.get(TM_UPDATES_LOAD)();
    // When the document reloads is the update's to say, so the pick is let go: the user picks again in the new version.
    if (cause.wanted()) {
      updates?.ɵtmUpdateToast(injector);
    }
    return;
  }
  // The user may have picked something else, or left the tenant, while the check ran.
  if (!cause.wanted()) {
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
  // A return to the tenant's default is a pick of its first language or calendar. Any other change needs only the code
  // that saves it.
  const name =
    member === 'language'
      ? new Intl.DisplayNames(l10n.locale(), { type: 'language' }).of(value ?? l10n.languages()[0].code)
      : text(member === 'calendar' ? `Calendar_${value ?? l10n.calendars()[0]}` : 'tm.nav.me.region');
  toast = tmPressToast(
    injector,
    text('tm.languageSwitch.failed', { language: name }),
    text(!navigator.onLine ? 'tm.languageSwitch.offline' : lost && !safe ? 'tm.errors.reloadBlocked' : 'tm.errors.offline.retry'),
    () => {
      retried = change;
      l10n.setLocale(change);
    },
  );
}
