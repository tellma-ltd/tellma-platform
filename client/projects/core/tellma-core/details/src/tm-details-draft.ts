// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, effect, type Injector, type Signal, signal, untracked } from '@angular/core';
import {
  TmApi,
  type TmBlobDescriptor,
  type TmDetailsDraft,
  TmEntities,
  type TmEntityDescriptor,
  type TmId,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  type TmPropertyDescriptor,
  type TmStringTree,
  TmTelemetry,
} from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';

import { tmDetailsCreateModel } from './tm-details-model';
import type { TmDetailsRecordState } from './tm-details-record';
import type { TmDetailsRecord } from './tm-details-source';

// A record's draft (spec 0031 §11.1, §11.2), in a chunk of its own that
// loads as a record enters edit or create mode, and on an open whose key
// holds a draft: the writer, which keeps the working copy in the tab's
// session storage while it is dirty, under the write contract's fingerprint;
// the restore, which resumes a draft over the fresh read (an edit) or the
// create defaults, reconciling it when the contract changed; and the notice
// that says what came back. The reconcile and the notice's choice are pure
// functions, so the unit tests read them without a page.

/** The draft's English strings, merged under `tm.detailsDraft` on first use; a language pack carries the same tree. */
export const TM_DETAILS_DRAFT_STRINGS_EN = {
  saving: 'Your last save may have finished. Check the record before saving again.',
  updated: '{displayName} was updated while you were editing. Your changes were restored; check them before saving.',
  dropped: "{count, plural, one {# change} other {# changes}} couldn't be carried over.",
  changed: 'This record changed since you started editing. Saving will ask how to resolve it.',
  restored: 'Your unsaved changes were restored.',
  withheld: "Secret values weren't kept. Enter them again before saving.",
} as const satisfies TmStringTree;

/** The ownerships the client writes, whose values a draft carries over; the server's come from the fresh read. */
const CLIENT_WRITTEN: ReadonlySet<string> = new Set(['editable', 'write-once']);

/** What the draft's writer and restore read from the details host and ask of it. Internal: the details host builds it. */
export interface TmDetailsDraftHost {
  /** The app's injector, which outlives the page. */
  readonly injector: Injector;
  /** The id of the record a create copies, which a create's draft keeps; `null` for none. */
  readonly clonedFrom: TmId | null;
  /** The record on screen. */
  current(): TmDetailsRecordState<unknown> | null;
  /** Shows the restored draft's notice in the status strip. */
  notice(text: Signal<string>): void;
}

/** A draft's working copy reconciled with the running build's descriptor. */
export interface TmDetailsReconciled {
  /** The working copy that carries over. */
  readonly model: TmJsonObject;
  /** How many of the draft's changes could not carry over: members and rows dropped. */
  readonly dropped: number;
}

/** One sentence of a restored draft's notice: its key under `tm.detailsDraft`, and its arguments. */
export interface TmDetailsDraftSentence {
  /** The key. */
  readonly key: keyof typeof TM_DETAILS_DRAFT_STRINGS_EN;
  /** The arguments beside the distribution's `displayName`. */
  readonly args?: Readonly<Record<string, number>>;
}

/**
 * The notice a restored draft shows, the first version that applies: a
 * write the reload cut short, then a reconcile over a changed contract
 * (with what did not carry over), then a record the server changed since
 * the draft's stamp, else the plain restore; then, after any of them, that
 * the secrets the edit changed must be entered again.
 *
 * @param facts - Whether a write was in flight, whether the draft was reconciled and how many changes it dropped, whether the server's stamp differs from the draft's, and whether the edit changed a secret the draft did not keep.
 * @returns The notice's sentences, in order.
 */
export function tmDetailsDraftNotice(facts: {
  readonly saving: boolean;
  readonly reconciled: boolean;
  readonly dropped: number;
  readonly changed: boolean;
  readonly withheld?: boolean;
}): readonly TmDetailsDraftSentence[] {
  const secrets: readonly TmDetailsDraftSentence[] = facts.withheld === true ? [{ key: 'withheld' }] : [];
  if (facts.saving) {
    return [{ key: 'saving' }, ...secrets];
  }
  if (facts.reconciled) {
    return facts.dropped > 0 ? [{ key: 'updated' }, { key: 'dropped', args: { count: facts.dropped } }, ...secrets] : [{ key: 'updated' }, ...secrets];
  }
  return [{ key: facts.changed ? 'changed' : 'restored' }, ...secrets];
}

