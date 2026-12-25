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
  type TmStringTree,
} from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';

import type { TmDetailsCollectionRef } from './tm-details-context';
import { ɵtmDetailsDialogsLoader } from './tm-details-dialogs';
import type { TmDetailsRecordState } from './tm-details-record';

// A record's draft (spec 0031 §11.1), in a chunk of its own that loads as a
// record enters edit or create mode: the writer, which keeps the working copy
// in the tab's session storage while it is dirty, under the write contract's
// fingerprint. What resumes a draft is in ./tm-details-resume, a chunk only an
// open whose key holds one loads. A cell whose grid still holds its text,
// rejected or being looked up, has only its cleared value in the working copy,
// so neither a draft nor a grid that goes away leaves that value behind as if
// the user had entered it: a stored row's cell takes its base value back, and
// the notice counts it.

/** The draft's English strings, merged under `tm.detailsDraft` on first use; a language pack carries the same tree. */
export const TM_DETAILS_DRAFT_STRINGS_EN = {
  saving: 'Your last save may have finished. Check the record before saving again.',
  updated: '{displayName} was updated while you were editing. Your changes were restored; check them before saving.',
  dropped: "{count, plural, one {# change} other {# changes}} couldn't be carried over.",
  changed: 'This record changed since you started editing. Saving will ask how to resolve it.',
  restored: 'Your unsaved changes were restored.',
  withheld: "Secret values weren't kept. Enter them again before saving.",
} as const satisfies TmStringTree;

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

/** A cell of a child collection whose text is not in the working copy, as its grid held it. */
export interface TmDetailsUnkeptCell {
  /** The collection's json name, such as `lines`. */
  readonly json: string;
  /** The row's id. */
  readonly rowId: TmId;
  /** The row's member the cell edits, by its json name. */
  readonly column: string;
}

/**
 * A working copy with some cells back at the values they had before the
 * edit, in place of the cleared ones a grid left while it held their text. A
 * cell of a new row has no earlier value and stays as it is.
 *
 * @param model - The working copy.
 * @param base - The server copy when the edit began; `null` for none.
 * @param cells - The cells.
 * @returns The copy with them; the working copy itself when every cell has its earlier value already.
 */
