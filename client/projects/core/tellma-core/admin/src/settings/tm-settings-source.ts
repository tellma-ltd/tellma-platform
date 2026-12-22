// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, linkedSignal, type Signal, signal, untracked, type WritableSignal } from '@angular/core';
import { readonly, type SchemaPath, type SchemaPathTree } from '@angular/forms/signals';
import {
  TmApi,
  TmCacheRefresher,
  TmClientStore,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  type TmSecurableRef,
  type TmSettingKeyMetadata,
  TmTelemetry,
  type TmTenantSettingsForClient,
  TmUrls,
} from '@tellma/core';
import type { TmDetailsRecord, TmDetailsResumed, TmDetailsSource, ɵTmDetailsRecordState } from '@tellma/core/details';
import { TmDrafts } from '@tellma/core/drafts';
import { ɵtmLoad } from '@tellma/core/entity';

import { TM_SETTINGS_GENERAL, TM_SETTINGS_GENERAL_RESOURCE, tmSettingsAccess } from './tm-settings-access';
import { TM_SETTINGS_TYPED_MEMBERS, tmSettingsChanges, tmSettingsErrorSegments, type TmSettingsModel, tmSettingsTypedValue } from './tm-settings-diff';
import { tmSettingCategoryLabel } from './tm-settings-keys';

// The settings page's source (spec 0032 §7.2): it reads `settings/details`
// as one record, the typed row with every readable value under `entries`
// and each stored row's stamp under `entryStamps`, and writes §7.6's patch
// to `settings/save` through the save's chunk, which loads at the first
// Save. The save's client view is adopted under its own tag
// (§7.7), so this tab shows it at once and its response header syncs
// nothing; `changes` follows the stored settings document, except the copies
// this page's saves adopted, so a view-mode page re-reads when another tab
// or browser saves. Members the user may not save are read-only in edit
// mode, and the typed row's members need the General category's Save.

/** `settings/details`' answer: the typed row, the values, the stored keys, their stamps and the related rows. */
export interface TmSettingsDetailsWire {
  /** The typed row, when the user may read the General category. */
  readonly general: TmJsonObject | null;
  /** Every non-secret value of the readable categories, by key. */
  readonly values: Readonly<Record<string, TmJson>>;
  /** The keys a row is stored for, secrets included. */
  readonly setKeys: readonly string[];
  /** Each stored row's stamp, by key. */
  readonly entryStamps: Readonly<Record<string, string>>;
  /** The rows the reference keys point at, by entity name. */
  readonly related: Readonly<Record<string, readonly TmJsonObject[]>>;
}

/** The save's chunk loader, which a test may replace to fail or hold the load. Internal. */
export const ɵtmSettingsSaveLoader: {
  /** Loads the save's chunk: the patch, the client checks and the write. */
  load: () => Promise<typeof import('./tm-settings-save')>;
} = { load: () => import('./tm-settings-save') };

/**
 * Loads the save's chunk, a failed load as the offline error a write presents.
 *
 * @returns The chunk.
 */
function loadSave(): Promise<typeof import('./tm-settings-save')> {
  return ɵtmLoad(() => ɵtmSettingsSaveLoader.load());
}

/** A settings source's record, whose working copy and base the step-up notice compares. */
const RECORDS = new WeakMap<TmDetailsSource<TmSettingsModel>, WritableSignal<ɵTmDetailsRecordState<TmSettingsModel> | null>>();

/**
 * Hands a settings source the record its page shows, so its step-up notice
 * follows the working copy. Internal: the settings layout calls it.
 *
 * @param source - The source.
 * @param record - The record, or `null` once the layout leaves.
 */
export function ɵtmAttachSettingsRecord(source: TmDetailsSource<TmSettingsModel>, record: ɵTmDetailsRecordState<TmSettingsModel> | null): void {
  RECORDS.get(source)?.set(record);
}

/**
 * The settings record of an editor view: the typed row and the values in
 * one working copy, with the stored rows' stamps; the stored keys and the
 * stamps again as extras. Internal: the source and the testing fakes map
 * the view with it.
 *
 * @param details - The editor's view.
 * @returns The record.
 */
export function ɵtmSettingsRecord(details: TmSettingsDetailsWire): TmDetailsRecord<TmSettingsModel> {
  return {
    entity: { ...(details.general ?? {}), entries: details.values ?? {}, entryStamps: details.entryStamps ?? {} },
    related: details.related ?? {},
    extras: { setKeys: [...(details.setKeys ?? [])], entryStamps: { ...(details.entryStamps ?? {}) } },
  };
}

