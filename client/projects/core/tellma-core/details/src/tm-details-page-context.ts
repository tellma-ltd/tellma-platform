// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, DestroyRef, effect, type EnvironmentInjector, untracked } from '@angular/core';
import type { FieldState, FieldTree } from '@angular/forms/signals';
import { TM_UI_TRANSLATE, tmResolveFieldErrors } from '@tellma/core-ui';
import {
  type TmApiError,
  type TmContextError,
  type TmEntityDescriptor,
  TmEntities,
  type TmFormContext,
  type TmFormField,
  type TmJson,
  type TmPageContext,
  type TmPageContexts,
  type TmPropertyDescriptor,
  type TmVisibleData,
} from '@tellma/core';

import { type TmDetailsController, ɵtmPublishDetailsContext } from './tm-details-controller';
import type { TmDetailsRecordState } from './tm-details-record';

// The details page's context (spec 0031 §16, spec 0026 §9.3): what the page
// is, what it shows, what is wrong and what can be done there, built from
// state the host already holds, so a layout writes nothing. It is a chunk of
// its own that the host loads beside its first read. An entity's page
// publishes kind `details`, a source page kind `settings`, and the picker's
// Create and Edit page an overlay `details` context above the page beneath
// it. The form context exists in edit and create mode, so the host
// registers its context again as the mode moves in or out of view mode.

/** A path's member names and row indices, such as `['Lines', 1, 'Amount']` for `Lines[1].Amount`. */
const PATH_TOKENS = /([^.[\]]+)|\[(\d+)\]/g;

/**
 * Builds and registers the page's context: kind, route template, title,
 * status, state, visible grid, errors and actions, and in edit and create
 * mode the form. Internal: the details host calls it once the chunk has
 * loaded, and again as edit mode starts or ends.
 *
 * @typeParam T - The record's type.
 * @param host - The details host.
 * @param contexts - The page contexts, in the host's page scope.
 * @param lifetime - The registration's lifetime: destroying it ends the context and its form.
 * @param editing - Whether the record is in edit or create mode, which gives the context its form.
 * @param routeTemplate - The route template the host resolved.
 * @param previous - The context the host published before for the same entity, whose place this one takes; `null` for none.
 * @returns The context, as registered.
 */
export function ɵtmDetailsPageContext<T>(
  host: TmDetailsController<T>,
  contexts: TmPageContexts,
  lifetime: EnvironmentInjector,
  editing: boolean,
  routeTemplate: string,
  previous: TmPageContext | null = null,
): TmPageContext {
  const source = untracked(host.source);
  const picker = host.picker !== null;
  const settings = source.kind === 'settings';
  const context: TmPageContext = {
    kind: source.kind,
    ...(!settings && { entity: source.entity }),
    routeTemplate,
    ...(picker && { overlay: true }),
    title: computed(() => host.title().text),
    status: host.status,
    state: computed(() => stateOf(host)),
    ...(!settings && { visible: computed(() => visibleOf(host.record())) }),
    ...(editing && { form: formOf(host, lifetime) }),
    errors: computed(() => errorsOf(host)),
    actions: computed(() => []),
  };
  ɵtmPublishDetailsContext(contexts, previous, context, lifetime);
  return context;
}

/**
 * The context's state: an entity page's `{ id, mode, dirty, tab?, child? }`,
 * where `tab` maps each tabs id to its selected tab and `child` names the
 * child row a link shows, such as `Lines:42`; a settings page's
 * `{ category, mode, dirty }`.
 *
 * @param host - The details host.
 * @returns The state.
 */
function stateOf<T>(host: TmDetailsController<T>): TmJson {
  const source = host.source();
  const record = host.record();
  const mode = record?.mode() ?? 'view';
  const dirty = record?.dirty() ?? false;
  if (source.kind === 'settings') {
    return { category: source.category?.() ?? '', mode, dirty };
  }
  const tabs = record?.view.tabs() ?? {};
  const child = record?.childTarget() ?? null;
  return {
    id: record === null ? source.id() : record.id(),
    mode,
    dirty,
    ...(Object.keys(tabs).length > 0 && { tab: { ...tabs } }),
    ...(child !== null && { child: `${child.collection}:${child.id}` }),
  };
}

/**
 * What the page's grids display: the selected tab's child grid, else the
 * first one rendered. A grid on a tab that is not selected sits in an
 * inert panel.
 *
 * @param record - The record on screen.
 * @returns The grid's columns and rows, or `undefined` while none renders.
 */
function visibleOf<T>(record: TmDetailsRecordState<T> | null): TmVisibleData | undefined {
  if (record === null) {
    return undefined;
  }
  const collections = record.collections();
  // A tab switch changes which grid shows.
  record.view.tabs();
  const grids = [...record.places].filter((place) => place.grid && collections.has(untracked(place.name)));
  const shown = grids.find((place) => place.element.closest('[inert]') === null) ?? grids[0];
  const name = shown === undefined ? collections.keys().next().value : untracked(shown.name);
  return name === undefined ? undefined : collections.get(name)?.visible();
}

