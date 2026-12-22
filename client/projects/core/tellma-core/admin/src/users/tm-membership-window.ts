// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ɵtmFormatOffsetInstant, ɵtmReadInstant, ɵtmWallTimeOf } from '@tellma/core-ui/l10n-input';

// A role membership's window (spec 0032 §1's vocabulary, §4.1): the
// half-open `[StartsAt, EndsAt)`, a null bound unbounded. This module holds
// its pure parts, which the Period column and its editor share: where a
// window stands at an instant and the words for it, the next instant at
// which any of a grid's windows changes standing, and what the editor's
// choices write. Nothing here reads a clock or a zone of its own: both are
// arguments, so the text and the writes are the same for every caller.

/** Where a window stands at an instant. */
export type TmMembershipWindowKind =
  /** Both bounds are unbounded: the membership always holds. */
  | 'permanent'
  /** It starts later. */
  | 'scheduled'
  /** It holds now and has a bound. */
  | 'active'
  /** It has ended. */
  | 'expired';

/** A window read at an instant: where it stands, and its bounds in epoch milliseconds. */
export interface TmMembershipWindowState {
  /** Where the window stands. */
  readonly kind: TmMembershipWindowKind;
  /** The start, or `null` when unbounded. */
  readonly start: number | null;
  /** The end, or `null` when unbounded. */
  readonly end: number | null;
}

/** A window's two bounds, as the wire holds them. */
export interface TmMembershipWindowValue {
  /** The start, an instant with its offset, or `null` when unbounded. */
  readonly startsAt: string | null;
  /** The end, an instant with its offset, or `null` when unbounded. */
  readonly endsAt: string | null;
}

/** The texts a window's words take, each in the active language with its arguments. */
export type TmMembershipWindowText = 'permanent' | 'scheduled' | 'scheduledFrom' | 'activeUntil' | 'activeSince' | 'expired';

/** How a window's words are written: the display zone, the formats and the strings. */
export interface TmMembershipWindowWords {
  /** The display time zone, which decides where a day begins. */
  readonly timeZone: string;
  /**
   * An instant's date and time in the display zone, with no zone label.
   *
   * @param at - The instant, in epoch milliseconds.
   */
  dateTime(at: number): string;
  /**
   * An instant's time of day in the display zone, with no zone label.
   *
   * @param at - The instant, in epoch milliseconds.
   */
  time(at: number): string;
  /**
   * The display zone's offset at an instant, such as "GMT+3".
   *
   * @param at - The instant, in epoch milliseconds.
   */
  zone(at: number): string;
  /**
   * A string of the window's words, with its arguments.
   *
   * @param key - The string.
   * @param args - Its arguments.
   */
  text(key: TmMembershipWindowText, args?: Readonly<Record<string, string>>): string;
}

/** How the editor's Starts is chosen: the commit instant, or a date and time. */
export type TmWindowStart = 'now' | 'at';

/** How the editor's Ends is chosen: a duration after the start, or a date and time. */
export type TmWindowEnd = '1h' | '4h' | '1d' | '1w' | 'custom';

/** The editor's choices. */
export interface TmWindowDraft {
  /** Whether the window is time-limited; Permanent otherwise. */
  readonly limited: boolean;
  /** How the start is chosen. */
  readonly start: TmWindowStart;
  /** The start's date and time, when it is chosen `at` one. */
  readonly startsAt: string | null;
  /** How the end is chosen. */
  readonly end: TmWindowEnd;
  /**
   * The end's date and time, when it is chosen `custom`. With a duration, the
   * stored end, which is written as it is while the duration still ends there.
   */
  readonly endsAt: string | null;
}

/** One minute, in milliseconds. */
const MINUTE = 60_000;

/** One hour, in milliseconds. */
const HOUR = 60 * MINUTE;

/** The editor's durations, in milliseconds, in the order it offers them. */
export const TM_WINDOW_DURATIONS: Readonly<Record<Exclude<TmWindowEnd, 'custom'>, number>> = {
  '1h': HOUR,
  '4h': 4 * HOUR,
  '1d': 24 * HOUR,
  '1w': 7 * 24 * HOUR,
};

/**
 * Where a window stands at an instant: permanent with no bound, expired once
 * its end has passed, scheduled before its start, and active otherwise. A
 * bound that is not an instant reads as unbounded.
 *
 * @param window - The window's bounds.
 * @param now - The instant, in epoch milliseconds.
 * @returns The window's standing and its bounds.
 *
 * @example
 * ```ts
 * tmMembershipWindowAt({ startsAt: null, endsAt: '2026-11-20T15:00:00+03:00' }, Date.parse('2026-11-20T09:00:00Z')).kind; // 'active'
 * ```
 */
export function tmMembershipWindowAt(window: TmMembershipWindowValue, now: number): TmMembershipWindowState {
  const start = ɵtmReadInstant(window.startsAt);
  const end = ɵtmReadInstant(window.endsAt);
  // The window is half-open: it holds from its start and stops at its end.
  const kind: TmMembershipWindowKind =
    start === null && end === null ? 'permanent' : end !== null && end <= now ? 'expired' : start !== null && start > now ? 'scheduled' : 'active';
  return { kind, start, end };
}

