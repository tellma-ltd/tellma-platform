// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmDefaultUiArgumentFormatter, type TmUiArgumentFormatter } from '@tellma/core-ui';
import {
  tmFormatDate,
  tmFormatDateTime,
  tmFormatTime,
  type TmCalendar,
  type TmDateStyle,
  type TmTimeStyle,
} from '@tellma/core-ui/l10n';

// The calendar-aware formatter of messages' typed arguments (spec 0024 §7.5):
// `{d, date, …}` and `{t, time, …}` render in the active calendar and display
// zone, as the server's message formatter renders them, so a message reads
// alike whichever end formatted it. A calendar date and a wall-clock time
// format as they are; an instant formats on the display zone's wall clock.
// The styles map as the server maps them: none or `medium` → medium, `short`
// → numeric, `long` → long, `full` → with the weekday; any other style, and
// every number, goes to the library's default formatter.

/** What the formatter formats in: the active calendar and display zone, read at each call. */
export interface TmArgumentFormatterInputs {
  /** The active display calendar. */
  readonly calendar: () => TmCalendar;
  /** The display time zone. */
  readonly timeZone: () => string;
}

/** The date styles of ICU's date arguments, as the server maps them. */
const DATE_STYLES: Readonly<Record<string, TmDateStyle>> = {
  '': 'medium',
  medium: 'medium',
  short: 'numeric',
  long: 'long',
  full: 'weekday',
};

/** The styles of ICU's time arguments: `short` writes no seconds, every other style does. */
const TIME_STYLES: Readonly<Record<string, TmTimeStyle>> = {
  '': 'medium',
  medium: 'medium',
  short: 'short',
  long: 'medium',
  full: 'medium',
};

/** A date, a time or both with no zone: `YYYY-MM-DD`, `hh:mm[:ss[.fff]]`, or the two joined by `T`. */
const ZONELESS = /^(?:(\d{4}-\d{2}-\d{2})(?:T(?=\d)|$))?(\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)?$/;

/**
 * The message argument formatter of a Tellma app: dates and times in the
 * active calendar and display zone, numbers as the library formats them.
 *
 * @param inputs - The active calendar and display zone.
 * @returns The formatter, for `TM_UI_ARGUMENT_FORMATTER`.
 *
 * @example
 * ```ts
 * const format = tmArgumentFormatter({ calendar: () => l10n.calendar(), timeZone: () => l10n.timeZone() });
 * format('date', '2026-03-05', 'long', 'ar-SA'); // in the active calendar
 * ```
 */
export function tmArgumentFormatter(inputs: TmArgumentFormatterInputs): TmUiArgumentFormatter {
  return (type, value, style, locale) => {
    const text = value instanceof Date ? (Number.isNaN(value.getTime()) ? null : value.toISOString()) : typeof value === 'string' ? value : null;
    const dateStyle = DATE_STYLES[style];
    const timeStyle = TIME_STYLES[style];
    if (type !== 'number' && text !== null && dateStyle !== undefined && timeStyle !== undefined) {
      // A calendar date and a wall-clock time keep their own date, and a time of day its own time, formatted as that
      // time in UTC, read in UTC; an instant takes its zone's.
      const [, date, time] = ZONELESS.exec(text) ?? [];
      const calendar = inputs.calendar();
      const timeZone = inputs.timeZone();
      if (type === 'date') {
        return date ? tmFormatDate(date, locale, { calendar, dateStyle }) : tmFormatDateTime(text, locale, { calendar, timeZone, dateStyle, timeStyle: 'none' });
      }
      return time ? tmFormatTime(`1970-01-01T${time}Z`, locale, { timeZone: 'UTC', timeStyle }) : tmFormatTime(text, locale, { timeZone, timeStyle });
    }
    return tmDefaultUiArgumentFormatter(type, value, style, locale);
  };
}
