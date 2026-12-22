// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmJson, TmSettingKeyMetadata } from '@tellma/core';

import { tmSettingEquals } from './tm-settings-keys';

// The settings page's working copy and what changed in it (spec 0032
// §7.6): the typed members by value and the entries by canonical JSON, a
// secret only when the user replaced or cleared it. The step-up notice
// reads the changes as the user edits; the patch and the client checks are
// in the save's own chunk. The server's validation paths map back onto the
// working copy: an entry's dotted key stays whole.

/** The typed row's members a save may set, as the working copy names them, in the patch's order. */
export const TM_SETTINGS_TYPED_MEMBERS = [
  'name1',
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
export const TM_SETTINGS_ENTRY_PREFIX = 'entries.';

/**
 * The settings page's working copy: the tenant's typed row, every value of
 * the categories the user may read, by key, and each stored row's stamp
 * as the edit began, which the working copy carries so a resumed draft
 * saves against the stamps it was read with.
 */
export interface TmSettingsModel {
  /** The tenant's name in its primary language. */
  readonly name1?: string | null;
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
export function tmSettingsTypedValue(model: TmSettingsModel, member: TmSettingsTypedMember): TmJson {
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
  const typed = TM_SETTINGS_TYPED_MEMBERS.filter((member) => !Object.is(tmSettingsTypedValue(model, member), tmSettingsTypedValue(base, member)));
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
 * Maps a `settings/save` validation path onto the working copy: an entry's
 * dotted key stays whole, and a typed member, in either casing, is its
 * camelCase member. Any other path, such as a stamp's or the field list's,
 * names no member.
 *
 * @param path - The path, such as `entries.acme.invoicing.prefix` or `PrimaryLanguage`.
 * @returns The segments, such as `['entries', 'acme.invoicing.prefix']`, or `null`.
 */
export function tmSettingsErrorSegments(path: string): readonly (string | number)[] | null {
  if (path.startsWith(TM_SETTINGS_ENTRY_PREFIX)) {
    const key = path.slice(TM_SETTINGS_ENTRY_PREFIX.length);
    return key === '' ? null : ['entries', key];
  }
  const member = path.charAt(0).toLowerCase() + path.slice(1);
  return (TM_SETTINGS_TYPED_MEMBERS as readonly string[]).includes(member) ? [member] : null;
}
