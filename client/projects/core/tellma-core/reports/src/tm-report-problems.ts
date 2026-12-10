// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmApiError, TmJson, TmJsonObject } from '@tellma/core';

// What a failed run means to the report host (spec 0034 §3.3): each of the
// report's own states, read from the error's kind, its problem code and its
// items, or `other` for a failure the platform's error state presents.

/** The limits whose `413 limit-exceeded` shows "too much data". */
const TOO_MUCH = new Set(['Report.TooManyRows', 'Report.TooManyPoints', 'Report.TooManyCells', 'MaxTake']);

/** A failed calculation, as `422 Report.MeasureFailed` names it. */
export interface ɵTmReportMeasureFailure {
  /** Why it failed: `divide-by-zero`, `overflow`, or a reason the client does not know. */
  readonly reason: 'divide-by-zero' | 'overflow' | 'other';
  /** The failing measure's document pointer; empty when SQL raised the error. */
  readonly pointer: string;
  /** The row captions, outermost first; absent when SQL raised the error. */
  readonly row?: readonly (string | null)[];
  /** The column captions, outermost first; absent for a summary's totals row and for SQL. */
  readonly column?: readonly (string | null)[];
}

/** What a failed run means to the host. Internal. */
export type ɵTmReportProblem =
  | { readonly kind: 'waiting'; readonly keys: readonly string[]; readonly invalid: readonly string[] }
  | { readonly kind: 'too-much' }
  | { readonly kind: 'needs-fixing'; readonly developer: boolean }
  | { readonly kind: 'measure'; readonly failure: ɵTmReportMeasureFailure }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'other' };

/**
 * A JSON value as an object.
 *
 * @param value - The value.
 * @returns The object, or `null` for any other value.
 */
function objectOf(value: TmJson | undefined): TmJsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TmJsonObject) : null;
}

/**
 * A caption list as the server sends it.
 *
 * @param value - The list.
 * @returns The captions; `undefined` when the value is no list.
 */
function captionsOf(value: TmJson | undefined): readonly (string | null)[] | undefined {
  return Array.isArray(value) ? value.map((caption) => (caption === null ? null : String(caption))) : undefined;
}

/**
 * Reads what a failed run means to the report host.
 *
 * @param error - The failure.
 * @param named - Whether the run was a named inline report's, whose document only a developer can fix.
 * @returns The problem.
 */
export function ɵtmReportProblem(error: TmApiError, named: boolean): ɵTmReportProblem {
  switch (error.kind) {
    case 'cancelled':
      return { kind: 'cancelled' };
    case 'query-invalid':
      return { kind: 'needs-fixing', developer: false };
    case 'limit': {
      const limit = objectOf(error.problem?.['arguments'])?.['limit'];
      return typeof limit === 'string' && TOO_MUCH.has(limit) ? { kind: 'too-much' } : { kind: 'other' };
    }
    case 'validation': {
      // The problem's items, and the problem itself, which may carry the code and arguments directly.
      const listed = Array.isArray(error.problem?.['errors']) ? error.problem['errors'] : [];
      const items = [error.problem ?? null, ...listed].map(objectOf).filter((item) => item !== null);

      // --- A calculation that failed for some cell or rows ---
      const measure = items.find((item) => item['code'] === 'Report.MeasureFailed');
      if (measure !== undefined) {
        const args = objectOf(measure['arguments']) ?? {};
        const reason = args['reason'];
        return {
          kind: 'measure',
          failure: {
            reason: reason === 'divide-by-zero' || reason === 'overflow' ? reason : 'other',
            pointer: typeof args['pointer'] === 'string' ? args['pointer'] : '',
            row: captionsOf(args['row']),
            column: captionsOf(args['column']),
          },
        };
      }

      // --- A required argument missing, or one that does not convert: the waiting state. A stored or
      // inline report names it at `arguments.<Key>`; a coded report's route names its member's
      // camelCase name alone (spec 0033 §11.4), which the host matches to its key without case. ---
      const argument = items.filter((item) => item['code'] === 'Report.ArgumentRequired' || item['code'] === 'Report.ArgumentInvalid');
      if (argument.length > 0) {
        const keyOf = (item: TmJsonObject): string => {
          const path = typeof item['path'] === 'string' ? item['path'] : '';
          const key = objectOf(item['arguments'])?.['key'];
          return /^(?:arguments\.)?([A-Za-z_]\w*)$/i.exec(path)?.[1] ?? (typeof key === 'string' ? key : '');
        };
        const keys = argument.map(keyOf).filter((key) => key !== '');
        // The keys whose text did not convert: their fields show the error.
        const invalid = argument.filter((item) => item['code'] === 'Report.ArgumentInvalid').map(keyOf).filter((key) => key !== '');
        return { kind: 'waiting', keys, invalid };
      }

      // --- A named inline report's document no longer validates: a developer's bug ---
      if (named && items.some((item) => typeof item['path'] === 'string' && /^inline\.document(?:$|[./[])/i.test(item['path']))) {
        return { kind: 'needs-fixing', developer: true };
      }
      return { kind: 'other' };
    }
    default:
      return { kind: 'other' };
  }
}
