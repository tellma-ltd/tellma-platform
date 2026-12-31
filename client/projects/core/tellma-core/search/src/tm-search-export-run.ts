// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DestroyRef, DOCUMENT, EnvironmentInjector, type Injector, untracked } from '@angular/core';
import {
  type TmActionResult,
  TmApi,
  TmApiError,
  type TmDownload,
  type TmId,
  type TmJsonObject,
  TmLocalization,
  type TmSearchContext,
  TmTelemetry,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { ɵtmByteSize } from '@tellma/core/entity';

import { TM_SEARCH_EXPRESSION_LABEL, tmSearchIsExpression } from './tm-search-model';
import type { TmSearchRequest } from './tm-search-request';

// An export as it runs (spec 0030 §13.2, spec 0019 §2.1, §2.3), loaded the
// first time the page exports, so neither the route nor the Export
// controls' chunk carries it. The grid's export sends the columns on screen
// as the grid shows them (each column's key, and its header without the
// zone suffix; image columns left out); the export for import sends every
// editable column and every child collection; the template is the export
// for import of no rows. The rows are the query on screen (its leaves,
// named filters, text, order and inactive flag, with no paging) or the
// selected ids with the order. An export by query whose count is capped
// starts in the background at once; any other downloads in the tab under a
// sticky Exporting… toast with its progress and Cancel, which leaving the
// page also does, and saves under the server's file name. A download over
// the server's row limit starts the same body in the background, once,
// when the server names that export's own background start as its remedy.
// A child sheet over its cap, which is the same on both routes, has none,
// and any other remedy is one this export does not know: both are shown.

/** Which file an export writes: the grid as shown, the editable shape for a re-import, or that shape's template with no rows. Internal. */
export type ɵTmSearchExportKind = 'grid' | 'for-import' | 'template';

/** What an export reads from the search page. Internal: the Export controls build it over the search host. */
export interface ɵTmSearchExportHost {
  /** The search host's injector, whose end aborts a download. */
  readonly injector: Injector;
  /** The page's context: the entity, the shown columns and whether the count is capped. */
  readonly context: TmSearchContext;
  /** The rows request of the query on screen; `null` while the query reads nothing. */
  readonly request: TmSearchRequest | null;
  /** The resource segment the page reads, such as `customers`. */
  readonly segment: string;
}

/** How an export ended, as `tm.search.export` records it. */
type TmExportOutcome = 'ok' | 'cancelled' | 'error';

/** The members of the rows request an export by query sends again: its clauses, never its paging or its select. */
const CLAUSES = ['filters', 'namedFilters', 'search', 'orderBy'] as const;

/** The longest header the server takes. */
const MAX_HEADER = 255;

/** How long a saved file's object URL lives, so the browser has read it before it goes. */
const REVOKE_AFTER_MS = 60_000;

/** The row limit's code, which a 413 names as its `limit`. */
const ROW_LIMIT = 'Excel.Export.RowLimitExceeded';

/**
 * Runs an export. Internal: the `search.export` page action calls it.
 *
 * @param host - What the export reads from the page.
 * @param kind - Which file.
 * @param scope - Over which rows, as invoked: the query, or the selection.
 * @param ids - The selected rows for an export over them; `null` for the query and for the template.
 * @returns How it ended.
 * @throws The failure, when it is not an API error.
 */
export async function ɵtmSearchExport(
  host: ɵTmSearchExportHost,
  kind: ɵTmSearchExportKind,
  scope: 'query' | 'selection',
  ids: readonly TmId[] | null,
): Promise<TmActionResult> {
  const { injector, context, segment } = host;
  const api = injector.get(TmApi);
  const operation = kind === 'grid' ? 'export' : 'export-for-import';
  const route = `${segment}/${operation}`;
  const body = bodyOf(host, kind, ids);
  // An export by query over a capped count runs in the background from the start; the template never does.
  let mode: 'sync' | 'background' = ids === null && kind !== 'template' && untracked(context.totalIsLowerBound) ? 'background' : 'sync';
  const record = (outcome: TmExportOutcome): void =>
    injector.get(TmTelemetry).event('tm.search.export', { kind, scope: kind === 'template' ? 'query' : scope, mode, outcome });

  try {
    if (mode === 'background') {
      return await start(host, route, body, record);
    }

    // --- In the tab: the download under a sticky toast with its progress, which Cancel and leaving the page abort ---
    const controller = new AbortController();
    const stop = injector.get(DestroyRef).onDestroy(() => controller.abort());
    const toast = injector.get(TmOutcomeToasts).exporting(() => controller.abort());
    const l10n = injector.get(TmLocalization);
    let file: TmDownload;
    try {
      file = await api.download(route, body, {
        signal: controller.signal,
        onProgress: (bytes) => toast.update({ detail: l10n.ɵtext('tm.searchTransfer.received', { size: ɵtmByteSize(bytes, untracked(l10n.locale)) })() }),
      });
    } catch (error) {
      // Over the server's row limit, which a stale or unknown count lets through: the same body in the background, once, when the server names that start the remedy.
      if (kind !== 'template' && error instanceof TmApiError && error.kind === 'limit' && remedied(error, `${operation}/start`)) {
        mode = 'background';
        return await start(host, route, body, record);
      }
      throw error;
    } finally {
      toast.close();
      stop();
    }
    save(injector, file);
    record('ok');
    return { outcome: 'done' };
  } catch (error) {
    if (!(error instanceof TmApiError)) {
      throw error;
    }
    if (error.kind === 'cancelled') {
      // Cancel, or the page was left: nothing to say.
      record('cancelled');
      return { outcome: 'cancelled' };
    }
    record('error');
    // The tab's download only reads; a background start may have started its job.
    void present(injector, error, context.descriptor.name, mode === 'background');
    return { outcome: 'failed', error };
  }
}

/**
 * Starts an export in the background: the start route's 202 names the job,
 * which a toast offers to track; the file arrives with its notification.
 *
 * @param host - What the export reads from the page.
 * @param route - The synchronous route, whose `/start` the body goes to.
 * @param body - The request.
 * @param record - Records the outcome.
 * @returns How it ended.
 */
async function start(host: ɵTmSearchExportHost, route: string, body: TmJsonObject, record: (outcome: TmExportOutcome) => void): Promise<TmActionResult> {
  const accepted = await host.injector.get(TmApi).write<{ readonly jobId: number }>(`${route}/start`, body);
  host.injector.get(TmOutcomeToasts).jobStarted(accepted.jobId);
  record('ok');
  return { outcome: 'done', data: { jobId: accepted.jobId } };
}

/**
 * An export's request: the rows (none for the template, the selected ids
 * with the order, or the query's clauses with its inactive flag), and for
 * the grid's export the columns on screen.
 *
 * @param host - What the export reads from the page.
 * @param kind - Which file.
 * @param ids - The selected rows; `null` for the query and for the template.
 * @returns The body.
 */
function bodyOf(host: ɵTmSearchExportHost, kind: ɵTmSearchExportKind, ids: readonly TmId[] | null): TmJsonObject {
  if (kind === 'template') {
    return { ids: [] };
  }
  const query = host.request?.body ?? {};
  // The server takes ids or clauses, never both, so a selection sends its order alone.
  const rows: TmJsonObject =
    ids === null
      ? {
          ...Object.fromEntries(CLAUSES.filter((key) => query[key] !== undefined).map((key) => [key, query[key]!])),
          ...(query['includeInactive'] === true && { includeInactive: true }),
        }
      : { ids: [...ids], ...(query['orderBy'] !== undefined && { orderBy: query['orderBy'] }) };
  if (kind === 'for-import') {
    // Every editable column and every child collection.
    return rows;
  }
  const columns = untracked(host.context.plan).columns.flatMap((column) => {
    if (column.kind === 'image') {
      return [];
    }
    // A user's expression column is headed by its expression, as the grid heads it; the zone suffix is the grid's alone.
    const expression = tmSearchIsExpression(column.input) && column.input.labelKey === TM_SEARCH_EXPRESSION_LABEL;
    const header = (expression ? column.key : untracked(column.label)).slice(0, MAX_HEADER);
    return [{ expression: column.key, header }];
  });
  return { columns, ...rows };
}

/**
 * Whether a 413 is the row limit with the export's own background start as
 * its remedy: the parent sheet over the tab's cap, which the background
 * export's larger one takes. A child sheet's cap is the same on both
 * routes, so the server names no remedy for it, and the background could
 * only fail the same way.
 *
 * @param error - The refusal.
 * @param remedy - The operation that takes the same body in the background.
 * @returns Whether the background export may take the same body.
 */
function remedied(error: TmApiError, remedy: string): boolean {
  const args = error.problem?.['arguments'];
  const named: TmJsonObject = args !== null && typeof args === 'object' && !Array.isArray(args) ? (args as TmJsonObject) : {};
  return named['limit'] === ROW_LIMIT && named['remedy'] === remedy;
}

/**
 * Saves a downloaded file under the server's name, through an object URL
 * that a link opens.
 *
 * @param injector - The search host's injector.
 * @param file - The file.
 */
function save(injector: Injector, file: TmDownload): void {
  const document = injector.get(DOCUMENT);
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the URL after the click returns, so it lives a while.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

/**
 * Shows an export's failure through the error presenter, loaded on first use.
 *
 * @param injector - The search host's injector.
 * @param error - The failure.
 * @param entity - The entity exported.
 * @param mutation - Whether the call may have started a job, rather than only read.
 */
async function present(injector: Injector, error: TmApiError, entity: string, mutation: boolean): Promise<void> {
  const { TmErrorPresenter } = await import('@tellma/core/errors');
  await injector.get(EnvironmentInjector).get(TmErrorPresenter).present(error, { kind: 'action', entity, mutation });
}