/**
 * Walks a draft's working copy against the running build's descriptor: a
 * member the client writes carries over while its json name exists and its
 * value fits the member's kind, nullability and enum; child rows match by
 * id, recursively, a stored row the fresh read no longer holds dropping and
 * a new row carrying over; every member the draft lacks, and every member
 * the server writes, comes from the fill. A member, collection or row that
 * does not carry over counts as dropped, unless it held nothing the fill
 * lacks.
 *
 * @param draft - The draft's working copy.
 * @param fill - The fresh read (an edit) or the create defaults: what fills what the draft lacks.
 * @param descriptor - The entity's descriptor in the running build.
 * @param child - The descriptor of a child collection's entity, by name.
 * @param enumValues - A named enum's values, by its name; `undefined` for one the metadata lacks.
 * @returns The working copy that carries over, and how much did not.
 */
export function tmDetailsReconcile(
  draft: TmJsonObject,
  fill: TmJsonObject,
  descriptor: TmEntityDescriptor,
  child: (entity: string) => TmEntityDescriptor | undefined,
  enumValues: (name: string) => readonly string[] | undefined,
): TmDetailsReconciled {
  const model: Record<string, TmJson> = {};
  const known = new Set<string>();
  let dropped = 0;

  // --- The properties: the client's carry over while they fit; the server's, and what does not fit, come from the fill ---
  for (const property of descriptor.properties) {
    const { json } = property;
    known.add(json);
    const value = draft[json];
    const fresh = fill[json];
    if (CLIENT_WRITTEN.has(property.ownership) && value !== undefined && fits(value, property, enumValues)) {
      model[json] = value;
      continue;
    }
    if (fresh !== undefined) {
      model[json] = fresh;
    }
    // A value the fill holds too, or an empty one the fill leaves empty, lost nothing.
    if (CLIENT_WRITTEN.has(property.ownership) && value !== undefined && !(value === null && (fresh ?? null) === null) && !same(value, fresh)) {
      dropped++;
    }
  }

  // --- The child collections: rows match by id, each reconciled by its own entity ---
  for (const collection of descriptor.children) {
    const { json } = collection;
    known.add(json);
    const rows = draft[json];
    const freshRows = fill[json];
    const entity = child(collection.entity);
    if (!Array.isArray(rows) || entity === undefined) {
      if (freshRows !== undefined) {
        model[json] = freshRows;
      } else if (Array.isArray(rows)) {
        model[json] = rows;
      }
      continue;
    }
    const key = entity.property(entity.key.property)?.json ?? 'id';
    const stored = new Map<string, TmJsonObject>();
    for (const row of Array.isArray(freshRows) ? freshRows : []) {
      if (isObject(row)) {
        stored.set(String(row[key]), row);
      }
    }
    const carried: TmJson[] = [];
    for (const row of rows) {
      if (!isObject(row)) {
        dropped++;
        continue;
      }
      // A stored row has a positive id; a new one, a negative id the server inserts.
      const id = row[key];
      const isStored = (typeof id === 'number' && id > 0) || (typeof id === 'string' && /^[1-9]\d*$/.test(id));
      const freshRow = isStored ? stored.get(String(id)) : {};
      if (freshRow === undefined) {
        // The server deleted the row since the draft began.
        dropped++;
        continue;
      }
      const reconciled = tmDetailsReconcile(row, freshRow, entity, child, enumValues);
      // A new row keeps its id, which no property of the fill carries.
      carried.push(isStored || reconciled.model[key] !== undefined ? reconciled.model : { ...reconciled.model, [key]: id ?? null });
      dropped += reconciled.dropped;
    }
    model[json] = carried;
  }

  // --- What the descriptor no longer has: a renamed or removed member or collection ---
  for (const [json, value] of Object.entries(draft)) {
    if (!known.has(json) && value !== null && value !== undefined) {
      dropped += Array.isArray(value) ? value.length : 1;
    }
  }
  return { model, dropped };
}

