// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { provideLocationMocks } from '@angular/common/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationError, provideRouter } from '@angular/router';

import { TM_API_UPDATES, type TmApiUpdateCheck } from '../api/tm-api-seams';
import { TM_SESSION_HOST } from '../session/tm-session-host';
import { TmFakeSessionHost } from '../session/tm-session.testing.util';
import { TmNavigationFailure } from './tm-app';

// A navigation that failed: a chunk that did not load asks the worker for an
// update and shows its view; Try again loads the failed address as a new
// document, since Chromium today keeps a module that failed to load as failed
// until its document goes.

/** A navigation that failed with an error. */
function failure(error: unknown): NavigationError {
  return new NavigationError(1, '/17/centers', error);
}

/**
 * Starts the failure handler with the worker's answer faked.
 *
 * @param update - What the worker's update check answers.
 * @returns The handler and the faked page.
 */
function setUp(update: TmApiUpdateCheck): { readonly failures: TmNavigationFailure; readonly page: TmFakeSessionHost } {
  const page = new TmFakeSessionHost();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideRouter([]),
      provideLocationMocks(),
      { provide: TM_API_UPDATES, useValue: { check: () => Promise.resolve(update) } },
      { provide: TM_SESSION_HOST, useValue: page },
    ],
  });
  return { failures: TestBed.inject(TmNavigationFailure), page };
}

describe('TmNavigationFailure', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it.each<[TmApiUpdateCheck, string]>([
    ['ready', 'client-outdated'],
    ['failed', 'client-outdated'],
    ['none', 'offline'],
    ['unreachable', 'offline'],
  ])('shows a chunk that did not load by the worker\'s answer: %s shows %s', async (update, view) => {
    const { failures } = setUp(update);
    failures.ɵfailed(failure(new TypeError('Failed to fetch dynamically imported module: /chunk-A.js')));
    await vi.waitFor(() => expect(failures.view()).toBe(view));
  });

  it('leaves any other error to the error handler', async () => {
    const { failures } = setUp('none');
    failures.ɵfailed(failure(new Error('A guard threw')));
    await Promise.resolve();
    expect(failures.view()).toBeNull();
  });

  it('runs the failed navigation again as a new document at its address', async () => {
    const { failures, page } = setUp('none');
    failures.ɵfailed(failure(new TypeError('Failed to fetch dynamically imported module: /chunk-A.js')));
    await vi.waitFor(() => expect(failures.view()).toBe('offline'));

    failures.retry();
    expect(page.assigned).toEqual(['/17/centers']);
    expect(page.reloads).toBe(0);
  });
});