/**
 * What an edit's draft keeps of the working copy: only the typed members
 * and the entries that differ from the base, each entry with its stamp and
 * the typed row's stamp with any typed member, so a resume leaves every
 * other member and key as the fresh read has it. A secret's entry is never
 * kept, whether or not its field is on screen. The source hands it to the
 * draft.
 *
 * @param model - The working copy.
 * @param base - The copy the edit started from.
 * @param keys - The keys, by name.
 * @returns What the draft keeps.
 */
function settingsDraftOf(model: TmSettingsModel, base: TmSettingsModel, keys: ReadonlyMap<string, TmSettingKeyMetadata>): TmSettingsModel {
  const typed = TM_SETTINGS_TYPED_MEMBERS.filter((member) => !Object.is(tmSettingsTypedValue(model, member), tmSettingsTypedValue(base, member)));
  const entries: Record<string, TmJson> = {};
  const entryStamps: Record<string, string> = {};
  for (const [name, value] of Object.entries(model.entries ?? {})) {
    if (keys.get(name)?.visibility === 'Secret' || JSON.stringify(value) === JSON.stringify(base.entries?.[name])) {
      continue;
    }
    entries[name] = value;
    // A key with no stamp had no stored row when the edit began.
    const stamp = model.entryStamps?.[name];
    if (stamp !== undefined) {
      entryStamps[name] = stamp;
    }
  }
  return {
    ...Object.fromEntries(typed.map((member) => [member, tmSettingsTypedValue(model, member)])),
    ...(typed.length > 0 && { modifiedAt: model.modifiedAt ?? null }),
    entries,
    entryStamps,
  };
}

/**
 * Whether an edit changed a secret's entry, which its draft never keeps:
 * a replacement or a clear, whether or not its field is on screen.
 *
 * @param model - The working copy.
 * @param base - The copy the edit started from.
 * @param keys - The keys, by name.
 * @returns Whether a secret changed.
 */
function settingsWithheld(model: TmSettingsModel, base: TmSettingsModel, keys: ReadonlyMap<string, TmSettingKeyMetadata>): boolean {
  return Object.entries(model.entries ?? {}).some(
    ([name, value]) => keys.get(name)?.visibility === 'Secret' && JSON.stringify(value) !== JSON.stringify(base.entries?.[name]),
  );
}

/**
 * Lays an edit's draft over the fresh read: each typed member and key the
 * draft changed keeps its value, and the working copy keeps the stamp it
 * had when the edit began, so its save meets a colleague's change to it;
 * every other member, key and stamp is the fresh read's. The server moved
 * under the draft when a kept stamp differs from the fresh one. The source
 * hands it to the draft.
 *
 * @param draft - The members the draft kept.
 * @param fresh - The fresh read.
 * @returns The working copy, and whether the server moved one of the draft's members or keys.
 */
function settingsResume(draft: TmSettingsModel, fresh: TmSettingsModel): TmDetailsResumed<TmSettingsModel> {
  const edited = draft.entries ?? {};
  // The fresh stamps of the keys the draft left alone, then the draft's own for the keys it changed.
  const stamps = Object.entries(fresh.entryStamps ?? {}).filter(([name]) => !Object.hasOwn(edited, name));
  let changed = false;
  for (const name of Object.keys(edited)) {
    const kept = draft.entryStamps?.[name];
    changed ||= (fresh.entryStamps?.[name] ?? null) !== (kept ?? null);
    if (kept !== undefined) {
      stamps.push([name, kept]);
    }
  }
  // The typed members the draft changed, with the typed row's stamp as the edit read it.
  const typed = TM_SETTINGS_TYPED_MEMBERS.filter((member) => Object.hasOwn(draft, member));
  const stamp = typed.length > 0 ? { modifiedAt: draft.modifiedAt ?? null } : {};
  changed ||= typed.length > 0 && (fresh.modifiedAt ?? null) !== (draft.modifiedAt ?? null);
  return {
    model: {
      ...fresh,
      ...Object.fromEntries(typed.map((member) => [member, tmSettingsTypedValue(draft, member)])),
      ...stamp,
      entries: { ...fresh.entries, ...edited },
      entryStamps: Object.fromEntries(stamps),
    },
    changed,
  };
}

/**
 * The settings page's details source: it reads `settings/details` and
 * writes the working copy's changes to `settings/save` as one patch with a
 * stamp per entry, adopting the save's client view under its tag. Edit
 * follows any readable category's Save on a tenant that admits writes; the
 * members of a category the user may not save stay read-only. Call it in
 * an injection context.
 *
 * @param category - The shown category, `undefined` before one is chosen.
 * @returns The source.
 *
 * @example
 * ```ts
 * readonly category = input<string>();
 * protected readonly source = tmSettingsSource(this.category);
 * ```
 */