export function tmDetailsKept(model: TmJsonObject, base: TmJsonObject | null, cells: readonly TmDetailsUnkeptCell[]): TmJsonObject {
  let kept = model;
  const rows = (copy: TmJsonObject | null, json: string): readonly TmJsonObject[] => (copy?.[json] ?? []) as readonly TmJsonObject[];
  for (const { json, rowId, column } of cells) {
    const at = (copy: TmJsonObject | null): TmJsonObject | undefined => rows(copy, json).find((row) => row['id'] === rowId);
    const stored = at(base);
    const value = stored?.[column] ?? null;
    // An unchanged record has to stay the same object, since that is what says it is unchanged.
    if (stored !== undefined && (at(kept)?.[column] ?? null) !== value) {
      kept = { ...kept, [json]: rows(kept, json).map((row) => (row['id'] === rowId ? { ...row, [column]: value } : row)) };
    }
  }
  return kept;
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
  if (!tmDetailsIsObject(model) || path === '') {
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
  if (!tmDetailsIsObject(value) || path === '') {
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
      if (tmDetailsIsObject(row)) {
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
 * once the write answers. Every record's grids are watched too, one without
 * a draft included: a grid that goes away takes the text its cells held with
 * it, so those cells take their base values back and the notice says how
 * many. Internal: the details host calls it.
 *
 * @typeParam T - The record's type.
 * @param host - The details host.
 * @param record - The record.
 */
export function ɵtmDetailsDraftWriter<T>(host: TmDetailsDraftHost, record: TmDetailsRecordState<T>): void {
  if (record.ɵdraft !== null) {
    return;
  }
  const { injector } = host;
  const l10n = tmDetailsDraftL10n(injector);
  // The edit's questions, Cancel's first, are at hand before they are asked, so a network that drops
  // meanwhile takes none away; one that asks after a failed load loads it again, under another address.
  void ɵtmDetailsDialogsLoader.load().catch(() => undefined);

  // --- The cells the grids hold: a grid that went away, or was replaced by another, no longer does ---
  const held = computed(() =>
    [...record.collections()].flatMap(([name, collection]) =>
      collection.held().map(({ rowId, column }) => ({ name, collection, json: record.descriptor.child(name)?.json ?? name, rowId, column })),
    ),
  );
  let last: readonly (TmDetailsUnkeptCell & { readonly name: string; readonly collection: TmDetailsCollectionRef })[] = [];
  effect(
    () => {
      const collections = record.collections();
      const gone = last.filter(({ name, collection }) => collections.get(name) !== collection);
      last = held();
      untracked(() => {
        if (gone.length > 0 && record.mode() !== 'view') {
          record.model.update((model) => tmDetailsKept(model as TmJsonObject, record.base() as TmJsonObject | null, gone) as T);
          host.notice(l10n.ɵtext('tm.detailsDraft.dropped', { count: gone.length }));
        }
      });
    },
    { injector: record.injector },
  );

  const key = untracked(record.source.draftKey);
  if (key === null) {
    record.ɵdraft = { mark: () => undefined, reset: () => undefined };
    return;
  }
  const drafts = injector.get(TmDrafts);
  const child = tmDetailsChildren(injector);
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
    // A draft that could not be opened is still there for a later open: nothing replaces it.
    if (fingerprint === null || mode === 'view' || record.ɵdraftUnopened) {
      return;
    }
    const base = untracked(record.base) as TmJsonObject | null;
    const stamp = base?.['modifiedAt'];
    const unkept = untracked(held);
    // An edit's source may keep less than the whole copy, such as only the entries a settings page changed.
    const model = tmDetailsKept(untracked(record.model) as TmJsonObject, base, unkept) as T;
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
      ...(unkept.length > 0 && { unkept: unkept.length }),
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

  // --- Every change to what a draft keeps, the working copy and the grids' cells, saves it; the save itself waits for the
  // contract. A picked file that still uploads makes the record dirty too, but changes nothing a draft keeps, so `dirty`
  // is not what decides. An edit that held only a cell's text has nothing left once that text goes, so its draft goes too ---
  let written = false;
  effect(
    () => {
      contract();
      const model = record.model() as TmJsonObject;
      record.view.tabs();
      const cells = held();
      const staged = uploads(model);
      // A new base writes the draft again: it has its own stamp, or the draft's restore would meet a conflict with it.
      if (record.mode() !== 'view' && (model !== record.base() || cells.length > 0)) {
        written = true;
        untracked(() => write(staged));
      } else if (written && !record.ɵdraftUnopened) {
        written = false;
        drafts.clear(key);
      }
    },
    { injector: record.injector },
  );
}

/**
 * The app's localization, with the draft's strings registered.
 *
 * @param injector - The app's injector.
 * @returns The localization.
 */
export function tmDetailsDraftL10n(injector: Injector): TmLocalization {
  const l10n = injector.get(TmLocalization);
  l10n.ɵregisterStrings('detailsDraft', TM_DETAILS_DRAFT_STRINGS_EN);
  return l10n;
}

/**
 * Whether a JSON value is an object, such as a row.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
export function tmDetailsIsObject(value: TmJson | undefined): value is TmJsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The descriptor of a child collection's entity by its name, `undefined` for one the metadata lacks.
 *
 * @param injector - An injector reaching the entity registry.
 * @returns The lookup.
 */
export function tmDetailsChildren(injector: Injector): (entity: string) => TmEntityDescriptor | undefined {
  const entities = injector.get(TmEntities);
  return (entity) => {
    try {
      return untracked(() => entities.get(entity));
    } catch {
      return undefined;
    }
  };
}
