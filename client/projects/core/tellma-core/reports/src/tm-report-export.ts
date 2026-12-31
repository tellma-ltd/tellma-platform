// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT } from '@angular/common';
import { untracked, type DestroyRef, type Injector } from '@angular/core';
import { TmApi, TmApiError, TmTelemetry, type TmDownload, type TmJsonObject, type TmReportKind } from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { ɵtmByteSize } from '@tellma/core/entity';
import { TmErrorPresenter } from '@tellma/core/errors';

import { ɵtmReportOutputStrings } from './tm-report-output-strings';

// Export to Excel (spec 0034 §9): the shown result's workbook, with its
// effective arguments. A list or a summary whose shown count is capped
// starts in the background at once, unless it is a coded report whose
// export is Custom, which has no background path. Anything else downloads
// in the tab under a sticky "Exporting…" toast with its progress and
// Cancel, which leaving also does, and saves under the server's file name.
// A download over the server's row limit starts the same body in the
// background, once, when the server names that route as its remedy; a
// pivot or a chart always fits, and a Custom export's 413 names none. Any
// other failure goes to the error presenter. It loads on the first export,
// so the entry point's first chunk carries none of it.

/** What an export sends and how it may run. Internal: the host builds it from the shown result. */
export interface ɵTmReportExportRun {
  /** An injector that reaches the app's services. */
  readonly injector: Injector;
  /** The host's end, which aborts the download. */
  readonly destroyRef: DestroyRef;
  /** The request: the report, the shown result's effective arguments, the dashboard. */
  readonly body: TmJsonObject;
  /** The report's kind, when known. */
  readonly kind: TmReportKind | undefined;
  /** Whether the shown count stopped at its cap, so the rows are known to be many. */
  readonly capped: boolean;
  /** Whether it is a coded report whose own export streams the file, with no background path. */
  readonly custom: boolean;
  /** The report's root entity, which a failure's message names. */
  readonly entity: string | undefined;
}

/** How an export ran and ended, as `tm.report.export` records them. */
type TmExportMode = 'sync' | 'background';

/** The row limit's code, which a 413 names as its `limit`. */
const ROW_LIMIT = 'Excel.Export.RowLimitExceeded';

/** The operation a 413 names as its `remedy` when the background export takes the same body. */
const REMEDY = 'export/start';

/** How long a saved file's object URL lives, so the browser has read it before it goes. */
const REVOKE_AFTER_MS = 60_000;

/**
 * Exports a report's shown result. Internal: the host's `export()` calls it.
 *
 * @param run - What it sends and how it may run.
 * @returns A promise that settles once the file is saved, the background export started, or the failure presented.
 */
export async function ɵtmReportExport(run: ɵTmReportExportRun): Promise<void> {
  // The user may have left while this code loaded: leaving cancels an export, so none starts.
  if (run.destroyRef.destroyed) {
    return;
  }
  const { injector, body } = run;
  const api = injector.get(TmApi);
  // Only a list or a summary pages, so only they ever need the background route.
  const pages = run.kind === 'List' || run.kind === 'Summary';
  let mode: TmExportMode = pages && run.capped && !run.custom ? 'background' : 'sync';
  const record = (outcome: 'ok' | 'cancelled' | 'error'): void =>
    injector.get(TmTelemetry).event('tm.report.export', { kind: run.kind === undefined ? 'unknown' : run.kind.toLowerCase(), mode, outcome });

  // --- In the background: one start, and the toast that tracks its job ---
  const start = async (): Promise<void> => {
    mode = 'background';
    const accepted = await api.write<{ readonly jobId: number }>('reports/export/start', body);
    injector.get(TmOutcomeToasts).jobStarted(accepted.jobId);
    record('ok');
  };

  try {
    if (mode === 'background') {
      return await start();
    }

    // --- In the tab: the download under a sticky toast with its progress, which Cancel and leaving abort ---
    const controller = new AbortController();
    const stop = run.destroyRef.onDestroy(() => controller.abort());
    const toast = injector.get(TmOutcomeToasts).exporting(() => controller.abort());
    const localization = ɵtmReportOutputStrings(injector);
    let file: TmDownload;
    try {
      file = await api.download('reports/export', body, {
        signal: controller.signal,
        onProgress: (bytes) =>
          toast.update({ detail: localization.ɵtext('tm.reportOutput.received', { size: ɵtmByteSize(bytes, untracked(localization.locale)) })() }),
      });
    } catch (error) {
      // Over the row limit, which a count the result did not cap lets through: the same body in the background, once.
      if (pages && !run.custom && error instanceof TmApiError && error.kind === 'limit' && remedied(error)) {
        return await start();
      }
      throw error;
    } finally {
      toast.close();
      stop();
    }
    save(injector, file);
    record('ok');
  } catch (error) {
    if (!(error instanceof TmApiError)) {
      record('error');
      throw error;
    }
    if (error.kind === 'cancelled') {
      // Cancel, or the host was left: nothing to say.
      record('cancelled');
      return;
    }
    record('error');
    // The tab's download only reads; a background start may have started its job.
    await injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: run.entity, mutation: mode === 'background' });
  }
}

/**
 * Whether a 413 is the row limit with the background export as its remedy.
 * A coded report's own export names none, and any other remedy is one this
 * export does not know, so either refusal is presented.
 *
 * @param error - The refusal.
 * @returns Whether the background export may take the same body.
 */
function remedied(error: TmApiError): boolean {
  const args = error.problem?.['arguments'];
  const named: TmJsonObject = args !== null && typeof args === 'object' && !Array.isArray(args) ? (args as TmJsonObject) : {};
  return named['limit'] === ROW_LIMIT && named['remedy'] === REMEDY;
}

/**
 * Saves a downloaded file under the server's name, through an object URL
 * that a hidden link opens.
 *
 * @param injector - An injector that reaches the document.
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
