// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Injector, runInInjectionContext, untracked } from '@angular/core';
import {
  type TmActionResult,
  TmApi,
  TmApiError,
  TmDisplayNames,
  type TmEntityActionDescriptor,
  type TmId,
  type TmJson,
  type TmJsonObject,
  TmLocalization,
  type TmSearchContext,
  type TmSearchPageActionDeclaration,
  TmTelemetry,
  TmUrls,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmConfirmations, TmEntityActions } from '@tellma/core/entity';
import { TmPageState } from '@tellma/core/memory';
import { TmErrorDialog } from '@tellma/core-ui/error-dialog';

// A bulk action as it runs (spec 0030 §12.3), loaded the first time the
// selection bar's Actions menu runs one, so neither the route nor the bar's
// own chunk carries it. Every bulk action takes the same steps: the write
// over the selected rows through the server's warnings (spec 0031 §9.3),
// whose dialog offers to continue without the rows a warning names and
// whose decline changes nothing; on success the selection clears, the
// entity's lists are marked stale, the page reads again and a polite
// announcement counts the rows, with no toast; on failure the selection
// stays, and a 404 or a 422 `Fk.InUse` (all-or-nothing, spec 0015 §10.1)
// lists the affected rows by their display names, while any other failure
// goes to the error presenter, after the page settles as on success when the
// action committed and only its result was lost, so the selection never
// offers to run it again. An entity action with arguments opens its
// dialog instead (spec 0031 §10.4). A declared page action over the
// selection runs in the host's injection context and refreshes the page
// itself, and announces nothing: the page shows the change; it marks the
// entity's remembered pages stale like every other bulk action.

/** What a bulk action reads from the selection bar and asks of it. Internal: the selection bar builds it over the search host. */
export interface ɵTmSearchBulkHost {
  /** The search host's injector, whose injection context a declared action runs in. */
  readonly injector: Injector;
  /** The page's context: the entity, the selection and its change, and the refresh. */
  readonly context: TmSearchContext;
  /**
   * Speaks a message in the polite live region.
   *
   * @param message - The message.
   */
  speak(message: string): void;
  /** Moves focus to the results, once the selection bar has left with the selection. */
  settled(): void;
}

/** The write a bulk action sends: one of the built-in ones, an entity action, or a declared page action. Internal. */
export type ɵTmSearchBulkRequest =
  | { readonly kind: 'write'; readonly verb: 'activate' | 'deactivate' | 'delete' | 'delete-with-descendants' }
  | { readonly kind: 'entity'; readonly action: TmEntityActionDescriptor; readonly args?: TmJsonObject }
  | { readonly kind: 'page'; readonly declared: TmSearchPageActionDeclaration };

/** How a bulk action ended, as `tm.search.bulk` records it. */
type TmBulkOutcome = 'ok' | 'declined' | 'dismissed' | 'not-found' | 'in-use' | 'error';

/** What a built-in write announces on success, by its verb. */
const ANNOUNCED = { activate: 'activated', deactivate: 'deactivated', delete: 'deleted', 'delete-with-descendants': 'deleted' } as const;

/** A validation error's path at a row of the request's `ids`, holding the row's index. */
const ROW_PATH = /^ids\[(\d+)\]$/i;

/**
 * Runs a bulk action over the selected rows. Internal: the selection bar's
 * page actions call it.
 *
 * @param host - The selection bar's host.
 * @param id - The page action's id, which the telemetry names.
 * @param request - What the action writes.
 * @param ids - The selected rows.
 * @returns How the action ended.
 * @throws The failure, when it is not an API error.
 */
