// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, DestroyRef, effect, type EnvironmentInjector, untracked } from '@angular/core';
import type { FieldState, FieldTree } from '@angular/forms/signals';
import { Router } from '@angular/router';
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
  TmUrls,
  type TmVisibleData,
} from '@tellma/core';

import type { TmDetailsController } from './tm-details-controller';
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
 * @returns The context, as registered.
 */
export function ɵtmDetailsPageContext<T>(host: TmDetailsController<T>, contexts: TmPageContexts, lifetime: EnvironmentInjector, editing: boolean): TmPageContext {
  const source = untracked(host.source);
  const picker = host.picker !== null;
  const settings = source.kind === 'settings';
  const context: TmPageContext = {
    kind: source.kind,
    ...(!settings && { entity: source.entity }),
    routeTemplate: picker ? 'picker:details' : templateOf(lifetime, contexts),
    ...(picker && { overlay: true }),
    title: computed(() => host.title().text),
    status: host.status,
    state: computed(() => stateOf(host)),
    ...(!settings && { visible: computed(() => visibleOf(host.record())) }),
    ...(editing && { form: formOf(host, lifetime) }),
    errors: computed(() => errorsOf(host)),
    actions: computed(() => []),
  };
  contexts.register(context, lifetime.get(DestroyRef));
  return context;
}

/**
 * The routed page's template, such as `/:t/customers/:id`: the route the
 * page opens on, as the route table names it, else the route host's own.
 *
 * @param injector - The app's injector.
 * @param contexts - The page contexts, whose routed one the route host registered.
 * @returns The template.
 */
function templateOf(injector: EnvironmentInjector, contexts: TmPageContexts): string {
  const router = injector.get(Router);
  // The page's URL as it opens: the navigation's own while it runs.
  const opening = router.currentNavigation()?.finalUrl;
  const url = opening === undefined ? router.url : router.serializeUrl(opening);
  return injector.get(TmUrls).describe(url)?.template ?? untracked(contexts.current)?.routeTemplate ?? '';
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
  const field = (record: TmDetailsRecordState<T>, path: string, labelKey: string, label: string, editable: boolean | null): TmFormField => {
    const state = stateAt(record, path, entities);
    return {
      path,
      labelKey,
      label,
      value: (state?.value() ?? null) as TmJson,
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
      listed.push(field(record, path, ref.labelKey, ref.label(), ref.editable()));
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
      if (record === null || untracked(record.mode) === 'view') {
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
  const segments = segmentsOf(record.descriptor, path, entities);
  return segments === null ? undefined : nodeAt(record.form as FieldTree<unknown>, segments)?.();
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
 * The property a member name names: the scalar itself, or a navigation's key.
 *
 * @param entity - The entity.
 * @param name - The member's name, such as `Amount` or `Currency`.
 * @returns The property, or `undefined`.
 */
function propertyOf(entity: TmEntityDescriptor, name: string): TmPropertyDescriptor | undefined {
  const navigation = entity.navigation(name);
  return entity.property(name) ?? (navigation === undefined ? undefined : entity.property(navigation.foreignKey));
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
