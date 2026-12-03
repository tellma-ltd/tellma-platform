// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmSettingKeyMetadata } from '@tellma/core';
import type { TmValidationProblem } from '@tellma/core/details';

import { tmSettingEquals, tmSettingInvalid } from './tm-settings-keys';

// The settings page's save (spec 0032 §7.6): the working copy against its
// base as one field-mask patch, with the typed row's stamp only when a
// typed member changed and each listed entry's own stamp, so two
// administrators editing different keys never conflict. A value equal to
// the key's default is sent as `null`, which deletes the stored row, so a
// later change of the default reaches the tenant. A secret is listed only
// when the user replaced or cleared it. The client checks refuse an empty
// value of a key that takes one and a text editor's invalid marker. The
// server's validation paths map back onto the working copy: an entry's
// dotted key stays whole.

/** The typed row's members a save may set, as the working copy names them, in the patch's order. */
export const TM_SETTINGS_TYPED_MEMBERS = [
  'name',
  'name2',
  'name3',
  'primaryLanguage',
  'secondaryLanguage',
  'tertiaryLanguage',
  'primaryCalendar',
  'secondaryCalendar',
  'timeZone',
  'region',
  'digits',
] as const;

/** One typed member a save may set. */
export type TmSettingsTypedMember = (typeof TM_SETTINGS_TYPED_MEMBERS)[number];

/** The prefix of an entry's field: `entries.` and the key. */
const ENTRY_PREFIX = 'entries.';

/**
 * The settings page's working copy: the tenant's typed row, every value of
 * the categories the user may read, by key, and each stored row's stamp
 * as the edit began, which the working copy carries so a resumed draft
 * saves against the stamps it was read with.
 */
export interface TmSettingsModel {
  /** The tenant's name in its primary language. */
  readonly name?: string | null;
  /** The tenant's name in its secondary language. */
  readonly name2?: string | null;
  /** The tenant's name in its tertiary language. */
  readonly name3?: string | null;
  /** The primary content language. */
  readonly primaryLanguage?: string | null;
  /** The secondary content language. */
  readonly secondaryLanguage?: string | null;
  /** The tertiary content language. */
  readonly tertiaryLanguage?: string | null;
  /** The primary calendar's code. */
  readonly primaryCalendar?: string | null;
  /** The secondary calendar's code. */
  readonly secondaryCalendar?: string | null;
  /** The tenant's zone, an IANA id. */
  readonly timeZone?: string | null;
  /** The tenant's default region. */
  readonly region?: string | null;
  /** The tenant's default digits. */
  readonly digits?: string | null;
  /** The typed row's stamp, which a save of a typed member expects back. */
  readonly modifiedAt?: string | null;
  /**
   * The values, by key. A secret's entry is absent while untouched, a
   * string once replaced and `null` once cleared.
   */
  readonly entries: Readonly<Record<string, TmJson>>;
  /** Each stored row's stamp, by key, as read: what a save of that entry expects back. */
  readonly entryStamps: Readonly<Record<string, string>>;
  /** Any other member the server sends, such as the audit columns. */
  readonly [member: string]: TmJson | undefined;
}

/** What `settings/save` takes: the members it sets, their values, and the stamps it checks. */
export interface TmSettingsPatch {
  /** The members set: typed members by name, such as `Name2`, and entries as `entries.` and the key. */
  readonly fields: readonly string[];
  /** The typed members' values and the entries, by the patch's member names. */
  readonly [member: string]: TmJson | undefined;
}

/** What a save compares: the working copy, its base, the keys, and the concurrency choice. */
export interface TmSettingsDiffInput {
  /** The working copy. */
  readonly model: TmSettingsModel;
  /** The server copy the edit began from. */
  readonly base: TmSettingsModel;
  /** The keys, by name. */
  readonly keys: ReadonlyMap<string, TmSettingKeyMetadata>;
  /** `Check`, or `Override` once the user chose to overwrite another's change. */
  readonly concurrency: 'Check' | 'Override';
}

/** What changed between a base and its working copy. */
export interface TmSettingsChanges {
  /** The typed members that changed, as the working copy names them. */
  readonly typed: readonly TmSettingsTypedMember[];
  /** The keys whose entries changed, secrets the user replaced or cleared included. */
  readonly entries: readonly string[];
}

/**
 * A typed member's value, with a missing member as `null`.
 *
 * @param model - The copy.
 * @param member - The member.
 * @returns The value.
 */
function typedValue(model: TmSettingsModel, member: TmSettingsTypedMember): TmJson {
  return model[member] ?? null;
}

/**
 * What changed between a base and its working copy: the typed members by
 * value, the entries by canonical JSON (a decimal by number), and a
 * secret once its entry holds a replacement or `null`. An empty
 * replacement is no change.
 *
 * @param model - The working copy.
 * @param base - The base.
 * @param keys - The keys, by name.
 * @returns The changes, typed members in the patch's order and entries in the keys' order.
 */