/**
 * A reconciled working copy with the members outside the entity, such as
 * a settings page's `entries`, taken from the fill: no descriptor says
 * which of the draft's values still fit, so they count as dropped, unless
 * the source's `resume` lays them over the fresh read.
 *
 * @param reconciled - The reconcile's copy.
 * @param fill - The fresh server copy.
 * @param loose - The record's members outside the entity.
 * @returns The copy with them.
 */
function withLoose(reconciled: TmDetailsReconciled, fill: TmJsonObject, loose: readonly string[]): TmDetailsReconciled {
  const model: Record<string, TmJson> = { ...reconciled.model };
  for (const member of loose) {
    const fresh = fill[member];
    if (fresh !== undefined) {
      model[member] = fresh;
    }
  }
  return { model, dropped: reconciled.dropped };
}

/**
 * A working copy without the values at some paths, such as the secrets its
 * fields edit, which a draft never keeps. A path's segments are its dotted
 * parts, except that a member whose name itself holds dots, such as an
 * entry's key under `entries`, matches whole; a path the copy does not hold
 * changes nothing.
 *
 * @param model - The working copy.
 * @param paths - The paths, such as `entries.acme.integration.marminApiKey`.
 * @returns The copy without them; the same copy when none was held.
 */
export function tmDetailsWithout(model: TmJson, paths: Iterable<string>): TmJson {
  let result = model;
  for (const path of paths) {
    result = without(result, path);
  }
  return result;
}

/**
 * The value at a dotted path, read as {@link tmDetailsWithout} drops it: a
 * member named by the whole remaining path first, else the first segment
 * leading deeper.
 *
 * @param model - The value.
 * @param path - The path.
 * @returns The value there; `undefined` when the path holds none.
 */
export function tmDetailsAt(model: TmJson, path: string): TmJson | undefined {
  if (!isObject(model) || path === '') {
    return undefined;
  }
  if (Object.hasOwn(model, path)) {
    return model[path];
  }
  const dot = path.indexOf('.');
  return dot < 0 || model[path.slice(0, dot)] === undefined ? undefined : tmDetailsAt(model[path.slice(0, dot)]!, path.slice(dot + 1));
}

/**
 * A value without the member at one path, copied along the path only.
 *
 * @param value - The value.
 * @param path - The path.
 * @returns The value without it; the same value when it does not hold it.
 */
function without(value: TmJson, path: string): TmJson {
  if (!isObject(value) || path === '') {
    return value;
  }
  // A member named by the whole remaining path goes; otherwise the first segment leads deeper.
  if (Object.hasOwn(value, path)) {
    return Object.fromEntries(Object.entries(value).filter(([name]) => name !== path));
  }
  const dot = path.indexOf('.');
  if (dot < 0) {
    return value;
  }
  const head = path.slice(0, dot);
  const inner = value[head];
  const next = inner === undefined ? undefined : without(inner, path.slice(dot + 1));
  return next === undefined || next === inner ? value : { ...value, [head]: next };
}

/**
 * The blob ids a working copy references, by the uploads' paths: its own
 * blob members (`imageId`), then its child rows' (`attachments.0.fileId`).
 *
 * @param model - The working copy.
 * @param descriptor - Its entity's descriptor.
 * @param child - The descriptor of a child collection's entity, by name.
 * @param prefix - The path so far, for a child row.
 * @returns Each referenced blob's path and id, as text.
 */
export function tmDetailsBlobPaths(
  model: TmJsonObject,
  descriptor: TmEntityDescriptor,
  child: (entity: string) => TmEntityDescriptor | undefined,
  prefix = '',
): { readonly path: string; readonly id: string }[] {
  const found: { readonly path: string; readonly id: string }[] = [];
  for (const property of descriptor.properties) {
    const value = model[property.json];
    if (property.blob !== undefined && (typeof value === 'number' || typeof value === 'string')) {
      found.push({ path: `${prefix}${property.json}`, id: String(value) });
    }
  }
  for (const collection of descriptor.children) {
    const rows = model[collection.json];
    const entity = Array.isArray(rows) ? child(collection.entity) : undefined;
    if (entity === undefined) {
      continue;
    }
    (rows as readonly TmJson[]).forEach((row, index) => {
      if (isObject(row)) {
        found.push(...tmDetailsBlobPaths(row, entity, child, `${prefix}${collection.json}.${index}.`));
      }
    });
  }
  return found;
}

