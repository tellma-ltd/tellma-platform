// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ɵtmReadInstant, ɵtmWallTimeOf } from '@tellma/core-ui/l10n-input';

import type { TmMembershipWindowWords } from '../users/tm-membership-window';

// When an access ends (spec 0032 §4.6, §4.9), as the user page words a
// membership's end: the time alone when it ends today in the display zone,
// else the date and the time.

/**
 * When an access ends, as its "until" words show it.
 *
 * @param endsAt - The end, an ISO 8601 instant.
 * @param now - The current time, in milliseconds.
 * @param words - How the app writes dates and times.
 * @returns The time, or the date and the time; `null` for an end the client cannot read.
 */
export function tmAccessEndText(endsAt: string, now: number, words: TmMembershipWindowWords): string | null {
  const at = ɵtmReadInstant(endsAt);
  if (at === null) {
    return null;
  }
  const today = ɵtmWallTimeOf(at, words.timeZone).date === ɵtmWallTimeOf(now, words.timeZone).date;
  return today ? words.time(at) : words.dateTime(at);
}
