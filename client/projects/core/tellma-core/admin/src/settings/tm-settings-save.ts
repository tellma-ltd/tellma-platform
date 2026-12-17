// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmApiError, type TmApi, type TmCacheRefresher, type TmJson, type TmSettingKeyMetadata, type TmTelemetry, type TmTenantSettingsForClient } from '@tellma/core';
import type { TmDetailsChange, TmDetailsRecord, TmValidationProblem } from '@tellma/core/details';

import {
  TM_SETTINGS_ENTRY_PREFIX,
  tmSettingsChanges,
  type TmSettingsModel,
  type TmSettingsPatch,
  tmSettingsTypedValue,
} from './tm-settings-diff';
import { TM_SETTINGS_GENERAL } from './tm-settings-access';
import { tmSettingEquals, tmSettingInvalid } from './tm-settings-keys';
import { type TmSettingsDetailsWire, ɵtmSettingsRecord } from './tm-settings-source';

// The settings page's save (spec 0032 §7.6, §7.7), in a chunk of its own
// that loads at the first Save: the working copy against its base as one
// field-mask patch, with the typed row's stamp only when a typed member
// changed and each listed entry's own stamp, so two administrators editing
// different keys never conflict. A value equal to the key's default is
// sent as `null`, which deletes the stored row, so a later change of the
// default reaches the tenant. The client checks refuse an empty value of a
// key that takes one and a text editor's invalid marker. The write adopts
// the save's client view under its tag, so this tab shows it at once and
// its response header syncs nothing, and reports the save to telemetry
// (spec 0032 §14) with closed properties alone: how many categories it
// touched, whether it changed the typed row or a content language, and how
// it ended.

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
    body[member] = tmSettingsTypedValue(model, member);
  }

  // --- The entries, each with its value, null at the default, and its stamp ---
  const entries: Record<string, TmJson> = {};
  const stamps: Record<string, TmJson> = {};
  for (const name of changes.entries) {
    const key = keys.get(name)!;
    const value = model.entries[name] ?? null;
    fields.push(`${TM_SETTINGS_ENTRY_PREFIX}${name}`);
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
      problems.push({ path: `${TM_SETTINGS_ENTRY_PREFIX}${name}`, code: 'Settings.EntryTypeMismatch' });
    } else if ((value === null || value === undefined) && !key.isNullable) {
      problems.push({ path: `${TM_SETTINGS_ENTRY_PREFIX}${name}`, code: 'Required' });
    }
  }
  return problems;
}

/** `settings/save`'s answer: the editor's view again, the client view, and the tag it is stored under. */
interface TmSettingsSaveWire {
  /** The editor's view after the save. */
  readonly details: TmSettingsDetailsWire;
  /** The tenant's settings as every client reads them. */
  readonly client: TmTenantSettingsForClient;
  /** The settings tag the save moved to, which the response header also carries. */
  readonly settingsTag: string;
}

/** What the source hands its write: the services, the tenant, the keys, and the tags its saves adopted. */
export interface TmSettingsWriteContext {
  /** The HTTP layer. */
  readonly api: TmApi;
  /** The telemetry the save reports its outcome to. */
  readonly telemetry: TmTelemetry;
  /** The tenant's cache refresher, which adopts the save's client view. */
  readonly refresher: TmCacheRefresher;
  /** The routed tenant; `null` outside one. */
  readonly tenantId: number | null;
  /** The keys the user may read, by name. */
  readonly keys: ReadonlyMap<string, TmSettingKeyMetadata>;
  /** The tags this page's saves adopted, which the source's `changes` passes over. */
  readonly adopted: Set<string>;
}

/**
 * The closed properties a settings save reports: the categories the patch
 * touches as a band (the typed row counting as General's), whether it
 * changes a typed member, and whether it changes a content language.
 *
 * @param patch - The patch the save sends.
 * @param keys - The keys, by name.
 * @returns The properties, without the outcome.
 */
export function tmSettingsSaveFacts(
  patch: TmSettingsPatch,
  keys: ReadonlyMap<string, TmSettingKeyMetadata>,
): { readonly categories: '1' | '2-3' | '4+'; readonly typed: boolean; readonly languages: boolean } {
  const categories = new Set<string>();
  let typed = false;
  let languages = false;
  for (const field of patch.fields) {
    if (field.startsWith(TM_SETTINGS_ENTRY_PREFIX)) {
      categories.add(keys.get(field.slice(TM_SETTINGS_ENTRY_PREFIX.length))?.category ?? '');
    } else {
      typed = true;
      // The typed row's content languages are its only members named so: Primary, Secondary and TertiaryLanguage.
      languages ||= field.endsWith('Language');
      categories.add(TM_SETTINGS_GENERAL);
    }
  }
  return { categories: categories.size >= 4 ? '4+' : categories.size >= 2 ? '2-3' : '1', typed, languages };
}

/**
 * Writes the working copy's changes to `settings/save` as one patch, and
 * adopts the save's client view under its tag. Internal: the settings
 * source loads it at the first Save.
 *
 * @param context - The services, the tenant, the keys and the adopted tags.
 * @param change - The working copy, its base and the concurrency choice.
 * @returns The record the save answers with.
 */
export async function ɵtmSettingsWrite(context: TmSettingsWriteContext, change: TmDetailsChange<TmSettingsModel>): Promise<TmDetailsRecord<TmSettingsModel>> {
  const { api, telemetry, refresher, tenantId, keys, adopted } = context;
  const body = tmSettingsPatch({ model: change.model, base: change.base ?? change.model, keys, concurrency: change.concurrency });
  const facts = tmSettingsSaveFacts(body, keys);
  // A sync the save's own hub event starts waits for its result.
  const end = tenantId === null ? () => undefined : refresher.ɵwriting(tenantId);
  try {
    let result: TmSettingsSaveWire;
    // How the write ended, which telemetry reports once it has.
    let outcome = 'ok';
    try {
      result = await api.write<TmSettingsSaveWire>('settings/save', body);
    } catch (error) {
      const kind = error instanceof TmApiError ? error.kind : null;
      outcome = kind === 'validation' ? 'invalid' : kind === 'conflict' ? kind : 'error';
      throw error;
    } finally {
      telemetry.event('tm.admin.settings.saved', { ...facts, outcome });
    }
    if (tenantId !== null) {
      // Spec 0032 §7.7: this tab shows the save's client view at once, under the tag the response header carries.
      adopted.add(result.settingsTag);
      refresher.adopt(tenantId, { settings: { data: result.client, tag: result.settingsTag } });
    }
    return ɵtmSettingsRecord(result.details);
  } finally {
    end();
  }
}