/**
 * Starts a record's draft writer, once, as the record enters edit or
 * create mode: the write contract's fingerprint is awaited first, then
 * every change of the working copy, its tabs or its staged uploads while
 * it is dirty saves the draft (debounced, flushed when the page hides).
 * The save flow marks the draft just before each write and clears the mark
 * once the write answers. Internal: the details host calls it.
 *
 * @typeParam T - The record's type.
 * @param host - The details host.
 * @param record - The record.
 */
export function ɵtmDetailsDraftWriter<T>(host: TmDetailsDraftHost, record: TmDetailsRecordState<T>): void {
  const key = untracked(record.source.draftKey);
  if (record.ɵdraft !== null || key === null) {
    return;
  }
  const { injector } = host;
  const drafts = injector.get(TmDrafts);
  const child = childDescriptors(injector);
  // Spec 0031 §11.1: the contract is awaited before any write; '' when the server describes no such route.
  const contract = signal<string | null>(null);
  void injector
    .get(TmApi)
    .fingerprint(record.source.writeRoute)
    .then(
      (fingerprint) => contract.set(fingerprint ?? ''),
      () => contract.set(''),
    );
  // A restored draft that marked a write in flight keeps its mark until a write of this edit answers.
  const stored = drafts.load(key) as Partial<TmDetailsDraft> | null;
  let savingAt: number | null =
    stored !== null && typeof stored === 'object' && stored.mode === untracked(record.mode) && typeof stored.savingAt === 'number' ? stored.savingAt : null;

  /** The staged uploads the working copy references, for their previews after a reload. */
  const uploads = (model: TmJsonObject): TmBlobDescriptor[] => {
    const held = new Map<string, TmBlobDescriptor>();
    for (const { path, id } of tmDetailsBlobPaths(model, record.descriptor, child)) {
      const blob = record.uploads.staged(path);
      if (blob !== undefined && String(blob.id) === id) {
        held.set(id, blob);
      }
    }
    return [...held.values()];
  };

  /** Saves the draft as the record stands now. */
  const write = (staged: readonly TmBlobDescriptor[]): void => {
    const fingerprint = untracked(contract);
    const mode = untracked(record.mode);
    if (fingerprint === null || mode === 'view') {
      return;
    }
    const base = untracked(record.base) as TmJsonObject | null;
    const stamp = base?.['modifiedAt'];
    // An edit's source may keep less than the whole copy, such as only the entries a settings page changed.
    const model = untracked(record.model);
    const kept = mode === 'edit' && base !== null && record.source.draftOf !== undefined ? record.source.draftOf(model, base as T) : model;
    // A secret a field edits never reaches the tab's storage; a restored draft leaves it untouched, and says so when the
    // edit had changed it, so the user enters it again rather than saving without it.
    const secrets = [...untracked(record.fields)].filter(([, field]) => field.secret === true).map(([path]) => path);
    const withheld =
      secrets.some((path) => JSON.stringify(tmDetailsAt(model as TmJson, path) ?? null) !== JSON.stringify(tmDetailsAt((base ?? {}) as TmJson, path) ?? null)) ||
      (mode === 'edit' && base !== null && record.source.withheld?.(model, base as T) === true);
    const draft: TmDetailsDraft = {
      v: 1,
      mode,
      contract: fingerprint,
      model: tmDetailsWithout(kept as TmJson, secrets),
      baseModifiedAt: mode === 'edit' && typeof stamp === 'string' ? stamp : null,
      ...(mode === 'create' && host.clonedFrom !== null && { clonedFrom: host.clonedFrom }),
      ...(savingAt !== null && { savingAt }),
      ...(withheld && { withheld: true }),
      ...(staged.length > 0 && { uploads: staged }),
      tabs: untracked(record.view.tabs),
    };
    drafts.save(key, draft as unknown as TmJson);
  };

  record.ɵdraft = {
    mark: (at) => {
      savingAt = at;
      // A write that leaves before the contract is known still marks the draft: under no contract, which a restore reconciles.
      if (at !== null && untracked(contract) === null) {
        contract.set('');
      }
      write(untracked(() => uploads(record.model() as TmJsonObject)));
      // Spec 0031 §8.1 step 4: the marked draft is on disk before the write leaves.
      if (at !== null) {
        drafts.ɵflush();
      }
    },
    reset: () => {
      savingAt = null;
    },
  };

  // --- Every change of the working copy saves the draft; the save itself waits for the contract and for an edit, whose
  // base is what the copy began as. A picked file that still uploads makes the record dirty and changes nothing a draft
  // holds, so the copy itself is compared ---
  effect(
    () => {
      contract();
      const model = record.model() as TmJsonObject;
      record.view.tabs();
      const staged = uploads(model);
      if (model !== record.base()) {
        untracked(() => write(staged));
      }
    },
    { injector: record.injector },
  );
}

