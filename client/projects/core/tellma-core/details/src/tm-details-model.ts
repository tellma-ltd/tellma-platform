// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDetailsDraft, TmEntityDescriptor, TmId, TmJson, TmJsonObject } from '@tellma/core';

// The record's model rules (spec 0031 §3.6, §4.1, §11.2, §14.1): a new
// record's values, the strip that turns a copy of a record into a new one,
// the route's id, what an open does with its draft, the child row a link
// names, and the record's row of the `permissions` extra. Pure functions over
// descriptors, so the unit tests read them without a page.

/** The ownerships a write never sends: the server or the database writes them, or they are derived. */
const SERVER_WRITTEN: ReadonlySet<string> = new Set(['server-owned', 'database-owned', 'derived']);

/** The ownerships a new record's values may set. */
const CLIENT_WRITTEN: ReadonlySet<string> = new Set(['editable', 'write-once']);

/**
 * A new record's values: every child collection empty, every non-nullable
 * flag the client writes `false`, and the declaration's `defaults` merged
 * over them; every other property the client writes `null`.
 *
 * @param descriptor - The entity's descriptor.
 * @returns A fresh object.
 */
export function tmDetailsCreateModel(descriptor: TmEntityDescriptor): TmJsonObject {
  const model: Record<string, TmJson> = {};
  for (const child of descriptor.children) {
    model[child.json] = [];
  }
  // A flag the server writes, such as IsActive, is the server's to set on a new record.
  for (const property of descriptor.properties) {
    if (property.type === 'bool' && !property.nullable && CLIENT_WRITTEN.has(property.ownership)) {
      model[property.json] = false;
    }
  }
  const defaults = descriptor.declaration['defaults'] as (() => TmJsonObject) | undefined;
  return tmDetailsComplete({ ...model, ...defaults?.() }, descriptor, () => undefined);
}

/**
 * A record with every property the client writes present, `null` where the
 * record omits it, recursively in the rows of its loaded child collections.
 * The wire omits null members, and a Signal Forms tree has no field, so no
 * validation, for a member the model lacks: the working copy carries every
 * writable property so each one has its field.
 * A child row's key to its parent stays absent, since the server writes it
 * and refuses a `null` for it.
 * A collection the record lacks stays absent, since a save never sends one
 * it did not load. An object that lacks nothing is returned as it is, so a
 * complete record keeps its identity.
 *
 * @param record - The record, wire-shaped.
 * @param descriptor - Its entity's descriptor.
 * @param childDescriptor - The descriptor of a child collection's entity, by name; `undefined` leaves the collection's rows as they are.
 * @param parentKey - The property, by name, that keys a child row to its parent; omitted on the record itself.
 * @returns The record, or a completed copy of it.
 */
export function tmDetailsComplete(
  record: TmJsonObject,
  descriptor: TmEntityDescriptor,
  childDescriptor: (entity: string) => TmEntityDescriptor | undefined,
  parentKey?: string,
): TmJsonObject {
  // The members to write over the record; empty while it lacks nothing.
  const writes: Record<string, TmJson> = {};
  let lacks = false;

  // --- Every property the client writes that the record omits, as null ---
  // Not the parent key, which the server writes.
  for (const property of descriptor.properties) {
    if (CLIENT_WRITTEN.has(property.ownership) && property.name !== parentKey && record[property.json] === undefined) {
      writes[property.json] = null;
      lacks = true;
    }
  }

  // --- Each loaded collection's rows, completed by their own entity ---
  for (const child of descriptor.children) {
    const rows = record[child.json];
    const target = Array.isArray(rows) && rows.length > 0 ? childDescriptor(child.entity) : undefined;
    if (!Array.isArray(rows) || target === undefined) {
      continue;
    }
    let changed = false;
    const completed = rows.map((row) => {
      if (row === null || typeof row !== 'object' || Array.isArray(row)) {
        return row;
      }
      const next = tmDetailsComplete(row, target, childDescriptor, child.parentKey);
      changed ||= next !== row;
      return next;
    });
    if (changed) {
      writes[child.json] = completed;
      lacks = true;
    }
  }
  return lacks ? { ...record, ...writes } : record;
}

/**
 * A record as a save sends it: without a `null` on a member that is not
 * nullable but that the server fills when it is omitted, recursively in
 * the rows of its child collections, since the server refuses that `null`.
 * An object that holds none is returned as it is.
 *
 * @param record - The working copy, wire-shaped.
 * @param descriptor - Its entity's descriptor.
 * @param childDescriptor - The descriptor of a child collection's entity, by name.
 * @returns The record, or a copy without those members.
 */
