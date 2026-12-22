// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { effect, type Injector, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { TmBusyOverlay } from '@tellma/core-ui/busy-overlay';
import {
  type TmActionOrigin,
  type TmActionResult,
  TmApi,
  TmApiError,
  TmDisplayNames,
  TmEntities,
  type TmEntityActionDescriptor,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  TmTelemetry,
  TmUrls,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import {
  type TmConfirmationChoice,
  TmConfirmations,
  type TmEntitiesResult,
  type TmEntityActionOptions,
  type TmEntityActionOutcome,
  TmEntityActions,
} from '@tellma/core/entity';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';

import type { TmDetailsRecordState } from './tm-details-record';
import type { TmDetailsRecord } from './tm-details-source';

// The record's actions as they run (spec 0031 §10.2–§10.4), loaded the
// first time one is invoked, so neither the route nor the actions' own
// chunk carries them: delete, activate and deactivate, each one write
// through the confirmation loop under the busy overlay, and the entity's
// own actions through TmEntityActions, at once or in their dialog. Each
// answers its outcome: the record replaced by the write's read-back or read
// again, the lists marked stale, the deleted record's page left for its
// list, a background job's toast, or the error presenter; and each records
// its telemetry. The dispatcher has already asked a destructive action's
// confirmation, so the overlay of a write whose trigger closed shows at once.

/** What the record's actions read from their host and ask of it. Internal: the record's actions build it over the details host. */
export interface TmDetailsActionHost<T> {
  /** The app's injector, which outlives the page. */
  readonly injector: Injector;
  /** Whether the host is the routed details page, whose crumb leads to the entity's list. */
  readonly routed: boolean;
  /** The URL of the list the record belongs to, where the crumb leads: the one the page was opened from, else the entity's search page. */
  list(): string;
  /** Whether the page is gone. */
  destroyed(): boolean;
  /** The record on screen. */
  current(): TmDetailsRecordState<T> | null;
  /** Marks a write in flight, or its end, as the host's busy state. */
  busy(busy: boolean): void;
  /** Whether a read of the record is in flight, such as a refresh. */
  reading(): boolean;
  /** Reads the record again. */
  refresh(): void;
  /** Records a write's end: its failure, which the page context lists as the last write failure, or `null` for a success, which clears it. */
  wrote(failure: TmApiError | null): void;
}

/** How a record action ended, as `tm.details.action` records it. */
type TmDetailsActionOutcome = 'ok' | 'declined' | 'dismissed' | 'not-found' | 'error';

/** How an entity action was invoked, which decides its dialog's start and its overlay's. */
export interface TmDetailsActionInvocation {
  /** The page action's id, which the telemetry names. */
  readonly id: string;
  /** The invocation's arguments; the assistant's fill the action's dialog. */
  readonly args: TmJson;
  /** Who invoked it. */
  readonly origin: TmActionOrigin;
  /** Whether the overlay's scrim shows at once: the trigger is no longer on screen. */
  readonly immediate: boolean;
}

/**
 * Deletes the record: one write through the confirmation
 * loop under "Deleting…", shown at once since the dispatcher's question has
 * closed. Success marks the lists stale, forgets the record's snapshot,
 * replaces the page's URL with its list's and says "{Entity} deleted.". A
 * 404 reads the record again, whose answer shows the not-found state; any
 * other failure goes to the error presenter. Internal: the record's
 * actions call it.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param tree - Whether the record's descendants go with it.
 * @param id - The page action's id.
 * @returns How the action ended.
 */
export async function ɵtmDetailsDelete<T>(host: TmDetailsActionHost<T>, record: TmDetailsRecordState<T>, tree: boolean, id: string): Promise<TmActionResult> {
  const { injector } = host;
  const l10n = injector.get(TmLocalization);
  const entity = record.descriptor.name;
  const key = untracked(record.id)!;
  const route = `${record.descriptor.segment}/${tree ? 'delete-with-descendants' : 'delete'}`;
  const result = await write(host, record, id, route, { ids: [key] }, l10n.ɵtext('tm.detailsActions.deleting')(), true);
  if (!result.written) {
    return result.result;
  }
  // --- Gone: the lists refetch, the record's snapshot is forgotten, and its list replaces its page ---
  const urls = injector.get(TmUrls);
  markStale(injector, entity);
  injector.get(TmPageState).forget(tmPageStateKey(urls.details(entity, key)));
  // The page that leaves it remembers nothing of it either.
  record.ɵgone = true;
  host.wrote(null);
  track(injector, id, 'ok');
  if (host.routed && !host.destroyed() && host.current() === record) {
    // Nothing is dirty in view mode and the write has ended, so the leave guard lets the page go; spec 0031 §10.2
    // step 3: the crumb's target replaces the URL, the list the record was opened from when there is one.
    await injector.get(Router).navigateByUrl(host.list(), { replaceUrl: true });
  }
  // The list shows the row gone, so no toast: a polite announcement says it, after the list's own page has taken focus.
  void injector.get(LiveAnnouncer).announce(l10n.ɵtext('tm.detailsActions.deleted', { entity: injector.get(TmEntities).label(entity)() })(), 'polite');
  return { outcome: 'done' };
}

/**
 * Activates or deactivates the record: one write through
 * the confirmation loop under the overlay, shown at once since the menu
 * has closed; its read-back replaces the server copy, then the lists are
 * marked stale. Internal: the record's actions call it.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param activate - Whether it activates, else deactivates.
 * @param id - The page action's id.
 * @returns How the action ended.
 */
export async function ɵtmDetailsActivate<T>(
  host: TmDetailsActionHost<T>,
  record: TmDetailsRecordState<T>,
  activate: boolean,
  id: string,
): Promise<TmActionResult> {
  const { descriptor } = record;
  const route = `${descriptor.segment}/${activate ? 'activate' : 'deactivate'}`;
  const body = { ids: [untracked(record.id)!], returnEntities: true, include: [...descriptor.extras] };
  const result = await write<T, TmEntitiesResult>(host, record, id, route, body, undefined, false);
  if (!result.written) {
    return result.result;
  }
  adopt(host, record, result.value);
  markStale(host.injector, descriptor.name);
  host.wrote(null);
  track(host.injector, id, 'ok');
  return { outcome: 'done' };
}

/**
 * Runs one of the entity's own actions on the record: an
 * action with arguments or a declared dialog opens it, filled from the
 * assistant's arguments; any other runs at once under the overlay. An
 * `entities` outcome replaces the server copy, any other re-reads the
 * record, a background job toasts with Track, and the lists are marked
 * stale; a declined warning changes nothing. Internal: the record's
 * actions call it.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param action - The action.
 * @param invocation - The page action's id, the arguments, the origin and the overlay's start.
 * @returns How the action ended.
 */
export async function ɵtmDetailsEntityAction<T>(
  host: TmDetailsActionHost<T>,
  record: TmDetailsRecordState<T>,
  action: TmEntityActionDescriptor,
  invocation: TmDetailsActionInvocation,
): Promise<TmActionResult> {
  const { injector } = host;
  const { id, args, origin, immediate } = invocation;
  const entity = record.descriptor.name;
  const ids = [untracked(record.id)!];
  const actions = injector.get(TmEntityActions);
  const options: TmEntityActionOptions = { include: [...record.descriptor.extras], returnEntities: true, answered: answered(injector) };
  // An action with arguments, or a declared dialog, opens it; the dialog's own run shows the overlay.
  const dialog = action.declaration?.dialog !== undefined || action.arguments !== undefined || (action.fields?.length ?? 0) > 0;
  let outcome: TmEntityActionOutcome | null;
  try {
    if (dialog) {
      const filled = origin === 'assistant' && args !== null && typeof args === 'object' && !Array.isArray(args) ? (args as TmJsonObject) : undefined;
      // Spec 0031 §10.1: the dialog's write runs under the busy overlay, which the host's busy state
      // follows while the dialog is open, so the other actions, Edit and the leave guard see it.
      const overlay = injector.get(TmBusyOverlay);
      const follow = effect(() => host.busy(overlay.active()), { injector });
      try {
        outcome = await actions.dialog(entity, action.name, ids, { ...options, ...(filled && { arguments: filled }) });
      } finally {
        follow.destroy();
        host.busy(false);
      }
    } else {
      host.busy(true);
      try {
        outcome = await injector.get(TmBusyOverlay).run(actions.run(entity, action.name, ids, options), { immediate });
      } finally {
        host.busy(false);
      }
    }
  } catch (error) {
    return failed(host, record, id, error, false);
  }

  // --- The outcome: nothing on a dismissed dialog or a declined warning ---
  if (outcome === null) {
    track(injector, id, 'dismissed');
    return { outcome: 'cancelled' };
  }
  if (outcome.kind === 'declined') {
    track(injector, id, 'declined');
    return { outcome: 'cancelled' };
  }
  if (outcome.kind === 'entities') {
    adopt(host, record, outcome.result);
  } else if (!host.destroyed() && host.current() === record) {
    host.refresh();
  }
  if (outcome.kind === 'job') {
    injector.get(TmOutcomeToasts).jobStarted(outcome.jobId);
  }
  markStale(injector, entity);
  host.wrote(null);
  track(injector, id, 'ok');
  if (outcome.kind === 'own') {
    return { outcome: 'done', data: outcome.result };
  }
  return outcome.kind === 'job' ? { outcome: 'done', data: { jobId: outcome.jobId } } : { outcome: 'done' };
}

/** A record write's end: its answer, or the dispatcher's result when it did not complete. */
type TmWriteEnd<R> = { readonly written: true; readonly value: R } | { readonly written: false; readonly result: TmActionResult };

/**
 * Sends one of the record's writes through the confirmation loop under the
 * busy overlay, the host busy meanwhile, and answers a decline or a failure.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param id - The page action's id.
 * @param route - The write's route.
 * @param body - Its body.
 * @param label - What the overlay says, if anything.
 * @param deleting - Whether a 404 means the record is gone.
 * @returns The write's answer, or how the action ended.
 */
async function write<T, R = unknown>(
  host: TmDetailsActionHost<T>,
  record: TmDetailsRecordState<T>,
  id: string,
  route: string,
  body: TmJsonObject,
  label: string | undefined,
  deleting: boolean,
): Promise<TmWriteEnd<R>> {
  const { injector } = host;
  const api = injector.get(TmApi);
  const entity = record.descriptor.name;
  const ids = [untracked(record.id)!];
  const send = injector
    .get(TmConfirmations)
    // The answer is wrapped, since a write may answer nothing.
    .run(async ({ confirmations }) => ({ value: await api.write<R>(route, body, { confirmations }) }), { entity, ids, answered: answered(injector) });
  host.busy(true);
  let answer: { readonly value: R } | null;
  try {
    answer = await injector.get(TmBusyOverlay).run(send, { ...(label !== undefined && { label }), immediate: true });
  } catch (error) {
    return { written: false, result: failed(host, record, id, error, deleting) };
  } finally {
    host.busy(false);
  }
  if (answer === null) {
    track(injector, id, 'declined');
    return { written: false, result: { outcome: 'cancelled' } };
  }
  return { written: true, value: answer.value };
}

/**
 * Answers a failed action: a 404 on delete re-reads the record, whose
 * answer shows the not-found state; any other API error goes to the error
 * presenter, over the record read again when the action committed and only
 * its result was lost. Anything else is a fault the dispatcher reports.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param id - The page action's id.
 * @param error - The failure.
 * @param deleting - Whether a 404 means the record is gone.
 * @returns The dispatcher's result.
 * @throws The failure, when it is not an API error.
 */
function failed<T>(host: TmDetailsActionHost<T>, record: TmDetailsRecordState<T>, id: string, error: unknown, deleting: boolean): TmActionResult {
  if (!(error instanceof TmApiError)) {
    throw error;
  }
  const { injector } = host;
  const gone = deleting && error.kind === 'not-found';
  if (gone || error.code === 'committed-result-lost') {
    // Spec 0031 §10.2: gone already, or changed by an action whose result was lost. The lists refetch, and the
    // read's own 404 shows the not-found state with its way out.
    markStale(injector, record.descriptor.name);
    if (!host.destroyed() && host.current() === record) {
      host.refresh();
    }
  }
  if (gone) {
    track(injector, id, 'not-found');
    return { outcome: 'failed', error };
  }
  host.wrote(error);
  void present(injector, error, record.descriptor.name);
  track(injector, id, 'error');
  return { outcome: 'failed', error };
}

/**
 * Takes an action's read-back as the server copy, its `permissions` entry
 * included, while the record is still on screen in view mode; a read-back
 * that lost the record reads it again, and so does one that lands while a
 * read is in flight, whose answer may predate the write.
 *
 * @param host - The details host.
 * @param record - The record.
 * @param result - The read-back.
 */
function adopt<T>(host: TmDetailsActionHost<T>, record: TmDetailsRecordState<T>, result: TmEntitiesResult): void {
  if (host.destroyed() || host.current() !== record || untracked(record.mode) !== 'view') {
    return;
  }
  const [entity] = result.entities;
  if (entity === undefined) {
    // The write's read no longer sees the record: its own read says why.
    host.refresh();
    return;
  }
  const fresh: TmDetailsRecord<T> = { entity: entity as T, related: result.related ?? {}, extras: result.extras ?? {} };
  // The display names learn the read-back, as they learn a read's.
  const names = host.injector.get(TmDisplayNames);
  names.rememberRelated(fresh.related ?? {});
  names.remember(record.descriptor.name, [entity]);
  record.land(fresh);
  record.form().reset();
  if (host.reading()) {
    // A read sent before the write would land over the read-back; a newer read supersedes it.
    host.refresh();
  }
}

/**
 * Shows an action's failure through the error presenter, loaded on first use.
 *
 * @param injector - The app's injector.
 * @param error - The failure.
 * @param entity - The entity the action ran on.
 */
async function present(injector: Injector, error: TmApiError, entity: string): Promise<void> {
  const { TmErrorPresenter } = await import('@tellma/core/errors');
  await injector.get(TmErrorPresenter).present(error, { kind: 'action', entity });
}

/**
 * Marks the routed tenant's remembered lists of the entity stale, so they refetch on return.
 *
 * @param injector - The app's injector.
 * @param entity - The entity.
 */
function markStale(injector: Injector, entity: string): void {
  const tenantId = injector.get(TmUrls).tenantId();
  if (tenantId !== null) {
    injector.get(TmPageState).markStale({ tenantId, entity });
  }
}

/**
 * Records how a record action ended.
 *
 * @param injector - The app's injector.
 * @param id - The page action's id.
 * @param outcome - How it ended.
 */
function track(injector: Injector, id: string, outcome: TmDetailsActionOutcome): void {
  // A property value holds at most 64 characters; an action id rarely reaches it.
  injector.get(TmTelemetry).event('tm.details.action', { action: id.slice(0, 64), outcome });
}

/**
 * Records each answer to the server's warnings, by how many the dialog listed.
 *
 * @param injector - The app's injector.
 * @returns What the confirmation loop tells.
 */
function answered(injector: Injector): (answer: TmConfirmationChoice) => void {
  return ({ choice, warnings }) => injector.get(TmTelemetry).event('tm.details.confirm', { choice, warnings: warnings > 1 ? '2+' : '1' });
}