/**
 * A window's words at an instant, in the display zone: "Permanent";
 * "Scheduled · 20 Nov 2026, 14:00–15:00 (GMT+3)", the end as a time alone on
 * the start's day, or "Scheduled from 20 Nov 2026, 14:00 (GMT+3)" with no
 * end; "Active until 15:00", with the date when the end is not today;
 * "Active since 3 Nov 2026, 09:00" with no end; "Expired".
 *
 * @param state - The window, read at `now`.
 * @param now - The instant it was read at, in epoch milliseconds.
 * @param words - The zone, the formats and the strings.
 * @returns The words.
 */
export function tmMembershipWindowText(state: TmMembershipWindowState, now: number, words: TmMembershipWindowWords): string {
  const { kind, start, end } = state;
  const sameDay = (a: number, b: number): boolean => ɵtmWallTimeOf(a, words.timeZone).date === ɵtmWallTimeOf(b, words.timeZone).date;
  switch (kind) {
    case 'permanent':
    case 'expired':
      return words.text(kind);
    case 'scheduled': {
      // A scheduled window always has its start; its offset names whose clock the times are on.
      const from = start!;
      const zone = words.zone(from);
      return end === null
        ? words.text('scheduledFrom', { start: words.dateTime(from), zone })
        : words.text('scheduled', { start: words.dateTime(from), end: sameDay(from, end) ? words.time(end) : words.dateTime(end), zone });
    }
    case 'active':
      // An active window has one bound at least: its end, else its start.
      return end !== null
        ? words.text('activeUntil', { end: sameDay(now, end) ? words.time(end) : words.dateTime(end) })
        : words.text('activeSince', { start: words.dateTime(start!) });
  }
}

/**
 * The next instant after `now` at which any of the windows changes
 * standing: the nearest start or end still ahead.
 *
 * @param windows - The windows.
 * @param now - The instant, in epoch milliseconds.
 * @returns The boundary, or `null` when no bound lies ahead.
 */
export function tmNextWindowBoundary(windows: Iterable<Partial<TmMembershipWindowValue>>, now: number): number | null {
  let next: number | null = null;
  for (const window of windows) {
    for (const bound of [ɵtmReadInstant(window.startsAt), ɵtmReadInstant(window.endsAt)]) {
      if (bound !== null && bound > now && (next === null || bound < next)) {
        next = bound;
      }
    }
  }
  return next;
}

/**
 * The editor's choices for a stored window: Permanent for one with no
 * bound, else Time-limited with the start `at` its stored instant and the
 * end the duration that separates the two bounds when it is one the editor
 * offers, else `custom`. Either way the draft keeps the stored end, so
 * reopening a window writes it back unchanged: a duration counts from the
 * stored start, not from the reopening. A Permanent window that turns Time-limited starts Now
 * and lasts an hour.
 *
 * @param window - The stored window.
 * @returns The choices.
 */
export function tmWindowDraft(window: TmMembershipWindowValue): TmWindowDraft {
  const limited = window.startsAt !== null || window.endsAt !== null;
  if (!limited) {
    return { limited, start: 'now', startsAt: null, end: '1h', endsAt: null };
  }
  // The duration a window chosen as "4 hours" was written with: the end exactly that long after the start.
  const start = ɵtmReadInstant(window.startsAt);
  const end = ɵtmReadInstant(window.endsAt);
  const span = start === null || end === null ? null : end - start;
  const duration = (Object.keys(TM_WINDOW_DURATIONS) as Exclude<TmWindowEnd, 'custom'>[]).find((key) => TM_WINDOW_DURATIONS[key] === span);
  return { limited, start: 'at', startsAt: window.startsAt, end: duration ?? 'custom', endsAt: window.endsAt };
}

/**
 * What the editor's choices write at a commit: Permanent writes both
 * bounds `null`; Now writes the commit instant cut to the minute; a
 * duration writes the start plus that duration, counted from the commit
 * instant when the start is unbounded; `at` and Custom write their date and
 * time. A computed instant is written in the display zone with its offset,
 * unless it is the end the choices hold already, which keeps its own text.
 *
 * @param draft - The choices.
 * @param now - The commit instant, in epoch milliseconds.
 * @param timeZone - The display zone.
 * @returns The window's two bounds.
 *
 * @example
 * ```ts
 * tmWindowWrites({ limited: true, start: 'now', startsAt: null, end: '1h', endsAt: null }, Date.parse('2026-11-20T11:07:42Z'), 'Asia/Riyadh');
 * // { startsAt: '2026-11-20T14:07:00+03:00', endsAt: '2026-11-20T15:07:00+03:00' }
 * ```
 */
export function tmWindowWrites(draft: TmWindowDraft, now: number, timeZone: string): TmMembershipWindowValue {
  if (!draft.limited) {
    return { startsAt: null, endsAt: null };
  }
  const minute = Math.floor(now / MINUTE) * MINUTE;
  const startsAt = draft.start === 'now' ? ɵtmFormatOffsetInstant(minute, timeZone) : draft.startsAt;
  if (draft.end === 'custom') {
    return { startsAt, endsAt: draft.endsAt };
  }
  const from = draft.start === 'now' ? minute : (ɵtmReadInstant(draft.startsAt) ?? minute);
  const to = from + TM_WINDOW_DURATIONS[draft.end];
  // The same instant in other text would count as a change of the record.
  return { startsAt, endsAt: ɵtmReadInstant(draft.endsAt) === to ? draft.endsAt : ɵtmFormatOffsetInstant(to, timeZone) };
}