export function tmDetailsSaveBody(
  record: TmJsonObject,
  descriptor: TmEntityDescriptor,
  childDescriptor: (entity: string) => TmEntityDescriptor | undefined,
): TmJsonObject {
  // --- The record's own defaulted members left empty ---
  const empty = descriptor.properties.filter((property) => property.defaulted === true && !property.nullable && record[property.json] === null);
  let body = empty.length === 0 ? record : Object.fromEntries(Object.entries(record).filter(([json]) => !empty.some((property) => property.json === json)));
  // --- Each child collection's rows, by their own entity ---
  for (const child of descriptor.children) {
    const rows = body[child.json];
    const target = Array.isArray(rows) ? childDescriptor(child.entity) : undefined;
    if (!Array.isArray(rows) || target === undefined) {
      continue;
    }
    const sent = rows.map((row) => (row !== null && typeof row === 'object' && !Array.isArray(row) ? tmDetailsSaveBody(row, target, childDescriptor) : row));
    if (sent.some((row, index) => row !== rows[index])) {
      body = { ...body, [child.json]: sent };
    }
  }
  return body;
}

/**
 * Turns a copy of a record into a new record, in order: a structured copy;
 * no key and no member the server, the database or a derivation writes
 * (the stamp, the audit columns and `isActive` among them); every blob
 * reference `null`, since a blob has one owner; in every child collection,
 * recursively, the same, no parent key, and a fresh negative id; then the
 * declaration's `clone`.
 *
 * @param source - The record, wire-shaped.
 * @param descriptor - The entity's descriptor.
 * @param childDescriptor - The descriptor of a child collection's entity, by name.
 * @returns The new record.
 */
export function tmDetailsCloneStrip(
  source: TmJsonObject,
  descriptor: TmEntityDescriptor,
  childDescriptor: (entity: string) => TmEntityDescriptor,
): TmJsonObject {
  // --- 1. A structured copy, so no edit reaches the source ---
  const copy = structuredClone(source) as Record<string, TmJson>;
  // Child rows take -1, -2, … across the whole record, as new rows do.
  let next = 0;

  // --- 2 to 4. The members a new record cannot carry, then each child row's ---
  // A child row takes its fresh id before its own children do, so the ids
  // run in reading order down the whole tree.
  const strip = (row: Record<string, TmJson>, entity: TmEntityDescriptor, id?: number): void => {
    const key = jsonOf(entity, entity.key.property);
    delete row[key];
    for (const property of entity.properties) {
      if (SERVER_WRITTEN.has(property.ownership)) {
        delete row[property.json];
      } else if (property.blob !== undefined && property.json in row) {
        row[property.json] = null;
      }
    }
    if (id !== undefined) {
      row[key] = id;
    }
    for (const child of entity.children) {
      const rows = row[child.json];
      if (!Array.isArray(rows)) {
        continue;
      }
      const target = childDescriptor(child.entity);
      const parentKey = jsonOf(target, child.parentKey);
      for (const item of rows) {
        if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
          const childRow = item as Record<string, TmJson>;
          delete childRow[parentKey];
          strip(childRow, target, --next);
        }
      }
    }
  };
  strip(copy, descriptor);

  // --- 5. The declaration's own resets, over the copy and the untouched source ---
  const clone = descriptor.declaration['clone'] as ((copy: TmJsonObject, source: TmJsonObject) => TmJsonObject) | undefined;
  return clone ? clone(copy, source) : copy;
}

/**
 * A property's wire name: its `json` member, or the camel-cased name when the
 * descriptor does not list it, as for a key the tenant's shape hides.
 *
 * @param entity - The entity's descriptor.
 * @param name - The property's name, such as `CustomerId`.
 * @returns The wire name, such as `customerId`.
 */
function jsonOf(entity: TmEntityDescriptor, name: string): string {
  return entity.property(name)?.json ?? name.charAt(0).toLowerCase() + name.slice(1);
}

/**
 * The record id a route names, as the app's URLs parse it: a number while it
 * is a safe integer; past that, a `long` key's decimal text, which stays
 * exact. `null` for anything else, `new` included.
 *
 * @param text - The route's `id` parameter.
 * @param keyType - The entity's key type.
 * @returns The id, or `null`.
 */
