// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmApiError, type TmApiErrorKind } from '@tellma/core';

import { ɵtmSaveMayHaveCommitted } from './tm-save-outcome';

// Which failures of a save leave open that it went through: a lost or
// unreadable answer, a gateway's page and a 5xx whose code proves nothing;
// and which prove that nothing committed.

describe('ɵtmSaveMayHaveCommitted', () => {
  it.each<[TmApiErrorKind, number, string]>([
    ['offline', 0, 'outcome-unknown'],
    ['unavailable', 503, 'commit-unknown'],
    ['server', 200, 'unexpected-response'],
    ['server', 502, 'unexpected-response'],
    ['server', 504, 'unexpected-response'],
    ['server', 408, 'unexpected-response'],
    ['server', 500, 'internal'],
    ['server', 500, 'committed-result-lost'],
    // A 503 without the server's own problem, and one whose code this build does not know.
    ['unavailable', 503, 'unavailable'],
    ['unavailable', 503, 'maintenance'],
  ])('is open after %s %i %s', (kind, status, code) => {
    expect(ɵtmSaveMayHaveCommitted(new TmApiError({ kind, status, code }))).toBe(true);
  });

  it.each<[TmApiErrorKind, number, string]>([
    ['offline', 0, 'not-sent'],
    ['unavailable', 503, 'dependency-unavailable'],
    ['unavailable', 503, 'stale-context'],
    ['unavailable', 503, 'tenant-schema-behind'],
    ['unavailable', 503, 'catalog-unavailable'],
    ['unavailable', 504, 'timeout'],
    ['unavailable', 429, 'rate-limited'],
    ['server', 403, 'csrf-rejected'],
    ['server', 412, 'contract-mismatch'],
    ['validation', 422, 'validation'],
    ['conflict', 409, 'concurrency-conflict'],
    ['client-outdated', 412, 'client-outdated'],
  ])('is ruled out by %s %i %s', (kind, status, code) => {
    expect(ɵtmSaveMayHaveCommitted(new TmApiError({ kind, status, code }))).toBe(false);
  });
});
