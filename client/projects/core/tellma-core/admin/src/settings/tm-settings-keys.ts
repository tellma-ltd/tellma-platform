// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type TmJson, type TmJsonObject, type TmSettingKeyMetadata, TmDecimals, type TmValueDescriptor } from '@tellma/core';

// What the settings page reads off a key's metadata (spec 0032 §7.3, §7.4):
// the type facts its view and editor take, the control it edits with, its
// groups and their titles' keys, its enum values' keys, the humanized
// fallback of a label no string pack declares (as the server's humanizer
// writes it), and the text forms of its list and JSON values, whose text
// that does not parse becomes an invalid marker the save refuses.

/** The control a key edits with, beside the value editor's own. */
export type TmSettingControl = 'value' | 'bool' | 'text' | 'enum' | 'enums' | 'lines' | 'json' | 'secret';

/** A value a text editor holds while its text does not parse: the text itself. */
export interface TmSettingInvalid {
  /** The text as typed. */
  readonly $invalid: string;
}

/** One card of a category: its keys, and its title's key and fallback; the untitled card has neither. */
export interface TmSettingGroup {
  /** The group's name, such as `posting`; `null` for the category's untitled card. */
  readonly name: string | null;
  /** The title's string key, such as `SettingGroup_gl_posting`; `null` for the untitled card. */
  readonly titleKey: string | null;
  /** The title's text when no pack holds the key: the group's last segment, humanized. */
  readonly titleFallback: string | null;
  /** The keys, in registry order. */
  readonly keys: readonly TmSettingKeyMetadata[];
}

/** The smallest and the largest `Int32`. */
const INT32 = [-2_147_483_648, 2_147_483_647] as const;

/** The smallest and the largest `Int64`, as exact integers. */
const INT64 = [-(2n ** 63n), 2n ** 63n - 1n] as const;

/** The value type of each setting type. */
const TYPES: Readonly<Record<TmSettingKeyMetadata['valueType'], TmValueDescriptor['type']>> = {
  Boolean: 'bool',
  Int32: 'integer',
  Int64: 'integer',
  Decimal: 'decimal',
  String: 'string',
  Date: 'date',
  Time: 'time',
  Guid: 'guid',
  Enum: 'enum',
  Json: 'json',
};

/** A separator the humanizer splits at. */
const SEPARATOR = /[.\-_ ]/;

/**
 * A name as words, as the server's humanizer writes a label no resource
 * declares: words split at `.`, `-`, `_` and spaces, before a capital after
 * a lowercase letter or a digit, and before the capital that starts a word
 * after an acronym; acronyms keep their capitals, other words go
 * lowercase, and the first letter is a capital.
 *
 * @param name - The name, such as `autoNumberOnPost` or `HTTPServer`.
 * @returns The words, such as "Auto number on post" or "HTTP server"; the name itself when it holds none.
 *
 * @example
 * ```ts
 * tmHumanizeName('defaultCurrencyId'); // 'Default currency id'
 * ```
 */
