// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject } from '@angular/core';
import { TmApi, TmEntities, type TmId, type TmQueryRowSet, TmUrls, ɵTmClientMetadataStore } from '@tellma/core';

// The record that owns a job (spec 0028 §10.5): a handler that declares a
// result (`{ entity, via }`, spec 0020 §3.7) owns each of its jobs through
// one row of that entity, whose `via` navigation names the job. The bell's
// Review, the Jobs page's Review link, the notification open route of a
// failed or confirmation-waiting job and the job details page all open that
// row's page, and fall back to the job's own page without one. It lives
// here, beside the rows those surfaces render, so each of them reaches it
// without the others' chunks.

/** How long a lookup waits for the owner by default before it gives up. */
const OWNER_DEADLINE_MS = 2000;

/** The job whose owner is looked up: its id and its handler's key. */
export interface TmJobOwnerSource {
  /** The job's id. */
  readonly id: TmId;
  /** The job's handler's key, such as `core.import`. */
  readonly handlerKey: string;
}

/**
 * The page of the record that owns a job: the row of the handler's result
 * entity whose navigation to the job names it, inactive rows included, read
 * once. `null` when the handler names no routed result entity, when the row
 * cannot be read, or when the read outlasts its deadline, which aborts it.
 * Call it in an injection context.
 *
 * @param job - The job: its id and its handler's key.
 * @param signal - Ends the read, as the user's own navigation does.
 * @param deadlineMs - How long the read may take; `null` for no deadline beyond the signal.
 * @returns The owner's app URL, or `null`.
 *
 * @example
 * ```ts
 * const url = await runInInjectionContext(injector, () => tmJobOwner({ id: 4, handlerKey: 'core.import' }, signal));
 * ```
 */
export function tmJobOwner(job: TmJobOwnerSource, signal: AbortSignal, deadlineMs: number | null = OWNER_DEADLINE_MS): Promise<string | null> {
  const urls = inject(TmUrls);
  const result = inject(ɵTmClientMetadataStore)
    .current()
    ?.jobHandlers.find((candidate) => candidate.key === job.handlerKey)?.result;
  const summary = result && inject(TmEntities).summary(result.entity);
  if (!result || !summary?.segment) {
    return Promise.resolve(null);
  }
  return inject(TmApi)
    .read<{ readonly rows: TmQueryRowSet }>(
      `${summary.segment}/query`,
      {
        select: 'Id',
        filters: [`${result.via} = ${String(job.id)}`],
        take: 1,
        // An owner deactivated since still owns the job; the server ignores the flag on an entity that cannot be deactivated.
        includeInactive: true,
      },
      // The read ends at the deadline or with the caller's signal, whichever comes first; an aborted read rejects at once.
      { signal: deadlineMs === null ? signal : AbortSignal.any([signal, AbortSignal.timeout(deadlineMs)]) },
    )
    .then(
      (page) => {
        const id = page.rows.rows[0]?.[0];
        // No row, or its id: a number, or a long one's decimal text.
        return id === undefined ? null : urls.target(result.entity, id as TmId);
      },
      // Offline, aborted, or the row is not the user's to read.
      () => null,
    );
}