/**
 * Resumes a draft on a record that has not landed: over the fresh read
 * for an edit, which lands first, or over the create defaults. A draft of
 * another contract is reconciled; a draft of the same one carries over as
 * it is. A source with its own `resume` lays the members its draft kept
 * over the fresh read, and alone says whether the server moved under its
 * changes; otherwise the base keeps the draft's stamp, so a record the
 * server changed since meets the concurrency dialog on Save. The uploads the working copy
 * still references are staged again, the notice says what came back, and
 * the restore is recorded. Internal: the details host calls it.
 *
 * @typeParam T - The record's type.
 * @param host - The details host.
 * @param record - The record.
 * @param draft - The draft.
 * @param fresh - The fresh read of an edited record; `null` for a create.
 */
export async function ɵtmDetailsRestoreDraft<T>(
  host: TmDetailsDraftHost,
  record: TmDetailsRecordState<T>,
  draft: TmDetailsDraft,
  fresh: TmDetailsRecord<T> | null,
): Promise<void> {
  const { injector } = host;
  const l10n = injector.get(TmLocalization);
  l10n.ɵregisterStrings('detailsDraft', TM_DETAILS_DRAFT_STRINGS_EN);
  // A fingerprint that cannot be had changes nothing: the draft resumes as it is.
  const contract = await injector
    .get(TmApi)
    .fingerprint(record.source.writeRoute)
    .then(
      (fingerprint) => fingerprint ?? '',
      () => draft.contract,
    );
  if (host.current() !== record) {
    return;
  }

  // --- The fill: the fresh read, landed in view mode first, or the create defaults ---
  const { descriptor } = record;
  const entities = injector.get(TmEntities);
  const child = childDescriptors(injector);
  if (fresh !== null) {
    record.land(fresh);
    // A record the user may no longer edit stays in view mode; its draft is kept for when they may.
    if (!untracked(record.can.edit)) {
      return;
    }
  }
  const fill = fresh === null ? tmDetailsCreateModel(descriptor) : (untracked(record.entity) as TmJsonObject);

  // --- The working copy: as it is under the same contract, reconciled under another ---
  // The members the descriptor does not describe come from the fresh read
  // under another contract, unless the source lays the draft's own over it.
  const reconciled = draft.contract !== contract;
  const loose = record.source.looseMembers ?? [];
  const resume = fresh !== null && draft.mode === 'edit' ? record.source.resume?.bind(record.source) : undefined;
  const values = (name: string): readonly string[] | undefined => entities.enum(name)?.values.map((value) => value.value);
  // Loose members the source lays over the fresh read itself are not the reconcile's to drop.
  const reconcilable = (resume === undefined ? draft.model : tmDetailsWithout(draft.model, loose)) as TmJsonObject;
  const typed = reconciled
    ? withLoose(tmDetailsReconcile(reconcilable, fill, descriptor, child, values), fill, loose)
    : { model: draft.model as TmJsonObject, dropped: 0 };
  // A source's resume sees only the members its draft kept, as they carried over, and the draft's own stamp.
  const drafted = draft.model as TmJsonObject;
  const own = (member: string): boolean => loose.includes(member) || member === 'modifiedAt';
  const kept = Object.fromEntries(
    Object.keys(drafted)
      .filter((member) => own(member) || typed.model[member] !== undefined)
      .map((member) => [member, own(member) ? drafted[member]! : typed.model[member]!]),
  );
  const resumed = resume?.(kept as T, fill as T) ?? null;
  const model = (resumed?.model as TmJsonObject | undefined) ?? typed.model;
  const { dropped } = typed;

  // --- The base: the server copy with the draft's stamp, which the save sends (spec 0031 §9.1) ---
  // A source that resumes its own draft says alone what moved, and its working copy's stamp is the one the save sends.
  const stamp = resumed === null ? draft.baseModifiedAt : ((model['modifiedAt'] ?? null) as string | null);
  const moved = draft.mode === 'edit' && typeof fill['modifiedAt'] === 'string' && fill['modifiedAt'] !== stamp;
  const changed = resumed === null ? moved : resumed.changed;
  const base = moved && stamp !== null ? { ...fill, modifiedAt: stamp } : fill;
  record.ɵrestore(draft.mode, model as T, base as T);

  // --- The uploads the working copy still references, staged again for their previews ---
  const held = new Map((draft.uploads ?? []).map((blob) => [String(blob.id), blob]));
  for (const { path, id } of tmDetailsBlobPaths(untracked(record.model) as TmJsonObject, descriptor, child)) {
    const blob = held.get(id);
    if (blob !== undefined) {
      record.uploads.stage(path, blob);
    }
  }

  // --- The notice, and the restore's record ---
  const saving = draft.savingAt !== undefined;
  const sentences = tmDetailsDraftNotice({ saving, reconciled, dropped, changed, withheld: draft.withheld === true });
  host.notice(
    computed(() =>
      sentences.map(({ key, args }) => l10n.ɵtext(`tm.detailsDraft.${key}`, { ...args, displayName: l10n.displayName() })()).join(' '),
    ),
  );
  injector.get(TmTelemetry).event('tm.details.draft-restored', { mode: draft.mode, stale: changed, saving, reconciled });
}

