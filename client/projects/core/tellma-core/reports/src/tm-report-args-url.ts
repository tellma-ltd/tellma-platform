// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmDecimals, type TmJson, type TmReportArgs, type TmReportArgumentValue, type TmReportParameter, type TmReportParameterType } from '@tellma/core';

// A report's arguments in the URL (spec 0034 §4.4): each one a `p.{Key}`
// query parameter holding its value's platform scalar text (spec 0016 §3.2)
// without JSON quotes; `p.Key=` is an explicit null. A stored report's page
// opens before its parameters are known, so it reads each value as its text
// and the server converts it (spec 0033 §4.4); a coded or inline report and a
// dashboard read through the typed codec, which holds a number as a `number`
// up to 15 significant digits and as decimal text past them, and drops text
// its type refuses.

/** The prefix of an argument's query parameter. */
const PREFIX = 'p.';

// The grammar is spec 0033 §4.1's.
/** A parameter key's grammar. */
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** A `Numeric` value's URL text. */
const NUMBER = /^-?\d+(?:\.\d+)?$/;

/** A `DateTime`'s and a `DateTimeOffset`'s URL text: 0–7 fractional digits, and the offset, when given. */
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,7})?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/;

/** A `Guid`'s text. */
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The most significant digits a `number` holds exactly. */
const NUMBER_DIGITS = 15;

/** Why the codec dropped a `p.*` key: no parameter has it, or its text does not convert. */
export type ɵTmReportArgDropReason = 'unknown' | 'invalid';

/** What the codec read from a URL. */
export interface ɵTmReportArgsRead {
  /** The arguments; `null` when the URL has no `p.*` key. */
  readonly args: TmReportArgs | null;
  /** The keys it dropped, each with its reason. */
  readonly dropped: readonly { readonly key: string; readonly reason: ɵTmReportArgDropReason }[];
}

/**
 * Whether a parameter takes a default when its argument is omitted.
 *
 * @param parameter - The parameter.
 * @returns Whether it has one.
 */
export function ɵtmReportDefaulted(parameter: TmReportParameter): boolean {
  return parameter.hasDefault === true || (parameter.default !== undefined && parameter.default !== '');
}

/**
 * The parameter a key names, ignoring case, as the server matches it.
 *
 * @param parameters - The parameters.
 * @param key - The key.
 * @returns The parameter; `undefined` when none has the key.
 */
export function ɵtmReportParameterOf(parameters: readonly TmReportParameter[], key: string): TmReportParameter | undefined {
  const lower = key.toLowerCase();
  return parameters.find((parameter) => parameter.key.toLowerCase() === lower);
}

/**
 * The value of a key in arguments, ignoring case.
 *
 * @param values - The values, by key.
 * @param key - The key.
 * @returns The value; `undefined` when absent.
 */
export function ɵtmReportValueOf(values: Readonly<Record<string, TmJson>>, key: string): TmJson | undefined {
  const lower = key.toLowerCase();
  let found: TmJson | undefined;
  // The last spelling wins, as a later key replaces an earlier one.
  for (const [candidate, value] of Object.entries(values)) {
    if (candidate.toLowerCase() === lower) {
      found = value;
    }
  }
  return found;
}

/**
 * Whether a date's text names a real day.
 *
 * @param text - The text, `yyyy-MM-dd`.
 * @returns Whether it does.
 */
function realDay(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match === null) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * A value's URL text under its parameter's type, as the typed codec reads it.
 *
 * @param parameter - The parameter.
 * @param text - The text, not empty.
 * @returns The value; `undefined` when the text does not convert.
 */
function typed(parameter: TmReportParameter, text: string): TmJson | undefined {
  switch (parameter.type) {
    case 'Numeric': {
      // An integer parameter (a coded int or long member) takes no fraction.
      if (!NUMBER.test(text) || (parameter.integer === true && text.includes('.'))) {
        return undefined;
      }
      // The digits that count: no sign, no leading zeros, no trailing zeros after the point.
      const digits = (text.includes('.') ? text.replace(/\.?0+$/, '') : text).replace(/^-/, '').replace('.', '').replace(/^0+/, '');
      return digits.length <= NUMBER_DIGITS ? Number(text) : TmDecimals.parse(text);
    }
    case 'Bool':
      return text === 'true' ? true : text === 'false' ? false : undefined;
    case 'Date':
      return realDay(text) ? text : undefined;
    case 'DateTime':
    case 'DateTimeOffset': {
      const match = DATE_TIME.exec(text);
      // A DateTime is a wall time with no offset; a DateTimeOffset needs its offset.
      return match !== null && realDay(match[1]!) && (match[3] === undefined) === (parameter.type === 'DateTime') ? text : undefined;
    }
    case 'Guid':
      return GUID.test(text) ? text.toLowerCase() : undefined;
    default:
      // A String, and a parameter whose type the server infers, take the text itself.
      return text;
  }
}

/**
 * Reads a report's arguments from a URL's query, with the keys it dropped.
 * Internal: the report host reads through it to record each drop.
 *
 * @param params - The URL's query.
 * @param parameters - The parameters, for the typed codec; absent, each value is its text.
 * @returns The arguments and the dropped keys.
 */