export async function ɵtmSearchBulkRun(host: ɵTmSearchBulkHost, id: string, request: ɵTmSearchBulkRequest, ids: readonly TmId[]): Promise<TmActionResult> {
  const { injector, context } = host;
  const l10n = injector.get(TmLocalization);
  const descriptor = context.descriptor;
  const entity = descriptor.name;
  // The rows of the last send, after any the user left out, so a row error's index can be placed.
  let sent = ids;
  const track = (outcome: TmBulkOutcome): void => record(injector, id, ids.length, outcome);
  let message: string | null = null;
  let data: TmJson | undefined;

  try {
    if (request.kind === 'entity') {
      // --- An entity action: at once when it takes no arguments, else in its dialog, which has its own warnings loop ---
      const { action, args } = request;
      const outcome = await injector
        .get(TmEntityActions)
        .dialog(entity, action.name, ids, { returnEntities: false, ...(args !== undefined && { arguments: args }), ɵsent: (rows) => (sent = rows) });
      if (outcome === null || outcome.kind === 'declined') {
        track(outcome === null ? 'dismissed' : 'declined');
        return { outcome: 'cancelled' };
      }
      if (outcome.kind === 'job') {
        // A background job says so in its toast, which tracks it; the rows change later.
        injector.get(TmOutcomeToasts).jobStarted(outcome.jobId);
        data = { jobId: outcome.jobId };
      } else {
        message = l10n.ɵtext('tm.searchBulk.ran', { n: sent.length, action: untracked(action.label) })();
        data = outcome.kind === 'own' ? outcome.result : undefined;
      }
    } else {
      // --- A built-in write or a declared action: sent again with each warning the user confirms, over the rows kept ---
      const api = injector.get(TmApi);
      const answer = await injector.get(TmConfirmations).run(
        async ({ confirmations, skip }) => {
          sent = skip.length === 0 ? ids : ids.filter((row) => !skip.some((skipped) => String(skipped) === String(row)));
          if (request.kind === 'page') {
            await runInInjectionContext(injector, () => request.declared.run(context, sent, confirmations));
          } else {
            const deletes = request.verb.startsWith('delete');
            const body = deletes ? { ids: [...sent] } : { ids: [...sent], returnEntities: false };
            await api.write(`${descriptor.segment}/${request.verb}`, body, { confirmations });
          }
          return true;
        },
        { entity, ids },
      );
      if (answer === null) {
        // A decline changes nothing and shows nothing; the selection stays.
        track('declined');
        return { outcome: 'cancelled' };
      }
      if (request.kind === 'write') {
        message = l10n.ɵtext(`tm.searchBulk.${ANNOUNCED[request.verb]}`, { n: sent.length })();
      }
    }
  } catch (error) {
    const result = failed(injector, entity, sent, error, request.kind !== 'entity' || request.action.mutation, track);
    if (error instanceof TmApiError && error.code === 'committed-result-lost') {
      settle(host, true);
      host.settled();
    }
    return result;
  }

  // --- Success; a declared action refreshes what it changes itself ---
  settle(host, request.kind !== 'page');
  if (message !== null) {
    host.speak(message);
  }
  host.settled();
  track('ok');
  return data === undefined ? { outcome: 'done' } : { outcome: 'done', data };
}

/**
 * Settles the page once the rows changed: the selection clears and the bar
 * leaves with it, the entity's remembered pages turn stale, and this page
 * reads again.
 *
 * @param host - The selection bar's host.
 * @param refresh - Whether the page reads again.
 */
function settle({ injector, context }: ɵTmSearchBulkHost, refresh: boolean): void {
  context.select([], 'replace');
  const tenantId = injector.get(TmUrls).tenantId();
  if (tenantId !== null) {
    injector.get(TmPageState).markStale({ tenantId, entity: context.descriptor.name });
  }
  if (refresh) {
    context.refresh();
  }
}

/**
 * Answers a failed bulk action; the selection stays. A 404 or a 422
 * `Fk.InUse` at rows of the request lists those rows by their display
 * names; any other API error goes to the error presenter.
 *
 * @param injector - The host's injector.
 * @param entity - The entity's name.
 * @param sent - The rows of the last send.
 * @param error - The failure.
 * @param mutation - Whether the action may write.
 * @param track - Records how the action ended.
 * @returns The dispatcher's result.
 * @throws The failure, when it is not an API error.
 */
