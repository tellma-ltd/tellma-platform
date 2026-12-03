// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, type Signal } from '@angular/core';
import { TmLocalization } from '@tellma/core';
import { TmL10n } from '@tellma/core-ui';
import { tmFormatZoneOffset } from '@tellma/core-ui/l10n';

import type { TmMembershipWindowText, TmMembershipWindowWords } from './tm-membership-window';

// How a membership window's words are written in the app (spec 0032 §4.1):
// the active language's strings, the display zone, the calendar and the
// formats, made anew when any of them switches. The user page's
// memberships grid and the role page's members list both show a window's
// Period through it.

/**
 * How a membership window's words are written, in the active language, the
 * display zone and the calendar. Call it in an injection context.
 *
 * @returns The words, made anew on a switch of the language, the locale, the calendar or the zone.
 */
export function ɵinjectTmMembershipWindowWords(): Signal<TmMembershipWindowWords> {
  const format = inject(TmL10n);
  const l10n = inject(TmLocalization);
  return computed<TmMembershipWindowWords>(() => {
    // Read here, so a switch of any of them makes the words anew.
    const locale = format.locale();
    format.calendar();
    const timeZone = format.timeZone();
    l10n.language();
    const instant = (at: number): string => new Date(at).toISOString();
    return {
      timeZone,
      dateTime: (at) => format.formatDateTime(instant(at), { dateStyle: 'medium', zoneLabel: 'none' }),
      time: (at) => format.formatTime(instant(at), { zoneLabel: 'none' }),
      zone: (at) => tmFormatZoneOffset(at, locale, timeZone),
      text: (key: TmMembershipWindowText, args) => l10n.ɵtext(`tm.admin.memberships.${key}`, args)(),
    };
  });
}