export function tmDetailsRouteId(text: string | null | undefined, keyType: 'int' | 'long'): TmId | null {
  if (text === null || text === undefined || !/^[1-9]\d*$/.test(text)) {
    return null;
  }
  const id = Number(text);
  if (Number.isSafeInteger(id)) {
    return id;
  }
  return keyType === 'long' ? (text as TmId) : null;
}

/** What opening a page does with the draft its key holds. */
export type TmDetailsDraftFate =
  /** No draft, or nothing to do with it. */
  | { readonly fate: 'none' }
  /** A draft of another create, or one this build cannot read: it is deleted, and the page opens fresh. */
  | { readonly fate: 'discard' }
  /** The page resumes the draft. */
  | { readonly fate: 'apply'; readonly draft: TmDetailsDraft };

/**
 * What opening a page does with its key's draft: an edit resumes an edit
 * draft; a create resumes a create draft only when both copy the same
 * record or neither copies one, and otherwise deletes it and opens fresh,
 * since one create draft per entity is kept and a clone shares its key.
 *
 * @param stored - What the draft's key holds.
 * @param route - The record's id (`null` when creating) and the id of the record a create copies.
 * @returns The draft's fate.
 */
export function tmDetailsDraftFate(stored: TmJson | undefined, route: { readonly id: TmId | null; readonly clone: TmId | null }): TmDetailsDraftFate {
  if (stored === undefined || stored === null) {
    return { fate: 'none' };
  }
  const draft = stored as Partial<Record<keyof TmDetailsDraft, unknown>>;
  const readable =
    typeof stored === 'object' &&
    !Array.isArray(stored) &&
    draft.v === 1 &&
    typeof draft.contract === 'string' &&
    draft.model !== null &&
    typeof draft.model === 'object' &&
    !Array.isArray(draft.model);
  if (!readable) {
    return { fate: 'discard' };
  }
  const resumed = { fate: 'apply', draft: stored as unknown as TmDetailsDraft } as const;
  if (route.id !== null) {
    return draft.mode === 'edit' ? resumed : { fate: 'discard' };
  }
  // Spec 0031 §11.2's table: both copy the same record, or neither copies one.
  const copied = draft.clonedFrom === undefined || draft.clonedFrom === null ? null : String(draft.clonedFrom as TmId);
  const same = copied === (route.clone === null ? null : String(route.clone));
  return draft.mode === 'create' && same ? resumed : { fate: 'discard' };
}

/**
 * The child row a link's `child` query names, `{Collection}:{id}` such as
 * `Lines:42`: the collection by the descriptor's spelling, and the id typed
 * by the child entity's key.
 *
 * @param text - The query's value.
 * @param descriptor - The record's entity descriptor.
 * @param keyType - The key type of a child collection's entity, by the entity's name.
 * @returns The row, or `null` for a malformed value or a collection the entity lacks.
 */
export function tmDetailsChildLink(
  text: string | null | undefined,
  descriptor: TmEntityDescriptor,
  keyType: (entity: string) => 'int' | 'long' | undefined,
): { readonly collection: string; readonly id: TmId } | null {
  const match = text === null || text === undefined ? null : /^([A-Za-z_]\w*):(.+)$/.exec(text);
  const child = match === null ? undefined : descriptor.child(match[1]!);
  const type = child === undefined ? undefined : keyType(child.entity);
  const id = type === undefined ? null : tmDetailsRouteId(match![2], type);
  return child === undefined || id === null ? null : { collection: child.name, id };
}

/**
 * The abilities the `permissions` extra refuses on one record, by ability,
 * with each refusal's reason: `outside-filter`, or a rule's code, such as
 * `Schedules.BuiltInImmutable`, whose resource is the code with `.` as `_`.
 *
 * @param extras - The record's extras.
 * @param id - The record's id.
 * @returns The refusals; empty when the extra is absent or refuses nothing.
 */
export function tmDetailsRefused(extras: Readonly<Record<string, TmJson>>, id: TmId | null): Readonly<Record<string, string>> {
  const rows = extras['permissions'];
  if (id === null || !Array.isArray(rows)) {
    return NONE;
  }
  for (const row of rows) {
    if (row !== null && typeof row === 'object' && !Array.isArray(row) && String(row['id']) === String(id)) {
      const refused = row['refused'];
      return refused !== null && typeof refused === 'object' && !Array.isArray(refused) ? (refused as Readonly<Record<string, string>>) : NONE;
    }
  }
  return NONE;
}

/** No refusals. */
const NONE: Readonly<Record<string, string>> = Object.freeze({});