export function ɵtmReportArgsRead(params: URLSearchParams, parameters?: readonly TmReportParameter[]): ɵTmReportArgsRead {
  let args: Record<string, TmJson> | null = null;
  const dropped: { readonly key: string; readonly reason: ɵTmReportArgDropReason }[] = [];
  for (const [name, text] of params) {
    if (!name.startsWith(PREFIX)) {
      continue;
    }
    args ??= {};
    const key = name.slice(PREFIX.length);

    // --- Raw text: each value as its text, `p.Key=` as null ---
    if (parameters === undefined) {
      if (KEY.test(key)) {
        args[key] = text === '' ? null : text;
      } else {
        dropped.push({ key, reason: 'unknown' });
      }
      continue;
    }

    // --- Typed: the declared spelling, the value under its type ---
    const parameter = ɵtmReportParameterOf(parameters, key);
    if (parameter === undefined) {
      dropped.push({ key, reason: 'unknown' });
      continue;
    }
    const value = text === '' ? null : typed(parameter, text);
    if (value === undefined) {
      dropped.push({ key, reason: 'invalid' });
    } else {
      args[parameter.key] = value;
    }
  }
  return { args, dropped };
}

/**
 * Reads a report's arguments from a URL's `p.*` query parameters: `p.Key=`
 * is `null`, an omission. With the parameters, a key matches ignoring case
 * and takes the declared spelling, a value reads under its type, and a key
 * no parameter has or text its type refuses drops out. Without them, each
 * value is its text, for the server to convert.
 *
 * @param params - The URL's query.
 * @param parameters - The parameters; absent, each value is its text.
 * @returns The arguments; `null` when the URL has no `p.*` key.
 *
 * @example
 * ```ts
 * const args = tmReportArgsFromUrl(new URLSearchParams('p.Year=2026&p.Posted=true'), parameters);
 * // { Year: 2026, Posted: true }
 * ```
 */
export function tmReportArgsFromUrl(params: URLSearchParams, parameters?: readonly TmReportParameter[]): TmReportArgs | null {
  return ɵtmReportArgsRead(params, parameters).args;
}

/**
 * A value's URL text: its platform scalar text; under its type, a number's
 * and a time's trailing fractional zeros dropped and a `Guid` in lower case.
 * Internal: the host compares arguments by it.
 *
 * @param value - The value, not `null`.
 * @param type - The parameter's type; absent, a text is written as it is.
 * @returns The text.
 */
export function ɵtmReportArgText(value: TmJson, type?: TmReportParameterType): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? TmDecimals.fromNumber(value) : String(value);
  }
  if (typeof value !== 'string') {
    return typeof value === 'boolean' ? String(value) : JSON.stringify(value);
  }
  switch (type) {
    case 'Numeric':
      return NUMBER.test(value) && value.includes('.') ? value.replace(/\.?0+$/, '') : value;
    case 'DateTime':
    case 'DateTimeOffset':
      // The seconds' fraction loses its trailing zeros, and the point with them.
      return value.replace(/(:\d{2})\.(\d*?)0+(?=$|Z|[+-])/, (_, seconds: string, digits: string) => (digits === '' ? seconds : `${seconds}.${digits}`));
    case 'Guid':
      return value.toLowerCase();
    default:
      return value;
  }
}

/**
 * A report's arguments as `p.*` query parameters, in the declaration's
 * spelling and order: a supplied value as its text, and an explicit `null`
 * of a parameter with a default as `p.Key=`. A parameter left at its default
 * writes nothing, so a shared link evaluates the default again. A key no
 * parameter has is left out; with no parameters known, each argument is
 * written as it is spelled.
 *
 * @param args - The arguments.
 * @param parameters - The parameters.
 * @returns The query parameters' names and texts, not yet encoded.
 *
 * @example
 * ```ts
 * const query = new URLSearchParams(tmReportArgsToUrl({ year: 2026 }, parameters).map(([name, text]) => [name, text]));
 * // p.Year=2026
 * ```
 */
export function tmReportArgsToUrl(args: TmReportArgs, parameters: readonly TmReportParameter[]): readonly (readonly [string, string])[] {
  const entries = Object.entries(args);
  if (parameters.length === 0) {
    return entries.map(([key, value]) => [`${PREFIX}${key}`, value === null ? '' : ɵtmReportArgText(value)] as const);
  }
  const written: (readonly [string, string])[] = [];
  for (const parameter of parameters) {
    const value = ɵtmReportValueOf(args, parameter.key);
    if (value === undefined) {
      continue;
    }
    // An omission matters only against a default; else omitting is the same as writing nothing.
    if (value === null) {
      if (ɵtmReportDefaulted(parameter)) {
        written.push([`${PREFIX}${parameter.key}`, '']);
      }
    } else {
      written.push([`${PREFIX}${parameter.key}`, ɵtmReportArgText(value, parameter.type)]);
    }
  }
  return written;
}

/**
 * A run's echoed arguments as the arguments that ask for the same run: a
 * supplied value as it is, an omission as `null`, and a default left out.
 * Internal: the page writes its URL from the echo.
 *
 * @param echo - The result's arguments.
 * @returns The arguments.
 */
export function ɵtmReportEchoArgs(echo: readonly TmReportArgumentValue[]): TmReportArgs {
  const args: Record<string, TmJson> = {};
  for (const argument of echo) {
    if (argument.source === 'Supplied' && argument.value !== undefined) {
      args[argument.key] = argument.value;
    } else if (argument.source === 'Omitted') {
      args[argument.key] = null;
    }
  }
  return args;
}

/**
 * Whether two sets of arguments ask for the same run: the same keys,
 * ignoring case, each with the same text, so a value read from a URL as its
 * text matches the typed value a field committed.
 *
 * @param a - One set.
 * @param b - The other.
 * @returns Whether they match.
 */
export function ɵtmReportSameArgs(a: TmReportArgs, b: TmReportArgs): boolean {
  const canonical = (args: TmReportArgs): string =>
    JSON.stringify(
      Object.entries(args)
        .map(([key, value]) => [key.toLowerCase(), value === null ? null : ɵtmReportArgText(value)])
        .sort(([x], [y]) => (x! < y! ? -1 : x! > y! ? 1 : 0)),
    );
  return canonical(a) === canonical(b);
}