export function tmSettingsSource(category: Signal<string | undefined>): TmDetailsSource<TmSettingsModel> {
  const api = inject(TmApi);
  const drafts = inject(TmDrafts);
  const urls = inject(TmUrls);
  const refresher = inject(TmCacheRefresher);
  const store = inject(TmClientStore);
  const telemetry = inject(TmTelemetry);
  const l10n = inject(TmLocalization);
  const access = tmSettingsAccess();
  const record = signal<ɵTmDetailsRecordState<TmSettingsModel> | null>(null);
  const generalSavable = access.savable(TM_SETTINGS_GENERAL);
  const shown = computed(() => category() ?? access.readable()[0]?.name ?? TM_SETTINGS_GENERAL);

  // --- The header names the shown category; one the user may not read leaves the page's own title ---
  const label = computed(() => {
    const current = access.readable().find((candidate) => candidate.name === shown());
    return current === undefined ? null : tmSettingCategoryLabel(l10n, current);
  });
  const pageName = l10n.ɵtext('tm.admin.settings.title');

  // --- The tags this page's saves adopted, which `changes` passes over ---
  const adopted = new Set<string>();
  const stored = computed(() => {
    const partition = refresher.ɵpartition();
    return partition === null ? null : (store.doc<TmTenantSettingsForClient>(partition, 'settings')()?.tag ?? null);
  });
  const changes = linkedSignal<string | null, string | null>({
    source: stored,
    computation: (tag, previous) => (tag !== null && adopted.has(tag) && previous !== undefined ? previous.value : tag),
  });

  // --- Whether the working copy changes the typed row or a General entry: a save then needs a recent sign-in ---
  const saveSecurable = computed<TmSecurableRef | null>(() => {
    const current = record();
    const base = current?.base();
    if (current === null || base === null || base === undefined) {
      return null;
    }
    const keys = access.readableKeys();
    const changed = tmSettingsChanges(current.model(), base, keys);
    const general = changed.typed.length > 0 || changed.entries.some((name) => keys.get(name)?.category === TM_SETTINGS_GENERAL);
    return general ? [TM_SETTINGS_GENERAL_RESOURCE, 'Save'] : null;
  });

  const source: TmDetailsSource<TmSettingsModel> = {
    kind: 'settings',
    entity: 'core.Settings',
    id: signal(1).asReadonly(),
    title: computed(() => label() ?? pageName()),
    pageTitle: computed(() => (label() === null ? pageName() : `${label()} · ${pageName()}`)),
    // The routed tenant's draft of its settings; none outside a tenant.
    draftKey: computed(() => {
      const tenantId = urls.tenantId();
      return tenantId === null ? null : drafts.key(tenantId, 'core.Settings', 1);
    }),
    read: (abort) => api.read<TmSettingsDetailsWire>('settings/details', {}, { signal: abort }).then(ɵtmSettingsRecord),
    // The patch, the client checks and the adoption load at the first Save.
    write: async (change) =>
      (await loadSave()).ɵtmSettingsWrite(
        { api, telemetry, refresher, tenantId: untracked(urls.tenantId), keys: untracked(access.readableKeys), adopted },
        change,
      ),
    writeRoute: 'settings/save',
    can: {
      edit: computed(() => access.readable().some((candidate) => access.savable(candidate.name)())),
      create: signal(false).asReadonly(),
      delete: signal(false).asReadonly(),
      activate: signal(false).asReadonly(),
    },
    // A chunk that cannot load checks nothing here: the write then fails to load it too, and the save presents it as offline.
    validate: (model) =>
      loadSave().then(
        (chunk) => chunk.tmSettingsProblems(model, untracked(access.readableKeys)),
        () => [],
      ),
    saveSecurable,
    editSecurable: [TM_SETTINGS_GENERAL_RESOURCE, 'Save'],
    category: shown,
    errorSegments: tmSettingsErrorSegments,
    looseMembers: ['entries', 'entryStamps'],
    schema: (path: SchemaPathTree<TmSettingsModel>) => {
      const paths = path as unknown as Readonly<Record<string, SchemaPath<unknown>>>;
      // --- The typed row's members take input only with the General category's Save ---
      for (const member of TM_SETTINGS_TYPED_MEMBERS) {
        readonly(paths[member]!, () => !generalSavable());
      }
      // --- Each key takes input only with its own category's Save ---
      const entries = paths['entries'] as unknown as Readonly<Record<string, SchemaPath<unknown>>>;
      for (const key of untracked(access.keys).values()) {
        readonly(entries[key.name]!, () => !access.savable(key.category)());
      }
    },
    changes,
    draftOf: (model, base) => settingsDraftOf(model, base, untracked(access.keys)),
    withheld: (model, base) => settingsWithheld(model, base, untracked(access.keys)),
    resume: settingsResume,
  };
  RECORDS.set(source, record);
  return source;
}