export function tmSettingsChanges(model: TmSettingsModel, base: TmSettingsModel, keys: ReadonlyMap<string, TmSettingKeyMetadata>): TmSettingsChanges {
  const typed = TM_SETTINGS_TYPED_MEMBERS.filter((member) => !Object.is(typedValue(model, member), typedValue(base, member)));
  const entries: string[] = [];
  const now = model.entries ?? {};
  const before = base.entries ?? {};
  for (const [name, key] of keys) {
    if (key.visibility === 'Secret') {
      // A secret's entry is absent until the user replaces or clears it.
      if (name in now && now[name] !== '') {
        entries.push(name);
      }
    } else if (name in now && !tmSettingEquals(key, now[name], before[name])) {
      entries.push(name);
    }
  }
  return { typed, entries };
}

/**
 * Turns a working copy into the `settings/save` patch: each changed typed
 * member under its name with its value; each changed entry listed as
 * `entries.<key>` with its value, or `null` when the value is the key's
 * default; the typed row's stamp only with a typed member; and each listed
 * entry's stamp as the edit read it (the working copy's, which a resumed
 * draft keeps, else the base's), or `null` for a key with no stored row.
 *
 * @param input - The working copy, its base, the keys and the concurrency choice.
 * @returns The patch.
 *
 * @example
 * ```ts
 * const body = tmSettingsPatch({ model, base, keys, concurrency: 'Check' });
 * // { fields: ['entries.acme.invoicing.prefix'], entries: { 'acme.invoicing.prefix': 'SI-' }, expectedEntryStamps: { … }, concurrency: 'Check' }
 * ```
 */
export function tmSettingsPatch(input: TmSettingsDiffInput): TmSettingsPatch {
  const { model, base, keys, concurrency } = input;
  const changes = tmSettingsChanges(model, base, keys);
  const fields: string[] = [];
  const body: Record<string, TmJson> = {};

  // --- The typed members, PascalCase in the field list, camelCase in the body ---
  for (const member of changes.typed) {
    fields.push(member.charAt(0).toUpperCase() + member.slice(1));
    body[member] = typedValue(model, member);
  }

  // --- The entries, each with its value, null at the default, and its stamp ---
  const entries: Record<string, TmJson> = {};
  const stamps: Record<string, TmJson> = {};
  for (const name of changes.entries) {
    const key = keys.get(name)!;
    const value = model.entries[name] ?? null;
    fields.push(`${ENTRY_PREFIX}${name}`);
    entries[name] = key.visibility !== 'Secret' && tmSettingEquals(key, value, key.defaultJson) ? null : value;
    // The working copy's stamps are the edit's own; a resumed draft's base is a fresh read, whose stamps would hide a colleague's save.
    stamps[name] = (model.entryStamps ?? base.entryStamps)?.[name] ?? null;
  }
  if (changes.entries.length > 0) {
    body['entries'] = entries;
    body['expectedEntryStamps'] = stamps;
  }

  // --- The typed row's stamp, only when a typed member is listed ---
  if (changes.typed.length > 0) {
    body['expectedModifiedAt'] = base.modifiedAt ?? null;
  }
  return { fields, ...body, concurrency };
}

/**
 * The client checks a save runs before it sends: an entry in the working copy that
 * holds a text editor's invalid marker (`Settings.EntryTypeMismatch`), and
 * one whose key takes a value but holds `null` (`Required`), each at
 * `entries.<key>`.
 *
 * @param model - The working copy.
 * @param keys - The keys, by name.
 * @returns The problems; empty when there are none.
 */
export function tmSettingsProblems(model: TmSettingsModel, keys: ReadonlyMap<string, TmSettingKeyMetadata>): readonly TmValidationProblem[] {
  const problems: TmValidationProblem[] = [];
  const entries = model.entries ?? {};
  for (const [name, key] of keys) {
    if (!(name in entries)) {
      continue;
    }
    const value = entries[name];
    if (tmSettingInvalid(value)) {
      problems.push({ path: `${ENTRY_PREFIX}${name}`, code: 'Settings.EntryTypeMismatch' });
    } else if ((value === null || value === undefined) && !key.isNullable) {
      problems.push({ path: `${ENTRY_PREFIX}${name}`, code: 'Required' });
    }
  }
  return problems;
}

/**
 * Maps a `settings/save` validation path onto the working copy: an entry's
 * dotted key stays whole, and a typed member, in either casing, is its
 * camelCase member. Any other path, such as a stamp's or the field list's,
 * names no member.
 *
 * @param path - The path, such as `entries.acme.invoicing.prefix` or `PrimaryLanguage`.
 * @returns The segments, such as `['entries', 'acme.invoicing.prefix']`, or `null`.
 */
export function tmSettingsErrorSegments(path: string): readonly (string | number)[] | null {
  if (path.startsWith(ENTRY_PREFIX)) {
    const key = path.slice(ENTRY_PREFIX.length);
    return key === '' ? null : ['entries', key];
  }
  const member = path.charAt(0).toLowerCase() + path.slice(1);
  return (TM_SETTINGS_TYPED_MEMBERS as readonly string[]).includes(member) ? [member] : null;
}
