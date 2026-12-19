// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type TmJson, type TmSettingKeyMetadata, TmDecimals } from '@tellma/core';

import { type TmSettingInvalid, tmSettingInvalid } from './tm-settings-keys';

// The text areas of a settings key's edit side (spec 0032 §7.4), in the
// edit side's chunk: a list's text of one value per line and a JSON
// value's text, each read back into the value while it reads, else into
// the invalid marker that keeps the text as typed and that the save's
// client checks refuse.

/** The smallest and the largest `Int32`. */
const INT32 = [-2_147_483_648, 2_147_483_647] as const;

/** The smallest and the largest `Int64`, as exact integers. */
const INT64 = [-(2n ** 63n), 2n ** 63n - 1n] as const;

/**
 * A list's text for its text area: one value per line.
 *
 * @param value - The list, or an invalid marker's text.
 * @returns The text.
 */
export function tmSettingLinesText(value: unknown): string {
  if (tmSettingInvalid(value)) {
    return value.$invalid;
  }
  return Array.isArray(value) ? value.map((item) => (item === null ? '' : String(item))).join('\n') : '';
}

/**
 * Reads a text area of one value per line as a key's list: blank lines
 * drop, and each other line reads by the key's type (see `tmSettingParseItem`).
 * Text with a line that does not read is the invalid marker.
 *
 * @param key - The key, a list of scalars.
 * @param text - The text.
 * @returns The list, or the invalid marker.
 */
export function tmSettingParseLines(key: TmSettingKeyMetadata, text: string): TmJson | TmSettingInvalid {
  const lines = text
    .split(/\r?\n/)
    .map((line) => (key.valueType === 'String' ? line : line.trim()))
    .filter((line) => line.trim() !== '');
  const values: TmJson[] = [];
  for (const line of lines) {
    const value = tmSettingParseItem(key, line);
    if (value === undefined) {
      return { $invalid: text };
    }
    values.push(value);
  }
  return values;
}

/**
 * Reads one line of a list by the key's type, as the server reads the
 * item: a `String` as typed; an `Int32` a whole number in range; an
 * `Int64` whole decimal text in range; a `Decimal` exact decimal text; a
 * `Boolean` `true` or `false` in any case; a `Date` `yyyy-MM-dd`; a `Time`
 * `HH:mm`, `HH:mm:ss` or with up to seven fractional digits, read as
 * `HH:mm:ss`; and a `Guid` its 36 characters, in lowercase.
 *
 * @param key - The key.
 * @param line - The line, trimmed but for a `String`.
 * @returns The value, or `undefined` when the line does not read.
 */
export function tmSettingParseItem(key: TmSettingKeyMetadata, line: string): TmJson | undefined {
  switch (key.valueType) {
    case 'String':
      return line;
    case 'Int32': {
      const number = /^[-+]?\d+$/.test(line) ? Number(line) : Number.NaN;
      return Number.isSafeInteger(number) && number >= INT32[0] && number <= INT32[1] ? number : undefined;
    }
    case 'Int64': {
      const parsed = TmDecimals.parse(line);
      if (parsed === null || parsed.includes('.')) {
        return undefined;
      }
      const big = BigInt(parsed);
      return big >= INT64[0] && big <= INT64[1] ? parsed : undefined;
    }
    case 'Decimal':
      return TmDecimals.parse(line) ?? undefined;
    case 'Boolean': {
      const word = line.toLowerCase();
      return word === 'true' ? true : word === 'false' ? false : undefined;
    }
    case 'Date': {
      // A real calendar day: the parts survive a round trip through a UTC date.
      const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(line);
      const day = match === null ? null : new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
      return day !== null && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(line) ? line : undefined;
    }
    case 'Time': {
      const match = /^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d(\.\d{1,7})?)?$/.exec(line);
      return match === null ? undefined : match[3] === undefined ? `${line}:00` : line;
    }
    case 'Guid':
      return /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(line) ? line.toLowerCase() : undefined;
    default:
      return undefined;
  }
}

/**
 * Reads a JSON text area: empty text is `null`; text that does not parse,
 * or parses to an object that looks like the invalid marker, is the
 * invalid marker.
 *
 * @param text - The text.
 * @returns The value, or the invalid marker.
 */
export function tmSettingParseJson(text: string): TmJson | TmSettingInvalid {
  if (text.trim() === '') {
    return null;
  }
  try {
    const value = JSON.parse(text) as TmJson;
    return tmSettingInvalid(value) ? { $invalid: text } : value;
  } catch {
    return { $invalid: text };
  }
}