function failed(
  injector: Injector,
  entity: string,
  sent: readonly TmId[],
  error: unknown,
  mutation: boolean,
  track: (outcome: TmBulkOutcome) => void,
): TmActionResult {
  if (!(error instanceof TmApiError)) {
    throw error;
  }
  if (error.kind === 'not-found') {
    // The problem names the ids gone or hidden; a problem that names none stands for every row sent.
    const named = error.problem?.['arguments'];
    const listed = named !== null && typeof named === 'object' && !Array.isArray(named) ? (named as TmJsonObject)['ids'] : undefined;
    const keys = new Set(Array.isArray(listed) ? listed.map(String) : []);
    const rows = keys.size === 0 ? sent : sent.filter((row) => keys.has(String(row)));
    void list(injector, entity, error, rows.length === 0 ? sent : rows, 'notFound');
    track('not-found');
    return { outcome: 'failed', error };
  }
  if (error.kind === 'validation') {
    // Each `Fk.InUse` sits at the request's `ids[i]`, the row another record uses.
    const errors = error.problem?.['errors'];
    const used = (Array.isArray(errors) ? errors : []).flatMap((item) => {
      const entry: TmJsonObject = item !== null && typeof item === 'object' && !Array.isArray(item) ? (item as TmJsonObject) : {};
      const at = entry['code'] === 'Fk.InUse' && typeof entry['path'] === 'string' ? ROW_PATH.exec(entry['path']) : null;
      const row = at === null ? undefined : sent[Number(at[1])];
      return row === undefined ? [] : [row];
    });
    if (used.length > 0) {
      void list(injector, entity, error, [...new Set(used)], 'inUse');
      track('in-use');
      return { outcome: 'failed', error };
    }
  }
  void present(injector, error, entity, mutation);
  track('error');
  return { outcome: 'failed', error };
}

/**
 * Shows an all-or-nothing refusal in the error dialog: what happened, and
 * the affected rows by their display names, or by id while a name is not
 * known.
 *
 * @param injector - The host's injector.
 * @param entity - The entity's name.
 * @param error - The refusal.
 * @param rows - The affected rows.
 * @param kind - Which refusal: rows gone or hidden, or rows in use.
 */
async function list(injector: Injector, entity: string, error: TmApiError, rows: readonly TmId[], kind: 'notFound' | 'inUse'): Promise<void> {
  const l10n = injector.get(TmLocalization);
  const names = injector.get(TmDisplayNames);
  await injector.get(TmErrorDialog).show({
    title: l10n.ɵtext(`tm.searchBulk.${kind}`, { n: rows.length })(),
    message: l10n.ɵtext(`tm.searchBulk.${kind}Message`)(),
    items: rows.map((row) => untracked(names.label(entity, row)) ?? String(row)),
    ...(error.traceId !== '' && { reference: error.traceId }),
  });
}

/**
 * Shows a bulk action's failure through the error presenter, loaded on first use.
 *
 * @param injector - The host's injector.
 * @param error - The failure.
 * @param entity - The entity the action ran on.
 * @param mutation - Whether the action may write.
 */
async function present(injector: Injector, error: TmApiError, entity: string, mutation: boolean): Promise<void> {
  const { TmErrorPresenter } = await import('@tellma/core/errors');
  await injector.get(TmErrorPresenter).present(error, { kind: 'action', entity, mutation });
}

/**
 * Records how a bulk action ended, with the selection's size in buckets.
 *
 * @param injector - The host's injector.
 * @param id - The page action's id.
 * @param count - How many rows were selected.
 * @param outcome - How it ended.
 */
function record(injector: Injector, id: string, count: number, outcome: TmBulkOutcome): void {
  const size = count === 1 ? '1' : count <= 10 ? '2-10' : count <= 100 ? '11-100' : '101+';
  // A property value holds at most 64 characters; an action id rarely reaches it.
  injector.get(TmTelemetry).event('tm.search.bulk', { action: id.slice(0, 64), count: size, outcome });
}
