// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmApiError } from '@tellma/core';

// Whether a failed save may have gone through (spec 0031 §8.6). A save sent
// twice can write a record twice, so Try again is offered only for a failure
// that proves nothing committed. The details page's save reads the verdict
// for its draft, and the error presenter for its words, so both agree. The
// server answers an action's or a delete's write with the same codes, so the
// presenter and the action dialog ask the same of those (spec 0024 §11).

/**
 * The codes of a 5xx answer that prove the save committed nothing: the
 * database's retries ran out, what the save was judged by moved, the tenant
 * or the catalog is not ready, or the request timed out before its write was
 * sent.
 */
const NOTHING_COMMITTED = /^(dependency-unavailable|stale-context|tenant-schema-behind|catalog-unavailable|timeout)$/;

/**
 * Whether a save's failure leaves open that the save went through: its
 * answer was lost or unreadable, or the server could not tell or did not
 * say. A refusal (a 4xx the server worded) and the server's codes for work
 * it never wrote prove that nothing committed. An action's or a delete's
 * write is judged the same way. Internal.
 *
 * @param error - The failure of the save, or of another write.
 * @returns Whether the write may have committed.
 */
export function ɵtmSaveMayHaveCommitted(error: TmApiError): boolean {
  if (error.kind === 'offline') {
    return error.code === 'outcome-unknown';
  }
  if (error.kind !== 'unavailable' && error.kind !== 'server') {
    return false;
  }
  // An answer from outside the app, such as a gateway's page, says nothing of the save, whatever its status.
  const refused = error.status >= 400 && error.status < 500 && error.code !== 'unexpected-response';
  return !refused && !NOTHING_COMMITTED.test(error.code);
}