/**
 * What is wrong on the page: the summary's items not fixed since the save,
 * then the read's failure, then the last write's failure, each with its
 * trace id.
 *
 * @param host - The details host.
 * @returns The errors.
 */
function errorsOf<T>(host: TmDetailsController<T>): readonly TmContextError[] {
  const listed = [...(host.summary()?.errors() ?? [])];
  const read = host.error() ?? host.refreshFailure();
  if (read !== null) {
    listed.push(requestError(read));
  }
  const write = host.ɵwriteFailure();
  if (write !== null) {
    listed.push(requestError(write));
  }
  return listed;
}

/**
 * A failed request as the context lists it.
 *
 * @param error - The failure.
 * @returns The error, with the request's trace id when it has one.
 */
function requestError(error: TmApiError): TmContextError {
  return { source: 'request', code: error.code, message: error.message, ...(error.traceId !== '' && { traceId: error.traceId }) };
}

/**
 * The form the page edits: every registered field and every cell of a
 * registered child grid, whether it holds unsaved changes, the paths the
 * assistant wrote that the user has not edited since, and the assistant's
 * way to write a value through a field. An assisted path drops as the user
 * edits its field, and every one drops as the edit ends.
 *
 * @param host - The details host.
 * @param lifetime - The form's lifetime: the edit's registration.
 * @returns The form context.
 */
function formOf<T>(host: TmDetailsController<T>, lifetime: EnvironmentInjector): TmFormContext {
  const entities = lifetime.get(TmEntities);
  const translate = lifetime.get(TM_UI_TRANSLATE);

  /** One field of the form, from its node, with its label as displayed. */
  const field = (record: TmDetailsRecordState<T>, path: string, labelKey: string, label: string, editable: boolean | null, secret = false): TmFormField => {
    const state = stateAt(record, path, entities);
    return {
      path,
      labelKey,
      label,
      // A secret's field carries no value, whatever its control holds.
      value: secret ? null : ((state?.value() ?? null) as TmJson),
      errors: state === undefined ? [] : tmResolveFieldErrors(state.errors, translate)().map((error) => error.message),
      editable: editable ?? (state !== undefined && !state.readonly() && !state.disabled()),
    };
  };

  // --- The fields: the registered ones, then each registered grid's cells, row by row ---
  const fields = computed<readonly TmFormField[]>(() => {
    const record = host.record();
    if (record === null) {
      return [];
    }
    const listed: TmFormField[] = [];
    for (const [path, ref] of record.fields()) {
      listed.push(field(record, path, ref.labelKey, ref.label(), ref.editable(), ref.secret === true));
    }
    for (const [name, collection] of record.collections()) {
      const child = record.descriptor.child(name);
      const rows = child === undefined ? undefined : nodeAt(record.form as FieldTree<unknown>, [child.json])?.().value();
      const entity = child === undefined ? undefined : descriptorOf(entities, child.entity);
      if (!Array.isArray(rows) || entity === undefined) {
        continue;
      }
      const { columns } = collection.visible();
      rows.forEach((_row, index) => {
        for (const column of columns) {
          const property = propertyOf(entity, column.path);
          listed.push(field(record, `${name}[${index}].${column.path}`, property?.labelKey ?? column.path, column.label, null));
        }
      });
    }
    return listed;
  });

  // --- An assisted path drops once its value is no longer the one proposed, and every one as the edit ends ---
  effect(
    () => {
      const record = host.record();
      const assisted = record?.ɵassisted();
      if (record === null || assisted === undefined || assisted.size === 0) {
        return;
      }
      const kept = new Map([...assisted].filter(([path, value]) => stateAt(record, path, entities)?.value() === value));
      if (kept.size !== assisted.size) {
        untracked(() => record.ɵassisted.set(kept));
      }
    },
    { injector: lifetime },
  );
  lifetime.get(DestroyRef).onDestroy(() => untracked(host.record)?.ɵassisted.set(new Map()));

  return {
    fields,
    dirty: computed(() => host.record()?.dirty() ?? false),
    assisted: computed(() => new Set(host.record()?.ɵassisted().keys() ?? [])),
    propose: (path, value) => {
      const record = untracked(host.record);
      // Only a field the form lists as editable takes a proposal: the layout's read-only fields and the
      // members no field shows are refused, as the user could not edit them back; so is a secret, which
      // only the user types.
      if (
        record === null ||
        untracked(record.mode) === 'view' ||
        untracked(fields).find((listed) => listed.path === path)?.editable !== true ||
        untracked(record.fields).get(path)?.secret === true
      ) {
        return false;
      }
      const state = untracked(() => stateAt(record, path, entities));
      if (state === undefined || untracked(state.readonly) || untracked(state.disabled)) {
        return false;
      }
      // Written through the field's node, as the user would; nothing is saved.
      state.value.set(value);
      record.ɵassisted.update((assisted) => new Map(assisted).set(path, value));
      return true;
    },
  };
}