/**
 * Whether a value fits a property in the running build: its kind, its
 * nullability and, for an enum, one of its values.
 *
 * @param value - The draft's value.
 * @param property - The property.
 * @param enumValues - A named enum's values, by its name.
 * @returns Whether it fits.
 */
function fits(value: TmJson, property: TmPropertyDescriptor, enumValues: (name: string) => readonly string[] | undefined): boolean {
  if (value === null) {
    return property.nullable;
  }
  if (property.enum !== undefined) {
    const values = enumValues(property.enum);
    if (values !== undefined && !values.includes(String(value))) {
      return false;
    }
  }
  switch (property.type) {
    case 'string':
    case 'guid':
    case 'date':
    case 'datetime':
    case 'instant':
    case 'time':
    case 'binary':
    case 'enum':
      return typeof value === 'string';
    case 'integer':
      // A C# long travels as decimal text.
      return Number.isSafeInteger(value) || (property.long === true && typeof value === 'string' && /^-?\d+$/.test(value));
    case 'decimal':
      // A decimal travels as its exact text.
      return typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value);
    case 'float':
      return typeof value === 'number';
    case 'bool':
      return typeof value === 'boolean';
    default:
      return true;
  }
}

/**
 * Whether two JSON values are the same: a primitive by value, anything else by its JSON.
 *
 * @param a - One value.
 * @param b - The other.
 * @returns Whether they are.
 */
function same(a: TmJson | undefined, b: TmJson | undefined): boolean {
  return a === b || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));
}

/**
 * Whether a JSON value is an object, such as a row.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
function isObject(value: TmJson | undefined): value is TmJsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The descriptor of a child collection's entity by its name, `undefined` for one the metadata lacks.
 *
 * @param injector - An injector reaching the entity registry.
 * @returns The lookup.
 */
function childDescriptors(injector: Injector): (entity: string) => TmEntityDescriptor | undefined {
  const entities = injector.get(TmEntities);
  return (entity) => {
    try {
      return untracked(() => entities.get(entity));
    } catch {
      return undefined;
    }
  };
}