export function tmHumanizeName(name: string): string {
  // --- Words: separators split, and so does a capital after a lowercase letter or a digit, or one that ends an acronym ---
  const words: string[] = [];
  let word = '';
  for (let index = 0; index < name.length; index++) {
    const c = name[index]!;
    if (SEPARATOR.test(c)) {
      if (word !== '') {
        words.push(word);
      }
      word = '';
      continue;
    }
    if (word !== '' && isUpper(c)) {
      const previous = name[index - 1]!;
      const next = name[index + 1];
      const afterLower = isLower(previous) || isDigit(previous);
      const endsAcronym = isUpper(previous) && next !== undefined && isLower(next);
      if (afterLower || endsAcronym) {
        words.push(word);
        word = '';
      }
    }
    word += c;
  }
  if (word !== '') {
    words.push(word);
  }

  // --- Casing: acronyms stay, other words lowercase, the first letter capital ---
  const text = words.map((w) => (w.length > 1 && [...w].every((ch) => !isLetter(ch) || isUpper(ch)) ? w : w.toLowerCase())).join(' ');
  return text === '' ? name : text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Whether a character is a letter.
 *
 * @param c - The character.
 * @returns Whether it is.
 */
function isLetter(c: string): boolean {
  return c.toLowerCase() !== c.toUpperCase();
}

/**
 * Whether a character is a capital letter.
 *
 * @param c - The character.
 * @returns Whether it is.
 */
function isUpper(c: string): boolean {
  return isLetter(c) && c === c.toUpperCase();
}

/**
 * Whether a character is a lowercase letter.
 *
 * @param c - The character.
 * @returns Whether it is.
 */
function isLower(c: string): boolean {
  return isLetter(c) && c === c.toLowerCase();
}

/**
 * Whether a character is a decimal digit.
 *
 * @param c - The character.
 * @returns Whether it is.
 */
function isDigit(c: string): boolean {
  return c >= '0' && c <= '9';
}

/**
 * A key's label when no pack holds its label key: its name's last segment, humanized.
 *
 * @param key - The key.
 * @returns The label, such as "Default currency id".
 */
export function tmSettingFallbackLabel(key: TmSettingKeyMetadata): string {
  return tmHumanizeName(key.name.slice(key.name.lastIndexOf('.') + 1));
}

/**
 * The type facts a key's view and value editor take: `Int64` is a long
 * integer and `Decimal` a decimal, both traveling as decimal text; a
 * reference's value names its entity, and an array is a list only of enum
 * values or references.
 *
 * @param key - The key.
 * @returns The type facts.
 */
export function tmSettingDescriptor(key: TmSettingKeyMetadata): TmValueDescriptor {
  const facts: TmValueDescriptor = {
    type: TYPES[key.valueType],
    nullable: key.isNullable,
    ...(key.valueType === 'Int64' && { long: true as const }),
    ...(key.valueType === 'Enum' && key.enumType !== undefined && { enum: key.enumType }),
  };
  // A list is one only of enum values or of references; any other list is edited as text.
  const listed = key.isArray && (key.references !== undefined || key.valueType === 'Enum');
  return {
    ...facts,
    ...(key.references !== undefined && { target: key.references }),
    ...(listed && { array: true as const }),
  };
}

/**
 * The control a key edits with: a secret's own; the switch, one line of
 * text, the enum's options or its checked list; a text area of one value
 * per line for any other list, or of JSON; else the value editor over the
 * key's type facts.
 *
 * @param key - The key.
 * @returns The control.
 */
export function tmSettingControl(key: TmSettingKeyMetadata): TmSettingControl {
  if (key.visibility === 'Secret') {
    return 'secret';
  }
  if (key.references !== undefined) {
    return 'value';
  }
  if (key.valueType === 'Json') {
    return 'json';
  }
  if (key.isArray) {
    return key.valueType === 'Enum' ? 'enums' : 'lines';
  }
  switch (key.valueType) {
    case 'Boolean':
      return 'bool';
    case 'String':
      return 'text';
    case 'Enum':
      return 'enum';
    default:
      return 'value';
  }
}

/**
 * Whether a key's value takes two grid columns: JSON and lists that are neither enum values nor references.
 *
 * @param key - The key.
 * @returns Whether it does.
 */
export function tmSettingWide(key: TmSettingKeyMetadata): boolean {
  const control = tmSettingControl(key);
  return control === 'json' || control === 'lines';
}

/**
 * The string key of a group's title: `SettingGroup_`, the category, and
 * the group with each `.` as `_`.
 *
 * @param category - The category, such as `gl`.
 * @param group - The group, such as `posting.numbers`.
 * @returns The key, such as `SettingGroup_gl_posting_numbers`.
 */
export function tmSettingGroupKey(category: string, group: string): string {
  return `SettingGroup_${category}_${group.replaceAll('.', '_')}`;
}

/**
 * A category's cards: the keys without a group in the untitled first card,
 * when there are any, then one card per group, in the order the groups
 * first appear among the keys.
 *
 * @param keys - Every key, in registry order.
 * @param category - The category.
 * @returns The cards.
 */
export function tmSettingGroups(keys: readonly TmSettingKeyMetadata[], category: string): readonly TmSettingGroup[] {
  const untitled: TmSettingKeyMetadata[] = [];
  const groups = new Map<string, TmSettingKeyMetadata[]>();
  for (const key of keys) {
    if (key.category !== category) {
      continue;
    }
    const group = key.group ?? null;
    if (group === null || group === '') {
      untitled.push(key);
    } else {
      const members = groups.get(group) ?? [];
      members.push(key);
      groups.set(group, members);
    }
  }
  const cards: TmSettingGroup[] = untitled.length > 0 ? [{ name: null, titleKey: null, titleFallback: null, keys: untitled }] : [];
  for (const [name, members] of groups) {
    cards.push({ name, titleKey: tmSettingGroupKey(category, name), titleFallback: tmHumanizeName(name.slice(name.lastIndexOf('.') + 1)), keys: members });
  }
  return cards;
}

/**
 * The string key of an enum value's label: the enum's schema with its first
 * letter a capital, the enum's name and the value.
 *
 * @param enumType - The qualified enum, such as `acme.CustomerType`.
 * @param value - The value, such as `Retail`.
 * @returns The key, such as `Acme_CustomerType_Retail`.
 */
export function tmSettingEnumKey(enumType: string, value: string): string {
  const dot = enumType.lastIndexOf('.');
  const schema = dot < 0 ? '' : enumType.slice(0, dot);
  const name = enumType.slice(dot + 1);
  const prefix = schema === '' ? '' : `${schema.charAt(0).toUpperCase()}${schema.slice(1).replaceAll('.', '_')}_`;
  return `${prefix}${name}_${value}`;
}

/**
 * Whether a value is a text editor's invalid marker.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
export function tmSettingInvalid(value: unknown): value is TmSettingInvalid {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && typeof (value as { readonly $invalid?: unknown }).$invalid === 'string';
}

/**
 * A value's canonical JSON: its objects' members sorted by name, so two
 * values compare as text whatever order their members came in.
 *
 * @param value - The value.
 * @returns The JSON.
 */
export function tmCanonicalJson(value: TmJson | undefined): string {
  return JSON.stringify(sorted(value ?? null));
}

/**
 * A value with its objects' members sorted by name, at every depth.
 *
 * @param value - The value.
 * @returns The sorted copy.
 */
function sorted(value: TmJson): TmJson {
  if (Array.isArray(value)) {
    return value.map(sorted);
  }
  if (typeof value === 'object' && value !== null) {
    const object = value as TmJsonObject;
    return Object.fromEntries(
      Object.keys(object)
        .sort()
        .map((name) => [name, sorted(object[name] ?? null)]),
    );
  }
  return value;
}

/**
 * Whether two values of a key are the same: a long's or a decimal's by
 * number, so `1.50` is `1.5`; any other by its canonical JSON.
 *
 * @param key - The key.
 * @param a - One value.
 * @param b - The other.
 * @returns Whether they are.
 */
export function tmSettingEquals(key: TmSettingKeyMetadata, a: TmJson | undefined, b: TmJson | undefined): boolean {
  const exact = !key.isArray && (key.valueType === 'Decimal' || key.valueType === 'Int64');
  if (exact && TmDecimals.isDecimal(a) && TmDecimals.isDecimal(b)) {
    return TmDecimals.compare(a, b) === 0;
  }
  return tmCanonicalJson(a) === tmCanonicalJson(b);
}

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
 * drop; a `String` line is the value as typed, an `Int32` line a whole
 * number in range, and an `Int64` line whole decimal text in range. Text
 * with a line that does not read is the invalid marker.
 *
 * @param key - The key, a list of strings or integers.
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
    const value = parseLine(key, line);
    if (value === undefined) {
      return { $invalid: text };
    }
    values.push(value);
  }
  return values;
}

/**
 * Reads one line of a list.
 *
 * @param key - The key.
 * @param line - The line.
 * @returns The value, or `undefined` when the line does not read.
 */
function parseLine(key: TmSettingKeyMetadata, line: string): TmJson | undefined {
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
    default:
      return undefined;
  }
}

/**
 * A JSON value's text for its text area: indented by two spaces, or an invalid marker's text.
 *
 * @param value - The value.
 * @returns The text; empty for `null`.
 */
export function tmSettingJsonText(value: unknown): string {
  if (tmSettingInvalid(value)) {
    return value.$invalid;
  }
  return value === null || value === undefined ? '' : JSON.stringify(value, null, 2);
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