/**
 * The node a path names in a record's form, by member names and row
 * indices, such as `Lines[1].Amount`; a navigation names the property that
 * holds its key.
 *
 * @param record - The record.
 * @param path - The path.
 * @param entities - The entities, for a child row's descriptor.
 * @returns The node's state, or `undefined` when the path names no node the form holds.
 */
function stateAt<T>(record: TmDetailsRecordState<T>, path: string, entities: TmEntities): FieldState<unknown> | undefined {
  const segments = looseSegmentsOf(record.source.looseMembers, path) ?? segmentsOf(record.descriptor, path, entities);
  return segments === null ? undefined : nodeAt(record.form as FieldTree<unknown>, segments)?.();
}

/**
 * A path's segments under a member outside the entity, such as a settings
 * page's `entries`: the member, then the rest of the path as one key, since
 * such a member's keys may hold dots.
 *
 * @param loose - The record's members outside the entity, as its source lists them.
 * @param path - The path, such as `entries.acme.invoicing.prefix`.
 * @returns The segments, such as `['entries', 'acme.invoicing.prefix']`, or `null` for a path under no such member.
 */
function looseSegmentsOf(loose: readonly string[] | undefined, path: string): string[] | null {
  const dot = path.indexOf('.');
  const member = path.slice(0, dot);
  return dot > 0 && dot < path.length - 1 && loose?.includes(member) === true ? [member, path.slice(dot + 1)] : null;
}

/**
 * A path's segments in the form: json names and row indices.
 *
 * @param descriptor - The record's entity.
 * @param path - The path, such as `Lines[1].Amount`.
 * @param entities - The entities, for a child row's descriptor.
 * @returns The segments, such as `['lines', 1, 'amount']`, or `null` for a path that names no scalar.
 */
function segmentsOf(descriptor: TmEntityDescriptor, path: string, entities: TmEntities): (string | number)[] | null {
  const tokens = [...path.matchAll(PATH_TOKENS)].map((match) => (match[2] === undefined ? match[1]! : Number(match[2])));
  const segments: (string | number)[] = [];
  let entity: TmEntityDescriptor | undefined = descriptor;
  for (let at = 0; at < tokens.length; at++) {
    const token = tokens[at]!;
    if (typeof token === 'number' || entity === undefined) {
      return null;
    }
    // --- A child collection takes the row index that follows it, and the row's entity ---
    const child = entity.child(token);
    const index = tokens[at + 1];
    if (child !== undefined) {
      if (typeof index !== 'number') {
        return null;
      }
      segments.push(child.json, index);
      entity = descriptorOf(entities, child.entity);
      at++;
      continue;
    }
    // --- A scalar, or a navigation's key, ends the path ---
    const property = propertyOf(entity, token);
    if (property === undefined || at !== tokens.length - 1) {
      return null;
    }
    segments.push(property.json);
    entity = undefined;
  }
  return segments.length > 0 && entity === undefined ? segments : null;
}

/**
 * The property a member name names: the scalar itself, a navigation's key,
 * or the first slot of a multilingual group.
 *
 * @param entity - The entity.
 * @param name - The member's name, such as `Amount`, `Currency` or the group `Name`.
 * @returns The property, or `undefined`.
 */
function propertyOf(entity: TmEntityDescriptor, name: string): TmPropertyDescriptor | undefined {
  const navigation = entity.navigation(name);
  return (
    entity.property(name) ??
    (navigation === undefined
      ? entity.properties.find(({ multilingual }) => multilingual?.group === name && multilingual.slot === 1)
      : entity.property(navigation.foreignKey))
  );
}

/**
 * An entity's descriptor, or `undefined` for one the metadata lacks.
 *
 * @param entities - The entities.
 * @param name - The entity's name.
 * @returns The descriptor.
 */
function descriptorOf(entities: TmEntities, name: string): TmEntityDescriptor | undefined {
  try {
    return untracked(() => entities.get(name));
  } catch {
    return undefined;
  }
}

/**
 * The node segments reach in a form, only when it holds every one.
 *
 * @param tree - The form.
 * @param segments - Json names and row indices.
 * @returns The node, or `undefined`.
 */
function nodeAt(tree: FieldTree<unknown>, segments: readonly (string | number)[]): FieldTree<unknown> | undefined {
  let node: FieldTree<unknown> | undefined = tree;
  for (const segment of segments) {
    node = (node as unknown as Readonly<Record<string | number, FieldTree<unknown> | undefined>>)[segment];
    if (node === undefined) {
      return undefined;
    }
  }
  return node;
}
