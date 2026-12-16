// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLanguageMetadata } from '@tellma/core';

// The locale fields' options as pure functions of their inputs (spec 0032
// §4.2): the time zones grouped by their first segment with each one's
// offset, a region's sample, a numbering system's sample and the native
// system a scope offers. The fields wire signals to them.

/** One option of a locale field. */
export interface TmLocaleOption {
  /** The value the option stores. */
  readonly value: string;
  /** The text the select's typeahead matches; the row's text unless `text` differs. */
  readonly label: string;
  /** The row's and the trigger's text. */
  readonly text: string;
  /** A muted second part of the row, such as a zone's offset or a region's sample; `null` for none. */
  readonly detail: string | null;
}

/** A run of options: a group under its heading, or ungrouped options when the label is `null`. */
export interface TmLocaleRun {
  /** The run's key, unique among the runs. */
  readonly key: string;
  /** The group's heading, or `null` for ungrouped options. */
  readonly label: string | null;
  /** The options, in order. */
  readonly options: readonly TmLocaleOption[];
}

/** The scope of the language field's options: the tenant's content languages, or every offered language. */
export type TmLanguageScope = 'tenant' | 'offered';

/** The scope of the calendar field's options: the tenant's calendars, or every registered calendar. */
export type TmCalendarScope = 'tenant' | 'registered';

/** The scope of the region and digits fields' options: the active language's, or every offered language's. */
export type TmRegionScope = 'language' | 'offered';

/**
 * A zone's offset at an instant, as the locale writes it in its long form
 * (`GMT+03:00`), or `null` when this browser's ICU does not know the zone.
 *
 * @param id - The zone's IANA id.
 * @param locale - The locale to write the offset in.
 * @param at - The instant.
 * @returns The offset, or `null`.
 */
export function tmZoneOffset(id: string, locale: string, at: Date): string | null {
  try {
    const parts = new Intl.DateTimeFormat(locale, { timeZone: id, timeZoneName: 'longOffset' }).formatToParts(at);
    return parts.find((part) => part.type === 'timeZoneName')?.value ?? null;
  } catch {
    // An id the browser's ICU does not know throws a RangeError.
    return null;
  }
}

/** The zones' offsets per locale, and the hour (since the epoch) they hold for. */
const OFFSETS = new Map<string, { readonly hour: number; readonly offsets: Map<string, string | null> }>();

/**
 * The zones' offsets in a locale at an instant, computed once per zone,
 * locale and hour: each offset needs a formatter of its own, and the zone
 * field lists every zone on each edit. An offset changes only when a
 * zone's rules move it, so a figure from the same hour lags a transition
 * by under an hour.
 *
 * @param locale - The locale to write the offsets in.
 * @param at - The instant.
 * @returns A zone's offset, or `null` when this browser's ICU does not know the zone.
 */
export function tmZoneOffsets(locale: string, at: Date): (id: string) => string | null {
  const hour = Math.floor(at.getTime() / 3_600_000);
  let entry = OFFSETS.get(locale);
  if (entry === undefined || entry.hour !== hour) {
    entry = { hour, offsets: new Map() };
    OFFSETS.set(locale, entry);
  }
  const { offsets } = entry;
  return (id) => {
    let offset = offsets.get(id);
    if (offset === undefined) {
      offset = tmZoneOffset(id, locale, at);
      offsets.set(id, offset);
    }
    return offset;
  };
}

/**
 * The time zones as runs: the ids without a segment first, ungrouped, then
 * one group per first segment in the order the ids first name it. A
 * grouped option's label is the rest of its id with spaces for underscores,
 * so typing a city finds it; its text is the whole id.
 *
 * @param ids - The zones' ids, in the value set's order.
 * @param offsetOf - A zone's offset, or `null` when unknown.
 * @returns The runs.
 */
export function tmZoneRuns(ids: readonly string[], offsetOf: (id: string) => string | null): TmLocaleRun[] {
  const loose: TmLocaleOption[] = [];
  const groups = new Map<string, TmLocaleOption[]>();
  for (const id of ids) {
    const slash = id.indexOf('/');
    const option: TmLocaleOption = { value: id, label: (slash < 0 ? id : id.slice(slash + 1)).replaceAll('_', ' '), text: id, detail: offsetOf(id) };
    if (slash < 0) {
      loose.push(option);
    } else {
      const segment = id.slice(0, slash);
      const group = groups.get(segment) ?? [];
      group.push(option);
      groups.set(segment, group);
    }
  }
  const runs: TmLocaleRun[] = loose.length > 0 ? [{ key: '', label: null, options: loose }] : [];
  for (const [segment, options] of groups) {
    runs.push({ key: segment, label: segment, options });
  }
  return runs;
}

/**
 * `123` in a numbering system, as the digits options name it.
 *
 * @param system - The system's Unicode name, such as `arab`.
 * @returns The digits, or the Latin ones when this browser lacks the system.
 */
export function tmDigitsSample(system: string): string {
  try {
    return new Intl.NumberFormat(`en-u-nu-${system}`, { useGrouping: false }).format(123);
  } catch {
    return '123';
  }
}

/**
 * The native numbering system a digits field offers: the active
 * language's; under `offered`, when it has none, the first offered
 * language's that has one.
 *
 * @param scope - The field's scope.
 * @param active - The active language's metadata.
 * @param languages - The offered languages' metadata, in order.
 * @returns The system's Unicode name, or `null` when no language in scope has native digits.
 */
export function tmNativeDigits(scope: TmRegionScope, active: TmLanguageMetadata | undefined, languages: readonly TmLanguageMetadata[]): string | null {
  return active?.nativeDigits ?? (scope === 'offered' ? (languages.find((language) => language.nativeDigits !== null)?.nativeDigits ?? null) : null);
}

/**
 * The regions a region field offers: the active language's under
 * `language`, every offered language's under `offered`, once each.
 *
 * @param scope - The field's scope.
 * @param active - The active language's metadata.
 * @param languages - The offered languages' metadata, in order.
 * @returns The regions' codes.
 */
export function tmRegionsInScope(scope: TmRegionScope, active: TmLanguageMetadata | undefined, languages: readonly TmLanguageMetadata[]): string[] {
  const offered = scope === 'language' ? (active === undefined ? [] : [active]) : languages;
  return [...new Set(offered.flatMap((language) => language.regions))];
}

/**
 * The date a region's sample writes: 21 August 2025, at noon UTC. Its day is
 * above 12 and differs from its month and from its year's last two digits,
 * in the Gregorian calendar and in the Persian, Hijri, Buddhist and Ethiopic
 * ones a region's locale may write it in, so every sample shows its region's
 * order of day, month and year. Today's date cannot: on a day such as 12
 * December, day-first and month-first regions write the same digits.
 */
const SAMPLE_DATE = new Date(Date.UTC(2025, 7, 21, 12));

/**
 * A region's sample: `1234.5` and a fixed date in the locale the region
 * gives, such as `١٬٢٣٤٫٥ · ٢١/٠٨/٢٠٢٥` for `ar-SA`.
 *
 * @param locale - The locale.
 * @returns The sample.
 */
export function tmRegionSample(locale: string): string {
  const number = new Intl.NumberFormat(locale).format(1234.5);
  // Read in UTC, so the date is the same one in every zone.
  const date = new Intl.DateTimeFormat(locale, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' }).format(SAMPLE_DATE);
  return `${number} · ${date}`;
}
